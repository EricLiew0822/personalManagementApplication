import React, { useState, useMemo, useEffect, useRef } from "react";
import { useCollapseOnScroll } from "../../../components/navBarCollapse";
import {
  View,
  Pressable,
  StyleSheet,
  ScrollView,
  Platform,
  Text as NativeText,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import type { TaskAddPrefill } from "../types/taskTypes";
import {
  TaskItem,
  TaskThemeColors,
  DAILY_FREE_CAPACITY_MINS,
  MONTH_SHORT_NAMES,
  MONTH_FULL_NAMES,
  formatDateToDDMMYYYY,
  parseDDMMYYYYToDate,
  parseDueDateTimestamp,
} from "./TaskListView";
import {
  AttributeOptionsMap,
  BoardFilterState,
  loadSavedAttributeOptions,
} from "./TaskBoardView";
import { useResponsiveLayout } from "../hooks/responsiveLayout";
import {
  PriorityInsight,
  compareTasksByPriorityScore,
} from "../engines/taskIntelligence";

type TimelineDayCol = {
  dateObj: Date;
  day: number;
  month: number;
  year: number;
  dateStr: string;
  isWeekend: boolean;
  isToday: boolean;
  startOfDayMs: number;
};

// Assignment 2 Formula: Dynamic Multi-Variable Priority Score S_i(t)
export function computePriorityScore(task: TaskItem): number {
  const now = Date.now();
  const dueTs = parseDueDateTimestamp(task.dueDate);
  const estMins =
    task.estimatedMinutes && task.estimatedMinutes > 0
      ? task.estimatedMinutes
      : 60;
  const slackHours = Math.max(
    0,
    (dueTs - now - estMins * 60000) / (1000 * 60 * 60)
  );

  const urgencyTerm = Math.exp(-0.03 * slackHours);
  const durationRatio = Math.min(1, estMins / DAILY_FREE_CAPACITY_MINS);
  const progressRatio = Math.min(
    1,
    Math.max(0, (task.progressPercent ?? 0) / 100)
  );
  const workloadTerm = 1 - progressRatio;
  const priorityWeight =
    task.priority === "Urgent"
      ? 1.0
      : task.priority === "High"
      ? 0.75
      : task.priority === "Medium"
      ? 0.5
      : 0.25;

  const score =
    0.35 * urgencyTerm +
    0.2 * durationRatio +
    0.2 * workloadTerm +
    0.25 * priorityWeight;

  return Math.min(0.99, Math.max(0.05, Number(score.toFixed(2))));
}

function buildTimelineDays(
  centerDate: Date,
  totalDays = 24
): {
  days: TimelineDayCol[];
  monthGroups: { label: string; count: number; key: string }[];
} {
  const todayStr = formatDateToDDMMYYYY(new Date());
  const startDate = new Date(
    centerDate.getFullYear(),
    centerDate.getMonth(),
    centerDate.getDate() - 14,
    0,
    0,
    0,
    0
  );

  const days: TimelineDayCol[] = [];
  const monthGroups: { label: string; count: number; key: string }[] = [];

  for (let i = 0; i < totalDays; i++) {
    const d = new Date(
      startDate.getFullYear(),
      startDate.getMonth(),
      startDate.getDate() + i,
      0,
      0,
      0,
      0
    );
    const dateStr = formatDateToDDMMYYYY(d);
    const dow = d.getDay();
    const monthName = MONTH_FULL_NAMES[d.getMonth()];
    const monthKey = `${d.getMonth()}-${d.getFullYear()}`;

    days.push({
      dateObj: d,
      day: d.getDate(),
      month: d.getMonth(),
      year: d.getFullYear(),
      dateStr,
      isWeekend: dow === 0 || dow === 6,
      isToday: dateStr === todayStr,
      startOfDayMs: d.getTime(),
    });

    const lastGroup = monthGroups[monthGroups.length - 1];
    if (lastGroup && lastGroup.key === monthKey) {
      lastGroup.count += 1;
    } else {
      monthGroups.push({
        label: monthName,
        count: 1,
        key: monthKey,
      });
    }
  }

  return { days, monthGroups };
}

function getUserInitials(name?: string): string {
  const trimmed = (name ?? "").trim();
  if (!trimmed) return "SL";
  const parts = trimmed.split(/\s+/);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
  }
  return trimmed.slice(0, 2).toUpperCase();
}

function getAsanaBarColor(priority?: string, status?: string): string {
  if (status === "Completed") return "#F2A399";
  if (priority === "Urgent") return "#F28B82";
  if (priority === "High") return "#F8BD49";
  if (priority === "Medium") return "#F0883E";
  return "#F8BD49";
}

type TimelineSortOption =
  | "none"
  | "priorityScore"
  | "startDate"
  | "dueDate"
  | "assignee";

const TIMELINE_SORT_MENU_ITEMS: {
  label: string;
  value: TimelineSortOption;
}[] = [
  { label: "None", value: "none" },
  { label: "Smart priority", value: "priorityScore" },
  { label: "Start date", value: "startDate" },
  { label: "Due date", value: "dueDate" },
  { label: "Assignee", value: "assignee" },
];

export type TaskTimelineViewProps = {
  taskArray: TaskItem[];
  themeColors: TaskThemeColors;
  isSplitPaneOpen?: boolean;
  isFullScreen?: boolean;
  canEditTasks?: boolean;
  priorityScoreMap?: Record<string, PriorityInsight>;
  onOpenSmartScheduler?: (taskKey?: string) => void;
  onToggleFullScreen?: () => void;
  onToggleStatus: (item: TaskItem, nextStatus: string) => Promise<void>;
  onOpenDetail: (item: TaskItem) => void;
  onOpenEdit?: (item: TaskItem) => void;
  onNavigateAdd: (prefill?: string | TaskAddPrefill) => void;
};

export default function TaskTimelineView({
  taskArray,
  themeColors,
  isSplitPaneOpen = false,
  isFullScreen = false,
  canEditTasks = true,
  priorityScoreMap,
  onOpenSmartScheduler,
  onToggleFullScreen,
  onToggleStatus,
  onOpenDetail,
  onNavigateAdd,
}: TaskTimelineViewProps) {
  // Safari-style bar: collapse on scroll down, expand on scroll up
  const onBarScroll = useCollapseOnScroll();
  const {
    isDarkmode,
    cardSurface,
    subtleSurface,
    borderColor,
    fieldText,
    mutedText,
  } = themeColors;

  const {
    width: windowWidth,
    height: windowHeight,
    isMobile,
    mobileWithControlsClearance,
  } = useResponsiveLayout();
  const isPhone = isMobile;
  const effectiveWidth =
    isSplitPaneOpen && !isPhone ? Math.round(windowWidth * 0.5) : windowWidth;
  const isCompact = isPhone || effectiveWidth < 680;
  const leftColWidth = isPhone ? 96 : isCompact ? 112 : 150;
  const isEdgeToEdge = isPhone || isFullScreen;

  const [timelineCursorDate, setTimelineCursorDate] = useState<Date>(
    () => new Date()
  );
  const [timelineDayWidth, setTimelineDayWidth] = useState<number>(() =>
    windowWidth < 640 ? 38 : 46
  );
  const [selectedDateStr, setSelectedDateStr] = useState<string | null>(null);
  const [collapsedSwimlanes, setCollapsedSwimlanes] = useState<
    Record<string, boolean>
  >({});
  const [timelineFilter, setTimelineFilter] = useState<BoardFilterState>({
    kind: "all",
  });
  const [showFilterMenu, setShowFilterMenu] = useState<boolean>(false);
  const [attributeOptions, setAttributeOptions] = useState<AttributeOptionsMap>(
    () => loadSavedAttributeOptions()
  );
  const [timelineSortMode, setTimelineSortMode] =
    useState<TimelineSortOption>("none");
  const [showSortMenu, setShowSortMenu] = useState<boolean>(false);

  const lastDateTapKeyRef = useRef<string | null>(null);
  const doubleTapTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearPendingDoubleTap = () => {
    lastDateTapKeyRef.current = null;
    if (doubleTapTimerRef.current) {
      clearTimeout(doubleTapTimerRef.current);
      doubleTapTimerRef.current = null;
    }
  };

  useEffect(() => {
    return () => clearPendingDoubleTap();
  }, []);

  useEffect(() => {
    if (Platform.OS !== "web" || typeof window === "undefined") return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (showFilterMenu || showSortMenu) {
          setShowFilterMenu(false);
          setShowSortMenu(false);
        } else if (isFullScreen && onToggleFullScreen) {
          onToggleFullScreen();
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [showFilterMenu, showSortMenu, isFullScreen, onToggleFullScreen]);

  const stopWebEventPropagation = (e: any) => {
    if (Platform.OS === "web" && e && typeof e.stopPropagation === "function") {
      e.stopPropagation();
    }
  };

  const handleTimelineDatePress = (dateStr: string, sectionStatus?: string) => {
    const tapKey = `${dateStr}|${sectionStatus || "header"}`;
    setSelectedDateStr(dateStr);

    if (canEditTasks && lastDateTapKeyRef.current === tapKey) {
      clearPendingDoubleTap();
      onNavigateAdd(
        sectionStatus
          ? { dueDate: dateStr, status: sectionStatus }
          : { dueDate: dateStr }
      );
      return;
    }

    clearPendingDoubleTap();
    lastDateTapKeyRef.current = tapKey;
    doubleTapTimerRef.current = setTimeout(() => {
      lastDateTapKeyRef.current = null;
      doubleTapTimerRef.current = null;
    }, 350);
  };

  const toggleSwimlaneCollapse = (sectionKey: string) => {
    setCollapsedSwimlanes((prev) => ({
      ...prev,
      [sectionKey]: !prev[sectionKey],
    }));
  };

  const TOTAL_DAYS = 60;
  const { days, monthGroups } = buildTimelineDays(
    timelineCursorDate,
    TOTAL_DAYS
  );
  const windowStartMs = days[0].startOfDayMs;

  const filteredTasks = useMemo(() => {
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

    return taskArray.filter((t) => {
      if (timelineFilter.kind === "incomplete") return t.status !== "Completed";
      if (timelineFilter.kind === "completed") return t.status === "Completed";
      if (timelineFilter.kind === "dueSoon") {
        if (t.status === "Completed" || !t.dueDate) return false;
        const parsed = parseDDMMYYYYToDate(t.dueDate);
        return Boolean(parsed && parsed.getTime() <= todayStart + 86400000 * 3);
      }
      if (timelineFilter.kind === "priority") {
        return (
          (t.priority ?? "").trim().toLowerCase() ===
          timelineFilter.value.toLowerCase()
        );
      }
      if (timelineFilter.kind === "category") {
        return (
          (t.category ?? "").trim().toLowerCase() ===
          timelineFilter.value.toLowerCase()
        );
      }
      return true;
    });
  }, [taskArray, timelineFilter]);

  const activeFilterButtonLabel = useMemo(() => {
    if (timelineFilter.kind === "all") return "Filter";
    if (timelineFilter.kind === "incomplete") return "Filter: Incomplete";
    if (timelineFilter.kind === "completed") return "Filter: Completed";
    if (timelineFilter.kind === "dueSoon") return "Filter: Due soon";
    return `Filter: ${timelineFilter.value}`;
  }, [timelineFilter]);

  const sortedTasks = useMemo(() => {
    if (timelineSortMode === "none") {
      return filteredTasks;
    }
    return [...filteredTasks].sort((a, b) => {
      if (timelineSortMode === "priorityScore") {
        return compareTasksByPriorityScore(a, b, priorityScoreMap);
      }
      if (timelineSortMode === "startDate") {
        const startA =
          a.startDate && a.startDate > 0
            ? a.startDate
            : parseDueDateTimestamp(a.dueDate);
        const startB =
          b.startDate && b.startDate > 0
            ? b.startDate
            : parseDueDateTimestamp(b.dueDate);
        return startA - startB;
      }
      if (timelineSortMode === "dueDate") {
        return (
          parseDueDateTimestamp(a.dueDate) - parseDueDateTimestamp(b.dueDate)
        );
      }
      if (timelineSortMode === "assignee") {
        const nameA = (a.CreatedUser?.CreatedUserName ?? "").toLowerCase();
        const nameB = (b.CreatedUser?.CreatedUserName ?? "").toLowerCase();
        return nameA.localeCompare(nameB);
      }
      return 0;
    });
  }, [filteredTasks, timelineSortMode, priorityScoreMap]);

  const SWIMLANE_SECTIONS: { label: string; statusValue: string }[] = [
    { label: "To do", statusValue: "To Do" },
    { label: "In progress", statusValue: "In Progress" },
    { label: "Done", statusValue: "Completed" },
  ];

  const weekendBg = isDarkmode ? "#191C23" : "#EFEFEF";
  const gridLineColor = isDarkmode ? "#2D323E" : "#ECEEF2";
  const selectedColBg = isDarkmode
    ? "rgba(231, 82, 70, 0.16)"
    : "rgba(231, 82, 70, 0.08)";
  const minSwimlaneHeight = Math.max(
    90,
    Math.floor((windowHeight - (isFullScreen ? 120 : 240)) / 3)
  );

  return (
    <View style={styles.timelineRootContainer}>
      <ScrollView
        onScroll={onBarScroll}
        scrollEventThrottle={16}
        style={{ flex: 1 }}
        contentContainerStyle={[
          styles.asanaPageContent,
          isEdgeToEdge
            ? {
                padding: 0,
                paddingBottom:
                  isMobile && !isFullScreen ? mobileWithControlsClearance : 0,
              }
            : null,
        ]}
      >
        <View
          {...(Platform.OS === "web"
            ? ({
                onMouseDown: () => {
                  if (showFilterMenu) setShowFilterMenu(false);
                  if (showSortMenu) setShowSortMenu(false);
                },
              } as any)
            : {})}
          style={[
            styles.asanaBoardCard,
            { backgroundColor: cardSurface, borderColor: borderColor },
            isEdgeToEdge ? { borderRadius: 0, borderWidth: 0 } : null,
          ]}
        >
          {/* 1. Asana Top Toolbar: [+ Add task] [< Today >] ... [Days - +] [Filter] [Sort] [Full screen] */}
          <View
            style={[
              styles.asanaTopToolbar,
              isPhone
                ? { paddingHorizontal: 10, paddingVertical: 8, gap: 6 }
                : null,
              {
                borderBottomColor: borderColor,
                zIndex: showFilterMenu || showSortMenu ? 5000 : 20,
              },
            ]}
          >
            <View
              style={[styles.asanaLeftToolbar, isPhone ? { gap: 6 } : null]}
            >
              {canEditTasks ? (
                <Pressable
                  onPress={() =>
                    onNavigateAdd(
                      selectedDateStr ? { dueDate: selectedDateStr } : undefined
                    )
                  }
                  style={[
                    styles.asanaAddTaskBtn,
                    isPhone ? { paddingHorizontal: 9, paddingVertical: 5 } : null,
                    { backgroundColor: cardSurface, borderColor: borderColor },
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
                      fontSize: 12,
                      fontWeight: "600",
                    }}
                  >
                    Add task
                  </NativeText>
                </Pressable>
              ) : null}

              <View style={styles.asanaTodayNavGroup}>
                <Pressable
                  onPress={() =>
                    setTimelineCursorDate(
                      (prev) =>
                        new Date(
                          prev.getFullYear(),
                          prev.getMonth(),
                          prev.getDate() - 7
                        )
                    )
                  }
                  style={styles.asanaIconBtn}
                >
                  <Ionicons name="chevron-back" size={15} color={mutedText} />
                </Pressable>

                <Pressable
                  onPress={() => setTimelineCursorDate(new Date())}
                  style={styles.asanaTodayTextBtn}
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
                  onPress={() =>
                    setTimelineCursorDate(
                      (prev) =>
                        new Date(
                          prev.getFullYear(),
                          prev.getMonth(),
                          prev.getDate() + 7
                        )
                    )
                  }
                  style={styles.asanaIconBtn}
                >
                  <Ionicons
                    name="chevron-forward"
                    size={15}
                    color={mutedText}
                  />
                </Pressable>
              </View>
            </View>

            <View
              style={[styles.asanaRightToolbar, isPhone ? { gap: 4 } : null]}
            >
              <View style={styles.asanaZoomGroup}>
                {!isPhone ? (
                  <NativeText
                    style={{
                      color: mutedText,
                      fontSize: 12,
                      fontWeight: "600",
                      marginRight: 4,
                    }}
                  >
                    Days
                  </NativeText>
                ) : null}
                <Pressable
                  onPress={() =>
                    setTimelineDayWidth((w) => Math.max(28, w - 6))
                  }
                  style={styles.asanaZoomBtn}
                >
                  <Ionicons name="remove" size={14} color={mutedText} />
                </Pressable>
                <Pressable
                  onPress={() =>
                    setTimelineDayWidth((w) => Math.min(74, w + 8))
                  }
                  style={styles.asanaZoomBtn}
                >
                  <Ionicons name="add" size={14} color={mutedText} />
                </Pressable>
              </View>

              <View
                style={[
                  styles.asanaToolbarDivider,
                  { backgroundColor: borderColor },
                ]}
              />

            {/* [≡ Filter] Button + Floating Selectable Filter Popover List */}
            <View
              {...(Platform.OS === "web"
                ? ({ onMouseDown: stopWebEventPropagation } as any)
                : {})}
              style={{ position: "relative", zIndex: showFilterMenu ? 6000 : 5000 }}
            >
              <Pressable
                onPress={() => {
                  setShowSortMenu(false);
                  if (!showFilterMenu) {
                    setAttributeOptions(loadSavedAttributeOptions());
                  }
                  setShowFilterMenu((prev) => !prev);
                }}
                style={[
                  styles.asanaMetaBtn,
                  showFilterMenu
                    ? {
                        backgroundColor: subtleSurface,
                        borderRadius: 6,
                      }
                    : null,
                ]}
              >
                <Ionicons
                  name="filter-outline"
                  size={13}
                  color={
                    timelineFilter.kind !== "all"
                      ? "#E75246"
                      : showFilterMenu
                      ? fieldText
                      : mutedText
                  }
                  style={{ marginRight: 4 }}
                />
                <NativeText
                  style={{
                    color:
                      timelineFilter.kind !== "all"
                        ? "#E75246"
                        : showFilterMenu
                        ? fieldText
                        : mutedText,
                    fontSize: 12,
                    fontWeight: "600",
                  }}
                >
                  {activeFilterButtonLabel}
                </NativeText>
              </Pressable>

              {showFilterMenu ? (
                <View
                  style={[
                    styles.filterDropdownPopover,
                    {
                      width: Math.min(215, Math.max(165, windowWidth - 24)),
                      backgroundColor: cardSurface,
                      borderColor: borderColor,
                    },
                  ]}
                >
                  <ScrollView
                    style={{ maxHeight: 340 }}
                    nestedScrollEnabled
                    showsVerticalScrollIndicator={true}
                  >
                    {(
                      [
                        { label: "All tasks", kind: "all" },
                        { label: "Incomplete tasks", kind: "incomplete" },
                        { label: "Completed tasks", kind: "completed" },
                        { label: "Due soon / Overdue", kind: "dueSoon" },
                      ] as const
                    ).map((opt) => {
                      const isSelected = timelineFilter.kind === opt.kind;
                      return (
                        <Pressable
                          key={opt.kind}
                          onPress={() => {
                            setTimelineFilter({ kind: opt.kind });
                            setShowFilterMenu(false);
                          }}
                          style={styles.sortDropdownRow}
                        >
                          <View style={styles.sortCheckIconCol}>
                            {isSelected ? (
                              <Ionicons
                                name="checkmark"
                                size={15}
                                color="#E75246"
                              />
                            ) : null}
                          </View>
                          <NativeText
                            style={{
                              color: fieldText,
                              fontSize: 13,
                              fontWeight: isSelected ? "600" : "400",
                            }}
                          >
                            {opt.label}
                          </NativeText>
                        </Pressable>
                      );
                    })}

                    {/* Priority Filter Section */}
                    {attributeOptions.priority.length > 0 ? (
                      <>
                        <View
                          style={[
                            styles.filterGroupDivider,
                            { backgroundColor: borderColor },
                          ]}
                        />
                        <NativeText
                          style={[styles.filterGroupLabel, { color: mutedText }]}
                        >
                          PRIORITY
                        </NativeText>
                        {attributeOptions.priority.map((opt) => {
                          const isSelected =
                            timelineFilter.kind === "priority" &&
                            timelineFilter.value.toLowerCase() ===
                              opt.label.toLowerCase();
                          return (
                            <Pressable
                              key={opt.id}
                              onPress={() => {
                                setTimelineFilter({
                                  kind: "priority",
                                  value: opt.label,
                                });
                                setShowFilterMenu(false);
                              }}
                              style={styles.sortDropdownRow}
                            >
                              <View style={styles.sortCheckIconCol}>
                                {isSelected ? (
                                  <Ionicons
                                    name="checkmark"
                                    size={15}
                                    color="#E75246"
                                  />
                                ) : null}
                              </View>
                              <View
                                style={[
                                  styles.filterAttrPill,
                                  { backgroundColor: opt.bg },
                                ]}
                              >
                                <NativeText
                                  style={{
                                    color: opt.text,
                                    fontSize: 11,
                                    fontWeight: "700",
                                  }}
                                >
                                  {opt.label}
                                </NativeText>
                              </View>
                            </Pressable>
                          );
                        })}
                      </>
                    ) : null}

                    {/* Category Filter Section */}
                    {attributeOptions.category.length > 0 ? (
                      <>
                        <View
                          style={[
                            styles.filterGroupDivider,
                            { backgroundColor: borderColor },
                          ]}
                        />
                        <NativeText
                          style={[styles.filterGroupLabel, { color: mutedText }]}
                        >
                          CATEGORY
                        </NativeText>
                        {attributeOptions.category.map((opt) => {
                          const isSelected =
                            timelineFilter.kind === "category" &&
                            timelineFilter.value.toLowerCase() ===
                              opt.label.toLowerCase();
                          return (
                            <Pressable
                              key={opt.id}
                              onPress={() => {
                                setTimelineFilter({
                                  kind: "category",
                                  value: opt.label,
                                });
                                setShowFilterMenu(false);
                              }}
                              style={styles.sortDropdownRow}
                            >
                              <View style={styles.sortCheckIconCol}>
                                {isSelected ? (
                                  <Ionicons
                                    name="checkmark"
                                    size={15}
                                    color="#E75246"
                                  />
                                ) : null}
                              </View>
                              <View
                                style={[
                                  styles.filterAttrPill,
                                  { backgroundColor: opt.bg },
                                ]}
                              >
                                <NativeText
                                  style={{
                                    color: opt.text,
                                    fontSize: 11,
                                    fontWeight: "700",
                                  }}
                                >
                                  {opt.label}
                                </NativeText>
                              </View>
                            </Pressable>
                          );
                        })}
                      </>
                    ) : null}
                  </ScrollView>
                </View>
              ) : null}
            </View>

            {/* [⇅ Sort] Button + Floating Sort Popover Menu ("None", "Start date", "Due date", "Assignee") */}
            <View
              {...(Platform.OS === "web"
                ? ({ onMouseDown: stopWebEventPropagation } as any)
                : {})}
              style={{ position: "relative", zIndex: showSortMenu ? 6000 : 5000 }}
            >
              <Pressable
                onPress={() => {
                  setShowFilterMenu(false);
                  setShowSortMenu((prev) => !prev);
                }}
                style={[
                  styles.asanaMetaBtn,
                  showSortMenu
                    ? {
                        backgroundColor: subtleSurface,
                        borderRadius: 6,
                      }
                    : null,
                ]}
              >
                <Ionicons
                  name="swap-vertical-outline"
                  size={13}
                  color={
                    showSortMenu || timelineSortMode !== "none"
                      ? fieldText
                      : mutedText
                  }
                  style={{ marginRight: 4 }}
                />
                <NativeText
                  style={{
                    color:
                      showSortMenu || timelineSortMode !== "none"
                        ? fieldText
                        : mutedText,
                    fontSize: 12,
                    fontWeight: "600",
                  }}
                >
                  {timelineSortMode === "none"
                    ? "Sort"
                    : timelineSortMode === "priorityScore"
                    ? "Sort: Smart priority"
                    : timelineSortMode === "startDate"
                    ? "Sort: Start date"
                    : timelineSortMode === "dueDate"
                    ? "Sort: Due date"
                    : "Sort: Assignee"}
                </NativeText>
              </Pressable>

              {showSortMenu ? (
                <View
                  style={[
                    styles.sortDropdownPopover,
                    {
                      width: Math.min(170, Math.max(145, windowWidth - 24)),
                      backgroundColor: cardSurface,
                      borderColor: borderColor,
                    },
                  ]}
                >
                  {TIMELINE_SORT_MENU_ITEMS.map((item) => {
                    const isSelected = timelineSortMode === item.value;
                    return (
                      <Pressable
                        key={item.value}
                        onPress={() => {
                          setTimelineSortMode(item.value);
                          setShowSortMenu(false);
                        }}
                        style={styles.sortDropdownRow}
                      >
                        <View style={styles.sortCheckIconCol}>
                          {isSelected ? (
                            <Ionicons
                              name="checkmark"
                              size={15}
                              color={fieldText}
                            />
                          ) : null}
                        </View>
                        <NativeText
                          style={{
                            color: fieldText,
                            fontSize: 13.5,
                            fontWeight: isSelected ? "600" : "400",
                          }}
                        >
                          {item.label}
                        </NativeText>
                      </Pressable>
                    );
                  })}
                </View>
              ) : null}
            </View>

            {onOpenSmartScheduler ? (
              <Pressable
                onPress={() => {
                  setShowFilterMenu(false);
                  setShowSortMenu(false);
                  onOpenSmartScheduler();
                }}
                style={[
                  styles.asanaMetaBtn,
                  {
                    backgroundColor: isDarkmode
                      ? "rgba(231, 82, 70, 0.16)"
                      : "rgba(231, 82, 70, 0.10)",
                    borderRadius: 6,
                    paddingHorizontal: 8,
                  },
                ]}
              >
                <Ionicons
                  name="sparkles-outline"
                  size={13}
                  color="#E75246"
                  style={{ marginRight: 4 }}
                />
                <NativeText
                  style={{
                    color: "#E75246",
                    fontSize: 12,
                    fontWeight: "700",
                  }}
                >
                  Smart Plan
                </NativeText>
              </Pressable>
            ) : null}

            {onToggleFullScreen ? (
              <>
                <View
                  style={[
                    styles.asanaToolbarDivider,
                    { backgroundColor: borderColor },
                  ]}
                />
                <Pressable
                  onPress={onToggleFullScreen}
                  accessibilityLabel={
                    isFullScreen ? "Exit full screen" : "Full screen"
                  }
                  style={[
                    styles.asanaFullScreenBtn,
                    {
                      borderColor: isFullScreen ? "#E75246" : borderColor,
                      backgroundColor: isFullScreen
                        ? isDarkmode
                          ? "rgba(231, 82, 70, 0.22)"
                          : "#E0ECFF"
                        : cardSurface,
                    },
                  ]}
                >
                  <Ionicons
                    name={isFullScreen ? "contract-outline" : "expand-outline"}
                    size={14}
                    color={isFullScreen ? "#E75246" : mutedText}
                  />
                  {!isPhone ? (
                    <NativeText
                      style={{
                        color: isFullScreen ? "#E75246" : mutedText,
                        fontSize: 12,
                        fontWeight: "600",
                        marginLeft: 5,
                      }}
                    >
                      {isFullScreen ? "Exit" : "Full screen"}
                    </NativeText>
                  ) : null}
                </Pressable>
              </>
            ) : null}
          </View>
        </View>

        {/* 2. Main Asana Horizontal Timeline Table */}
        <ScrollView
          horizontal
          style={{ flex: 1 }}
          showsHorizontalScrollIndicator={true}
          contentContainerStyle={{ flexGrow: 1 }}
        >
          <View style={{ flexGrow: 1 }}>
            {/* Two-Tier Header Row */}
            <View
              style={[
                styles.asanaHeaderRow,
                { borderBottomColor: borderColor },
              ]}
            >
              <View
                style={[
                  styles.asanaLeftSectionHeaderCell,
                  {
                    width: leftColWidth,
                    borderRightColor: borderColor,
                    backgroundColor: cardSurface,
                  },
                ]}
              />

              <View>
                {/* Tier 1: Month Group Spans */}
                <View
                  style={[
                    styles.asanaMonthTierRow,
                    { borderBottomColor: gridLineColor },
                  ]}
                >
                  {monthGroups.map((mg) => (
                    <View
                      key={mg.key}
                      style={[
                        styles.asanaMonthGroupCell,
                        {
                          width: mg.count * timelineDayWidth,
                          borderRightColor: borderColor,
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
                        {mg.label}
                      </NativeText>
                    </View>
                  ))}
                </View>

                {/* Tier 2: Day Numbers (Double-click / double-tap to add task on date) */}
                <View style={styles.asanaDayTierRow}>
                  {days.map((dCol) => {
                    const isSelectedDate = selectedDateStr === dCol.dateStr;
                    return (
                      <Pressable
                        key={dCol.dateStr}
                        onPress={() => handleTimelineDatePress(dCol.dateStr)}
                        style={[
                          styles.asanaDayHeaderCell,
                          {
                            width: timelineDayWidth,
                            backgroundColor: isSelectedDate
                              ? selectedColBg
                              : dCol.isWeekend
                              ? weekendBg
                              : cardSurface,
                          },
                        ]}
                      >
                        <NativeText
                          style={{
                            color:
                              dCol.isToday || isSelectedDate
                                ? "#E75246"
                                : fieldText,
                            fontSize: 11,
                            fontWeight:
                              dCol.isToday || isSelectedDate ? "800" : "600",
                          }}
                        >
                          {dCol.day}
                        </NativeText>
                        {dCol.isToday ? (
                          <View style={styles.asanaTodayDot} />
                        ) : null}
                      </Pressable>
                    );
                  })}
                </View>
              </View>
            </View>

            {/* 3. Collapsible Swimlane Sections: "▾ To do", "▾ In progress", "▾ Done" */}
            {SWIMLANE_SECTIONS.map((section, sectionIdx) => {
              const isCollapsed = !!collapsedSwimlanes[section.statusValue];
              const isLastSection = sectionIdx === SWIMLANE_SECTIONS.length - 1;
              const sectionTasks = sortedTasks.filter((t) => {
                const st = (t.status || "To Do").trim();
                if (section.statusValue === "To Do") {
                  return st !== "In Progress" && st !== "Completed";
                }
                return st === section.statusValue;
              });

              const placedTasks = sectionTasks
                .map((task) => {
                  const dueObj = parseDDMMYYYYToDate(task.dueDate);
                  if (!dueObj) return null;

                  const diffDays = Math.round(
                    (dueObj.getTime() - windowStartMs) / 86400000
                  );
                  if (diffDays < 0 || diffDays >= TOTAL_DAYS) {
                    return null;
                  }

                  const estMins =
                    task.estimatedMinutes && task.estimatedMinutes > 0
                      ? task.estimatedMinutes
                      : 120;
                  const spanDays =
                    estMins <= 120
                      ? 1
                      : Math.min(4, Math.max(2, Math.ceil(estMins / 180)));

                  const endDayIndex = diffDays;
                  const startDayIndex = Math.max(
                    0,
                    endDayIndex - (spanDays - 1)
                  );
                  const dueShortLabel = `Due ${dueObj.getDate()} ${
                    MONTH_SHORT_NAMES[dueObj.getMonth()]
                  }`;

                  return {
                    task,
                    startDayIndex,
                    spanDays,
                    dueShortLabel,
                  };
                })
                .filter(
                  (
                    item
                  ): item is {
                    task: TaskItem;
                    startDayIndex: number;
                    spanDays: number;
                    dueShortLabel: string;
                  } => item !== null
                );

              const laneHeight = isCollapsed
                ? 44
                : Math.max(minSwimlaneHeight, placedTasks.length * 52 + 28);

              return (
                <View
                  key={section.statusValue}
                  style={[
                    styles.asanaSwimlaneRow,
                    {
                      minHeight: laneHeight,
                      flex: isCollapsed ? 0 : 1,
                      borderBottomColor: borderColor,
                      borderBottomWidth: isLastSection ? 0 : 1,
                    },
                  ]}
                >
                  <Pressable
                    onPress={() => toggleSwimlaneCollapse(section.statusValue)}
                    style={[
                      styles.asanaLeftSwimlaneCell,
                      {
                        width: leftColWidth,
                        paddingHorizontal: isPhone ? 8 : 14,
                        borderRightColor: borderColor,
                        backgroundColor: cardSurface,
                      },
                    ]}
                  >
                    <View style={styles.asanaSwimlaneTitleRow}>
                      <Ionicons
                        name={isCollapsed ? "caret-forward" : "caret-down"}
                        size={12}
                        color={mutedText}
                        style={{ marginRight: isPhone ? 5 : 8 }}
                      />
                      <NativeText
                        numberOfLines={1}
                        style={{
                          color: fieldText,
                          fontSize: isPhone ? 12 : 13,
                          fontWeight: "700",
                          flex: 1,
                        }}
                      >
                        {section.label}
                      </NativeText>
                    </View>
                  </Pressable>

                  <View
                    style={{
                      width: TOTAL_DAYS * timelineDayWidth,
                      minHeight: laneHeight,
                      position: "relative",
                    }}
                  >
                    {/* Background Day Columns (Double-click / double-tap any date cell to add task) */}
                    <View style={styles.asanaBgColumnsRow}>
                      {days.map((dCol) => {
                        const isSelectedDate = selectedDateStr === dCol.dateStr;
                        return (
                          <Pressable
                            key={`${section.statusValue}-bg-${dCol.dateStr}`}
                            onPress={() =>
                              handleTimelineDatePress(
                                dCol.dateStr,
                                section.statusValue
                              )
                            }
                            style={[
                              styles.asanaBgDayCol,
                              {
                                width: timelineDayWidth,
                                backgroundColor: isSelectedDate
                                  ? selectedColBg
                                  : dCol.isWeekend
                                  ? weekendBg
                                  : cardSurface,
                                borderRightColor: gridLineColor,
                              },
                            ]}
                          >
                            {dCol.isToday ? (
                              <View style={styles.asanaTodayVerticalLine} />
                            ) : null}
                          </Pressable>
                        );
                      })}
                    </View>

                    {/* Foreground Gantt Task Pill Bars */}
                    {!isCollapsed ? (
                      <View
                        pointerEvents="box-none"
                        style={styles.asanaTracksContainer}
                      >
                        {placedTasks.map(
                          ({
                            task,
                            startDayIndex,
                            spanDays,
                            dueShortLabel,
                          }) => {
                            const isDone = task.status === "Completed";
                            const barColor = getAsanaBarColor(
                              task.priority,
                              task.status
                            );
                            const initials = getUserInitials(
                              task.CreatedUser?.CreatedUserName
                            );
                            const leftPx = startDayIndex * timelineDayWidth + 4;
                            const barWidthPx = Math.max(
                              timelineDayWidth * Math.max(2.4, spanDays) - 8,
                              isPhone ? 115 : 135
                            );

                            if (spanDays === 1) {
                              return (
                                <View
                                  key={task.key}
                                  pointerEvents="box-none"
                                  style={[
                                    styles.asanaTrackRow,
                                    { paddingLeft: leftPx },
                                  ]}
                                >
                                  <Pressable
                                    onPress={(e) => {
                                      stopWebEventPropagation(e);
                                      clearPendingDoubleTap();
                                      onOpenDetail(task);
                                    }}
                                    style={styles.asanaSingleDayItem}
                                  >
                                    <View
                                      style={[
                                        styles.asanaSingleDayVerticalBar,
                                        { backgroundColor: "#F28B82" },
                                      ]}
                                    />
                                    <View>
                                      <NativeText
                                        style={{
                                          color: fieldText,
                                          fontSize: 12,
                                          fontWeight: "600",
                                        }}
                                      >
                                        {task.taskTitle || "Untitled task"}
                                      </NativeText>
                                      <NativeText
                                        style={{
                                          color: mutedText,
                                          fontSize: 10,
                                        }}
                                      >
                                        {dueShortLabel}
                                      </NativeText>
                                    </View>
                                  </Pressable>
                                </View>
                              );
                            }

                            return (
                              <View
                                key={task.key}
                                pointerEvents="box-none"
                                style={[
                                  styles.asanaTrackRow,
                                  { paddingLeft: leftPx },
                                ]}
                              >
                                <Pressable
                                  onPress={(e) => {
                                    stopWebEventPropagation(e);
                                    clearPendingDoubleTap();
                                    onOpenDetail(task);
                                  }}
                                  style={[
                                    styles.asanaPillBar,
                                    {
                                      width: barWidthPx,
                                      backgroundColor: barColor,
                                      opacity: isDone ? 0.82 : 1,
                                    },
                                  ]}
                                >
                                  <View style={styles.asanaAvatarCircle}>
                                    <NativeText style={styles.asanaAvatarText}>
                                      {initials}
                                    </NativeText>
                                  </View>

                                  <Pressable
                                    disabled={!canEditTasks}
                                    onPress={(e) => {
                                      stopWebEventPropagation(e);
                                      clearPendingDoubleTap();
                                      void onToggleStatus(
                                        task,
                                        isDone ? "To Do" : "Completed"
                                      );
                                    }}
                                    style={[
                                      styles.asanaBarCheckBtn,
                                      !canEditTasks && { opacity: 0.55 },
                                    ]}
                                  >
                                    <Ionicons
                                      name={
                                        isDone
                                          ? "checkmark"
                                          : "ellipse-outline"
                                      }
                                      size={13}
                                      color="#1E1F21"
                                    />
                                  </Pressable>

                                  <View style={{ flex: 1 }}>
                                    <NativeText
                                      numberOfLines={2}
                                      style={{
                                        color: "#1E1F21",
                                        fontSize: 12,
                                        fontWeight: "600",
                                      }}
                                    >
                                      {task.taskTitle || "Untitled task"}
                                    </NativeText>
                                  </View>
                                </Pressable>
                              </View>
                            );
                          }
                        )}
                      </View>
                    ) : null}
                  </View>
                </View>
              );
            })}
          </View>
        </ScrollView>
      </View>
    </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  timelineRootContainer: {
    flex: 1,
  },
  asanaPageContent: {
    flexGrow: 1,
    padding: 12,
    paddingBottom: 24,
  },
  asanaBoardCard: {
    flex: 1,
    borderRadius: 12,
    borderWidth: 1,
  },
  asanaTopToolbar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    flexWrap: "wrap",
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderBottomWidth: 1,
    gap: 10,
  },
  asanaLeftToolbar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  asanaAddTaskBtn: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 6,
    borderWidth: 1,
  },
  asanaTodayNavGroup: {
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
  },
  asanaIconBtn: {
    paddingHorizontal: 6,
    paddingVertical: 5,
    alignItems: "center",
    justifyContent: "center",
  },
  asanaTodayTextBtn: {
    paddingHorizontal: 8,
    paddingVertical: 5,
    alignItems: "center",
    justifyContent: "center",
  },
  asanaRightToolbar: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 8,
  },
  asanaMetaBtn: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 8,
    paddingVertical: 5,
  },
  asanaToolbarDivider: {
    width: 1,
    height: 16,
  },
  asanaZoomGroup: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  asanaZoomBtn: {
    paddingHorizontal: 6,
    paddingVertical: 4,
    alignItems: "center",
    justifyContent: "center",
  },
  asanaFullScreenBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 6,
    borderWidth: 1,
  },
  asanaHeaderRow: {
    flexDirection: "row",
    borderBottomWidth: 1,
  },
  asanaLeftSectionHeaderCell: {
    width: 155,
    borderRightWidth: 1,
  },
  asanaMonthTierRow: {
    flexDirection: "row",
    borderBottomWidth: 1,
  },
  asanaMonthGroupCell: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRightWidth: 1,
  },
  asanaDayTierRow: {
    flexDirection: "row",
  },
  asanaDayHeaderCell: {
    height: 30,
    alignItems: "center",
    justifyContent: "center",
    position: "relative",
  },
  asanaTodayDot: {
    position: "absolute",
    bottom: -3,
    width: 7,
    height: 7,
    borderRadius: 3.5,
    backgroundColor: "#E75246",
    zIndex: 10,
  },
  asanaSwimlaneRow: {
    flexDirection: "row",
    borderBottomWidth: 1,
  },
  asanaLeftSwimlaneCell: {
    width: 155,
    borderRightWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 14,
  },
  asanaSwimlaneTitleRow: {
    flexDirection: "row",
    alignItems: "center",
  },
  asanaBgColumnsRow: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: "row",
  },
  asanaBgDayCol: {
    height: "100%",
    borderRightWidth: 1,
    alignItems: "center",
  },
  asanaTodayVerticalLine: {
    width: 1.5,
    height: "100%",
    backgroundColor: "#E75246",
  },
  asanaTracksContainer: {
    paddingVertical: 12,
    gap: 10,
  },
  asanaTrackRow: {
    minHeight: 42,
    justifyContent: "center",
  },
  asanaPillBar: {
    flexDirection: "row",
    alignItems: "center",
    borderRadius: 8,
    paddingHorizontal: 9,
    paddingVertical: 7,
    gap: 7,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.12,
    shadowRadius: 2,
    elevation: 2,
  },
  asanaAvatarCircle: {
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
  asanaBarCheckBtn: {
    padding: 2,
  },
  asanaSingleDayItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  asanaSingleDayVerticalBar: {
    width: 9,
    height: 36,
    borderRadius: 5,
  },
  sortDropdownPopover: {
    position: "absolute",
    top: 34,
    right: 0,
    width: 170,
    borderRadius: 10,
    borderWidth: 1,
    paddingVertical: 8,
    zIndex: 6000,
    elevation: 14,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.16,
    shadowRadius: 10,
  },
  filterDropdownPopover: {
    position: "absolute",
    top: 34,
    right: 0,
    width: 215,
    borderRadius: 10,
    borderWidth: 1,
    paddingVertical: 8,
    zIndex: 6000,
    elevation: 16,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.2,
    shadowRadius: 14,
  },
  filterGroupDivider: {
    height: 1,
    marginVertical: 6,
  },
  filterGroupLabel: {
    fontSize: 10.5,
    fontWeight: "700",
    letterSpacing: 0.6,
    paddingHorizontal: 14,
    paddingVertical: 4,
  },
  filterAttrPill: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 5,
    alignSelf: "flex-start",
  },
  sortDropdownRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 14,
    paddingVertical: 9,
  },
  sortCheckIconCol: {
    width: 24,
    alignItems: "flex-start",
    justifyContent: "center",
  },
});
