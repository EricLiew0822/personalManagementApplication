import React, {
  useState,
  useEffect,
  useMemo,
  useCallback,
  useRef,
} from "react";
import {
  View,
  Platform,
  KeyboardAvoidingView,
  Image,
  ScrollView,
  StyleSheet,
  Pressable,
  Linking,
  PanResponder,
  ActivityIndicator,
  useWindowDimensions,
  Text as NativeText,
  TextInput as NativeTextInput,
} from "react-native";
import { MainStackParamList } from "../../../types/navigation";
import { NativeStackScreenProps } from "@react-navigation/native-stack";
import { Layout, TopNav, useTheme, themeColor } from "react-native-rapi-ui";
import { Ionicons } from "@expo/vector-icons";
import { addDoc, collection } from "firebase/firestore";
import { getStorage, ref, uploadBytes, getDownloadURL } from "firebase/storage";
import * as DocumentPicker from "expo-document-picker";
import {
  MOBILE_BREAKPOINT,
  useCommentKeyboardScroll,
} from "../hooks/responsiveLayout";
import { decomposeSubtasksWithAI } from "../engines/taskIntelligence";
import {
  TaskItem,
  TaskThemeColors,
  MONTH_SHORT_NAMES,
  MONTH_FULL_NAMES,
  formatDateToDDMMYYYY,
  parseDDMMYYYYToDate,
} from "../views/TaskListView";
import {
  AttributeFieldKey,
  AttributeOptionsMap,
  AsanaAttributeDropdown,
  AsanaAssigneeDropdown,
  loadSavedAttributeOptions,
  saveAttributeOptions,
  loadSavedAssignees,
  saveAssignees,
  resolveAttributeTag,
  mapEffortLabelToMinutes,
  getUserInitials,
} from "../views/TaskBoardView";
import type {
  TaskStep,
  TaskAttachment,
  TaskComment,
  TaskAddPrefill,
} from "../types/taskTypes";
import { useTaskThemeColors } from "../hooks/taskTheme";
import { auth, db } from "../../../config/firebase";
import { showMessage } from "../../../utils/showMessage";

export type { TaskStep, TaskAttachment, TaskAddPrefill };

type LocalPickedAttachment = {
  id: string;
  name: string;
  uri: string;
  mimeType: string;
  fileTypeLabel: string;
  size?: number;
  file?: File;
};

type MentionSuggestion = {
  id: string;
  label: string;
  subtitle: string;
  kind: "teammate" | "project" | "subtask";
};

const STATUS_ITEMS: { label: string; value: string }[] = [
  { label: "To do", value: "To Do" },
  { label: "In progress", value: "In Progress" },
  { label: "Done", value: "Completed" },
];

const REPEAT_FREQUENCY_OPTIONS = [
  "Daily",
  "Weekdays",
  "Weekly",
  "Monthly",
  "Yearly",
] as const;

const WEEKDAY_SINGLE_LETTERS = ["S", "M", "T", "W", "T", "F", "S"] as const;

const TIME_PICKER_SLOTS: string[] = Array.from({ length: 48 }, (_, idx) => {
  const hh = String(Math.floor(idx / 2)).padStart(2, "0");
  const mm = idx % 2 === 0 ? "00" : "30";
  return `${hh}:${mm}`;
});

type ActiveDueField = "start" | "due" | "startTime" | "dueTime" | null;

type CalendarCell = {
  date: Date;
  dateStr: string;
  day: number;
  inCurrentMonth: boolean;
  isWeekend: boolean;
  isToday: boolean;
};

export type CommentSortOrder = "oldest" | "newest";

export const COMMENT_SORT_OPTIONS: {
  value: CommentSortOrder;
  label: string;
  description: string;
}[] = [
  {
    value: "oldest",
    label: "Oldest",
    description: "See least recent comments or activity first",
  },
  {
    value: "newest",
    label: "Newest",
    description: "See most recent comments or activity first",
  },
];

export type OpenPopoverType =
  | null
  | "assignee"
  | "dueDate"
  | "status"
  | "priority"
  | "effort"
  | "category"
  | "commentSort";

export function getStartOfDayMs(d: Date): number {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

function formatShortInputDate(ddmmyyyy: string): string {
  const parsed = parseDDMMYYYYToDate(ddmmyyyy);
  if (!parsed) return "";
  const dd = String(parsed.getDate()).padStart(2, "0");
  const mm = String(parsed.getMonth() + 1).padStart(2, "0");
  const yy = String(parsed.getFullYear()).slice(-2);
  return `${dd}/${mm}/${yy}`;
}

function parseFlexibleDateInput(text: string): string | null {
  const trimmed = text.trim();
  if (!trimmed) return "";
  const match = trimmed.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2}|\d{4})$/);
  if (!match) return null;
  const day = Number(match[1]);
  const month = Number(match[2]);
  let year = Number(match[3]);
  if (match[3].length === 2) {
    year += 2000;
  }
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const date = new Date(year, month - 1, day, 0, 0, 0, 0);
  if (
    isNaN(date.getTime()) ||
    date.getFullYear() !== year ||
    date.getMonth() !== month - 1 ||
    date.getDate() !== day
  ) {
    return null;
  }
  return formatDateToDDMMYYYY(date);
}

export function parseFlexibleTimeInput(text: string): string | null {
  const trimmed = text.trim();
  if (!trimmed) return "";
  const match = trimmed.match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return null;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (isNaN(h) || isNaN(m) || h < 0 || h > 23 || m < 0 || m > 59) return null;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

function buildCalendarMonthCells(year: number, month: number): CalendarCell[][] {
  const todayStr = formatDateToDDMMYYYY(new Date());
  const firstDayDow = new Date(year, month, 1).getDay();
  const gridStart = new Date(year, month, 1 - firstDayDow);
  const rows: CalendarCell[][] = [];

  for (let week = 0; week < 6; week++) {
    const row: CalendarCell[] = [];
    for (let dow = 0; dow < 7; dow++) {
      const idx = week * 7 + dow;
      const cellDate = new Date(
        gridStart.getFullYear(),
        gridStart.getMonth(),
        gridStart.getDate() + idx
      );
      const dateStr = formatDateToDDMMYYYY(cellDate);
      row.push({
        date: cellDate,
        dateStr,
        day: cellDate.getDate(),
        inCurrentMonth:
          cellDate.getMonth() === month && cellDate.getFullYear() === year,
        isWeekend: dow === 0 || dow === 6,
        isToday: dateStr === todayStr,
      });
    }
    rows.push(row);
  }
  return rows;
}

function isRecurringPreviewDate(
  cellDate: Date,
  dueDateObj: Date | null,
  recurrence: string,
  recurrenceDays: number[]
): boolean {
  if (!dueDateObj || recurrence === "None") return false;
  const cellMs = getStartOfDayMs(cellDate);
  const dueMs = getStartOfDayMs(dueDateObj);
  if (cellMs <= dueMs) return false;

  const dow = cellDate.getDay();
  if (recurrence === "Daily") return true;
  if (recurrence === "Weekdays") return dow >= 1 && dow <= 5;
  if (recurrence === "Weekly") {
    const activeDays =
      recurrenceDays.length > 0 ? recurrenceDays : [dueDateObj.getDay()];
    return activeDays.includes(dow);
  }
  if (recurrence === "Monthly") {
    const lastDayOfCellMonth = new Date(
      cellDate.getFullYear(),
      cellDate.getMonth() + 1,
      0
    ).getDate();
    const targetDay = Math.min(dueDateObj.getDate(), lastDayOfCellMonth);
    return cellDate.getDate() === targetDay;
  }
  if (recurrence === "Yearly") {
    return (
      cellDate.getMonth() === dueDateObj.getMonth() &&
      cellDate.getDate() === dueDateObj.getDate()
    );
  }
  return false;
}

function formatAsanaSingleDateLabel(dateObj: Date, today: Date): string {
  const diffDays = Math.round(
    (getStartOfDayMs(dateObj) - getStartOfDayMs(today)) / 86400000
  );
  if (diffDays === 0) return "Today";
  if (diffDays === 1) return "Tomorrow";
  if (diffDays === -1) return "Yesterday";
  if (dateObj.getFullYear() === today.getFullYear()) {
    return `${dateObj.getDate()} ${MONTH_SHORT_NAMES[dateObj.getMonth()]}`;
  }
  return `${dateObj.getDate()} ${MONTH_SHORT_NAMES[dateObj.getMonth()]} ${dateObj.getFullYear()}`;
}

export function getDueDateRowDisplay(
  taskStartDate: string,
  dueDate: string,
  startTime: string,
  dueTime: string,
  themeColors: TaskThemeColors
): { hasDate: boolean; label: string; accentColor: string } {
  const today = new Date();
  const startObj = parseDDMMYYYYToDate(taskStartDate);
  const dueObj = parseDDMMYYYYToDate(dueDate);

  if (!startObj && !dueObj) {
    return {
      hasDate: false,
      label: "No due date",
      accentColor: themeColors.mutedText,
    };
  }

  const startDayLabel = startObj
    ? formatAsanaSingleDateLabel(startObj, today)
    : "";
  const dueDayLabel = dueObj ? formatAsanaSingleDateLabel(dueObj, today) : "";
  const startLabel = startObj
    ? `${startDayLabel}${startTime ? `, ${startTime}` : ""}`
    : "";
  const dueLabel = dueObj
    ? `${dueDayLabel}${dueTime ? `, ${dueTime}` : ""}`
    : "";

  let label = dueLabel;
  if (startObj && dueObj) {
    const isSameDay = getStartOfDayMs(startObj) === getStartOfDayMs(dueObj);
    if (isSameDay) {
      if (startTime && dueTime && startTime !== dueTime) {
        label = `${dueDayLabel}, ${startTime} – ${dueTime}`;
      } else if (startTime || dueTime) {
        label = `${dueDayLabel}, ${startTime || dueTime}`;
      } else {
        label = dueDayLabel;
      }
    } else {
      label = `${startLabel} – ${dueLabel}`;
    }
  } else if (startObj && !dueObj) {
    label = `Starts ${startLabel}`;
  }

  let accentColor = themeColors.fieldText;
  if (dueObj) {
    const diffDays = Math.round(
      (getStartOfDayMs(dueObj) - getStartOfDayMs(today)) / 86400000
    );
    if (diffDays < 0) {
      accentColor = "#DC4C3E";
    } else if (diffDays === 0 || diffDays === 1) {
      accentColor = "#2E9E5B";
    } else {
      accentColor = themeColors.fieldText;
    }
  }

  return { hasDate: true, label, accentColor };
}

export function getFileTypeLabel(name: string, mimeType?: string): string {
  const extMatch = (name || "").trim().match(/\.([a-zA-Z0-9]{1,8})$/);
  if (extMatch && extMatch[1]) {
    return extMatch[1].toUpperCase();
  }
  if (mimeType && mimeType.includes("/")) {
    const sub = mimeType.split("/")[1]?.split("+")[0]?.split(".")[0];
    if (sub) return sub.slice(0, 6).toUpperCase();
  }
  return "FILE";
}

export function isImageAttachment(name: string, mimeType?: string): boolean {
  if (mimeType && mimeType.toLowerCase().startsWith("image/")) return true;
  return /\.(png|jpe?g|gif|webp|bmp|heic|svg)$/i.test(name || "");
}

export function stopWebEventPropagation(e: any) {
  if (Platform.OS === "web" && e && typeof e.stopPropagation === "function") {
    e.stopPropagation();
  }
}

/**
 * Asana-style unified Due Date popover with Start/Due date inputs,
 * toggleable Start/Due time row, 6-week interactive calendar with range &
 * recurrence previews, and Weekly weekday checkboxes.
 */
export function AsanaDueDatePopover({
  taskStartDate,
  dueDate,
  startTime,
  dueTime,
  recurrence,
  recurrenceDays,
  themeColors,
  onChangeStartDate,
  onChangeDueDate,
  onChangeStartTime,
  onChangeDueTime,
  onChangeRecurrence,
  onChangeRecurrenceDays,
  onClearAll,
}: {
  taskStartDate: string;
  dueDate: string;
  startTime: string;
  dueTime: string;
  recurrence: string;
  recurrenceDays: number[];
  themeColors: TaskThemeColors;
  onChangeStartDate: (val: string) => void;
  onChangeDueDate: (val: string) => void;
  onChangeStartTime: (val: string) => void;
  onChangeDueTime: (val: string) => void;
  onChangeRecurrence: (val: string) => void;
  onChangeRecurrenceDays: (days: number[]) => void;
  onClearAll: () => void;
}) {
  const isDark = themeColors.isDarkmode;
  const initialFocusDate =
    parseDDMMYYYYToDate(dueDate) ||
    parseDDMMYYYYToDate(taskStartDate) ||
    new Date();

  const [activeField, setActiveField] = useState<ActiveDueField>("due");
  const [cursorMonth, setCursorMonth] = useState<Date>(
    () =>
      new Date(initialFocusDate.getFullYear(), initialFocusDate.getMonth(), 1)
  );
  const [showTimeFields, setShowTimeFields] = useState<boolean>(() =>
    Boolean(startTime || dueTime)
  );
  const [showStartTimeInput, setShowStartTimeInput] = useState<boolean>(() =>
    Boolean(startTime)
  );
  const [repeatMenuOpen, setRepeatMenuOpen] = useState<boolean>(false);
  const [hoveredFooterBtn, setHoveredFooterBtn] = useState<
    "time" | "repeat" | null
  >(null);
  const [editingDraft, setEditingDraft] = useState<{
    field: Exclude<ActiveDueField, null>;
    text: string;
  } | null>(null);

  const startTimeInputRef = useRef<any>(null);
  const dueTimeInputRef = useRef<any>(null);

  const startDateDisplayValue =
    editingDraft?.field === "start"
      ? editingDraft.text
      : formatShortInputDate(taskStartDate);
  const dueDateDisplayValue =
    editingDraft?.field === "due"
      ? editingDraft.text
      : formatShortInputDate(dueDate);
  const startTimeDisplayValue =
    editingDraft?.field === "startTime" ? editingDraft.text : startTime;
  const dueTimeDisplayValue =
    editingDraft?.field === "dueTime" ? editingDraft.text : dueTime;

  const startDateObj = useMemo(
    () => parseDDMMYYYYToDate(taskStartDate),
    [taskStartDate]
  );
  const dueDateObj = useMemo(() => parseDDMMYYYYToDate(dueDate), [dueDate]);

  const calendarWeeks = useMemo(
    () =>
      buildCalendarMonthCells(
        cursorMonth.getFullYear(),
        cursorMonth.getMonth()
      ),
    [cursorMonth]
  );

  const isRepeatActive = recurrence !== "None";
  const activeBlue = "#3B6FD8";
  const softBlueBg = isDark ? "rgba(59, 111, 216, 0.28)" : "#DCE8FC";
  const rangeBlueBg = isDark ? "rgba(59, 111, 216, 0.22)" : "#E8F0FE";
  const footerActiveBg = isDark ? "rgba(59, 111, 216, 0.25)" : "#E8F0FE";

  const commitStartDate = (raw: string) => {
    setEditingDraft(null);
    const parsed = parseFlexibleDateInput(raw);
    if (parsed === null) {
      return;
    }
    onChangeStartDate(parsed);
    if (!parsed) return;
    const nextStart = parseDDMMYYYYToDate(parsed);
    if (nextStart) {
      setCursorMonth(new Date(nextStart.getFullYear(), nextStart.getMonth(), 1));
      if (dueDateObj && getStartOfDayMs(nextStart) > getStartOfDayMs(dueDateObj)) {
        onChangeDueDate(parsed);
      }
    }
  };

  const commitDueDate = (raw: string) => {
    setEditingDraft(null);
    const parsed = parseFlexibleDateInput(raw);
    if (parsed === null) {
      return;
    }
    onChangeDueDate(parsed);
    if (!parsed) return;
    const nextDue = parseDDMMYYYYToDate(parsed);
    if (nextDue) {
      setCursorMonth(new Date(nextDue.getFullYear(), nextDue.getMonth(), 1));
      if (
        startDateObj &&
        getStartOfDayMs(nextDue) < getStartOfDayMs(startDateObj)
      ) {
        onChangeStartDate("");
      }
      if (recurrence === "Weekly" && recurrenceDays.length === 0) {
        onChangeRecurrenceDays([nextDue.getDay()]);
      }
    }
  };

  const commitTimeField = (kind: "startTime" | "dueTime", raw: string) => {
    setEditingDraft(null);
    const parsed = parseFlexibleTimeInput(raw);
    if (parsed === null) {
      return;
    }
    if (kind === "startTime") onChangeStartTime(parsed);
    else onChangeDueTime(parsed);
  };

  const handleSelectCalendarDay = (cell: CalendarCell) => {
    setRepeatMenuOpen(false);
    setEditingDraft(null);
    const pickedStr = cell.dateStr;
    const pickedMs = getStartOfDayMs(cell.date);

    if (!cell.inCurrentMonth) {
      setCursorMonth(new Date(cell.date.getFullYear(), cell.date.getMonth(), 1));
    }

    if (activeField === "start") {
      onChangeStartDate(pickedStr);
      if (dueDateObj && pickedMs > getStartOfDayMs(dueDateObj)) {
        onChangeDueDate(pickedStr);
      }
      if (!dueDate) {
        setActiveField("due");
      }
    } else {
      onChangeDueDate(pickedStr);
      if (startDateObj && pickedMs < getStartOfDayMs(startDateObj)) {
        onChangeStartDate("");
      }
      if (recurrence === "Weekly" && recurrenceDays.length === 0) {
        onChangeRecurrenceDays([cell.date.getDay()]);
      }
      if (activeField === "startTime" || activeField === "dueTime") {
        setActiveField("due");
      }
    }
  };

  const handleToggleTimeRow = () => {
    setRepeatMenuOpen(false);
    setEditingDraft(null);
    if (!showTimeFields) {
      setShowTimeFields(true);
      setActiveField("dueTime");
      setTimeout(() => dueTimeInputRef.current?.focus(), 30);
    } else {
      setShowTimeFields(false);
      setShowStartTimeInput(false);
      onChangeStartTime("");
      onChangeDueTime("");
      if (activeField === "startTime" || activeField === "dueTime") {
        setActiveField("due");
      }
    }
  };

  const handleToggleRepeatPanel = () => {
    setRepeatMenuOpen(false);
    setEditingDraft(null);
    if (!isRepeatActive) {
      const anchorDate = dueDateObj || new Date();
      if (!dueDate) {
        onChangeDueDate(formatDateToDDMMYYYY(anchorDate));
        setCursorMonth(
          new Date(anchorDate.getFullYear(), anchorDate.getMonth(), 1)
        );
      }
      onChangeRecurrence("Weekly");
      onChangeRecurrenceDays([anchorDate.getDay()]);
      setActiveField(null);
    } else {
      onChangeRecurrence("None");
      onChangeRecurrenceDays([]);
    }
  };

  const handleSelectRepeatFrequency = (freq: string) => {
    onChangeRecurrence(freq);
    if (freq === "Weekly" && recurrenceDays.length === 0) {
      const anchor = dueDateObj || new Date();
      onChangeRecurrenceDays([anchor.getDay()]);
    }
    setRepeatMenuOpen(false);
  };

  const handleToggleRepeatWeekday = (dayIdx: number) => {
    if (recurrenceDays.includes(dayIdx)) {
      if (recurrenceDays.length <= 1) return;
      onChangeRecurrenceDays(recurrenceDays.filter((d) => d !== dayIdx));
    } else {
      onChangeRecurrenceDays(
        [...recurrenceDays, dayIdx].sort((a, b) => a - b)
      );
    }
  };

  const handleClearPopover = () => {
    onClearAll();
    setEditingDraft(null);
    setShowTimeFields(false);
    setShowStartTimeInput(false);
    setRepeatMenuOpen(false);
    setActiveField("due");
  };

  const repeatHelperNote = useMemo(() => {
    const anchor = dueDateObj || new Date();
    if (recurrence === "Daily") return "Repeats every day";
    if (recurrence === "Weekdays") return "Repeats Monday through Friday";
    if (recurrence === "Monthly") {
      return `Repeats monthly on day ${anchor.getDate()}`;
    }
    if (recurrence === "Yearly") {
      return `Repeats yearly on ${anchor.getDate()} ${MONTH_SHORT_NAMES[anchor.getMonth()]}`;
    }
    return "";
  }, [recurrence, dueDateObj]);

  const startMs = startDateObj ? getStartOfDayMs(startDateObj) : null;
  const dueMs = dueDateObj ? getStartOfDayMs(dueDateObj) : null;
  const hasRange = startMs !== null && dueMs !== null && startMs < dueMs;

  return (
    <View
      style={[
        styles.asanaDuePopoverCard,
        {
          backgroundColor: themeColors.cardSurface,
          borderColor: themeColors.borderColor,
        },
      ]}
    >
      {/* 1. Top Date Inputs Row (Start date | Due date) */}
      <View style={styles.asanaDueInputsRow}>
        <Pressable
          onPress={() => {
            setActiveField("start");
            setRepeatMenuOpen(false);
          }}
          style={[
            styles.asanaDueInputBox,
            {
              backgroundColor: themeColors.cardSurface,
              borderColor:
                activeField === "start" ? activeBlue : themeColors.borderColor,
              borderWidth: activeField === "start" ? 2 : 1,
            },
          ]}
        >
          <NativeTextInput
            value={startDateDisplayValue}
            onFocus={() => {
              setActiveField("start");
              setRepeatMenuOpen(false);
              setEditingDraft({
                field: "start",
                text: formatShortInputDate(taskStartDate),
              });
            }}
            onChangeText={(txt) => {
              setEditingDraft({ field: "start", text: txt });
              if (txt.trim() === "") {
                onChangeStartDate("");
              } else if (/^\d{2}[\/\-]\d{2}[\/\-](\d{2}|\d{4})$/.test(txt.trim())) {
                const parsed = parseFlexibleDateInput(txt);
                if (parsed) {
                  onChangeStartDate(parsed);
                  const d = parseDDMMYYYYToDate(parsed);
                  if (d) {
                    setCursorMonth(new Date(d.getFullYear(), d.getMonth(), 1));
                  }
                }
              }
            }}
            onBlur={() => commitStartDate(startDateDisplayValue)}
            onSubmitEditing={() => commitStartDate(startDateDisplayValue)}
            placeholder="Start date"
            placeholderTextColor={themeColors.mutedText}
            style={[
              styles.asanaDueTextInput,
              { color: themeColors.fieldText },
              Platform.OS === "web" ? ({ outlineStyle: "none" } as any) : null,
            ]}
          />
          {taskStartDate ? (
            <Pressable
              onPress={() => {
                onChangeStartDate("");
                setEditingDraft(null);
              }}
              hitSlop={6}
              style={styles.asanaDueInputClearBtn}
            >
              <Ionicons name="close" size={14} color={themeColors.mutedText} />
            </Pressable>
          ) : null}
        </Pressable>

        <Pressable
          onPress={() => {
            setActiveField("due");
            setRepeatMenuOpen(false);
          }}
          style={[
            styles.asanaDueInputBox,
            {
              backgroundColor: themeColors.cardSurface,
              borderColor:
                activeField === "due" ? activeBlue : themeColors.borderColor,
              borderWidth: activeField === "due" ? 2 : 1,
            },
          ]}
        >
          <NativeTextInput
            value={dueDateDisplayValue}
            onFocus={() => {
              setActiveField("due");
              setRepeatMenuOpen(false);
              setEditingDraft({
                field: "due",
                text: formatShortInputDate(dueDate),
              });
            }}
            onChangeText={(txt) => {
              setEditingDraft({ field: "due", text: txt });
              if (txt.trim() === "") {
                onChangeDueDate("");
              } else if (/^\d{2}[\/\-]\d{2}[\/\-](\d{2}|\d{4})$/.test(txt.trim())) {
                const parsed = parseFlexibleDateInput(txt);
                if (parsed) {
                  onChangeDueDate(parsed);
                  const d = parseDDMMYYYYToDate(parsed);
                  if (d) {
                    setCursorMonth(new Date(d.getFullYear(), d.getMonth(), 1));
                  }
                }
              }
            }}
            onBlur={() => commitDueDate(dueDateDisplayValue)}
            onSubmitEditing={() => commitDueDate(dueDateDisplayValue)}
            placeholder="Due date"
            placeholderTextColor={themeColors.mutedText}
            style={[
              styles.asanaDueTextInput,
              { color: themeColors.fieldText },
              Platform.OS === "web" ? ({ outlineStyle: "none" } as any) : null,
            ]}
          />
          {dueDate ? (
            <Pressable
              onPress={() => {
                onChangeDueDate("");
                setEditingDraft(null);
              }}
              hitSlop={6}
              style={styles.asanaDueInputClearBtn}
            >
              <Ionicons name="close" size={14} color={themeColors.mutedText} />
            </Pressable>
          ) : null}
        </Pressable>
      </View>

      {/* 2. Optional Time Row (+ Start time | Due time) */}
      {showTimeFields ? (
        <View style={{ marginTop: 8, position: "relative", zIndex: 30 }}>
          <View style={styles.asanaDueInputsRow}>
            {showStartTimeInput || startTime ? (
              <Pressable
                onPress={() => {
                  setActiveField("startTime");
                  setRepeatMenuOpen(false);
                }}
                style={[
                  styles.asanaDueInputBox,
                  {
                    backgroundColor: themeColors.cardSurface,
                    borderColor:
                      activeField === "startTime"
                        ? activeBlue
                        : themeColors.borderColor,
                    borderWidth: activeField === "startTime" ? 2 : 1,
                  },
                ]}
              >
                <NativeTextInput
                  ref={startTimeInputRef}
                  value={startTimeDisplayValue}
                  onFocus={() => {
                    setActiveField("startTime");
                    setRepeatMenuOpen(false);
                    setEditingDraft({ field: "startTime", text: startTime });
                  }}
                  onChangeText={(txt) => {
                    setEditingDraft({ field: "startTime", text: txt });
                    const parsed = parseFlexibleTimeInput(txt);
                    if (parsed !== null) onChangeStartTime(parsed);
                  }}
                  onBlur={() =>
                    commitTimeField("startTime", startTimeDisplayValue)
                  }
                  onSubmitEditing={() =>
                    commitTimeField("startTime", startTimeDisplayValue)
                  }
                  placeholder="Start time"
                  placeholderTextColor={themeColors.mutedText}
                  style={[
                    styles.asanaDueTextInput,
                    { color: themeColors.fieldText },
                    Platform.OS === "web"
                      ? ({ outlineStyle: "none" } as any)
                      : null,
                  ]}
                />
                <Pressable
                  onPress={() => {
                    onChangeStartTime("");
                    setEditingDraft(null);
                    setShowStartTimeInput(false);
                    if (activeField === "startTime") setActiveField("dueTime");
                  }}
                  hitSlop={6}
                  style={styles.asanaDueInputClearBtn}
                >
                  <Ionicons
                    name="close"
                    size={14}
                    color={themeColors.mutedText}
                  />
                </Pressable>
              </Pressable>
            ) : (
              <Pressable
                onPress={() => {
                  setShowStartTimeInput(true);
                  setActiveField("startTime");
                  setRepeatMenuOpen(false);
                  setTimeout(() => startTimeInputRef.current?.focus(), 30);
                }}
                style={styles.asanaAddStartTimeBtn}
              >
                <Ionicons
                  name="add"
                  size={15}
                  color={themeColors.mutedText}
                  style={{ marginRight: 4 }}
                />
                <NativeText
                  style={{
                    color: themeColors.mutedText,
                    fontSize: 13.5,
                    fontWeight: "600",
                  }}
                >
                  Start time
                </NativeText>
              </Pressable>
            )}

            <Pressable
              onPress={() => {
                setActiveField("dueTime");
                setRepeatMenuOpen(false);
              }}
              style={[
                styles.asanaDueInputBox,
                {
                  backgroundColor: themeColors.cardSurface,
                  borderColor:
                    activeField === "dueTime"
                      ? activeBlue
                      : themeColors.borderColor,
                  borderWidth: activeField === "dueTime" ? 2 : 1,
                },
              ]}
            >
              <NativeTextInput
                ref={dueTimeInputRef}
                value={dueTimeDisplayValue}
                onFocus={() => {
                  setActiveField("dueTime");
                  setRepeatMenuOpen(false);
                  setEditingDraft({ field: "dueTime", text: dueTime });
                }}
                onChangeText={(txt) => {
                  setEditingDraft({ field: "dueTime", text: txt });
                  const parsed = parseFlexibleTimeInput(txt);
                  if (parsed !== null) onChangeDueTime(parsed);
                }}
                onBlur={() => commitTimeField("dueTime", dueTimeDisplayValue)}
                onSubmitEditing={() =>
                  commitTimeField("dueTime", dueTimeDisplayValue)
                }
                placeholder="Due time"
                placeholderTextColor={themeColors.mutedText}
                style={[
                  styles.asanaDueTextInput,
                  { color: themeColors.fieldText },
                  Platform.OS === "web"
                    ? ({ outlineStyle: "none" } as any)
                    : null,
                ]}
              />
              {dueTime ? (
                <Pressable
                  onPress={() => {
                    onChangeDueTime("");
                    setEditingDraft(null);
                  }}
                  hitSlop={6}
                  style={styles.asanaDueInputClearBtn}
                >
                  <Ionicons
                    name="close"
                    size={14}
                    color={themeColors.mutedText}
                  />
                </Pressable>
              ) : null}
            </Pressable>
          </View>

          {/* Compact Quick-Pick Time Slots when Start time or Due time is focused */}
          {activeField === "startTime" || activeField === "dueTime" ? (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              style={styles.asanaTimeSlotsStrip}
              contentContainerStyle={styles.asanaTimeSlotsContent}
            >
              {TIME_PICKER_SLOTS.map((slot) => {
                const currentVal =
                  activeField === "startTime" ? startTime : dueTime;
                const isSelected = currentVal === slot;
                return (
                  <Pressable
                    key={slot}
                    onPress={() => {
                      if (activeField === "startTime") {
                        onChangeStartTime(slot);
                      } else {
                        onChangeDueTime(slot);
                      }
                      setEditingDraft(null);
                      setActiveField("due");
                    }}
                    style={[
                      styles.asanaTimeSlotChip,
                      {
                        backgroundColor: isSelected
                          ? activeBlue
                          : themeColors.subtleSurface,
                        borderColor: isSelected
                          ? activeBlue
                          : themeColors.borderColor,
                      },
                    ]}
                  >
                    <NativeText
                      style={{
                        color: isSelected ? "#FFFFFF" : themeColors.fieldText,
                        fontSize: 11.5,
                        fontWeight: isSelected ? "700" : "500",
                      }}
                    >
                      {slot}
                    </NativeText>
                  </Pressable>
                );
              })}
            </ScrollView>
          ) : null}
        </View>
      ) : null}

      {/* 3. Month Navigation Header */}
      <View style={styles.asanaCalHeaderRow}>
        <Pressable
          onPress={() =>
            setCursorMonth(
              new Date(cursorMonth.getFullYear(), cursorMonth.getMonth() - 1, 1)
            )
          }
          style={styles.asanaCalNavBtn}
        >
          <Ionicons
            name="chevron-back"
            size={16}
            color={themeColors.mutedText}
          />
        </Pressable>
        <NativeText
          style={{
            color: themeColors.fieldText,
            fontSize: 14.5,
            fontWeight: "600",
          }}
        >
          {MONTH_FULL_NAMES[cursorMonth.getMonth()]} {cursorMonth.getFullYear()}
        </NativeText>
        <Pressable
          onPress={() =>
            setCursorMonth(
              new Date(cursorMonth.getFullYear(), cursorMonth.getMonth() + 1, 1)
            )
          }
          style={styles.asanaCalNavBtn}
        >
          <Ionicons
            name="chevron-forward"
            size={16}
            color={themeColors.mutedText}
          />
        </Pressable>
      </View>

      {/* 4. Weekday Headers (S M T W T F S) */}
      <View style={styles.asanaCalWeekRow}>
        {WEEKDAY_SINGLE_LETTERS.map((letter, idx) => (
          <View key={`dow-${idx}`} style={styles.asanaCalDaySlot}>
            <NativeText
              style={{
                color: themeColors.mutedText,
                fontSize: 12,
                fontWeight: "600",
              }}
            >
              {letter}
            </NativeText>
          </View>
        ))}
      </View>

      {/* 5. 6-Week Calendar Grid */}
      <View style={styles.asanaCalGrid}>
        {calendarWeeks.map((week, weekIdx) => (
          <View key={`wk-${weekIdx}`} style={styles.asanaCalWeekRow}>
            {week.map((cell) => {
              const cellMs = getStartOfDayMs(cell.date);
              const isStart = startMs !== null && cellMs === startMs;
              const isDue = dueMs !== null && cellMs === dueMs;
              const isSelected = isStart || isDue;
              const isInRange =
                hasRange &&
                startMs !== null &&
                dueMs !== null &&
                cellMs > startMs &&
                cellMs < dueMs;
              const isRecurringPreview =
                !isSelected &&
                isRecurringPreviewDate(
                  cell.date,
                  dueDateObj,
                  recurrence,
                  recurrenceDays
                );

              const dayTextColor = isSelected
                ? "#FFFFFF"
                : !cell.inCurrentMonth || cell.isWeekend
                ? themeColors.mutedText
                : themeColors.fieldText;

              return (
                <Pressable
                  key={cell.dateStr}
                  onPress={() => handleSelectCalendarDay(cell)}
                  style={styles.asanaCalDaySlot}
                >
                  {/* Date range connecting strip */}
                  {isInRange ? (
                    <View
                      style={[
                        styles.asanaCalRangeFill,
                        { backgroundColor: rangeBlueBg },
                      ]}
                    />
                  ) : null}
                  {hasRange && isStart ? (
                    <View
                      style={[
                        styles.asanaCalRangeHalfRight,
                        { backgroundColor: rangeBlueBg },
                      ]}
                    />
                  ) : null}
                  {hasRange && isDue ? (
                    <View
                      style={[
                        styles.asanaCalRangeHalfLeft,
                        { backgroundColor: rangeBlueBg },
                      ]}
                    />
                  ) : null}

                  <View
                    style={[
                      styles.asanaCalDayCircle,
                      isSelected
                        ? { backgroundColor: activeBlue }
                        : isRecurringPreview
                        ? { backgroundColor: softBlueBg }
                        : null,
                      cell.isToday && !isSelected
                        ? { borderWidth: 1.3, borderColor: activeBlue }
                        : null,
                    ]}
                  >
                    <NativeText
                      style={{
                        color: dayTextColor,
                        fontSize: 13,
                        fontWeight:
                          isSelected || cell.isToday || isRecurringPreview
                            ? "700"
                            : "500",
                      }}
                    >
                      {cell.day}
                    </NativeText>
                  </View>
                </Pressable>
              );
            })}
          </View>
        ))}
      </View>

      {/* 6. Repeat Configuration Panel (Shown when Repeat is enabled) */}
      {isRepeatActive ? (
        <View
          style={[
            styles.asanaRepeatPanel,
            {
              borderTopColor: themeColors.borderColor,
              zIndex: repeatMenuOpen ? 100 : 35,
            },
          ]}
        >
          <View
            style={[
              styles.asanaRepeatHeaderRow,
              { zIndex: repeatMenuOpen ? 100 : 2 },
            ]}
          >
            <NativeText
              style={{
                color: themeColors.fieldText,
                fontSize: 13,
                fontWeight: "600",
              }}
            >
              Repeats
            </NativeText>

            <View style={{ position: "relative", zIndex: 100 }}>
              <Pressable
                onPress={() => setRepeatMenuOpen((prev) => !prev)}
                style={styles.asanaRepeatDropdownTrigger}
              >
                <NativeText
                  style={{
                    color: themeColors.mutedText,
                    fontSize: 13,
                    fontWeight: "500",
                    marginRight: 4,
                  }}
                >
                  {recurrence}
                </NativeText>
                <Ionicons
                  name={repeatMenuOpen ? "chevron-up" : "chevron-down"}
                  size={13}
                  color={themeColors.mutedText}
                />
              </Pressable>

              {repeatMenuOpen ? (
                <View
                  style={[
                    styles.asanaRepeatFreqMenu,
                    {
                      backgroundColor: themeColors.cardSurface,
                      borderColor: themeColors.borderColor,
                    },
                  ]}
                >
                  {REPEAT_FREQUENCY_OPTIONS.map((freq) => {
                    const selected = recurrence === freq;
                    return (
                      <Pressable
                        key={freq}
                        onPress={() => handleSelectRepeatFrequency(freq)}
                        style={styles.asanaRepeatFreqItem}
                      >
                        <View style={{ width: 18 }}>
                          {selected ? (
                            <Ionicons
                              name="checkmark"
                              size={13}
                              color={activeBlue}
                            />
                          ) : null}
                        </View>
                        <NativeText
                          style={{
                            color: themeColors.fieldText,
                            fontSize: 12.5,
                            fontWeight: selected ? "600" : "400",
                          }}
                        >
                          {freq}
                        </NativeText>
                      </Pressable>
                    );
                  })}
                </View>
              ) : null}
            </View>
          </View>

          {recurrence === "Weekly" ? (
            <View style={{ marginTop: 10, zIndex: 1 }}>
              <NativeText
                style={{
                  color: themeColors.fieldText,
                  fontSize: 12.5,
                  fontWeight: "600",
                  marginBottom: 8,
                }}
              >
                On these days
              </NativeText>
              <View style={styles.asanaRepeatDaysRow}>
                {WEEKDAY_SINGLE_LETTERS.map((letter, dayIdx) => {
                  const checked = recurrenceDays.includes(dayIdx);
                  return (
                    <Pressable
                      key={`rep-day-${dayIdx}`}
                      onPress={() => handleToggleRepeatWeekday(dayIdx)}
                      style={styles.asanaRepeatDayCol}
                    >
                      <View
                        style={[
                          styles.asanaRepeatCheckbox,
                          {
                            backgroundColor: checked
                              ? activeBlue
                              : "transparent",
                            borderColor: checked
                              ? activeBlue
                              : themeColors.mutedText,
                          },
                        ]}
                      >
                        {checked ? (
                          <Ionicons
                            name="checkmark"
                            size={11}
                            color="#FFFFFF"
                          />
                        ) : null}
                      </View>
                      <NativeText
                        style={{
                          color: themeColors.fieldText,
                          fontSize: 11.5,
                          fontWeight: "500",
                          marginTop: 5,
                        }}
                      >
                        {letter}
                      </NativeText>
                    </Pressable>
                  );
                })}
              </View>
            </View>
          ) : repeatHelperNote ? (
            <NativeText
              style={{
                color: themeColors.mutedText,
                fontSize: 12,
                marginTop: 6,
              }}
            >
              {repeatHelperNote}
            </NativeText>
          ) : null}
        </View>
      ) : null}

      {/* 7. Bottom Footer Bar (Clock toggle, Repeat toggle, Clear) */}
      <View
        style={[
          styles.asanaDueFooterRow,
          { borderTopColor: themeColors.borderColor },
        ]}
      >
        <View style={styles.asanaDueFooterIcons}>
          <View style={{ position: "relative" }}>
            {hoveredFooterBtn === "time" ? (
              <View style={styles.asanaFooterTooltip}>
                <NativeText style={styles.asanaFooterTooltipText}>
                  Add time
                </NativeText>
              </View>
            ) : null}
            <Pressable
              accessibilityLabel="Add time"
              onPress={handleToggleTimeRow}
              onHoverIn={() => setHoveredFooterBtn("time")}
              onHoverOut={() =>
                setHoveredFooterBtn((prev) => (prev === "time" ? null : prev))
              }
              style={[
                styles.asanaDueFooterIconBtn,
                showTimeFields ? { backgroundColor: footerActiveBg } : null,
              ]}
            >
              <Ionicons
                name="time-outline"
                size={18}
                color={showTimeFields ? activeBlue : themeColors.mutedText}
              />
            </Pressable>
          </View>

          <View style={{ position: "relative" }}>
            {hoveredFooterBtn === "repeat" ? (
              <View style={styles.asanaFooterTooltip}>
                <NativeText style={styles.asanaFooterTooltipText}>
                  Set to repeat
                </NativeText>
              </View>
            ) : null}
            <Pressable
              accessibilityLabel="Set to repeat"
              onPress={handleToggleRepeatPanel}
              onHoverIn={() => setHoveredFooterBtn("repeat")}
              onHoverOut={() =>
                setHoveredFooterBtn((prev) => (prev === "repeat" ? null : prev))
              }
              style={[
                styles.asanaDueFooterIconBtn,
                isRepeatActive ? { backgroundColor: footerActiveBg } : null,
              ]}
            >
              <Ionicons
                name="repeat-outline"
                size={18}
                color={isRepeatActive ? activeBlue : themeColors.mutedText}
              />
            </Pressable>
          </View>
        </View>

        <Pressable
          onPress={handleClearPopover}
          style={styles.asanaDueClearBtn}
        >
          <NativeText
            style={{
              color: themeColors.fieldText,
              fontSize: 13.5,
              fontWeight: "600",
            }}
          >
            Clear
          </NativeText>
        </Pressable>
      </View>
    </View>
  );
}

/**
 * 3-Dots Subtask Grip Handle supporting Web mouse-drag reordering,
 * Mobile touch-swipe PanResponder reordering, AND click/tap quick-swap fallback.
 */
/** Category name from the TaskCategoryList param (JSON or plain text); null for Inbox / empty. */
function parseCategoryParam(raw: string | undefined): string | null {
  if (!raw) return null;
  let name = raw.trim();
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed.categoryName !== "string") return null;
    name = parsed.categoryName.trim();
  } catch {
    // plain text, not JSON
  }
  return name && name.toLowerCase() !== "inbox" && name !== "-" ? name : null;
}

export function SubtaskGripHandle({
  stepId,
  index,
  total,
  isDragging,
  mutedText,
  onWebMouseDown,
  onMobileMoveStep,
  onMobileDragState,
  onToggleClickMenu,
}: {
  stepId: string;
  index: number;
  total: number;
  isDragging: boolean;
  mutedText: string;
  onWebMouseDown: (stepId: string, e: any) => void;
  onMobileMoveStep: (fromIdx: number, toIdx: number) => void;
  onMobileDragState: (activeId: string | null) => void;
  onToggleClickMenu: (stepId: string) => void;
}) {
  const liveIndexRef = useRef<number>(index);
  const accumDyRef = useRef<number>(0);
  const didSwipeRef = useRef<boolean>(false);

  useEffect(() => {
    liveIndexRef.current = index;
  }, [index]);

  const panResponder = useMemo(() => {
    if (Platform.OS === "web") {
      return { panHandlers: {} };
    }
    // Refs are only read inside gesture callbacks, never during render
    // eslint-disable-next-line react-hooks/refs
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderGrant: () => {
        accumDyRef.current = 0;
        didSwipeRef.current = false;
        onMobileDragState(stepId);
      },
      onPanResponderMove: (_evt, gestureState) => {
        const deltaFromLast = gestureState.dy - accumDyRef.current;
        if (Math.abs(gestureState.dy) > 8) {
          didSwipeRef.current = true;
        }
        const rowThreshold = 38;
        if (deltaFromLast >= rowThreshold && liveIndexRef.current < total - 1) {
          const from = liveIndexRef.current;
          const to = from + 1;
          liveIndexRef.current = to;
          accumDyRef.current += rowThreshold;
          onMobileMoveStep(from, to);
        } else if (deltaFromLast <= -rowThreshold && liveIndexRef.current > 0) {
          const from = liveIndexRef.current;
          const to = from - 1;
          liveIndexRef.current = to;
          accumDyRef.current -= rowThreshold;
          onMobileMoveStep(from, to);
        }
      },
      onPanResponderRelease: () => {
        onMobileDragState(null);
        if (!didSwipeRef.current) {
          onToggleClickMenu(stepId);
        }
      },
      onPanResponderTerminate: () => {
        onMobileDragState(null);
      },
    });
  }, [
    stepId,
    total,
    onMobileMoveStep,
    onMobileDragState,
    onToggleClickMenu,
  ]);

  if (Platform.OS === "web") {
    return (
      <View
        {...({
          onMouseDown: (e: any) => onWebMouseDown(stepId, e),
        } as any)}
        style={[
          styles.subtaskGripBtn,
          {
            cursor: isDragging ? "grabbing" : "grab",
            userSelect: "none",
          } as any,
        ]}
      >
        <Ionicons
          name="ellipsis-vertical"
          size={15}
          color={isDragging ? "#E75246" : mutedText}
        />
      </View>
    );
  }

  return (
    <View {...panResponder.panHandlers} style={styles.subtaskGripBtn}>
      <Ionicons
        name="ellipsis-vertical"
        size={15}
        color={isDragging ? "#E75246" : mutedText}
      />
    </View>
  );
}

export type TaskAddPaneProps = {
  prefillDueDate?: string;
  prefillTitle?: string;
  prefillDescription?: string;
  prefillPriority?: string;
  prefillEffort?: string;
  prefillDueTime?: string;
  prefillStatus?: string;
  prefillRecurrence?: string;
  prefillRecurrenceDays?: number[];
  prefillSteps?: TaskStep[];
  selectedCategory?: string;
  projectId?: string;
  projectOwnerId?: string;
  projectName?: string;
  projectIconColor?: string;
  memberEmails?: string[];
  embedded?: boolean;
  isExpanded?: boolean;
  onSubscribeFocus?: (cb: () => void) => () => void;
  onToggleExpand?: () => void;
  onClose?: () => void;
  onTaskCreated?: (newTask: TaskItem) => void;
  onDraftChange?: (draft: { title: string; dueDate: string }) => void;
};

export function TaskAddPane({
  prefillDueDate,
  prefillTitle,
  prefillDescription,
  prefillPriority,
  prefillEffort,
  prefillDueTime,
  prefillStatus,
  prefillRecurrence,
  prefillRecurrenceDays,
  prefillSteps,
  selectedCategory,
  projectId,
  projectOwnerId,
  projectName = "Personal to-dos",
  projectIconColor = "#89A8F6",
  memberEmails,
  embedded = false,
  isExpanded = false,
  onSubscribeFocus,
  onToggleExpand,
  onClose,
  onTaskCreated,
  onDraftChange,
}: TaskAddPaneProps) {
  const { isDarkmode } = useTheme();
  const isDark = Boolean(isDarkmode);
  const { width: windowWidth } = useWindowDimensions();
  const isMobile = windowWidth < MOBILE_BREAKPOINT;
  const isFlushPane = embedded && (!isExpanded || isMobile);

  const currentUser = useMemo(() => {
    try {
      return auth.currentUser;
    } catch {
      return null;
    }
  }, []);

  const currentUserDisplayName =
    currentUser?.displayName || currentUser?.email || "User";
  const currentUserInitials = getUserInitials(currentUserDisplayName) || "SL";

  // Core Asana task fields
  const [taskTitle, setTaskTitle] = useState<string>(() => prefillTitle || "");
  const [taskDescription, setTaskDescription] = useState<string>(
    () => prefillDescription || ""
  );
  const [assignee, setAssignee] = useState<string>("");
  const [taskStartDate, setTaskStartDate] = useState<string>("");
  const [dueDate, setDueDate] = useState<string>(() => prefillDueDate || "");
  const [startTime, setStartTime] = useState<string>("");
  const [dueTime, setDueTime] = useState<string>(() => prefillDueTime || "");
  const [recurrence, setRecurrence] = useState<string>(
    () => prefillRecurrence || "None"
  );
  const [recurrenceDays, setRecurrenceDays] = useState<number[]>(
    () => (Array.isArray(prefillRecurrenceDays) ? prefillRecurrenceDays : [])
  );
  const [status, setStatus] = useState<string>(() => prefillStatus || "To Do");
  const [priority, setPriority] = useState<string>(() => prefillPriority || "");
  const [effort, setEffort] = useState<string>(() => prefillEffort || "");
  const [category, setCategory] = useState<string>("");

  // Subtasks + 3-dots Drag/Swipe Reordering State
  const [steps, setSteps] = useState<TaskStep[]>(() =>
    Array.isArray(prefillSteps) ? prefillSteps : []
  );
  const [generatingSubtasks, setGeneratingSubtasks] = useState<boolean>(false);
  const [focusedStepId, setFocusedStepId] = useState<string | null>(null);
  const [draggingStepId, setDraggingStepId] = useState<string | null>(null);
  const [reorderMenuStepId, setReorderMenuStepId] = useState<string | null>(
    null
  );
  const stepsRef = useRef<TaskStep[]>(steps);
  const subtaskRowDomNodesRef = useRef<Record<string, any>>({});

  useEffect(() => {
    stepsRef.current = steps;
  }, [steps]);

  // Universal Multi-Document Attachments
  const [attachments, setAttachments] = useState<LocalPickedAttachment[]>([]);

  // Initial Comments + Sort + @ Mention State
  const [commentSortOrder, setCommentSortOrder] =
    useState<CommentSortOrder>("oldest");
  const [commentInput, setCommentInput] = useState<string>("");
  const [commentFocused, setCommentFocused] = useState<boolean>(false);
  const [showMentionPopup, setShowMentionPopup] = useState<boolean>(false);
  const [mentionQuery, setMentionQuery] = useState<string>("");
  const [initialComments, setInitialComments] = useState<TaskComment[]>([]);
  const commentInputRef = useRef<any>(null);
  const {
    scrollViewRef,
    scrollCommentIntoView,
    handleCommentFocus,
    handleCommentBlur,
    handleScrollLayout,
    handleScrollContentSizeChange,
  } = useCommentKeyboardScroll(
    Platform.OS !== "web" || windowWidth < MOBILE_BREAKPOINT
  );

  const sortedInitialComments = useMemo(() => {
    const copy = [...initialComments];
    copy.sort((a, b) =>
      commentSortOrder === "oldest"
        ? a.createdAt - b.createdAt
        : b.createdAt - a.createdAt
    );
    return copy;
  }, [initialComments, commentSortOrder]);

  // UI & Editable Shared Option Lists
  const [projectsExpanded, setProjectsExpanded] = useState<boolean>(true);
  const [openPopover, setOpenPopover] = useState<OpenPopoverType>(null);
  const [attributeOptions, setAttributeOptions] = useState<AttributeOptionsMap>(
    () => loadSavedAttributeOptions()
  );
  const [customAssignees, setCustomAssignees] = useState<string[]>(() =>
    loadSavedAssignees()
  );
  const [deletedAssignees, setDeletedAssignees] = useState<string[]>([]);
  const [loading, setLoading] = useState<boolean>(false);

  const themeColors = useTaskThemeColors();

  // Sync prefillDueDate / selectedCategory props when they change
  // (adjusted during render, not in an effect, to avoid an extra render pass)
  const [syncedDueDateProp, setSyncedDueDateProp] = useState(prefillDueDate);
  if (prefillDueDate !== syncedDueDateProp) {
    setSyncedDueDateProp(prefillDueDate);
    if (prefillDueDate !== undefined) setDueDate(prefillDueDate);
  }
  const [syncedCategoryProp, setSyncedCategoryProp] = useState<string | undefined>(undefined);
  if (selectedCategory !== syncedCategoryProp) {
    setSyncedCategoryProp(selectedCategory);
    const name = parseCategoryParam(selectedCategory);
    if (name) setCategory(name);
  }

  // Notify parent of live draft title/date (for Calendar inline preview)
  useEffect(() => {
    onDraftChange?.({ title: taskTitle, dueDate });
  }, [taskTitle, dueDate, onDraftChange]);


  // Refresh shared editable options when parent screen focuses
  useEffect(() => {
    if (!onSubscribeFocus) return;
    return onSubscribeFocus(() => {
      setAttributeOptions(loadSavedAttributeOptions());
      setCustomAssignees(loadSavedAssignees());
    });
  }, [onSubscribeFocus]);

  // Dismiss popovers on Escape key on Web
  useEffect(() => {
    if (Platform.OS !== "web" || typeof window === "undefined") return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpenPopover(null);
        setReorderMenuStepId(null);
        setShowMentionPopup(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const assigneeOptions = useMemo(() => {
    const deletedLower = new Set(deletedAssignees.map((d) => d.toLowerCase()));
    const map = new Map<string, string>();
    const pushName = (name?: string | null) => {
      const trimmed = (name ?? "").trim();
      if (!trimmed) return;
      const key = trimmed.toLowerCase();
      if (deletedLower.has(key)) return;
      if (!map.has(key)) map.set(key, trimmed);
    };
    pushName(currentUserDisplayName);
    customAssignees.forEach((a) => pushName(a));
    return Array.from(map.values());
  }, [currentUserDisplayName, customAssignees, deletedAssignees]);

  const handleAddAttributeOption = useCallback(
    (
      field: AttributeFieldKey,
      label: string,
      swatch: { bg: string; text: string }
    ) => {
      const trimmed = label.trim();
      if (!trimmed) return;
      setAttributeOptions((prev) => {
        const exists = prev[field].some(
          (o) => o.label.toLowerCase() === trimmed.toLowerCase()
        );
        if (exists) return prev;
        const next: AttributeOptionsMap = {
          ...prev,
          [field]: [
            ...prev[field],
            {
              id: `${field}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              label: trimmed,
              bg: swatch.bg,
              text: swatch.text,
            },
          ],
        };
        saveAttributeOptions(next);
        return next;
      });
    },
    []
  );

  const handleDeleteAttributeOption = useCallback(
    (field: AttributeFieldKey, optionId: string) => {
      setAttributeOptions((prev) => {
        const next: AttributeOptionsMap = {
          ...prev,
          [field]: prev[field].filter((o) => o.id !== optionId),
        };
        saveAttributeOptions(next);
        return next;
      });
    },
    []
  );

  const handleAddAssigneeOption = useCallback((name: string) => {
    const trimmed = name.trim();
    if (!trimmed) return;
    setDeletedAssignees((prev) =>
      prev.filter((d) => d.toLowerCase() !== trimmed.toLowerCase())
    );
    setCustomAssignees((prev) => {
      if (prev.some((a) => a.toLowerCase() === trimmed.toLowerCase())) {
        return prev;
      }
      const next = [...prev, trimmed];
      saveAssignees(next);
      return next;
    });
  }, []);

  const handleDeleteAssigneeOption = useCallback((name: string) => {
    const lower = name.trim().toLowerCase();
    setDeletedAssignees((prev) =>
      prev.some((d) => d.toLowerCase() === lower) ? prev : [...prev, name]
    );
    setCustomAssignees((prev) => {
      const next = prev.filter((a) => a.toLowerCase() !== lower);
      saveAssignees(next);
      return next;
    });
  }, []);

  // Zero-cost local keyword inference for "Auto-fill field value" (Rule 3)
  const handleAutoFillField = useCallback(
    (field: AttributeFieldKey) => {
      const combined = `${taskTitle} ${taskDescription}`.toLowerCase();
      const pickMatchingOption = (preferred: string): string => {
        const match = attributeOptions[field].find(
          (o) => o.label.toLowerCase() === preferred.toLowerCase()
        );
        return match
          ? match.label
          : attributeOptions[field][0]?.label || preferred;
      };

      if (field === "priority") {
        if (
          /\b(urgent|asap|critical|exam|deadline|due|fyp|final)\b/.test(combined)
        ) {
          setPriority(pickMatchingOption("High"));
        } else if (
          /\b(review|prepare|plan|report|meeting|assignment)\b/.test(combined)
        ) {
          setPriority(pickMatchingOption("Medium"));
        } else {
          setPriority(pickMatchingOption("Low"));
        }
        return;
      }

      if (field === "effort") {
        if (
          /\b(project|fyp|report|reorganize|research|refactor|build)\b/.test(
            combined
          )
        ) {
          setEffort(pickMatchingOption("Large"));
        } else if (
          /\b(call|email|pay|schedule|book|buy|return)\b/.test(combined)
        ) {
          setEffort(pickMatchingOption("Small"));
        } else {
          setEffort(pickMatchingOption("Medium"));
        }
        return;
      }

      if (field === "category") {
        if (
          /\b(bill|pay|bank|budget|tax|insurance|finance|money)\b/.test(
            combined
          )
        ) {
          setCategory(pickMatchingOption("Finance"));
        } else if (
          /\b(dentist|doctor|gym|workout|health|medicine|run)\b/.test(combined)
        ) {
          setCategory(pickMatchingOption("Health"));
        } else if (
          /\b(assignment|study|exam|lecture|fyp|quiz|class|course)\b/.test(
            combined
          )
        ) {
          setCategory(pickMatchingOption("Study"));
        } else if (
          /\b(closet|clean|home|house|kitchen|laundry|room)\b/.test(combined)
        ) {
          setCategory(pickMatchingOption("Home"));
        } else if (
          /\b(order|errand|grocer|pickup|delivery|return)\b/.test(combined)
        ) {
          setCategory(pickMatchingOption("Errands"));
        } else if (
          /\b(report|meeting|client|code|deploy|work)\b/.test(combined)
        ) {
          setCategory(pickMatchingOption("Work"));
        } else {
          setCategory(pickMatchingOption("Personal"));
        }
      }
    },
    [taskTitle, taskDescription, attributeOptions]
  );

  // Status & Subtasks Synchronization
  const calculateProgress = (
    currentSteps: TaskStep[],
    currentStatus: string
  ): number => {
    const validSteps = currentSteps.filter((s) => s.title.trim().length > 0);
    if (validSteps.length > 0) {
      const completedCount = validSteps.filter((s) => s.completed).length;
      return Math.round((completedCount / validSteps.length) * 100);
    }
    if (currentStatus === "Completed") return 100;
    if (currentStatus === "In Progress") return 50;
    return 0;
  };

  const syncStatusFromSteps = (nextSteps: TaskStep[]) => {
    const validSteps = nextSteps.filter((s) => s.title.trim().length > 0);
    if (validSteps.length === 0) return;
    const completedCount = validSteps.filter((s) => s.completed).length;
    if (completedCount === 0) setStatus("To Do");
    else if (completedCount === validSteps.length) setStatus("Completed");
    else setStatus("In Progress");
  };

  const handleStatusChange = (newStatus: string) => {
    setStatus(newStatus);
    if (steps.length === 0) return;

    if (newStatus === "Completed") {
      setSteps((prev) => prev.map((step) => ({ ...step, completed: true })));
    } else if (newStatus === "To Do") {
      setSteps((prev) => prev.map((step) => ({ ...step, completed: false })));
    } else if (newStatus === "In Progress") {
      const completedCount = steps.filter((s) => s.completed).length;
      if (completedCount === 0 || completedCount === steps.length) {
        setSteps((prev) =>
          prev.map((step, idx) => ({ ...step, completed: idx === 0 }))
        );
      }
    }
  };

  const handleAddInlineSubtask = () => {
    const newId = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const newStep: TaskStep = {
      id: newId,
      title: "",
      completed: status === "Completed",
    };
    setSteps((prev) => [...prev, newStep]);
    setFocusedStepId(newId);
  };

  const handleChangeSubtaskTitle = (id: string, text: string) => {
    setSteps((prev) =>
      prev.map((step) => (step.id === id ? { ...step, title: text } : step))
    );
  };

  const handleToggleSubtask = (id: string) => {
    const nextSteps = steps.map((step) =>
      step.id === id ? { ...step, completed: !step.completed } : step
    );
    setSteps(nextSteps);
    syncStatusFromSteps(nextSteps);
  };

  const handleRemoveSubtask = (id: string) => {
    setReorderMenuStepId((prev) => (prev === id ? null : prev));
    const nextSteps = steps.filter((step) => step.id !== id);
    setSteps(nextSteps);
    syncStatusFromSteps(nextSteps);
  };

  const handleMoveSubtask = useCallback((fromIdx: number, toIdx: number) => {
    setSteps((prev) => {
      if (
        fromIdx < 0 ||
        toIdx < 0 ||
        fromIdx >= prev.length ||
        toIdx >= prev.length ||
        fromIdx === toIdx
      ) {
        return prev;
      }
      const next = [...prev];
      const [moved] = next.splice(fromIdx, 1);
      next.splice(toIdx, 0, moved);
      return next;
    });
  }, []);

  // Web 3-Dots Vertical Drag / Swap + Click Menu Fallback
  const handleWebStartStepDrag = useCallback(
    (stepId: string, mouseEvent: any) => {
      if (Platform.OS !== "web" || typeof window === "undefined") return;
      if (mouseEvent.button !== undefined && mouseEvent.button !== 0) return;
      if (typeof mouseEvent.stopPropagation === "function") {
        mouseEvent.stopPropagation();
      }
      if (typeof mouseEvent.preventDefault === "function") {
        mouseEvent.preventDefault();
      }

      const startY = mouseEvent.clientY ?? 0;
      let didDrag = false;

      const onWindowMouseMove = (moveEvt: MouseEvent) => {
        const dy = moveEvt.clientY - startY;
        if (!didDrag) {
          if (Math.abs(dy) < 5) return;
          didDrag = true;
          setReorderMenuStepId(null);
          setDraggingStepId(stepId);
        }

        const currentSteps = stepsRef.current;
        const currentIdx = currentSteps.findIndex((s) => s.id === stepId);
        if (currentIdx < 0) return;

        let targetIdx = currentIdx;
        for (let i = 0; i < currentSteps.length; i++) {
          const rowNode = subtaskRowDomNodesRef.current[currentSteps[i].id];
          if (rowNode && typeof rowNode.getBoundingClientRect === "function") {
            const rect = rowNode.getBoundingClientRect();
            const midY = rect.top + rect.height / 2;
            if (i < currentIdx && moveEvt.clientY < midY) {
              targetIdx = i;
              break;
            }
            if (i > currentIdx && moveEvt.clientY > midY) {
              targetIdx = i;
            }
          }
        }

        if (targetIdx !== currentIdx) {
          handleMoveSubtask(currentIdx, targetIdx);
        }
      };

      const onWindowMouseUp = () => {
        window.removeEventListener("mousemove", onWindowMouseMove);
        window.removeEventListener("mouseup", onWindowMouseUp);
        setDraggingStepId(null);

        if (!didDrag) {
          setReorderMenuStepId((prev) => (prev === stepId ? null : stepId));
        }
      };

      window.addEventListener("mousemove", onWindowMouseMove);
      window.addEventListener("mouseup", onWindowMouseUp);
    },
    [handleMoveSubtask]
  );

  const handleToggleSubtaskClickMenu = useCallback((stepId: string) => {
    setReorderMenuStepId((prev) => (prev === stepId ? null : stepId));
  }, []);

  // @ Mention Logic & Notification Count
  const mentionSuggestions = useMemo<MentionSuggestion[]>(() => {
    const all: MentionSuggestion[] = [
      ...assigneeOptions.map((person) => ({
        id: `teammate-${person}`,
        label: person,
        subtitle: "Teammate",
        kind: "teammate" as const,
      })),
      {
        id: "project-personal",
        label: projectName,
        subtitle: "Project",
        kind: "project" as const,
      },
      ...steps
        .filter((s) => s.title.trim().length > 0)
        .map((s) => ({
          id: `subtask-${s.id}`,
          label: s.title.trim(),
          subtitle: "Subtask",
          kind: "subtask" as const,
        })),
    ];

    const q = mentionQuery.trim().toLowerCase();
    if (!q) return all;
    return all.filter(
      (item) =>
        item.label.toLowerCase().includes(q) ||
        item.subtitle.toLowerCase().includes(q)
    );
  }, [assigneeOptions, projectName, steps, mentionQuery]);

  const notifiedPeopleCount = useMemo(() => {
    const allText = [
      commentInput,
      ...initialComments.map((c) => c.commentText),
    ]
      .join(" ")
      .toLowerCase();

    const matched = new Set<string>();
    assigneeOptions.forEach((person) => {
      if (allText.includes(`@${person.toLowerCase()}`)) {
        matched.add(person.toLowerCase());
      }
    });
    return matched.size;
  }, [commentInput, initialComments, assigneeOptions]);

  const handleCommentTextChange = (text: string) => {
    setCommentInput(text);
    const match = text.match(/(?:^|\s)@([^\s@]*)$/);
    if (match) {
      setShowMentionPopup(true);
      setMentionQuery(match[1] || "");
    } else if (showMentionPopup) {
      setShowMentionPopup(false);
      setMentionQuery("");
    }
  };

  const handleClickAtButton = () => {
    setCommentFocused(true);
    setCommentInput((prev) => {
      if (prev.endsWith("@")) return prev;
      const needsSpace = prev.length > 0 && !/\s$/.test(prev);
      return `${prev}${needsSpace ? " " : ""}@`;
    });
    setMentionQuery("");
    setShowMentionPopup(true);
    commentInputRef.current?.focus();
  };

  const handleSelectMention = (item: MentionSuggestion) => {
    setCommentInput((prev) => {
      if (/(?:^|\s)@[^\s@]*$/.test(prev)) {
        return prev.replace(/(^|\s)@[^\s@]*$/, `$1@${item.label} `);
      }
      const needsSpace = prev.length > 0 && !/\s$/.test(prev);
      return `${prev}${needsSpace ? " " : ""}@${item.label} `;
    });
    setShowMentionPopup(false);
    setMentionQuery("");
    commentInputRef.current?.focus();
  };

  const handleAddInitialComment = () => {
    const trimmed = commentInput.trim();
    if (!trimmed) return;
    const newComment: TaskComment = {
      id: `cmt_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      commentText: trimmed,
      CreatedUserId: currentUser?.uid || "local",
      CreatedUserName: currentUserDisplayName,
      createdAt: Date.now(),
    };
    setInitialComments((prev) => [...prev, newComment]);
    setCommentInput("");
    setShowMentionPopup(false);
    setMentionQuery("");
    scrollCommentIntoView(80);
  };

  // Universal Document Picker (All File Types: PDF, DOCX, XLSX, PPTX, TXT, ZIP, Images, etc.)
  const pickDocument = async () => {
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: "*/*",
        copyToCacheDirectory: true,
        multiple: true,
      });

      if (!result.canceled && Array.isArray(result.assets)) {
        const newlyPicked: LocalPickedAttachment[] = result.assets.map(
          (asset) => ({
            id: `att_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            name: asset.name || "Document",
            uri: asset.uri,
            mimeType: asset.mimeType || "application/octet-stream",
            fileTypeLabel: getFileTypeLabel(asset.name, asset.mimeType),
            size: asset.size,
            file: asset.file,
          })
        );
        setAttachments((prev) => [...prev, ...newlyPicked]);
      }
    } catch (error) {
      console.error("Document picker error:", error);
      showMessage(
        "Attachment error",
        "Couldn't pick document. Please try again."
      );
    }
  };

  const handleDownloadOrPreviewLocalAttachment = async (
    att: LocalPickedAttachment
  ) => {
    if (Platform.OS === "web" && typeof document !== "undefined") {
      try {
        const href = att.file ? URL.createObjectURL(att.file) : att.uri;
        const link = document.createElement("a");
        link.href = href;
        link.download = att.name;
        link.target = "_blank";
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        if (att.file) {
          setTimeout(() => URL.revokeObjectURL(href), 2000);
        }
        return;
      } catch {
        // Fallback below
      }
    }
    try {
      await Linking.openURL(att.uri);
    } catch {
      showMessage("Attachment", `${att.name} (${att.fileTypeLabel})`);
    }
  };

  const uploadSingleAttachment = async (
    att: LocalPickedAttachment,
    userId: string
  ): Promise<TaskAttachment> => {
    const storage = getStorage();
    const safeName = (att.name || `file_${Date.now()}`).replace(
      /[^a-zA-Z0-9._-]/g,
      "_"
    );
    const fileRef = ref(storage, `Task/${userId}_${Date.now()}_${safeName}`);

    if (att.file) {
      const snapshot = await uploadBytes(fileRef, att.file, {
        contentType: att.mimeType || att.file.type || "application/octet-stream",
      });
      const url = await getDownloadURL(snapshot.ref);
      return {
        id: att.id,
        name: att.name,
        url,
        mimeType: att.mimeType,
        fileTypeLabel: att.fileTypeLabel,
        size: att.size,
      };
    }

    const response = await fetch(att.uri);
    const blob = await response.blob();
    try {
      const snapshot = await uploadBytes(fileRef, blob, {
        contentType: att.mimeType || blob.type || "application/octet-stream",
      });
      const url = await getDownloadURL(snapshot.ref);
      return {
        id: att.id,
        name: att.name,
        url,
        mimeType: att.mimeType,
        fileTypeLabel: att.fileTypeLabel,
        size: att.size,
      };
    } finally {
      const closeable = blob as Blob & { close?: () => void };
      closeable.close?.();
    }
  };

  const handleSubmit = async () => {
    if (loading) return;

    const trimmedTitle = taskTitle.trim();
    if (!trimmedTitle) {
      showMessage("Validation", "Please write a task name.");
      return;
    }

    if (dueDate.trim() && !parseDDMMYYYYToDate(dueDate)) {
      showMessage("Validation", "Please select a valid due date.");
      return;
    }

    if (taskStartDate.trim() && !parseDDMMYYYYToDate(taskStartDate)) {
      showMessage("Validation", "Please select a valid start date.");
      return;
    }

    const parsedStartObj = parseDDMMYYYYToDate(taskStartDate);
    const parsedDueObj = parseDDMMYYYYToDate(dueDate);
    if (
      parsedStartObj &&
      parsedDueObj &&
      getStartOfDayMs(parsedStartObj) > getStartOfDayMs(parsedDueObj)
    ) {
      showMessage(
        "Validation",
        "Start date cannot be later than due date."
      );
      return;
    }

    if (startTime.trim() && !parseFlexibleTimeInput(startTime)) {
      showMessage("Validation", "Please enter a valid start time (HH:MM).");
      return;
    }

    if (dueTime.trim() && !parseFlexibleTimeInput(dueTime)) {
      showMessage("Validation", "Please enter a valid due time (HH:MM).");
      return;
    }

    const activeUser = auth.currentUser;
    if (!activeUser) {
      showMessage("Login required", "Please sign in first.");
      return;
    }

    try {
      setLoading(true);
      const currentTime = Date.now();

      const cleanedSteps = steps
        .map((s) => ({ ...s, title: s.title.trim() }))
        .filter((s) => s.title.length > 0);

      const finalComments = [...initialComments];
      if (commentInput.trim()) {
        finalComments.push({
          id: `cmt_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          commentText: commentInput.trim(),
          CreatedUserId: activeUser.uid,
          CreatedUserName: currentUserDisplayName,
          createdAt: currentTime,
        });
      }

      const uploadedAttachments: TaskAttachment[] = [];
      for (const att of attachments) {
        const uploaded = await uploadSingleAttachment(att, activeUser.uid);
        uploadedAttachments.push(uploaded);
      }

      const primaryAttachment = uploadedAttachments[0];
      const computedProgress = calculateProgress(cleanedSteps, status);
      const resolvedEstimatedMins = effort
        ? mapEffortLabelToMinutes(effort)
        : 60;

      let resolvedStartTimestamp = currentTime;
      if (parsedStartObj) {
        const startCopy = new Date(parsedStartObj.getTime());
        const normalizedStartTime = parseFlexibleTimeInput(startTime);
        if (normalizedStartTime) {
          const [sh, sm] = normalizedStartTime.split(":").map(Number);
          startCopy.setHours(sh, sm, 0, 0);
        }
        resolvedStartTimestamp = startCopy.getTime();
      }

      const normalizedDueTime = dueTime.trim()
        ? parseFlexibleTimeInput(dueTime) || dueTime.trim()
        : "";
      const normalizedStartTime = startTime.trim()
        ? parseFlexibleTimeInput(startTime) || startTime.trim()
        : "";

      const normalizedMemberEmails = Array.from(
        new Set(
          [
            ...(Array.isArray(memberEmails) ? memberEmails : []),
            activeUser.email || "",
          ]
            .map((e) => e.trim().toLowerCase())
            .filter(Boolean)
        )
      );

      const taskPayload = {
        taskTitle: trimmedTitle,
        taskDescription: taskDescription.trim(),
        steps: cleanedSteps,
        category: category.trim(),
        priority: priority.trim(),
        effort: effort.trim(),
        status,
        recurrence: recurrence || "None",
        recurrenceDays: recurrence === "Weekly" ? recurrenceDays : [],
        taskStartDate: taskStartDate.trim(),
        startTime: normalizedStartTime,
        dueDate: dueDate.trim(),
        dueTime: normalizedDueTime,
        reminderTime: normalizedDueTime || "-",
        estimatedMinutes: resolvedEstimatedMins,
        progressPercent: computedProgress,
        attachmentURL: primaryAttachment?.url || "",
        attachmentName: primaryAttachment?.name || "",
        attachmentType: primaryAttachment?.fileTypeLabel || "",
        attachments: uploadedAttachments,
        startDate: resolvedStartTimestamp,
        updatedDate: currentTime,
        comments: finalComments,
        projectId: (projectId || "").trim() || "personal_todos",
        projectOwnerId: (projectOwnerId || "").trim() || activeUser.uid,
        memberEmails: normalizedMemberEmails,
        CreatedUser: {
          CreatedUserId: activeUser.uid,
          CreatedUserName:
            assignee.trim() ||
            activeUser.displayName ||
            activeUser.email ||
            "User",
          CreatedUserPhoto: activeUser.photoURL || null,
        },
      };

      const docRef = await addDoc(collection(db, "Task"), taskPayload);

      onTaskCreated?.({ key: docRef.id, ...taskPayload });
    } catch (error) {
      showMessage(
        "Save failed",
        error instanceof Error
          ? error.message
          : "Something went wrong while adding the task."
      );
    } finally {
      setLoading(false);
    }
  };

  const isCompleted = status === "Completed";
  const statusDisplayLabel =
    STATUS_ITEMS.find((s) => s.value === status)?.label || "To do";
  const priorityTag = resolveAttributeTag("priority", priority, attributeOptions);
  const effortTag = resolveAttributeTag("effort", effort, attributeOptions);
  const categoryTag = resolveAttributeTag("category", category, attributeOptions);
  const completedStepsCount = steps.filter((s) => s.completed).length;

  const dueDateDisplay = useMemo(
    () =>
      getDueDateRowDisplay(
        taskStartDate,
        dueDate,
        startTime,
        dueTime,
        themeColors
      ),
    [taskStartDate, dueDate, startTime, dueTime, themeColors]
  );

  const handleClearDueSchedule = useCallback(() => {
    setTaskStartDate("");
    setDueDate("");
    setStartTime("");
    setDueTime("");
    setRecurrence("None");
    setRecurrenceDays([]);
  }, []);

  const effectiveWidth =
    embedded && !isExpanded
      ? windowWidth >= 640
        ? Math.round(windowWidth * 0.5)
        : Math.round(windowWidth * 0.65)
      : windowWidth;
  const isNarrowScreen = effectiveWidth < 520;
  const duePopoverWidth = isNarrowScreen
    ? Math.max(264, Math.min(308, effectiveWidth - 52))
    : 308;

  const isCustomFieldPopoverOpen =
    openPopover === "priority" ||
    openPopover === "effort" ||
    openPopover === "category";

  const togglePopover = (target: OpenPopoverType) => {
    setReorderMenuStepId(null);
    setShowMentionPopup(false);
    setOpenPopover((prev) => (prev === target ? null : target));
  };

  const renderCustomFieldRow = (
    field: AttributeFieldKey,
    label: string,
    currentVal: string,
    tag: { label: string; bg: string; text: string } | null,
    isLastRow: boolean
  ) => {
    const isRowActive = openPopover === field;
    return (
      <View
        key={field}
        style={[
          styles.customFieldRow,
          {
            borderBottomColor: themeColors.borderColor,
            borderBottomWidth: isLastRow ? 0 : 1,
            zIndex: isRowActive ? 6000 : 1,
          },
        ]}
      >
        <View
          style={[
            styles.customFieldLabelCell,
            { borderRightColor: themeColors.borderColor },
          ]}
        >
          <Ionicons
            name="chevron-down-circle-outline"
            size={14}
            color={themeColors.mutedText}
            style={{ marginRight: 7 }}
          />
          <NativeText
            style={{
              color: themeColors.mutedText,
              fontSize: 12.5,
              fontWeight: "500",
            }}
          >
            {label}
          </NativeText>
        </View>

        <View
          {...(Platform.OS === "web"
            ? ({ onMouseDown: stopWebEventPropagation } as any)
            : {})}
          style={[
            styles.customFieldValueCellWrap,
            { zIndex: isRowActive ? 6000 : 1 },
          ]}
        >
          <Pressable
            onPress={() => togglePopover(field)}
            style={[
              styles.customFieldValueBtn,
              {
                borderColor: isRowActive ? "#E75246" : "transparent",
                backgroundColor: isRowActive
                  ? isDark
                    ? "rgba(231, 82, 70, 0.08)"
                    : "#FFFFFF"
                  : "transparent",
              },
            ]}
          >
            {tag ? (
              <View style={[styles.attrPill, { backgroundColor: tag.bg }]}>
                <NativeText
                  style={{
                    color: tag.text,
                    fontSize: 11.5,
                    fontWeight: "700",
                  }}
                >
                  {tag.label}
                </NativeText>
              </View>
            ) : (
              <NativeText style={{ color: themeColors.mutedText, fontSize: 13 }}>
                —
              </NativeText>
            )}
          </Pressable>

          {isRowActive ? (
            <View style={styles.customFieldDropdownAnchor}>
              <AsanaAttributeDropdown
                field={field}
                currentValue={currentVal}
                options={attributeOptions[field]}
                themeColors={themeColors}
                onSelect={(val) => {
                  if (field === "priority") setPriority(val);
                  else if (field === "effort") setEffort(val);
                  else setCategory(val);
                }}
                onAddOption={handleAddAttributeOption}
                onDeleteOption={handleDeleteAttributeOption}
                onAutoFill={() => handleAutoFillField(field)}
                onClose={() => setOpenPopover(null)}
              />
            </View>
          ) : null}
        </View>
      </View>
    );
  };

  return (
    <ScrollView
      ref={scrollViewRef}
      onLayout={handleScrollLayout}
      onContentSizeChange={handleScrollContentSizeChange}
      scrollEnabled={!draggingStepId}
      style={{
        flex: 1,
        backgroundColor: isFlushPane
          ? themeColors.cardSurface
          : themeColors.pageBackground,
      }}
      contentContainerStyle={[
        styles.pageScrollContent,
        {
          backgroundColor: isFlushPane
            ? themeColors.cardSurface
            : themeColors.pageBackground,
          padding: isFlushPane ? 0 : 16,
          paddingBottom: isMobile && commentFocused ? 12 : 64,
          alignItems: isFlushPane ? "stretch" : "center",
        },
      ]}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode={Platform.OS === "ios" ? "interactive" : "on-drag"}
    >
      <View
        {...(Platform.OS === "web"
          ? ({
              onMouseDown: () => {
                if (openPopover) setOpenPopover(null);
                if (reorderMenuStepId) setReorderMenuStepId(null);
                if (showMentionPopup) setShowMentionPopup(false);
              },
            } as any)
          : {})}
        style={[
          styles.asanaPaneCard,
          {
            backgroundColor: themeColors.cardSurface,
            borderColor: themeColors.borderColor,
          },
          isFlushPane
            ? {
                maxWidth: "100%",
                borderRadius: 0,
                borderWidth: 0,
                shadowOpacity: 0,
                elevation: 0,
              }
            : null,
        ]}
      >
        {/* 1. Asana Top Action Bar (Desktop: [✓ Mark complete] ... [ER +] [⤢] [Create Task] [✕] | Mobile: single balanced row with [✕] top-right) */}
        <View
          style={[
            styles.asanaPaneTopBar,
            { borderBottomColor: themeColors.borderColor },
            isMobile && {
              flexWrap: "nowrap",
              paddingHorizontal: 14,
              paddingVertical: 10,
              gap: 8,
            },
          ]}
        >
          <Pressable
            onPress={() =>
              handleStatusChange(isCompleted ? "To Do" : "Completed")
            }
            hitSlop={4}
            style={[
              styles.markCompleteBtn,
              isMobile && {
                borderRadius: 18,
                paddingHorizontal: 11,
                height: 34,
                paddingVertical: 0,
              },
              {
                backgroundColor: isCompleted
                  ? isDark
                    ? "rgba(94, 194, 130, 0.2)"
                    : "#ECFDF5"
                  : themeColors.cardSurface,
                borderColor: isCompleted
                  ? "#5EC282"
                  : themeColors.borderColor,
              },
            ]}
          >
            <Ionicons
              name="checkmark"
              size={15}
              color={isCompleted ? "#2E9E5B" : themeColors.mutedText}
              style={{ marginRight: 5 }}
            />
            <NativeText
              numberOfLines={1}
              style={{
                color: isCompleted ? "#2E9E5B" : themeColors.fieldText,
                fontSize: 12.5,
                fontWeight: "600",
              }}
            >
              {isMobile
                ? isCompleted
                  ? "Done"
                  : "Complete"
                : isCompleted
                ? "Completed"
                : "Mark complete"}
            </NativeText>
          </Pressable>

          <View
            style={[
              styles.topBarRightActions,
              isMobile && { gap: 8, flexShrink: 0 },
            ]}
          >
            <Pressable
              accessibilityLabel="Assign task"
              hitSlop={4}
              {...(Platform.OS === "web"
                ? ({ onMouseDown: stopWebEventPropagation } as any)
                : {})}
              onPress={() => togglePopover("assignee")}
              style={[
                styles.topAvatarChip,
                { backgroundColor: themeColors.subtleSurface },
                isMobile && {
                  width: 34,
                  height: 34,
                  borderRadius: 17,
                  paddingHorizontal: 0,
                  paddingVertical: 0,
                  justifyContent: "center",
                },
              ]}
            >
              <View style={styles.asanaAvatarPink}>
                <NativeText style={styles.asanaAvatarText}>
                  {getUserInitials(assignee) || currentUserInitials}
                </NativeText>
              </View>
              {!isMobile ? (
                <Ionicons
                  name="add"
                  size={14}
                  color={themeColors.mutedText}
                  style={{ marginLeft: 3 }}
                />
              ) : null}
            </Pressable>

            {embedded && onToggleExpand ? (
              <Pressable
                onPress={onToggleExpand}
                accessibilityLabel={
                  isExpanded
                    ? "Restore half right screen"
                    : "Enlarge to full screen"
                }
                style={[
                  styles.topIconBtn,
                  {
                    borderColor: isExpanded
                      ? "#E75246"
                      : themeColors.borderColor,
                    backgroundColor: isExpanded
                      ? isDark
                        ? "rgba(231, 82, 70, 0.22)"
                        : "#E0ECFF"
                      : "transparent",
                  },
                ]}
              >
                <Ionicons
                  name={isExpanded ? "contract-outline" : "expand-outline"}
                  size={16}
                  color={isExpanded ? "#E75246" : themeColors.mutedText}
                />
              </Pressable>
            ) : null}

            <Pressable
              disabled={loading || !taskTitle.trim()}
              onPress={() => void handleSubmit()}
              style={[
                styles.primarySaveBtn,
                isMobile && {
                  borderRadius: 18,
                  paddingHorizontal: 14,
                  height: 34,
                  paddingVertical: 0,
                  justifyContent: "center",
                },
                {
                  opacity: loading || !taskTitle.trim() ? 0.5 : 1,
                },
              ]}
            >
              <NativeText
                numberOfLines={1}
                style={{
                  color: "#FFFFFF",
                  fontSize: 12.5,
                  fontWeight: "700",
                }}
              >
                {loading
                  ? "Saving..."
                  : isMobile
                  ? "Create"
                  : "Create task"}
              </NativeText>
            </Pressable>

            {embedded && onClose ? (
              <Pressable
                onPress={onClose}
                hitSlop={6}
                accessibilityLabel="Close task panel"
                style={[
                  styles.topIconBtn,
                  {
                    borderColor: themeColors.borderColor,
                    backgroundColor: isMobile
                      ? themeColors.subtleSurface
                      : "transparent",
                  },
                  isMobile && {
                    width: 34,
                    height: 34,
                    borderRadius: 17,
                  },
                ]}
              >
                <Ionicons
                  name="close"
                  size={17}
                  color={isMobile ? themeColors.fieldText : themeColors.mutedText}
                />
              </Pressable>
            ) : null}
          </View>
        </View>

            {/* Main Pane Body */}
            <View
              style={[
                styles.asanaPaneBody,
                isMobile && { paddingHorizontal: 16 },
              ]}
            >
              {/* 2. Large Borderless Task Title Input ("Write a task name") */}
              <NativeTextInput
                placeholder="Write a task name"
                placeholderTextColor={themeColors.mutedText}
                value={taskTitle}
                onChangeText={setTaskTitle}
                autoCapitalize="sentences"
                style={[
                  styles.asanaTitleInput,
                  { color: themeColors.fieldText },
                  Platform.OS === "web" ? ({ outlineStyle: "none" } as any) : null,
                ]}
              />

              {/* 3. Asana Metadata Rows (Assignee, Due date) */}
              <View
                style={[
                  styles.metaSection,
                  {
                    zIndex:
                      openPopover === "assignee" || openPopover === "dueDate"
                        ? 6000
                        : 10,
                  },
                ]}
              >
                {/* Row: Assignee */}
                <View
                  style={[
                    styles.metaRow,
                    { zIndex: openPopover === "assignee" ? 6000 : 4 },
                  ]}
                >
                  <NativeText
                    style={[styles.metaLabel, { color: themeColors.mutedText }]}
                  >
                    Assignee
                  </NativeText>
                  <View
                    {...(Platform.OS === "web"
                      ? ({ onMouseDown: stopWebEventPropagation } as any)
                      : {})}
                    style={{ position: "relative", flex: 1 }}
                  >
                    <View style={styles.metaInlineFlexRow}>
                      <Pressable
                        onPress={() => togglePopover("assignee")}
                        style={styles.metaClickableValue}
                      >
                        {assignee.trim() ? (
                          <View style={styles.asanaAvatarPink}>
                            <NativeText style={styles.asanaAvatarText}>
                              {getUserInitials(assignee)}
                            </NativeText>
                          </View>
                        ) : (
                          <View
                            style={[
                              styles.dashedCircleIcon,
                              { borderColor: themeColors.mutedText },
                            ]}
                          >
                            <Ionicons
                              name="person-outline"
                              size={14}
                              color={themeColors.mutedText}
                            />
                          </View>
                        )}
                        <NativeText
                          style={{
                            color: assignee.trim()
                              ? themeColors.fieldText
                              : themeColors.mutedText,
                            fontSize: 13.5,
                            fontWeight: assignee.trim() ? "600" : "400",
                            marginLeft: 9,
                          }}
                        >
                          {assignee.trim() || "No assignee"}
                        </NativeText>
                      </Pressable>

                      {assignee.trim() ? (
                        <Pressable
                          onPress={() => setAssignee("")}
                          style={{ padding: 4, marginLeft: 4 }}
                        >
                          <Ionicons
                            name="close"
                            size={14}
                            color={themeColors.mutedText}
                          />
                        </Pressable>
                      ) : null}
                    </View>

                    {openPopover === "assignee" ? (
                      <View style={styles.metaPopoverAnchor}>
                        <AsanaAssigneeDropdown
                          currentAssignee={assignee}
                          assignees={assigneeOptions}
                          themeColors={themeColors}
                          onSelect={setAssignee}
                          onAddAssignee={handleAddAssigneeOption}
                          onDeleteAssignee={handleDeleteAssigneeOption}
                          onClose={() => setOpenPopover(null)}
                        />
                      </View>
                    ) : null}
                  </View>
                </View>

                {/* Row: Due date (Unified Asana Date, Time & Repeat Popover) */}
                <View
                  style={[
                    styles.metaRow,
                    {
                      zIndex: openPopover === "dueDate" ? 6000 : 3,
                    },
                  ]}
                >
                  <NativeText
                    style={[styles.metaLabel, { color: themeColors.mutedText }]}
                  >
                    Due date
                  </NativeText>
                  <View
                    {...(Platform.OS === "web"
                      ? ({ onMouseDown: stopWebEventPropagation } as any)
                      : {})}
                    style={{ position: "relative", flex: 1, minWidth: 0 }}
                  >
                    <View style={styles.metaDateControlsWrap}>
                      <Pressable
                        onPress={() => togglePopover("dueDate")}
                        style={[
                          styles.metaClickableValue,
                          { flexShrink: 1, minWidth: 0 },
                        ]}
                      >
                        <View
                          style={[
                            styles.dashedCircleIcon,
                            {
                              flexShrink: 0,
                              borderColor: dueDateDisplay.hasDate
                                ? dueDateDisplay.accentColor
                                : themeColors.mutedText,
                              borderStyle: dueDateDisplay.hasDate
                                ? "solid"
                                : "dashed",
                            },
                          ]}
                        >
                          <Ionicons
                            name="calendar-outline"
                            size={14}
                            color={
                              dueDateDisplay.hasDate
                                ? dueDateDisplay.accentColor
                                : themeColors.mutedText
                            }
                          />
                        </View>
                        <NativeText
                          style={{
                            flexShrink: 1,
                            color: dueDateDisplay.hasDate
                              ? dueDateDisplay.accentColor
                              : themeColors.mutedText,
                            fontSize: 13.5,
                            fontWeight: dueDateDisplay.hasDate ? "600" : "400",
                            marginLeft: 9,
                          }}
                        >
                          {dueDateDisplay.label}
                        </NativeText>
                        {recurrence !== "None" ? (
                          <Ionicons
                            name="repeat-outline"
                            size={14}
                            color={themeColors.mutedText}
                            style={{ marginLeft: 7 }}
                          />
                        ) : null}
                      </Pressable>

                      {dueDateDisplay.hasDate ? (
                        <Pressable
                          accessibilityLabel="Clear due date"
                          onPress={handleClearDueSchedule}
                          style={{ padding: 4 }}
                        >
                          <Ionicons
                            name="close"
                            size={15}
                            color={themeColors.mutedText}
                          />
                        </Pressable>
                      ) : null}
                    </View>

                    {openPopover === "dueDate" ? (
                      <View
                        style={[
                          styles.asanaDuePopoverAnchor,
                          {
                            width: duePopoverWidth,
                            left: isNarrowScreen ? -112 : 0,
                          },
                        ]}
                      >
                        <AsanaDueDatePopover
                          taskStartDate={taskStartDate}
                          dueDate={dueDate}
                          startTime={startTime}
                          dueTime={dueTime}
                          recurrence={recurrence}
                          recurrenceDays={recurrenceDays}
                          themeColors={themeColors}
                          onChangeStartDate={setTaskStartDate}
                          onChangeDueDate={setDueDate}
                          onChangeStartTime={setStartTime}
                          onChangeDueTime={setDueTime}
                          onChangeRecurrence={setRecurrence}
                          onChangeRecurrenceDays={setRecurrenceDays}
                          onClearAll={handleClearDueSchedule}
                        />
                      </View>
                    ) : null}
                  </View>
                </View>
              </View>

              {/* 4. Asana "Projects [1]" + "Personal to-dos [To do ⌄]" + Custom Fields Table */}
              <View
                style={[
                  styles.projectsBlock,
                  {
                    zIndex:
                      openPopover === "status" || isCustomFieldPopoverOpen
                        ? 5000
                        : 5,
                  },
                ]}
              >
                <View style={styles.projectsHeaderRow}>
                  <NativeText
                    style={{
                      color: themeColors.fieldText,
                      fontSize: 13,
                      fontWeight: "700",
                      marginRight: 6,
                    }}
                  >
                    Projects
                  </NativeText>
                  <View
                    style={[
                      styles.countPill,
                      { backgroundColor: themeColors.subtleSurface },
                    ]}
                  >
                    <NativeText
                      style={{
                        color: themeColors.mutedText,
                        fontSize: 11,
                        fontWeight: "600",
                      }}
                    >
                      1
                    </NativeText>
                  </View>
                </View>

                <View
                  style={[
                    styles.projectBannerRow,
                    {
                      backgroundColor: themeColors.subtleSurface,
                      borderColor: themeColors.borderColor,
                      borderBottomLeftRadius: projectsExpanded ? 0 : 8,
                      borderBottomRightRadius: projectsExpanded ? 0 : 8,
                      zIndex: openPopover === "status" ? 6000 : 10,
                    },
                  ]}
                >
                  <Pressable
                    onPress={() => setProjectsExpanded((prev) => !prev)}
                    style={styles.projectBannerLeft}
                  >
                    <Ionicons
                      name={projectsExpanded ? "caret-down" : "caret-forward"}
                      size={12}
                      color={themeColors.mutedText}
                      style={{ marginRight: 8 }}
                    />
                    <View
                      style={[
                        styles.projectBlueSquare,
                        { backgroundColor: projectIconColor },
                      ]}
                    />
                    <NativeText
                      style={{
                        color: themeColors.fieldText,
                        fontSize: 13,
                        fontWeight: "600",
                        marginRight: 10,
                      }}
                    >
                      {projectName}
                    </NativeText>
                  </Pressable>

                  <View
                    {...(Platform.OS === "web"
                      ? ({ onMouseDown: stopWebEventPropagation } as any)
                      : {})}
                    style={{ position: "relative", zIndex: 6000 }}
                  >
                    <Pressable
                      onPress={() => togglePopover("status")}
                      style={styles.statusInlineBtn}
                    >
                      <NativeText
                        style={{
                          color: themeColors.mutedText,
                          fontSize: 12.5,
                          fontWeight: "600",
                          marginRight: 3,
                        }}
                      >
                        {statusDisplayLabel}
                      </NativeText>
                      <Ionicons
                        name="chevron-down"
                        size={12}
                        color={themeColors.mutedText}
                      />
                    </Pressable>

                    {openPopover === "status" ? (
                      <View
                        style={[
                          styles.compactDropdownMenu,
                          {
                            top: 28,
                            left: 0,
                            backgroundColor: themeColors.cardSurface,
                            borderColor: themeColors.borderColor,
                          },
                        ]}
                      >
                        {STATUS_ITEMS.map((st) => {
                          const selected = status === st.value;
                          return (
                            <Pressable
                              key={st.value}
                              onPress={() => {
                                handleStatusChange(st.value);
                                setOpenPopover(null);
                              }}
                              style={styles.compactMenuRow}
                            >
                              <View style={{ width: 20 }}>
                                {selected ? (
                                  <Ionicons
                                    name="checkmark"
                                    size={14}
                                    color="#E75246"
                                  />
                                ) : null}
                              </View>
                              <NativeText
                                style={{
                                  color: themeColors.fieldText,
                                  fontSize: 13,
                                  fontWeight: selected ? "600" : "400",
                                }}
                              >
                                {st.label}
                              </NativeText>
                            </Pressable>
                          );
                        })}
                      </View>
                    ) : null}
                  </View>
                </View>

                {projectsExpanded ? (
                  <View
                    style={[
                      styles.customFieldsTable,
                      {
                        borderColor: themeColors.borderColor,
                        backgroundColor: themeColors.cardSurface,
                        zIndex: isCustomFieldPopoverOpen ? 6000 : 2,
                      },
                    ]}
                  >
                    {renderCustomFieldRow(
                      "priority",
                      "Priority",
                      priority,
                      priorityTag,
                      false
                    )}
                    {renderCustomFieldRow(
                      "effort",
                      "Effort",
                      effort,
                      effortTag,
                      false
                    )}
                    {renderCustomFieldRow(
                      "category",
                      "Category",
                      category,
                      categoryTag,
                      true
                    )}
                  </View>
                ) : null}
              </View>

              {/* 5. Description Section ("What is this task about?") */}
              <View style={styles.sectionBlock}>
                <NativeText
                  style={[
                    styles.sectionHeading,
                    { color: themeColors.fieldText },
                  ]}
                >
                  Description
                </NativeText>
                <NativeTextInput
                  placeholder="What is this task about?"
                  placeholderTextColor={themeColors.mutedText}
                  value={taskDescription}
                  onChangeText={setTaskDescription}
                  multiline
                  numberOfLines={4}
                  autoCapitalize="sentences"
                  style={[
                    styles.descriptionInput,
                    {
                      color: themeColors.fieldText,
                      borderColor: themeColors.borderColor,
                    },
                    Platform.OS === "web"
                      ? ({ outlineStyle: "none" } as any)
                      : null,
                  ]}
                />
              </View>

              {/* 6. Subtasks Section (Drag/Swipe/Click 3-Dots Reordering) */}
              <View
                style={[
                  styles.sectionBlock,
                  { zIndex: reorderMenuStepId || draggingStepId ? 3000 : 2 },
                ]}
              >
                <View style={styles.sectionHeaderInline}>
                  <NativeText
                    style={[
                      styles.sectionHeading,
                      { color: themeColors.fieldText, marginBottom: 0 },
                    ]}
                  >
                    Subtasks
                  </NativeText>
                  {steps.length > 0 ? (
                    <View
                      style={[
                        styles.countPill,
                        {
                          backgroundColor: themeColors.subtleSurface,
                          marginLeft: 8,
                        },
                      ]}
                    >
                      <NativeText
                        style={{
                          color: themeColors.mutedText,
                          fontSize: 11,
                          fontWeight: "600",
                        }}
                      >
                        {completedStepsCount} / {steps.length}
                      </NativeText>
                    </View>
                  ) : null}
                  <Pressable
                    disabled={generatingSubtasks || !taskTitle.trim()}
                    onPress={async () => {
                      if (!taskTitle.trim() || generatingSubtasks) return;
                      setGeneratingSubtasks(true);
                      try {
                        const res = await decomposeSubtasksWithAI(
                          taskTitle,
                          taskDescription,
                          steps
                        );
                        if (res.steps.length > 0) {
                          setSteps((prev) => [...prev, ...res.steps]);
                        }
                      } finally {
                        setGeneratingSubtasks(false);
                      }
                    }}
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      marginLeft: "auto",
                      marginRight: 6,
                      paddingHorizontal: 8,
                      paddingVertical: 4,
                      borderRadius: 999,
                      borderWidth: 1,
                      borderColor: "#E75246",
                      backgroundColor: isDark
                        ? "rgba(231, 82, 70, 0.16)"
                        : "rgba(231, 82, 70, 0.08)",
                      opacity:
                        generatingSubtasks || !taskTitle.trim() ? 0.45 : 1,
                    }}
                  >
                    {generatingSubtasks ? (
                      <ActivityIndicator
                        size="small"
                        color="#E75246"
                        style={{ marginRight: 4 }}
                      />
                    ) : (
                      <Ionicons
                        name="sparkles-outline"
                        size={12}
                        color="#E75246"
                        style={{ marginRight: 4 }}
                      />
                    )}
                    <NativeText
                      style={{
                        color: "#E75246",
                        fontSize: 11.5,
                        fontWeight: "700",
                      }}
                    >
                      {generatingSubtasks ? "Breaking down..." : "AI break down"}
                    </NativeText>
                  </Pressable>
                  <Pressable
                    onPress={handleAddInlineSubtask}
                    style={styles.sectionPlusBtn}
                  >
                    <Ionicons
                      name="add"
                      size={17}
                      color={themeColors.mutedText}
                    />
                  </Pressable>
                </View>

                <View
                  style={[
                    styles.subtasksListWrap,
                    { borderTopColor: themeColors.borderColor },
                  ]}
                >
                  {steps.map((step, idx) => {
                    const isFocused = focusedStepId === step.id;
                    const isDragging = draggingStepId === step.id;
                    const isMenuOpen = reorderMenuStepId === step.id;

                    return (
                      <View
                        key={step.id}
                        ref={(node) => {
                          subtaskRowDomNodesRef.current[step.id] = node;
                        }}
                        style={[
                          styles.subtaskRow,
                          {
                            borderBottomColor: isDragging
                              ? "#E75246"
                              : themeColors.borderColor,
                            backgroundColor: isDragging
                              ? isDark
                                ? "rgba(231, 82, 70, 0.24)"
                                : "#E0ECFF"
                              : isFocused
                              ? isDark
                                ? "rgba(231, 82, 70, 0.14)"
                                : "#EEF4FF"
                              : "transparent",
                            zIndex: isMenuOpen ? 5000 : isDragging ? 4000 : 1,
                          },
                        ]}
                      >
                        {/* 3-Dots Reorder Handle (Drag / Swipe vertically OR click to Move Up / Move Down) */}
                        <View style={{ position: "relative" }}>
                          <SubtaskGripHandle
                            stepId={step.id}
                            index={idx}
                            total={steps.length}
                            isDragging={isDragging}
                            mutedText={themeColors.mutedText}
                            onWebMouseDown={handleWebStartStepDrag}
                            onMobileMoveStep={handleMoveSubtask}
                            onMobileDragState={setDraggingStepId}
                            onToggleClickMenu={handleToggleSubtaskClickMenu}
                          />

                          {isMenuOpen ? (
                            <View
                              {...(Platform.OS === "web"
                                ? ({
                                    onMouseDown: stopWebEventPropagation,
                                  } as any)
                                : {})}
                              style={[
                                styles.subtaskReorderMenu,
                                {
                                  backgroundColor: themeColors.cardSurface,
                                  borderColor: themeColors.borderColor,
                                },
                              ]}
                            >
                              <Pressable
                                disabled={idx === 0}
                                onPress={() => {
                                  handleMoveSubtask(idx, idx - 1);
                                  setReorderMenuStepId(null);
                                }}
                                style={[
                                  styles.compactMenuRow,
                                  { opacity: idx === 0 ? 0.35 : 1 },
                                ]}
                              >
                                <Ionicons
                                  name="arrow-up-outline"
                                  size={14}
                                  color={themeColors.fieldText}
                                  style={{ marginRight: 8 }}
                                />
                                <NativeText
                                  style={{
                                    color: themeColors.fieldText,
                                    fontSize: 12.5,
                                  }}
                                >
                                  Move up
                                </NativeText>
                              </Pressable>

                              <Pressable
                                disabled={idx === steps.length - 1}
                                onPress={() => {
                                  handleMoveSubtask(idx, idx + 1);
                                  setReorderMenuStepId(null);
                                }}
                                style={[
                                  styles.compactMenuRow,
                                  {
                                    opacity:
                                      idx === steps.length - 1 ? 0.35 : 1,
                                  },
                                ]}
                              >
                                <Ionicons
                                  name="arrow-down-outline"
                                  size={14}
                                  color={themeColors.fieldText}
                                  style={{ marginRight: 8 }}
                                />
                                <NativeText
                                  style={{
                                    color: themeColors.fieldText,
                                    fontSize: 12.5,
                                  }}
                                >
                                  Move down
                                </NativeText>
                              </Pressable>
                            </View>
                          ) : null}
                        </View>

                        <Pressable
                          onPress={() => handleToggleSubtask(step.id)}
                          style={[
                            styles.subtaskCheckCircle,
                            {
                              backgroundColor: step.completed
                                ? "#5EC282"
                                : "transparent",
                              borderColor: step.completed
                                ? "#5EC282"
                                : themeColors.mutedText,
                            },
                          ]}
                        >
                          <Ionicons
                            name="checkmark"
                            size={11}
                            color={
                              step.completed ? "#FFFFFF" : themeColors.mutedText
                            }
                          />
                        </Pressable>

                        <NativeTextInput
                          value={step.title}
                          onChangeText={(txt) =>
                            handleChangeSubtaskTitle(step.id, txt)
                          }
                          onFocus={() => setFocusedStepId(step.id)}
                          onBlur={() =>
                            setFocusedStepId((prev) =>
                              prev === step.id ? null : prev
                            )
                          }
                          onSubmitEditing={handleAddInlineSubtask}
                          autoFocus={focusedStepId === step.id}
                          placeholder="Subtask name..."
                          placeholderTextColor={themeColors.mutedText}
                          style={[
                            styles.subtaskTextInput,
                            {
                              color: step.completed
                                ? themeColors.mutedText
                                : themeColors.fieldText,
                              textDecorationLine: step.completed
                                ? "line-through"
                                : "none",
                            },
                            Platform.OS === "web"
                              ? ({ outlineStyle: "none" } as any)
                              : null,
                          ]}
                        />

                        <Pressable
                          onPress={() => handleRemoveSubtask(step.id)}
                          style={{ padding: 4 }}
                        >
                          <Ionicons
                            name="trash-outline"
                            size={15}
                            color="#DC4C3E"
                          />
                        </Pressable>
                      </View>
                    );
                  })}

                  <Pressable
                    onPress={handleAddInlineSubtask}
                    style={[
                      styles.addSubtaskRowBtn,
                      { borderBottomColor: themeColors.borderColor },
                    ]}
                  >
                    <NativeText
                      style={{
                        color: themeColors.mutedText,
                        fontSize: 13,
                        fontWeight: "500",
                      }}
                    >
                      Add subtask
                    </NativeText>
                  </Pressable>
                </View>
              </View>

              {/* 7. Attachments + Section (Supports ALL Document Types: PDF, DOCX, XLSX, PPTX, TXT, ZIP, Images...) */}
              <View style={styles.sectionBlock}>
                <View style={styles.sectionHeaderInline}>
                  <NativeText
                    style={[
                      styles.sectionHeading,
                      { color: themeColors.fieldText, marginBottom: 0 },
                    ]}
                  >
                    Attachments
                  </NativeText>
                  {attachments.length > 0 ? (
                    <View
                      style={[
                        styles.countPill,
                        {
                          backgroundColor: themeColors.subtleSurface,
                          marginLeft: 8,
                        },
                      ]}
                    >
                      <NativeText
                        style={{
                          color: themeColors.mutedText,
                          fontSize: 11,
                          fontWeight: "600",
                        }}
                      >
                        {attachments.length}
                      </NativeText>
                    </View>
                  ) : null}
                  <Pressable
                    onPress={() => void pickDocument()}
                    style={styles.sectionPlusBtn}
                  >
                    <Ionicons
                      name="add"
                      size={17}
                      color={themeColors.mutedText}
                    />
                  </Pressable>
                </View>

                {attachments.length > 0 ? (
                  <View style={styles.attachmentsGrid}>
                    {attachments.map((att) => {
                      const isImg = isImageAttachment(att.name, att.mimeType);
                      return (
                        <View
                          key={att.id}
                          style={[
                            styles.asanaAttachmentCard,
                            {
                              backgroundColor: themeColors.cardSurface,
                              borderColor: themeColors.borderColor,
                            },
                          ]}
                        >
                          {isImg ? (
                            <Image
                              source={{ uri: att.uri }}
                              style={styles.attachmentThumbSmall}
                            />
                          ) : (
                            <View
                              style={[
                                styles.attachmentDocIconBox,
                                { backgroundColor: themeColors.subtleSurface },
                              ]}
                            >
                              <Ionicons
                                name="document-text-outline"
                                size={20}
                                color={themeColors.mutedText}
                              />
                            </View>
                          )}

                          <View style={styles.attachmentCardMeta}>
                            <NativeText
                              numberOfLines={1}
                              style={{
                                color: themeColors.fieldText,
                                fontSize: 12.5,
                                fontWeight: "600",
                              }}
                            >
                              {att.name}
                            </NativeText>
                            <View style={styles.attachmentCardSubRow}>
                              <NativeText
                                style={{
                                  color: themeColors.mutedText,
                                  fontSize: 11,
                                  fontWeight: "600",
                                }}
                              >
                                {att.fileTypeLabel}
                              </NativeText>
                              <NativeText
                                style={{
                                  color: themeColors.mutedText,
                                  fontSize: 11,
                                  marginHorizontal: 4,
                                }}
                              >
                                ·
                              </NativeText>
                              <Pressable
                                onPress={() =>
                                  void handleDownloadOrPreviewLocalAttachment(
                                    att
                                  )
                                }
                              >
                                <NativeText
                                  style={{
                                    color: "#E75246",
                                    fontSize: 11,
                                    fontWeight: "600",
                                  }}
                                >
                                  Download
                                </NativeText>
                              </Pressable>
                            </View>
                          </View>

                          <Pressable
                            onPress={() =>
                              setAttachments((prev) =>
                                prev.filter((item) => item.id !== att.id)
                              )
                            }
                            style={styles.attachmentRemoveBtn}
                          >
                            <Ionicons
                              name="close"
                              size={14}
                              color={themeColors.mutedText}
                            />
                          </Pressable>
                        </View>
                      );
                    })}

                    {/* Asana "+" Add-More Square Tile (matches Screenshot 1) */}
                    <Pressable
                      onPress={() => void pickDocument()}
                      style={[
                        styles.attachmentAddMoreTile,
                        {
                          backgroundColor: themeColors.subtleSurface,
                          borderColor: themeColors.borderColor,
                        },
                      ]}
                    >
                      <Ionicons
                        name="add"
                        size={22}
                        color={themeColors.mutedText}
                      />
                    </Pressable>
                  </View>
                ) : null}
              </View>
            </View>

            {/* 8. Bottom Asana Comments Footer with Sort Dropdown & Interactive @ Mention Output */}
            <View
              style={[
                styles.activityFooter,
                {
                  backgroundColor: themeColors.subtleSurface,
                  borderTopColor: themeColors.borderColor,
                  zIndex: openPopover === "commentSort" ? 5000 : 1,
                },
              ]}
            >
              <View
                style={[
                  styles.activityTabsRow,
                  {
                    zIndex: openPopover === "commentSort" ? 6000 : 2,
                  },
                ]}
              >
                <View
                  style={[
                    styles.activityTabPill,
                    {
                      backgroundColor: isDark
                        ? "rgba(231, 82, 70, 0.22)"
                        : "#E0ECFF",
                    },
                  ]}
                >
                  <NativeText
                    style={{
                      color: "#E75246",
                      fontSize: 12,
                      fontWeight: "600",
                    }}
                  >
                    Comments
                  </NativeText>
                </View>

                <View
                  {...(Platform.OS === "web"
                    ? ({ onMouseDown: stopWebEventPropagation } as any)
                    : {})}
                  style={{ position: "relative", zIndex: 6000 }}
                >
                  <Pressable
                    onPress={() => togglePopover("commentSort")}
                    style={styles.commentSortTriggerBtn}
                  >
                    <Ionicons
                      name="swap-vertical-outline"
                      size={14}
                      color={themeColors.mutedText}
                      style={{ marginRight: 5 }}
                    />
                    <NativeText
                      style={{
                        color: themeColors.mutedText,
                        fontSize: 12.5,
                        fontWeight: "600",
                      }}
                    >
                      {commentSortOrder === "oldest" ? "Oldest" : "Newest"}
                    </NativeText>
                  </Pressable>

                  {openPopover === "commentSort" ? (
                    <View
                      style={[
                        styles.commentSortDropdownMenu,
                        {
                          width: Math.min(295, Math.max(230, effectiveWidth - 64)),
                          backgroundColor: themeColors.cardSurface,
                          borderColor: themeColors.borderColor,
                        },
                      ]}
                    >
                      {COMMENT_SORT_OPTIONS.map((opt) => {
                        const selected = commentSortOrder === opt.value;
                        return (
                          <Pressable
                            key={opt.value}
                            onPress={() => {
                              setCommentSortOrder(opt.value);
                              setOpenPopover(null);
                            }}
                            style={({ pressed }) => [
                              styles.commentSortOptionRow,
                              pressed
                                ? {
                                    backgroundColor: themeColors.subtleSurface,
                                  }
                                : null,
                            ]}
                          >
                            <View style={styles.commentSortCheckCol}>
                              {selected ? (
                                <Ionicons
                                  name="checkmark"
                                  size={16}
                                  color={themeColors.mutedText}
                                />
                              ) : null}
                            </View>
                            <View style={{ flex: 1 }}>
                              <NativeText
                                style={{
                                  color: themeColors.fieldText,
                                  fontSize: 14,
                                  fontWeight: "500",
                                }}
                              >
                                {opt.label}
                              </NativeText>
                              <NativeText
                                style={{
                                  color: themeColors.mutedText,
                                  fontSize: 12,
                                  marginTop: 3,
                                  lineHeight: 16,
                                }}
                              >
                                {opt.description}
                              </NativeText>
                            </View>
                          </Pressable>
                        );
                      })}
                    </View>
                  ) : null}
                </View>
              </View>

              <View style={styles.activityItemRow}>
                <View style={styles.asanaAvatarPink}>
                  <NativeText style={styles.asanaAvatarText}>
                    {currentUserInitials}
                  </NativeText>
                </View>
                <NativeText
                  style={{
                    color: themeColors.fieldText,
                    fontSize: 12.5,
                    marginLeft: 9,
                  }}
                >
                  <NativeText style={{ fontWeight: "700" }}>
                    {currentUserDisplayName}
                  </NativeText>{" "}
                  is creating this task{" "}
                  <NativeText style={{ color: themeColors.mutedText }}>
                    · Just now
                  </NativeText>
                </NativeText>
              </View>

              {sortedInitialComments.map((cmt) => (
                <View key={cmt.id} style={styles.addedCommentRow}>
                  <View style={styles.asanaAvatarPink}>
                    <NativeText style={styles.asanaAvatarText}>
                      {getUserInitials(cmt.CreatedUserName) || "SL"}
                    </NativeText>
                  </View>
                  <View style={{ flex: 1, marginLeft: 9 }}>
                    <NativeText
                      style={{
                        color: themeColors.fieldText,
                        fontSize: 12,
                        fontWeight: "700",
                      }}
                    >
                      {cmt.CreatedUserName}
                    </NativeText>
                    <NativeText
                      style={{
                        color: themeColors.fieldText,
                        fontSize: 13,
                        marginTop: 2,
                      }}
                    >
                      {cmt.commentText}
                    </NativeText>
                  </View>
                  <Pressable
                    onPress={() =>
                      setInitialComments((prev) =>
                        prev.filter((c) => c.id !== cmt.id)
                      )
                    }
                    style={{ padding: 4 }}
                  >
                    <Ionicons
                      name="close"
                      size={14}
                      color={themeColors.mutedText}
                    />
                  </Pressable>
                </View>
              ))}

              {/* Rounded Comment Composer Box (Highlights Blue & Shows Asana @ Mention Card Like Screenshot 1) */}
              <View
                {...(Platform.OS === "web"
                  ? ({ onMouseDown: stopWebEventPropagation } as any)
                  : {})}
                style={[
                  styles.commentComposerBox,
                  {
                    backgroundColor: themeColors.cardSurface,
                    borderColor:
                      commentFocused || showMentionPopup
                        ? "#E75246"
                        : themeColors.borderColor,
                    borderWidth: commentFocused || showMentionPopup ? 1.5 : 1,
                    zIndex: showMentionPopup ? 5000 : 10,
                  },
                ]}
              >
                <NativeTextInput
                  ref={commentInputRef}
                  placeholder="Add a comment or @mention a teammate"
                  placeholderTextColor={themeColors.mutedText}
                  value={commentInput}
                  onChangeText={handleCommentTextChange}
                  onFocus={() => {
                    setCommentFocused(true);
                    handleCommentFocus();
                  }}
                  onBlur={() => {
                    setCommentFocused(false);
                    handleCommentBlur();
                  }}
                  onContentSizeChange={handleScrollContentSizeChange}
                  multiline
                  style={[
                    styles.commentComposerInput,
                    { color: themeColors.fieldText },
                    Platform.OS === "web"
                      ? ({ outlineStyle: "none" } as any)
                      : null,
                  ]}
                />

                {/* Asana @ Mention Popup Card (Matches Screenshot 1 Verbatim) */}
                {showMentionPopup ? (
                  <View
                    style={[
                      styles.mentionPopoverCard,
                      {
                        backgroundColor: themeColors.cardSurface,
                        borderColor: themeColors.borderColor,
                      },
                    ]}
                  >
                    <NativeText
                      style={[
                        styles.mentionHelperPrompt,
                        { color: themeColors.mutedText },
                      ]}
                    >
                      Mention a teammate or link to a task, project, page, or
                      message.
                    </NativeText>

                    {mentionSuggestions.length > 0 ? (
                      <ScrollView
                        style={[
                          styles.mentionSuggestionsScroll,
                          { borderTopColor: themeColors.borderColor },
                        ]}
                        nestedScrollEnabled
                        showsVerticalScrollIndicator={true}
                      >
                        {mentionSuggestions.map((s) => (
                          <Pressable
                            key={s.id}
                            onPress={() => handleSelectMention(s)}
                            style={styles.mentionSuggestionRow}
                          >
                            {s.kind === "teammate" ? (
                              <View
                                style={[
                                  styles.asanaAvatarPink,
                                  {
                                    width: 22,
                                    height: 22,
                                    borderRadius: 11,
                                    marginRight: 9,
                                  },
                                ]}
                              >
                                <NativeText
                                  style={[
                                    styles.asanaAvatarText,
                                    { fontSize: 9 },
                                  ]}
                                >
                                  {getUserInitials(s.label)}
                                </NativeText>
                              </View>
                            ) : s.kind === "project" ? (
                              <View
                                style={[
                                  styles.projectBlueSquare,
                                  { marginRight: 10, marginLeft: 4 },
                                ]}
                              />
                            ) : (
                              <Ionicons
                                name="checkmark-circle-outline"
                                size={16}
                                color={themeColors.mutedText}
                                style={{ marginRight: 9, marginLeft: 2 }}
                              />
                            )}
                            <View style={{ flex: 1 }}>
                              <NativeText
                                numberOfLines={1}
                                style={{
                                  color: themeColors.fieldText,
                                  fontSize: 12.5,
                                  fontWeight: "600",
                                }}
                              >
                                {s.label}
                              </NativeText>
                            </View>
                            <NativeText
                              style={{
                                color: themeColors.mutedText,
                                fontSize: 11,
                              }}
                            >
                              {s.subtitle}
                            </NativeText>
                          </Pressable>
                        ))}
                      </ScrollView>
                    ) : null}
                  </View>
                ) : null}

                {/* Composer Bottom Toolbar ([+] [@]   ...   0 people will be notified [↑]) */}
                <View style={styles.commentComposerToolbar}>
                  <View style={styles.commentToolbarLeft}>
                    <Pressable
                      onPress={() => void pickDocument()}
                      style={styles.commentToolIconBtn}
                    >
                      <Ionicons
                        name="add"
                        size={17}
                        color={themeColors.mutedText}
                      />
                    </Pressable>
                    <Pressable
                      onPress={handleClickAtButton}
                      style={[
                        styles.commentToolIconBtn,
                        showMentionPopup
                          ? {
                              backgroundColor: isDark
                                ? "rgba(231, 82, 70, 0.24)"
                                : "#E0ECFF",
                              borderRadius: 5,
                            }
                          : null,
                      ]}
                    >
                      <Ionicons
                        name="at-outline"
                        size={16}
                        color={
                          showMentionPopup ? "#E75246" : themeColors.mutedText
                        }
                      />
                    </Pressable>
                  </View>

                  <View style={styles.commentToolbarRight}>
                    <NativeText
                      style={{
                        color: themeColors.mutedText,
                        fontSize: 11.5,
                        marginRight: 10,
                      }}
                    >
                      {notifiedPeopleCount}{" "}
                      {notifiedPeopleCount === 1 ? "person" : "people"} will be
                      notified
                    </NativeText>
                    <Pressable
                      onPress={handleAddInitialComment}
                      disabled={!commentInput.trim()}
                      style={[
                        styles.commentSendBtn,
                        {
                          backgroundColor: commentInput.trim()
                            ? "#E75246"
                            : "transparent",
                          borderColor: commentInput.trim()
                            ? "#E75246"
                            : themeColors.borderColor,
                          opacity: commentInput.trim() ? 1 : 0.55,
                        },
                      ]}
                    >
                      <Ionicons
                        name="arrow-up"
                        size={14}
                        color={
                          commentInput.trim()
                            ? "#FFFFFF"
                            : themeColors.fieldText
                        }
                      />
                    </Pressable>
                  </View>
                </View>
              </View>

              {/* Bottom Submit Bar */}
              <View style={styles.bottomSubmitBar}>
                <Pressable
                  onPress={() => onClose?.()}
                  style={[
                    styles.cancelFooterBtn,
                    { borderColor: themeColors.borderColor },
                  ]}
                >
                  <NativeText
                    style={{
                      color: themeColors.mutedText,
                      fontSize: 13,
                      fontWeight: "600",
                    }}
                  >
                    Cancel
                  </NativeText>
                </Pressable>

                <Pressable
                  disabled={loading || !taskTitle.trim()}
                  onPress={() => void handleSubmit()}
                  style={[
                    styles.primaryFooterSubmitBtn,
                    { opacity: loading || !taskTitle.trim() ? 0.5 : 1 },
                  ]}
                >
                  <NativeText
                    style={{
                      color: "#FFFFFF",
                      fontSize: 13,
                      fontWeight: "700",
                    }}
                  >
                    {loading ? "Saving task..." : "Create task"}
                  </NativeText>
                </Pressable>
              </View>
            </View>
          </View>
        </ScrollView>
  );
}

export default function TaskAdd({
  navigation,
  route,
}: NativeStackScreenProps<MainStackParamList, "TaskAdd">) {
  const { isDarkmode } = useTheme();
  const isDark = Boolean(isDarkmode);

  const handleSubscribeFocus = useCallback(
    (cb: () => void) => navigation.addListener("focus", cb),
    [navigation]
  );

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === "ios" ? "padding" : "height"}
      enabled
      style={styles.container}
    >
      <Layout>
        <TopNav
          middleContent="Add task"
          leftContent={
            <Ionicons
              name="chevron-back"
              size={20}
              color={isDark ? themeColor.white100 : themeColor.dark}
            />
          }
          leftAction={() => navigation.goBack()}
        />
        <TaskAddPane
          prefillDueDate={route.params?.prefillDueDate}
          selectedCategory={route.params?.selectedCategory}
          onSubscribeFocus={handleSubscribeFocus}
          onClose={() => navigation.goBack()}
          onTaskCreated={() => navigation.goBack()}
        />
      </Layout>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  pageScrollContent: {
    flexGrow: 1,
    padding: 16,
    paddingBottom: 64,
    alignItems: "center",
  },
  asanaPaneCard: {
    width: "100%",
    maxWidth: 920,
    borderRadius: 12,
    borderWidth: 1,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.06,
    shadowRadius: 8,
    elevation: 2,
  },
  asanaPaneTopBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 18,
    paddingVertical: 12,
    borderBottomWidth: 1,
    flexWrap: "wrap",
    gap: 10,
  },
  markCompleteBtn: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 6,
    borderWidth: 1,
  },
  topBarRightActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  topAvatarChip: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 6,
    paddingVertical: 4,
    borderRadius: 16,
  },
  topIconBtn: {
    width: 30,
    height: 30,
    borderRadius: 6,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  primarySaveBtn: {
    backgroundColor: "#E75246",
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 6,
  },
  asanaPaneBody: {
    paddingHorizontal: 22,
    paddingTop: 18,
    paddingBottom: 24,
  },
  asanaTitleInput: {
    fontSize: 22,
    fontWeight: "600",
    paddingVertical: 6,
    marginBottom: 14,
  },
  metaSection: {
    gap: 12,
    marginBottom: 18,
  },
  metaRow: {
    flexDirection: "row",
    alignItems: "center",
    minHeight: 34,
  },
  metaLabel: {
    width: 118,
    fontSize: 12.5,
    fontWeight: "500",
  },
  metaInlineFlexRow: {
    flexDirection: "row",
    alignItems: "center",
  },
  metaDateControlsWrap: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 8,
  },
  metaClickableValue: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 4,
    paddingHorizontal: 4,
    borderRadius: 6,
  },
  secondaryMetaChip: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 6,
    borderWidth: 1,
  },
  dashedCircleIcon: {
    width: 26,
    height: 26,
    borderRadius: 13,
    borderWidth: 1.2,
    borderStyle: "dashed",
    alignItems: "center",
    justifyContent: "center",
  },
  asanaAvatarPink: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: "#F5A3F7",
    alignItems: "center",
    justifyContent: "center",
  },
  asanaAvatarText: {
    color: "#1E1F21",
    fontSize: 10,
    fontWeight: "800",
  },
  metaPopoverAnchor: {
    position: "absolute",
    top: 36,
    left: 0,
    zIndex: 7000,
  },
  asanaDuePopoverAnchor: {
    position: "absolute",
    top: 38,
    left: 0,
    zIndex: 7500,
  },
  asanaDuePopoverCard: {
    width: "100%",
    borderRadius: 10,
    borderWidth: 1,
    paddingTop: 14,
    paddingHorizontal: 14,
    paddingBottom: 10,
    elevation: 22,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.16,
    shadowRadius: 18,
  },
  asanaDueInputsRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  asanaDueInputBox: {
    flex: 1,
    height: 40,
    borderRadius: 7,
    paddingHorizontal: 10,
    flexDirection: "row",
    alignItems: "center",
  },
  asanaDueTextInput: {
    flex: 1,
    minWidth: 0,
    fontSize: 13.5,
    paddingVertical: 0,
  },
  asanaDueInputClearBtn: {
    marginLeft: 4,
    padding: 2,
    alignItems: "center",
    justifyContent: "center",
  },
  asanaAddStartTimeBtn: {
    flex: 1,
    height: 40,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 7,
  },
  asanaTimeSlotsStrip: {
    marginTop: 8,
    maxHeight: 34,
  },
  asanaTimeSlotsContent: {
    gap: 6,
    paddingVertical: 2,
  },
  asanaTimeSlotChip: {
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 6,
    borderWidth: 1,
  },
  asanaCalHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: 14,
    marginBottom: 10,
    paddingHorizontal: 2,
  },
  asanaCalNavBtn: {
    width: 28,
    height: 28,
    borderRadius: 6,
    alignItems: "center",
    justifyContent: "center",
  },
  asanaCalGrid: {
    marginTop: 2,
    marginBottom: 8,
  },
  asanaCalWeekRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    height: 34,
  },
  asanaCalDaySlot: {
    flex: 1,
    height: 34,
    alignItems: "center",
    justifyContent: "center",
    position: "relative",
  },
  asanaCalRangeFill: {
    position: "absolute",
    left: 0,
    right: 0,
    top: 3,
    bottom: 3,
  },
  asanaCalRangeHalfLeft: {
    position: "absolute",
    left: 0,
    right: "50%",
    top: 3,
    bottom: 3,
  },
  asanaCalRangeHalfRight: {
    position: "absolute",
    left: "50%",
    right: 0,
    top: 3,
    bottom: 3,
  },
  asanaCalDayCircle: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
    zIndex: 2,
  },
  asanaRepeatPanel: {
    borderTopWidth: 1,
    paddingTop: 12,
    paddingBottom: 10,
    marginTop: 4,
    zIndex: 35,
  },
  asanaRepeatHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    position: "relative",
  },
  asanaRepeatDropdownTrigger: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 6,
    paddingVertical: 4,
    borderRadius: 5,
  },
  asanaRepeatFreqMenu: {
    position: "absolute",
    bottom: 32,
    right: 0,
    width: 140,
    borderRadius: 8,
    borderWidth: 1,
    paddingVertical: 4,
    zIndex: 9000,
    elevation: 24,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: -4 },
    shadowOpacity: 0.18,
    shadowRadius: 12,
  },
  asanaRepeatFreqItem: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  asanaRepeatDaysRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  asanaRepeatDayCol: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 2,
  },
  asanaRepeatCheckbox: {
    width: 16,
    height: 16,
    borderRadius: 4,
    borderWidth: 1.4,
    alignItems: "center",
    justifyContent: "center",
  },
  asanaDueFooterRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderTopWidth: 1,
    paddingTop: 10,
    marginTop: 4,
  },
  asanaDueFooterIcons: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  asanaDueFooterIconBtn: {
    width: 34,
    height: 32,
    borderRadius: 7,
    alignItems: "center",
    justifyContent: "center",
  },
  asanaFooterTooltip: {
    position: "absolute",
    bottom: 38,
    left: -14,
    backgroundColor: "#252628",
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 6,
    minWidth: 88,
    alignItems: "center",
    zIndex: 9000,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.22,
    shadowRadius: 6,
    elevation: 12,
  },
  asanaFooterTooltipText: {
    color: "#FFFFFF",
    fontSize: 11.5,
    fontWeight: "600",
  },
  asanaDueClearBtn: {
    paddingHorizontal: 8,
    paddingVertical: 6,
    borderRadius: 6,
  },
  compactDropdownMenu: {
    position: "absolute",
    top: 36,
    left: 0,
    width: 170,
    borderRadius: 10,
    borderWidth: 1,
    paddingVertical: 6,
    zIndex: 7000,
    elevation: 18,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.18,
    shadowRadius: 12,
  },
  compactMenuRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  projectsBlock: {
    marginBottom: 22,
  },
  projectsHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 8,
  },
  countPill: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 5,
  },
  projectBannerRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderWidth: 1,
    borderTopLeftRadius: 8,
    borderTopRightRadius: 8,
  },
  projectBannerLeft: {
    flexDirection: "row",
    alignItems: "center",
  },
  projectBlueSquare: {
    width: 12,
    height: 12,
    borderRadius: 3,
    backgroundColor: "#6CA0F6",
    marginRight: 8,
  },
  statusInlineBtn: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 6,
    paddingVertical: 3,
    borderRadius: 5,
  },
  customFieldsTable: {
    borderLeftWidth: 1,
    borderRightWidth: 1,
    borderBottomWidth: 1,
    borderBottomLeftRadius: 8,
    borderBottomRightRadius: 8,
  },
  customFieldRow: {
    flexDirection: "row",
    alignItems: "stretch",
    minHeight: 38,
  },
  customFieldLabelCell: {
    width: 145,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 12,
    borderRightWidth: 1,
  },
  customFieldValueCellWrap: {
    flex: 1,
    position: "relative",
  },
  customFieldValueBtn: {
    flex: 1,
    minHeight: 38,
    paddingHorizontal: 12,
    justifyContent: "center",
    borderWidth: 1.5,
  },
  customFieldDropdownAnchor: {
    position: "absolute",
    top: 39,
    left: 0,
    zIndex: 8000,
  },
  attrPill: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 5,
    alignSelf: "flex-start",
  },
  sectionBlock: {
    marginBottom: 24,
    zIndex: 1,
  },
  sectionHeading: {
    fontSize: 13.5,
    fontWeight: "700",
    marginBottom: 8,
  },
  sectionHeaderInline: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 8,
  },
  sectionPlusBtn: {
    marginLeft: 6,
    padding: 3,
    borderRadius: 5,
  },
  descriptionInput: {
    minHeight: 92,
    fontSize: 13.5,
    lineHeight: 20,
    textAlignVertical: "top",
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderWidth: 1,
    borderRadius: 8,
  },
  subtasksListWrap: {
    borderTopWidth: 1,
  },
  subtaskRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 7,
    paddingHorizontal: 6,
    borderBottomWidth: 1,
    position: "relative",
  },
  subtaskGripBtn: {
    paddingHorizontal: 4,
    paddingVertical: 6,
    marginRight: 4,
    alignItems: "center",
    justifyContent: "center",
  },
  subtaskReorderMenu: {
    position: "absolute",
    top: 28,
    left: 0,
    width: 138,
    borderRadius: 8,
    borderWidth: 1,
    paddingVertical: 4,
    zIndex: 6000,
    elevation: 16,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.2,
    shadowRadius: 10,
  },
  subtaskCheckCircle: {
    width: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 1.5,
    alignItems: "center",
    justifyContent: "center",
    marginRight: 9,
  },
  subtaskTextInput: {
    flex: 1,
    fontSize: 13.5,
    paddingVertical: 3,
  },
  addSubtaskRowBtn: {
    paddingVertical: 10,
    paddingHorizontal: 10,
    borderBottomWidth: 1,
  },
  // Universal Attachments Cards (matches Screenshot 1)
  attachmentsGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 10,
  },
  asanaAttachmentCard: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 10,
    paddingVertical: 9,
    borderRadius: 8,
    borderWidth: 1,
    minWidth: 215,
    maxWidth: 270,
    gap: 10,
  },
  attachmentThumbSmall: {
    width: 38,
    height: 38,
    borderRadius: 6,
    resizeMode: "cover",
  },
  attachmentDocIconBox: {
    width: 38,
    height: 38,
    borderRadius: 6,
    alignItems: "center",
    justifyContent: "center",
  },
  attachmentCardMeta: {
    flex: 1,
  },
  attachmentCardSubRow: {
    flexDirection: "row",
    alignItems: "center",
    marginTop: 2,
  },
  attachmentRemoveBtn: {
    padding: 3,
    alignSelf: "flex-start",
  },
  attachmentAddMoreTile: {
    width: 56,
    height: 56,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  activityFooter: {
    borderTopWidth: 1,
    paddingHorizontal: 22,
    paddingVertical: 16,
    borderBottomLeftRadius: 12,
    borderBottomRightRadius: 12,
  },
  activityTabsRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 14,
    position: "relative",
  },
  activityTabPill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 6,
  },
  commentSortTriggerBtn: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
  },
  commentSortDropdownMenu: {
    position: "absolute",
    top: 30,
    right: 0,
    borderRadius: 10,
    borderWidth: 1,
    paddingVertical: 6,
    zIndex: 8000,
    elevation: 18,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.16,
    shadowRadius: 14,
  },
  commentSortOptionRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  commentSortCheckCol: {
    width: 24,
    paddingTop: 2,
    alignItems: "flex-start",
  },
  activityItemRow: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 12,
  },
  addedCommentRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    marginBottom: 10,
  },
  commentComposerBox: {
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingTop: 10,
    paddingBottom: 8,
    position: "relative",
  },
  commentComposerInput: {
    minHeight: 44,
    fontSize: 13.5,
    textAlignVertical: "top",
  },
  mentionPopoverCard: {
    marginTop: 6,
    marginBottom: 6,
    borderWidth: 1,
    borderRadius: 8,
    maxWidth: 420,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.14,
    shadowRadius: 10,
    elevation: 10,
    overflow: "hidden",
  },
  mentionHelperPrompt: {
    fontSize: 12.5,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  mentionSuggestionsScroll: {
    maxHeight: 150,
    borderTopWidth: 1,
  },
  mentionSuggestionRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  commentComposerToolbar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: 6,
    flexWrap: "wrap",
    gap: 8,
  },
  commentToolbarLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  commentToolIconBtn: {
    padding: 4,
    alignItems: "center",
    justifyContent: "center",
  },
  commentToolbarRight: {
    flexDirection: "row",
    alignItems: "center",
  },
  commentSendBtn: {
    width: 28,
    height: 28,
    borderRadius: 6,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  bottomSubmitBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "flex-end",
    gap: 10,
    marginTop: 16,
  },
  cancelFooterBtn: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 6,
    borderWidth: 1,
  },
  primaryFooterSubmitBtn: {
    backgroundColor: "#E75246",
    paddingHorizontal: 18,
    paddingVertical: 8,
    borderRadius: 6,
  },
});
