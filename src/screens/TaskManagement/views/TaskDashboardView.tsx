import React, { useState, useMemo, useCallback, useRef } from "react";
import { useCollapseOnScroll } from "../../../components/navBarCollapse";
import {
  View,
  Pressable,
  StyleSheet,
  ScrollView,
  Modal,
  Platform,
  ActivityIndicator,
  useWindowDimensions,
  Text as NativeText,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import Svg, {
  Circle,
  Path,
  Polygon,
  Line,
  Text as SvgText,
} from "react-native-svg";
import {
  TaskItem,
  TaskThemeColors,
  parseDDMMYYYYToDate,
  showTaskMessage,
} from "./TaskListView";
import { useResponsiveLayout } from "../hooks/responsiveLayout";
import { shareDashboardPdf } from "../engines/dashboardPrint";
import {
  DashboardForecastResult,
  buildTaskFingerprint,
  analyzeDashboardBottlenecksOnDevice,
  forecastDashboardBottlenecksWithAI,
} from "../engines/taskIntelligence";

export type TaskDashboardViewProps = {
  taskArray: TaskItem[];
  themeColors: TaskThemeColors;
  canEditTasks?: boolean;
  onNavigateAdd: (prefillDueDate?: string) => void;
  onSelectViewMode: (mode: string) => void;
  onOpenDetail?: (item: TaskItem) => void;
};

type DrilldownState = {
  title: string;
  subtitle: string;
  tasks: TaskItem[];
  targetViewMode: string;
};

type AnchorRect = {
  x: number;
  y: number;
  width: number;
  height: number;
};

type ExtraWidgetKey = "priority" | "category";

function polarToCartesian(
  cx: number,
  cy: number,
  radius: number,
  angleInDegrees: number
) {
  const angleInRadians = ((angleInDegrees - 90) * Math.PI) / 180.0;
  return {
    x: cx + radius * Math.cos(angleInRadians),
    y: cy + radius * Math.sin(angleInRadians),
  };
}

function describeDonutArcPath(
  cx: number,
  cy: number,
  radius: number,
  startAngle: number,
  endAngle: number
): string {
  const start = polarToCartesian(cx, cy, radius, endAngle);
  const end = polarToCartesian(cx, cy, radius, startAngle);
  const largeArcFlag = endAngle - startAngle <= 180 ? "0" : "1";
  return `M ${start.x.toFixed(2)} ${start.y.toFixed(2)} A ${radius} ${radius} 0 ${largeArcFlag} 0 ${end.x.toFixed(2)} ${end.y.toFixed(2)}`;
}

function getArcMidpoint(
  cx: number,
  cy: number,
  radius: number,
  startAngle: number,
  endAngle: number
) {
  const midAngle = (startAngle + endAngle) / 2;
  return polarToCartesian(cx, cy, radius, midAngle);
}

function buildNiceAxisTicks(maxVal: number): {
  niceMax: number;
  ticks: number[];
} {
  if (maxVal <= 4) return { niceMax: 4, ticks: [4, 2, 0] };
  if (maxVal <= 6) return { niceMax: 6, ticks: [6, 4, 2, 0] };
  if (maxVal <= 10) return { niceMax: 10, ticks: [10, 5, 0] };
  const step = Math.ceil(maxVal / 4 / 2) * 2;
  const niceMax = step * 4;
  return {
    niceMax,
    ticks: [niceMax, step * 3, step * 2, step, 0],
  };
}

function formatPct(part: number, whole: number): number {
  if (whole <= 0) return 0;
  return Math.round((part / whole) * 100);
}

function formatTaskWord(count: number): string {
  return `${count} ${count === 1 ? "task" : "tasks"}`;
}

type DashboardTooltipProps = {
  title: string;
  lines: string[];
  isDarkmode: boolean;
  style?: object;
};

function DashboardTooltipCard({
  title,
  lines,
  isDarkmode,
  style,
}: DashboardTooltipProps) {
  return (
    <View
      pointerEvents="none"
      style={[
        styles.floatingTooltipCard,
        {
          backgroundColor: isDarkmode ? "#252936" : "#FFFFFF",
          borderColor: isDarkmode ? "#3B4254" : "#E2E6EE",
        },
        style,
      ]}
    >
      <NativeText
        style={{
          color: isDarkmode ? "#F8FAFC" : "#1E1F21",
          fontSize: 12,
          fontWeight: "700",
          marginBottom: lines.length > 0 ? 2 : 0,
        }}
      >
        {title}
      </NativeText>
      {lines.map((line, idx) => (
        <NativeText
          key={`tt-ln-${idx}`}
          style={{
            color: isDarkmode ? "#CBD5E1" : "#4B5563",
            fontSize: 11.5,
            lineHeight: 16,
          }}
        >
          {line}
        </NativeText>
      ))}
    </View>
  );
}

type DashboardCardHeaderProps = {
  title: string;
  isCardHovered: boolean;
  themeColors: TaskThemeColors;
  onExpand?: () => void;
  onToggleFilterMode?: () => void;
  filterModeHint?: string;
  onMoreAction?: () => void;
};

function DashboardCardHeader({
  title,
  isCardHovered,
  themeColors,
  onExpand,
  onToggleFilterMode,
  filterModeHint,
  onMoreAction,
}: DashboardCardHeaderProps) {
  const { isDarkmode, cardSurface, subtleSurface, borderColor, fieldText, mutedText } =
    themeColors;
  const { isTouchDevice, isMobile } = useResponsiveLayout();
  const [hoveredBtnHint, setHoveredBtnHint] = useState<string | null>(null);
  const showActions = isCardHovered || isTouchDevice;

  return (
    <View
      style={[
        styles.cardHeaderRow,
        isMobile && { marginBottom: 10 },
      ]}
    >
      <View style={styles.cardHeaderTitleWrap}>
        {!isMobile ? (
          <Ionicons
            name="apps-outline"
            size={13}
            color={mutedText}
            style={{
              marginRight: 6,
              opacity: isCardHovered ? 0.75 : 0,
            }}
          />
        ) : null}
        <NativeText
          numberOfLines={1}
          style={{
            color: fieldText,
            fontSize: isMobile ? 13.5 : 14,
            fontWeight: "700",
            flexShrink: 1,
          }}
        >
          {title}
        </NativeText>
      </View>

      <View style={{ position: "relative" }}>
        <View
          style={[
            styles.cardActionPill,
            {
              backgroundColor: cardSurface,
              borderColor,
              opacity: showActions ? 1 : 0,
            },
          ]}
        >
          {onExpand ? (
            <View
              {...(Platform.OS === "web"
                ? ({
                    onMouseEnter: () => setHoveredBtnHint("Inspect tasks"),
                    onMouseLeave: () => setHoveredBtnHint(null),
                  } as any)
                : {})}
            >
              <Pressable
                accessibilityLabel={`Expand ${title}`}
                onPress={onExpand}
                style={({ pressed }) => [
                  styles.cardActionBtn,
                  pressed && { backgroundColor: subtleSurface },
                ]}
              >
                <Ionicons name="expand-outline" size={13} color={mutedText} />
              </Pressable>
            </View>
          ) : null}

          {onToggleFilterMode ? (
            <View
              {...(Platform.OS === "web"
                ? ({
                    onMouseEnter: () =>
                      setHoveredBtnHint(filterModeHint || "Toggle chart filter"),
                    onMouseLeave: () => setHoveredBtnHint(null),
                  } as any)
                : {})}
            >
              <Pressable
                accessibilityLabel={`Filter mode for ${title}`}
                onPress={onToggleFilterMode}
                style={({ pressed }) => [
                  styles.cardActionBtn,
                  pressed && { backgroundColor: subtleSurface },
                ]}
              >
                <Ionicons name="pencil-outline" size={13} color={mutedText} />
              </Pressable>
            </View>
          ) : null}

          {onMoreAction ? (
            <View
              {...(Platform.OS === "web"
                ? ({
                    onMouseEnter: () => setHoveredBtnHint("Open view"),
                    onMouseLeave: () => setHoveredBtnHint(null),
                  } as any)
                : {})}
            >
              <Pressable
                accessibilityLabel={`More options for ${title}`}
                onPress={onMoreAction}
                style={({ pressed }) => [
                  styles.cardActionBtn,
                  pressed && { backgroundColor: subtleSurface },
                ]}
              >
                <Ionicons
                  name="ellipsis-horizontal"
                  size={13}
                  color={mutedText}
                />
              </Pressable>
            </View>
          ) : null}
        </View>

        {hoveredBtnHint ? (
          <View
            pointerEvents="none"
            style={[
              styles.microActionHint,
              {
                backgroundColor: isDarkmode ? "#111318" : "#1F2937",
              },
            ]}
          >
            <NativeText
              numberOfLines={1}
              style={{ color: "#FFFFFF", fontSize: 10.5, fontWeight: "500" }}
            >
              {hoveredBtnHint}
            </NativeText>
          </View>
        ) : null}
      </View>
    </View>
  );
}

type FilterBadgeWithHintProps = {
  label: string;
  hintText: string;
  themeColors: TaskThemeColors;
};

function FilterBadgeWithHint({
  label,
  hintText,
  themeColors,
}: FilterBadgeWithHintProps) {
  const { isDarkmode, mutedText } = themeColors;
  const [hovered, setHovered] = useState<boolean>(false);

  return (
    <View
      style={{ position: "relative", zIndex: hovered ? 400 : 1 }}
      {...(Platform.OS === "web"
        ? ({
            onMouseEnter: () => setHovered(true),
            onMouseLeave: () => setHovered(false),
          } as any)
        : {})}
    >
      <Pressable
        onPress={() => {
          if (Platform.OS !== "web") setHovered((prev) => !prev);
        }}
        style={styles.dashboardFilterFootRow}
      >
        <Ionicons
          name="filter-outline"
          size={11}
          color={mutedText}
          style={{ marginRight: 4 }}
        />
        <NativeText style={{ color: mutedText, fontSize: 11 }}>
          {label}
        </NativeText>
      </Pressable>

      {hovered ? (
        <View
          pointerEvents="none"
          style={[
            styles.filterHintTooltip,
            {
              backgroundColor: isDarkmode ? "#111318" : "#1F2937",
            },
          ]}
        >
          <NativeText
            style={{ color: "#FFFFFF", fontSize: 11, lineHeight: 15 }}
          >
            {hintText}
          </NativeText>
        </View>
      ) : null}
    </View>
  );
}

type DashboardDrilldownModalProps = {
  drilldown: DrilldownState;
  themeColors: TaskThemeColors;
  onClose: () => void;
  onSelectViewMode: (mode: string) => void;
  onOpenDetail?: (item: TaskItem) => void;
};

function DashboardDrilldownModal({
  drilldown,
  themeColors,
  onClose,
  onSelectViewMode,
  onOpenDetail,
}: DashboardDrilldownModalProps) {
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const { cardSurface, subtleSurface, borderColor, fieldText, mutedText } =
    themeColors;

  return (
    <Modal
      transparent
      statusBarTranslucent
      visible
      animationType="fade"
      onRequestClose={onClose}
    >
      <View style={styles.drillModalRoot}>
        <Pressable
          accessibilityLabel="Close task list"
          onPress={onClose}
          style={styles.drillModalBackdrop}
        />
        <View
          style={[
            styles.drillModalCard,
            {
              width: Math.min(520, Math.max(300, windowWidth - 28)),
              maxHeight: Math.max(320, windowHeight - 80),
              backgroundColor: cardSurface,
              borderColor,
            },
          ]}
        >
          <View
            style={[styles.drillModalHeader, { borderBottomColor: borderColor }]}
          >
            <View style={{ flex: 1, marginRight: 10 }}>
              <NativeText
                numberOfLines={1}
                style={{ color: fieldText, fontSize: 16, fontWeight: "700" }}
              >
                {drilldown.title}
              </NativeText>
              <NativeText
                style={{ color: mutedText, fontSize: 12, marginTop: 2 }}
              >
                {drilldown.subtitle}
              </NativeText>
            </View>
            <Pressable
              accessibilityLabel="Close modal"
              onPress={onClose}
              style={styles.drillCloseBtn}
            >
              <Ionicons name="close" size={18} color={mutedText} />
            </Pressable>
          </View>

          <ScrollView style={{ flexGrow: 0 }}>
            {drilldown.tasks.length === 0 ? (
              <View style={{ padding: 28, alignItems: "center" }}>
                <NativeText style={{ color: mutedText, fontSize: 13 }}>
                  No matching tasks in this segment.
                </NativeText>
              </View>
            ) : (
              drilldown.tasks.map((task) => {
                const isDone = task.status === "Completed";
                return (
                  <Pressable
                    key={`dd-t-${task.key}`}
                    onPress={() => {
                      onClose();
                      if (onOpenDetail) {
                        onOpenDetail(task);
                      } else {
                        onSelectViewMode(drilldown.targetViewMode);
                      }
                    }}
                    style={({ pressed }) => [
                      styles.drillTaskRow,
                      {
                        borderBottomColor: borderColor,
                        backgroundColor: pressed
                          ? subtleSurface
                          : "transparent",
                      },
                    ]}
                  >
                    <Ionicons
                      name={
                        isDone
                          ? "checkmark-circle"
                          : "checkmark-circle-outline"
                      }
                      size={17}
                      color={isDone ? "#2E9E5B" : mutedText}
                      style={{ marginRight: 10 }}
                    />
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <NativeText
                        numberOfLines={1}
                        style={{
                          color: fieldText,
                          fontSize: 13.5,
                          fontWeight: "600",
                          textDecorationLine: isDone ? "line-through" : "none",
                        }}
                      >
                        {task.taskTitle || "Untitled task"}
                      </NativeText>
                      <NativeText
                        style={{ color: mutedText, fontSize: 11.5, marginTop: 2 }}
                      >
                        {task.status || "To Do"}
                        {task.priority ? ` · ${task.priority}` : ""}
                        {task.category ? ` · ${task.category}` : ""}
                      </NativeText>
                    </View>
                    {task.dueDate ? (
                      <NativeText
                        style={{
                          color: mutedText,
                          fontSize: 11.5,
                          marginLeft: 8,
                        }}
                      >
                        {task.dueDate}
                      </NativeText>
                    ) : null}
                  </Pressable>
                );
              })
            )}
          </ScrollView>

          <View
            style={[styles.drillModalFooter, { borderTopColor: borderColor }]}
          >
            <Pressable
              onPress={() => {
                onClose();
                onSelectViewMode(drilldown.targetViewMode);
              }}
              style={[
                styles.drillFooterBtn,
                { borderColor, backgroundColor: subtleSurface },
              ]}
            >
              <NativeText
                style={{ color: fieldText, fontSize: 12.5, fontWeight: "600" }}
              >
                Open in{" "}
                {drilldown.targetViewMode === "board" ? "Board" : "List"} view
              </NativeText>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

export default function TaskDashboardView({
  taskArray,
  themeColors,
  canEditTasks = true,
  onNavigateAdd,
  onSelectViewMode,
  onOpenDetail,
}: TaskDashboardViewProps) {
  // Safari-style bar: collapse on scroll down, expand on scroll up
  const onBarScroll = useCollapseOnScroll();
  const { width: windowWidth, isMobile, mobileWithControlsClearance } =
    useResponsiveLayout();
  const { isDarkmode, cardSurface, subtleSurface, borderColor, fieldText, mutedText } =
    themeColors;

  const [hoveredCardId, setHoveredCardId] = useState<string | null>(null);
  const [hoveredKpiKey, setHoveredKpiKey] = useState<string | null>(null);
  const [hoveredSectionIdx, setHoveredSectionIdx] = useState<number | null>(
    null
  );
  const [sectionChartMode, setSectionChartMode] = useState<
    "incomplete" | "all"
  >("incomplete");
  const [hoveredDonutSlice, setHoveredDonutSlice] = useState<
    null | "completed" | "incomplete"
  >(null);
  const [hoveredLollipopIdx, setHoveredLollipopIdx] = useState<number | null>(
    null
  );
  const [hoveredTrendIdx, setHoveredTrendIdx] = useState<number | null>(null);
  const [hoveredExtraBarKey, setHoveredExtraBarKey] = useState<string | null>(
    null
  );

  const [activeExtraWidgets, setActiveExtraWidgets] = useState<
    ExtraWidgetKey[]
  >([]);
  const [addWidgetAnchor, setAddWidgetAnchor] = useState<AnchorRect | null>(
    null
  );
  const addWidgetBtnRef = useRef<React.ComponentRef<typeof View> | null>(null);
  const [drilldown, setDrilldown] = useState<DrilldownState | null>(null);
  const [sharingPdf, setSharingPdf] = useState<boolean>(false);
  const [aiForecastResult, setAiForecastResult] =
    useState<DashboardForecastResult | null>(null);
  const [forecastingAI, setForecastingAI] = useState<boolean>(false);

  const tasksFingerprint = useMemo(
    () => buildTaskFingerprint(taskArray),
    [taskArray]
  );

  const effectiveForecast = useMemo<DashboardForecastResult>(() => {
    if (aiForecastResult && aiForecastResult.fingerprint === tasksFingerprint) {
      return aiForecastResult;
    }
    return analyzeDashboardBottlenecksOnDevice(taskArray);
  }, [aiForecastResult, taskArray, tasksFingerprint]);

  const handleRunAIForecast = useCallback(async () => {
    if (forecastingAI) return;
    setForecastingAI(true);
    try {
      const result = await forecastDashboardBottlenecksWithAI(taskArray);
      setAiForecastResult(result);
    } finally {
      setForecastingAI(false);
    }
  }, [forecastingAI, taskArray]);

  const handleSharePdf = useCallback(async () => {
    if (sharingPdf) return;
    setSharingPdf(true);
    try {
      await shareDashboardPdf(taskArray);
    } catch (error) {
      showTaskMessage(
        "Share failed",
        error instanceof Error
          ? error.message
          : "Couldn't generate and share dashboard PDF."
      );
    } finally {
      setSharingPdf(false);
    }
  }, [sharingPdf, taskArray]);

  const openAddWidgetMenu = useCallback(() => {
    if (addWidgetAnchor) {
      setAddWidgetAnchor(null);
      return;
    }
    const node = addWidgetBtnRef.current;
    if (node && typeof node.measureInWindow === "function") {
      node.measureInWindow(
        (x: number, y: number, width: number, height: number) => {
          setAddWidgetAnchor(
            width > 0 || height > 0
              ? { x, y, width, height }
              : { x: 20, y: 120, width: 110, height: 30 }
          );
        }
      );
    } else {
      setAddWidgetAnchor({ x: 20, y: 120, width: 110, height: 30 });
    }
  }, [addWidgetAnchor]);

  const toggleExtraWidget = useCallback((key: ExtraWidgetKey) => {
    setActiveExtraWidgets((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    );
  }, []);

  // Derived metrics computed cleanly inside useMemo
  const dashboardData = useMemo(() => {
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

    const completedList = taskArray.filter((t) => t.status === "Completed");
    const incompleteList = taskArray.filter((t) => t.status !== "Completed");
    const overdueList = incompleteList.filter((t) => {
      const dueObj = parseDDMMYYYYToDate(t.dueDate);
      return Boolean(dueObj && dueObj.getTime() < todayStartMs);
    });

    // 1. Section bars ("To do", "In progress", "Done", + "Untitled" if needed)
    const sectionSource =
      sectionChartMode === "incomplete" ? incompleteList : taskArray;
    const todoTasks = sectionSource.filter(
      (t) => (t.status || "To Do") === "To Do"
    );
    const inProgressTasks = sectionSource.filter(
      (t) => t.status === "In Progress"
    );
    const doneTasks = sectionSource.filter((t) => t.status === "Completed");
    const otherTasks = sectionSource.filter(
      (t) =>
        (t.status || "To Do") !== "To Do" &&
        t.status !== "In Progress" &&
        t.status !== "Completed"
    );

    const sectionBars = [
      { key: "todo", label: "To do", tasks: todoTasks, count: todoTasks.length },
      {
        key: "in_progress",
        label: "In progress",
        tasks: inProgressTasks,
        count: inProgressTasks.length,
      },
      { key: "done", label: "Done", tasks: doneTasks, count: doneTasks.length },
      {
        key: "other",
        label: "Other",
        tasks: otherTasks,
        count: otherTasks.length,
      },
    ];
    const sectionRawMax = Math.max(1, ...sectionBars.map((b) => b.count));
    const sectionAxis = buildNiceAxisTicks(sectionRawMax);

    // 2. Upcoming tasks by assignee (7-stem Asana lollipop layout)
    const upcomingIncomplete = incompleteList.filter((t) => {
      const dueObj = parseDDMMYYYYToDate(t.dueDate);
      if (!dueObj) return true;
      return dueObj.getTime() >= todayStartMs;
    });

    const assigneeMap = new Map<
      string,
      { name: string; tasks: TaskItem[]; earliestDue: string }
    >();
    upcomingIncomplete.forEach((t) => {
      const name = (t.CreatedUser?.CreatedUserName || "").trim() || "Unassigned";
      const existing = assigneeMap.get(name);
      if (existing) {
        existing.tasks.push(t);
        if (t.dueDate && !existing.earliestDue) {
          existing.earliestDue = t.dueDate;
        }
      } else {
        assigneeMap.set(name, {
          name,
          tasks: [t],
          earliestDue: t.dueDate || "",
        });
      }
    });

    const realAssignees = Array.from(assigneeMap.values()).sort(
      (a, b) => b.tasks.length - a.tasks.length
    );
    const lollipopSlots: {
      key: string;
      name: string;
      count: number;
      tasks: TaskItem[];
      earliestDue: string;
      isPlaceholder: boolean;
    }[] = [];

    for (let idx = 0; idx < 7; idx++) {
      if (idx < realAssignees.length) {
        const entry = realAssignees[idx];
        lollipopSlots.push({
          key: `asg-${entry.name}-${idx}`,
          name: entry.name,
          count: entry.tasks.length,
          tasks: entry.tasks,
          earliestDue: entry.earliestDue,
          isPlaceholder: false,
        });
      } else {
        lollipopSlots.push({
          key: `asg-empty-${idx}`,
          name: "No assignee",
          count: 0,
          tasks: [],
          earliestDue: "",
          isPlaceholder: true,
        });
      }
    }
    const lollipopMax = Math.max(
      3,
      ...lollipopSlots.map((item) => item.count)
    );

    // 3. Task completion over time (14-day cumulative area chart)
    const NUM_TREND_DAYS = 14;
    const trendDays: {
      dateLabel: string;
      fullDateLabel: string;
      totalCount: number;
      completedCount: number;
      incompleteCount: number;
      tasksAtDay: TaskItem[];
    }[] = [];

    for (let i = NUM_TREND_DAYS - 1; i >= 0; i--) {
      const d = new Date(
        now.getFullYear(),
        now.getMonth(),
        now.getDate() - i,
        23,
        59,
        59,
        999
      );
      const dayEndMs = d.getTime();
      const dd = String(d.getDate()).padStart(2, "0");
      const mm = String(d.getMonth() + 1).padStart(2, "0");
      const yyyy = d.getFullYear();

      const tasksUpToDay = taskArray.filter((t) => {
        const createdMs = t.startDate && t.startDate > 0 ? t.startDate : 0;
        return createdMs <= dayEndMs;
      });
      const completedUpToDay = tasksUpToDay.filter((t) => {
        if (t.status !== "Completed") return false;
        const doneMs =
          t.updatedDate && t.updatedDate > 0
            ? t.updatedDate
            : t.startDate && t.startDate > 0
            ? t.startDate
            : 0;
        return doneMs <= dayEndMs;
      });

      trendDays.push({
        dateLabel: `${dd}/${mm}`,
        fullDateLabel: `${dd}/${mm}/${yyyy}`,
        totalCount: tasksUpToDay.length,
        completedCount: completedUpToDay.length,
        incompleteCount: Math.max(
          0,
          tasksUpToDay.length - completedUpToDay.length
        ),
        tasksAtDay: tasksUpToDay,
      });
    }

    const trendRawMax = Math.max(
      5,
      ...trendDays.map((d) => Math.max(d.totalCount, d.completedCount))
    );
    const trendAxis = buildNiceAxisTicks(trendRawMax);

    // 4. Optional extra widgets: Priority & Category breakdowns
    const priorityOrder = ["Urgent", "High", "Medium", "Low"];
    const priorityBars = priorityOrder.map((p) => {
      const matched = taskArray.filter(
        (t) => (t.priority || "Medium").toLowerCase() === p.toLowerCase()
      );
      return { key: p, label: p, count: matched.length, tasks: matched };
    });

    const catMap = new Map<string, TaskItem[]>();
    taskArray.forEach((t) => {
      const raw = (t.category || "").trim();
      const label =
        !raw || raw.toLowerCase() === "inbox" || raw === "-" ? "-" : raw;
      const list = catMap.get(label) ?? [];
      list.push(t);
      catMap.set(label, list);
    });
    const categoryBars = Array.from(catMap.entries())
      .map(([label, tasks]) => ({
        key: label,
        label,
        count: tasks.length,
        tasks,
      }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 6);

    return {
      totalTasks: taskArray.length,
      completedList,
      incompleteList,
      overdueList,
      upcomingIncomplete,
      sectionBars,
      sectionAxis,
      lollipopSlots,
      lollipopMax,
      hasRealUpcoming: realAssignees.length > 0,
      trendDays,
      trendAxis,
      priorityBars,
      categoryBars,
    };
  }, [sectionChartMode, taskArray]);

  const {
    totalTasks,
    completedList,
    incompleteList,
    overdueList,
    upcomingIncomplete,
    sectionBars,
    sectionAxis,
    lollipopSlots,
    lollipopMax,
    hasRealUpcoming,
    trendDays,
    trendAxis,
    priorityBars,
    categoryBars,
  } = dashboardData;

  const completedTasks = completedList.length;
  const incompleteTasks = incompleteList.length;
  const overdueTasks = overdueList.length;

  // Donut Geometry (Responsive for mobile space utilization)
  const donutSize = isMobile ? 142 : 180;
  const donutCx = donutSize / 2;
  const donutCy = donutSize / 2;
  const donutRadius = isMobile ? 50 : 64;
  const donutStroke = isMobile ? 22 : 28;
  const gapDeg = completedTasks > 0 && incompleteTasks > 0 ? 2.6 : 0;
  const completedSweep =
    totalTasks > 0 ? (completedTasks / totalTasks) * 360 : 0;
  const completedStart = gapDeg / 2;
  const completedEnd = Math.max(completedStart + 0.5, completedSweep - gapDeg / 2);
  const incompleteStart = completedSweep + gapDeg / 2;
  const incompleteEnd = Math.max(incompleteStart + 0.5, 360 - gapDeg / 2);

  const completedLabelPt = getArcMidpoint(
    donutCx,
    donutCy,
    donutRadius,
    completedStart,
    completedEnd
  );
  const incompleteLabelPt = getArcMidpoint(
    donutCx,
    donutCy,
    donutRadius,
    incompleteStart,
    incompleteEnd
  );

  // Area Chart Geometry (Responsive width on mobile to avoid wasted space / awkward scroll)
  const svgWidth = isMobile ? Math.max(300, windowWidth - 54) : 460;
  const svgHeight = isMobile ? 132 : 160;
  const chartLeft = isMobile ? 24 : 32;
  const chartRight = svgWidth - (isMobile ? 12 : 18);
  const chartTop = 22;
  const chartBottom = svgHeight - 14;
  const plotW = chartRight - chartLeft;
  const plotH = chartBottom - chartTop;
  const trendMaxY = trendAxis.niceMax;

  const getX = (idx: number) =>
    chartLeft + (idx / Math.max(1, trendDays.length - 1)) * plotW;
  const getY = (val: number) =>
    chartBottom - (Math.min(val, trendMaxY) / Math.max(1, trendMaxY)) * plotH;

  const totalPolygonPoints = [
    `${getX(0)},${chartBottom}`,
    ...trendDays.map((d, idx) => `${getX(idx)},${getY(d.totalCount)}`),
    `${getX(trendDays.length - 1)},${chartBottom}`,
  ].join(" ");

  const completedPolygonPoints = [
    `${getX(0)},${chartBottom}`,
    ...trendDays.map((d, idx) => `${getX(idx)},${getY(d.completedCount)}`),
    `${getX(trendDays.length - 1)},${chartBottom}`,
  ].join(" ");

  const gridLineStroke = isDarkmode ? "#2E3342" : "#ECEEF2";
  const axisLineStroke = isDarkmode ? "#4B5263" : "#CBD5E1";

  const kpiCards = [
    {
      key: "completed",
      title: "Total completed tasks",
      mobileTitle: "Completed",
      accentColor: "#2E9E5B",
      value: completedTasks,
      filterLabel: "1 Filter",
      filterHint: "Completion status is Completed",
      hoverLines: [
        `${formatTaskWord(completedTasks)} (${formatPct(
          completedTasks,
          totalTasks
        )}% of all tasks)`,
        "Click to inspect completed tasks",
      ],
      tasks: completedList,
      targetViewMode: "list",
    },
    {
      key: "incomplete",
      title: "Total incomplete tasks",
      mobileTitle: "Incomplete",
      accentColor: "#B5A8F8",
      value: incompleteTasks,
      filterLabel: "1 Filter",
      filterHint: "Completion status is Incomplete",
      hoverLines: [
        `${formatTaskWord(incompleteTasks)} (${formatPct(
          incompleteTasks,
          totalTasks
        )}% remaining)`,
        "Click to inspect incomplete tasks",
      ],
      tasks: incompleteList,
      targetViewMode: "list",
    },
    {
      key: "overdue",
      title: "Total overdue tasks",
      mobileTitle: "Overdue",
      accentColor: "#DC4C3E",
      value: overdueTasks,
      filterLabel: "1 Filter",
      filterHint: "Incomplete tasks with due date before Today",
      hoverLines: [
        overdueTasks > 0
          ? `${formatTaskWord(overdueTasks)} past due date`
          : "No overdue tasks right now",
        "Click to view overdue tasks",
      ],
      tasks: overdueList,
      targetViewMode: "list",
    },
    {
      key: "total",
      title: "Total tasks",
      mobileTitle: "Total tasks",
      accentColor: "#60A5FA",
      value: totalTasks,
      filterLabel: "No filters",
      filterHint: "Includes all completed and incomplete tasks",
      hoverLines: [
        `${completedTasks} completed · ${incompleteTasks} incomplete`,
        "Click to view all tasks",
      ],
      tasks: taskArray,
      targetViewMode: "list",
    },
  ];

  const renderKpiCard = (kpi: (typeof kpiCards)[number]) => {
    const isHovered = hoveredKpiKey === kpi.key;
    return (
      <View
        key={kpi.key}
        style={[
          isMobile ? styles.mobileKpiCard : styles.dashboardKpiCard,
          {
            backgroundColor: cardSurface,
            borderColor: isHovered ? "#8D7AF3" : borderColor,
            zIndex: isHovered ? 500 : 1,
          },
        ]}
        {...(Platform.OS === "web"
          ? ({
              onMouseEnter: () => setHoveredKpiKey(kpi.key),
              onMouseLeave: () =>
                setHoveredKpiKey((prev) => (prev === kpi.key ? null : prev)),
            } as any)
          : {})}
      >
        <Pressable
          onPress={() =>
            setDrilldown({
              title: kpi.title,
              subtitle: `${formatTaskWord(kpi.value)} · ${kpi.filterHint}`,
              tasks: kpi.tasks,
              targetViewMode: kpi.targetViewMode,
            })
          }
          style={styles.kpiMainClickArea}
        >
          <View style={styles.kpiTopHeaderRow}>
            {isMobile ? (
              <View
                style={[
                  styles.mobileKpiAccentDot,
                  { backgroundColor: kpi.accentColor },
                ]}
              />
            ) : null}
            <NativeText
              numberOfLines={1}
              style={{
                color: fieldText,
                fontSize: isMobile ? 12.5 : 13,
                fontWeight: "700",
                flex: 1,
              }}
            >
              {isMobile ? kpi.mobileTitle : kpi.title}
            </NativeText>
            {!isMobile ? (
              <Ionicons
                name="expand-outline"
                size={13}
                color={mutedText}
                style={{ opacity: isHovered ? 0.85 : 0 }}
              />
            ) : null}
          </View>

          <NativeText
            style={[
              isMobile
                ? styles.mobileKpiBigNumber
                : styles.dashboardKpiBigNumber,
              { color: fieldText },
            ]}
          >
            {kpi.value}
          </NativeText>
        </Pressable>

        <FilterBadgeWithHint
          label={kpi.filterLabel}
          hintText={kpi.filterHint}
          themeColors={themeColors}
        />

        {isHovered ? (
          <DashboardTooltipCard
            title={kpi.title}
            lines={kpi.hoverLines}
            isDarkmode={isDarkmode}
            style={{
              top: isMobile ? 56 : 66,
              left: 10,
              right: 10,
              zIndex: 999,
            }}
          />
        ) : null}
      </View>
    );
  };

  const hoveredTrendDay =
    hoveredTrendIdx !== null ? trendDays[hoveredTrendIdx] ?? null : null;

  return (
    <ScrollView
      onScroll={onBarScroll}
      scrollEventThrottle={16}
      style={{ flex: 1 }}
      contentContainerStyle={[
        styles.dashboardPageContent,
        isMobile && {
          paddingHorizontal: 12,
          paddingTop: 10,
          gap: 10,
          paddingBottom: mobileWithControlsClearance,
        },
      ]}
    >
      {/* Top Action Bar: [+ Add widget] */}
      <View style={styles.dashboardTopActionRow}>
        <View ref={addWidgetBtnRef} collapsable={false}>
          <Pressable
            onPress={openAddWidgetMenu}
            style={({ pressed }) => [
              styles.dashboardAddWidgetBtn,
              {
                backgroundColor: pressed ? subtleSurface : cardSurface,
                borderColor,
              },
            ]}
          >
            <Ionicons
              name="add"
              size={14}
              color={fieldText}
              style={{ marginRight: 5 }}
            />
            <NativeText
              style={{ color: fieldText, fontSize: 12, fontWeight: "600" }}
            >
              Add widget
            </NativeText>
          </Pressable>
        </View>

        <Pressable
          accessibilityLabel="Share dashboard PDF"
          disabled={sharingPdf}
          onPress={() => void handleSharePdf()}
          style={({ pressed }) => [
            styles.dashboardAddWidgetBtn,
            {
              backgroundColor: pressed ? subtleSurface : cardSurface,
              borderColor,
              opacity: sharingPdf ? 0.65 : 1,
            },
          ]}
        >
          <Ionicons
            name="share-outline"
            size={14}
            color={fieldText}
            style={{ marginRight: 5 }}
          />
          <NativeText
            style={{ color: fieldText, fontSize: 12, fontWeight: "600" }}
          >
            {sharingPdf ? "Preparing..." : "Share PDF"}
          </NativeText>
        </Pressable>
      </View>

      {/* Row 1: 4 Interactive Asana KPI Stat Cards (Explicit 2x2 rows on Mobile to prevent Yoga wrap overlap) */}
      {isMobile ? (
        <View
          style={[
            styles.mobileKpiGrid,
            { zIndex: hoveredKpiKey ? 400 : 20 },
          ]}
        >
          <View style={styles.mobileKpiRow}>
            {kpiCards.slice(0, 2).map(renderKpiCard)}
          </View>
          <View style={styles.mobileKpiRow}>
            {kpiCards.slice(2, 4).map(renderKpiCard)}
          </View>
        </View>
      ) : (
        <View
          style={[
            styles.dashboardKpiGrid,
            { zIndex: hoveredKpiKey ? 400 : 20 },
          ]}
        >
          {kpiCards.map(renderKpiCard)}
        </View>
      )}

      {/* AI Bottleneck Forecast Telemetry Card */}
      <View
        style={[
          styles.forecastCard,
          { backgroundColor: cardSurface, borderColor },
        ]}
      >
        <View style={styles.forecastHeaderRow}>
          <View style={{ flex: 1, minWidth: 0, marginRight: 10 }}>
            <View style={styles.forecastTitleRow}>
              <Ionicons
                name="analytics-outline"
                size={16}
                color="#E75246"
                style={{ marginRight: 6 }}
              />
              <NativeText
                numberOfLines={1}
                style={{
                  color: fieldText,
                  fontSize: 14.5,
                  fontWeight: "700",
                }}
              >
                AI Bottleneck Forecast
              </NativeText>
              <View
                style={[
                  styles.forecastRiskPill,
                  {
                    backgroundColor:
                      effectiveForecast.overallRisk === "At Risk"
                        ? "rgba(220, 76, 62, 0.16)"
                        : effectiveForecast.overallRisk === "Watch"
                        ? "rgba(240, 136, 62, 0.18)"
                        : "rgba(16, 185, 129, 0.16)",
                  },
                ]}
              >
                <NativeText
                  style={{
                    color:
                      effectiveForecast.overallRisk === "At Risk"
                        ? "#DC4C3E"
                        : effectiveForecast.overallRisk === "Watch"
                        ? "#D97706"
                        : "#10B981",
                    fontSize: 10.5,
                    fontWeight: "800",
                  }}
                >
                  {effectiveForecast.overallRisk}
                </NativeText>
              </View>
            </View>
            <NativeText
              style={{
                color: mutedText,
                fontSize: 11,
                marginTop: 2,
              }}
            >
              {effectiveForecast.source === "ai"
                ? effectiveForecast.note || "Gemini AI enhanced"
                : effectiveForecast.note || "On-device telemetry baseline"}
            </NativeText>
          </View>

          <Pressable
            disabled={forecastingAI || taskArray.length === 0}
            onPress={() => void handleRunAIForecast()}
            style={[
              styles.forecastTriggerBtn,
              {
                borderColor: "#E75246",
                backgroundColor: isDarkmode
                  ? "rgba(231, 82, 70, 0.18)"
                  : "rgba(231, 82, 70, 0.10)",
                opacity: forecastingAI || taskArray.length === 0 ? 0.55 : 1,
              },
            ]}
          >
            {forecastingAI ? (
              <ActivityIndicator
                size="small"
                color="#E75246"
                style={{ marginRight: 5 }}
              />
            ) : (
              <Ionicons
                name="sparkles-outline"
                size={13}
                color="#E75246"
                style={{ marginRight: 5 }}
              />
            )}
            <NativeText
              style={{
                color: "#E75246",
                fontSize: 12,
                fontWeight: "700",
              }}
            >
              {forecastingAI ? "Forecasting..." : "AI forecast"}
            </NativeText>
          </Pressable>
        </View>

        <NativeText
          style={{
            color: fieldText,
            fontSize: 12.5,
            lineHeight: 18,
            marginTop: 8,
          }}
        >
          {effectiveForecast.summary}
        </NativeText>

        {effectiveForecast.bottlenecks.length > 0 ? (
          <View style={styles.forecastItemsList}>
            {effectiveForecast.bottlenecks.map((bn) => {
              const sevColor =
                bn.severity === "high"
                  ? "#DC4C3E"
                  : bn.severity === "medium"
                  ? "#F0883E"
                  : "#4573D2";
              const affectedTasks = taskArray.filter((t) =>
                bn.affectedTaskKeys.includes(t.key)
              );
              return (
                <Pressable
                  key={bn.id}
                  onPress={() => {
                    if (affectedTasks.length === 0) return;
                    setDrilldown({
                      title: bn.title,
                      subtitle: `${bn.category} · ${formatTaskWord(
                        affectedTasks.length
                      )}`,
                      tasks: affectedTasks,
                      targetViewMode: "list",
                    });
                  }}
                  style={({ pressed }) => [
                    styles.forecastItemRow,
                    {
                      backgroundColor: pressed ? cardSurface : subtleSurface,
                      borderColor,
                    },
                  ]}
                >
                  <View
                    style={[
                      styles.forecastSevBar,
                      { backgroundColor: sevColor },
                    ]}
                  />
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <View style={styles.forecastItemTop}>
                      <NativeText
                        style={{
                          color: sevColor,
                          fontSize: 10.5,
                          fontWeight: "800",
                          textTransform: "uppercase",
                          marginRight: 6,
                        }}
                      >
                        {bn.category}
                      </NativeText>
                      {affectedTasks.length > 0 ? (
                        <NativeText
                          style={{
                            color: mutedText,
                            fontSize: 10.5,
                            fontWeight: "600",
                          }}
                        >
                          · {formatTaskWord(affectedTasks.length)} ›
                        </NativeText>
                      ) : null}
                    </View>
                    <NativeText
                      style={{
                        color: fieldText,
                        fontSize: 13,
                        fontWeight: "700",
                        marginTop: 2,
                      }}
                    >
                      {bn.title}
                    </NativeText>
                    {bn.detail ? (
                      <NativeText
                        style={{
                          color: mutedText,
                          fontSize: 11.5,
                          marginTop: 2,
                        }}
                      >
                        {bn.detail}
                      </NativeText>
                    ) : null}
                    {bn.recommendation ? (
                      <NativeText
                        style={{
                          color: "#E75246",
                          fontSize: 11.5,
                          fontWeight: "600",
                          marginTop: 4,
                        }}
                      >
                        Tip: {bn.recommendation}
                      </NativeText>
                    ) : null}
                  </View>
                </Pressable>
              );
            })}
          </View>
        ) : null}
      </View>

      {/* Row 2: [Total incomplete tasks by section] & [Total tasks by completion status] */}
      <View
        style={[
          isMobile ? styles.dashboardTwoColRowMobile : styles.dashboardTwoColRow,
          {
            zIndex:
              hoveredCardId === "section" || hoveredCardId === "donut"
                ? 300
                : 10,
          },
        ]}
      >
        {/* Left Card: Total incomplete tasks by section */}
        <View
          style={[
            styles.dashboardChartCard,
            isMobile && styles.dashboardChartCardMobile,
            {
              backgroundColor: cardSurface,
              borderColor:
                hoveredCardId === "section"
                  ? isDarkmode
                    ? "#4A5168"
                    : "#CBD5E1"
                  : borderColor,
              zIndex: hoveredCardId === "section" ? 400 : 1,
            },
          ]}
          {...(Platform.OS === "web"
            ? ({
                onMouseEnter: () => setHoveredCardId("section"),
                onMouseLeave: () => {
                  setHoveredCardId((prev) =>
                    prev === "section" ? null : prev
                  );
                  setHoveredSectionIdx(null);
                },
              } as any)
            : {})}
        >
          <DashboardCardHeader
            title={
              sectionChartMode === "incomplete"
                ? "Total incomplete tasks by section"
                : "All tasks by section"
            }
            isCardHovered={hoveredCardId === "section"}
            themeColors={themeColors}
            onExpand={() =>
              setDrilldown({
                title:
                  sectionChartMode === "incomplete"
                    ? "Incomplete tasks by section"
                    : "All tasks by section",
                subtitle: `${formatTaskWord(
                  sectionChartMode === "incomplete"
                    ? incompleteTasks
                    : totalTasks
                )} across sections`,
                tasks:
                  sectionChartMode === "incomplete"
                    ? incompleteList
                    : taskArray,
                targetViewMode: "board",
              })
            }
            onToggleFilterMode={() =>
              setSectionChartMode((prev) =>
                prev === "incomplete" ? "all" : "incomplete"
              )
            }
            filterModeHint={
              sectionChartMode === "incomplete"
                ? "Switch to all tasks"
                : "Switch to incomplete only"
            }
            onMoreAction={() => onSelectViewMode("board")}
          />

          <View style={styles.sectionChartOuter}>
            {/* Rotated Y-Axis Title ("Task count") on Desktop/Tablet */}
            {!isMobile ? (
              <View style={styles.yAxisTitleContainer}>
                <NativeText
                  style={[styles.yAxisTitleText, { color: mutedText }]}
                >
                  Task count
                </NativeText>
              </View>
            ) : null}

            <View style={{ flex: 1 }}>
              <View
                style={[
                  styles.sectionBarChartWrap,
                  isMobile && { height: 122 },
                ]}
              >
                <View style={styles.yAxisLabelCol}>
                  {sectionAxis.ticks.map((tick) => (
                    <NativeText
                      key={`sy-${tick}`}
                      style={{ color: mutedText, fontSize: 10 }}
                    >
                      {tick}
                    </NativeText>
                  ))}
                </View>

                <View style={styles.sectionBarPlotArea}>
                  {sectionAxis.ticks.map((tick, tIdx) => {
                    const topPct = `${Math.round(
                      (tIdx / Math.max(1, sectionAxis.ticks.length - 1)) * 100
                    )}%`;
                    const isBase = tick === 0;
                    return (
                      <View
                        key={`sg-${tick}`}
                        style={[
                          styles.horizontalGridLine,
                          isBase
                            ? { bottom: 0, borderBottomColor: axisLineStroke }
                            : {
                                top: topPct as any,
                                borderBottomColor: gridLineStroke,
                              },
                        ]}
                      />
                    );
                  })}

                  <View style={styles.sectionBarsRow}>
                    {sectionBars.map((bar, bIdx) => {
                      const isBarHovered = hoveredSectionIdx === bIdx;
                      const maxBarH = isMobile ? 96 : 126;
                      const heightPx =
                        sectionAxis.niceMax > 0
                          ? Math.round(
                              (bar.count / sectionAxis.niceMax) * maxBarH
                            )
                          : 0;
                      const denom =
                        sectionChartMode === "incomplete"
                          ? incompleteTasks
                          : totalTasks;
                      const pct = formatPct(bar.count, denom);

                      return (
                        <View
                          key={bar.key}
                          style={[
                            styles.sectionBarCol,
                            {
                              zIndex: isBarHovered ? 500 : 1,
                              backgroundColor: isBarHovered
                                ? isDarkmode
                                  ? "rgba(181, 168, 248, 0.08)"
                                  : "rgba(181, 168, 248, 0.12)"
                                : "transparent",
                            },
                          ]}
                          {...(Platform.OS === "web"
                            ? ({
                                onMouseEnter: () => setHoveredSectionIdx(bIdx),
                                onMouseLeave: () =>
                                  setHoveredSectionIdx((prev) =>
                                    prev === bIdx ? null : prev
                                  ),
                              } as any)
                            : {})}
                        >
                          <Pressable
                            onPress={() => {
                              if (Platform.OS !== "web" && !isBarHovered) {
                                setHoveredSectionIdx(bIdx);
                                return;
                              }
                              setDrilldown({
                                title: `${bar.label} (${
                                  sectionChartMode === "incomplete"
                                    ? "Incomplete"
                                    : "All"
                                })`,
                                subtitle: `${formatTaskWord(bar.count)} (${pct}%)`,
                                tasks: bar.tasks,
                                targetViewMode: "board",
                              });
                            }}
                            style={styles.sectionBarPressable}
                          >
                            <NativeText
                              style={{
                                color: isBarHovered ? "#7C66EE" : fieldText,
                                fontSize: 11,
                                fontWeight: "700",
                                marginBottom: 4,
                              }}
                            >
                              {bar.count}
                            </NativeText>
                            <View
                              style={[
                                styles.purpleVerticalBar,
                                {
                                  width: isMobile ? 22 : 28,
                                  height: Math.max(
                                    bar.count > 0 ? 12 : 2,
                                    heightPx
                                  ),
                                  backgroundColor:
                                    bar.count > 0
                                      ? isBarHovered
                                        ? "#8D7AF3"
                                        : "#B5A8F8"
                                      : "transparent",
                                },
                              ]}
                            />
                          </Pressable>

                          {isBarHovered ? (
                            <DashboardTooltipCard
                              title={bar.label}
                              lines={[
                                `${formatTaskWord(bar.count)} (${pct}%)`,
                                bar.count > 0
                                  ? "Click bar to view tasks"
                                  : "No tasks in this section",
                              ]}
                              isDarkmode={isDarkmode}
                              style={{
                                bottom: Math.min(115, Math.max(36, heightPx + 24)),
                                left: bIdx >= 2 ? undefined : -14,
                                right: bIdx >= 2 ? -14 : undefined,
                                minWidth: 146,
                                zIndex: 999,
                              }}
                            />
                          ) : null}
                        </View>
                      );
                    })}
                  </View>
                </View>
              </View>

              <View
                style={[
                  styles.sectionXAxisRow,
                  isMobile && { marginTop: 8, marginBottom: 4 },
                ]}
              >
                {sectionBars.map((bar, bIdx) => (
                  <View key={`x-${bar.key}`} style={styles.sectionXLabelCell}>
                    <NativeText
                      numberOfLines={1}
                      style={{
                        color:
                          hoveredSectionIdx === bIdx ? fieldText : mutedText,
                        fontSize: 10.5,
                        fontWeight: hoveredSectionIdx === bIdx ? "600" : "400",
                        transform: [{ rotate: isMobile ? "0deg" : "-32deg" }],
                      }}
                    >
                      {bar.label}
                    </NativeText>
                  </View>
                ))}
              </View>
            </View>
          </View>

          <View
            style={[
              styles.dashboardCardFooter,
              { borderTopColor: gridLineStroke },
            ]}
          >
            <FilterBadgeWithHint
              label={sectionChartMode === "incomplete" ? "2 Filters" : "1 Filter"}
              hintText={
                sectionChartMode === "incomplete"
                  ? "Filter 1: Completion status is Incomplete\nFilter 2: Grouped by section"
                  : "Filter 1: Grouped by section (all tasks)"
              }
              themeColors={themeColors}
            />

            <Pressable
              onPress={() =>
                setDrilldown({
                  title: "Tasks by section",
                  subtitle: `${formatTaskWord(
                    sectionChartMode === "incomplete"
                      ? incompleteTasks
                      : totalTasks
                  )}`,
                  tasks:
                    sectionChartMode === "incomplete"
                      ? incompleteList
                      : taskArray,
                  targetViewMode: "board",
                })
              }
              style={({ pressed }) => [
                styles.dashboardSeeAllBtn,
                {
                  borderColor,
                  backgroundColor: pressed ? subtleSurface : cardSurface,
                },
              ]}
            >
              <NativeText
                style={{ color: fieldText, fontSize: 11, fontWeight: "600" }}
              >
                See all
              </NativeText>
            </Pressable>
          </View>
        </View>

        {/* Right Card: Total tasks by completion status (Interactive SVG Donut) */}
        <View
          style={[
            styles.dashboardChartCard,
            isMobile && styles.dashboardChartCardMobile,
            {
              backgroundColor: cardSurface,
              borderColor:
                hoveredCardId === "donut"
                  ? isDarkmode
                    ? "#4A5168"
                    : "#CBD5E1"
                  : borderColor,
              zIndex: hoveredCardId === "donut" ? 400 : 1,
            },
          ]}
          {...(Platform.OS === "web"
            ? ({
                onMouseEnter: () => setHoveredCardId("donut"),
                onMouseLeave: () => {
                  setHoveredCardId((prev) => (prev === "donut" ? null : prev));
                  setHoveredDonutSlice(null);
                },
              } as any)
            : {})}
        >
          <DashboardCardHeader
            title="Total tasks by completion status"
            isCardHovered={hoveredCardId === "donut"}
            themeColors={themeColors}
            onExpand={() =>
              setDrilldown({
                title: "All tasks by completion status",
                subtitle: `${completedTasks} completed (${formatPct(
                  completedTasks,
                  totalTasks
                )}%) · ${incompleteTasks} incomplete (${formatPct(
                  incompleteTasks,
                  totalTasks
                )}%)`,
                tasks: taskArray,
                targetViewMode: "list",
              })
            }
            onToggleFilterMode={() =>
              setHoveredDonutSlice((prev) =>
                prev === "incomplete" ? "completed" : "incomplete"
              )
            }
            filterModeHint="Highlight slice"
            onMoreAction={() => onSelectViewMode("list")}
          />

          <View
            style={[
              styles.donutContentRow,
              isMobile && {
                flexWrap: "nowrap",
                justifyContent: "space-between",
                paddingHorizontal: 6,
                paddingVertical: 2,
                gap: 10,
              },
            ]}
          >
            <View
              style={[
                styles.donutSvgBox,
                { width: donutSize, height: donutSize },
              ]}
            >
              <Svg width={donutSize} height={donutSize} viewBox={`0 0 ${donutSize} ${donutSize}`}>
                {totalTasks === 0 ? (
                  <Circle
                    cx={donutCx}
                    cy={donutCy}
                    r={donutRadius}
                    stroke={isDarkmode ? "#2F3545" : "#E5E7EB"}
                    strokeWidth={donutStroke}
                    fill="transparent"
                  />
                ) : completedTasks === 0 ? (
                  <Circle
                    cx={donutCx}
                    cy={donutCy}
                    r={donutRadius}
                    stroke={
                      hoveredDonutSlice === "incomplete"
                        ? "#B8DC6A"
                        : "#C5E384"
                    }
                    strokeWidth={
                      hoveredDonutSlice === "incomplete"
                        ? donutStroke + 4
                        : donutStroke
                    }
                    fill="transparent"
                    onPress={() =>
                      setDrilldown({
                        title: "Incomplete tasks",
                        subtitle: `${formatTaskWord(incompleteTasks)} (100%)`,
                        tasks: incompleteList,
                        targetViewMode: "list",
                      })
                    }
                    {...(Platform.OS === "web"
                      ? ({
                          onMouseEnter: () =>
                            setHoveredDonutSlice("incomplete"),
                          onMouseLeave: () => setHoveredDonutSlice(null),
                        } as any)
                      : {})}
                  />
                ) : incompleteTasks === 0 ? (
                  <Circle
                    cx={donutCx}
                    cy={donutCy}
                    r={donutRadius}
                    stroke={
                      hoveredDonutSlice === "completed" ? "#9D8CF5" : "#B5A8F8"
                    }
                    strokeWidth={
                      hoveredDonutSlice === "completed"
                        ? donutStroke + 4
                        : donutStroke
                    }
                    fill="transparent"
                    onPress={() =>
                      setDrilldown({
                        title: "Completed tasks",
                        subtitle: `${formatTaskWord(completedTasks)} (100%)`,
                        tasks: completedList,
                        targetViewMode: "list",
                      })
                    }
                    {...(Platform.OS === "web"
                      ? ({
                          onMouseEnter: () => setHoveredDonutSlice("completed"),
                          onMouseLeave: () => setHoveredDonutSlice(null),
                        } as any)
                      : {})}
                  />
                ) : (
                  <>
                    {/* Completed Arc (Purple) */}
                    <Path
                      d={describeDonutArcPath(
                        donutCx,
                        donutCy,
                        donutRadius,
                        completedStart,
                        completedEnd
                      )}
                      stroke={
                        hoveredDonutSlice === "completed"
                          ? "#9A88F4"
                          : "#B5A8F8"
                      }
                      strokeWidth={
                        hoveredDonutSlice === "completed"
                          ? donutStroke + 4
                          : donutStroke
                      }
                      strokeLinecap="butt"
                      fill="none"
                      opacity={
                        hoveredDonutSlice && hoveredDonutSlice !== "completed"
                          ? 0.72
                          : 1
                      }
                      onPress={() =>
                        setDrilldown({
                          title: "Completed tasks",
                          subtitle: `${formatTaskWord(
                            completedTasks
                          )} (${formatPct(completedTasks, totalTasks)}%)`,
                          tasks: completedList,
                          targetViewMode: "list",
                        })
                      }
                      {...(Platform.OS === "web"
                        ? ({
                            onMouseEnter: () =>
                              setHoveredDonutSlice("completed"),
                            onMouseLeave: () => setHoveredDonutSlice(null),
                          } as any)
                        : {})}
                    />

                    {/* Incomplete Arc (Lime Green) */}
                    <Path
                      d={describeDonutArcPath(
                        donutCx,
                        donutCy,
                        donutRadius,
                        incompleteStart,
                        incompleteEnd
                      )}
                      stroke={
                        hoveredDonutSlice === "incomplete"
                          ? "#B7DC66"
                          : "#C5E384"
                      }
                      strokeWidth={
                        hoveredDonutSlice === "incomplete"
                          ? donutStroke + 4
                          : donutStroke
                      }
                      strokeLinecap="butt"
                      fill="none"
                      opacity={
                        hoveredDonutSlice && hoveredDonutSlice !== "incomplete"
                          ? 0.72
                          : 1
                      }
                      onPress={() =>
                        setDrilldown({
                          title: "Incomplete tasks",
                          subtitle: `${formatTaskWord(
                            incompleteTasks
                          )} (${formatPct(incompleteTasks, totalTasks)}%)`,
                          tasks: incompleteList,
                          targetViewMode: "list",
                        })
                      }
                      {...(Platform.OS === "web"
                        ? ({
                            onMouseEnter: () =>
                              setHoveredDonutSlice("incomplete"),
                            onMouseLeave: () => setHoveredDonutSlice(null),
                          } as any)
                        : {})}
                    />
                  </>
                )}

                {/* Dynamic On-Arc Slice Counts */}
                {completedTasks > 0 && completedSweep >= 22 ? (
                  <SvgText
                    x={completedLabelPt.x}
                    y={completedLabelPt.y + 4}
                    fill="#1E1F21"
                    fontSize="11"
                    fontWeight="700"
                    textAnchor="middle"
                  >
                    {completedTasks}
                  </SvgText>
                ) : null}
                {incompleteTasks > 0 && 360 - completedSweep >= 22 ? (
                  <SvgText
                    x={incompleteLabelPt.x}
                    y={incompleteLabelPt.y + 4}
                    fill="#1E1F21"
                    fontSize="11"
                    fontWeight="700"
                    textAnchor="middle"
                  >
                    {incompleteTasks}
                  </SvgText>
                ) : null}
              </Svg>

              {/* Center Total Count */}
              <View pointerEvents="none" style={styles.donutCenterOverlay}>
                <NativeText
                  style={{
                    color: fieldText,
                    fontSize: 22,
                    fontWeight: "700",
                  }}
                >
                  {totalTasks}
                </NativeText>
              </View>

              {/* Floating Asana Hover Tooltip beside Active Slice */}
              {hoveredDonutSlice ? (
                <DashboardTooltipCard
                  title={
                    hoveredDonutSlice === "completed"
                      ? "Completed"
                      : "Incomplete"
                  }
                  lines={[
                    hoveredDonutSlice === "completed"
                      ? `${formatTaskWord(completedTasks)} (${formatPct(
                          completedTasks,
                          totalTasks
                        )}%)`
                      : `${formatTaskWord(incompleteTasks)} (${formatPct(
                          incompleteTasks,
                          totalTasks
                        )}%)`,
                  ]}
                  isDarkmode={isDarkmode}
                  style={
                    hoveredDonutSlice === "completed"
                      ? { top: 18, right: -26, minWidth: 122, zIndex: 999 }
                      : { top: 44, left: -24, minWidth: 122, zIndex: 999 }
                  }
                />
              ) : null}
            </View>

            {/* Interactive Legend */}
            <View style={styles.donutLegendCol}>
              <View
                {...(Platform.OS === "web"
                  ? ({
                      onMouseEnter: () => setHoveredDonutSlice("completed"),
                      onMouseLeave: () => setHoveredDonutSlice(null),
                    } as any)
                  : {})}
              >
                <Pressable
                  onPress={() =>
                    setDrilldown({
                      title: "Completed tasks",
                      subtitle: `${formatTaskWord(
                        completedTasks
                      )} (${formatPct(completedTasks, totalTasks)}%)`,
                      tasks: completedList,
                      targetViewMode: "list",
                    })
                  }
                  style={[
                    styles.donutLegendItem,
                    hoveredDonutSlice === "completed" && {
                      backgroundColor: subtleSurface,
                    },
                  ]}
                >
                  <View
                    style={[
                      styles.legendColorSquare,
                      { backgroundColor: "#B5A8F8" },
                    ]}
                  />
                  <NativeText
                    style={{
                      color:
                        hoveredDonutSlice === "completed"
                          ? fieldText
                          : mutedText,
                      fontSize: 12,
                      fontWeight:
                        hoveredDonutSlice === "completed" ? "600" : "400",
                    }}
                  >
                    {isMobile ? `Completed (${completedTasks})` : "Completed"}
                  </NativeText>
                </Pressable>
              </View>

              <View
                {...(Platform.OS === "web"
                  ? ({
                      onMouseEnter: () => setHoveredDonutSlice("incomplete"),
                      onMouseLeave: () => setHoveredDonutSlice(null),
                    } as any)
                  : {})}
              >
                <Pressable
                  onPress={() =>
                    setDrilldown({
                      title: "Incomplete tasks",
                      subtitle: `${formatTaskWord(
                        incompleteTasks
                      )} (${formatPct(incompleteTasks, totalTasks)}%)`,
                      tasks: incompleteList,
                      targetViewMode: "list",
                    })
                  }
                  style={[
                    styles.donutLegendItem,
                    hoveredDonutSlice === "incomplete" && {
                      backgroundColor: subtleSurface,
                    },
                  ]}
                >
                  <View
                    style={[
                      styles.legendColorSquare,
                      { backgroundColor: "#C5E384" },
                    ]}
                  />
                  <NativeText
                    style={{
                      color:
                        hoveredDonutSlice === "incomplete"
                          ? fieldText
                          : mutedText,
                      fontSize: 12,
                      fontWeight:
                        hoveredDonutSlice === "incomplete" ? "600" : "400",
                    }}
                  >
                    {isMobile
                      ? `Incomplete (${incompleteTasks})`
                      : "Incomplete"}
                  </NativeText>
                </Pressable>
              </View>
            </View>
          </View>

          <View
            style={[
              styles.dashboardCardFooter,
              { borderTopColor: gridLineStroke },
            ]}
          >
            <FilterBadgeWithHint
              label="1 Filter"
              hintText="Grouped by Completion status (Completed vs Incomplete)"
              themeColors={themeColors}
            />

            <Pressable
              onPress={() =>
                setDrilldown({
                  title: "All tasks by completion status",
                  subtitle: `${completedTasks} completed · ${incompleteTasks} incomplete`,
                  tasks: taskArray,
                  targetViewMode: "list",
                })
              }
              style={({ pressed }) => [
                styles.dashboardSeeAllBtn,
                {
                  borderColor,
                  backgroundColor: pressed ? subtleSurface : cardSurface,
                },
              ]}
            >
              <NativeText
                style={{ color: fieldText, fontSize: 11, fontWeight: "600" }}
              >
                See all
              </NativeText>
            </Pressable>
          </View>
        </View>
      </View>

      {/* Row 3: [Total upcoming tasks by assignee] & [Task completion over time] */}
      <View
        style={[
          isMobile ? styles.dashboardTwoColRowMobile : styles.dashboardTwoColRow,
          {
            zIndex:
              hoveredCardId === "assignee" || hoveredCardId === "trend"
                ? 300
                : 5,
          },
        ]}
      >
        {/* Bottom-Left Card: Total upcoming tasks by assignee */}
        <View
          style={[
            styles.dashboardChartCard,
            isMobile && styles.dashboardChartCardMobile,
            {
              backgroundColor: cardSurface,
              borderColor:
                hoveredCardId === "assignee"
                  ? isDarkmode
                    ? "#4A5168"
                    : "#CBD5E1"
                  : borderColor,
              zIndex: hoveredCardId === "assignee" ? 400 : 1,
            },
          ]}
          {...(Platform.OS === "web"
            ? ({
                onMouseEnter: () => setHoveredCardId("assignee"),
                onMouseLeave: () => {
                  setHoveredCardId((prev) =>
                    prev === "assignee" ? null : prev
                  );
                  setHoveredLollipopIdx(null);
                },
              } as any)
            : {})}
        >
          <DashboardCardHeader
            title="Total upcoming tasks by assignee"
            isCardHovered={hoveredCardId === "assignee"}
            themeColors={themeColors}
            onExpand={() =>
              setDrilldown({
                title: "Upcoming tasks by assignee",
                subtitle: `${formatTaskWord(upcomingIncomplete.length)} upcoming`,
                tasks: upcomingIncomplete,
                targetViewMode: "list",
              })
            }
            onMoreAction={() => onSelectViewMode("list")}
          />

          <View
            style={[
              styles.lollipopPlotWrap,
              isMobile && { height: 128 },
            ]}
          >
            <View style={styles.lollipopStemsRow}>
              {lollipopSlots.map((item, idx) => {
                const isStemHovered = hoveredLollipopIdx === idx;
                const maxStem = isMobile ? 76 : 102;
                const stemHeight = !item.isPlaceholder
                  ? Math.max(32, Math.round((item.count / lollipopMax) * maxStem))
                  : Math.max(34, (isMobile ? 74 : 98) - idx * (isMobile ? 6 : 8));

                const dotColor = !item.isPlaceholder
                  ? isStemHovered
                    ? "#7C66EE"
                    : "#B5A8F8"
                  : isStemHovered
                  ? isDarkmode
                    ? "#64748B"
                    : "#94A3B8"
                  : isDarkmode
                  ? "#475569"
                  : "#CBD5E1";

                const stemColor = !item.isPlaceholder
                  ? isStemHovered
                    ? "rgba(124, 102, 238, 0.45)"
                    : "rgba(181, 168, 248, 0.34)"
                  : isDarkmode
                  ? "#2B303C"
                  : "#EDF0F5";

                return (
                  <View
                    key={item.key}
                    style={[
                      styles.lollipopCol,
                      { zIndex: isStemHovered ? 500 : 1 },
                    ]}
                    {...(Platform.OS === "web"
                      ? ({
                          onMouseEnter: () => setHoveredLollipopIdx(idx),
                          onMouseLeave: () =>
                            setHoveredLollipopIdx((prev) =>
                              prev === idx ? null : prev
                            ),
                        } as any)
                      : {})}
                  >
                    <Pressable
                      onPress={() => {
                        if (item.isPlaceholder) {
                          if (Platform.OS !== "web") {
                            setHoveredLollipopIdx((prev) =>
                              prev === idx ? null : idx
                            );
                          }
                          return;
                        }
                        setDrilldown({
                          title: `Upcoming tasks — ${item.name}`,
                          subtitle: `${formatTaskWord(item.count)} (${formatPct(
                            item.count,
                            upcomingIncomplete.length
                          )}% of upcoming)`,
                          tasks: item.tasks,
                          targetViewMode: "list",
                        });
                      }}
                      style={styles.lollipopColInner}
                    >
                      <View
                        style={[
                          styles.lollipopCircleNode,
                          {
                            backgroundColor: dotColor,
                            transform: [{ scale: isStemHovered ? 1.18 : 1 }],
                          },
                        ]}
                      >
                        {!item.isPlaceholder ? (
                          <NativeText
                            style={{
                              color: "#1E1F21",
                              fontSize: 9,
                              fontWeight: "800",
                            }}
                          >
                            {item.count}
                          </NativeText>
                        ) : null}
                      </View>
                      <View
                        style={[
                          styles.lollipopStemBar,
                          { height: stemHeight, backgroundColor: stemColor },
                        ]}
                      />
                      <View
                        style={[
                          styles.lollipopBasePill,
                          {
                            backgroundColor: !item.isPlaceholder
                              ? isStemHovered
                                ? "#8D7AF3"
                                : "rgba(181, 168, 248, 0.55)"
                              : isDarkmode
                              ? "#2E3340"
                              : "#E2E8F0",
                          },
                        ]}
                      />
                      {hasRealUpcoming ? (
                        <NativeText
                          numberOfLines={1}
                          style={{
                            color: isStemHovered ? fieldText : mutedText,
                            fontSize: 9.5,
                            marginTop: 4,
                            maxWidth: 50,
                            textAlign: "center",
                            opacity: item.isPlaceholder ? 0 : 1,
                          }}
                        >
                          {item.name}
                        </NativeText>
                      ) : null}
                    </Pressable>

                    {isStemHovered ? (
                      <DashboardTooltipCard
                        title={
                          item.isPlaceholder ? "Empty assignee slot" : item.name
                        }
                        lines={
                          item.isPlaceholder
                            ? ["Assign upcoming tasks to populate"]
                            : [
                                `${formatTaskWord(item.count)} (${formatPct(
                                  item.count,
                                  upcomingIncomplete.length
                                )}%)`,
                                item.earliestDue
                                  ? `Next due: ${item.earliestDue}`
                                  : "Click to inspect tasks",
                              ]
                        }
                        isDarkmode={isDarkmode}
                        style={{
                          bottom: Math.min(118, stemHeight + 28),
                          left: idx >= 4 ? undefined : -18,
                          right: idx >= 4 ? -18 : undefined,
                          minWidth: 152,
                          zIndex: 999,
                        }}
                      />
                    ) : null}
                  </View>
                );
              })}
            </View>
          </View>

          <View
            style={[
              styles.dashboardCardFooter,
              { borderTopColor: gridLineStroke },
            ]}
          >
            <FilterBadgeWithHint
              label="2 Filters"
              hintText="Filter 1: Completion status is Incomplete\nFilter 2: Due date is Today or upcoming"
              themeColors={themeColors}
            />

            <Pressable
              onPress={() =>
                setDrilldown({
                  title: "Upcoming tasks by assignee",
                  subtitle: `${formatTaskWord(upcomingIncomplete.length)} upcoming`,
                  tasks: upcomingIncomplete,
                  targetViewMode: "list",
                })
              }
              style={({ pressed }) => [
                styles.dashboardSeeAllBtn,
                {
                  borderColor,
                  backgroundColor: pressed ? subtleSurface : cardSurface,
                },
              ]}
            >
              <NativeText
                style={{ color: fieldText, fontSize: 11, fontWeight: "600" }}
              >
                See all
              </NativeText>
            </Pressable>
          </View>
        </View>

        {/* Bottom-Right Card: Task completion over time (Interactive Area Chart) */}
        <View
          style={[
            styles.dashboardChartCard,
            isMobile && styles.dashboardChartCardMobile,
            {
              backgroundColor: cardSurface,
              borderColor:
                hoveredCardId === "trend"
                  ? isDarkmode
                    ? "#4A5168"
                    : "#CBD5E1"
                  : borderColor,
              zIndex: hoveredCardId === "trend" ? 400 : 1,
            },
          ]}
          {...(Platform.OS === "web"
            ? ({
                onMouseEnter: () => setHoveredCardId("trend"),
                onMouseLeave: () => {
                  setHoveredCardId((prev) => (prev === "trend" ? null : prev));
                  setHoveredTrendIdx(null);
                },
              } as any)
            : {})}
        >
          <DashboardCardHeader
            title="Task completion over time"
            isCardHovered={hoveredCardId === "trend"}
            themeColors={themeColors}
            onExpand={() =>
              setDrilldown({
                title: "Task completion over time (last 14 days)",
                subtitle: `Current total: ${totalTasks} · Completed: ${completedTasks}`,
                tasks: taskArray,
                targetViewMode: "list",
              })
            }
            onMoreAction={() => onSelectViewMode("list")}
          />

          <View style={styles.sectionChartOuter}>
            {!isMobile ? (
              <View style={styles.yAxisTitleContainer}>
                <NativeText
                  style={[styles.yAxisTitleText, { color: mutedText }]}
                >
                  Task count
                </NativeText>
              </View>
            ) : null}

            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ flexGrow: 1 }}
              style={{ flex: 1 }}
            >
              <View style={{ position: "relative", width: svgWidth }}>
                <Svg
                  width={svgWidth}
                  height={svgHeight}
                  viewBox={`0 0 ${svgWidth} ${svgHeight}`}
                >
                  {/* Y-axis ticks & gridlines */}
                  {trendAxis.ticks.map((tick) => {
                    const yPos = getY(tick);
                    return (
                      <React.Fragment key={`ty-${tick}`}>
                        <Line
                          x1={chartLeft}
                          y1={yPos}
                          x2={chartRight}
                          y2={yPos}
                          stroke={tick === 0 ? axisLineStroke : gridLineStroke}
                          strokeWidth="1"
                        />
                        <SvgText
                          x={chartLeft - 8}
                          y={yPos + 3.5}
                          fill={mutedText}
                          fontSize="10"
                          textAnchor="end"
                        >
                          {tick}
                        </SvgText>
                      </React.Fragment>
                    );
                  })}

                  {/* Dual Layered Area Polygons */}
                  <Polygon
                    points={totalPolygonPoints}
                    fill={
                      isDarkmode ? "rgba(181, 168, 248, 0.24)" : "#E8E5FE"
                    }
                  />
                  <Polygon points={completedPolygonPoints} fill="#8D7AF3" />

                  {/* Inline Value Labels Along Ridges */}
                  {trendDays.map((d, idx) => {
                    const xPos = getX(idx);
                    const totalY = getY(d.totalCount);
                    const compY = getY(d.completedCount);
                    return (
                      <React.Fragment key={`tv-${d.dateLabel}`}>
                        <SvgText
                          x={xPos}
                          y={Math.max(12, totalY - 6)}
                          fill={
                            hoveredTrendIdx === idx ? "#7C66EE" : fieldText
                          }
                          fontSize="9.5"
                          fontWeight="700"
                          textAnchor="middle"
                        >
                          {d.totalCount}
                        </SvgText>
                        {d.completedCount > 0 ? (
                          <SvgText
                            x={xPos}
                            y={Math.min(chartBottom - 3, compY + 11)}
                            fill="#FFFFFF"
                            fontSize="9"
                            fontWeight="700"
                            textAnchor="middle"
                          >
                            {d.completedCount}
                          </SvgText>
                        ) : null}
                      </React.Fragment>
                    );
                  })}

                  {/* Active Hover Crosshair & Highlight Dots */}
                  {hoveredTrendIdx !== null && hoveredTrendDay ? (
                    <>
                      <Line
                        x1={getX(hoveredTrendIdx)}
                        y1={chartTop - 4}
                        x2={getX(hoveredTrendIdx)}
                        y2={chartBottom}
                        stroke="#7C66EE"
                        strokeWidth="1.2"
                        strokeDasharray="3 3"
                      />
                      <Circle
                        cx={getX(hoveredTrendIdx)}
                        cy={getY(hoveredTrendDay.totalCount)}
                        r={4.5}
                        fill="#FFFFFF"
                        stroke="#8D7AF3"
                        strokeWidth={2}
                      />
                      <Circle
                        cx={getX(hoveredTrendIdx)}
                        cy={getY(hoveredTrendDay.completedCount)}
                        r={4.5}
                        fill="#7C66EE"
                        stroke="#FFFFFF"
                        strokeWidth={1.8}
                      />
                    </>
                  ) : null}
                </Svg>

                {/* Interactive Transparent Hover/Tap Column Overlay */}
                <View
                  style={[
                    styles.trendHoverOverlay,
                    { width: svgWidth, height: svgHeight },
                  ]}
                >
                  {trendDays.map((d, idx) => {
                    const colWidth = plotW / Math.max(1, trendDays.length - 1);
                    const colLeft = getX(idx) - colWidth / 2;
                    return (
                      <View
                        key={`thov-${d.dateLabel}`}
                        style={{
                          position: "absolute",
                          top: 0,
                          bottom: 0,
                          left: colLeft,
                          width: colWidth,
                        }}
                        {...(Platform.OS === "web"
                          ? ({
                              onMouseEnter: () => setHoveredTrendIdx(idx),
                              onMouseLeave: () =>
                                setHoveredTrendIdx((prev) =>
                                  prev === idx ? null : prev
                                ),
                            } as any)
                          : {})}
                      >
                        <Pressable
                          accessibilityLabel={`Inspect ${d.fullDateLabel}`}
                          onPress={() => {
                            if (Platform.OS !== "web" && hoveredTrendIdx !== idx) {
                              setHoveredTrendIdx(idx);
                              return;
                            }
                            setDrilldown({
                              title: `Tasks as of ${d.fullDateLabel}`,
                              subtitle: `Total: ${d.totalCount} · Completed: ${d.completedCount} (${formatPct(
                                d.completedCount,
                                d.totalCount
                              )}%)`,
                              tasks: d.tasksAtDay,
                              targetViewMode: "list",
                            });
                          }}
                          style={{ flex: 1 }}
                        />
                      </View>
                    );
                  })}
                </View>

                {/* Floating Asana Hover Tooltip for Active Date */}
                {hoveredTrendIdx !== null && hoveredTrendDay ? (
                  <DashboardTooltipCard
                    title={hoveredTrendDay.fullDateLabel}
                    lines={[
                      `Total: ${formatTaskWord(hoveredTrendDay.totalCount)}`,
                      `Completed: ${hoveredTrendDay.completedCount} (${formatPct(
                        hoveredTrendDay.completedCount,
                        hoveredTrendDay.totalCount
                      )}%)`,
                      `Incomplete: ${hoveredTrendDay.incompleteCount}`,
                    ]}
                    isDarkmode={isDarkmode}
                    style={{
                      top: 8,
                      left:
                        hoveredTrendIdx >= trendDays.length - 5
                          ? Math.max(8, getX(hoveredTrendIdx) - 168)
                          : Math.min(svgWidth - 166, getX(hoveredTrendIdx) + 10),
                      minWidth: 152,
                      zIndex: 999,
                    }}
                  />
                ) : null}

                {/* Slanted Date X-Axis */}
                <View
                  style={[
                    styles.trendXAxisRow,
                    {
                      width: svgWidth,
                      paddingLeft: chartLeft - 10,
                      paddingRight: 4,
                    },
                  ]}
                >
                  {trendDays.map((d, idx) => {
                    const showDateLabel =
                      !isMobile ||
                      idx % 2 === 0 ||
                      idx === trendDays.length - 1;
                    return (
                      <View key={d.dateLabel} style={styles.trendDayLabelCol}>
                        {showDateLabel ? (
                          <NativeText
                            style={{
                              color:
                                hoveredTrendIdx === idx ? fieldText : mutedText,
                              fontSize: isMobile ? 8.5 : 9,
                              fontWeight:
                                hoveredTrendIdx === idx ? "700" : "400",
                              transform: [{ rotate: "-35deg" }],
                            }}
                          >
                            {d.dateLabel}
                          </NativeText>
                        ) : null}
                      </View>
                    );
                  })}
                </View>
              </View>
            </ScrollView>
          </View>

          <View style={styles.areaLegendRow}>
            <View style={styles.areaLegendItem}>
              <View
                style={[
                  styles.legendColorSquare,
                  {
                    backgroundColor: isDarkmode
                      ? "rgba(181, 168, 248, 0.35)"
                      : "#E8E5FE",
                  },
                ]}
              />
              <NativeText style={{ color: mutedText, fontSize: 11 }}>
                Total
              </NativeText>
            </View>

            <View style={styles.areaLegendItem}>
              <View
                style={[
                  styles.legendColorSquare,
                  { backgroundColor: "#8D7AF3" },
                ]}
              />
              <NativeText style={{ color: mutedText, fontSize: 11 }}>
                Completed
              </NativeText>
            </View>
          </View>

          <View
            style={[
              styles.dashboardCardFooter,
              { borderTopColor: gridLineStroke },
            ]}
          >
            <FilterBadgeWithHint
              label="No filters"
              hintText="Cumulative 14-day history across all tasks"
              themeColors={themeColors}
            />

            <Pressable
              onPress={() =>
                setDrilldown({
                  title: "All tasks (14-day history)",
                  subtitle: `${completedTasks} completed of ${totalTasks} total tasks`,
                  tasks: taskArray,
                  targetViewMode: "list",
                })
              }
              style={({ pressed }) => [
                styles.dashboardSeeAllBtn,
                {
                  borderColor,
                  backgroundColor: pressed ? subtleSurface : cardSurface,
                },
              ]}
            >
              <NativeText
                style={{ color: fieldText, fontSize: 11, fontWeight: "600" }}
              >
                See all
              </NativeText>
            </Pressable>
          </View>
        </View>
      </View>

      {/* Optional Extra Widgets Toggled via "+ Add widget" */}
      {activeExtraWidgets.length > 0 ? (
        <View
          style={[
            isMobile
              ? styles.dashboardTwoColRowMobile
              : styles.dashboardTwoColRow,
            { zIndex: 20 },
          ]}
        >
          {activeExtraWidgets.includes("priority") ? (
            <View
              style={[
                styles.dashboardChartCard,
                isMobile && styles.dashboardChartCardMobile,
                { backgroundColor: cardSurface, borderColor },
              ]}
            >
              <DashboardCardHeader
                title="Tasks by priority"
                isCardHovered={true}
                themeColors={themeColors}
                onExpand={() =>
                  setDrilldown({
                    title: "Tasks by priority",
                    subtitle: `${formatTaskWord(totalTasks)} grouped by priority`,
                    tasks: taskArray,
                    targetViewMode: "list",
                  })
                }
                onMoreAction={() => toggleExtraWidget("priority")}
              />
              <View style={{ gap: 10, paddingVertical: 8 }}>
                {priorityBars.map((pb) => {
                  const pct = formatPct(pb.count, totalTasks);
                  const barKey = `pri-${pb.key}`;
                  const isHov = hoveredExtraBarKey === barKey;
                  const barColor =
                    pb.key === "Urgent"
                      ? "#DC4C3E"
                      : pb.key === "High"
                      ? "#F59E0B"
                      : pb.key === "Medium"
                      ? "#8D7AF3"
                      : "#38BDF8";
                  return (
                    <View
                      key={barKey}
                      style={{ position: "relative", zIndex: isHov ? 200 : 1 }}
                      {...(Platform.OS === "web"
                        ? ({
                            onMouseEnter: () => setHoveredExtraBarKey(barKey),
                            onMouseLeave: () => setHoveredExtraBarKey(null),
                          } as any)
                        : {})}
                    >
                      <Pressable
                        onPress={() =>
                          setDrilldown({
                            title: `${pb.label} priority tasks`,
                            subtitle: `${formatTaskWord(pb.count)} (${pct}%)`,
                            tasks: pb.tasks,
                            targetViewMode: "list",
                          })
                        }
                      >
                        <View style={styles.horizBarLabelRow}>
                          <NativeText
                            style={{
                              color: fieldText,
                              fontSize: 12.5,
                              fontWeight: "600",
                            }}
                          >
                            {pb.label}
                          </NativeText>
                          <NativeText
                            style={{ color: mutedText, fontSize: 12 }}
                          >
                            {pb.count} ({pct}%)
                          </NativeText>
                        </View>
                        <View
                          style={[
                            styles.horizBarTrack,
                            { backgroundColor: subtleSurface },
                          ]}
                        >
                          <View
                            style={[
                              styles.horizBarFill,
                              {
                                width: `${Math.max(pb.count > 0 ? 6 : 0, pct)}%`,
                                backgroundColor: barColor,
                              },
                            ]}
                          />
                        </View>
                      </Pressable>
                      {isHov ? (
                        <DashboardTooltipCard
                          title={`${pb.label} priority`}
                          lines={[
                            `${formatTaskWord(pb.count)} (${pct}%)`,
                            "Click to inspect tasks",
                          ]}
                          isDarkmode={isDarkmode}
                          style={{ top: -46, right: 0, zIndex: 999 }}
                        />
                      ) : null}
                    </View>
                  );
                })}
              </View>
            </View>
          ) : null}

          {activeExtraWidgets.includes("category") ? (
            <View
              style={[
                styles.dashboardChartCard,
                isMobile && styles.dashboardChartCardMobile,
                { backgroundColor: cardSurface, borderColor },
              ]}
            >
              <DashboardCardHeader
                title="Tasks by category"
                isCardHovered={true}
                themeColors={themeColors}
                onExpand={() =>
                  setDrilldown({
                    title: "Tasks by category",
                    subtitle: `${formatTaskWord(totalTasks)} across ${categoryBars.length} categories`,
                    tasks: taskArray,
                    targetViewMode: "list",
                  })
                }
                onMoreAction={() => toggleExtraWidget("category")}
              />
              <View style={{ gap: 10, paddingVertical: 8 }}>
                {categoryBars.map((cb) => {
                  const pct = formatPct(cb.count, totalTasks);
                  const barKey = `cat-${cb.key}`;
                  const isHov = hoveredExtraBarKey === barKey;
                  return (
                    <View
                      key={barKey}
                      style={{ position: "relative", zIndex: isHov ? 200 : 1 }}
                      {...(Platform.OS === "web"
                        ? ({
                            onMouseEnter: () => setHoveredExtraBarKey(barKey),
                            onMouseLeave: () => setHoveredExtraBarKey(null),
                          } as any)
                        : {})}
                    >
                      <Pressable
                        onPress={() =>
                          setDrilldown({
                            title: `Category: ${cb.label}`,
                            subtitle: `${formatTaskWord(cb.count)} (${pct}%)`,
                            tasks: cb.tasks,
                            targetViewMode: "list",
                          })
                        }
                      >
                        <View style={styles.horizBarLabelRow}>
                          <NativeText
                            style={{
                              color: fieldText,
                              fontSize: 12.5,
                              fontWeight: "600",
                            }}
                          >
                            {cb.label}
                          </NativeText>
                          <NativeText
                            style={{ color: mutedText, fontSize: 12 }}
                          >
                            {cb.count} ({pct}%)
                          </NativeText>
                        </View>
                        <View
                          style={[
                            styles.horizBarTrack,
                            { backgroundColor: subtleSurface },
                          ]}
                        >
                          <View
                            style={[
                              styles.horizBarFill,
                              {
                                width: `${Math.max(cb.count > 0 ? 6 : 0, pct)}%`,
                                backgroundColor: "#B5A8F8",
                              },
                            ]}
                          />
                        </View>
                      </Pressable>
                      {isHov ? (
                        <DashboardTooltipCard
                          title={cb.label}
                          lines={[
                            `${formatTaskWord(cb.count)} (${pct}%)`,
                            "Click to inspect tasks",
                          ]}
                          isDarkmode={isDarkmode}
                          style={{ top: -46, right: 0, zIndex: 999 }}
                        />
                      ) : null}
                    </View>
                  );
                })}
              </View>
            </View>
          ) : null}
        </View>
      ) : null}

      {/* Anchored "+ Add widget" Popover Modal */}
      {addWidgetAnchor ? (
        <Modal
          transparent
          statusBarTranslucent
          visible
          animationType="fade"
          onRequestClose={() => setAddWidgetAnchor(null)}
        >
          <View style={styles.drillModalRoot}>
            <Pressable
              accessibilityLabel="Close widget picker"
              onPress={() => setAddWidgetAnchor(null)}
              style={styles.widgetPopoverBackdrop}
            />
            <View
              style={[
                styles.widgetPopoverCard,
                {
                  top: addWidgetAnchor.y + addWidgetAnchor.height + 6,
                  left: Math.max(
                    12,
                    Math.min(addWidgetAnchor.x, windowWidth - 232)
                  ),
                  backgroundColor: cardSurface,
                  borderColor,
                },
              ]}
            >
              <Pressable
                onPress={() => {
                  toggleExtraWidget("priority");
                  setAddWidgetAnchor(null);
                }}
                style={({ pressed }) => [
                  styles.widgetMenuRow,
                  pressed && { backgroundColor: subtleSurface },
                ]}
              >
                <Ionicons
                  name={
                    activeExtraWidgets.includes("priority")
                      ? "checkbox"
                      : "square-outline"
                  }
                  size={16}
                  color={
                    activeExtraWidgets.includes("priority")
                      ? "#7C66EE"
                      : mutedText
                  }
                  style={{ marginRight: 8 }}
                />
                <NativeText style={{ color: fieldText, fontSize: 13 }}>
                  Tasks by priority
                </NativeText>
              </Pressable>

              <Pressable
                onPress={() => {
                  toggleExtraWidget("category");
                  setAddWidgetAnchor(null);
                }}
                style={({ pressed }) => [
                  styles.widgetMenuRow,
                  pressed && { backgroundColor: subtleSurface },
                ]}
              >
                <Ionicons
                  name={
                    activeExtraWidgets.includes("category")
                      ? "checkbox"
                      : "square-outline"
                  }
                  size={16}
                  color={
                    activeExtraWidgets.includes("category")
                      ? "#7C66EE"
                      : mutedText
                  }
                  style={{ marginRight: 8 }}
                />
                <NativeText style={{ color: fieldText, fontSize: 13 }}>
                  Tasks by category
                </NativeText>
              </Pressable>

              {canEditTasks ? (
                <>
                  <View
                    style={{
                      height: 1,
                      backgroundColor: borderColor,
                      marginVertical: 4,
                    }}
                  />

                  <Pressable
                    onPress={() => {
                      setAddWidgetAnchor(null);
                      onNavigateAdd();
                    }}
                    style={({ pressed }) => [
                      styles.widgetMenuRow,
                      pressed && { backgroundColor: subtleSurface },
                    ]}
                  >
                    <Ionicons
                      name="add-circle-outline"
                      size={16}
                      color="#E75246"
                      style={{ marginRight: 8 }}
                    />
                    <NativeText
                      style={{
                        color: "#E75246",
                        fontSize: 13,
                        fontWeight: "600",
                      }}
                    >
                      New task
                    </NativeText>
                  </Pressable>
                </>
              ) : null}
            </View>
          </View>
        </Modal>
      ) : null}

      {/* Drill-Down Task List Modal */}
      {drilldown ? (
        <DashboardDrilldownModal
          drilldown={drilldown}
          themeColors={themeColors}
          onClose={() => setDrilldown(null)}
          onSelectViewMode={onSelectViewMode}
          onOpenDetail={onOpenDetail}
        />
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  dashboardPageContent: {
    padding: 16,
    paddingBottom: 96,
    gap: 14,
  },
  dashboardTopActionRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  dashboardAddWidgetBtn: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 6,
    borderWidth: 1,
  },
  dashboardKpiGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 12,
  },
  mobileKpiGrid: {
    gap: 10,
  },
  mobileKpiRow: {
    flexDirection: "row",
    gap: 10,
  },
  mobileKpiCard: {
    flex: 1,
    minWidth: 0,
    borderRadius: 10,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 11,
    position: "relative",
    overflow: "visible",
  },
  mobileKpiAccentDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
  },
  mobileKpiBigNumber: {
    fontSize: 28,
    fontWeight: "600",
    textAlign: "center",
    marginVertical: 6,
  },
  dashboardKpiCard: {
    flex: 1,
    minWidth: 145,
    borderRadius: 10,
    borderWidth: 1,
    padding: 16,
    justifyContent: "space-between",
    position: "relative",
    overflow: "visible",
  },
  kpiMainClickArea: {
    width: "100%",
  },
  kpiTopHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 6,
  },
  dashboardKpiBigNumber: {
    fontSize: 34,
    fontWeight: "500",
    textAlign: "center",
    marginVertical: 14,
  },
  dashboardFilterFootRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 2,
  },
  dashboardTwoColRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 14,
  },
  dashboardTwoColRowMobile: {
    flexDirection: "column",
    gap: 10,
  },
  dashboardChartCard: {
    flex: 1,
    minWidth: 280,
    borderRadius: 10,
    borderWidth: 1,
    padding: 16,
    justifyContent: "space-between",
    position: "relative",
    overflow: "visible",
  },
  dashboardChartCardMobile: {
    flex: undefined,
    width: "100%",
    minWidth: 0,
    padding: 13,
  },
  cardHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 14,
    gap: 8,
    zIndex: 40,
  },
  cardHeaderTitleWrap: {
    flexDirection: "row",
    alignItems: "center",
    flex: 1,
    minWidth: 0,
  },
  cardActionPill: {
    flexDirection: "row",
    alignItems: "center",
    borderRadius: 6,
    borderWidth: 1,
    padding: 2,
    gap: 2,
  },
  cardActionBtn: {
    width: 24,
    height: 24,
    borderRadius: 4,
    alignItems: "center",
    justifyContent: "center",
  },
  microActionHint: {
    position: "absolute",
    top: 32,
    right: 0,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 5,
    zIndex: 999,
  },
  floatingTooltipCard: {
    position: "absolute",
    borderRadius: 8,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 8,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.16,
    shadowRadius: 14,
    elevation: 18,
  },
  filterHintTooltip: {
    position: "absolute",
    bottom: 24,
    left: 0,
    minWidth: 180,
    maxWidth: 250,
    borderRadius: 6,
    paddingHorizontal: 9,
    paddingVertical: 6,
    zIndex: 999,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.2,
    shadowRadius: 10,
    elevation: 14,
  },
  sectionChartOuter: {
    flexDirection: "row",
    alignItems: "stretch",
  },
  yAxisTitleContainer: {
    width: 18,
    alignItems: "center",
    justifyContent: "center",
    marginRight: 2,
  },
  yAxisTitleText: {
    fontSize: 10,
    width: 72,
    textAlign: "center",
    transform: [{ rotate: "-90deg" }],
  },
  sectionBarChartWrap: {
    flexDirection: "row",
    height: 150,
    alignItems: "stretch",
  },
  yAxisLabelCol: {
    width: 24,
    justifyContent: "space-between",
    alignItems: "flex-end",
    paddingRight: 6,
  },
  sectionBarPlotArea: {
    flex: 1,
    position: "relative",
    justifyContent: "flex-end",
  },
  horizontalGridLine: {
    position: "absolute",
    left: 0,
    right: 0,
    borderBottomWidth: 1,
  },
  sectionBarsRow: {
    flexDirection: "row",
    alignItems: "flex-end",
    justifyContent: "space-around",
    height: "100%",
    paddingHorizontal: 10,
  },
  sectionBarCol: {
    flex: 1,
    height: "100%",
    alignItems: "center",
    justifyContent: "flex-end",
    borderRadius: 6,
    position: "relative",
  },
  sectionBarPressable: {
    width: "100%",
    height: "100%",
    alignItems: "center",
    justifyContent: "flex-end",
  },
  purpleVerticalBar: {
    width: 28,
    borderTopLeftRadius: 3,
    borderTopRightRadius: 3,
  },
  sectionXAxisRow: {
    flexDirection: "row",
    justifyContent: "space-around",
    paddingLeft: 24,
    marginTop: 14,
    marginBottom: 14,
  },
  sectionXLabelCell: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  dashboardCardFooter: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderTopWidth: 1,
    paddingTop: 10,
    marginTop: 10,
  },
  dashboardSeeAllBtn: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 6,
    borderWidth: 1,
  },
  donutContentRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-around",
    flexWrap: "wrap",
    paddingVertical: 6,
    gap: 14,
  },
  donutSvgBox: {
    width: 180,
    height: 180,
    alignItems: "center",
    justifyContent: "center",
    position: "relative",
    overflow: "visible",
  },
  donutCenterOverlay: {
    position: "absolute",
    alignItems: "center",
    justifyContent: "center",
  },
  donutLegendCol: {
    gap: 6,
  },
  donutLegendItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 6,
  },
  legendColorSquare: {
    width: 10,
    height: 10,
    borderRadius: 2,
  },
  lollipopPlotWrap: {
    height: 162,
    justifyContent: "flex-end",
    paddingVertical: 6,
  },
  lollipopStemsRow: {
    flexDirection: "row",
    alignItems: "flex-end",
    justifyContent: "space-around",
    paddingHorizontal: 8,
    height: "100%",
  },
  lollipopCol: {
    flex: 1,
    height: "100%",
    alignItems: "center",
    justifyContent: "flex-end",
    position: "relative",
  },
  lollipopColInner: {
    alignItems: "center",
    justifyContent: "flex-end",
    paddingHorizontal: 6,
  },
  lollipopCircleNode: {
    width: 14,
    height: 14,
    borderRadius: 7,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: -2,
    zIndex: 2,
  },
  lollipopStemBar: {
    width: 4,
    borderRadius: 2,
  },
  lollipopBasePill: {
    width: 18,
    height: 5,
    borderRadius: 2.5,
    marginTop: 6,
  },
  trendHoverOverlay: {
    position: "absolute",
    top: 0,
    left: 0,
    zIndex: 30,
  },
  trendXAxisRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginTop: 2,
    marginBottom: 8,
  },
  trendDayLabelCol: {
    alignItems: "center",
    width: 28,
  },
  areaLegendRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "flex-end",
    gap: 14,
    marginTop: 4,
  },
  areaLegendItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  horizBarLabelRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 4,
  },
  horizBarTrack: {
    height: 10,
    borderRadius: 5,
    overflow: "hidden",
  },
  horizBarFill: {
    height: "100%",
    borderRadius: 5,
  },
  widgetPopoverBackdrop: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  widgetPopoverCard: {
    position: "absolute",
    width: 216,
    borderRadius: 8,
    borderWidth: 1,
    paddingVertical: 5,
    zIndex: 2,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.2,
    shadowRadius: 16,
    elevation: 18,
  },
  widgetMenuRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  drillModalRoot: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    position: "relative",
  },
  drillModalBackdrop: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: "rgba(0, 0, 0, 0.45)",
  },
  drillModalCard: {
    borderRadius: 12,
    borderWidth: 1,
    zIndex: 2,
    overflow: "hidden",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 14 },
    shadowOpacity: 0.26,
    shadowRadius: 26,
    elevation: 24,
  },
  drillModalHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 18,
    paddingVertical: 14,
    borderBottomWidth: 1,
  },
  drillCloseBtn: {
    width: 28,
    height: 28,
    borderRadius: 6,
    alignItems: "center",
    justifyContent: "center",
  },
  drillTaskRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 18,
    paddingVertical: 11,
    borderBottomWidth: 1,
  },
  drillModalFooter: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "flex-end",
    paddingHorizontal: 18,
    paddingVertical: 11,
    borderTopWidth: 1,
  },
  drillFooterBtn: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 7,
    borderWidth: 1,
  },
  forecastCard: {
    borderRadius: 12,
    borderWidth: 1,
    padding: 15,
    marginBottom: 16,
  },
  forecastHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  forecastTitleRow: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 6,
  },
  forecastRiskPill: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 999,
  },
  forecastTriggerBtn: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
  },
  forecastItemsList: {
    marginTop: 12,
    gap: 8,
  },
  forecastItemRow: {
    flexDirection: "row",
    alignItems: "stretch",
    borderRadius: 9,
    borderWidth: 1,
    padding: 10,
    gap: 10,
  },
  forecastSevBar: {
    width: 3.5,
    borderRadius: 2,
  },
  forecastItemTop: {
    flexDirection: "row",
    alignItems: "center",
  },
});
