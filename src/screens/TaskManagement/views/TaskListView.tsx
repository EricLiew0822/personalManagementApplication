import React, { useState, useEffect, useMemo, useCallback, useRef } from "react";
import { useCollapseOnScroll } from "../../../components/navBarCollapse";
import {
  View,
  Pressable,
  StyleSheet,
  ScrollView,
  Platform,
  Alert,
  Modal,
  Animated,
  Easing,
  useWindowDimensions,
  NativeSyntheticEvent,
  NativeScrollEvent,
  Text as NativeText,
  TextInput as NativeTextInput,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import DateTimePicker from "@expo/ui/community/datetime-picker";
import {
  getFirestore,
  collection,
  addDoc,
  updateDoc,
  doc,
} from "firebase/firestore";
import { getAuth } from "firebase/auth";
import { getStorage, ref, uploadBytes, getDownloadURL } from "firebase/storage";
import * as DocumentPicker from "expo-document-picker";
import type {
  TaskItem,
  TaskThemeColors,
  TaskAttachment,
  TaskAddPrefill,
} from "../types/taskTypes";
import { useResponsiveLayout } from "../hooks/responsiveLayout";
import {
  PriorityInsight,
  compareTasksByPriorityScore,
  getEffectivePriorityScore,
  getPriorityScoreMeta,
} from "../hooks/taskIntelligence";

export type { TaskItem, TaskThemeColors };

type QuickLocalAttachment = {
  id: string;
  name: string;
  uri: string;
  mimeType: string;
  fileTypeLabel: string;
  size?: number;
  file?: File;
};

function getQuickFileTypeLabel(name: string, mimeType?: string): string {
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

export const DAILY_FREE_CAPACITY_MINS = 480;

export const MONTH_SHORT_NAMES = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

export const MONTH_FULL_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
] as const;

export const WEEKDAY_SHORT_NAMES = [
  "Sun",
  "Mon",
  "Tue",
  "Wed",
  "Thu",
  "Fri",
  "Sat",
] as const;

export const WEEKDAY_FULL_NAMES = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
] as const;

const DEFAULT_CATEGORIES = [
  "Personal",
  "Study",
  "Work",
  "Health",
] as const;

export function showTaskMessage(title: string, message: string) {
  if (Platform.OS === "web") {
    alert(`${title}: ${message}`);
  } else {
    Alert.alert(title, message);
  }
}

export function getPriorityColor(priority?: string): string {
  if (priority === "Urgent") return "#e74c3c";
  if (priority === "High") return "#f39c12";
  if (priority === "Medium") return "#3178C6";
  return "#2ecc71";
}

export function formatDateToDDMMYYYY(date: Date): string {
  const dd = String(date.getDate()).padStart(2, "0");
  const mm = String(date.getMonth() + 1).padStart(2, "0");
  const yyyy = String(date.getFullYear());
  return `${dd}/${mm}/${yyyy}`;
}

export function formatDateToHHMM(date: Date): string {
  const hh = String(date.getHours()).padStart(2, "0");
  const mm = String(date.getMinutes()).padStart(2, "0");
  return `${hh}:${mm}`;
}

export function parseDDMMYYYYToDate(dueDateStr?: string): Date | null {
  if (!dueDateStr) return null;
  const parts = dueDateStr.trim().split("/");
  if (parts.length !== 3) return null;
  const day = Number(parts[0]);
  const month = Number(parts[1]) - 1;
  const year = Number(parts[2]);
  if (isNaN(day) || isNaN(month) || isNaN(year) || month < 0 || month > 11) {
    return null;
  }
  const d = new Date(year, month, day, 0, 0, 0, 0);
  if (isNaN(d.getTime())) return null;
  return d;
}

export function parseHHMMToDate(timeStr?: string): Date {
  const d = new Date();
  if (timeStr && timeStr.includes(":")) {
    const parts = timeStr.trim().split(":");
    const h = Number(parts[0]);
    const m = Number(parts[1]);
    if (!isNaN(h) && !isNaN(m) && h >= 0 && h <= 23 && m >= 0 && m <= 59) {
      d.setHours(h, m, 0, 0);
      return d;
    }
  }
  d.setHours(9, 0, 0, 0);
  return d;
}

export function parseDueDateTimestamp(dueDateStr?: string): number {
  if (!dueDateStr) return Date.now() + 86400000 * 7;
  const parts = dueDateStr.split("/");
  if (parts.length === 3) {
    const day = Number(parts[0]);
    const month = Number(parts[1]) - 1;
    const year = Number(parts[2]);
    const parsed = new Date(year, month, day, 17, 0, 0).getTime();
    if (!isNaN(parsed)) return parsed;
  }
  return Date.now() + 86400000 * 7;
}

/**
 * Reusable Expo UI DateTimePicker wrapper (`@expo/ui/community/datetime-picker`)
 * with interactive Web Calendar/Time fallback (since `@expo/ui`'s `DateTimePicker.web.tsx` returns `null` on Web).
 */
export function ExpoDateTimePickerField({
  mode,
  valueDate,
  isDarkmode,
  onSelectDate,
  onClose,
}: {
  mode: "date" | "time";
  valueDate: Date;
  isDarkmode: boolean;
  onSelectDate: (picked: Date) => void;
  onClose: () => void;
}) {
  const [cursorMonth, setCursorMonth] = useState<Date>(
    () => new Date(valueDate.getFullYear(), valueDate.getMonth(), 1)
  );
  const [selectedHour, setSelectedHour] = useState<number>(() =>
    valueDate.getHours()
  );
  const [selectedMinute, setSelectedMinute] = useState<number>(() =>
    valueDate.getMinutes()
  );
  const [hourDraft, setHourDraft] = useState<string>(() =>
    String(valueDate.getHours()).padStart(2, "0")
  );
  const [minuteDraft, setMinuteDraft] = useState<string>(() =>
    String(valueDate.getMinutes()).padStart(2, "0")
  );

  const cardSurface = isDarkmode ? "#20232A" : "#FFFFFF";
  const subtleSurface = isDarkmode ? "#2A2E39" : "#EEF1F6";
  const borderColor = isDarkmode ? "#343946" : "#E2E8F0";
  const fieldText = isDarkmode ? "#FFFFFF" : "#20232A";
  const mutedText = isDarkmode ? "#A0A6B5" : "#64748B";

  if (Platform.OS !== "web") {
    return (
      <View
        style={[
          styles.pickerInlineBox,
          { backgroundColor: cardSurface, borderColor: borderColor },
        ]}
      >
        <DateTimePicker
          testID="expoDateTimePicker"
          value={valueDate}
          mode={mode}
          is24Hour={true}
          display="default"
          presentation="dialog"
          themeVariant={isDarkmode ? "dark" : "light"}
          onChange={(_event, selectedDate) => {
            if (selectedDate) {
              onSelectDate(selectedDate);
            } else {
              onClose();
            }
          }}
        />
        <Pressable
          onPress={onClose}
          style={[styles.pickerDoneBtn, { backgroundColor: subtleSurface }]}
        >
          <NativeText
            style={{ color: fieldText, fontSize: 12, fontWeight: "600" }}
          >
            Done
          </NativeText>
        </Pressable>
      </View>
    );
  }

  // Interactive Web fallback when running on React Native Web
  if (mode === "time") {
    const allHours = Array.from({ length: 24 }, (_, idx) => idx);
    const minuteSteps = [0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55];
    const quickPresets = [
      { label: "Morning", hour: 9, minute: 0 },
      { label: "Noon", hour: 12, minute: 0 },
      { label: "Afternoon", hour: 14, minute: 0 },
      { label: "Evening", hour: 18, minute: 0 },
      { label: "Night", hour: 21, minute: 0 },
    ];

    const applyHour = (nextHour: number) => {
      const wrapped = ((nextHour % 24) + 24) % 24;
      setSelectedHour(wrapped);
      setHourDraft(String(wrapped).padStart(2, "0"));
    };

    const applyMinute = (nextMinute: number) => {
      const wrapped = ((nextMinute % 60) + 60) % 60;
      setSelectedMinute(wrapped);
      setMinuteDraft(String(wrapped).padStart(2, "0"));
    };

    const isPM = selectedHour >= 12;
    const hour12 = selectedHour % 12 === 0 ? 12 : selectedHour % 12;
    const formatted24 = `${String(selectedHour).padStart(2, "0")}:${String(
      selectedMinute
    ).padStart(2, "0")}`;
    const formatted12 = `${hour12}:${String(selectedMinute).padStart(2, "0")} ${
      isPM ? "PM" : "AM"
    }`;

    return (
      <View
        style={[
          styles.pickerInlineBox,
          { backgroundColor: cardSurface, borderColor: borderColor },
        ]}
      >
        {/* Header */}
        <View style={styles.webCalHeaderRow}>
          <View style={styles.timePickerHeaderLeft}>
            <Ionicons
              name="time-outline"
              size={16}
              color="#E75246"
              style={{ marginRight: 6 }}
            />
            <NativeText
              style={{ color: fieldText, fontSize: 13, fontWeight: "700" }}
            >
              Pick Time
            </NativeText>
            <View
              style={[
                styles.timePreviewBadge,
                { backgroundColor: subtleSurface, borderColor },
              ]}
            >
              <NativeText
                style={{ color: "#E75246", fontSize: 11.5, fontWeight: "700" }}
              >
                {formatted24} · {formatted12}
              </NativeText>
            </View>
          </View>
          <Pressable onPress={onClose} hitSlop={6}>
            <Ionicons name="close" size={16} color={mutedText} />
          </Pressable>
        </View>

        {/* Editable HH : MM Input with Up/Down Steppers + AM/PM Switch */}
        <View
          style={[
            styles.timeStepperPanel,
            { backgroundColor: subtleSurface, borderColor },
          ]}
        >
          <View style={styles.timeSpinnerCol}>
            <Pressable
              onPress={() => applyHour(selectedHour + 1)}
              style={styles.timeStepArrowBtn}
            >
              <Ionicons name="chevron-up" size={16} color={mutedText} />
            </Pressable>
            <NativeTextInput
              value={hourDraft}
              onChangeText={(txt) => {
                const digits = txt.replace(/[^0-9]/g, "").slice(0, 2);
                setHourDraft(digits);
                if (digits.length > 0) {
                  const parsed = Number(digits);
                  if (!isNaN(parsed) && parsed >= 0 && parsed <= 23) {
                    setSelectedHour(parsed);
                  }
                }
              }}
              onBlur={() =>
                setHourDraft(String(selectedHour).padStart(2, "0"))
              }
              keyboardType="number-pad"
              maxLength={2}
              style={[
                styles.timeNumericInput,
                {
                  color: fieldText,
                  backgroundColor: cardSurface,
                  borderColor,
                },
                Platform.OS === "web" ? ({ outlineStyle: "none" } as any) : null,
              ]}
            />
            <Pressable
              onPress={() => applyHour(selectedHour - 1)}
              style={styles.timeStepArrowBtn}
            >
              <Ionicons name="chevron-down" size={16} color={mutedText} />
            </Pressable>
            <NativeText style={{ color: mutedText, fontSize: 10 }}>
              Hour
            </NativeText>
          </View>

          <NativeText
            style={{
              color: fieldText,
              fontSize: 20,
              fontWeight: "700",
              marginBottom: 14,
            }}
          >
            :
          </NativeText>

          <View style={styles.timeSpinnerCol}>
            <Pressable
              onPress={() => applyMinute(selectedMinute + 1)}
              style={styles.timeStepArrowBtn}
            >
              <Ionicons name="chevron-up" size={16} color={mutedText} />
            </Pressable>
            <NativeTextInput
              value={minuteDraft}
              onChangeText={(txt) => {
                const digits = txt.replace(/[^0-9]/g, "").slice(0, 2);
                setMinuteDraft(digits);
                if (digits.length > 0) {
                  const parsed = Number(digits);
                  if (!isNaN(parsed) && parsed >= 0 && parsed <= 59) {
                    setSelectedMinute(parsed);
                  }
                }
              }}
              onBlur={() =>
                setMinuteDraft(String(selectedMinute).padStart(2, "0"))
              }
              keyboardType="number-pad"
              maxLength={2}
              style={[
                styles.timeNumericInput,
                {
                  color: fieldText,
                  backgroundColor: cardSurface,
                  borderColor,
                },
                Platform.OS === "web" ? ({ outlineStyle: "none" } as any) : null,
              ]}
            />
            <Pressable
              onPress={() => applyMinute(selectedMinute - 1)}
              style={styles.timeStepArrowBtn}
            >
              <Ionicons name="chevron-down" size={16} color={mutedText} />
            </Pressable>
            <NativeText style={{ color: mutedText, fontSize: 10 }}>
              Min
            </NativeText>
          </View>

          <View style={styles.amPmCol}>
            <Pressable
              onPress={() => {
                if (isPM) applyHour(selectedHour - 12);
              }}
              style={[
                styles.amPmBtn,
                {
                  backgroundColor: !isPM ? "#E75246" : cardSurface,
                  borderColor: !isPM ? "#E75246" : borderColor,
                },
              ]}
            >
              <NativeText
                style={{
                  color: !isPM ? "#FFFFFF" : fieldText,
                  fontSize: 11,
                  fontWeight: "700",
                }}
              >
                AM
              </NativeText>
            </Pressable>
            <Pressable
              onPress={() => {
                if (!isPM) applyHour(selectedHour + 12);
              }}
              style={[
                styles.amPmBtn,
                {
                  backgroundColor: isPM ? "#E75246" : cardSurface,
                  borderColor: isPM ? "#E75246" : borderColor,
                },
              ]}
            >
              <NativeText
                style={{
                  color: isPM ? "#FFFFFF" : fieldText,
                  fontSize: 11,
                  fontWeight: "700",
                }}
              >
                PM
              </NativeText>
            </Pressable>
          </View>
        </View>

        {/* Quick Time Presets */}
        <View style={styles.timePresetRow}>
          {quickPresets.map((preset) => {
            const active =
              selectedHour === preset.hour && selectedMinute === preset.minute;
            const labelTime = `${String(preset.hour).padStart(2, "0")}:${String(
              preset.minute
            ).padStart(2, "0")}`;
            return (
              <Pressable
                key={preset.label}
                onPress={() => {
                  applyHour(preset.hour);
                  applyMinute(preset.minute);
                }}
                style={[
                  styles.timePresetChip,
                  {
                    backgroundColor: active ? "#E75246" : subtleSurface,
                    borderColor: active ? "#E75246" : borderColor,
                  },
                ]}
              >
                <NativeText
                  style={{
                    color: active ? "#FFFFFF" : fieldText,
                    fontSize: 11,
                    fontWeight: "600",
                  }}
                >
                  {preset.label} {labelTime}
                </NativeText>
              </Pressable>
            );
          })}
        </View>

        {/* Full 24h Scrollable Hour Strip (00 - 23) */}
        <NativeText
          style={{
            color: mutedText,
            fontSize: 11,
            fontWeight: "600",
            marginTop: 8,
            marginBottom: 4,
          }}
        >
          Hour (00–23)
        </NativeText>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.timeStripContent}
        >
          {allHours.map((h) => {
            const active = h === selectedHour;
            return (
              <Pressable
                key={`h-${h}`}
                onPress={() => applyHour(h)}
                style={[
                  styles.timeChip,
                  {
                    backgroundColor: active ? "#E75246" : subtleSurface,
                  },
                ]}
              >
                <NativeText
                  style={{
                    color: active ? "#FFF" : fieldText,
                    fontSize: 11.5,
                    fontWeight: "600",
                  }}
                >
                  {String(h).padStart(2, "0")}
                </NativeText>
              </Pressable>
            );
          })}
        </ScrollView>

        {/* Scrollable 5-Minute Strip (:00 - :55) */}
        <NativeText
          style={{
            color: mutedText,
            fontSize: 11,
            fontWeight: "600",
            marginTop: 8,
            marginBottom: 4,
          }}
        >
          Minute (5-min steps, or type exact 00–59 above)
        </NativeText>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.timeStripContent}
        >
          {minuteSteps.map((m) => {
            const active = m === selectedMinute;
            return (
              <Pressable
                key={`m-${m}`}
                onPress={() => applyMinute(m)}
                style={[
                  styles.timeChip,
                  {
                    backgroundColor: active ? "#E75246" : subtleSurface,
                  },
                ]}
              >
                <NativeText
                  style={{
                    color: active ? "#FFF" : fieldText,
                    fontSize: 11.5,
                    fontWeight: "600",
                  }}
                >
                  :{String(m).padStart(2, "0")}
                </NativeText>
              </Pressable>
            );
          })}
        </ScrollView>

        {/* Footer Buttons */}
        <View style={styles.timePickerFooterRow}>
          <Pressable
            onPress={onClose}
            style={[
              styles.timeCancelBtn,
              { borderColor, backgroundColor: "transparent" },
            ]}
          >
            <NativeText
              style={{ color: mutedText, fontSize: 12, fontWeight: "600" }}
            >
              Cancel
            </NativeText>
          </Pressable>

          <Pressable
            onPress={() => {
              const next = new Date(valueDate);
              next.setHours(selectedHour, selectedMinute, 0, 0);
              onSelectDate(next);
            }}
            style={[styles.pickerDoneBtn, { backgroundColor: "#E75246", marginTop: 0 }]}
          >
            <NativeText
              style={{ color: "#FFF", fontSize: 12, fontWeight: "700" }}
            >
              Apply Time ({formatted24})
            </NativeText>
          </Pressable>
        </View>
      </View>
    );
  }

  // Web Calendar Date Picker
  const year = cursorMonth.getFullYear();
  const month = cursorMonth.getMonth();
  const firstDayDow = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const selectedStr = formatDateToDDMMYYYY(valueDate);

  const cells: (number | null)[] = [];
  for (let i = 0; i < firstDayDow; i++) cells.push(null);
  for (let d = 1; d <= daysInMonth; d++) cells.push(d);

  return (
    <View
      style={[
        styles.pickerInlineBox,
        { backgroundColor: cardSurface, borderColor: borderColor },
      ]}
    >
      <View style={styles.webCalHeaderRow}>
        <Pressable
          onPress={() => setCursorMonth(new Date(year, month - 1, 1))}
          style={styles.webCalNavBtn}
        >
          <Ionicons name="chevron-back" size={15} color={fieldText} />
        </Pressable>
        <NativeText
          style={{ color: fieldText, fontSize: 13, fontWeight: "700" }}
        >
          {MONTH_FULL_NAMES[month]} {year}
        </NativeText>
        <Pressable
          onPress={() => setCursorMonth(new Date(year, month + 1, 1))}
          style={styles.webCalNavBtn}
        >
          <Ionicons name="chevron-forward" size={15} color={fieldText} />
        </Pressable>
      </View>

      <View style={styles.webCalWeekdaysRow}>
        {WEEKDAY_SHORT_NAMES.map((w) => (
          <NativeText
            key={w}
            style={{
              width: "14.28%",
              textAlign: "center",
              color: mutedText,
              fontSize: 11,
              fontWeight: "600",
            }}
          >
            {w}
          </NativeText>
        ))}
      </View>

      <View style={styles.webCalDaysGrid}>
        {cells.map((dayNum, idx) => {
          if (dayNum === null) {
            return (
              <View key={`empty-${idx}`} style={styles.webCalDayCell} />
            );
          }
          const cellDate = new Date(year, month, dayNum);
          const cellStr = formatDateToDDMMYYYY(cellDate);
          const isSelected = cellStr === selectedStr;
          return (
            <Pressable
              key={`day-${dayNum}`}
              onPress={() => onSelectDate(cellDate)}
              style={[
                styles.webCalDayCell,
                isSelected ? { backgroundColor: "#DC4C3E", borderRadius: 14 } : null,
              ]}
            >
              <NativeText
                style={{
                  color: isSelected ? "#FFFFFF" : fieldText,
                  fontSize: 12,
                  fontWeight: isSelected ? "700" : "500",
                }}
              >
                {dayNum}
              </NativeText>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

function getMondayOfDate(d: Date): Date {
  const dow = d.getDay();
  const diffToMonday = dow === 0 ? -6 : 1 - dow;
  return new Date(
    d.getFullYear(),
    d.getMonth(),
    d.getDate() + diffToMonday,
    0,
    0,
    0,
    0
  );
}

function buildUpcomingWeekStrip(cursorDate: Date): {
  dateObj: Date;
  dateStr: string;
  weekdayShort: string;
  dayNum: number;
  isToday: boolean;
}[] {
  const todayStr = formatDateToDDMMYYYY(new Date());
  const monday = getMondayOfDate(cursorDate);

  const strip = [];
  for (let i = 0; i < 7; i++) {
    const d = new Date(
      monday.getFullYear(),
      monday.getMonth(),
      monday.getDate() + i,
      0,
      0,
      0,
      0
    );
    const dateStr = formatDateToDDMMYYYY(d);
    strip.push({
      dateObj: d,
      dateStr,
      weekdayShort: WEEKDAY_SHORT_NAMES[d.getDay()],
      dayNum: d.getDate(),
      isToday: dateStr === todayStr,
    });
  }
  return strip;
}

const MONDAY_FIRST_LETTERS = ["M", "T", "W", "T", "F", "S", "S"] as const;

function buildMondayFirstMonthCells(
  year: number,
  month: number
): {
  dayNum: number | null;
  dateObj: Date | null;
  dateStr: string;
  isWeekend: boolean;
}[] {
  const firstDayDow = new Date(year, month, 1).getDay(); // 0=Sun..6=Sat
  const leadingBlanks = firstDayDow === 0 ? 6 : firstDayDow - 1;
  const daysInMonth = new Date(year, month + 1, 0).getDate();

  const cells: {
    dayNum: number | null;
    dateObj: Date | null;
    dateStr: string;
    isWeekend: boolean;
  }[] = [];

  for (let i = 0; i < leadingBlanks; i++) {
    cells.push({
      dayNum: null,
      dateObj: null,
      dateStr: `blank-${year}-${month}-${i}`,
      isWeekend: false,
    });
  }

  for (let d = 1; d <= daysInMonth; d++) {
    const dateObj = new Date(year, month, d, 0, 0, 0, 0);
    const dow = dateObj.getDay();
    cells.push({
      dayNum: d,
      dateObj,
      dateStr: formatDateToDDMMYYYY(dateObj),
      isWeekend: dow === 0 || dow === 6,
    });
  }

  return cells;
}

function formatUpcomingSectionTitle(dateObj: Date): string {
  const now = new Date();
  const todayStart = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate(),
    0,
    0,
    0,
    0
  ).getTime();
  const targetStart = new Date(
    dateObj.getFullYear(),
    dateObj.getMonth(),
    dateObj.getDate(),
    0,
    0,
    0,
    0
  ).getTime();
  const diffDays = Math.round((targetStart - todayStart) / 86400000);

  const dayMonth = `${dateObj.getDate()} ${
    MONTH_SHORT_NAMES[dateObj.getMonth()]
  }`;
  const weekdayFull = WEEKDAY_FULL_NAMES[dateObj.getDay()];

  if (diffDays === 0) {
    return `${dayMonth} ‧ Today ‧ ${weekdayFull}`;
  }
  if (diffDays === 1) {
    return `${dayMonth} ‧ Tomorrow ‧ ${weekdayFull}`;
  }
  return `${dayMonth} ‧ ${weekdayFull}`;
}

const RESCHEDULE_WEEKDAY_LETTERS = ["M", "T", "W", "T", "F", "S", "S"] as const;

const RESCHEDULE_TIME_SLOTS = [
  "08:00",
  "09:00",
  "10:00",
  "11:00",
  "12:00",
  "13:00",
  "14:00",
  "15:00",
  "16:00",
  "17:00",
  "18:00",
  "19:00",
  "20:00",
  "21:00",
] as const;

const RESCHEDULE_REPEAT_OPTIONS = [
  "None",
  "Daily",
  "Weekdays",
  "Weekly",
  "Monthly",
  "Yearly",
] as const;

type RescheduleCalendarDay = {
  date: Date;
  dateStr: string;
  day: number;
  isWeekend: boolean;
  isToday: boolean;
  isPast: boolean;
};

function buildMondayFirstMonthWeeks(
  year: number,
  month: number,
  todayStart: Date,
  hidePastWeeks = false
): (RescheduleCalendarDay | null)[][] {
  const todayStr = formatDateToDDMMYYYY(todayStart);
  const todayMs = todayStart.getTime();
  const firstDay = new Date(year, month, 1);
  const mondayOffset = (firstDay.getDay() + 6) % 7;
  const daysInMonth = new Date(year, month + 1, 0).getDate();

  const flat: (RescheduleCalendarDay | null)[] = [];
  for (let i = 0; i < mondayOffset; i++) flat.push(null);
  for (let d = 1; d <= daysInMonth; d++) {
    const dt = new Date(year, month, d, 0, 0, 0, 0);
    const monIdx = (dt.getDay() + 6) % 7;
    const dateStr = formatDateToDDMMYYYY(dt);
    flat.push({
      date: dt,
      dateStr,
      day: d,
      isWeekend: monIdx === 5 || monIdx === 6,
      isToday: dateStr === todayStr,
      isPast: dt.getTime() < todayMs,
    });
  }
  while (flat.length % 7 !== 0) flat.push(null);

  const weeks: (RescheduleCalendarDay | null)[][] = [];
  for (let i = 0; i < flat.length; i += 7) {
    const row = flat.slice(i, i + 7);
    if (hidePastWeeks) {
      const hasTodayOrFuture = row.some((c) => c !== null && !c.isPast);
      if (!hasTodayOrFuture) continue;
    }
    weeks.push(row);
  }
  return weeks;
}

function getReschedulePresets(baseDate: Date) {
  const today = new Date(
    baseDate.getFullYear(),
    baseDate.getMonth(),
    baseDate.getDate(),
    0,
    0,
    0,
    0
  );
  const tomorrow = new Date(today);
  tomorrow.setDate(today.getDate() + 1);

  // Upcoming Saturday (if today is Saturday, next Saturday)
  const dow = today.getDay();
  const daysToSat = dow === 6 ? 7 : 6 - dow;
  const weekend = new Date(today);
  weekend.setDate(today.getDate() + daysToSat);

  // Next Monday
  const daysToNextMon = ((8 - dow) % 7) || 7;
  const nextWeek = new Date(today);
  nextWeek.setDate(today.getDate() + daysToNextMon);

  return {
    today,
    tomorrow,
    weekend,
    nextWeek,
    todayDayNum: today.getDate(),
    todayRightLabel: WEEKDAY_SHORT_NAMES[today.getDay()],
    tomorrowRightLabel: WEEKDAY_SHORT_NAMES[tomorrow.getDay()],
    weekendRightLabel: WEEKDAY_SHORT_NAMES[weekend.getDay()],
    nextWeekRightLabel: `${WEEKDAY_SHORT_NAMES[nextWeek.getDay()]} ${nextWeek.getDate()} ${MONTH_SHORT_NAMES[nextWeek.getMonth()]}`,
  };
}

function parseNaturalRescheduleInput(
  raw: string,
  baseDate: Date
): { dateStr: string; label: string } | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const lower = trimmed.toLowerCase();
  const presets = getReschedulePresets(baseDate);

  if (lower === "today" || lower === "tod") {
    return { dateStr: formatDateToDDMMYYYY(presets.today), label: "Today" };
  }
  if (lower === "tomorrow" || lower === "tmr" || lower === "tom") {
    return {
      dateStr: formatDateToDDMMYYYY(presets.tomorrow),
      label: "Tomorrow",
    };
  }
  if (lower === "weekend" || lower === "this weekend" || lower === "sat") {
    return {
      dateStr: formatDateToDDMMYYYY(presets.weekend),
      label: `This weekend (${presets.weekend.getDate()} ${MONTH_SHORT_NAMES[presets.weekend.getMonth()]})`,
    };
  }
  if (lower === "next week" || lower === "next mon") {
    return {
      dateStr: formatDateToDDMMYYYY(presets.nextWeek),
      label: `Next week (${presets.nextWeekRightLabel})`,
    };
  }
  if (lower === "no date" || lower === "none" || lower === "clear") {
    return { dateStr: "", label: "No date" };
  }

  // DD/MM/YY or DD/MM/YYYY
  const slashMatch = trimmed.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2}|\d{4})$/);
  if (slashMatch) {
    const d = Number(slashMatch[1]);
    const m = Number(slashMatch[2]) - 1;
    let y = Number(slashMatch[3]);
    if (slashMatch[3].length === 2) y += 2000;
    const parsed = new Date(y, m, d, 0, 0, 0, 0);
    if (
      !isNaN(parsed.getTime()) &&
      parsed.getDate() === d &&
      parsed.getMonth() === m &&
      parsed.getFullYear() === y
    ) {
      return {
        dateStr: formatDateToDDMMYYYY(parsed),
        label: `${d} ${MONTH_SHORT_NAMES[m]} ${y}`,
      };
    }
  }

  // "25 Nov" or "Nov 25" or "25 Nov 2026"
  const monthIdxFromToken = (tok: string): number => {
    const t = tok.slice(0, 3).toLowerCase();
    return MONTH_SHORT_NAMES.findIndex((mn) => mn.toLowerCase() === t);
  };
  const dmMatch = trimmed.match(/^(\d{1,2})\s+([a-zA-Z]{3,9})(?:\s+(\d{4}))?$/);
  if (dmMatch) {
    const d = Number(dmMatch[1]);
    const m = monthIdxFromToken(dmMatch[2]);
    const y = dmMatch[3] ? Number(dmMatch[3]) : baseDate.getFullYear();
    if (m >= 0 && d >= 1 && d <= 31) {
      const parsed = new Date(y, m, d, 0, 0, 0, 0);
      if (parsed.getDate() === d && parsed.getMonth() === m) {
        return {
          dateStr: formatDateToDDMMYYYY(parsed),
          label: `${d} ${MONTH_SHORT_NAMES[m]} ${y}`,
        };
      }
    }
  }
  const mdMatch = trimmed.match(/^([a-zA-Z]{3,9})\s+(\d{1,2})(?:\s+(\d{4}))?$/);
  if (mdMatch) {
    const m = monthIdxFromToken(mdMatch[1]);
    const d = Number(mdMatch[2]);
    const y = mdMatch[3] ? Number(mdMatch[3]) : baseDate.getFullYear();
    if (m >= 0 && d >= 1 && d <= 31) {
      const parsed = new Date(y, m, d, 0, 0, 0, 0);
      if (parsed.getDate() === d && parsed.getMonth() === m) {
        return {
          dateStr: formatDateToDDMMYYYY(parsed),
          label: `${d} ${MONTH_SHORT_NAMES[m]} ${y}`,
        };
      }
    }
  }

  return null;
}

function formatTodoistShortDateTime(
  dueDateStr?: string,
  reminderTime?: string
): string {
  const parsed = parseDDMMYYYYToDate(dueDateStr);
  const baseDate = parsed
    ? `${parsed.getDate()} ${MONTH_SHORT_NAMES[parsed.getMonth()]}`
    : dueDateStr || "No date";
  if (reminderTime && reminderTime !== "-" && reminderTime.trim()) {
    return `${baseDate} ${reminderTime.trim()}`;
  }
  return baseDate;
}

type RescheduleAnchorRect = {
  x: number;
  y: number;
  width: number;
  height: number;
};

type RescheduleOverdueModalProps = {
  anchorRect: RescheduleAnchorRect | null;
  overdueTasks: TaskItem[];
  themeColors: TaskThemeColors;
  onClose: () => void;
  onApplyReschedule: (
    overdueList: TaskItem[],
    targetDateStr: string,
    options: {
      targetLabel?: string;
      timeStr?: string;
      recurrenceStr?: string;
    }
  ) => Promise<void>;
};

function RescheduleOverdueModal({
  anchorRect,
  overdueTasks,
  themeColors,
  onClose,
  onApplyReschedule,
}: RescheduleOverdueModalProps) {
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const { cardSurface, subtleSurface, borderColor, fieldText, mutedText } =
    themeColors;

  const [rescheduleMonthCursor, setRescheduleMonthCursor] = useState<Date>(
    () => {
      const d = new Date();
      return new Date(d.getFullYear(), d.getMonth(), 1);
    }
  );
  const [rescheduleTextInput, setRescheduleTextInput] = useState<string>("");
  const [rescheduleTime, setRescheduleTime] = useState<string>("");
  const [rescheduleTimeDraft, setRescheduleTimeDraft] = useState<string>("");
  const [showRescheduleTimePanel, setShowRescheduleTimePanel] =
    useState<boolean>(false);
  const [rescheduleRecurrence, setRescheduleRecurrence] = useState<string>("");
  const [showRescheduleRepeatPanel, setShowRescheduleRepeatPanel] =
    useState<boolean>(false);

  const now = new Date();
  const todayClean = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate(),
    0,
    0,
    0,
    0
  );
  const reschedulePresets = getReschedulePresets(todayClean);
  const rescheduleTypedMatch = parseNaturalRescheduleInput(
    rescheduleTextInput,
    todayClean
  );
  const rescheduleCursorYear = rescheduleMonthCursor.getFullYear();
  const rescheduleCursorMonth = rescheduleMonthCursor.getMonth();
  const isRescheduleCurrentMonth =
    rescheduleCursorYear === todayClean.getFullYear() &&
    rescheduleCursorMonth === todayClean.getMonth();
  const reschedulePrimaryWeeks = buildMondayFirstMonthWeeks(
    rescheduleCursorYear,
    rescheduleCursorMonth,
    todayClean,
    isRescheduleCurrentMonth
  );
  const rescheduleNextMonthDate = new Date(
    rescheduleCursorYear,
    rescheduleCursorMonth + 1,
    1
  );
  const rescheduleNextMonthWeeks = buildMondayFirstMonthWeeks(
    rescheduleNextMonthDate.getFullYear(),
    rescheduleNextMonthDate.getMonth(),
    todayClean,
    false
  );
  const reschedulePresetItems = [
    {
      key: "today",
      label: "Today",
      rightLabel: reschedulePresets.todayRightLabel,
      dateStr: formatDateToDDMMYYYY(reschedulePresets.today),
      iconKind: "todayBadge" as const,
      iconColor: "#2E9E5B",
    },
    {
      key: "tomorrow",
      label: "Tomorrow",
      rightLabel: reschedulePresets.tomorrowRightLabel,
      dateStr: formatDateToDDMMYYYY(reschedulePresets.tomorrow),
      iconName: "sunny-outline" as const,
      iconColor: "#D97706",
    },
    {
      key: "weekend",
      label: "This weekend",
      rightLabel: reschedulePresets.weekendRightLabel,
      dateStr: formatDateToDDMMYYYY(reschedulePresets.weekend),
      iconName: "bed-outline" as const,
      iconColor: "#2563EB",
    },
    {
      key: "nextWeek",
      label: "Next week",
      rightLabel: reschedulePresets.nextWeekRightLabel,
      dateStr: formatDateToDDMMYYYY(reschedulePresets.nextWeek),
      iconName: "arrow-forward-circle-outline" as const,
      iconColor: "#7C3AED",
    },
    {
      key: "noDate",
      label: "No date",
      rightLabel: "",
      dateStr: "",
      iconName: "ban-outline" as const,
      iconColor: mutedText,
    },
  ];

  const handlePickDate = useCallback(
    (targetDateStr: string, targetLabel?: string) => {
      void onApplyReschedule(overdueTasks, targetDateStr, {
        targetLabel,
        timeStr: rescheduleTime,
        recurrenceStr: rescheduleRecurrence,
      });
    },
    [onApplyReschedule, overdueTasks, rescheduleTime, rescheduleRecurrence]
  );

  const reschedulePopoverWidth = Math.min(
    244,
    Math.max(224, windowWidth - 24)
  );
  const rescheduleMaxHeight = Math.min(450, Math.max(280, windowHeight - 32));
  const rescheduleModalLeft = anchorRect
    ? Math.max(
        12,
        Math.min(
          anchorRect.x >= reschedulePopoverWidth + 24
            ? anchorRect.x - reschedulePopoverWidth - 10
            : anchorRect.x + anchorRect.width - reschedulePopoverWidth,
          windowWidth - reschedulePopoverWidth - 12
        )
      )
    : Math.max(12, Math.round((windowWidth - reschedulePopoverWidth) / 2));
  const rescheduleModalTop = anchorRect
    ? Math.max(
        16,
        Math.min(anchorRect.y - 70, windowHeight - rescheduleMaxHeight - 16)
      )
    : Math.max(16, Math.round((windowHeight - rescheduleMaxHeight) / 2));

  return (
    <Modal
      transparent
      statusBarTranslucent
      visible
      animationType="fade"
      onRequestClose={onClose}
    >
      <View style={styles.rescheduleModalRoot}>
        <Pressable
          accessibilityLabel="Close reschedule picker"
          onPress={onClose}
          style={styles.rescheduleModalBackdrop}
        />
        <View
          style={[
            styles.reschedulePopoverCard,
            {
              width: reschedulePopoverWidth,
              maxHeight: rescheduleMaxHeight,
              top: rescheduleModalTop,
              left: rescheduleModalLeft,
              backgroundColor: cardSurface,
              borderColor: borderColor,
            },
          ]}
        >
          <ScrollView
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
          >
            {/* 1. Top "Type a date" Input */}
            <View
              style={[
                styles.rescheduleTypeRow,
                { borderBottomColor: borderColor },
              ]}
            >
              <NativeTextInput
                value={rescheduleTextInput}
                onChangeText={setRescheduleTextInput}
                onSubmitEditing={() => {
                  if (rescheduleTypedMatch) {
                    handlePickDate(
                      rescheduleTypedMatch.dateStr,
                      rescheduleTypedMatch.label
                    );
                  }
                }}
                placeholder="Type a date"
                placeholderTextColor={mutedText}
                style={[
                  styles.rescheduleTypeInput,
                  { color: fieldText },
                  Platform.OS === "web"
                    ? ({ outlineStyle: "none" } as any)
                    : null,
                ]}
              />
              {rescheduleTypedMatch ? (
                <Pressable
                  onPress={() =>
                    handlePickDate(
                      rescheduleTypedMatch.dateStr,
                      rescheduleTypedMatch.label
                    )
                  }
                  style={styles.rescheduleApplyTypedChip}
                >
                  <NativeText
                    style={{
                      color: "#FFFFFF",
                      fontSize: 11,
                      fontWeight: "700",
                    }}
                  >
                    {rescheduleTypedMatch.label}
                  </NativeText>
                </Pressable>
              ) : null}
            </View>

            {/* 2. Quick Presets (Today, Tomorrow, This weekend, Next week, No Date) */}
            <View
              style={[
                styles.reschedulePresetsList,
                { borderBottomColor: borderColor },
              ]}
            >
              {reschedulePresetItems.map((preset) => (
                <Pressable
                  key={preset.key}
                  onPress={() => handlePickDate(preset.dateStr, preset.label)}
                  style={({ pressed }) => [
                    styles.reschedulePresetRow,
                    pressed ? { backgroundColor: subtleSurface } : null,
                  ]}
                >
                  <View style={styles.reschedulePresetLeft}>
                    {preset.iconKind === "todayBadge" ? (
                      <View
                        style={[
                          styles.rescheduleTodayIconBox,
                          { borderColor: preset.iconColor },
                        ]}
                      >
                        <NativeText
                          style={{
                            color: preset.iconColor,
                            fontSize: 8.5,
                            fontWeight: "800",
                          }}
                        >
                          {reschedulePresets.todayDayNum}
                        </NativeText>
                      </View>
                    ) : (
                      <View style={styles.reschedulePresetIconSlot}>
                        <Ionicons
                          name={preset.iconName}
                          size={15}
                          color={preset.iconColor}
                        />
                      </View>
                    )}
                    <NativeText
                      style={{
                        color: fieldText,
                        fontSize: 12,
                        fontWeight: "500",
                      }}
                    >
                      {preset.label}
                    </NativeText>
                  </View>
                  {preset.rightLabel ? (
                    <NativeText
                      style={{
                        color: mutedText,
                        fontSize: 11,
                        fontWeight: "500",
                      }}
                    >
                      {preset.rightLabel}
                    </NativeText>
                  ) : null}
                </Pressable>
              ))}
            </View>

            {/* 3. Month Navigation & Scrollable Multi-Month Calendar (M T W T F S S) */}
            <View style={styles.rescheduleCalSection}>
              <View style={styles.rescheduleCalHeaderRow}>
                <NativeText
                  style={{
                    color: fieldText,
                    fontSize: 12.5,
                    fontWeight: "700",
                  }}
                >
                  {MONTH_SHORT_NAMES[rescheduleCursorMonth]}{" "}
                  {rescheduleCursorYear}
                </NativeText>
                <View style={styles.rescheduleCalNavGroup}>
                  <Pressable
                    accessibilityLabel="Previous month"
                    onPress={() =>
                      setRescheduleMonthCursor(
                        new Date(
                          rescheduleCursorYear,
                          rescheduleCursorMonth - 1,
                          1
                        )
                      )
                    }
                    style={styles.rescheduleCalNavBtn}
                  >
                    <Ionicons name="chevron-back" size={14} color={mutedText} />
                  </Pressable>
                  <Pressable
                    accessibilityLabel="Jump to current month"
                    onPress={() =>
                      setRescheduleMonthCursor(
                        new Date(
                          todayClean.getFullYear(),
                          todayClean.getMonth(),
                          1
                        )
                      )
                    }
                    style={styles.rescheduleCalNavBtn}
                  >
                    <View
                      style={[
                        styles.rescheduleCalTodayRing,
                        { borderColor: mutedText },
                      ]}
                    />
                  </Pressable>
                  <Pressable
                    accessibilityLabel="Next month"
                    onPress={() =>
                      setRescheduleMonthCursor(
                        new Date(
                          rescheduleCursorYear,
                          rescheduleCursorMonth + 1,
                          1
                        )
                      )
                    }
                    style={styles.rescheduleCalNavBtn}
                  >
                    <Ionicons
                      name="chevron-forward"
                      size={14}
                      color={mutedText}
                    />
                  </Pressable>
                </View>
              </View>

              <View style={styles.rescheduleCalWeekRow}>
                {RESCHEDULE_WEEKDAY_LETTERS.map((ltr, idx) => (
                  <View
                    key={`rs-dow-${idx}`}
                    style={styles.rescheduleCalDaySlot}
                  >
                    <NativeText
                      style={{
                        color: mutedText,
                        fontSize: 11,
                        fontWeight: "600",
                      }}
                    >
                      {ltr}
                    </NativeText>
                  </View>
                ))}
              </View>

              <ScrollView
                style={styles.rescheduleCalScroll}
                nestedScrollEnabled
                showsVerticalScrollIndicator={true}
              >
                {reschedulePrimaryWeeks.map((week, wIdx) => (
                  <View
                    key={`rs-m1-${wIdx}`}
                    style={styles.rescheduleCalWeekRow}
                  >
                    {week.map((cell, cIdx) => {
                      if (!cell) {
                        return (
                          <View
                            key={`rs-m1-e-${wIdx}-${cIdx}`}
                            style={styles.rescheduleCalDaySlot}
                          />
                        );
                      }
                      return (
                        <Pressable
                          key={cell.dateStr}
                          disabled={cell.isPast}
                          onPress={() =>
                            handlePickDate(
                              cell.dateStr,
                              `${cell.day} ${MONTH_SHORT_NAMES[rescheduleCursorMonth]}`
                            )
                          }
                          style={({ pressed }) => [
                            styles.rescheduleCalDaySlot,
                            pressed && !cell.isPast
                              ? {
                                  backgroundColor: subtleSurface,
                                  borderRadius: 14,
                                }
                              : null,
                          ]}
                        >
                          <NativeText
                            style={{
                              color: cell.isToday
                                ? "#DC4C3E"
                                : cell.isPast || cell.isWeekend
                                ? mutedText
                                : fieldText,
                              fontSize: 11.5,
                              fontWeight: cell.isToday ? "800" : "500",
                              opacity: cell.isPast ? 0.35 : 1,
                            }}
                          >
                            {cell.day}
                          </NativeText>
                        </Pressable>
                      );
                    })}
                  </View>
                ))}

                {/* Seamless Next Month Block (e.g. Dec) */}
                <View
                  style={[
                    styles.rescheduleNextMonthHeader,
                    { borderBottomColor: borderColor },
                  ]}
                >
                  <NativeText
                    style={{
                      color: fieldText,
                      fontSize: 11.5,
                      fontWeight: "700",
                    }}
                  >
                    {MONTH_SHORT_NAMES[rescheduleNextMonthDate.getMonth()]}
                    {rescheduleNextMonthDate.getFullYear() !==
                    rescheduleCursorYear
                      ? ` ${rescheduleNextMonthDate.getFullYear()}`
                      : ""}
                  </NativeText>
                </View>

                {rescheduleNextMonthWeeks.map((week, wIdx) => (
                  <View
                    key={`rs-m2-${wIdx}`}
                    style={styles.rescheduleCalWeekRow}
                  >
                    {week.map((cell, cIdx) => {
                      if (!cell) {
                        return (
                          <View
                            key={`rs-m2-e-${wIdx}-${cIdx}`}
                            style={styles.rescheduleCalDaySlot}
                          />
                        );
                      }
                      return (
                        <Pressable
                          key={cell.dateStr}
                          disabled={cell.isPast}
                          onPress={() =>
                            handlePickDate(
                              cell.dateStr,
                              `${cell.day} ${MONTH_SHORT_NAMES[rescheduleNextMonthDate.getMonth()]}`
                            )
                          }
                          style={({ pressed }) => [
                            styles.rescheduleCalDaySlot,
                            pressed && !cell.isPast
                              ? {
                                  backgroundColor: subtleSurface,
                                  borderRadius: 14,
                                }
                              : null,
                          ]}
                        >
                          <NativeText
                            style={{
                              color: cell.isToday
                                ? "#DC4C3E"
                                : cell.isPast || cell.isWeekend
                                ? mutedText
                                : fieldText,
                              fontSize: 11.5,
                              fontWeight: cell.isToday ? "800" : "500",
                              opacity: cell.isPast ? 0.35 : 1,
                            }}
                          >
                            {cell.day}
                          </NativeText>
                        </Pressable>
                      );
                    })}
                  </View>
                ))}
              </ScrollView>
            </View>

            {/* 4. Bottom Stacked Buttons ("Time" and "Repeat") */}
            <View
              style={[
                styles.rescheduleFooterSection,
                { borderTopColor: borderColor },
              ]}
            >
              <Pressable
                onPress={() => {
                  setShowRescheduleRepeatPanel(false);
                  setShowRescheduleTimePanel((prev) => !prev);
                }}
                style={[
                  styles.rescheduleFooterActionBtn,
                  {
                    borderColor: rescheduleTime ? "#E75246" : borderColor,
                    backgroundColor: showRescheduleTimePanel
                      ? subtleSurface
                      : cardSurface,
                  },
                ]}
              >
                <Ionicons
                  name="time-outline"
                  size={13}
                  color={rescheduleTime ? "#E75246" : mutedText}
                  style={{ marginRight: 5 }}
                />
                <NativeText
                  style={{
                    color: rescheduleTime ? "#E75246" : mutedText,
                    fontSize: 12,
                    fontWeight: "600",
                  }}
                >
                  {rescheduleTime ? `Time: ${rescheduleTime}` : "Time"}
                </NativeText>
              </Pressable>

              {showRescheduleTimePanel ? (
                <View
                  style={[
                    styles.rescheduleInlineSubPanel,
                    {
                      backgroundColor: subtleSurface,
                      borderColor: borderColor,
                    },
                  ]}
                >
                  <View style={styles.rescheduleTimeInputRow}>
                    <NativeTextInput
                      value={rescheduleTimeDraft}
                      onChangeText={setRescheduleTimeDraft}
                      onSubmitEditing={() => {
                        const m = rescheduleTimeDraft
                          .trim()
                          .match(/^(\d{1,2}):(\d{2})$/);
                        if (m) {
                          const h = Number(m[1]);
                          const min = Number(m[2]);
                          if (h >= 0 && h <= 23 && min >= 0 && min <= 59) {
                            const formatted = `${String(h).padStart(2, "0")}:${String(min).padStart(2, "0")}`;
                            setRescheduleTime(formatted);
                            setRescheduleTimeDraft(formatted);
                            setShowRescheduleTimePanel(false);
                          }
                        }
                      }}
                      placeholder="HH:MM (e.g. 14:30)"
                      placeholderTextColor={mutedText}
                      style={[
                        styles.rescheduleTimeSmallInput,
                        {
                          color: fieldText,
                          borderColor: borderColor,
                          backgroundColor: cardSurface,
                        },
                        Platform.OS === "web"
                          ? ({ outlineStyle: "none" } as any)
                          : null,
                      ]}
                    />
                    {rescheduleTime ? (
                      <Pressable
                        onPress={() => {
                          setRescheduleTime("");
                          setRescheduleTimeDraft("");
                        }}
                        style={{ paddingHorizontal: 6 }}
                      >
                        <NativeText
                          style={{
                            color: "#DC4C3E",
                            fontSize: 11.5,
                            fontWeight: "600",
                          }}
                        >
                          Clear
                        </NativeText>
                      </Pressable>
                    ) : null}
                  </View>
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={{ gap: 5 }}
                  >
                    {RESCHEDULE_TIME_SLOTS.map((slot) => {
                      const active = rescheduleTime === slot;
                      return (
                        <Pressable
                          key={`rs-tm-${slot}`}
                          onPress={() => {
                            setRescheduleTime(slot);
                            setRescheduleTimeDraft(slot);
                            setShowRescheduleTimePanel(false);
                          }}
                          style={[
                            styles.rescheduleMiniChip,
                            {
                              backgroundColor: active ? "#E75246" : cardSurface,
                              borderColor: active ? "#E75246" : borderColor,
                            },
                          ]}
                        >
                          <NativeText
                            style={{
                              color: active ? "#FFF" : fieldText,
                              fontSize: 11,
                              fontWeight: "600",
                            }}
                          >
                            {slot}
                          </NativeText>
                        </Pressable>
                      );
                    })}
                  </ScrollView>
                </View>
              ) : null}

              <Pressable
                onPress={() => {
                  setShowRescheduleTimePanel(false);
                  setShowRescheduleRepeatPanel((prev) => !prev);
                }}
                style={[
                  styles.rescheduleFooterActionBtn,
                  {
                    borderColor:
                      rescheduleRecurrence && rescheduleRecurrence !== "None"
                        ? "#E75246"
                        : borderColor,
                    backgroundColor: showRescheduleRepeatPanel
                      ? subtleSurface
                      : cardSurface,
                  },
                ]}
              >
                <Ionicons
                  name="repeat-outline"
                  size={13}
                  color={
                    rescheduleRecurrence && rescheduleRecurrence !== "None"
                      ? "#E75246"
                      : mutedText
                  }
                  style={{ marginRight: 5 }}
                />
                <NativeText
                  style={{
                    color:
                      rescheduleRecurrence && rescheduleRecurrence !== "None"
                        ? "#E75246"
                        : mutedText,
                    fontSize: 12,
                    fontWeight: "600",
                  }}
                >
                  {rescheduleRecurrence && rescheduleRecurrence !== "None"
                    ? `Repeat: ${rescheduleRecurrence}`
                    : "Repeat"}
                </NativeText>
              </Pressable>

              {showRescheduleRepeatPanel ? (
                <View
                  style={[
                    styles.rescheduleInlineSubPanel,
                    {
                      backgroundColor: subtleSurface,
                      borderColor: borderColor,
                    },
                  ]}
                >
                  <View style={styles.rescheduleRepeatChipsWrap}>
                    {RESCHEDULE_REPEAT_OPTIONS.map((opt) => {
                      const active = (rescheduleRecurrence || "None") === opt;
                      return (
                        <Pressable
                          key={`rs-rep-${opt}`}
                          onPress={() => {
                            setRescheduleRecurrence(opt === "None" ? "" : opt);
                            setShowRescheduleRepeatPanel(false);
                          }}
                          style={[
                            styles.rescheduleMiniChip,
                            {
                              backgroundColor: active ? "#E75246" : cardSurface,
                              borderColor: active ? "#E75246" : borderColor,
                            },
                          ]}
                        >
                          <NativeText
                            style={{
                              color: active ? "#FFF" : fieldText,
                              fontSize: 11,
                              fontWeight: "600",
                            }}
                          >
                            {opt}
                          </NativeText>
                        </Pressable>
                      );
                    })}
                  </View>
                </View>
              ) : null}
            </View>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

type MobileExpandedCalCell = {
  dateObj: Date;
  dateStr: string;
  dayNum: number;
  monthShort: string | null;
  isToday: boolean;
  isPast: boolean;
};

function buildMobileExpandedCalendarRows(
  anchorDate: Date,
  todayStr: string
): MobileExpandedCalCell[][] {
  const mondayStart = getMondayOfDate(anchorDate);
  const now = new Date();
  const todayStartMs = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate()
  ).getTime();

  const lastDayOfAnchorMonth = new Date(
    anchorDate.getFullYear(),
    anchorDate.getMonth() + 1,
    0
  );
  const fifthWeekEnd = new Date(
    mondayStart.getFullYear(),
    mondayStart.getMonth(),
    mondayStart.getDate() + 34
  );
  const weekCount =
    anchorDate.getDate() === 1 &&
    fifthWeekEnd.getTime() < lastDayOfAnchorMonth.getTime()
      ? 6
      : 5;

  const rows: MobileExpandedCalCell[][] = [];
  for (let w = 0; w < weekCount; w++) {
    const row: MobileExpandedCalCell[] = [];
    for (let d = 0; d < 7; d++) {
      const cellDate = new Date(
        mondayStart.getFullYear(),
        mondayStart.getMonth(),
        mondayStart.getDate() + w * 7 + d
      );
      const dayNum = cellDate.getDate();
      const dateStr = formatDateToDDMMYYYY(cellDate);
      row.push({
        dateObj: cellDate,
        dateStr,
        dayNum,
        monthShort: dayNum === 1 ? MONTH_SHORT_NAMES[cellDate.getMonth()] : null,
        isToday: dateStr === todayStr,
        isPast: cellDate.getTime() < todayStartMs,
      });
    }
    rows.push(row);
  }
  return rows;
}

export type TaskListViewProps = {
  taskArray: TaskItem[];
  setTaskArray: React.Dispatch<React.SetStateAction<TaskItem[]>>;
  themeColors: TaskThemeColors;
  projectId?: string;
  projectOwnerId?: string;
  memberEmails?: string[];
  canEditTasks?: boolean;
  priorityScoreMap?: Record<string, PriorityInsight>;
  onOpenSmartScheduler?: (taskKey?: string) => void;
  onOpenAICapture?: () => void;
  listScope?: "upcoming" | "today";
  onChangeListScope?: (scope: "upcoming" | "today") => void;
  onToggleStatus: (item: TaskItem, nextStatus: string) => Promise<void>;
  onOpenDetail: (item: TaskItem) => void;
  onOpenEdit: (item: TaskItem) => void;
  onConfirmDelete: (rowKey: string, attachmentURL?: string) => void;
  onNavigateAdd: (prefill?: string | TaskAddPrefill) => void;
  onSyncCalendar: (targetTask?: TaskItem) => Promise<void>;
  onRefreshTasks: () => Promise<void>;
};

export default function TaskListView({
  taskArray,
  setTaskArray,
  themeColors,
  projectId,
  projectOwnerId,
  memberEmails,
  canEditTasks = true,
  priorityScoreMap,
  onOpenSmartScheduler,
  onOpenAICapture,
  listScope,
  onChangeListScope,
  onToggleStatus,
  onOpenDetail,
  onOpenEdit,
  onConfirmDelete,
  onNavigateAdd,
  onSyncCalendar,
  onRefreshTasks,
}: TaskListViewProps) {
  const db = getFirestore();
  const { isMobile, isTouchDevice, mobileWithControlsClearance } =
    useResponsiveLayout();
  const {
    isDarkmode,
    cardSurface,
    subtleSurface,
    borderColor,
    fieldText,
    mutedText,
  } = themeColors;

  const [internalScope, setInternalScope] = useState<"upcoming" | "today">(
    "upcoming"
  );
  const [sortByPriorityScore, setSortByPriorityScore] =
    useState<boolean>(false);
  const activeScope = listScope ?? internalScope;
  const handleSelectScope = useCallback(
    (next: "upcoming" | "today") => {
      if (onChangeListScope) {
        onChangeListScope(next);
      } else {
        setInternalScope(next);
      }
    },
    [onChangeListScope]
  );

  const [listWeekCursorDate, setListWeekCursorDate] = useState<Date>(
    () => new Date()
  );
  const [selectedStripDateStr, setSelectedStripDateStr] = useState<string>(
    () => formatDateToDDMMYYYY(new Date())
  );
  // Contiguous Scroll Window Anchor (Decoupled from listWeekCursorDate so scrolling never mutates earlier sections)
  const [windowStartDate, setWindowStartDate] = useState<Date>(() => {
    const t = new Date();
    return new Date(t.getFullYear(), t.getMonth(), t.getDate(), 0, 0, 0, 0);
  });
  const [windowDaysCount, setWindowDaysCount] = useState<number>(90);

  const [showMonthPopover, setShowMonthPopover] = useState<boolean>(false);
  const [mobileCalendarExpanded, setMobileCalendarExpanded] =
    useState<boolean>(false);
  const [calSlideX] = useState(() => new Animated.Value(0));
  const [calSlideOpacity] = useState(() => new Animated.Value(1));
  const [popoverMonthCursor, setPopoverMonthCursor] = useState<Date>(
    () => new Date(new Date().getFullYear(), new Date().getMonth(), 1)
  );

  const taskCountsByDate = useMemo(() => {
    const counts = new Map<string, number>();
    taskArray.forEach((task) => {
      const trimmed = (task.dueDate ?? "").trim();
      if (!trimmed) return;
      const parsed = parseDDMMYYYYToDate(trimmed);
      const key = parsed ? formatDateToDDMMYYYY(parsed) : trimmed;
      counts.set(key, (counts.get(key) ?? 0) + 1);
    });
    return counts;
  }, [taskArray]);

  const renderCalendarTaskDots = (count: number, dotColor: string) => {
    if (count <= 0) return null;
    const maxVisibleDots = 5;
    const visibleCount = Math.min(count, maxVisibleDots);
    return (
      <>
        {Array.from({ length: visibleCount }, (_, idx) => (
          <View
            key={`tdot-${idx}`}
            style={[
              styles.calendarTaskDot,
              { backgroundColor: dotColor },
            ]}
          />
        ))}
        {count > maxVisibleDots ? (
          <NativeText
            style={{
              color: dotColor,
              fontSize: 8,
              fontWeight: "700",
              lineHeight: 8,
              marginLeft: 0.5,
            }}
          >
            +
          </NativeText>
        ) : null}
      </>
    );
  };
  const [overdueCollapsed, setOverdueCollapsed] = useState<boolean>(false);
  const [showConnectCalBanner, setShowConnectCalBanner] =
    useState<boolean>(true);
  const [showConnectCalHint, setShowConnectCalHint] = useState<boolean>(false);

  const sectionsScrollRef = useRef<ScrollView | null>(null);
  const sectionOffsetsRef = useRef<Record<string, number>>({});
  const isProgrammaticScrollRef = useRef<boolean>(false);
  const pendingScrollDateStrRef = useRef<string | null>(null);
  const programmaticTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null
  );
  const calTouchStartRef = useRef<{
    startX: number;
    startY: number;
    lastX: number;
    lastY: number;
  } | null>(null);
  const suppressCalTapRef = useRef<boolean>(false);
  const suppressCalTapTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null
  );

  // Pop-up Inline Composer State (null by default -> opens when user clicks "+ Add task")
  const [activeComposerDateStr, setActiveComposerDateStr] = useState<
    string | null
  >(null);
  const [quickAddTitle, setQuickAddTitle] = useState<string>("");
  const [quickAddCategory, setQuickAddCategory] = useState<string>("");
  const [quickAddReminderTime, setQuickAddReminderTime] = useState<string>("");
  const [quickAddAttachments, setQuickAddAttachments] = useState<
    QuickLocalAttachment[]
  >([]);
  const [quickAddTargetDateStr, setQuickAddTargetDateStr] = useState<string>(
    () => formatDateToDDMMYYYY(new Date())
  );
  const [activeOptionMenu, setActiveOptionMenu] = useState<
    "none" | "plus" | "category" | "date" | "time"
  >("none");
  const [savingQuickAdd, setSavingQuickAdd] = useState<boolean>(false);
  const [detailsArrowHovered, setDetailsArrowHovered] =
    useState<boolean>(false);
  const [hoveredTaskKey, setHoveredTaskKey] = useState<string | null>(null);
  const [hoveredActionBtn, setHoveredActionBtn] = useState<{
    taskKey: string;
    action: "edit" | "more";
  } | null>(null);
  const [openMoreMenuTaskKey, setOpenMoreMenuTaskKey] = useState<string | null>(
    null
  );
  const [showReschedulePopover, setShowReschedulePopover] =
    useState<boolean>(false);
  const [rescheduleAnchorRect, setRescheduleAnchorRect] =
    useState<RescheduleAnchorRect | null>(null);
  const rescheduleTriggerRef = useRef<React.ComponentRef<typeof View> | null>(
    null
  );

  // Dismiss task More actions & Reschedule popovers on Escape key on Web
  useEffect(() => {
    if (Platform.OS !== "web" || typeof window === "undefined") return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpenMoreMenuTaskKey(null);
        setShowReschedulePopover(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  useEffect(() => {
    return () => {
      if (suppressCalTapTimerRef.current) {
        clearTimeout(suppressCalTapTimerRef.current);
      }
    };
  }, []);

  // Merge default categories with any custom categories present on loaded tasks (excluding Inbox)
  const availableCategories = useMemo(() => {
    const set = new Set<string>(DEFAULT_CATEGORIES);
    taskArray.forEach((t) => {
      const trimmedCat = (t.category ?? "").trim();
      if (
        trimmedCat &&
        trimmedCat.toLowerCase() !== "inbox" &&
        trimmedCat !== "-"
      ) {
        set.add(trimmedCat);
      }
    });
    return Array.from(set);
  }, [taskArray]);

  const lockProgrammaticScroll = useCallback((durationMs = 450) => {
    isProgrammaticScrollRef.current = true;
    if (programmaticTimerRef.current) {
      clearTimeout(programmaticTimerRef.current);
    }
    programmaticTimerRef.current = setTimeout(() => {
      isProgrammaticScrollRef.current = false;
      programmaticTimerRef.current = null;
    }, durationMs);
  }, []);

  const jumpToDate = useCallback(
    (targetDate: Date, animated = true) => {
      const cleanTarget = new Date(
        targetDate.getFullYear(),
        targetDate.getMonth(),
        targetDate.getDate(),
        0,
        0,
        0,
        0
      );
      const targetStr = formatDateToDDMMYYYY(cleanTarget);

      lockProgrammaticScroll(500);
      setListWeekCursorDate(cleanTarget);
      setSelectedStripDateStr(targetStr);
      setShowMonthPopover(false);

      const diffDays = Math.round(
        (cleanTarget.getTime() - windowStartDate.getTime()) / 86400000
      );

      if (diffDays >= 0 && diffDays < windowDaysCount - 7) {
        const targetY = sectionOffsetsRef.current[targetStr];
        if (typeof targetY === "number") {
          sectionsScrollRef.current?.scrollTo({
            y: Math.max(0, targetY - 4),
            animated,
          });
        } else {
          pendingScrollDateStrRef.current = targetStr;
        }
      } else {
        // Rebase contiguous window to the Monday of the chosen target week
        const mondayOfTarget = getMondayOfDate(cleanTarget);
        sectionOffsetsRef.current = {};
        pendingScrollDateStrRef.current = targetStr;
        setWindowStartDate(mondayOfTarget);
        setWindowDaysCount(90);
      }
    },
    [lockProgrammaticScroll, windowDaysCount, windowStartDate]
  );

  const handleStepMobileCalendar = useCallback(
    (direction: 1 | -1) => {
      if (isMobile && mobileCalendarExpanded) {
        const nextMonthFirst = new Date(
          listWeekCursorDate.getFullYear(),
          listWeekCursorDate.getMonth() + direction,
          1
        );
        jumpToDate(nextMonthFirst, true);
        return;
      }
      const shiftedWeek = new Date(
        listWeekCursorDate.getFullYear(),
        listWeekCursorDate.getMonth(),
        listWeekCursorDate.getDate() + direction * 7
      );
      jumpToDate(getMondayOfDate(shiftedWeek), true);
    },
    [isMobile, jumpToDate, listWeekCursorDate, mobileCalendarExpanded]
  );

  const triggerCalTapSuppress = useCallback(() => {
    suppressCalTapRef.current = true;
    if (suppressCalTapTimerRef.current) {
      clearTimeout(suppressCalTapTimerRef.current);
    }
    suppressCalTapTimerRef.current = setTimeout(() => {
      suppressCalTapRef.current = false;
    }, 140);
  }, []);

  const readTouchXY = (e: any): { x: number; y: number } | null => {
    const touch =
      e?.nativeEvent?.changedTouches?.[0] ??
      e?.nativeEvent?.touches?.[0] ??
      e?.nativeEvent;
    const x =
      typeof touch?.pageX === "number"
        ? touch.pageX
        : typeof e?.clientX === "number"
        ? e.clientX
        : null;
    const y =
      typeof touch?.pageY === "number"
        ? touch.pageY
        : typeof e?.clientY === "number"
        ? e.clientY
        : null;
    if (x === null || y === null) return null;
    return { x, y };
  };

  const handleMobileCalendarTouchStart = useCallback((e: any) => {
    const pt = readTouchXY(e);
    if (pt) {
      calTouchStartRef.current = {
        startX: pt.x,
        startY: pt.y,
        lastX: pt.x,
        lastY: pt.y,
      };
    }
  }, []);

  const handleMobileCalendarMoveCapture = useCallback((e: any): boolean => {
    const pt = readTouchXY(e);
    if (!pt) return false;
    if (!calTouchStartRef.current) {
      calTouchStartRef.current = {
        startX: pt.x,
        startY: pt.y,
        lastX: pt.x,
        lastY: pt.y,
      };
      return false;
    }
    calTouchStartRef.current.lastX = pt.x;
    calTouchStartRef.current.lastY = pt.y;
    const absDx = Math.abs(pt.x - calTouchStartRef.current.startX);
    const absDy = Math.abs(pt.y - calTouchStartRef.current.startY);
    return (
      (absDx > 10 && absDx > absDy * 1.15) ||
      (absDy > 14 && absDy > absDx * 1.2)
    );
  }, []);

  const resetCalendarSlide = useCallback(() => {
    const useNative = Platform.OS !== "web";
    Animated.parallel([
      Animated.spring(calSlideX, {
        toValue: 0,
        tension: 120,
        friction: 14,
        useNativeDriver: useNative,
      }),
      Animated.timing(calSlideOpacity, {
        toValue: 1,
        duration: 140,
        useNativeDriver: useNative,
      }),
    ]).start();
  }, [calSlideOpacity, calSlideX]);

  const animateMobileCalendarStep = useCallback(
    (direction: 1 | -1) => {
      if (!isMobile) {
        handleStepMobileCalendar(direction);
        return;
      }
      const useNative = Platform.OS !== "web";
      const exitX = direction === 1 ? -48 : 48;
      const enterX = direction === 1 ? 48 : -48;

      Animated.parallel([
        Animated.timing(calSlideX, {
          toValue: exitX,
          duration: 90,
          easing: Easing.out(Easing.quad),
          useNativeDriver: useNative,
        }),
        Animated.timing(calSlideOpacity, {
          toValue: 0,
          duration: 90,
          useNativeDriver: useNative,
        }),
      ]).start(() => {
        handleStepMobileCalendar(direction);
        calSlideX.setValue(enterX);
        calSlideOpacity.setValue(0);
        Animated.parallel([
          Animated.timing(calSlideX, {
            toValue: 0,
            duration: 195,
            easing: Easing.out(Easing.cubic),
            useNativeDriver: useNative,
          }),
          Animated.timing(calSlideOpacity, {
            toValue: 1,
            duration: 185,
            easing: Easing.out(Easing.quad),
            useNativeDriver: useNative,
          }),
        ]).start();
      });
    },
    [calSlideOpacity, calSlideX, handleStepMobileCalendar, isMobile]
  );

  const handleMobileCalendarResponderMove = useCallback(
    (e: any) => {
      const pt = readTouchXY(e);
      if (pt && calTouchStartRef.current) {
        calTouchStartRef.current.lastX = pt.x;
        calTouchStartRef.current.lastY = pt.y;
        const dx = pt.x - calTouchStartRef.current.startX;
        const dy = pt.y - calTouchStartRef.current.startY;
        if (Math.abs(dx) > Math.abs(dy)) {
          const dampedX = Math.max(-90, Math.min(90, dx * 0.45));
          calSlideX.setValue(dampedX);
          calSlideOpacity.setValue(Math.max(0.55, 1 - Math.abs(dx) / 280));
        }
      }
    },
    [calSlideOpacity, calSlideX]
  );

  const handleMobileCalendarGestureFinish = useCallback(
    (e: any) => {
      const tracked = calTouchStartRef.current;
      calTouchStartRef.current = null;
      if (!tracked) return;
      const pt = readTouchXY(e);
      const endX = pt ? pt.x : tracked.lastX;
      const endY = pt ? pt.y : tracked.lastY;
      const dx = endX - tracked.startX;
      const dy = endY - tracked.startY;
      const absDx = Math.abs(dx);
      const absDy = Math.abs(dy);

      if (absDx > 32 && absDx > absDy * 1.15) {
        triggerCalTapSuppress();
        // Swipe left (dx < 0) -> next month/week; swipe right (dx > 0) -> previous month/week
        animateMobileCalendarStep(dx < 0 ? 1 : -1);
        return;
      }

      resetCalendarSlide();

      if (absDy > 20 && absDy > absDx * 1.15) {
        triggerCalTapSuppress();
        setMobileCalendarExpanded(dy > 0);
      }
    },
    [animateMobileCalendarStep, resetCalendarSlide, triggerCalTapSuppress]
  );

  const handleSelectWeekStripDay = (dayDateStr: string) => {
    const parsed = parseDDMMYYYYToDate(dayDateStr);
    if (parsed) {
      jumpToDate(parsed, true);
    }
  };

  const handleSelectDateFromMonthPopover = (pickedDate: Date) => {
    jumpToDate(pickedDate, false);
  };

  const handleOpenInlineComposer = (sectionDateStr: string) => {
    setActiveComposerDateStr(sectionDateStr);
    setQuickAddTargetDateStr(sectionDateStr);
    setSelectedStripDateStr(sectionDateStr);
    setActiveOptionMenu("none");
  };

  const handleCloseInlineComposer = () => {
    setActiveComposerDateStr(null);
    setQuickAddTitle("");
    setQuickAddCategory("");
    setQuickAddReminderTime("");
    setQuickAddAttachments([]);
    setActiveOptionMenu("none");
    setDetailsArrowHovered(false);
  };

  const handleOpenComposerDetails = () => {
    onNavigateAdd({
      dueDate: quickAddTargetDateStr,
      title: quickAddTitle,
      category: quickAddCategory,
      dueTime: quickAddReminderTime,
    });
    handleCloseInlineComposer();
  };

  const handlePickQuickAttachment = async () => {
    setActiveOptionMenu("none");
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: "*/*",
        copyToCacheDirectory: true,
        multiple: true,
      });
      if (!result.canceled && Array.isArray(result.assets)) {
        const newlyPicked: QuickLocalAttachment[] = result.assets.map(
          (asset) => ({
            id: `qatt_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            name: asset.name || "Document",
            uri: asset.uri,
            mimeType: asset.mimeType || "application/octet-stream",
            fileTypeLabel: getQuickFileTypeLabel(
              asset.name || "Document",
              asset.mimeType
            ),
            size: asset.size,
            file: asset.file,
          })
        );
        setQuickAddAttachments((prev) => [...prev, ...newlyPicked]);
      }
    } catch (error) {
      console.error("Quick attachment picker error:", error);
      showTaskMessage(
        "Attachment error",
        "Couldn't pick document. Please try again."
      );
    }
  };

  const uploadQuickAttachment = async (
    att: QuickLocalAttachment,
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
        contentType:
          att.mimeType || att.file.type || "application/octet-stream",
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

  const closeReschedulePopover = useCallback(() => {
    setShowReschedulePopover(false);
  }, []);

  const handleRescheduleOverdueTasks = useCallback(
    async (
      overdueList: TaskItem[],
      targetDateStr: string,
      options?: {
        targetLabel?: string;
        timeStr?: string;
        recurrenceStr?: string;
      }
    ) => {
      if (!canEditTasks) {
        showTaskMessage(
          "Permission restricted",
          "Your project role does not allow rescheduling tasks."
        );
        return;
      }
      if (overdueList.length === 0) return;
      const nowMs = Date.now();
      const targetParsed = targetDateStr
        ? parseDDMMYYYYToDate(targetDateStr)
        : null;
      const normalizedTime = (options?.timeStr ?? "").trim();
      const normalizedRepeat = (options?.recurrenceStr ?? "").trim();

      const buildTaskReschedulePatch = (
        od: TaskItem
      ): Record<string, unknown> => {
        const patch: Record<string, unknown> = {
          dueDate: targetDateStr,
          updatedDate: nowMs,
        };

        if (!targetDateStr) {
          patch.taskStartDate = "";
          patch.startTime = "";
          patch.dueTime = "";
          patch.reminderTime = "-";
        } else if (targetParsed) {
          // Keep multi-day taskStartDate valid if present
          const oldStart = parseDDMMYYYYToDate(od.taskStartDate);
          const oldDue = parseDDMMYYYYToDate(od.dueDate);
          if (oldStart && oldDue) {
            const spanDays = Math.max(
              0,
              Math.round((oldDue.getTime() - oldStart.getTime()) / 86400000)
            );
            if (spanDays > 0) {
              const shiftedStart = new Date(targetParsed);
              shiftedStart.setDate(targetParsed.getDate() - spanDays);
              patch.taskStartDate = formatDateToDDMMYYYY(shiftedStart);
            } else {
              patch.taskStartDate = targetDateStr;
            }
          }
        }

        if (normalizedTime && targetDateStr) {
          patch.dueTime = normalizedTime;
          patch.reminderTime = normalizedTime;
        }

        if (normalizedRepeat) {
          patch.recurrence = normalizedRepeat;
          if (normalizedRepeat === "Weekly" && targetParsed) {
            patch.recurrenceDays = [targetParsed.getDay()];
          } else if (normalizedRepeat === "None") {
            patch.recurrenceDays = [];
          }
        }

        return patch;
      };

      const patchesByKey = new Map<string, Record<string, unknown>>();
      overdueList.forEach((od) => {
        patchesByKey.set(od.key, buildTaskReschedulePatch(od));
      });

      closeReschedulePopover();

      setTaskArray((prev) =>
        prev.map((t) => {
          const patch = patchesByKey.get(t.key);
          return patch ? ({ ...t, ...patch } as TaskItem) : t;
        })
      );

      try {
        await Promise.all(
          overdueList.map((od) =>
            updateDoc(
              doc(db, "Task", od.key),
              patchesByKey.get(od.key) as Record<string, any>
            )
          )
        );
        const destText =
          options?.targetLabel || (targetDateStr ? targetDateStr : "No date");
        showTaskMessage(
          "Rescheduled",
          `Rescheduled ${overdueList.length} overdue ${
            overdueList.length === 1 ? "task" : "tasks"
          } to ${destText}.`
        );
      } catch (error) {
        console.error("Failed to reschedule overdue tasks:", error);
        void onRefreshTasks();
      }
    },
    [canEditTasks, closeReschedulePopover, setTaskArray, db, onRefreshTasks]
  );

  const handleInlineQuickAddTask = async () => {
    if (!canEditTasks) {
      showTaskMessage(
        "Permission restricted",
        "Your project role does not allow creating tasks."
      );
      return;
    }
    const trimmed = quickAddTitle.trim();
    if (!trimmed) {
      showTaskMessage("Validation", "Please enter a task title.");
      return;
    }

    const auth = getAuth();
    const currentUser = auth.currentUser;
    if (!currentUser) {
      showTaskMessage("Authentication", "Please log in to add a task.");
      return;
    }

    let targetDueDate =
      quickAddTargetDateStr || formatDateToDDMMYYYY(new Date());
    let targetReminder = quickAddReminderTime.trim();
    let targetPriority = "Medium";

    if (/\btomorrow\b/i.test(trimmed)) {
      const tmr = new Date();
      tmr.setDate(tmr.getDate() + 1);
      targetDueDate = formatDateToDDMMYYYY(tmr);
    }
    if (/\bp1\b/i.test(trimmed)) targetPriority = "Urgent";
    else if (/\bp2\b/i.test(trimmed)) targetPriority = "High";
    else if (/\bp3\b/i.test(trimmed)) targetPriority = "Medium";
    else if (/\bp4\b/i.test(trimmed)) targetPriority = "Low";

    if (/\bafternoon\b/i.test(trimmed)) {
      targetReminder = "14:00";
    } else if (/\bevening\b/i.test(trimmed)) {
      targetReminder = "19:00";
    }

    setSavingQuickAdd(true);
    try {
      const uploadedAttachments: TaskAttachment[] = [];
      for (const att of quickAddAttachments) {
        const uploaded = await uploadQuickAttachment(att, currentUser.uid);
        uploadedAttachments.push(uploaded);
      }
      const primaryAttachment = uploadedAttachments[0];

      const normalizedMemberEmails = Array.from(
        new Set(
          [
            ...(Array.isArray(memberEmails) ? memberEmails : []),
            currentUser.email || "",
          ]
            .map((e) => e.trim().toLowerCase())
            .filter(Boolean)
        )
      );

      const now = Date.now();
      const newTaskPayload = {
        taskTitle: trimmed,
        taskDescription: "",
        steps: [],
        category: quickAddCategory,
        priority: targetPriority,
        status: "To Do",
        recurrence: "None",
        dueDate: targetDueDate,
        reminderTime: targetReminder || "-",
        estimatedMinutes: 60,
        progressPercent: 0,
        attachmentURL: primaryAttachment?.url || "",
        attachmentName: primaryAttachment?.name || "",
        attachmentType: primaryAttachment?.fileTypeLabel || "",
        attachments: uploadedAttachments,
        startDate: now,
        updatedDate: now,
        comments: [],
        projectId: (projectId || "").trim() || "personal_todos",
        projectOwnerId: (projectOwnerId || "").trim() || currentUser.uid,
        memberEmails: normalizedMemberEmails,
        CreatedUser: {
          CreatedUserId: currentUser.uid,
          CreatedUserName:
            currentUser.displayName || currentUser.email || "User",
          CreatedUserPhoto: currentUser.photoURL || null,
        },
      };

      const docRef = await addDoc(collection(db, "Task"), newTaskPayload);
      setTaskArray((prev) => [{ key: docRef.id, ...newTaskPayload }, ...prev]);
      setQuickAddTitle("");
      setQuickAddCategory("");
      setQuickAddReminderTime("");
      setQuickAddAttachments([]);
      setActiveOptionMenu("none");
      setActiveComposerDateStr(null);
    } catch (error) {
      showTaskMessage(
        "Quick add failed",
        error instanceof Error ? error.message : "Couldn't add task."
      );
    } finally {
      setSavingQuickAdd(false);
    }
  };

  const stopRowEventPropagation = (e: any) => {
    if (e && typeof e.stopPropagation === "function") {
      e.stopPropagation();
    }
  };

  const renderTodoistTaskRow = (item: TaskItem, isOverdueRow = false) => {
    const isCompleted = item.status === "Completed";
    const steps = Array.isArray(item.steps) ? item.steps : [];
    const completedSteps = steps.filter((s) => s.completed).length;
    const commentCount = Array.isArray(item.comments)
      ? item.comments.length
      : 0;
    const dateTimeLabel = formatTodoistShortDateTime(
      item.dueDate,
      item.reminderTime
    );
    const dateColor = isCompleted
      ? mutedText
      : isOverdueRow
      ? "#DC4C3E"
      : "#058527";

    const isRowHovered = hoveredTaskKey === item.key;
    const isMoreMenuOpen = openMoreMenuTaskKey === item.key;
    const showHoverActions =
      canEditTasks && (isTouchDevice || isRowHovered || isMoreMenuOpen);
    const isEditBtnHovered =
      hoveredActionBtn?.taskKey === item.key &&
      hoveredActionBtn?.action === "edit";
    const isMoreBtnHovered =
      hoveredActionBtn?.taskKey === item.key &&
      hoveredActionBtn?.action === "more";

    const rowWebHoverProps =
      Platform.OS === "web"
        ? ({
            onMouseEnter: () => setHoveredTaskKey(item.key),
            onMouseLeave: () => {
              setHoveredTaskKey((prev) => (prev === item.key ? null : prev));
              setHoveredActionBtn((prev) =>
                prev?.taskKey === item.key ? null : prev
              );
            },
          } as any)
        : {};

    return (
      <View
        key={item.key}
        {...rowWebHoverProps}
        style={[
          styles.todoistTaskRow,
          {
            borderBottomColor: isDarkmode ? "#2B2F3A" : "#F0F0F0",
            zIndex: isMoreMenuOpen ? 5000 : isRowHovered ? 3000 : 1,
          },
        ]}
      >
        <Pressable
          disabled={!canEditTasks}
          onPress={() =>
            void onToggleStatus(item, isCompleted ? "To Do" : "Completed")
          }
          style={[
            styles.todoistCircleCheck,
            {
              borderColor: isCompleted ? "#058527" : mutedText,
              backgroundColor: isCompleted ? "#058527" : "transparent",
              opacity: canEditTasks ? 1 : 0.55,
            },
          ]}
        >
          {isCompleted ? (
            <Ionicons name="checkmark" size={12} color="#FFF" />
          ) : null}
        </Pressable>

        <Pressable
          onPress={() => {
            if (openMoreMenuTaskKey) {
              setOpenMoreMenuTaskKey(null);
              return;
            }
            onOpenDetail(item);
          }}
          style={styles.todoistTaskCenter}
        >
          <NativeText
            style={{
              color: isCompleted ? mutedText : fieldText,
              fontSize: 14,
              fontWeight: "500",
              textDecorationLine: isCompleted ? "line-through" : "none",
            }}
          >
            {item.taskTitle || "Untitled task"}
          </NativeText>

          {item.taskDescription ? (
            <NativeText
              numberOfLines={1}
              style={{ color: mutedText, fontSize: 12, marginTop: 2 }}
            >
              {item.taskDescription}
            </NativeText>
          ) : null}

          <View style={styles.todoistTaskMetaLine}>
            <View style={styles.todoistDateMetaItem}>
              <Ionicons
                name="calendar-clear-outline"
                size={11}
                color={dateColor}
                style={{ marginRight: 4 }}
              />
              <NativeText
                style={{
                  color: dateColor,
                  fontSize: 11,
                  fontWeight: "500",
                }}
              >
                {dateTimeLabel}
              </NativeText>
            </View>

            {steps.length > 0 ? (
              <NativeText style={{ color: mutedText, fontSize: 11 }}>
                • ☑️ {completedSteps}/{steps.length}
              </NativeText>
            ) : null}

            {commentCount > 0 ? (
              <NativeText style={{ color: mutedText, fontSize: 11 }}>
                • 💬 {commentCount}
              </NativeText>
            ) : null}

            {item.attachmentURL ? (
              <NativeText style={{ color: mutedText, fontSize: 11 }}>
                • 📎
              </NativeText>
            ) : null}

            {sortByPriorityScore && !isCompleted ? (() => {
              const effScore = getEffectivePriorityScore(item, priorityScoreMap);
              const scoreMeta = getPriorityScoreMeta(effScore);
              return (
                <View
                  style={[
                    styles.listPriorityScorePill,
                    { backgroundColor: scoreMeta.bg },
                  ]}
                >
                  <NativeText
                    style={{
                      color: scoreMeta.text,
                      fontSize: 10,
                      fontWeight: "700",
                    }}
                  >
                    {scoreMeta.label} {effScore.toFixed(2)}
                  </NativeText>
                </View>
              );
            })() : null}
          </View>
        </Pressable>

        <View
          style={[
            styles.todoistTaskRightCol,
            {
              zIndex:
                isMoreMenuOpen || isRowHovered || isEditBtnHovered || isMoreBtnHovered
                  ? 6000
                  : 2,
            },
          ]}
        >
          <View
            {...(Platform.OS === "web"
              ? ({ onMouseDown: stopRowEventPropagation } as any)
              : {})}
            style={[
              styles.todoistRowQuickActions,
              {
                zIndex:
                  isMoreMenuOpen || isEditBtnHovered || isMoreBtnHovered
                    ? 7000
                    : 10,
              },
            ]}
          >
            {showHoverActions ? (
              <>
                {/* Edit task icon (hover = hint only, click = execute onOpenEdit) */}
                <View
                  style={{
                    position: "relative",
                    zIndex: isEditBtnHovered ? 6000 : 2,
                  }}
                >
                  {isEditBtnHovered ? (
                    <View
                      pointerEvents="none"
                      style={styles.todoistActionTooltipWrap}
                    >
                      <View
                        style={[
                          styles.todoistActionTooltip,
                          {
                            backgroundColor: isDarkmode ? "#111318" : "#242424",
                            borderColor: isDarkmode ? "#4B5263" : "#242424",
                          },
                        ]}
                      >
                        <NativeText
                          numberOfLines={1}
                          style={[
                            styles.todoistActionTooltipText,
                            Platform.OS === "web"
                              ? ({ whiteSpace: "nowrap" } as any)
                              : null,
                          ]}
                        >
                          Edit task
                        </NativeText>
                      </View>
                      <View
                        style={[
                          styles.todoistActionTooltipArrow,
                          {
                            borderTopColor: isDarkmode ? "#111318" : "#242424",
                          },
                        ]}
                      />
                    </View>
                  ) : null}
                  <Pressable
                    accessibilityLabel="Edit task"
                    {...(Platform.OS === "web"
                      ? ({
                          onMouseEnter: () =>
                            setHoveredActionBtn({
                              taskKey: item.key,
                              action: "edit",
                            }),
                          onMouseLeave: () =>
                            setHoveredActionBtn((prev) =>
                              prev?.taskKey === item.key &&
                              prev?.action === "edit"
                                ? null
                                : prev
                            ),
                        } as any)
                      : {})}
                    onHoverIn={() =>
                      setHoveredActionBtn({ taskKey: item.key, action: "edit" })
                    }
                    onHoverOut={() =>
                      setHoveredActionBtn((prev) =>
                        prev?.taskKey === item.key && prev?.action === "edit"
                          ? null
                          : prev
                      )
                    }
                    onPress={() => {
                      setHoveredActionBtn(null);
                      setOpenMoreMenuTaskKey(null);
                      onOpenEdit(item);
                    }}
                    style={[
                      styles.todoistActionIconBtn,
                      isEditBtnHovered
                        ? { backgroundColor: subtleSurface }
                        : null,
                    ]}
                  >
                    <Ionicons
                      name="pencil-outline"
                      size={15}
                      color={isEditBtnHovered ? fieldText : mutedText}
                    />
                  </Pressable>
                </View>

                {/* More actions icon (...) (hover = hint only, click = open Delete menu) */}
                <View
                  style={{
                    position: "relative",
                    zIndex: isMoreMenuOpen || isMoreBtnHovered ? 6500 : 2,
                  }}
                >
                  {isMoreBtnHovered && !isMoreMenuOpen ? (
                    <View
                      pointerEvents="none"
                      style={styles.todoistActionTooltipWrap}
                    >
                      <View
                        style={[
                          styles.todoistActionTooltip,
                          {
                            backgroundColor: isDarkmode ? "#111318" : "#242424",
                            borderColor: isDarkmode ? "#4B5263" : "#242424",
                          },
                        ]}
                      >
                        <NativeText
                          numberOfLines={1}
                          style={[
                            styles.todoistActionTooltipText,
                            Platform.OS === "web"
                              ? ({ whiteSpace: "nowrap" } as any)
                              : null,
                          ]}
                        >
                          More actions
                        </NativeText>
                      </View>
                      <View
                        style={[
                          styles.todoistActionTooltipArrow,
                          {
                            borderTopColor: isDarkmode ? "#111318" : "#242424",
                          },
                        ]}
                      />
                    </View>
                  ) : null}
                  <Pressable
                    accessibilityLabel="More actions"
                    {...(Platform.OS === "web"
                      ? ({
                          onMouseEnter: () =>
                            setHoveredActionBtn({
                              taskKey: item.key,
                              action: "more",
                            }),
                          onMouseLeave: () =>
                            setHoveredActionBtn((prev) =>
                              prev?.taskKey === item.key &&
                              prev?.action === "more"
                                ? null
                                : prev
                            ),
                        } as any)
                      : {})}
                    onHoverIn={() =>
                      setHoveredActionBtn({ taskKey: item.key, action: "more" })
                    }
                    onHoverOut={() =>
                      setHoveredActionBtn((prev) =>
                        prev?.taskKey === item.key && prev?.action === "more"
                          ? null
                          : prev
                      )
                    }
                    onPress={() => {
                      setHoveredActionBtn(null);
                      setOpenMoreMenuTaskKey((prev) =>
                        prev === item.key ? null : item.key
                      );
                    }}
                    style={[
                      styles.todoistActionIconBtn,
                      isMoreBtnHovered || isMoreMenuOpen
                        ? { backgroundColor: subtleSurface }
                        : null,
                    ]}
                  >
                    <Ionicons
                      name="ellipsis-horizontal"
                      size={16}
                      color={
                        isMoreBtnHovered || isMoreMenuOpen
                          ? fieldText
                          : mutedText
                      }
                    />
                  </Pressable>

                  {isMoreMenuOpen ? (
                    <View
                      style={[
                        styles.todoistMoreActionsMenu,
                        {
                          backgroundColor: cardSurface,
                          borderColor: borderColor,
                        },
                      ]}
                    >
                      <Pressable
                        onPress={() => {
                          setOpenMoreMenuTaskKey(null);
                          onConfirmDelete(item.key, item.attachmentURL);
                        }}
                        style={({ pressed }) => [
                          styles.todoistMoreMenuRow,
                          pressed ? { backgroundColor: subtleSurface } : null,
                        ]}
                      >
                        <Ionicons
                          name="trash-outline"
                          size={15}
                          color="#DC4C3E"
                          style={{ marginRight: 9 }}
                        />
                        <NativeText
                          style={{
                            color: "#DC4C3E",
                            fontSize: 13,
                            fontWeight: "600",
                          }}
                        >
                          Delete
                        </NativeText>
                      </Pressable>
                    </View>
                  ) : null}
                </View>
              </>
            ) : null}
          </View>

          <View style={[styles.todoistInboxLabelRow, { zIndex: 1 }]}>
            <NativeText style={{ color: mutedText, fontSize: 12 }}>
              {item.category &&
              item.category.trim().toLowerCase() !== "inbox" &&
              item.category.trim() !== "-"
                ? item.category.trim()
                : "-"}
            </NativeText>
            <Ionicons
              name="file-tray-outline"
              size={13}
              color={mutedText}
              style={{ marginLeft: 4 }}
            />
          </View>
        </View>
      </View>
    );
  };

  const now = new Date();
  const todayStartMs = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate(),
    0,
    0,
    0,
    0
  ).getTime();
  const todayStr = formatDateToDDMMYYYY(now);

  const weekStrip = buildUpcomingWeekStrip(listWeekCursorDate);
  const headerMonthName = MONTH_FULL_NAMES[listWeekCursorDate.getMonth()];
  const headerYear = listWeekCursorDate.getFullYear();

  // All tasks with dueDate < todayStartMs appear in the collapsible "Overdue" section
  const overdueTasks = taskArray.filter((t) => {
    const parsed = parseDDMMYYYYToDate(t.dueDate);
    if (!parsed) return false;
    return parsed.getTime() < todayStartMs;
  });
  if (sortByPriorityScore) {
    overdueTasks.sort((a, b) =>
      compareTasksByPriorityScore(a, b, priorityScoreMap)
    );
  }

  // Build a 100% contiguous, gap-free sequence of daily sections anchored at windowStartDate
  const daySectionMap = new Map<
    string,
    { dateObj: Date; dateStr: string; title: string; tasks: TaskItem[] }
  >();

  for (let offset = 0; offset < windowDaysCount; offset++) {
    const d = new Date(
      windowStartDate.getFullYear(),
      windowStartDate.getMonth(),
      windowStartDate.getDate() + offset,
      0,
      0,
      0,
      0
    );
    const dStr = formatDateToDDMMYYYY(d);
    daySectionMap.set(dStr, {
      dateObj: d,
      dateStr: dStr,
      title: formatUpcomingSectionTitle(d),
      tasks: [],
    });
  }

  taskArray.forEach((task) => {
    const dStr = (task.dueDate ?? "").trim();
    const parsed = parseDDMMYYYYToDate(dStr);
    if (!parsed) {
      const todayBucket = daySectionMap.get(todayStr);
      if (todayBucket) {
        todayBucket.tasks.push(task);
      }
      return;
    }

    if (parsed.getTime() < todayStartMs) {
      return;
    }

    const existing = daySectionMap.get(dStr);
    if (existing) {
      existing.tasks.push(task);
    }
  });

  const chronologicalSections = Array.from(daySectionMap.values());
  if (sortByPriorityScore) {
    chronologicalSections.forEach((sec) => {
      if (sec.tasks.length > 1) {
        sec.tasks.sort((a, b) =>
          compareTasksByPriorityScore(a, b, priorityScoreMap)
        );
      }
    });
  }
  const todaySection = chronologicalSections.find(
    (sec) => sec.dateStr === todayStr
  );
  const visibleSections =
    activeScope === "today"
      ? todaySection
        ? [todaySection]
        : chronologicalSections.slice(0, 1)
      : chronologicalSections;
  const todayVisibleTaskCount =
    overdueTasks.length + (todaySection ? todaySection.tasks.length : 0);

  // Safari-style bar: collapse on scroll down, expand on scroll up
  const onBarScroll = useCollapseOnScroll();
  const handleSectionsScroll = (
    event: NativeSyntheticEvent<NativeScrollEvent>
  ) => {
    if (isProgrammaticScrollRef.current) return;
    if (chronologicalSections.length === 0) return;

    const scrollY = event.nativeEvent.contentOffset.y;

    let activeSection = chronologicalSections[0];
    let activeIdx = 0;

    // Find the section currently at the top of the scroll viewport
    for (let i = 0; i < chronologicalSections.length; i++) {
      const sec = chronologicalSections[i];
      const secY = sectionOffsetsRef.current[sec.dateStr];
      if (typeof secY === "number" && secY <= scrollY + 28) {
        activeSection = sec;
        activeIdx = i;
      }
    }

    // Automatically extend the bottom of the contiguous window when scrolling near the end
    if (
      activeIdx >= chronologicalSections.length - 12 &&
      windowDaysCount < 365
    ) {
      setWindowDaysCount((prev) => prev + 45);
    }

    if (activeSection && activeSection.dateStr !== selectedStripDateStr) {
      setSelectedStripDateStr(activeSection.dateStr);
      const isInCurrentWeekStrip = weekStrip.some(
        (ws) => ws.dateStr === activeSection.dateStr
      );
      if (!isInCurrentWeekStrip) {
        setListWeekCursorDate(activeSection.dateObj);
      }
    }
  };

  const activeQuickAddParsed =
    parseDDMMYYYYToDate(quickAddTargetDateStr) || new Date();
  const quickAddPillLabel =
    quickAddTargetDateStr === todayStr
      ? "Today"
      : `${activeQuickAddParsed.getDate()} ${
          MONTH_SHORT_NAMES[activeQuickAddParsed.getMonth()]
        }`;

  const handleOpenReschedulePopover = () => {
    setOpenMoreMenuTaskKey(null);
    if (showReschedulePopover) {
      closeReschedulePopover();
      return;
    }

    const triggerNode = rescheduleTriggerRef.current;
    if (triggerNode && typeof triggerNode.measureInWindow === "function") {
      triggerNode.measureInWindow(
        (x: number, y: number, width: number, height: number) => {
          if (width > 0 || height > 0) {
            setRescheduleAnchorRect({ x, y, width, height });
          } else {
            setRescheduleAnchorRect(null);
          }
          setShowReschedulePopover(true);
        }
      );
    } else {
      setRescheduleAnchorRect(null);
      setShowReschedulePopover(true);
    }
  };

  const hairlineColor = isDarkmode ? "#2B2F3A" : "#EEEEEE";

  return (
    <View
      style={[
        styles.upcomingScrollContainer,
        isMobile && { padding: 0 },
      ]}
    >
      <View
        {...(Platform.OS === "web"
          ? ({
              onMouseDown: () => {
                if (openMoreMenuTaskKey) setOpenMoreMenuTaskKey(null);
                if (showReschedulePopover) closeReschedulePopover();
              },
            } as any)
          : {})}
        style={[
          styles.upcomingCenteredColumn,
          {
            backgroundColor: isMobile
              ? themeColors.pageBackground
              : cardSurface,
            borderColor: borderColor,
          },
          isMobile && {
            borderRadius: 0,
            borderWidth: 0,
            paddingHorizontal: 16,
            paddingTop: 10,
            maxWidth: "100%",
          },
        ]}
      >
        {/* Pinned Top Header Block (Keeps Upcoming/Today Title, Month Selector & 7-Day Date Bar Fixed at Top) */}
        <View style={styles.upcomingPinnedHeaderBlock}>
          {/* Top-Right "[ Connect calendar | x ]" Pill + Hover Hint Popover (Desktop/Tablet) */}
          {showConnectCalBanner && !isMobile ? (
            <View
              style={[
                styles.upcomingTopUtilityRow,
                { zIndex: showConnectCalHint ? 5000 : 20 },
              ]}
            >
              <View style={{ position: "relative", zIndex: 5000 }}>
                <View
                  style={[
                    styles.connectCalendarPill,
                    { borderColor: borderColor, backgroundColor: cardSurface },
                  ]}
                >
                  <Pressable
                    onPress={() => void onSyncCalendar()}
                    onHoverIn={() => setShowConnectCalHint(true)}
                    onHoverOut={() => setShowConnectCalHint(false)}
                    onLongPress={() => setShowConnectCalHint((prev) => !prev)}
                    style={styles.connectCalendarBtnInner}
                  >
                    <Ionicons
                      name="calendar-outline"
                      size={14}
                      color={fieldText}
                      style={{ marginRight: 6 }}
                    />
                    <NativeText
                      style={{
                        color: fieldText,
                        fontSize: 12,
                        fontWeight: "600",
                      }}
                    >
                      Connect calendar
                    </NativeText>
                  </Pressable>

                  <View
                    style={[
                      styles.connectCalDivider,
                      { backgroundColor: borderColor },
                    ]}
                  />

                  <Pressable
                    onPress={() => {
                      setShowConnectCalHint(false);
                      setShowConnectCalBanner(false);
                    }}
                    style={{ paddingHorizontal: 6, paddingVertical: 2 }}
                  >
                    <Ionicons name="close" size={14} color={mutedText} />
                  </Pressable>
                </View>

                {/* Floating Dark Hint Popover ("Connect your calendar" matching Todoist Screenshot) */}
                {showConnectCalHint ? (
                  <Pressable
                    onHoverIn={() => setShowConnectCalHint(true)}
                    onHoverOut={() => setShowConnectCalHint(false)}
                    onPress={() => void onSyncCalendar()}
                    style={styles.connectCalHintWrapper}
                  >
                    {/* Top Pointer Arrow */}
                    <View style={styles.connectCalHintArrow} />

                    <View style={styles.connectCalHintCard}>
                      {/* Header: [🗓️ Connect your calendar] */}
                      <View style={styles.connectCalHintHeaderRow}>
                        <Ionicons
                          name="calendar-outline"
                          size={15}
                          color="#FFFFFF"
                          style={{ marginRight: 8 }}
                        />
                        <NativeText
                          style={{
                            color: "#FFFFFF",
                            fontSize: 13,
                            fontWeight: "700",
                          }}
                        >
                          Connect your calendar
                        </NativeText>
                      </View>

                      {/* Mini Calendar Visual Preview Box */}
                      <View style={styles.connectCalPreviewBox}>
                        {/* Top 2-Column Mini Header: Wed [12] | Thu 13 */}
                        <View style={styles.connectCalPreviewHeader}>
                          <View style={styles.connectCalPreviewColHeader}>
                            <NativeText
                              style={{
                                color: "#20232A",
                                fontSize: 8,
                                fontWeight: "700",
                                marginRight: 3,
                              }}
                            >
                              Wed
                            </NativeText>
                            <View style={styles.connectCalPreviewRedDay}>
                              <NativeText
                                style={{
                                  color: "#FFFFFF",
                                  fontSize: 7,
                                  fontWeight: "800",
                                }}
                              >
                                12
                              </NativeText>
                            </View>
                          </View>

                          <View style={styles.connectCalPreviewColHeader}>
                            <NativeText
                              style={{
                                color: "#64748B",
                                fontSize: 8,
                                fontWeight: "600",
                              }}
                            >
                              Thu 13
                            </NativeText>
                          </View>
                        </View>

                        {/* All-day mini pills row */}
                        <View style={styles.connectCalPreviewBody}>
                          {/* Left Column: Wed 12 */}
                          <View style={styles.connectCalPreviewCol}>
                            <NativeText
                              style={{
                                color: "#475569",
                                fontSize: 7,
                                fontWeight: "700",
                              }}
                            >
                              ||| 3 events
                            </NativeText>
                            <View style={styles.connectCalMiniTaskPill}>
                              <NativeText
                                numberOfLines={1}
                                style={{ color: "#334155", fontSize: 7 }}
                              >
                                ○ Book vet appointment
                              </NativeText>
                            </View>
                            <NativeText
                              style={{
                                color: "#64748B",
                                fontSize: 6.5,
                                marginBottom: 4,
                              }}
                            >
                              2 more
                            </NativeText>

                            {/* Time block card: Publish video to TD Youtube */}
                            <View
                              style={[
                                styles.connectCalTimeBlock,
                                {
                                  backgroundColor: "#F5F2EB",
                                  borderLeftColor: "#D97706",
                                },
                              ]}
                            >
                              <NativeText
                                style={{
                                  color: "#1E293B",
                                  fontSize: 7,
                                  fontWeight: "700",
                                }}
                              >
                                ○ Publish video to TD Youtube
                              </NativeText>
                              <NativeText
                                style={{ color: "#64748B", fontSize: 6.5 }}
                              >
                                09:45–12:00 🔁
                              </NativeText>
                            </View>
                          </View>

                          {/* Right Column: Thu 13 */}
                          <View style={styles.connectCalPreviewCol}>
                            <View
                              style={[
                                styles.connectCalMiniTaskPill,
                                { backgroundColor: "#FDE68A" },
                              ]}
                            >
                              <NativeText
                                numberOfLines={1}
                                style={{
                                  color: "#92400E",
                                  fontSize: 7,
                                  fontWeight: "700",
                                }}
                              >
                                ○ TD Monthly Newslet...
                              </NativeText>
                            </View>
                            <View style={styles.connectCalMiniTaskPill}>
                              <NativeText
                                numberOfLines={1}
                                style={{ color: "#334155", fontSize: 7 }}
                              >
                                ○ Weekly Review
                              </NativeText>
                            </View>

                            {/* Time block card: Lunch with Elaine */}
                            <View
                              style={[
                                styles.connectCalTimeBlock,
                                {
                                  backgroundColor: "#FEF2F2",
                                  borderLeftColor: "#DC4C3E",
                                  marginTop: 4,
                                },
                              ]}
                            >
                              <NativeText
                                style={{
                                  color: "#1E293B",
                                  fontSize: 7,
                                  fontWeight: "700",
                                }}
                              >
                                Lunch with Elaine
                              </NativeText>
                              <NativeText
                                style={{ color: "#64748B", fontSize: 6.5 }}
                              >
                                09:00–10:00
                              </NativeText>
                            </View>

                            {/* Time block card: Design TD Monthly Newsletter */}
                            <View
                              style={[
                                styles.connectCalTimeBlock,
                                {
                                  backgroundColor: "#EFF6FF",
                                  borderLeftColor: "#2563EB",
                                  marginTop: 3,
                                },
                              ]}
                            >
                              <NativeText
                                style={{
                                  color: "#1E293B",
                                  fontSize: 7,
                                  fontWeight: "700",
                                }}
                              >
                                ○ Design TD Monthly Newsletter
                              </NativeText>
                              <NativeText
                                style={{ color: "#64748B", fontSize: 6.5 }}
                              >
                                10:00–14:30 🔁
                              </NativeText>
                            </View>
                          </View>
                        </View>

                        {/* Bottom-Left Google Calendar (31) & Outlook Calendar Mini Icons */}
                        <View style={styles.connectCalProviderBadges}>
                          <View style={styles.gcalIconBadge}>
                            <NativeText
                              style={{
                                color: "#2563EB",
                                fontSize: 7,
                                fontWeight: "800",
                              }}
                            >
                              31
                            </NativeText>
                          </View>
                          <View style={styles.outlookIconBadge}>
                            <NativeText
                              style={{
                                color: "#FFFFFF",
                                fontSize: 7,
                                fontWeight: "800",
                              }}
                            >
                              O
                            </NativeText>
                          </View>
                        </View>
                      </View>

                      {/* Bottom Description Text */}
                      <NativeText style={styles.connectCalHintDescription}>
                        Connect Google or Outlook Calendar to show events in
                        Today and Upcoming.
                      </NativeText>
                    </View>
                  </Pressable>
                ) : null}
              </View>
            </View>
          ) : null}

          {/* Main Title: [📅 Upcoming] or [Today] + [Today | Upcoming] Switcher */}
          <View
            style={[
              styles.upcomingMainHeaderRow,
              { justifyContent: "space-between" },
            ]}
          >
            <View style={{ flexDirection: "row", alignItems: "center" }}>
              {!isMobile ? (
                <View style={styles.upcomingRedCalIconBox}>
                  <Ionicons
                    name={
                      activeScope === "today"
                        ? "today-outline"
                        : "calendar-outline"
                    }
                    size={20}
                    color="#DC4C3E"
                  />
                </View>
              ) : null}
              <View>
                <NativeText
                  style={{
                    color: fieldText,
                    fontSize: isMobile ? 22 : 24,
                    fontWeight: "800",
                  }}
                >
                  {activeScope === "today" ? "Today" : "Upcoming"}
                </NativeText>
                {activeScope === "today" ? (
                  <NativeText
                    style={{
                      color: mutedText,
                      fontSize: 12,
                      fontWeight: "500",
                      marginTop: 1,
                    }}
                  >
                    {todayVisibleTaskCount}{" "}
                    {todayVisibleTaskCount === 1 ? "task" : "tasks"}
                  </NativeText>
                ) : null}
              </View>
            </View>

            {/* Compact Today / Upcoming Segmented Toggle */}
            <View
              style={[
                styles.scopeTogglePill,
                {
                  backgroundColor: subtleSurface,
                  borderColor,
                },
              ]}
            >
              {(
                [
                  { key: "today", label: "Today" },
                  { key: "upcoming", label: "Upcoming" },
                ] as const
              ).map((opt) => {
                const isSelected = activeScope === opt.key;
                return (
                  <Pressable
                    key={opt.key}
                    onPress={() => handleSelectScope(opt.key)}
                    style={[
                      styles.scopeToggleBtn,
                      isSelected && {
                        backgroundColor: cardSurface,
                      },
                    ]}
                  >
                    <NativeText
                      style={{
                        color: isSelected ? "#DC4C3E" : mutedText,
                        fontSize: 12,
                        fontWeight: isSelected ? "700" : "500",
                      }}
                    >
                      {opt.label}
                    </NativeText>
                  </Pressable>
                );
              })}
            </View>
          </View>

          {/* Smart Priority Sort Toggle & Free-Slot Scheduler Strip */}
          <View style={styles.listSmartActionsRow}>
            <Pressable
              onPress={() => setSortByPriorityScore((prev) => !prev)}
              style={[
                styles.listSmartActionChip,
                {
                  backgroundColor: sortByPriorityScore
                    ? isDarkmode
                      ? "rgba(231, 82, 70, 0.22)"
                      : "rgba(231, 82, 70, 0.12)"
                    : subtleSurface,
                  borderColor: sortByPriorityScore ? "#E75246" : borderColor,
                },
              ]}
            >
              <Ionicons
                name="swap-vertical-outline"
                size={13}
                color={sortByPriorityScore ? "#E75246" : mutedText}
                style={{ marginRight: 5 }}
              />
              <NativeText
                style={{
                  color: sortByPriorityScore ? "#E75246" : fieldText,
                  fontSize: 12,
                  fontWeight: sortByPriorityScore ? "700" : "600",
                }}
              >
                {sortByPriorityScore ? "Priority sort: On" : "Priority sort"}
              </NativeText>
            </Pressable>

            {onOpenSmartScheduler ? (
              <Pressable
                onPress={() => onOpenSmartScheduler()}
                style={[
                  styles.listSmartActionChip,
                  {
                    backgroundColor: subtleSurface,
                    borderColor,
                  },
                ]}
              >
                <Ionicons
                  name="sparkles-outline"
                  size={13}
                  color="#E75246"
                  style={{ marginRight: 5 }}
                />
                <NativeText
                  style={{
                    color: fieldText,
                    fontSize: 12,
                    fontWeight: "600",
                  }}
                >
                  Smart Plan
                </NativeText>
              </Pressable>
            ) : null}

            {canEditTasks && onOpenAICapture ? (
              <Pressable
                onPress={onOpenAICapture}
                style={[
                  styles.listSmartActionChip,
                  {
                    backgroundColor: isDarkmode
                      ? "rgba(16, 185, 129, 0.14)"
                      : "rgba(16, 185, 129, 0.10)",
                    borderColor: "#10B981",
                  },
                ]}
              >
                <Ionicons
                  name="chatbubbles-outline"
                  size={13}
                  color="#10B981"
                  style={{ marginRight: 5 }}
                />
                <NativeText
                  style={{
                    color: isDarkmode ? "#6EE7B7" : "#047857",
                    fontSize: 12,
                    fontWeight: "700",
                  }}
                >
                  AI Capture
                </NativeText>
              </Pressable>
            ) : null}
          </View>

          {/* Month Selector & 7-Day Week Strip (Visible in Upcoming mode) */}
          {activeScope === "upcoming" ? (
            <>
              <View
                style={[
                  styles.upcomingMonthControlRow,
                  { zIndex: showMonthPopover ? 4000 : 10 },
                ]}
              >
            <View style={{ position: "relative", zIndex: 4000 }}>
              <Pressable
                onPress={() => {
                  if (isMobile) {
                    setShowMonthPopover(false);
                    setMobileCalendarExpanded((prev) => !prev);
                    return;
                  }
                  setPopoverMonthCursor(
                    new Date(
                      listWeekCursorDate.getFullYear(),
                      listWeekCursorDate.getMonth(),
                      1
                    )
                  );
                  setShowMonthPopover((prev) => !prev);
                }}
                style={styles.upcomingMonthDropdownTrigger}
              >
                <NativeText
                  style={{
                    color:
                      isMobile && mobileCalendarExpanded
                        ? "#DC4C3E"
                        : fieldText,
                    fontSize: 14,
                    fontWeight: "700",
                  }}
                >
                  {isMobile
                    ? MONTH_SHORT_NAMES[listWeekCursorDate.getMonth()]
                    : headerMonthName}{" "}
                  <NativeText
                    style={{
                      color:
                        isMobile && mobileCalendarExpanded
                          ? "#DC4C3E"
                          : fieldText,
                      fontSize: 14,
                      fontWeight: isMobile ? "700" : "400",
                    }}
                  >
                    {headerYear}
                  </NativeText>
                </NativeText>
                <Ionicons
                  name={
                    (isMobile ? mobileCalendarExpanded : showMonthPopover)
                      ? "chevron-up"
                      : "chevron-down"
                  }
                  size={14}
                  color={
                    isMobile && mobileCalendarExpanded ? "#DC4C3E" : mutedText
                  }
                  style={{ marginLeft: 4 }}
                />
              </Pressable>

              {/* Floating Month & Day Popover Card (Desktop/Tablet) */}
              {!isMobile && showMonthPopover ? (
                <View
                  style={[
                    styles.monthPickerPopoverCard,
                    {
                      backgroundColor: cardSurface,
                      borderColor: borderColor,
                    },
                  ]}
                >
                  {/* Top Header: [Dec 2026] ... [<] [o] [>] */}
                  <View style={styles.monthPopoverTopHeader}>
                    <NativeText
                      style={{
                        color: fieldText,
                        fontSize: 15,
                        fontWeight: "800",
                      }}
                    >
                      {MONTH_SHORT_NAMES[popoverMonthCursor.getMonth()]}{" "}
                      {popoverMonthCursor.getFullYear()}
                    </NativeText>

                    <View style={styles.monthPopoverNavBtns}>
                      <Pressable
                        onPress={() =>
                          setPopoverMonthCursor(
                            (prev) =>
                              new Date(
                                prev.getFullYear(),
                                prev.getMonth() - 1,
                                1
                              )
                          )
                        }
                        style={styles.monthPopoverIconBtn}
                      >
                        <Ionicons
                          name="chevron-back"
                          size={15}
                          color={mutedText}
                        />
                      </Pressable>

                      <Pressable
                        onPress={() => {
                          const current = new Date();
                          setPopoverMonthCursor(
                            new Date(
                              current.getFullYear(),
                              current.getMonth(),
                              1
                            )
                          );
                        }}
                        style={styles.monthPopoverIconBtn}
                      >
                        <Ionicons
                          name="ellipse-outline"
                          size={12}
                          color={mutedText}
                        />
                      </Pressable>

                      <Pressable
                        onPress={() =>
                          setPopoverMonthCursor(
                            (prev) =>
                              new Date(
                                prev.getFullYear(),
                                prev.getMonth() + 1,
                                1
                              )
                          )
                        }
                        style={[
                          styles.monthPopoverIconBtn,
                          { backgroundColor: subtleSurface },
                        ]}
                      >
                        <Ionicons
                          name="chevron-forward"
                          size={15}
                          color={fieldText}
                        />
                      </Pressable>
                    </View>
                  </View>

                  {/* Monday-First Weekday Letters Row: M  T  W  T  F  S  S */}
                  <View
                    style={[
                      styles.monthPopoverWeekdayRow,
                      { borderBottomColor: hairlineColor },
                    ]}
                  >
                    {MONDAY_FIRST_LETTERS.map((letter, idx) => (
                      <NativeText
                        key={`mw-${idx}`}
                        style={{
                          width: "14.28%",
                          textAlign: "center",
                          color: mutedText,
                          fontSize: 12,
                          fontWeight: "600",
                        }}
                      >
                        {letter}
                      </NativeText>
                    ))}
                  </View>

                  {/* Scrollable Multi-Month Day Grid (Active Month + Next Month Preview Below) */}
                  <ScrollView
                    style={styles.monthPopoverScrollArea}
                    showsVerticalScrollIndicator={false}
                  >
                    {[0, 1, 2].map((monthOffset) => {
                      const mDate = new Date(
                        popoverMonthCursor.getFullYear(),
                        popoverMonthCursor.getMonth() + monthOffset,
                        1
                      );
                      const mYear = mDate.getFullYear();
                      const mMonth = mDate.getMonth();
                      const mCells = buildMondayFirstMonthCells(mYear, mMonth);

                      return (
                        <View
                          key={`pop-m-${mYear}-${mMonth}`}
                          style={{ marginBottom: 10 }}
                        >
                          {monthOffset > 0 ? (
                            <NativeText
                              style={{
                                color: fieldText,
                                fontSize: 14,
                                fontWeight: "800",
                                marginTop: 8,
                                marginBottom: 6,
                                paddingHorizontal: 10,
                              }}
                            >
                              {MONTH_SHORT_NAMES[mMonth]}
                              {mYear !== popoverMonthCursor.getFullYear()
                                ? ` ${mYear}`
                                : ""}
                            </NativeText>
                          ) : null}

                          <View style={styles.monthPopoverDaysGrid}>
                            {mCells.map((cell) => {
                              if (cell.dayNum === null || !cell.dateObj) {
                                return (
                                  <View
                                    key={cell.dateStr}
                                    style={styles.monthPopoverDayCell}
                                  />
                                );
                              }
                              const isTodayCell = cell.dateStr === todayStr;
                              const isSelectedCell =
                                cell.dateStr === selectedStripDateStr;

                              return (
                                <Pressable
                                  key={cell.dateStr}
                                  onPress={() =>
                                    handleSelectDateFromMonthPopover(
                                      cell.dateObj!
                                    )
                                  }
                                  style={styles.monthPopoverDayCell}
                                >
                                  <View
                                    style={[
                                      styles.monthPopoverDayCircle,
                                      isTodayCell
                                        ? { backgroundColor: "#DC4C3E" }
                                        : isSelectedCell
                                        ? { backgroundColor: subtleSurface }
                                        : null,
                                    ]}
                                  >
                                    <NativeText
                                      style={{
                                        color: isTodayCell
                                          ? "#FFFFFF"
                                          : cell.isWeekend
                                          ? mutedText
                                          : fieldText,
                                        fontSize: 14,
                                        fontWeight:
                                          isTodayCell || isSelectedCell
                                            ? "700"
                                            : "500",
                                      }}
                                    >
                                      {cell.dayNum}
                                    </NativeText>
                                  </View>
                                </Pressable>
                              );
                            })}
                          </View>
                        </View>
                      );
                    })}
                  </ScrollView>
                </View>
              ) : null}
            </View>

            <View
              style={[
                styles.upcomingTodaySegment,
                { borderColor: borderColor, backgroundColor: cardSurface },
              ]}
            >
              <Pressable
                onPress={() => animateMobileCalendarStep(-1)}
                style={[
                  styles.upcomingNavIconBtn,
                  { borderRightColor: borderColor },
                ]}
              >
                <Ionicons name="chevron-back" size={14} color={mutedText} />
              </Pressable>

              <Pressable
                onPress={() => {
                  jumpToDate(new Date(), true);
                }}
                style={[
                  styles.upcomingTodayCenterBtn,
                  { borderRightColor: borderColor },
                ]}
              >
                <NativeText
                  style={{
                    color: fieldText,
                    fontSize: 12,
                    fontWeight: "600",
                  }}
                >
                  Today
                </NativeText>
              </Pressable>

              <Pressable
                onPress={() => animateMobileCalendarStep(1)}
                style={styles.upcomingNavIconBtn}
              >
                <Ionicons name="chevron-forward" size={14} color={mutedText} />
              </Pressable>
            </View>
          </View>

              {/* Pinned Calendar Strip: Expandable 1-Week / 5-Week Calendar + Bidirectional Swipe + Handle Bar on Mobile */}
              {isMobile ? (
                <View
                  onTouchStart={handleMobileCalendarTouchStart}
                  onTouchEnd={handleMobileCalendarGestureFinish}
                  onTouchCancel={handleMobileCalendarGestureFinish}
                  onStartShouldSetResponder={() => false}
                  onMoveShouldSetResponderCapture={
                    handleMobileCalendarMoveCapture
                  }
                  onResponderMove={handleMobileCalendarResponderMove}
                  onResponderRelease={handleMobileCalendarGestureFinish}
                  onResponderTerminate={handleMobileCalendarGestureFinish}
                  onResponderTerminationRequest={() => false}
                  {...(Platform.OS === "web"
                    ? ({
                        onMouseDown: handleMobileCalendarTouchStart,
                        onMouseUp: handleMobileCalendarGestureFinish,
                      } as any)
                    : {})}
                  style={[
                    styles.mobileCalendarContainer,
                    { borderBottomColor: hairlineColor },
                  ]}
                >
                  {/* Weekday Letter Header Row: M  T  W  T  F  S  S */}
                  <View style={styles.mobileWeekdayHeaderRow}>
                    {MONDAY_FIRST_LETTERS.map((letter, idx) => (
                      <NativeText
                        key={`mwh-${idx}`}
                        style={{
                          flex: 1,
                          textAlign: "center",
                          color: mutedText,
                          fontSize: 11,
                          fontWeight: "600",
                        }}
                      >
                        {letter}
                      </NativeText>
                    ))}
                  </View>

                  <Animated.View
                    style={{
                      transform: [{ translateX: calSlideX }],
                      opacity: calSlideOpacity,
                    }}
                  >
                  {mobileCalendarExpanded ? (
                    <View style={styles.mobileExpandedGridWrap}>
                      {buildMobileExpandedCalendarRows(
                        listWeekCursorDate,
                        todayStr
                      ).map((weekRow, wIdx) => (
                        <View
                          key={`mexp-w-${wIdx}`}
                          style={styles.mobileExpandedWeekRow}
                        >
                          {weekRow.map((cell) => {
                            const isSelected =
                              cell.dateStr === selectedStripDateStr;
                            const taskCountOnDay =
                              taskCountsByDate.get(cell.dateStr) ?? 0;
                            return (
                              <Pressable
                                key={cell.dateStr}
                                onPress={() => {
                                  if (suppressCalTapRef.current) return;
                                  jumpToDate(cell.dateObj, true);
                                }}
                                style={styles.mobileExpandedDayCell}
                              >
                                {cell.monthShort ? (
                                  <NativeText
                                    style={{
                                      color: isSelected
                                        ? "#DC4C3E"
                                        : fieldText,
                                      fontSize: 10,
                                      fontWeight: "700",
                                      lineHeight: 12,
                                      marginBottom: 1,
                                    }}
                                  >
                                    {cell.monthShort}
                                  </NativeText>
                                ) : (
                                  <View style={{ height: 13 }} />
                                )}

                                <View
                                  style={[
                                    styles.mobileDayNumberCircle,
                                    isSelected
                                      ? { backgroundColor: "#DC4C3E" }
                                      : cell.isToday
                                      ? { backgroundColor: subtleSurface }
                                      : null,
                                  ]}
                                >
                                  <NativeText
                                    style={{
                                      color: isSelected
                                        ? "#FFFFFF"
                                        : cell.isToday
                                        ? "#DC4C3E"
                                        : cell.isPast
                                        ? mutedText
                                        : fieldText,
                                      fontSize: 14,
                                      fontWeight:
                                        isSelected || cell.isToday
                                          ? "700"
                                          : "500",
                                    }}
                                  >
                                    {cell.dayNum}
                                  </NativeText>
                                </View>

                                <View style={styles.calendarTaskDotSlot}>
                                  {renderCalendarTaskDots(
                                    taskCountOnDay,
                                    isSelected
                                      ? "#DC4C3E"
                                      : isDarkmode
                                      ? "#9CA3AF"
                                      : "#64748B"
                                  )}
                                </View>
                              </Pressable>
                            );
                          })}
                        </View>
                      ))}
                    </View>
                  ) : (
                    <View style={styles.mobileCollapsedWeekRow}>
                      {weekStrip.map((dayItem) => {
                        const isSelected =
                          dayItem.dateStr === selectedStripDateStr;
                        const taskCountOnDay =
                          taskCountsByDate.get(dayItem.dateStr) ?? 0;
                        return (
                          <Pressable
                            key={dayItem.dateStr}
                            onPress={() => {
                              if (suppressCalTapRef.current) return;
                              handleSelectWeekStripDay(dayItem.dateStr);
                            }}
                            style={styles.mobileWeekDayCol}
                          >
                            <View
                              style={[
                                styles.mobileDayNumberCircle,
                                isSelected
                                  ? { backgroundColor: "#DC4C3E" }
                                  : dayItem.isToday
                                  ? { backgroundColor: subtleSurface }
                                  : null,
                              ]}
                            >
                              <NativeText
                                style={{
                                  color: isSelected
                                    ? "#FFFFFF"
                                    : dayItem.isToday
                                    ? "#DC4C3E"
                                    : fieldText,
                                  fontSize: 14,
                                  fontWeight:
                                    isSelected || dayItem.isToday
                                      ? "700"
                                      : "500",
                                }}
                              >
                                {dayItem.dayNum}
                              </NativeText>
                            </View>

                            <View style={styles.calendarTaskDotSlot}>
                              {renderCalendarTaskDots(
                                taskCountOnDay,
                                isSelected
                                  ? "#DC4C3E"
                                  : isDarkmode
                                  ? "#9CA3AF"
                                  : "#64748B"
                              )}
                            </View>
                          </Pressable>
                        );
                      })}
                    </View>
                  )}
                  </Animated.View>

                  {/* Centered Expand / Collapse Handle Bar (Tap or Swipe Down/Up) */}
                  <View style={styles.mobileCalendarHandleWrap}>
                    <Pressable
                      accessibilityLabel={
                        mobileCalendarExpanded
                          ? "Collapse calendar"
                          : "Expand calendar"
                      }
                      onPress={() =>
                        setMobileCalendarExpanded((prev) => !prev)
                      }
                      hitSlop={10}
                      style={styles.mobileCalendarHandleHit}
                    >
                      <View
                        style={[
                          styles.mobileCalendarHandleBar,
                          {
                            backgroundColor: isDarkmode
                              ? "rgba(255, 255, 255, 0.24)"
                              : "rgba(100, 116, 139, 0.35)",
                          },
                        ]}
                      />
                    </Pressable>
                  </View>
                </View>
              ) : (
                <View
                  style={[
                    styles.upcomingWeekStripRow,
                    { borderBottomColor: hairlineColor },
                  ]}
                >
                  {weekStrip.map((dayItem) => {
                    const isSelected = dayItem.dateStr === selectedStripDateStr;
                    return (
                      <Pressable
                        key={dayItem.dateStr}
                        onPress={() => handleSelectWeekStripDay(dayItem.dateStr)}
                        style={[
                          styles.upcomingWeekDayTab,
                          isSelected
                            ? {
                                borderBottomWidth: 2,
                                borderBottomColor: "#DC4C3E",
                              }
                            : null,
                        ]}
                      >
                        <NativeText
                          style={{
                            color:
                              isSelected || dayItem.isToday
                                ? fieldText
                                : mutedText,
                            fontSize: 12,
                            fontWeight: isSelected ? "700" : "500",
                            marginRight: 4,
                          }}
                        >
                          {dayItem.weekdayShort}
                        </NativeText>

                        <View
                          style={[
                            styles.upcomingDayNumberBadge,
                            isSelected
                              ? { backgroundColor: "#DC4C3E" }
                              : dayItem.isToday
                              ? { backgroundColor: subtleSurface }
                              : null,
                          ]}
                        >
                          <NativeText
                            style={{
                              color: isSelected
                                ? "#FFFFFF"
                                : dayItem.isToday
                                ? "#DC4C3E"
                                : mutedText,
                              fontSize: 12,
                              fontWeight:
                                isSelected || dayItem.isToday ? "700" : "500",
                            }}
                          >
                            {dayItem.dayNum}
                          </NativeText>
                        </View>
                      </Pressable>
                    );
                  })}
                </View>
              )}
            </>
          ) : null}
        </View>

        {/* Scrollable Daily Sections Window Below Pinned Date Bar */}
        <ScrollView
          ref={sectionsScrollRef}
          style={styles.upcomingSectionsScroll}
          contentContainerStyle={[
            styles.upcomingSectionsScrollContent,
            isMobile && { paddingBottom: mobileWithControlsClearance },
          ]}
          showsVerticalScrollIndicator={true}
          onScroll={(e) => {
            onBarScroll(e);
            handleSectionsScroll(e);
          }}
          scrollEventThrottle={16}
        >
          {/* Collapsible "v Overdue" Section with Red "Reschedule" Popover */}
          {overdueTasks.length > 0 ? (
            <View
              style={[
                styles.upcomingSectionBlock,
                {
                  zIndex: overdueTasks.some(
                    (t) =>
                      t.key === openMoreMenuTaskKey ||
                      t.key === hoveredTaskKey
                  )
                    ? 4000
                    : 1,
                },
              ]}
            >
              <View
                style={[
                  styles.upcomingOverdueHeaderRow,
                  {
                    borderBottomColor: hairlineColor,
                    position: "relative",
                    zIndex: 10,
                  },
                ]}
              >
                <Pressable
                  onPress={() => setOverdueCollapsed((prev) => !prev)}
                  style={styles.upcomingOverdueTitleLeft}
                >
                  <Ionicons
                    name={overdueCollapsed ? "chevron-forward" : "chevron-down"}
                    size={15}
                    color={mutedText}
                    style={{ marginRight: 8 }}
                  />
                  <NativeText
                    style={{
                      color: fieldText,
                      fontSize: 14,
                      fontWeight: "700",
                    }}
                  >
                    Overdue
                  </NativeText>
                </Pressable>

                {canEditTasks ? (
                  <View
                    ref={rescheduleTriggerRef}
                    collapsable={false}
                    style={{ position: "relative" }}
                  >
                    <Pressable
                      onPress={handleOpenReschedulePopover}
                      style={[
                        styles.rescheduleTriggerBtn,
                        showReschedulePopover
                          ? { backgroundColor: subtleSurface }
                          : null,
                      ]}
                    >
                      <NativeText
                        style={{
                          color: "#DC4C3E",
                          fontSize: 13,
                          fontWeight: "600",
                        }}
                      >
                        Reschedule
                      </NativeText>
                    </Pressable>
                  </View>
                ) : null}
              </View>

              {!overdueCollapsed
                ? overdueTasks.map((task) => renderTodoistTaskRow(task, true))
                : null}
            </View>
          ) : null}

          {/* Chronological Daily Sections ("23 Nov ‧ Today ‧ Monday", "24 Nov ‧ Tomorrow ‧ Tuesday", ...) */}
          {visibleSections.map((sec) => {
            const isComposerOpenForSection =
              activeComposerDateStr === sec.dateStr;

            return (
              <View
                key={sec.dateStr}
                onLayout={(e) => {
                  const layoutY = e.nativeEvent.layout.y;
                  sectionOffsetsRef.current[sec.dateStr] = layoutY;
                  if (pendingScrollDateStrRef.current === sec.dateStr) {
                    pendingScrollDateStrRef.current = null;
                    lockProgrammaticScroll(450);
                    sectionsScrollRef.current?.scrollTo({
                      y: Math.max(0, layoutY - 4),
                      animated: false,
                    });
                  }
                }}
                style={[
                  styles.upcomingSectionBlock,
                  {
                    zIndex: sec.tasks.some(
                      (t) =>
                        t.key === openMoreMenuTaskKey ||
                        t.key === hoveredTaskKey
                    )
                      ? 4000
                      : 1,
                  },
                ]}
              >
              <View
                style={[
                  styles.upcomingDaySectionHeader,
                  { borderBottomColor: hairlineColor },
                ]}
              >
                <NativeText
                  style={{
                    color: sec.dateStr === todayStr ? fieldText : mutedText,
                    fontSize: isMobile ? 14 : 13,
                    fontWeight: "700",
                    flex: 1,
                  }}
                >
                  {sec.title}
                </NativeText>
                {isMobile && canEditTasks ? (
                  <Pressable
                    accessibilityLabel={`Add task for ${sec.title}`}
                    hitSlop={8}
                    onPress={() => handleOpenInlineComposer(sec.dateStr)}
                    style={({ pressed }) => [
                      styles.mobileDayHeaderAddBtn,
                      pressed && { opacity: 0.6 },
                    ]}
                  >
                    <Ionicons name="add" size={20} color={mutedText} />
                  </Pressable>
                ) : null}
              </View>

              {sec.tasks.map((task) => renderTodoistTaskRow(task, false))}

              {/* Pop-up Inline Composer Card when user clicks "+ Add task" on this day section */}
              {canEditTasks && isComposerOpenForSection ? (
                <View
                  style={[
                    styles.todoistQuickComposerCard,
                    {
                      backgroundColor: cardSurface,
                      borderColor: borderColor,
                    },
                  ]}
                >
                  <View style={styles.todoistQuickInputRow}>
                    <NativeTextInput
                      placeholder="Organize family photos Sunday p3"
                      placeholderTextColor={mutedText}
                      value={quickAddTitle}
                      onChangeText={setQuickAddTitle}
                      autoFocus
                      style={[
                        styles.todoistQuickInput,
                        { color: fieldText },
                      ]}
                    />

                    <View style={styles.detailsArrowWrap}>
                      {detailsArrowHovered ? (
                        <View style={styles.detailsTooltipContainer}>
                          <View style={styles.detailsTooltipBubble}>
                            <NativeText style={styles.detailsTooltipText}>
                              Details
                            </NativeText>
                          </View>
                          <View style={styles.detailsTooltipPointer} />
                        </View>
                      ) : null}

                      <Pressable
                        onPress={handleOpenComposerDetails}
                        onHoverIn={() => setDetailsArrowHovered(true)}
                        onHoverOut={() => setDetailsArrowHovered(false)}
                        accessibilityLabel="Details"
                        style={[
                          styles.detailsArrowBtn,
                          {
                            backgroundColor: detailsArrowHovered
                              ? subtleSurface
                              : isDarkmode
                              ? "rgba(255, 255, 255, 0.06)"
                              : "#F4F5F7",
                            borderColor: detailsArrowHovered
                              ? borderColor
                              : "transparent",
                          },
                        ]}
                      >
                        <Ionicons
                          name="chevron-forward"
                          size={16}
                          color={detailsArrowHovered ? fieldText : mutedText}
                        />
                      </Pressable>
                    </View>
                  </View>

                  {quickAddAttachments.length > 0 || quickAddReminderTime ? (
                    <View style={styles.quickAttachmentsRow}>
                      {quickAddAttachments.map((att) => (
                        <View
                          key={att.id}
                          style={[
                            styles.quickAttachmentChip,
                            {
                              backgroundColor: subtleSurface,
                              borderColor: borderColor,
                            },
                          ]}
                        >
                          <Ionicons
                            name="attach-outline"
                            size={13}
                            color={mutedText}
                            style={{ marginRight: 4 }}
                          />
                          <NativeText
                            numberOfLines={1}
                            style={{
                              color: fieldText,
                              fontSize: 11.5,
                              fontWeight: "500",
                              maxWidth: 160,
                            }}
                          >
                            {att.name}
                          </NativeText>
                          <Pressable
                            onPress={() =>
                              setQuickAddAttachments((prev) =>
                                prev.filter((item) => item.id !== att.id)
                              )
                            }
                            style={{ marginLeft: 5 }}
                            hitSlop={4}
                          >
                            <Ionicons
                              name="close"
                              size={12}
                              color={mutedText}
                            />
                          </Pressable>
                        </View>
                      ))}

                      {quickAddReminderTime ? (
                        <View
                          style={[
                            styles.quickAttachmentChip,
                            {
                              backgroundColor: subtleSurface,
                              borderColor: borderColor,
                            },
                          ]}
                        >
                          <Pressable
                            onPress={() => setActiveOptionMenu("time")}
                            style={{
                              flexDirection: "row",
                              alignItems: "center",
                            }}
                          >
                            <Ionicons
                              name="alarm-outline"
                              size={13}
                              color="#E75246"
                              style={{ marginRight: 4 }}
                            />
                            <NativeText
                              style={{
                                color: "#E75246",
                                fontSize: 11.5,
                                fontWeight: "600",
                              }}
                            >
                              {quickAddReminderTime}
                            </NativeText>
                          </Pressable>
                          <Pressable
                            onPress={() => setQuickAddReminderTime("")}
                            style={{ marginLeft: 5 }}
                            hitSlop={4}
                          >
                            <Ionicons
                              name="close"
                              size={12}
                              color={mutedText}
                            />
                          </Pressable>
                        </View>
                      ) : null}
                    </View>
                  ) : null}

                  <View style={styles.todoistComposerFooterRow}>
                    {/* Left Selectable Option Buttons: [ + ] [ 📥 Category ] [ 📅 Date x ] */}
                    <View style={styles.todoistComposerPillsLeft}>
                      {/* [ + ] Button -> Toggles Priority / Time / Full Form Options Menu */}
                      <Pressable
                        onPress={() =>
                          setActiveOptionMenu((prev) =>
                            prev === "plus" ? "none" : "plus"
                          )
                        }
                        style={[
                          styles.todoistPlusCirclePill,
                          {
                            backgroundColor:
                              activeOptionMenu === "plus"
                                ? "#E75246"
                                : subtleSurface,
                          },
                        ]}
                      >
                        <Ionicons
                          name="add"
                          size={16}
                          color={
                            activeOptionMenu === "plus" ? "#FFFFFF" : mutedText
                          }
                        />
                      </Pressable>

                      {/* [ 📥 Category ] Button -> Toggles Category Option Dropdown */}
                      <Pressable
                        onPress={() =>
                          setActiveOptionMenu((prev) =>
                            prev === "category" ? "none" : "category"
                          )
                        }
                        style={[
                          styles.todoistMetaChip,
                          {
                            borderColor:
                              activeOptionMenu === "category"
                                ? "#E75246"
                                : borderColor,
                          },
                        ]}
                      >
                        <Ionicons
                          name="file-tray-outline"
                          size={12}
                          color={mutedText}
                          style={{ marginRight: 5 }}
                        />
                        <NativeText
                          style={{
                            color: quickAddCategory ? fieldText : mutedText,
                            fontSize: 12,
                            fontWeight: "600",
                            marginRight: 4,
                          }}
                        >
                          {quickAddCategory || "Category"}
                        </NativeText>
                        <Ionicons
                          name="chevron-down"
                          size={11}
                          color={mutedText}
                        />
                      </Pressable>

                      {/* [ 📅 Date x ] Button -> Opens Expo UI DateTimePicker (mode="date") */}
                      <Pressable
                        onPress={() =>
                          setActiveOptionMenu((prev) =>
                            prev === "date" ? "none" : "date"
                          )
                        }
                        style={[
                          styles.todoistMetaChip,
                          {
                            borderColor:
                              activeOptionMenu === "date"
                                ? "#058527"
                                : borderColor,
                          },
                        ]}
                      >
                        <Ionicons
                          name="calendar-outline"
                          size={12}
                          color="#058527"
                          style={{ marginRight: 5 }}
                        />
                        <NativeText
                          style={{
                            color: "#058527",
                            fontSize: 12,
                            fontWeight: "600",
                            marginRight: 5,
                          }}
                        >
                          {quickAddPillLabel}
                        </NativeText>
                        <Pressable
                          onPress={() => setQuickAddTargetDateStr(sec.dateStr)}
                        >
                          <Ionicons name="close" size={12} color={mutedText} />
                        </Pressable>
                      </Pressable>
                    </View>

                    {/* Right Buttons: [ x ] (Close) and [ Red Submit Button ] */}
                    <View style={styles.todoistComposerBtnsRight}>
                      <Pressable
                        onPress={handleCloseInlineComposer}
                        style={styles.todoistClearComposerBtn}
                      >
                        <Ionicons name="close" size={18} color={mutedText} />
                      </Pressable>

                      <Pressable
                        onPress={() => void handleInlineQuickAddTask()}
                        disabled={savingQuickAdd}
                        style={styles.todoistRedSubmitBtn}
                      >
                        <Ionicons
                          name="paper-plane"
                          size={14}
                          color="#FFFFFF"
                        />
                      </Pressable>
                    </View>
                  </View>

                  {/* 1. Pop-up Option Menu for [ + ] Button (Attachment & Reminders only) */}
                  {activeOptionMenu === "plus" ? (
                    <View
                      style={[
                        styles.plusPopupMenuCard,
                        {
                          backgroundColor: cardSurface,
                          borderColor: borderColor,
                        },
                      ]}
                    >
                      <Pressable
                        onPress={() => void handlePickQuickAttachment()}
                        style={({ pressed }) => [
                          styles.plusPopupMenuRow,
                          {
                            backgroundColor: pressed
                              ? subtleSurface
                              : "transparent",
                            borderBottomColor: borderColor,
                            borderBottomWidth: 1,
                          },
                        ]}
                      >
                        <Ionicons
                          name="attach-outline"
                          size={17}
                          color={mutedText}
                          style={{ marginRight: 10 }}
                        />
                        <NativeText
                          style={{
                            color: fieldText,
                            fontSize: 13,
                            fontWeight: "500",
                            flex: 1,
                          }}
                        >
                          Attachment
                        </NativeText>
                        {quickAddAttachments.length > 0 ? (
                          <View
                            style={[
                              styles.plusMenuBadge,
                              { backgroundColor: subtleSurface },
                            ]}
                          >
                            <NativeText
                              style={{
                                color: "#E75246",
                                fontSize: 11,
                                fontWeight: "700",
                              }}
                            >
                              {quickAddAttachments.length}
                            </NativeText>
                          </View>
                        ) : null}
                      </Pressable>

                      <Pressable
                        onPress={() => setActiveOptionMenu("time")}
                        style={({ pressed }) => [
                          styles.plusPopupMenuRow,
                          {
                            backgroundColor: pressed
                              ? subtleSurface
                              : "transparent",
                          },
                        ]}
                      >
                        <Ionicons
                          name="alarm-outline"
                          size={17}
                          color={mutedText}
                          style={{ marginRight: 10 }}
                        />
                        <NativeText
                          style={{
                            color: fieldText,
                            fontSize: 13,
                            fontWeight: "500",
                            flex: 1,
                          }}
                        >
                          Reminders
                        </NativeText>
                        {quickAddReminderTime ? (
                          <View
                            style={[
                              styles.plusMenuBadge,
                              { backgroundColor: subtleSurface },
                            ]}
                          >
                            <NativeText
                              style={{
                                color: "#E75246",
                                fontSize: 11,
                                fontWeight: "700",
                              }}
                            >
                              {quickAddReminderTime}
                            </NativeText>
                          </View>
                        ) : null}
                      </Pressable>
                    </View>
                  ) : null}

                  {/* 2. Pop-up Option Menu for [ 📥 Category ] Button */}
                  {activeOptionMenu === "category" ? (
                    <View
                      style={[
                        styles.composerOptionDropdown,
                        {
                          backgroundColor: subtleSurface,
                          borderColor: borderColor,
                        },
                      ]}
                    >
                      <NativeText
                        style={{
                          color: mutedText,
                          fontSize: 11,
                          fontWeight: "700",
                          marginBottom: 6,
                        }}
                      >
                        Select Category / List:
                      </NativeText>
                      <View style={styles.optionRowWrap}>
                        <Pressable
                          key="__none__"
                          onPress={() => {
                            setQuickAddCategory("");
                            setActiveOptionMenu("none");
                          }}
                          style={[
                            styles.optionChoicePill,
                            {
                              backgroundColor: !quickAddCategory
                                ? "#E75246"
                                : cardSurface,
                              borderColor: borderColor,
                            },
                          ]}
                        >
                          <NativeText
                            style={{
                              color: !quickAddCategory ? "#FFF" : fieldText,
                              fontSize: 11,
                              fontWeight: "600",
                            }}
                          >
                            -
                          </NativeText>
                        </Pressable>
                        {availableCategories.map((catName) => {
                          const selected = quickAddCategory === catName;
                          return (
                            <Pressable
                              key={catName}
                              onPress={() => {
                                setQuickAddCategory(selected ? "" : catName);
                                setActiveOptionMenu("none");
                              }}
                              style={[
                                styles.optionChoicePill,
                                {
                                  backgroundColor: selected
                                    ? "#E75246"
                                    : cardSurface,
                                  borderColor: borderColor,
                                },
                              ]}
                            >
                              <NativeText
                                style={{
                                  color: selected ? "#FFF" : fieldText,
                                  fontSize: 11,
                                  fontWeight: "600",
                                }}
                              >
                                {catName}
                              </NativeText>
                            </Pressable>
                          );
                        })}
                      </View>
                    </View>
                  ) : null}

                  {/* 3. Pop-up Expo UI DateTimePicker for [ 📅 Date ] Button */}
                  {activeOptionMenu === "date" ? (
                    <ExpoDateTimePickerField
                      mode="date"
                      valueDate={activeQuickAddParsed}
                      isDarkmode={isDarkmode}
                      onSelectDate={(pickedDate) => {
                        setQuickAddTargetDateStr(
                          formatDateToDDMMYYYY(pickedDate)
                        );
                        setActiveOptionMenu("none");
                      }}
                      onClose={() => setActiveOptionMenu("none")}
                    />
                  ) : null}

                  {/* 4. Pop-up Expo UI DateTimePicker for [ ⏰ Time ] Button */}
                  {activeOptionMenu === "time" ? (
                    <ExpoDateTimePickerField
                      mode="time"
                      valueDate={parseHHMMToDate(quickAddReminderTime)}
                      isDarkmode={isDarkmode}
                      onSelectDate={(pickedTime) => {
                        setQuickAddReminderTime(formatDateToHHMM(pickedTime));
                        setActiveOptionMenu("none");
                      }}
                      onClose={() => setActiveOptionMenu("none")}
                    />
                  ) : null}
                </View>
              ) : !isMobile && canEditTasks ? (
                /* Default "+ Add task" Trigger Row on Desktop (Mobile uses per-day "+" header icon + FAB) */
                <Pressable
                  onPress={() => handleOpenInlineComposer(sec.dateStr)}
                  style={styles.todoistAddTaskInlineRow}
                >
                  <Ionicons
                    name="add"
                    size={18}
                    color="#DC4C3E"
                    style={{ marginRight: 8 }}
                  />
                  <NativeText
                    style={{
                      color: mutedText,
                      fontSize: 13,
                      fontWeight: "500",
                    }}
                  >
                    Add task
                  </NativeText>
                </Pressable>
              ) : null}
            </View>
          );
        })}
        </ScrollView>
      </View>

      {/* Full-Window Reschedule Date Picker Modal Portal (Overlaps entire window & header) */}
      {showReschedulePopover ? (
        <RescheduleOverdueModal
          anchorRect={rescheduleAnchorRect}
          overdueTasks={overdueTasks}
          themeColors={themeColors}
          onClose={closeReschedulePopover}
          onApplyReschedule={handleRescheduleOverdueTasks}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  upcomingScrollContainer: {
    flex: 1,
    padding: 16,
    alignItems: "center",
  },
  upcomingCenteredColumn: {
    flex: 1,
    width: "100%",
    maxWidth: 780,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 22,
    paddingTop: 18,
  },
  upcomingPinnedHeaderBlock: {
    paddingBottom: 2,
    zIndex: 3000,
  },
  upcomingSectionsScroll: {
    flex: 1,
  },
  upcomingSectionsScrollContent: {
    paddingTop: 8,
    paddingBottom: 60,
  },
  upcomingTopUtilityRow: {
    flexDirection: "row",
    justifyContent: "flex-end",
    marginBottom: 8,
  },
  connectCalendarPill: {
    flexDirection: "row",
    alignItems: "center",
    borderRadius: 7,
    borderWidth: 1,
    paddingHorizontal: 8,
    paddingVertical: 5,
  },
  connectCalendarBtnInner: {
    flexDirection: "row",
    alignItems: "center",
    paddingRight: 6,
  },
  connectCalDivider: {
    width: 1,
    height: 15,
    marginHorizontal: 2,
  },
  upcomingMainHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 14,
  },
  upcomingRedCalIconBox: {
    marginRight: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  upcomingMonthControlRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 12,
  },
  upcomingMonthDropdownTrigger: {
    flexDirection: "row",
    alignItems: "center",
  },
  upcomingTodaySegment: {
    flexDirection: "row",
    alignItems: "center",
    borderRadius: 6,
    borderWidth: 1,
    overflow: "hidden",
  },
  upcomingNavIconBtn: {
    paddingHorizontal: 9,
    paddingVertical: 6,
    borderRightWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  upcomingTodayCenterBtn: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRightWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  upcomingWeekStripRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderBottomWidth: 1,
    paddingBottom: 10,
    marginBottom: 20,
  },
  upcomingWeekDayTab: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 4,
    paddingHorizontal: 4,
  },
  upcomingDayNumberBadge: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
    alignItems: "center",
    justifyContent: "center",
  },
  upcomingSectionBlock: {
    marginBottom: 26,
  },
  upcomingOverdueHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderBottomWidth: 1,
    paddingBottom: 8,
  },
  upcomingOverdueTitleLeft: {
    flexDirection: "row",
    alignItems: "center",
  },
  upcomingDaySectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderBottomWidth: 1,
    paddingBottom: 8,
  },
  scopeTogglePill: {
    flexDirection: "row",
    alignItems: "center",
    borderRadius: 16,
    borderWidth: 1,
    padding: 2,
  },
  scopeToggleBtn: {
    paddingHorizontal: 11,
    paddingVertical: 5,
    borderRadius: 14,
  },
  mobileWeekDayCol: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 4,
    minHeight: 44,
  },
  mobileCalendarContainer: {
    borderBottomWidth: 1,
    marginBottom: 10,
    paddingBottom: 2,
    overflow: "hidden",
  },
  mobileWeekdayHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 4,
  },
  mobileCollapsedWeekRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  mobileExpandedGridWrap: {
    gap: 2,
    paddingBottom: 2,
  },
  mobileExpandedWeekRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
  },
  mobileExpandedDayCell: {
    flex: 1,
    alignItems: "center",
    justifyContent: "flex-start",
    paddingVertical: 2,
  },
  mobileCalendarHandleWrap: {
    alignItems: "center",
    justifyContent: "center",
    paddingTop: 2,
    paddingBottom: 4,
  },
  mobileCalendarHandleHit: {
    width: 84,
    height: 18,
    alignItems: "center",
    justifyContent: "center",
  },
  mobileCalendarHandleBar: {
    width: 36,
    height: 4,
    borderRadius: 2,
  },
  calendarTaskDotSlot: {
    height: 8,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 2.5,
    marginTop: 2,
  },
  calendarTaskDot: {
    width: 4,
    height: 4,
    borderRadius: 2,
  },
  mobileDayNumberCircle: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
  },
  mobileDayHeaderAddBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: "center",
    justifyContent: "center",
  },
  todoistTaskRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    paddingVertical: 11,
    borderBottomWidth: 1,
    position: "relative",
  },
  todoistCircleCheck: {
    width: 19,
    height: 19,
    borderRadius: 9.5,
    borderWidth: 1.5,
    alignItems: "center",
    justifyContent: "center",
    marginRight: 12,
    marginTop: 2,
  },
  todoistTaskCenter: {
    flex: 1,
    paddingRight: 8,
  },
  todoistTaskMetaLine: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 6,
    marginTop: 4,
  },
  todoistDateMetaItem: {
    flexDirection: "row",
    alignItems: "center",
  },
  todoistTaskRightCol: {
    alignItems: "flex-end",
    justifyContent: "space-between",
    gap: 4,
  },
  todoistInboxLabelRow: {
    flexDirection: "row",
    alignItems: "center",
  },
  todoistRowQuickActions: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "flex-end",
    gap: 4,
    minHeight: 28,
  },
  todoistActionIconBtn: {
    width: 28,
    height: 28,
    borderRadius: 6,
    alignItems: "center",
    justifyContent: "center",
  },
  todoistActionTooltipWrap: {
    position: "absolute",
    bottom: "100%",
    marginBottom: 4,
    right: -4,
    alignItems: "flex-end",
    zIndex: 8000,
  },
  todoistActionTooltip: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 6,
    borderWidth: 1,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.28,
    shadowRadius: 6,
    elevation: 14,
  },
  todoistActionTooltipArrow: {
    width: 0,
    height: 0,
    marginRight: 11,
    borderLeftWidth: 5,
    borderRightWidth: 5,
    borderTopWidth: 5,
    borderLeftColor: "transparent",
    borderRightColor: "transparent",
  },
  todoistActionTooltipText: {
    color: "#FFFFFF",
    fontSize: 11.5,
    fontWeight: "600",
  },
  todoistMoreActionsMenu: {
    position: "absolute",
    top: 32,
    right: 0,
    width: 146,
    borderRadius: 8,
    borderWidth: 1,
    paddingVertical: 4,
    zIndex: 8500,
    elevation: 18,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.18,
    shadowRadius: 12,
  },
  todoistMoreMenuRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  todoistQuickComposerCard: {
    borderRadius: 10,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 12,
    marginTop: 12,
  },
  todoistQuickInputRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginBottom: 10,
    zIndex: 20,
  },
  todoistQuickInput: {
    flex: 1,
    fontSize: 14,
    paddingVertical: 4,
  },
  detailsArrowWrap: {
    position: "relative",
    alignItems: "center",
    justifyContent: "center",
  },
  detailsArrowBtn: {
    width: 30,
    height: 30,
    borderRadius: 6,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  detailsTooltipContainer: {
    position: "absolute",
    bottom: 35,
    right: -4,
    alignItems: "center",
    zIndex: 6000,
    pointerEvents: "none",
  },
  detailsTooltipBubble: {
    backgroundColor: "#2B2D30",
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 6,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.2,
    shadowRadius: 4,
    elevation: 6,
  },
  detailsTooltipText: {
    color: "#FFFFFF",
    fontSize: 11.5,
    fontWeight: "600",
  },
  detailsTooltipPointer: {
    width: 8,
    height: 8,
    backgroundColor: "#2B2D30",
    transform: [{ rotate: "45deg" }],
    marginTop: -4,
    alignSelf: "flex-end",
    marginRight: 15,
  },
  todoistComposerFooterRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    flexWrap: "wrap",
    gap: 8,
  },
  todoistComposerPillsLeft: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 6,
  },
  todoistPlusCirclePill: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  todoistMetaChip: {
    flexDirection: "row",
    alignItems: "center",
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  todoistComposerBtnsRight: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  todoistClearComposerBtn: {
    padding: 4,
  },
  todoistRedSubmitBtn: {
    width: 30,
    height: 30,
    borderRadius: 7,
    backgroundColor: "#DC4C3E",
    alignItems: "center",
    justifyContent: "center",
  },
  todoistAddTaskInlineRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 10,
  },
  composerOptionDropdown: {
    marginTop: 10,
    padding: 10,
    borderRadius: 8,
    borderWidth: 1,
  },
  plusPopupMenuCard: {
    marginTop: 10,
    width: 220,
    borderRadius: 10,
    borderWidth: 1,
    overflow: "hidden",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.12,
    shadowRadius: 10,
    elevation: 8,
  },
  plusPopupMenuRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 14,
    paddingVertical: 11,
  },
  plusMenuBadge: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 5,
  },
  quickAttachmentsRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
    marginBottom: 10,
  },
  quickAttachmentChip: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
    borderWidth: 1,
  },
  optionRowWrap: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
  },
  optionChoicePill: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 6,
    borderWidth: 1,
  },
  optionActionDivider: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
    borderTopWidth: 1,
    marginTop: 8,
    paddingTop: 8,
  },
  pickerInlineBox: {
    marginTop: 10,
    padding: 12,
    borderRadius: 10,
    borderWidth: 1,
  },
  pickerDoneBtn: {
    alignSelf: "flex-end",
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 6,
    marginTop: 6,
  },
  webCalHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 8,
  },
  webCalNavBtn: {
    padding: 4,
  },
  webCalWeekdaysRow: {
    flexDirection: "row",
    marginBottom: 6,
  },
  webCalDaysGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
  },
  webCalDayCell: {
    width: "14.28%",
    height: 30,
    alignItems: "center",
    justifyContent: "center",
  },
  timePickerHeaderLeft: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 6,
  },
  timePreviewBadge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 12,
    borderWidth: 1,
  },
  timeStepperPanel: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 12,
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 10,
    borderWidth: 1,
    marginBottom: 10,
  },
  timeSpinnerCol: {
    alignItems: "center",
    gap: 4,
  },
  timeStepArrowBtn: {
    paddingHorizontal: 10,
    paddingVertical: 2,
    alignItems: "center",
    justifyContent: "center",
  },
  timeNumericInput: {
    width: 48,
    height: 36,
    borderRadius: 8,
    borderWidth: 1,
    textAlign: "center",
    fontSize: 16,
    fontWeight: "700",
  },
  amPmCol: {
    gap: 6,
    marginLeft: 4,
    marginBottom: 14,
  },
  amPmBtn: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 6,
    borderWidth: 1,
    alignItems: "center",
  },
  timePresetRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
  },
  timePresetChip: {
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 14,
    borderWidth: 1,
  },
  timeStripContent: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingVertical: 2,
  },
  timeChip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 6,
  },
  timePickerFooterRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "flex-end",
    gap: 8,
    marginTop: 12,
  },
  timeCancelBtn: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 6,
    borderWidth: 1,
  },
  monthPickerPopoverCard: {
    position: "absolute",
    top: 26,
    left: 0,
    width: 268,
    maxHeight: 280,
    borderRadius: 16,
    borderWidth: 1,
    paddingTop: 14,
    paddingBottom: 10,
    zIndex: 5000,
    elevation: 12,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.22,
    shadowRadius: 10,
  },
  monthPopoverTopHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    marginBottom: 10,
  },
  monthPopoverNavBtns: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  monthPopoverIconBtn: {
    width: 26,
    height: 26,
    borderRadius: 6,
    alignItems: "center",
    justifyContent: "center",
  },
  monthPopoverWeekdayRow: {
    flexDirection: "row",
    paddingHorizontal: 8,
    paddingBottom: 8,
    borderBottomWidth: 1,
    marginBottom: 6,
  },
  monthPopoverScrollArea: {
    maxHeight: 196,
    paddingHorizontal: 8,
  },
  monthPopoverDaysGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
  },
  monthPopoverDayCell: {
    width: "14.28%",
    height: 32,
    alignItems: "center",
    justifyContent: "center",
  },
  monthPopoverDayCircle: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  connectCalHintWrapper: {
    position: "absolute",
    top: 34,
    right: 0,
    width: 238,
    alignItems: "center",
    zIndex: 5000,
  },
  connectCalHintArrow: {
    width: 12,
    height: 12,
    backgroundColor: "#242424",
    transform: [{ rotate: "45deg" }],
    marginBottom: -6,
    zIndex: 2,
  },
  connectCalHintCard: {
    width: "100%",
    backgroundColor: "#242424",
    borderRadius: 12,
    padding: 13,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.35,
    shadowRadius: 12,
    elevation: 14,
  },
  connectCalHintHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 10,
  },
  connectCalPreviewBox: {
    backgroundColor: "#FFFFFF",
    borderRadius: 8,
    padding: 7,
    marginBottom: 10,
    position: "relative",
    overflow: "hidden",
  },
  connectCalPreviewHeader: {
    flexDirection: "row",
    borderBottomWidth: 1,
    borderBottomColor: "#E2E8F0",
    paddingBottom: 4,
    marginBottom: 5,
  },
  connectCalPreviewColHeader: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
  },
  connectCalPreviewRedDay: {
    backgroundColor: "#DC4C3E",
    borderRadius: 4,
    paddingHorizontal: 3.5,
    paddingVertical: 1,
  },
  connectCalPreviewBody: {
    flexDirection: "row",
    gap: 6,
  },
  connectCalPreviewCol: {
    flex: 1,
    gap: 2,
  },
  connectCalMiniTaskPill: {
    backgroundColor: "#F1F5F9",
    borderRadius: 3,
    paddingHorizontal: 3,
    paddingVertical: 1.5,
  },
  connectCalTimeBlock: {
    borderRadius: 4,
    borderLeftWidth: 2.5,
    paddingHorizontal: 4,
    paddingVertical: 3,
  },
  connectCalProviderBadges: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    marginTop: 6,
  },
  gcalIconBadge: {
    width: 16,
    height: 16,
    borderRadius: 3,
    backgroundColor: "#FFFFFF",
    borderWidth: 1.5,
    borderColor: "#3B82F6",
    alignItems: "center",
    justifyContent: "center",
  },
  outlookIconBadge: {
    width: 16,
    height: 16,
    borderRadius: 3,
    backgroundColor: "#0078D4",
    alignItems: "center",
    justifyContent: "center",
  },
  connectCalHintDescription: {
    color: "#D4D4D8",
    fontSize: 11.5,
    lineHeight: 16,
  },
  rescheduleTriggerBtn: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
  },
  rescheduleModalRoot: {
    flex: 1,
    position: "relative",
  },
  rescheduleModalBackdrop: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: "rgba(0, 0, 0, 0.16)",
  },
  reschedulePopoverCard: {
    position: "absolute",
    borderRadius: 10,
    borderWidth: 1,
    zIndex: 2,
    elevation: 24,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.24,
    shadowRadius: 22,
    overflow: "hidden",
  },
  rescheduleTypeRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderBottomWidth: 1,
    gap: 6,
  },
  rescheduleTypeInput: {
    flex: 1,
    fontSize: 12.5,
    paddingVertical: 1,
  },
  rescheduleApplyTypedChip: {
    backgroundColor: "#DC4C3E",
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 5,
  },
  reschedulePresetsList: {
    paddingVertical: 2,
    borderBottomWidth: 1,
  },
  reschedulePresetRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 11,
    paddingVertical: 5.5,
  },
  reschedulePresetLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  reschedulePresetIconSlot: {
    width: 16,
    alignItems: "center",
    justifyContent: "center",
  },
  rescheduleTodayIconBox: {
    width: 16,
    height: 16,
    borderRadius: 3.5,
    borderWidth: 1.4,
    alignItems: "center",
    justifyContent: "center",
  },
  rescheduleCalSection: {
    paddingHorizontal: 10,
    paddingTop: 7,
    paddingBottom: 4,
  },
  rescheduleCalHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 4,
    paddingHorizontal: 2,
  },
  rescheduleCalNavGroup: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
  },
  rescheduleCalNavBtn: {
    width: 22,
    height: 22,
    borderRadius: 4,
    alignItems: "center",
    justifyContent: "center",
  },
  rescheduleCalTodayRing: {
    width: 8,
    height: 8,
    borderRadius: 4,
    borderWidth: 1.3,
  },
  rescheduleCalScroll: {
    maxHeight: 132,
  },
  rescheduleCalWeekRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    height: 24,
  },
  rescheduleCalDaySlot: {
    flex: 1,
    height: 22,
    alignItems: "center",
    justifyContent: "center",
  },
  rescheduleNextMonthHeader: {
    borderBottomWidth: 1,
    paddingTop: 5,
    paddingBottom: 3,
    marginBottom: 3,
    paddingHorizontal: 4,
  },
  rescheduleFooterSection: {
    borderTopWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 7,
    gap: 6,
  },
  rescheduleFooterActionBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 6,
    borderWidth: 1,
  },
  rescheduleInlineSubPanel: {
    borderRadius: 7,
    borderWidth: 1,
    padding: 8,
    gap: 8,
  },
  rescheduleTimeInputRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  rescheduleTimeSmallInput: {
    flex: 1,
    fontSize: 12,
    borderWidth: 1,
    borderRadius: 5,
    paddingHorizontal: 8,
    paddingVertical: 5,
  },
  rescheduleRepeatChipsWrap: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
  },
  rescheduleMiniChip: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 5,
    borderWidth: 1,
  },
  listSmartActionsRow: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 8,
    marginBottom: 10,
  },
  listSmartActionChip: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
  },
  listPriorityScorePill: {
    paddingHorizontal: 6,
    paddingVertical: 1.5,
    borderRadius: 4,
  },
});
