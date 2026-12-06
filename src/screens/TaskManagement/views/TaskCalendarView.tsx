import React, { useState, useRef, useEffect, useMemo, useCallback } from "react";
import { useCollapseOnScroll } from "../../../components/navBarCollapse";
import {
  View,
  Pressable,
  StyleSheet,
  ScrollView,
  PanResponder,
  Animated,
  Easing,
  Platform,
  Text as NativeText,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useResponsiveLayout, getTaskPopLiftStyle } from "../hooks/responsiveLayout";
import {
  TaskItem,
  TaskThemeColors,
  MONTH_SHORT_NAMES,
  formatDateToDDMMYYYY,
  parseDDMMYYYYToDate,
} from "./TaskListView";
import {
  AttributeOptionsMap,
  loadSavedAttributeOptions,
  resolveAttributeTag,
  getUserInitials,
} from "./TaskBoardView";

type CalendarCell = {
  dateObj: Date;
  day: number;
  month: number;
  year: number;
  dateStr: string;
  isCurrentMonth: boolean;
  isToday: boolean;
};

type TaskCalendarRange = {
  task: TaskItem;
  startDate: Date;
  endDate: Date;
  startMs: number;
  endMs: number;
  spanDays: number;
};

type WeekTaskSegment = {
  task: TaskItem;
  startCol: number;
  endCol: number;
  spanCols: number;
  continuesFromPrevWeek: boolean;
  continuesToNextWeek: boolean;
};

const MS_PER_DAY = 86400000;
const SPAN_LANE_HEIGHT = 28;
const SPAN_LANE_GAP = 4;
const SPAN_LANE_STEP = SPAN_LANE_HEIGHT + SPAN_LANE_GAP;

const MOBILE_SPAN_LANE_HEIGHT = 18;
const MOBILE_SPAN_LANE_GAP = 3;
const MOBILE_SPAN_LANE_STEP = MOBILE_SPAN_LANE_HEIGHT + MOBILE_SPAN_LANE_GAP;
const MAX_MOBILE_LANES = 3;

const MONDAY_FIRST_WEEKDAY_SHORT = [
  "Mon",
  "Tue",
  "Wed",
  "Thu",
  "Fri",
  "Sat",
  "Sun",
] as const;

function buildMobileDayOverflowCounts(
  weekLanes: WeekTaskSegment[][],
  maxVisibleLanes: number
): number[] {
  const counts = [0, 0, 0, 0, 0, 0, 0];
  if (weekLanes.length <= maxVisibleLanes) return counts;
  for (let l = maxVisibleLanes; l < weekLanes.length; l++) {
    for (const seg of weekLanes[l]) {
      for (let col = seg.startCol; col <= seg.endCol; col++) {
        if (col >= 0 && col < 7) {
          counts[col] += 1;
        }
      }
    }
  }
  return counts;
}

function toStartOfDayMs(d: Date): number {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

const LONG_PRESS_DRAG_MS = 280;

type CalendarCellRect = {
  x: number;
  y: number;
  width: number;
  height: number;
};

type CalendarDragState = {
  task: TaskItem;
  originDateStr: string;
  originDateMs: number;
  rangeStartMs: number;
  rangeEndMs: number;
  targetDateStr: string;
  bg: string;
  textColor: string;
  borderColor: string;
  isColored: boolean;
  pillWidth: number;
  reorderDateStr: string | null;
  reorderInsertIndex: number | null;
  reorderGroupKeys: string[];
  reorderIndicatorTop: number | null;
  isTimeLockedSameDay: boolean;
};

type TaskTimeInfo = {
  minutes: number;
  label: string;
};

function parseTimeToMinutes(raw?: string): TaskTimeInfo | null {
  const trimmed = (raw ?? "").trim();
  if (!trimmed || trimmed === "-" || trimmed.toLowerCase() === "none") {
    return null;
  }

  const m12 = trimmed.match(/^(\d{1,2}):(\d{2})\s*(am|pm)$/i);
  if (m12) {
    const hRaw = parseInt(m12[1], 10);
    const mins = parseInt(m12[2], 10);
    const period = m12[3].toLowerCase();
    if (hRaw >= 1 && hRaw <= 12 && mins >= 0 && mins <= 59) {
      let h24 = hRaw % 12;
      if (period === "pm") h24 += 12;
      return {
        minutes: h24 * 60 + mins,
        label: `${String(h24).padStart(2, "0")}:${String(mins).padStart(2, "0")}`,
      };
    }
  }

  const m24 = trimmed.match(/^(\d{1,2}):(\d{2})$/);
  if (m24) {
    const h24 = parseInt(m24[1], 10);
    const mins = parseInt(m24[2], 10);
    if (h24 >= 0 && h24 <= 23 && mins >= 0 && mins <= 59) {
      return {
        minutes: h24 * 60 + mins,
        label: `${String(h24).padStart(2, "0")}:${String(mins).padStart(2, "0")}`,
      };
    }
  }

  return null;
}

function resolveTaskTimeInfo(task: TaskItem): TaskTimeInfo | null {
  return (
    parseTimeToMinutes(task.startTime) ??
    parseTimeToMinutes(task.dueTime) ??
    parseTimeToMinutes(task.reminderTime)
  );
}

function compareCalendarTasks(a: TaskItem, b: TaskItem): number {
  const timeA = resolveTaskTimeInfo(a)?.minutes ?? null;
  const timeB = resolveTaskTimeInfo(b)?.minutes ?? null;

  // 1. Time-specific tasks always appear before untimed tasks, earliest -> latest
  if (timeA !== null && timeB === null) return -1;
  if (timeA === null && timeB !== null) return 1;
  if (timeA !== null && timeB !== null && timeA !== timeB) {
    return timeA - timeB;
  }

  // 2. Manual calendar order (for untimed tasks or ties at the same time)
  const orderA =
    typeof a.calendarOrder === "number"
      ? a.calendarOrder
      : Number.MAX_SAFE_INTEGER;
  const orderB =
    typeof b.calendarOrder === "number"
      ? b.calendarOrder
      : Number.MAX_SAFE_INTEGER;
  if (orderA !== orderB) {
    return orderA - orderB;
  }

  // 3. Stable fallback
  return (
    (a.taskTitle || "").localeCompare(b.taskTitle || "") ||
    a.key.localeCompare(b.key)
  );
}

function shiftDateByDays(d: Date, deltaDays: number): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + deltaDays);
}

function computeRescheduledTaskDates(
  task: TaskItem,
  deltaDays: number
): Partial<TaskItem> | null {
  if (!deltaDays) return null;
  const parsedDue = parseDDMMYYYYToDate(task.dueDate);
  const parsedStart = parseDDMMYYYYToDate(task.taskStartDate);
  if (!parsedDue && !parsedStart) return null;

  const updates: Partial<TaskItem> = {};
  if (parsedDue) {
    updates.dueDate = formatDateToDDMMYYYY(
      shiftDateByDays(parsedDue, deltaDays)
    );
  }
  if (parsedStart) {
    updates.taskStartDate = formatDateToDDMMYYYY(
      shiftDateByDays(parsedStart, deltaDays)
    );
  }
  if (!updates.dueDate && updates.taskStartDate) {
    updates.dueDate = updates.taskStartDate;
  }
  return updates;
}

function formatShortDayMonthFromMs(ms: number): string {
  const d = new Date(ms);
  return `${d.getDate()} ${MONTH_SHORT_NAMES[d.getMonth()]}`;
}

function resolveTaskCalendarRange(task: TaskItem): TaskCalendarRange | null {
  const startObj = parseDDMMYYYYToDate(task.taskStartDate);
  const dueObj = parseDDMMYYYYToDate(task.dueDate);
  if (!startObj && !dueObj) return null;

  const first = startObj || dueObj!;
  const second = dueObj || startObj!;
  const firstMs = toStartOfDayMs(first);
  const secondMs = toStartOfDayMs(second);

  const startDate = firstMs <= secondMs ? first : second;
  const endDate = firstMs <= secondMs ? second : first;
  const startMs = Math.min(firstMs, secondMs);
  const endMs = Math.max(firstMs, secondMs);
  const spanDays = Math.max(1, Math.round((endMs - startMs) / MS_PER_DAY) + 1);

  return { task, startDate, endDate, startMs, endMs, spanDays };
}

function buildWeekSpanLanes(
  weekRow: CalendarCell[],
  taskRanges: TaskCalendarRange[]
): WeekTaskSegment[][] {
  if (weekRow.length === 0) return [];
  const weekStartMs = toStartOfDayMs(weekRow[0].dateObj);
  const weekEndMs = toStartOfDayMs(weekRow[weekRow.length - 1].dateObj);

  const segments: WeekTaskSegment[] = [];
  taskRanges.forEach((range) => {
    if (range.endMs < weekStartMs || range.startMs > weekEndMs) return;
    const clampedStartMs = Math.max(range.startMs, weekStartMs);
    const clampedEndMs = Math.min(range.endMs, weekEndMs);
    const startCol = Math.max(
      0,
      Math.min(6, Math.round((clampedStartMs - weekStartMs) / MS_PER_DAY))
    );
    const endCol = Math.max(
      startCol,
      Math.min(6, Math.round((clampedEndMs - weekStartMs) / MS_PER_DAY))
    );
    segments.push({
      task: range.task,
      startCol,
      endCol,
      spanCols: endCol - startCol + 1,
      continuesFromPrevWeek: range.startMs < weekStartMs,
      continuesToNextWeek: range.endMs > weekEndMs,
    });
  });

  // Pack multi-day spans toward top, then prioritize time-specific tasks and manual calendarOrder
  segments.sort(
    (a, b) =>
      a.startCol - b.startCol ||
      b.spanCols - a.spanCols ||
      compareCalendarTasks(a.task, b.task)
  );

  const lanes: WeekTaskSegment[][] = [];
  segments.forEach((seg) => {
    let placed = false;
    for (const lane of lanes) {
      const collides = lane.some(
        (existing) =>
          !(seg.endCol < existing.startCol || seg.startCol > existing.endCol)
      );
      if (!collides) {
        lane.push(seg);
        placed = true;
        break;
      }
    }
    if (!placed) {
      lanes.push([seg]);
    }
  });

  return lanes;
}

function resolveCalendarBarVisuals(
  task: TaskItem,
  attributeOptions: AttributeOptionsMap,
  isDarkmode: boolean
): {
  bg: string;
  textColor: string;
  borderColor: string;
  isColored: boolean;
  miniDots: string[];
} {
  const priorityTag = resolveAttributeTag(
    "priority",
    task.priority,
    attributeOptions
  );
  const effortTag = resolveAttributeTag("effort", task.effort, attributeOptions);
  const categoryTag = resolveAttributeTag(
    "category",
    task.category,
    attributeOptions
  );

  const miniDots: string[] = ["#6CA0F6"];
  if (effortTag) miniDots.push(effortTag.bg);
  if (categoryTag) miniDots.push(categoryTag.bg);

  if (priorityTag) {
    return {
      bg: priorityTag.bg,
      textColor: priorityTag.text,
      borderColor: "transparent",
      isColored: true,
      miniDots,
    };
  }

  return {
    bg: isDarkmode ? "#2A2E39" : "#FFFFFF",
    textColor: isDarkmode ? "#FFFFFF" : "#1E1F21",
    borderColor: isDarkmode ? "#3E4554" : "#E2E8F0",
    isColored: false,
    miniDots,
  };
}

function formatFooterRangeLabel(task: TaskItem): string {
  const startObj = parseDDMMYYYYToDate(task.taskStartDate);
  const dueObj = parseDDMMYYYYToDate(task.dueDate);
  if (startObj && dueObj) {
    const startText = `${startObj.getDate()} ${MONTH_SHORT_NAMES[startObj.getMonth()]}`;
    const dueText = `${dueObj.getDate()} ${MONTH_SHORT_NAMES[dueObj.getMonth()]}`;
    if (toStartOfDayMs(startObj) !== toStartOfDayMs(dueObj)) {
      return `${startText} – ${dueText}`;
    }
    return dueText;
  }
  if (dueObj) {
    return `${dueObj.getDate()} ${MONTH_SHORT_NAMES[dueObj.getMonth()]}`;
  }
  if (startObj) {
    return `${startObj.getDate()} ${MONTH_SHORT_NAMES[startObj.getMonth()]}`;
  }
  return "";
}

function buildCalendarWeeks(
  cursorDate: Date,
  subMode: "month" | "week"
): CalendarCell[][] {
  const todayStr = formatDateToDDMMYYYY(new Date());
  const targetYear = cursorDate.getFullYear();
  const targetMonth = cursorDate.getMonth();

  if (subMode === "week") {
    const mondayOffset = (cursorDate.getDay() + 6) % 7;
    const startOfWeek = new Date(
      targetYear,
      targetMonth,
      cursorDate.getDate() - mondayOffset
    );
    const weekRow: CalendarCell[] = [];
    for (let i = 0; i < 7; i++) {
      const cellDate = new Date(
        startOfWeek.getFullYear(),
        startOfWeek.getMonth(),
        startOfWeek.getDate() + i
      );
      const dateStr = formatDateToDDMMYYYY(cellDate);
      weekRow.push({
        dateObj: cellDate,
        day: cellDate.getDate(),
        month: cellDate.getMonth(),
        year: cellDate.getFullYear(),
        dateStr,
        isCurrentMonth: cellDate.getMonth() === targetMonth,
        isToday: dateStr === todayStr,
      });
    }
    return [weekRow];
  }

  const firstDayOfMonth = new Date(targetYear, targetMonth, 1);
  const startDayOffset = (firstDayOfMonth.getDay() + 6) % 7;
  const daysInMonth = new Date(targetYear, targetMonth + 1, 0).getDate();
  const weekCount = Math.max(5, Math.ceil((startDayOffset + daysInMonth) / 7));
  const gridStartDate = new Date(targetYear, targetMonth, 1 - startDayOffset);

  const weeks: CalendarCell[][] = [];
  for (let w = 0; w < weekCount; w++) {
    const row: CalendarCell[] = [];
    for (let d = 0; d < 7; d++) {
      const offsetDays = w * 7 + d;
      const cellDate = new Date(
        gridStartDate.getFullYear(),
        gridStartDate.getMonth(),
        gridStartDate.getDate() + offsetDays
      );
      const dateStr = formatDateToDDMMYYYY(cellDate);
      row.push({
        dateObj: cellDate,
        day: cellDate.getDate(),
        month: cellDate.getMonth(),
        year: cellDate.getFullYear(),
        dateStr,
        isCurrentMonth: cellDate.getMonth() === targetMonth,
        isToday: dateStr === todayStr,
      });
    }
    weeks.push(row);
  }
  return weeks;
}

export type TaskCalendarViewProps = {
  taskArray: TaskItem[];
  themeColors: TaskThemeColors;
  syncingCalendar: boolean;
  isSplitPaneOpen?: boolean;
  canEditTasks?: boolean;
  draftTask?: { title: string; dueDate: string } | null;
  onToggleStatus: (item: TaskItem, nextStatus: string) => Promise<void>;
  onUpdateTaskFields?: (
    taskKey: string,
    updates: Partial<TaskItem>
  ) => Promise<void>;
  onOpenDetail: (item: TaskItem) => void;
  onNavigateAdd: (prefillDueDate?: string) => void;
  onSyncCalendar: (
    targetTask?: TaskItem,
    selectedDateStr?: string,
    cursorDate?: Date
  ) => Promise<void>;
  onRegisterJumpToday?: (fn: (() => void) | null) => void;
};

export default function TaskCalendarView({
  taskArray,
  themeColors,
  syncingCalendar,
  isSplitPaneOpen = false,
  canEditTasks = true,
  draftTask = null,
  onToggleStatus,
  onUpdateTaskFields,
  onOpenDetail,
  onNavigateAdd,
  onSyncCalendar,
  onRegisterJumpToday,
}: TaskCalendarViewProps) {
  // Safari-style bar: collapse on scroll down, expand on scroll up
  const onBarScroll = useCollapseOnScroll();
  const { isMobile, mobileWithControlsClearance } = useResponsiveLayout();
  const {
    isDarkmode,
    cardSurface,
    subtleSurface,
    borderColor,
    fieldText,
    mutedText,
  } = themeColors;

  const [calendarCursorDate, setCalendarCursorDate] = useState<Date>(
    () => new Date()
  );
  const [calendarSubMode, setCalendarSubMode] = useState<"month" | "week">(
    "month"
  );
  const [selectedCalendarDateStr, setSelectedCalendarDateStr] =
    useState<string>(() => formatDateToDDMMYYYY(new Date()));
  const [activeTopDropdown, setActiveTopDropdown] = useState<
    null | "monthPicker" | "viewMode"
  >(null);
  const [pickerYear, setPickerYear] = useState<number>(() =>
    new Date().getFullYear()
  );
  const [attributeOptions] = useState<AttributeOptionsMap>(() =>
    loadSavedAttributeOptions()
  );
  const [hoveredTaskKey, setHoveredTaskKey] = useState<string | null>(null);
  const [hoveredSegmentId, setHoveredSegmentId] = useState<string | null>(null);
  const [hoveredCheckTaskKey, setHoveredCheckTaskKey] = useState<string | null>(
    null
  );
  const [pressedTaskKey, setPressedTaskKey] = useState<string | null>(null);
  const [activeFooterTaskKey, setActiveFooterTaskKey] = useState<string | null>(
    null
  );
  const [dragState, setDragState] = useState<CalendarDragState | null>(null);
  const isDraggingTask = dragState !== null;
  const [ghostX] = useState(() => new Animated.Value(0));
  const [ghostY] = useState(() => new Animated.Value(0));

  const rootContainerRef = useRef<any>(null);
  const calendarGridMeasureRef = useRef<any>(null);
  const rootOriginRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const gridRectRef = useRef<CalendarCellRect>({
    x: 0,
    y: 0,
    width: 0,
    height: 0,
  });
  const weekRowLayoutsRef = useRef<Record<number, { y: number; height: number }>>(
    {}
  );
  const cellNodeRefs = useRef<Record<string, any>>({});
  const cellRectsRef = useRef<Record<string, CalendarCellRect>>({});
  const dragStateRef = useRef<CalendarDragState | null>(null);
  const taskArrayRef = useRef<TaskItem[]>(taskArray);
  const weekLayoutSnapshotRef = useRef<{
    weeks: CalendarCell[][];
    weekLanesList: WeekTaskSegment[][][];
    isMobile: boolean;
  }>({ weeks: [], weekLanesList: [], isMobile });
  const webLongPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null
  );
  const webHoldCleanupRef = useRef<(() => void) | null>(null);
  const suppressClickUntilRef = useRef<number>(0);

  const lastCellDateRef = useRef<string | null>(null);
  const doubleClickTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null
  );

  const clearPendingCellDoubleClick = () => {
    lastCellDateRef.current = null;
    if (doubleClickTimerRef.current) {
      clearTimeout(doubleClickTimerRef.current);
      doubleClickTimerRef.current = null;
    }
  };

  const cancelWebHoldTimer = useCallback(() => {
    if (webLongPressTimerRef.current) {
      clearTimeout(webLongPressTimerRef.current);
      webLongPressTimerRef.current = null;
    }
    if (webHoldCleanupRef.current) {
      webHoldCleanupRef.current();
      webHoldCleanupRef.current = null;
    }
  }, []);

  const rebuildNativeCellRects = useCallback(() => {
    const { x: gx, y: gy, width: gw } = gridRectRef.current;
    if (gw <= 0) return;
    const colW = gw / 7;
    const snapWeeks = weekLayoutSnapshotRef.current.weeks;
    const nextRects: Record<string, CalendarCellRect> = {};

    for (let w = 0; w < snapWeeks.length; w++) {
      const rowLayout = weekRowLayoutsRef.current[w];
      if (!rowLayout || rowLayout.height <= 0) continue;
      const row = snapWeeks[w];
      for (let c = 0; c < row.length; c++) {
        nextRects[row[c].dateStr] = {
          x: gx + c * colW,
          y: gy + rowLayout.y,
          width: colW,
          height: rowLayout.height,
        };
      }
    }
    if (Object.keys(nextRects).length > 0) {
      cellRectsRef.current = nextRects;
    }
  }, []);

  const measureCalendarCells = useCallback(() => {
    if (Platform.OS === "web") {
      const nextRects: Record<string, CalendarCellRect> = {};
      const entries = Object.entries(cellNodeRefs.current);
      entries.forEach(([dateStr, node]) => {
        if (node && typeof node.getBoundingClientRect === "function") {
          const rect = node.getBoundingClientRect();
          if (rect.width > 0 && rect.height > 0) {
            nextRects[dateStr] = {
              x: rect.left,
              y: rect.top,
              width: rect.width,
              height: rect.height,
            };
          }
        }
      });
      if (Object.keys(nextRects).length > 0) {
        cellRectsRef.current = nextRects;
      }
      return;
    }

    // Native iOS/Android: use .measure() (same pageX/pageY coordinate space as touch events,
    // avoiding Android StatusBar offset) on just 2 containers instead of 42 cell bridge calls.
    if (
      rootContainerRef.current &&
      typeof rootContainerRef.current.measure === "function"
    ) {
      rootContainerRef.current.measure(
        (
          _x: number,
          _y: number,
          _w: number,
          _h: number,
          pageX: number,
          pageY: number
        ) => {
          if (typeof pageX === "number" && typeof pageY === "number") {
            rootOriginRef.current = { x: pageX, y: pageY };
          }
        }
      );
    }

    if (
      calendarGridMeasureRef.current &&
      typeof calendarGridMeasureRef.current.measure === "function"
    ) {
      calendarGridMeasureRef.current.measure(
        (
          _x: number,
          _y: number,
          width: number,
          height: number,
          pageX: number,
          pageY: number
        ) => {
          if (
            width > 0 &&
            height > 0 &&
            typeof pageX === "number" &&
            typeof pageY === "number"
          ) {
            gridRectRef.current = { x: pageX, y: pageY, width, height };
            rebuildNativeCellRects();
          }
        }
      );
    }
  }, [rebuildNativeCellRects]);

  const hitTestCalendarCell = useCallback(
    (px: number, py: number): string | null => {
      const entries = Object.entries(cellRectsRef.current);
      for (let i = 0; i < entries.length; i++) {
        const [dateStr, r] = entries[i];
        if (
          px >= r.x &&
          px <= r.x + r.width &&
          py >= r.y &&
          py <= r.y + r.height
        ) {
          return dateStr;
        }
      }
      return null;
    },
    []
  );

  const computeSameDayReorder = useCallback(
    (
      dragTask: TaskItem,
      targetDateStr: string,
      originDateStr: string,
      pointerWindowY: number
    ): {
      reorderDateStr: string | null;
      reorderInsertIndex: number | null;
      reorderGroupKeys: string[];
      reorderIndicatorTop: number | null;
      isTimeLockedSameDay: boolean;
    } => {
      const empty = {
        reorderDateStr: null,
        reorderInsertIndex: null,
        reorderGroupKeys: [],
        reorderIndicatorTop: null,
        isTimeLockedSameDay: false,
      };
      if (targetDateStr !== originDateStr) return empty;

      const dragRange = resolveTaskCalendarRange(dragTask);
      if (!dragRange || dragRange.spanDays > 1) return empty;

      const { weeks: snapWeeks, weekLanesList, isMobile: snapIsMobile } =
        weekLayoutSnapshotRef.current;
      let foundWeekIdx = -1;
      let foundColIdx = -1;
      for (let w = 0; w < snapWeeks.length; w++) {
        const colIdx = snapWeeks[w].findIndex(
          (c) => c.dateStr === targetDateStr
        );
        if (colIdx !== -1) {
          foundWeekIdx = w;
          foundColIdx = colIdx;
          break;
        }
      }
      if (foundWeekIdx === -1 || foundColIdx === -1) return empty;

      const cellRect = cellRectsRef.current[targetDateStr];
      if (!cellRect) return empty;

      const lanes = weekLanesList[foundWeekIdx] ?? [];
      const overlayTopOffset = snapIsMobile
        ? 38
        : foundWeekIdx === 0
        ? 54
        : 36;
      const laneHeight = snapIsMobile
        ? MOBILE_SPAN_LANE_HEIGHT
        : SPAN_LANE_HEIGHT;
      const laneStep = snapIsMobile ? MOBILE_SPAN_LANE_STEP : SPAN_LANE_STEP;

      const singleDayEntries: {
        task: TaskItem;
        laneIdx: number;
        topInCell: number;
        centerY: number;
        timeMin: number | null;
      }[] = [];

      lanes.forEach((lane, laneIdx) => {
        lane.forEach((seg) => {
          if (seg.startCol === foundColIdx && seg.spanCols === 1) {
            const topInCell = overlayTopOffset + laneIdx * laneStep;
            singleDayEntries.push({
              task: seg.task,
              laneIdx,
              topInCell,
              centerY: cellRect.y + topInCell + laneHeight / 2,
              timeMin: resolveTaskTimeInfo(seg.task)?.minutes ?? null,
            });
          }
        });
      });

      const dragTimeMin = resolveTaskTimeInfo(dragTask)?.minutes ?? null;
      const group = singleDayEntries.filter((e) => e.timeMin === dragTimeMin);

      if (group.length <= 1) {
        return {
          ...empty,
          isTimeLockedSameDay:
            dragTimeMin !== null && singleDayEntries.length > 1,
        };
      }

      const peers = group.filter((e) => e.task.key !== dragTask.key);
      let insertAmongPeers = 0;
      for (let i = 0; i < peers.length; i++) {
        if (pointerWindowY > peers[i].centerY) {
          insertAmongPeers = i + 1;
        }
      }

      let indicatorTop: number;
      if (insertAmongPeers === 0) {
        indicatorTop = group[0].topInCell - 2;
      } else if (insertAmongPeers === peers.length) {
        indicatorTop = group[group.length - 1].topInCell + laneHeight + 1;
      } else {
        const afterPeer = peers[insertAmongPeers - 1];
        indicatorTop = afterPeer.topInCell + laneHeight + 1;
      }

      return {
        reorderDateStr: targetDateStr,
        reorderInsertIndex: insertAmongPeers,
        reorderGroupKeys: group.map((g) => g.task.key),
        reorderIndicatorTop: indicatorTop,
        isTimeLockedSameDay: false,
      };
    },
    []
  );

  const commitCalendarDrag = useCallback(() => {
    const current = dragStateRef.current;
    dragStateRef.current = null;
    setDragState(null);
    setPressedTaskKey(null);
    if (!current || !onUpdateTaskFields) return;

    const targetParsed = parseDDMMYYYYToDate(current.targetDateStr);
    if (!targetParsed) return;
    const targetMs = toStartOfDayMs(targetParsed);
    const deltaDays = Math.round(
      (targetMs - current.originDateMs) / MS_PER_DAY
    );

    // Same-day vertical drag -> reorder calendarOrder within the task's time group
    if (deltaDays === 0) {
      if (
        current.reorderInsertIndex !== null &&
        current.reorderGroupKeys.length >= 2
      ) {
        const orderedKeys = current.reorderGroupKeys.filter(
          (k) => k !== current.task.key
        );
        orderedKeys.splice(current.reorderInsertIndex, 0, current.task.key);

        const orderChanged = orderedKeys.some(
          (k, idx) => k !== current.reorderGroupKeys[idx]
        );
        if (!orderChanged) return;

        const byKey = new Map(taskArrayRef.current.map((t) => [t.key, t]));
        orderedKeys.forEach((key, idx) => {
          const existing = byKey.get(key);
          if (existing?.calendarOrder !== idx) {
            void onUpdateTaskFields(key, { calendarOrder: idx });
          }
        });
      }
      return;
    }

    // Cross-day drag -> reschedule date (and append cleanly to destination day's order)
    const nextDates = computeRescheduledTaskDates(current.task, deltaDays);
    if (!nextDates) return;

    const draggedTimeMin = resolveTaskTimeInfo(current.task)?.minutes ?? null;
    const destPeerOrders = taskArrayRef.current
      .filter((t) => {
        if (t.key === current.task.key) return false;
        const r = resolveTaskCalendarRange(t);
        if (!r || r.spanDays > 1 || r.startMs !== targetMs) return false;
        return (resolveTaskTimeInfo(t)?.minutes ?? null) === draggedTimeMin;
      })
      .map((t, idx) =>
        typeof t.calendarOrder === "number" ? t.calendarOrder : idx
      );
    if (destPeerOrders.length > 0) {
      nextDates.calendarOrder = Math.max(...destPeerOrders) + 1;
    }

    setSelectedCalendarDateStr(current.targetDateStr);
    void onUpdateTaskFields(current.task.key, nextDates);
  }, [onUpdateTaskFields]);

  const cancelCalendarDrag = useCallback(() => {
    cancelWebHoldTimer();
    dragStateRef.current = null;
    setDragState(null);
    setPressedTaskKey(null);
  }, [cancelWebHoldTimer]);

  const startCalendarDragSession = useCallback(
    (
      task: TaskItem,
      visuals: {
        bg: string;
        textColor: string;
        borderColor: string;
        isColored: boolean;
      },
      fallbackOriginDateStr: string,
      pointerX: number,
      pointerY: number,
      pillWidth: number
    ) => {
      if (!canEditTasks || !onUpdateTaskFields) return;
      const range = resolveTaskCalendarRange(task);
      if (!range) return;

      const hitDate = hitTestCalendarCell(pointerX, pointerY);
      const originDateStr = hitDate || fallbackOriginDateStr;
      const parsedOrigin =
        parseDDMMYYYYToDate(originDateStr) ?? range.startDate;
      const originDateMs = toStartOfDayMs(parsedOrigin);

      setHoveredTaskKey(null);
      setHoveredSegmentId(null);
      setHoveredCheckTaskKey(null);
      setActiveTopDropdown(null);
      clearPendingCellDoubleClick();

      const initialReorder = computeSameDayReorder(
        task,
        originDateStr,
        originDateStr,
        pointerY
      );

      // Position ghost pill immediately via Animated.Value (no React re-render per frame)
      const ghostTx =
        Platform.OS === "web"
          ? pointerX - pillWidth / 2
          : pointerX - rootOriginRef.current.x - pillWidth / 2;
      const ghostTy =
        Platform.OS === "web"
          ? pointerY - 15
          : pointerY - rootOriginRef.current.y - 18;
      ghostX.setValue(ghostTx);
      ghostY.setValue(ghostTy);

      const nextState: CalendarDragState = {
        task,
        originDateStr,
        originDateMs,
        rangeStartMs: range.startMs,
        rangeEndMs: range.endMs,
        targetDateStr: originDateStr,
        bg: visuals.bg,
        textColor: visuals.textColor,
        borderColor: visuals.borderColor,
        isColored: visuals.isColored,
        pillWidth,
        ...initialReorder,
      };
      dragStateRef.current = nextState;
      setDragState(nextState);
    },
    [canEditTasks, computeSameDayReorder, ghostX, ghostY, hitTestCalendarCell, onUpdateTaskFields]
  );

  // Desktop Web active drag tracking (mousemove / mouseup / Escape)
  useEffect(() => {
    if (Platform.OS !== "web" || !isDraggingTask || typeof window === "undefined") {
      return;
    }
    const prevUserSelect = document.body.style.userSelect;
    const prevCursor = document.body.style.cursor;
    document.body.style.userSelect = "none";
    document.body.style.cursor = "grabbing";

    const handleMouseMove = (e: MouseEvent) => {
      const current = dragStateRef.current;
      if (!current) return;

      // Update floating ghost position directly without React re-render
      ghostX.setValue(e.clientX - current.pillWidth / 2);
      ghostY.setValue(e.clientY - 15);

      const hit = hitTestCalendarCell(e.clientX, e.clientY);
      const nextTargetDate = hit ?? current.targetDateStr;
      const reorderInfo = computeSameDayReorder(
        current.task,
        nextTargetDate,
        current.originDateStr,
        e.clientY
      );

      const targetChanged =
        nextTargetDate !== current.targetDateStr ||
        reorderInfo.reorderDateStr !== current.reorderDateStr ||
        reorderInfo.reorderInsertIndex !== current.reorderInsertIndex ||
        reorderInfo.reorderIndicatorTop !== current.reorderIndicatorTop ||
        reorderInfo.isTimeLockedSameDay !== current.isTimeLockedSameDay;

      if (targetChanged) {
        const next: CalendarDragState = {
          ...current,
          targetDateStr: nextTargetDate,
          ...reorderInfo,
        };
        dragStateRef.current = next;
        setDragState(next);
      }
    };

    const handleMouseUp = () => {
      suppressClickUntilRef.current = Date.now() + 260;
      commitCalendarDrag();
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        cancelCalendarDrag();
      }
    };

    window.addEventListener("mousemove", handleMouseMove);
    window.addEventListener("mouseup", handleMouseUp);
    window.addEventListener("keydown", handleKeyDown);

    return () => {
      document.body.style.userSelect = prevUserSelect;
      document.body.style.cursor = prevCursor;
      window.removeEventListener("mousemove", handleMouseMove);
      window.removeEventListener("mouseup", handleMouseUp);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [
    cancelCalendarDrag,
    commitCalendarDrag,
    computeSameDayReorder,
    ghostX,
    ghostY,
    hitTestCalendarCell,
    isDraggingTask,
  ]);

  useEffect(() => {
    return () => {
      clearPendingCellDoubleClick();
      cancelWebHoldTimer();
    };
  }, [cancelWebHoldTimer]);

  useEffect(() => {
    if (Platform.OS !== "web" || typeof window === "undefined") return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setActiveTopDropdown(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const handleToggleMonthPicker = () => {
    setActiveTopDropdown((prev) => {
      if (prev === "monthPicker") return null;
      setPickerYear(calendarCursorDate.getFullYear());
      return "monthPicker";
    });
  };

  const handleSelectCalendarMonth = (year: number, monthIndex: number) => {
    setCalendarCursorDate(new Date(year, monthIndex, 1));
    setActiveTopDropdown(null);
  };

  const stopWebEventPropagation = (e: any) => {
    if (Platform.OS === "web" && e && typeof e.stopPropagation === "function") {
      e.stopPropagation();
    }
  };

  const handleCalendarCellPress = (dateStr: string) => {
    setSelectedCalendarDateStr(dateStr);

    if (canEditTasks && lastCellDateRef.current === dateStr) {
      clearPendingCellDoubleClick();
      onNavigateAdd(dateStr);
      return;
    }

    clearPendingCellDoubleClick();
    lastCellDateRef.current = dateStr;
    doubleClickTimerRef.current = setTimeout(() => {
      lastCellDateRef.current = null;
      doubleClickTimerRef.current = null;
    }, 350);
  };

  const handlePrevCalendarPeriod = useCallback(() => {
    setCalendarCursorDate((prev) => {
      if (calendarSubMode === "week") {
        return new Date(prev.getFullYear(), prev.getMonth(), prev.getDate() - 7);
      }
      return new Date(prev.getFullYear(), prev.getMonth() - 1, 1);
    });
  }, [calendarSubMode]);

  const handleNextCalendarPeriod = useCallback(() => {
    setCalendarCursorDate((prev) => {
      if (calendarSubMode === "week") {
        return new Date(prev.getFullYear(), prev.getMonth(), prev.getDate() + 7);
      }
      return new Date(prev.getFullYear(), prev.getMonth() + 1, 1);
    });
  }, [calendarSubMode]);

  const webDragStartRef = useRef<{ x: number; y: number } | null>(null);
  const [calGridSlideX] = useState(() => new Animated.Value(0));
  const [calGridOpacity] = useState(() => new Animated.Value(1));

  const resetCalGridSlide = useCallback(() => {
    const useNative = Platform.OS !== "web";
    Animated.parallel([
      Animated.spring(calGridSlideX, {
        toValue: 0,
        tension: 120,
        friction: 14,
        useNativeDriver: useNative,
      }),
      Animated.timing(calGridOpacity, {
        toValue: 1,
        duration: 140,
        useNativeDriver: useNative,
      }),
    ]).start();
  }, [calGridOpacity, calGridSlideX]);

  const animateCalendarPeriod = useCallback(
    (direction: 1 | -1) => {
      const useNative = Platform.OS !== "web";
      const exitX = direction === 1 ? -52 : 52;
      const enterX = direction === 1 ? 52 : -52;

      Animated.parallel([
        Animated.timing(calGridSlideX, {
          toValue: exitX,
          duration: 95,
          easing: Easing.out(Easing.quad),
          useNativeDriver: useNative,
        }),
        Animated.timing(calGridOpacity, {
          toValue: 0,
          duration: 95,
          useNativeDriver: useNative,
        }),
      ]).start(() => {
        if (direction === 1) {
          handleNextCalendarPeriod();
        } else {
          handlePrevCalendarPeriod();
        }
        calGridSlideX.setValue(enterX);
        calGridOpacity.setValue(0);
        Animated.parallel([
          Animated.timing(calGridSlideX, {
            toValue: 0,
            duration: 200,
            easing: Easing.out(Easing.cubic),
            useNativeDriver: useNative,
          }),
          Animated.timing(calGridOpacity, {
            toValue: 1,
            duration: 190,
            easing: Easing.out(Easing.quad),
            useNativeDriver: useNative,
          }),
        ]).start();
      });
    },
    [
      calGridOpacity,
      calGridSlideX,
      handleNextCalendarPeriod,
      handlePrevCalendarPeriod,
    ]
  );

  const calendarGridPanResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => false,
        onMoveShouldSetPanResponder: (_evt, gestureState) =>
          !isDraggingTask &&
          isMobile &&
          Math.abs(gestureState.dx) > 12 &&
          Math.abs(gestureState.dx) > Math.abs(gestureState.dy) * 1.15,
        onMoveShouldSetPanResponderCapture: (_evt, gestureState) =>
          !isDraggingTask &&
          isMobile &&
          Math.abs(gestureState.dx) > 12 &&
          Math.abs(gestureState.dx) > Math.abs(gestureState.dy) * 1.15,
        onPanResponderTerminationRequest: () => false,
        onPanResponderMove: (_evt, gestureState) => {
          if (isDraggingTask || !isMobile) return;
          const dampedX = Math.max(-96, Math.min(96, gestureState.dx * 0.45));
          calGridSlideX.setValue(dampedX);
          calGridOpacity.setValue(
            Math.max(0.55, 1 - Math.abs(gestureState.dx) / 280)
          );
        },
        onPanResponderRelease: (_evt, gestureState) => {
          if (isDraggingTask || !isMobile) return;
          if (
            gestureState.dx < -32 &&
            Math.abs(gestureState.dx) > Math.abs(gestureState.dy) * 1.15
          ) {
            animateCalendarPeriod(1);
          } else if (
            gestureState.dx > 32 &&
            Math.abs(gestureState.dx) > Math.abs(gestureState.dy) * 1.15
          ) {
            animateCalendarPeriod(-1);
          } else {
            resetCalGridSlide();
          }
        },
        onPanResponderTerminate: (_evt, gestureState) => {
          if (isDraggingTask || !isMobile) return;
          if (
            gestureState.dx < -32 &&
            Math.abs(gestureState.dx) > Math.abs(gestureState.dy) * 1.15
          ) {
            animateCalendarPeriod(1);
          } else if (
            gestureState.dx > 32 &&
            Math.abs(gestureState.dx) > Math.abs(gestureState.dy) * 1.15
          ) {
            animateCalendarPeriod(-1);
          } else {
            resetCalGridSlide();
          }
        },
      }),
    [
      animateCalendarPeriod,
      calGridOpacity,
      calGridSlideX,
      isDraggingTask,
      isMobile,
      resetCalGridSlide,
    ]
  );

  const handleCalendarToday = useCallback(() => {
    const now = new Date();
    setCalendarCursorDate(now);
    setSelectedCalendarDateStr(formatDateToDDMMYYYY(now));
  }, []);

  useEffect(() => {
    if (!onRegisterJumpToday) return;
    onRegisterJumpToday(handleCalendarToday);
    return () => onRegisterJumpToday(null);
  }, [handleCalendarToday, onRegisterJumpToday]);

  const weeks = useMemo(
    () => buildCalendarWeeks(calendarCursorDate, calendarSubMode),
    [calendarCursorDate, calendarSubMode]
  );
  const monthLabel = `${
    MONTH_SHORT_NAMES[calendarCursorDate.getMonth()]
  } ${calendarCursorDate.getFullYear()}`;

  const taskRanges = useMemo<TaskCalendarRange[]>(() => {
    const ranges: TaskCalendarRange[] = [];
    taskArray.forEach((task) => {
      const range = resolveTaskCalendarRange(task);
      if (range) ranges.push(range);
    });
    return ranges;
  }, [taskArray]);

  const weekLanesList = useMemo(
    () => weeks.map((weekRow) => buildWeekSpanLanes(weekRow, taskRanges)),
    [taskRanges, weeks]
  );

  useEffect(() => {
    taskArrayRef.current = taskArray;
    weekLayoutSnapshotRef.current = { weeks, weekLanesList, isMobile };
    if (Platform.OS !== "web") {
      rebuildNativeCellRects();
    }
  }, [isMobile, rebuildNativeCellRects, taskArray, weekLanesList, weeks]);

  const taskMonthsMap = useMemo(() => {
    const map = new Map<
      string,
      { label: string; month: number; year: number; count: number }
    >();
    taskRanges.forEach((range) => {
      const seenKeys = new Set<string>();
      const cursor = new Date(
        range.startDate.getFullYear(),
        range.startDate.getMonth(),
        1
      );
      const endLimit = new Date(
        range.endDate.getFullYear(),
        range.endDate.getMonth(),
        1
      );
      while (cursor.getTime() <= endLimit.getTime()) {
        const m = cursor.getMonth();
        const y = cursor.getFullYear();
        const key = `${m}-${y}`;
        if (!seenKeys.has(key)) {
          seenKeys.add(key);
          const existing = map.get(key);
          if (existing) {
            existing.count += 1;
          } else {
            map.set(key, {
              label: `${MONTH_SHORT_NAMES[m]} ${y}`,
              month: m,
              year: y,
              count: 1,
            });
          }
        }
        cursor.setMonth(cursor.getMonth() + 1);
      }
    });
    return map;
  }, [taskRanges]);

  const taskMonthPills = Array.from(taskMonthsMap.values());

  const selectedDayTasks = useMemo(() => {
    const parsedSelected = parseDDMMYYYYToDate(selectedCalendarDateStr);
    if (!parsedSelected) return [];
    const targetMs = toStartOfDayMs(parsedSelected);
    return taskRanges
      .filter((r) => r.startMs <= targetMs && r.endMs >= targetMs)
      .map((r) => r.task)
      .sort(compareCalendarTasks);
  }, [selectedCalendarDateStr, taskRanges]);

  const dragPreviewBounds = useMemo(() => {
    if (!dragState) return null;
    const parsedTarget = parseDDMMYYYYToDate(dragState.targetDateStr);
    if (!parsedTarget) return null;
    const targetMs = toStartOfDayMs(parsedTarget);
    const deltaDays = Math.round(
      (targetMs - dragState.originDateMs) / MS_PER_DAY
    );
    const startMs = dragState.rangeStartMs + deltaDays * MS_PER_DAY;
    const endMs = dragState.rangeEndMs + deltaDays * MS_PER_DAY;

    let label: string;
    if (deltaDays === 0) {
      if (dragState.isTimeLockedSameDay) {
        label = "⏱ Sorted by time";
      } else if (dragState.reorderInsertIndex !== null) {
        label = `⇅ #${dragState.reorderInsertIndex + 1}`;
      } else {
        label = formatShortDayMonthFromMs(endMs);
      }
    } else {
      label =
        startMs === endMs
          ? `→ ${formatShortDayMonthFromMs(endMs)}`
          : `${formatShortDayMonthFromMs(startMs)} – ${formatShortDayMonthFromMs(endMs)}`;
    }
    return { startMs, endMs, deltaDays, label };
  }, [dragState]);

  const handleNativeRootTouchMove = (e: any) => {
    const current = dragStateRef.current;
    if (!current || Platform.OS === "web") return;
    const pageX = e.nativeEvent?.pageX;
    const pageY = e.nativeEvent?.pageY;
    if (typeof pageX !== "number" || typeof pageY !== "number") return;

    // 60fps native-driver ghost update with ZERO React re-renders per pixel
    ghostX.setValue(pageX - rootOriginRef.current.x - current.pillWidth / 2);
    ghostY.setValue(pageY - rootOriginRef.current.y - 18);

    const hit = hitTestCalendarCell(pageX, pageY);
    const nextTargetDate = hit ?? current.targetDateStr;
    const reorderInfo = computeSameDayReorder(
      current.task,
      nextTargetDate,
      current.originDateStr,
      pageY
    );

    const targetChanged =
      nextTargetDate !== current.targetDateStr ||
      reorderInfo.reorderDateStr !== current.reorderDateStr ||
      reorderInfo.reorderInsertIndex !== current.reorderInsertIndex ||
      reorderInfo.reorderIndicatorTop !== current.reorderIndicatorTop ||
      reorderInfo.isTimeLockedSameDay !== current.isTimeLockedSameDay;

    if (targetChanged) {
      const next: CalendarDragState = {
        ...current,
        targetDateStr: nextTargetDate,
        ...reorderInfo,
      };
      dragStateRef.current = next;
      setDragState(next);
    }
  };

  const handleNativeRootTouchEnd = () => {
    if (!dragStateRef.current || Platform.OS === "web") return;
    suppressClickUntilRef.current = Date.now() + 260;
    commitCalendarDrag();
  };

  const handleNativeRootTouchCancel = () => {
    if (!dragStateRef.current || Platform.OS === "web") return;
    cancelCalendarDrag();
  };

  return (
    <View
      ref={rootContainerRef}
      collapsable={false}
      onLayout={() => {
        if (Platform.OS !== "web") {
          measureCalendarCells();
        }
      }}
      style={{ flex: 1, position: "relative" }}
      onTouchMove={handleNativeRootTouchMove}
      onTouchEnd={handleNativeRootTouchEnd}
      onTouchCancel={handleNativeRootTouchCancel}
    >
    <ScrollView
      onScroll={onBarScroll}
      scrollEventThrottle={16}
      scrollEnabled={!isDraggingTask}
      onScrollEndDrag={() => {
        if (Platform.OS !== "web") measureCalendarCells();
      }}
      onMomentumScrollEnd={() => {
        if (Platform.OS !== "web") measureCalendarCells();
      }}
      contentContainerStyle={[
        styles.calendarPageContent,
        isMobile && {
          padding: 0,
          paddingBottom: mobileWithControlsClearance,
        },
      ]}
    >
      <View
        {...(Platform.OS === "web"
          ? ({
              onMouseDown: () => {
                if (activeTopDropdown) setActiveTopDropdown(null);
              },
            } as any)
          : {})}
        style={[
          styles.calendarBoardContainer,
          { backgroundColor: cardSurface, borderColor: borderColor },
          isMobile && { borderRadius: 0, borderWidth: 0 },
        ]}
      >
        {/* Trello Calendar Top Control Bar (Single-Row Compact on Mobile, Full Toolbar on Desktop) */}
        <View
          style={[
            styles.calendarTopBar,
            {
              borderBottomColor: isMobile ? "transparent" : borderColor,
              zIndex: activeTopDropdown ? 5000 : 20,
            },
            isMobile && {
              flexWrap: "nowrap",
              paddingHorizontal: 14,
              paddingTop: 10,
              paddingBottom: 6,
              gap: 6,
              backgroundColor: themeColors.pageBackground,
            },
          ]}
        >
          <View
            style={[
              styles.calendarLeftControls,
              isMobile && {
                flex: 1,
                flexWrap: "nowrap",
                justifyContent: "space-between",
                gap: 6,
              },
            ]}
          >
            {!isMobile && canEditTasks ? (
              <Pressable
                onPress={() => {
                  setActiveTopDropdown(null);
                  onNavigateAdd(selectedCalendarDateStr);
                }}
                style={[
                  styles.calendarDropdownBtn,
                  {
                    backgroundColor: cardSurface,
                    borderColor: borderColor,
                  },
                ]}
              >
                <Ionicons
                  name="add"
                  size={15}
                  color={fieldText}
                  style={{ marginRight: 4 }}
                />
                <NativeText
                  style={{
                    color: fieldText,
                    fontSize: 13,
                    fontWeight: "600",
                  }}
                >
                  Add task
                </NativeText>
              </Pressable>
            ) : null}

            {/* Month / Year Picker Dropdown ([ Nov 2026 ⌄ ]) */}
            <View
              {...(Platform.OS === "web"
                ? ({ onMouseDown: stopWebEventPropagation } as any)
                : {})}
              style={{
                position: "relative",
                zIndex: activeTopDropdown === "monthPicker" ? 6000 : 10,
              }}
            >
              <Pressable
                onPress={handleToggleMonthPicker}
                hitSlop={4}
                style={[
                  isMobile
                    ? styles.mobileCalendarMonthTrigger
                    : styles.calendarDropdownBtn,
                  !isMobile && {
                    backgroundColor:
                      activeTopDropdown === "monthPicker"
                        ? subtleSurface
                        : cardSurface,
                    borderColor:
                      activeTopDropdown === "monthPicker"
                        ? "#E75246"
                        : borderColor,
                  },
                ]}
              >
                <NativeText
                  numberOfLines={1}
                  style={{
                    color:
                      isMobile && activeTopDropdown === "monthPicker"
                        ? "#E0524C"
                        : fieldText,
                    fontSize: isMobile ? 18 : 13,
                    fontWeight: isMobile ? "700" : "600",
                  }}
                >
                  {monthLabel}
                </NativeText>
                <Ionicons
                  name={
                    activeTopDropdown === "monthPicker"
                      ? "chevron-up"
                      : "chevron-down"
                  }
                  size={isMobile ? 15 : 14}
                  color={
                    isMobile && activeTopDropdown === "monthPicker"
                      ? "#E0524C"
                      : mutedText
                  }
                  style={{ marginLeft: 4 }}
                />
              </Pressable>

              {activeTopDropdown === "monthPicker" ? (
                <View
                  style={[
                    styles.monthPickerPopover,
                    {
                      backgroundColor: cardSurface,
                      borderColor: borderColor,
                    },
                  ]}
                >
                  <View
                    style={[
                      styles.monthPickerYearRow,
                      { borderBottomColor: borderColor },
                    ]}
                  >
                    <Pressable
                      onPress={() => setPickerYear((y) => y - 1)}
                      style={styles.monthPickerYearNavBtn}
                    >
                      <Ionicons
                        name="chevron-back"
                        size={15}
                        color={fieldText}
                      />
                    </Pressable>
                    <NativeText
                      style={{
                        color: fieldText,
                        fontSize: 13.5,
                        fontWeight: "700",
                      }}
                    >
                      {pickerYear}
                    </NativeText>
                    <Pressable
                      onPress={() => setPickerYear((y) => y + 1)}
                      style={styles.monthPickerYearNavBtn}
                    >
                      <Ionicons
                        name="chevron-forward"
                        size={15}
                        color={fieldText}
                      />
                    </Pressable>
                  </View>

                  <View style={styles.monthPickerGrid}>
                    {MONTH_SHORT_NAMES.map((mName, mIdx) => {
                      const isActive =
                        calendarCursorDate.getFullYear() === pickerYear &&
                        calendarCursorDate.getMonth() === mIdx;
                      const hasTasks = taskMonthsMap.has(
                        `${mIdx}-${pickerYear}`
                      );
                      return (
                        <Pressable
                          key={`${pickerYear}-${mName}`}
                          onPress={() =>
                            handleSelectCalendarMonth(pickerYear, mIdx)
                          }
                          style={[
                            styles.monthPickerCell,
                            {
                              backgroundColor: isActive
                                ? "#E75246"
                                : subtleSurface,
                              borderColor: isActive ? "#E75246" : borderColor,
                            },
                          ]}
                        >
                          <NativeText
                            style={{
                              color: isActive ? "#FFFFFF" : fieldText,
                              fontSize: 12,
                              fontWeight: isActive ? "700" : "600",
                            }}
                          >
                            {mName}
                          </NativeText>
                          {hasTasks ? (
                            <View
                              style={[
                                styles.monthTaskDot,
                                {
                                  backgroundColor: isActive
                                    ? "#FFFFFF"
                                    : "#E75246",
                                },
                              ]}
                            />
                          ) : null}
                        </Pressable>
                      );
                    })}
                  </View>
                </View>
              ) : null}
            </View>

            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                gap: isMobile ? 6 : 8,
              }}
            >
              <View
                style={[
                  styles.calendarNavSegment,
                  { borderColor: borderColor, backgroundColor: cardSurface },
                ]}
              >
                <Pressable
                  onPress={() => animateCalendarPeriod(-1)}
                  style={[
                    styles.calendarNavArrowBtn,
                    isMobile && { paddingHorizontal: 7, paddingVertical: 6 },
                    { borderRightColor: borderColor },
                  ]}
                >
                  <Ionicons name="chevron-back" size={14} color={fieldText} />
                </Pressable>

                <Pressable
                  onPress={handleCalendarToday}
                  style={[
                    styles.calendarTodayBtn,
                    isMobile && { paddingHorizontal: 9, paddingVertical: 6 },
                    { borderRightColor: borderColor },
                  ]}
                >
                  <NativeText
                    style={{
                      color: fieldText,
                      fontSize: isMobile ? 12 : 13,
                      fontWeight: "600",
                    }}
                  >
                    Today
                  </NativeText>
                </Pressable>

                <Pressable
                  onPress={() => animateCalendarPeriod(1)}
                  style={[
                    styles.calendarNavArrowBtn,
                    isMobile && { paddingHorizontal: 7, paddingVertical: 6 },
                  ]}
                >
                  <Ionicons
                    name="chevron-forward"
                    size={14}
                    color={fieldText}
                  />
                </Pressable>
              </View>

              {/* View Mode Dropdown List ([ Month ⌄ ] -> Month / Week) */}
              <View
                {...(Platform.OS === "web"
                  ? ({ onMouseDown: stopWebEventPropagation } as any)
                  : {})}
                style={{
                  position: "relative",
                  zIndex: activeTopDropdown === "viewMode" ? 6000 : 10,
                }}
              >
                <Pressable
                  onPress={() =>
                    setActiveTopDropdown((prev) =>
                      prev === "viewMode" ? null : "viewMode"
                    )
                  }
                  style={[
                    styles.calendarDropdownBtn,
                    isMobile && { paddingHorizontal: 8, paddingVertical: 6 },
                    {
                      backgroundColor:
                        activeTopDropdown === "viewMode"
                          ? subtleSurface
                          : cardSurface,
                      borderColor:
                        activeTopDropdown === "viewMode"
                          ? "#E75246"
                          : borderColor,
                    },
                  ]}
                >
                  <NativeText
                    style={{
                      color: fieldText,
                      fontSize: isMobile ? 12 : 13,
                      fontWeight: "600",
                    }}
                  >
                    {isMobile
                      ? calendarSubMode === "month"
                        ? "M"
                        : "W"
                      : calendarSubMode === "month"
                      ? "Month"
                      : "Week"}
                  </NativeText>
                  <Ionicons
                    name="chevron-down"
                    size={13}
                    color={mutedText}
                    style={{ marginLeft: isMobile ? 3 : 6 }}
                  />
                </Pressable>

                {activeTopDropdown === "viewMode" ? (
                  <View
                    style={[
                      styles.viewModeListPopover,
                      isMobile && { left: undefined, right: 0 },
                      {
                        backgroundColor: cardSurface,
                        borderColor: borderColor,
                      },
                    ]}
                  >
                    {(
                      [
                        { label: "Month", value: "month" },
                        { label: "Week", value: "week" },
                      ] as const
                    ).map((opt) => {
                      const selected = calendarSubMode === opt.value;
                      return (
                        <Pressable
                          key={opt.value}
                          onPress={() => {
                            setCalendarSubMode(opt.value);
                            setActiveTopDropdown(null);
                          }}
                          style={({ pressed }) => [
                            styles.viewModeListRow,
                            {
                              backgroundColor: pressed
                                ? subtleSurface
                                : "transparent",
                            },
                          ]}
                        >
                          <View style={{ width: 20 }}>
                            {selected ? (
                              <Ionicons
                                name="checkmark"
                                size={15}
                                color="#E75246"
                              />
                            ) : null}
                          </View>
                          <NativeText
                            style={{
                              color: selected ? "#E75246" : fieldText,
                              fontSize: 13,
                              fontWeight: selected ? "700" : "500",
                            }}
                          >
                            {opt.label}
                          </NativeText>
                        </Pressable>
                      );
                    })}
                  </View>
                ) : null}
              </View>

              {isMobile ? (
                <Pressable
                  accessibilityLabel="Sync to personal calendar"
                  onPress={() =>
                    void onSyncCalendar(
                      undefined,
                      selectedCalendarDateStr,
                      calendarCursorDate
                    )
                  }
                  disabled={syncingCalendar}
                  style={[
                    styles.mobileCalendarSyncIconBtn,
                    {
                      backgroundColor: cardSurface,
                      borderColor: borderColor,
                      opacity: syncingCalendar ? 0.55 : 1,
                    },
                  ]}
                >
                  <Ionicons
                    name="calendar-outline"
                    size={15}
                    color={fieldText}
                  />
                </Pressable>
              ) : null}
            </View>
          </View>

          {!isMobile ? (
            <Pressable
              onPress={() =>
                void onSyncCalendar(
                  undefined,
                  selectedCalendarDateStr,
                  calendarCursorDate
                )
              }
              disabled={syncingCalendar}
              style={[
                styles.syncCalendarBtn,
                {
                  backgroundColor: cardSurface,
                  borderColor: borderColor,
                },
              ]}
            >
              <Ionicons
                name="calendar-outline"
                size={15}
                color={fieldText}
                style={{ marginRight: 6 }}
              />
              <NativeText
                style={{
                  color: fieldText,
                  fontSize: 13,
                  fontWeight: "600",
                }}
              >
                {syncingCalendar ? "Syncing..." : "Sync to personal calendar"}
              </NativeText>
            </Pressable>
          ) : null}
        </View>

        {/* Mobile Pinned Monday-First Weekday Header Bar (M T W T F S S — Matches Apple Calendar & List View) */}
        {isMobile ? (
          <View
            style={[
              styles.mobilePinnedWeekdayRow,
              {
                backgroundColor: themeColors.pageBackground,
                borderBottomColor: borderColor,
              },
            ]}
          >
            {MONDAY_FIRST_WEEKDAY_SHORT.map((dayName, idx) => (
              <NativeText
                key={`mpw-${dayName}`}
                style={{
                  flex: 1,
                  textAlign: "center",
                  color: idx >= 5 ? mutedText : fieldText,
                  fontSize: 11,
                  fontWeight: "600",
                  opacity: idx >= 5 ? 0.7 : 0.85,
                }}
              >
                {dayName.charAt(0)}
              </NativeText>
            ))}
          </View>
        ) : null}

        {/* Quick Jump Strip for Months with Scheduled Tasks (Desktop/Tablet) */}
        {!isMobile && taskMonthPills.length > 0 ? (
          <View
            style={[
              styles.calendarJumpBar,
              {
                backgroundColor: subtleSurface,
                borderBottomColor: borderColor,
              },
            ]}
          >
            <NativeText
              style={{ color: mutedText, fontSize: 11, fontWeight: "600" }}
            >
              Months with tasks:
            </NativeText>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ gap: 6, paddingLeft: 8 }}
            >
              {taskMonthPills.map((pill) => {
                const isActiveMonth =
                  calendarCursorDate.getMonth() === pill.month &&
                  calendarCursorDate.getFullYear() === pill.year;
                return (
                  <Pressable
                    key={`${pill.month}-${pill.year}`}
                    onPress={() =>
                      setCalendarCursorDate(new Date(pill.year, pill.month, 1))
                    }
                    style={[
                      styles.monthJumpChip,
                      {
                        backgroundColor: isActiveMonth
                          ? "#E75246"
                          : cardSurface,
                        borderColor: borderColor,
                      },
                    ]}
                  >
                    <NativeText
                      style={{
                        color: isActiveMonth ? "#FFF" : fieldText,
                        fontSize: 11,
                        fontWeight: "600",
                      }}
                    >
                      {pill.label} ({pill.count})
                    </NativeText>
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>
        ) : null}

        {/* 7-Column Trello Calendar Grid (Animated Swipe Left/Right on Mobile to Switch Months) */}
        <ScrollView
          horizontal
          scrollEnabled={!isMobile}
          showsHorizontalScrollIndicator={false}
          style={{ overflow: "hidden" }}
          contentContainerStyle={{ flexGrow: 1 }}
        >
          <Animated.View
            {...calendarGridPanResponder.panHandlers}
            {...(Platform.OS === "web" && isMobile
              ? ({
                  onMouseDown: (e: any) => {
                    webDragStartRef.current = { x: e.clientX, y: e.clientY };
                  },
                  onMouseUp: (e: any) => {
                    const start = webDragStartRef.current;
                    webDragStartRef.current = null;
                    if (!start) return;
                    const dx = e.clientX - start.x;
                    const dy = e.clientY - start.y;
                    if (Math.abs(dx) > 32 && Math.abs(dx) > Math.abs(dy) * 1.15) {
                      animateCalendarPeriod(dx < 0 ? 1 : -1);
                    }
                  },
                } as any)
              : {})}
            style={[
              styles.calendarGridTable,
              isMobile
                ? { minWidth: 0 }
                : isSplitPaneOpen
                ? { minWidth: 560 }
                : null,
              {
                transform: [{ translateX: calGridSlideX }],
                opacity: calGridOpacity,
              },
            ]}
          >
            <View
              ref={calendarGridMeasureRef}
              collapsable={false}
              onLayout={() => {
                if (Platform.OS !== "web") {
                  measureCalendarCells();
                }
              }}
            >
            {weeks.map((weekRow, weekIndex) => {
              const weekLanes = weekLanesList[weekIndex] ?? [];
              const visibleLanes = isMobile
                ? weekLanes.slice(0, MAX_MOBILE_LANES)
                : weekLanes;
              const mobileOverflowCounts = isMobile
                ? buildMobileDayOverflowCounts(weekLanes, MAX_MOBILE_LANES)
                : null;
              const overlayTopOffset = isMobile
                ? 38
                : weekIndex === 0
                ? 54
                : 36;
              const laneStep = isMobile
                ? MOBILE_SPAN_LANE_STEP
                : SPAN_LANE_STEP;
              const lanesBlockHeight =
                visibleLanes.length > 0
                  ? visibleLanes.length * laneStep + (isMobile ? 2 : 6)
                  : 0;
              const hasMobileOverflow = Boolean(
                mobileOverflowCounts &&
                  mobileOverflowCounts.some((count) => count > 0)
              );
              const dynamicRowMinHeight = isMobile
                ? Math.max(
                    96,
                    overlayTopOffset +
                      lanesBlockHeight +
                      (hasMobileOverflow ? 20 : 12)
                  )
                : Math.max(132, overlayTopOffset + lanesBlockHeight + 40);

              const activeBarTaskKey = hoveredTaskKey ?? pressedTaskKey;
              const weekHasHoveredTask =
                activeBarTaskKey !== null &&
                visibleLanes.some((lane) =>
                  lane.some((seg) => seg.task.key === activeBarTaskKey)
                );

              return (
                <View
                  key={`week-${weekIndex}`}
                  onLayout={(e) => {
                    const { y, height } = e.nativeEvent.layout;
                    weekRowLayoutsRef.current[weekIndex] = { y, height };
                    if (Platform.OS !== "web") {
                      rebuildNativeCellRects();
                    }
                  }}
                  style={[
                    styles.calendarWeekRow,
                    {
                      zIndex: weekHasHoveredTask ? 30 : 1,
                      borderBottomColor: isMobile
                        ? isDarkmode
                          ? "rgba(255, 255, 255, 0.1)"
                          : borderColor
                        : borderColor,
                      minHeight: dynamicRowMinHeight,
                      backgroundColor: isMobile
                        ? themeColors.pageBackground
                        : "transparent",
                    },
                  ]}
                >
                  {/* Layer 1: 7 Background Day Columns */}
                  {weekRow.map((cell, dayIndex) => {
                    const isSelectedCell =
                      cell.dateStr === selectedCalendarDateStr;
                    const hideMobileOutOfMonth =
                      isMobile &&
                      calendarSubMode === "month" &&
                      !cell.isCurrentMonth;
                    const isWeekendCol = dayIndex >= 5;
                    const showDraftCard =
                      Boolean(draftTask) &&
                      (draftTask?.dueDate ?? "").trim() === cell.dateStr;
                    const showMonthPrefix =
                      !isMobile &&
                      (cell.day === 1 || (weekIndex === 0 && dayIndex === 0));
                    const dayLabel = showMonthPrefix
                      ? `${MONTH_SHORT_NAMES[cell.month]} ${cell.day}`
                      : `${cell.day}`;
                    const overflowCount = mobileOverflowCounts
                      ? mobileOverflowCounts[dayIndex]
                      : 0;
                    const cellDayMs = toStartOfDayMs(cell.dateObj);
                    const isDropTargetCell =
                      Boolean(dragPreviewBounds) &&
                      dragPreviewBounds!.deltaDays !== 0 &&
                      !hideMobileOutOfMonth &&
                      cellDayMs >= dragPreviewBounds!.startMs &&
                      cellDayMs <= dragPreviewBounds!.endMs;

                    return (
                      <Pressable
                        key={cell.dateStr}
                        ref={(node: any) => {
                          if (node) {
                            cellNodeRefs.current[cell.dateStr] = node;
                          } else {
                            delete cellNodeRefs.current[cell.dateStr];
                          }
                        }}
                        collapsable={false}
                        disabled={hideMobileOutOfMonth}
                        onPress={() => handleCalendarCellPress(cell.dateStr)}
                        style={[
                          styles.calendarDayCell,
                          { position: "relative" },
                          isMobile
                            ? {
                                minWidth: 0,
                                paddingHorizontal: 2,
                                paddingTop: 5,
                                paddingBottom: 5,
                                borderRightWidth: 0,
                              }
                            : isSplitPaneOpen
                            ? { minWidth: 80, padding: 6 }
                            : null,
                          {
                            borderRightColor: borderColor,
                            backgroundColor: isDropTargetCell
                              ? isDarkmode
                                ? "rgba(231, 82, 70, 0.24)"
                                : "rgba(231, 82, 70, 0.14)"
                              : isMobile
                              ? "transparent"
                              : isSelectedCell
                              ? isDarkmode
                                ? "rgba(231, 82, 70, 0.12)"
                                : "rgba(231, 82, 70, 0.05)"
                              : cell.isCurrentMonth
                              ? cardSurface
                              : isDarkmode
                              ? "#1A1D24"
                              : "#F9FAFC",
                          },
                          isDropTargetCell
                            ? {
                                borderWidth: 1.5,
                                borderStyle: "dashed",
                                borderColor: "#E75246",
                              }
                            : null,
                        ]}
                      >
                        <View
                          style={[
                            styles.calendarCellHeader,
                            isMobile && { marginBottom: 4 },
                          ]}
                        >
                          {!isMobile && weekIndex === 0 ? (
                            <NativeText
                              style={{
                                color: mutedText,
                                fontSize: 11,
                                fontWeight: "700",
                                marginBottom: 2,
                              }}
                            >
                              {MONDAY_FIRST_WEEKDAY_SHORT[dayIndex]}
                            </NativeText>
                          ) : null}

                          {hideMobileOutOfMonth ? (
                            <View style={styles.mobileCalendarDayCircle} />
                          ) : (
                            <View
                              style={[
                                isMobile
                                  ? styles.mobileCalendarDayCircle
                                  : styles.calendarDayBadge,
                                cell.isToday
                                  ? {
                                      backgroundColor: isMobile
                                        ? "#E0524C"
                                        : "#E75246",
                                    }
                                  : isMobile && isSelectedCell
                                  ? {
                                      backgroundColor: isDarkmode
                                        ? "rgba(224, 82, 76, 0.2)"
                                        : "rgba(224, 82, 76, 0.14)",
                                      borderColor: "#E0524C",
                                      borderRadius: 14,
                                    }
                                  : null,
                              ]}
                            >
                              <NativeText
                                style={{
                                  color: cell.isToday
                                    ? "#FFFFFF"
                                    : isMobile
                                    ? isWeekendCol
                                      ? mutedText
                                      : fieldText
                                    : cell.isCurrentMonth
                                    ? fieldText
                                    : mutedText,
                                  fontSize: isMobile ? 14.5 : 12,
                                  fontWeight:
                                    cell.isToday || isSelectedCell
                                      ? "700"
                                      : "600",
                                }}
                              >
                                {dayLabel}
                              </NativeText>
                            </View>
                          )}
                        </View>

                        {/* Reserved vertical space matching spanning lanes in Layer 2 */}
                        <View
                          style={[
                            styles.calendarCellTasksList,
                            { paddingTop: lanesBlockHeight },
                            isMobile && { alignItems: "center", gap: 2 },
                          ]}
                        >
                          {isMobile &&
                          overflowCount > 0 &&
                          !hideMobileOutOfMonth ? (
                            <NativeText
                              style={{
                                color: mutedText,
                                fontSize: 10,
                                fontWeight: "600",
                                textAlign: "center",
                              }}
                            >
                              +{overflowCount}
                            </NativeText>
                          ) : null}

                          {showDraftCard ? (
                            <View
                              style={[
                                styles.calendarDraftCard,
                                {
                                  backgroundColor: isDarkmode
                                    ? "rgba(231, 82, 70, 0.2)"
                                    : "#FFFFFF",
                                },
                              ]}
                            >
                              <NativeText
                                numberOfLines={isMobile ? 1 : 2}
                                style={{
                                  color: draftTask?.title.trim()
                                    ? fieldText
                                    : mutedText,
                                  fontSize: isMobile ? 9.5 : 11,
                                  fontWeight: "600",
                                }}
                              >
                                {draftTask?.title.trim() || "New task..."}
                              </NativeText>
                            </View>
                          ) : null}
                        </View>

                        {!isMobile && canEditTasks && isSelectedCell ? (
                          <Pressable
                            onPress={(e) => {
                              stopWebEventPropagation(e);
                              clearPendingCellDoubleClick();
                              onNavigateAdd(cell.dateStr);
                            }}
                            style={[
                              styles.calendarCellAddBtn,
                              {
                                backgroundColor: cardSurface,
                                borderColor: borderColor,
                              },
                            ]}
                          >
                            <NativeText
                              style={{
                                color: fieldText,
                                fontSize: 11,
                                fontWeight: "600",
                              }}
                            >
                              + Add task
                            </NativeText>
                          </Pressable>
                        ) : null}
                      </Pressable>
                    );
                  })}

                  {/* Layer 2: Continuous Multi-Day Spanning Task Bars (Compact Title-First Pills on Mobile, Full Asana Bars on Desktop) */}
                  {visibleLanes.length > 0 ? (
                    <View
                      pointerEvents="box-none"
                      style={[
                        styles.calendarWeekSpanOverlay,
                        { top: overlayTopOffset },
                      ]}
                    >
                      {visibleLanes.map((lane, laneIdx) => {
                        const laneHasHoveredTask =
                          activeBarTaskKey !== null &&
                          lane.some((seg) => seg.task.key === activeBarTaskKey);
                        return (
                          <View
                            key={`lane-${weekIndex}-${laneIdx}`}
                            pointerEvents="box-none"
                            style={[
                              styles.calendarSpanLaneRow,
                              { zIndex: laneHasHoveredTask ? 30 : 1 },
                              isMobile && {
                                height: MOBILE_SPAN_LANE_HEIGHT,
                                marginBottom: MOBILE_SPAN_LANE_GAP,
                              },
                            ]}
                          >
                            {lane.map((seg) => {
                              const { task } = seg;
                              const segId = `${weekIndex}-${task.key}`;
                              const isDone = task.status === "Completed";
                              const isInProgress = task.status === "In Progress";
                              const isThisTaskDragging =
                                dragState?.task.key === task.key;
                              const isHovered =
                                !isDraggingTask &&
                                (hoveredTaskKey === task.key ||
                                  pressedTaskKey === task.key);
                              const isCheckHovered =
                                !isDraggingTask &&
                                Platform.OS === "web" &&
                                hoveredCheckTaskKey === task.key;
                              const showAsanaTooltip =
                                !isDraggingTask &&
                                Platform.OS === "web" &&
                                !isMobile &&
                                hoveredSegmentId === segId;
                              const showTooltipBelow =
                                weekIndex === 0 && laneIdx === 0;
                              const alignTooltipRight =
                                seg.startCol >= 4 && seg.spanCols <= 2;
                              const visuals = resolveCalendarBarVisuals(
                                task,
                                attributeOptions,
                                isDarkmode
                              );
                              const tooltipPriorityTag = showAsanaTooltip
                                ? resolveAttributeTag(
                                    "priority",
                                    task.priority,
                                    attributeOptions
                                  )
                                : null;
                              const tooltipCategoryTag = showAsanaTooltip
                                ? resolveAttributeTag(
                                    "category",
                                    task.category,
                                    attributeOptions
                                  )
                                : null;
                              const taskTimeInfo = resolveTaskTimeInfo(task);
                              const tooltipDateLabel = (() => {
                                if (!showAsanaTooltip) return "";
                                const parsedDue = parseDDMMYYYYToDate(
                                  task.dueDate
                                );
                                const dueTxt = parsedDue
                                  ? `${parsedDue.getDate()} ${MONTH_SHORT_NAMES[parsedDue.getMonth()]}`
                                  : task.dueDate || "No due date";
                                const parsedStart =
                                  typeof task.taskStartDate === "string" &&
                                  task.taskStartDate.trim()
                                    ? parseDDMMYYYYToDate(task.taskStartDate)
                                    : null;
                                const timeSuffix = taskTimeInfo
                                  ? ` · ${taskTimeInfo.label}`
                                  : "";
                                if (
                                  parsedStart &&
                                  parsedDue &&
                                  parsedStart.getTime() < parsedDue.getTime()
                                ) {
                                  return `${parsedStart.getDate()} ${MONTH_SHORT_NAMES[parsedStart.getMonth()]} – ${dueTxt}${timeSuffix}`;
                                }
                                return `Due ${dueTxt}${timeSuffix}`;
                              })();
                              const assigneeName = (
                                task.CreatedUser?.CreatedUserName ?? ""
                              ).trim();
                              const assigneeInitials =
                                getUserInitials(assigneeName);
                              const leftPercent =
                                `${(seg.startCol / 7) * 100}%` as `${number}%`;
                              const widthPercent =
                                `${(seg.spanCols / 7) * 100}%` as `${number}%`;
                              const pillPad = isMobile ? 1.5 : 4;
                              const pillRadius = isMobile ? 4 : 6;
                              const segOriginDateStr =
                                weekRow[seg.startCol]?.dateStr ??
                                selectedCalendarDateStr;
                              const webHoverHandlers =
                                Platform.OS === "web"
                                  ? ({
                                      onMouseEnter: () => {
                                        if (dragStateRef.current) return;
                                        setHoveredTaskKey(task.key);
                                        setHoveredSegmentId(segId);
                                      },
                                      onMouseLeave: () => {
                                        setHoveredTaskKey((prev) =>
                                          prev === task.key ? null : prev
                                        );
                                        setHoveredSegmentId((prev) =>
                                          prev === segId ? null : prev
                                        );
                                        setHoveredCheckTaskKey((prev) =>
                                          prev === task.key ? null : prev
                                        );
                                      },
                                      onMouseDown: (e: any) => {
                                        if (
                                          !onUpdateTaskFields ||
                                          e.button !== 0 ||
                                          typeof window === "undefined"
                                        ) {
                                          return;
                                        }
                                        e.stopPropagation?.();
                                        cancelWebHoldTimer();
                                        const startX = e.clientX;
                                        const startY = e.clientY;
                                        const barRect =
                                          typeof e.currentTarget
                                            ?.getBoundingClientRect ===
                                          "function"
                                            ? e.currentTarget.getBoundingClientRect()
                                            : null;
                                        const measuredWidth = barRect
                                          ? Math.min(
                                              Math.max(barRect.width, 130),
                                              260
                                            )
                                          : 170;

                                        const onEarlyMove = (
                                          me: MouseEvent
                                        ) => {
                                          if (
                                            Math.hypot(
                                              me.clientX - startX,
                                              me.clientY - startY
                                            ) > 8
                                          ) {
                                            cancelWebHoldTimer();
                                          }
                                        };
                                        const onEarlyUp = () => {
                                          cancelWebHoldTimer();
                                        };

                                        window.addEventListener(
                                          "mousemove",
                                          onEarlyMove
                                        );
                                        window.addEventListener(
                                          "mouseup",
                                          onEarlyUp
                                        );
                                        webHoldCleanupRef.current = () => {
                                          window.removeEventListener(
                                            "mousemove",
                                            onEarlyMove
                                          );
                                          window.removeEventListener(
                                            "mouseup",
                                            onEarlyUp
                                          );
                                        };

                                        webLongPressTimerRef.current =
                                          setTimeout(() => {
                                            cancelWebHoldTimer();
                                            measureCalendarCells();
                                            startCalendarDragSession(
                                              task,
                                              visuals,
                                              segOriginDateStr,
                                              startX,
                                              startY,
                                              measuredWidth
                                            );
                                          }, LONG_PRESS_DRAG_MS);
                                      },
                                    } as any)
                                  : {};

                              return (
                                <View
                                  key={`seg-${weekIndex}-${task.key}`}
                                  style={[
                                    styles.calendarSpanSlot,
                                    {
                                      zIndex: isHovered ? 40 : 1,
                                      left: leftPercent,
                                      width: widthPercent,
                                      paddingLeft: seg.continuesFromPrevWeek
                                        ? 0
                                        : pillPad,
                                      paddingRight: seg.continuesToNextWeek
                                        ? 0
                                        : pillPad,
                                    },
                                  ]}
                                >
                                  {showAsanaTooltip ? (
                                    <View
                                      pointerEvents="none"
                                      style={[
                                        styles.asanaCalendarTooltip,
                                        showTooltipBelow
                                          ? { top: SPAN_LANE_HEIGHT + 6 }
                                          : { bottom: SPAN_LANE_HEIGHT + 6 },
                                        alignTooltipRight
                                          ? { right: pillPad }
                                          : { left: pillPad },
                                        {
                                          backgroundColor: isDarkmode
                                            ? "#1E222B"
                                            : "#FFFFFF",
                                          borderColor: isDarkmode
                                            ? "#3B4252"
                                            : "#E2E8F0",
                                        },
                                      ]}
                                    >
                                      <NativeText
                                        numberOfLines={2}
                                        style={{
                                          color: fieldText,
                                          fontSize: 12.5,
                                          fontWeight: "700",
                                          lineHeight: 16,
                                        }}
                                      >
                                        {task.taskTitle || "Untitled"}
                                      </NativeText>
                                      <View style={styles.asanaTooltipMetaRow}>
                                        <NativeText
                                          style={{
                                            color: mutedText,
                                            fontSize: 11,
                                            fontWeight: "500",
                                          }}
                                        >
                                          {task.status || "To Do"} ·{" "}
                                          {tooltipDateLabel}
                                        </NativeText>
                                      </View>
                                      {tooltipPriorityTag ||
                                      tooltipCategoryTag ? (
                                        <View
                                          style={styles.asanaTooltipTagsRow}
                                        >
                                          {tooltipPriorityTag ? (
                                            <View
                                              style={[
                                                styles.asanaTooltipTagPill,
                                                {
                                                  backgroundColor:
                                                    tooltipPriorityTag.bg,
                                                },
                                              ]}
                                            >
                                              <NativeText
                                                style={{
                                                  color:
                                                    tooltipPriorityTag.text,
                                                  fontSize: 10,
                                                  fontWeight: "700",
                                                }}
                                              >
                                                {tooltipPriorityTag.label}
                                              </NativeText>
                                            </View>
                                          ) : null}
                                          {tooltipCategoryTag ? (
                                            <View
                                              style={[
                                                styles.asanaTooltipTagPill,
                                                {
                                                  backgroundColor:
                                                    tooltipCategoryTag.bg,
                                                },
                                              ]}
                                            >
                                              <NativeText
                                                style={{
                                                  color:
                                                    tooltipCategoryTag.text,
                                                  fontSize: 10,
                                                  fontWeight: "700",
                                                }}
                                              >
                                                {tooltipCategoryTag.label}
                                              </NativeText>
                                            </View>
                                          ) : null}
                                        </View>
                                      ) : null}
                                    </View>
                                  ) : null}

                                  <View
                                    {...webHoverHandlers}
                                    style={[
                                      styles.calendarSpanBar,
                                      isMobile && {
                                        paddingHorizontal: 3.5,
                                        gap: 2,
                                        shadowOpacity: 0,
                                        elevation: 0,
                                      },
                                      {
                                        backgroundColor: visuals.bg,
                                        borderColor: isThisTaskDragging
                                          ? "#E75246"
                                          : visuals.borderColor,
                                        borderWidth: isThisTaskDragging
                                          ? 1.5
                                          : visuals.isColored
                                          ? 0
                                          : 1,
                                        borderStyle: isThisTaskDragging
                                          ? "dashed"
                                          : "solid",
                                        opacity: isThisTaskDragging
                                          ? 0.32
                                          : isDone
                                          ? isHovered
                                            ? 0.92
                                            : 0.56
                                          : 1,
                                        borderTopLeftRadius:
                                          seg.continuesFromPrevWeek
                                            ? 0
                                            : pillRadius,
                                        borderBottomLeftRadius:
                                          seg.continuesFromPrevWeek
                                            ? 0
                                            : pillRadius,
                                        borderTopRightRadius:
                                          seg.continuesToNextWeek
                                            ? 0
                                            : pillRadius,
                                        borderBottomRightRadius:
                                          seg.continuesToNextWeek
                                            ? 0
                                            : pillRadius,
                                      },
                                      !isThisTaskDragging
                                        ? getTaskPopLiftStyle(
                                            isHovered,
                                            "calendarBar",
                                            isDarkmode
                                          )
                                        : null,
                                    ]}
                                  >
                                  {/* Desktop Assignee Initials Circle */}
                                  {!isMobile &&
                                  !seg.continuesFromPrevWeek &&
                                  assigneeInitials ? (
                                    <View style={styles.calendarSpanAvatar}>
                                      <NativeText
                                        style={styles.calendarSpanAvatarText}
                                      >
                                        {assigneeInitials}
                                      </NativeText>
                                    </View>
                                  ) : null}

                                  {/* Desktop Interactive Status Check Toggle (Asana inline hover check) */}
                                  {!isMobile ? (
                                    <Pressable
                                      accessibilityLabel={
                                        isDone
                                          ? "Mark incomplete"
                                          : "Mark complete"
                                      }
                                      {...(Platform.OS === "web"
                                        ? ({
                                            onMouseDown: (e: any) =>
                                              e.stopPropagation?.(),
                                            onMouseEnter: () =>
                                              setHoveredCheckTaskKey(task.key),
                                            onMouseLeave: () =>
                                              setHoveredCheckTaskKey((prev) =>
                                                prev === task.key ? null : prev
                                              ),
                                          } as any)
                                        : {})}
                                      disabled={!canEditTasks}
                                      onPress={() => {
                                        clearPendingCellDoubleClick();
                                        void onToggleStatus(
                                          task,
                                          isDone ? "To Do" : "Completed"
                                        );
                                      }}
                                      style={[
                                        styles.calendarSpanStatusBtn,
                                        {
                                          borderColor: isDone
                                            ? "transparent"
                                            : isCheckHovered
                                            ? "#2E9E5B"
                                            : isInProgress
                                            ? "#3178C6"
                                            : visuals.isColored
                                            ? "rgba(0, 0, 0, 0.35)"
                                            : mutedText,
                                          backgroundColor: isCheckHovered
                                            ? "rgba(46, 158, 91, 0.2)"
                                            : isInProgress
                                            ? "rgba(49, 120, 198, 0.22)"
                                            : "transparent",
                                        },
                                      ]}
                                    >
                                      {isDone ? (
                                        <Ionicons
                                          name="checkmark"
                                          size={13}
                                          color={visuals.textColor}
                                        />
                                      ) : isCheckHovered ? (
                                        <Ionicons
                                          name="checkmark"
                                          size={11}
                                          color="#2E9E5B"
                                        />
                                      ) : isInProgress ? (
                                        <View
                                          style={styles.calendarSpanProgressDot}
                                        />
                                      ) : null}
                                    </Pressable>
                                  ) : null}

                                  {/* Clickable Task Title + Long-Press Drag on Mobile + Desktop Mini Dots */}
                                  <Pressable
                                    delayLongPress={LONG_PRESS_DRAG_MS}
                                    onLongPress={(e) => {
                                      if (
                                        Platform.OS === "web" ||
                                        !onUpdateTaskFields
                                      ) {
                                        return;
                                      }
                                      const px = e.nativeEvent?.pageX ?? 0;
                                      const py = e.nativeEvent?.pageY ?? 0;
                                      suppressClickUntilRef.current =
                                        Date.now() + 400;
                                      measureCalendarCells();
                                      startCalendarDragSession(
                                        task,
                                        visuals,
                                        segOriginDateStr,
                                        px,
                                        py,
                                        isMobile ? 150 : 185
                                      );
                                    }}
                                    onPressIn={() => {
                                      setPressedTaskKey(task.key);
                                      if (
                                        Platform.OS !== "web" &&
                                        onUpdateTaskFields
                                      ) {
                                        measureCalendarCells();
                                      }
                                    }}
                                    onPressOut={() =>
                                      setPressedTaskKey((prev) =>
                                        prev === task.key ? null : prev
                                      )
                                    }
                                    onPress={() => {
                                      if (
                                        dragStateRef.current ||
                                        Date.now() <
                                          suppressClickUntilRef.current
                                      ) {
                                        return;
                                      }
                                      clearPendingCellDoubleClick();
                                      onOpenDetail(task);
                                    }}
                                    style={styles.calendarSpanContentBtn}
                                  >
                                    {!isMobile &&
                                    !seg.continuesFromPrevWeek &&
                                    taskTimeInfo ? (
                                      <NativeText
                                        style={{
                                          color: visuals.textColor,
                                          fontSize: 10.5,
                                          fontWeight: "800",
                                          opacity: 0.85,
                                          flexShrink: 0,
                                        }}
                                      >
                                        {taskTimeInfo.label}
                                      </NativeText>
                                    ) : null}

                                    <NativeText
                                      numberOfLines={1}
                                      ellipsizeMode={isMobile ? "clip" : "tail"}
                                      style={{
                                        flex: 1,
                                        minWidth: 0,
                                        color: visuals.textColor,
                                        fontSize: isMobile ? 10 : 11.5,
                                        fontWeight: "600",
                                        textDecorationLine: isDone
                                          ? "line-through"
                                          : "none",
                                      }}
                                    >
                                      {task.taskTitle || "Untitled"}
                                    </NativeText>

                                    {!seg.continuesToNextWeek &&
                                    visuals.miniDots.length > 0 &&
                                    !isMobile &&
                                    (seg.spanCols > 1 || !isSplitPaneOpen) ? (
                                      <View style={styles.calendarSpanDotsRow}>
                                        {visuals.miniDots.map((dotBg, dIdx) => (
                                          <View
                                            key={`dot-${task.key}-${dIdx}`}
                                            style={[
                                              styles.calendarSpanMiniDot,
                                              { backgroundColor: dotBg },
                                            ]}
                                          />
                                        ))}
                                      </View>
                                    ) : null}
                                  </Pressable>
                                </View>
                              </View>
                            );
                          })}
                        </View>
                      );
                    })}

                      {/* Crisp Blue Insertion Line for Same-Day Up/Down Reorder */}
                      {(() => {
                        if (
                          !dragState ||
                          !dragState.reorderDateStr ||
                          dragState.reorderIndicatorTop === null
                        ) {
                          return null;
                        }
                        const reorderColIdx = weekRow.findIndex(
                          (c) => c.dateStr === dragState.reorderDateStr
                        );
                        if (reorderColIdx === -1) return null;
                        return (
                          <View
                            pointerEvents="none"
                            style={[
                              styles.calendarReorderLineWrap,
                              {
                                left: `${(reorderColIdx / 7) * 100}%` as `${number}%`,
                                width: `${100 / 7}%` as `${number}%`,
                                top:
                                  dragState.reorderIndicatorTop -
                                  overlayTopOffset,
                              },
                            ]}
                          >
                            <View style={styles.calendarReorderLineDot} />
                            <View style={styles.calendarReorderLineBar} />
                            <View style={styles.calendarReorderLineDot} />
                          </View>
                        );
                      })()}
                    </View>
                  ) : null}
                </View>
              );
            })}
            </View>
          </Animated.View>
        </ScrollView>

        {/* Selected Date Details & Per-Task Calendar Sync Footer */}
        <View
          style={[
            styles.calendarSelectedFooter,
            {
              backgroundColor: isMobile
                ? themeColors.pageBackground
                : subtleSurface,
              borderTopColor: borderColor,
            },
          ]}
        >
          <View style={styles.calendarSelectedHeaderRow}>
            <NativeText
              style={{ color: fieldText, fontSize: 13.5, fontWeight: "700" }}
            >
              {isMobile
                ? `${selectedCalendarDateStr} · ${selectedDayTasks.length} ${
                    selectedDayTasks.length === 1 ? "task" : "tasks"
                  }`
                : `🗓 Selected Date: ${selectedCalendarDateStr} (${
                    selectedDayTasks.length
                  } ${selectedDayTasks.length === 1 ? "task" : "tasks"})`}
            </NativeText>

            {canEditTasks ? (
              <Pressable
                onPress={() => onNavigateAdd(selectedCalendarDateStr)}
                style={styles.calendarFooterAddBtn}
              >
                <NativeText
                  style={{ color: "#FFF", fontSize: 12, fontWeight: "600" }}
                >
                  {isMobile ? "+ Add" : `+ Add Task on ${selectedCalendarDateStr}`}
                </NativeText>
              </Pressable>
            ) : null}
          </View>

          {selectedDayTasks.map((task) => {
            const isTaskDone = task.status === "Completed";
            const isFooterActive = activeFooterTaskKey === task.key;
            const footerHoverProps =
              Platform.OS === "web"
                ? ({
                    onMouseEnter: () => setActiveFooterTaskKey(task.key),
                    onMouseLeave: () =>
                      setActiveFooterTaskKey((prev) =>
                        prev === task.key ? null : prev
                      ),
                  } as any)
                : {};
            return (
              <View
                key={`footer-${task.key}`}
                {...footerHoverProps}
                style={[
                  styles.calendarFooterTaskRow,
                  {
                    backgroundColor: cardSurface,
                    borderColor: borderColor,
                    zIndex: isFooterActive ? 20 : 1,
                  },
                  getTaskPopLiftStyle(
                    isFooterActive,
                    "calendarFooter",
                    isDarkmode
                  ),
                ]}
              >
                <Pressable
                  disabled={!canEditTasks}
                  accessibilityLabel={
                    isTaskDone ? "Mark incomplete" : "Mark complete"
                  }
                  hitSlop={6}
                  onPress={() =>
                    void onToggleStatus(
                      task,
                      isTaskDone ? "To Do" : "Completed"
                    )
                  }
                  style={{
                    paddingRight: 2,
                    opacity: canEditTasks ? 1 : 0.55,
                  }}
                >
                  <Ionicons
                    name={
                      isTaskDone ? "checkmark-circle" : "ellipse-outline"
                    }
                    size={20}
                    color={isTaskDone ? "#2E9E5B" : mutedText}
                  />
                </Pressable>

                <Pressable
                  style={{ flex: 1 }}
                  onPressIn={() => setActiveFooterTaskKey(task.key)}
                  onPressOut={() =>
                    setActiveFooterTaskKey((prev) =>
                      prev === task.key ? null : prev
                    )
                  }
                  onPress={() => onOpenDetail(task)}
                >
                  <NativeText
                    style={{
                      color: isTaskDone ? mutedText : fieldText,
                      fontSize: 13,
                      fontWeight: "600",
                      textDecorationLine: isTaskDone ? "line-through" : "none",
                    }}
                  >
                    {task.taskTitle || "Untitled task"}
                  </NativeText>
                  <NativeText style={{ color: mutedText, fontSize: 11 }}>
                    {formatFooterRangeLabel(task)
                      ? `${formatFooterRangeLabel(task)} • `
                      : ""}
                    {task.status || "To Do"} • {task.category || "General"} •{" "}
                    {task.priority || "Low"} •{" "}
                    {task.reminderTime && task.reminderTime !== "-"
                      ? `Remind ${task.reminderTime}`
                      : "09:00"}{" "}
                    • {task.estimatedMinutes ?? 60}m
                  </NativeText>
                </Pressable>

                <Pressable
                  onPress={() =>
                    void onSyncCalendar(
                      task,
                      selectedCalendarDateStr,
                      calendarCursorDate
                    )
                  }
                  style={[
                    styles.syncSingleTaskBtn,
                    {
                      borderColor: borderColor,
                      backgroundColor: subtleSurface,
                    },
                  ]}
                >
                  <Ionicons
                    name="calendar-outline"
                    size={13}
                    color="#E75246"
                    style={{ marginRight: isMobile ? 0 : 4 }}
                  />
                  {!isMobile ? (
                    <NativeText
                      style={{
                        color: "#E75246",
                        fontSize: 11,
                        fontWeight: "600",
                      }}
                    >
                      Sync Event
                    </NativeText>
                  ) : null}
                </Pressable>
              </View>
            );
          })}
        </View>
      </View>
    </ScrollView>

      {/* Floating Ghost Bar during Long-Press Drag & Drop (Animated for 60fps zero-rerender tracking) */}
      {dragState ? (
        <Animated.View
          pointerEvents="none"
          style={[
            styles.calendarDragGhostBar,
            Platform.OS === "web"
              ? ({
                  position: "fixed",
                  left: 0,
                  top: 0,
                } as any)
              : {
                  position: "absolute",
                  left: 0,
                  top: 0,
                },
            {
              width: dragState.pillWidth,
              backgroundColor: dragState.bg,
              borderColor: "#E75246",
              transform: [
                { translateX: ghostX },
                { translateY: ghostY },
                { scale: 1.04 },
              ],
            },
          ]}
        >
          <Ionicons
            name="move-outline"
            size={13}
            color={dragState.textColor}
            style={{ marginRight: 4 }}
          />
          <NativeText
            numberOfLines={1}
            style={{
              flex: 1,
              color: dragState.textColor,
              fontSize: 11.5,
              fontWeight: "700",
            }}
          >
            {dragState.task.taskTitle || "Untitled"}
          </NativeText>
          {dragPreviewBounds ? (
            <View style={styles.calendarDragGhostDateBadge}>
              <NativeText style={styles.calendarDragGhostDateText}>
                {dragPreviewBounds.label}
              </NativeText>
            </View>
          ) : null}
        </Animated.View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  calendarPageContent: {
    padding: 16,
    paddingBottom: 96,
  },
  calendarBoardContainer: {
    borderRadius: 12,
    borderWidth: 1,
    overflow: "visible",
  },
  calendarTopBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    flexWrap: "wrap",
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderBottomWidth: 1,
    gap: 10,
    position: "relative",
  },
  calendarLeftControls: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 8,
  },
  calendarDropdownBtn: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 6,
    borderWidth: 1,
  },
  monthPickerPopover: {
    position: "absolute",
    top: 38,
    left: 0,
    width: 228,
    borderRadius: 10,
    borderWidth: 1,
    padding: 10,
    zIndex: 7000,
    elevation: 18,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.2,
    shadowRadius: 12,
  },
  monthPickerYearRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingBottom: 8,
    marginBottom: 8,
    borderBottomWidth: 1,
  },
  monthPickerYearNavBtn: {
    padding: 4,
    borderRadius: 5,
  },
  monthPickerGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
  },
  monthPickerCell: {
    width: "30.8%",
    paddingVertical: 8,
    borderRadius: 6,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 3,
  },
  monthTaskDot: {
    width: 4,
    height: 4,
    borderRadius: 2,
  },
  viewModeListPopover: {
    position: "absolute",
    top: 38,
    left: 0,
    width: 136,
    borderRadius: 10,
    borderWidth: 1,
    paddingVertical: 5,
    zIndex: 7000,
    elevation: 18,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.2,
    shadowRadius: 12,
  },
  viewModeListRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  calendarNavSegment: {
    flexDirection: "row",
    alignItems: "center",
    borderRadius: 6,
    borderWidth: 1,
    overflow: "hidden",
  },
  calendarNavArrowBtn: {
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRightWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  calendarTodayBtn: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRightWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  syncCalendarBtn: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 6,
    borderWidth: 1,
  },
  calendarJumpBar: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderBottomWidth: 1,
  },
  monthJumpChip: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
    borderWidth: 1,
  },
  calendarGridTable: {
    minWidth: 750,
    width: "100%",
  },
  calendarWeekRow: {
    flexDirection: "row",
    borderBottomWidth: 1,
    minHeight: 132,
    position: "relative",
  },
  calendarDayCell: {
    flex: 1,
    minWidth: 107,
    borderRightWidth: 1,
    padding: 8,
    justifyContent: "space-between",
  },
  calendarCellHeader: {
    alignItems: "center",
    marginBottom: 6,
  },
  calendarDayBadge: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 10,
  },
  calendarCellTasksList: {
    flex: 1,
    gap: 6,
  },
  calendarWeekSpanOverlay: {
    position: "absolute",
    left: 0,
    right: 0,
    zIndex: 12,
  },
  calendarSpanLaneRow: {
    height: SPAN_LANE_HEIGHT,
    marginBottom: SPAN_LANE_GAP,
    position: "relative",
    width: "100%",
  },
  calendarSpanSlot: {
    position: "absolute",
    top: 0,
    bottom: 0,
  },
  calendarSpanBar: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 6,
    gap: 5,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.1,
    shadowRadius: 2,
    elevation: 2,
  },
  calendarSpanAvatar: {
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: "#F5A3F7",
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  calendarSpanAvatarText: {
    color: "#1E1F21",
    fontSize: 8.5,
    fontWeight: "800",
  },
  calendarSpanStatusBtn: {
    width: 15,
    height: 15,
    borderRadius: 7.5,
    borderWidth: 1.4,
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  calendarSpanProgressDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: "#E75246",
  },
  calendarSpanContentBtn: {
    flex: 1,
    minWidth: 0,
    height: "100%",
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  calendarSpanDotsRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    flexShrink: 0,
  },
  calendarSpanMiniDot: {
    width: 9,
    height: 9,
    borderRadius: 2.5,
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.75)",
  },
  calendarDraftCard: {
    borderRadius: 6,
    borderWidth: 1.5,
    borderColor: "#E75246",
    paddingHorizontal: 7,
    paddingVertical: 6,
  },
  calendarCellAddBtn: {
    alignSelf: "flex-start",
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 6,
    borderWidth: 1,
    marginTop: 6,
  },
  calendarSelectedFooter: {
    padding: 14,
    borderTopWidth: 1,
    gap: 8,
  },
  calendarSelectedHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    flexWrap: "wrap",
    gap: 8,
  },
  calendarFooterAddBtn: {
    backgroundColor: "#E75246",
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 6,
  },
  calendarFooterTaskRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    padding: 10,
    borderRadius: 8,
    borderWidth: 1,
    gap: 10,
  },
  syncSingleTaskBtn: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 6,
    borderWidth: 1,
  },
  mobileCalendarMonthTrigger: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 4,
  },
  mobileCalendarSyncIconBtn: {
    width: 32,
    height: 31,
    borderRadius: 6,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  mobilePinnedWeekdayRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 6,
    borderBottomWidth: 1,
  },
  mobileCalendarDayCircle: {
    width: 28,
    height: 28,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: "transparent",
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
  },
  asanaCalendarTooltip: {
    position: "absolute",
    minWidth: 190,
    maxWidth: 260,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 8,
    borderWidth: 1,
    zIndex: 9999,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.24,
    shadowRadius: 12,
    elevation: 12,
  },
  asanaTooltipMetaRow: {
    flexDirection: "row",
    alignItems: "center",
    marginTop: 4,
  },
  asanaTooltipTagsRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 5,
    marginTop: 6,
  },
  asanaTooltipTagPill: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  calendarDragGhostBar: {
    flexDirection: "row",
    alignItems: "center",
    height: 30,
    paddingHorizontal: 8,
    borderRadius: 7,
    borderWidth: 1.5,
    zIndex: 99999,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.38,
    shadowRadius: 18,
    elevation: 16,
  },
  calendarDragGhostDateBadge: {
    marginLeft: 6,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
    backgroundColor: "rgba(17, 19, 24, 0.85)",
  },
  calendarDragGhostDateText: {
    color: "#FFFFFF",
    fontSize: 10,
    fontWeight: "700",
  },
  calendarReorderLineWrap: {
    position: "absolute",
    paddingHorizontal: 4,
    flexDirection: "row",
    alignItems: "center",
    zIndex: 99,
  },
  calendarReorderLineDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: "#E75246",
  },
  calendarReorderLineBar: {
    flex: 1,
    height: 2.5,
    backgroundColor: "#E75246",
  },
});
