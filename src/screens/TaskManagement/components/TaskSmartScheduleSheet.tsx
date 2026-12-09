import React, { useMemo, useState, useEffect } from "react";
import {
  Modal,
  View,
  Pressable,
  ScrollView,
  StyleSheet,
  ActivityIndicator,
  Text as NativeText,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { TaskItem, TaskThemeColors } from "../types/taskTypes";
import { useResponsiveLayout } from "../hooks/responsiveLayout";
import {
  PriorityInsight,
  IntelligenceSource,
  FreeSlotRecommendation,
  compareTasksByPriorityScore,
  getEffectivePriorityScore,
  getPriorityScoreMeta,
  estimateSmartDurationMinutes,
  findRecommendedFreeSlots,
  hasConfiguredGeminiKey,
} from "../engines/taskIntelligence";

export type TaskSmartScheduleSheetProps = {
  visible: boolean;
  taskArray: TaskItem[];
  themeColors: TaskThemeColors;
  priorityScoreMap: Record<string, PriorityInsight>;
  intelligenceSource: IntelligenceSource;
  intelligenceNote?: string;
  isRankingAI: boolean;
  initialTaskKey?: string | null;
  onClose: () => void;
  onRunAIRank: () => void;
  onApplyFreeSlot: (
    task: TaskItem,
    slot: FreeSlotRecommendation
  ) => Promise<void> | void;
  onOpenDetail: (task: TaskItem) => void;
};

export default function TaskSmartScheduleSheet({
  visible,
  taskArray,
  themeColors,
  priorityScoreMap,
  intelligenceSource,
  intelligenceNote,
  isRankingAI,
  initialTaskKey,
  onClose,
  onRunAIRank,
  onApplyFreeSlot,
  onOpenDetail,
}: TaskSmartScheduleSheetProps) {
  const { isMobile, insets } = useResponsiveLayout();
  const {
    isDarkmode,
    cardSurface,
    subtleSurface,
    borderColor,
    fieldText,
    mutedText,
  } = themeColors;

  const [selectedTaskKey, setSelectedTaskKey] = useState<string | null>(null);
  const [applyingSlotId, setApplyingSlotId] = useState<string | null>(null);
  const [appliedBanner, setAppliedBanner] = useState<string | null>(null);

  const rankedPendingTasks = useMemo(() => {
    const pending = taskArray.filter((t) => t.status !== "Completed");
    return [...pending].sort((a, b) =>
      compareTasksByPriorityScore(a, b, priorityScoreMap)
    );
  }, [taskArray, priorityScoreMap]);

  useEffect(() => {
    if (!visible) return;
    setAppliedBanner(null);
    if (
      initialTaskKey &&
      rankedPendingTasks.some((t) => t.key === initialTaskKey)
    ) {
      setSelectedTaskKey(initialTaskKey);
    } else if (rankedPendingTasks.length > 0) {
      setSelectedTaskKey((prev) =>
        prev && rankedPendingTasks.some((t) => t.key === prev)
          ? prev
          : rankedPendingTasks[0].key
      );
    } else {
      setSelectedTaskKey(null);
    }
  }, [visible, initialTaskKey, rankedPendingTasks]);

  const selectedTask = useMemo(
    () => rankedPendingTasks.find((t) => t.key === selectedTaskKey) ?? null,
    [rankedPendingTasks, selectedTaskKey]
  );

  const selectedInsight = selectedTask
    ? priorityScoreMap[selectedTask.key]
    : undefined;

  const recommendedSlots = useMemo(() => {
    if (!selectedTask) return [];
    const duration =
      selectedInsight?.suggestedMinutes ??
      estimateSmartDurationMinutes(selectedTask, taskArray);
    return findRecommendedFreeSlots(selectedTask, taskArray, {
      durationOverrideMinutes: duration,
      horizonDays: 7,
      maxSuggestions: 3,
    });
  }, [selectedTask, selectedInsight, taskArray]);

  const handleSelectApplySlot = async (slot: FreeSlotRecommendation) => {
    if (!selectedTask) return;
    setApplyingSlotId(slot.id);
    try {
      await onApplyFreeSlot(selectedTask, slot);
      setAppliedBanner(
        `Scheduled "${selectedTask.taskTitle || "Task"}" on ${slot.dayLabel} (${slot.startTime}–${slot.endTime})`
      );
    } finally {
      setApplyingSlotId(null);
    }
  };

  if (!visible) return null;

  const geminiConfigured = hasConfiguredGeminiKey();

  return (
    <Modal
      visible={visible}
      transparent
      animationType={isMobile ? "slide" : "fade"}
      onRequestClose={onClose}
    >
      <View
        style={[
          styles.backdrop,
          isMobile ? styles.backdropMobile : styles.backdropDesktop,
        ]}
      >
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />
        <View
          style={[
            styles.sheetContainer,
            isMobile
              ? [
                  styles.sheetMobile,
                  { paddingBottom: Math.max(16, insets.bottom + 12) },
                ]
              : styles.sheetDesktop,
            {
              backgroundColor: cardSurface,
              borderColor,
            },
          ]}
        >
          {/* Header */}
          <View style={[styles.headerRow, { borderBottomColor: borderColor }]}>
            <View style={{ flex: 1, marginRight: 10 }}>
              <View style={styles.titleLine}>
                <Ionicons
                  name="sparkles"
                  size={16}
                  color="#E75246"
                  style={{ marginRight: 6 }}
                />
                <NativeText
                  style={{ color: fieldText, fontSize: 16, fontWeight: "700" }}
                >
                  Smart Priority &amp; Free Slots
                </NativeText>
              </View>
              <View style={styles.engineBadgeRow}>
                <View
                  style={[
                    styles.engineBadge,
                    {
                      backgroundColor:
                        intelligenceSource === "ai"
                          ? "rgba(231, 82, 70, 0.16)"
                          : subtleSurface,
                    },
                  ]}
                >
                  <Ionicons
                    name={
                      intelligenceSource === "ai"
                        ? "cloud-done-outline"
                        : "hardware-chip-outline"
                    }
                    size={12}
                    color={intelligenceSource === "ai" ? "#E75246" : mutedText}
                    style={{ marginRight: 4 }}
                  />
                  <NativeText
                    style={{
                      color:
                        intelligenceSource === "ai" ? "#E75246" : mutedText,
                      fontSize: 11,
                      fontWeight: "600",
                    }}
                  >
                    {intelligenceSource === "ai"
                      ? "Gemini AI enhanced"
                      : "On-device S(t) engine"}
                  </NativeText>
                </View>
              </View>
            </View>

            <Pressable
              onPress={onRunAIRank}
              disabled={isRankingAI}
              style={[
                styles.aiRankBtn,
                {
                  backgroundColor: isDarkmode
                    ? "rgba(231, 82, 70, 0.22)"
                    : "rgba(231, 82, 70, 0.12)",
                  borderColor: "#E75246",
                  opacity: isRankingAI ? 0.65 : 1,
                },
              ]}
            >
              {isRankingAI ? (
                <ActivityIndicator
                  size="small"
                  color="#E75246"
                  style={{ marginRight: 6 }}
                />
              ) : (
                <Ionicons
                  name="sparkles-outline"
                  size={14}
                  color="#E75246"
                  style={{ marginRight: 5 }}
                />
              )}
              <NativeText
                style={{ color: "#E75246", fontSize: 12.5, fontWeight: "700" }}
              >
                {isRankingAI ? "Ranking..." : "AI re-rank"}
              </NativeText>
            </Pressable>

            <Pressable
              onPress={onClose}
              hitSlop={8}
              style={[styles.closeBtn, { backgroundColor: subtleSurface }]}
            >
              <Ionicons name="close" size={18} color={mutedText} />
            </Pressable>
          </View>

          {/* Status / Fallback Info Strip */}
          {intelligenceNote || !geminiConfigured ? (
            <View
              style={[
                styles.infoBanner,
                {
                  backgroundColor: subtleSurface,
                  borderBottomColor: borderColor,
                },
              ]}
            >
              <Ionicons
                name="information-circle-outline"
                size={14}
                color={mutedText}
                style={{ marginRight: 6, marginTop: 1 }}
              />
              <NativeText
                style={{
                  color: mutedText,
                  fontSize: 11.5,
                  lineHeight: 16,
                  flex: 1,
                }}
              >
                {intelligenceNote ||
                  "Zero-cost on-device priority & slot engine active. Add EXPO_PUBLIC_GEMINI_API_KEY in .env when ready to enable Gemini AI re-ranking."}
              </NativeText>
            </View>
          ) : null}

          {appliedBanner ? (
            <View
              style={[
                styles.successBanner,
                {
                  backgroundColor: isDarkmode
                    ? "rgba(16, 185, 129, 0.16)"
                    : "rgba(16, 185, 129, 0.12)",
                  borderBottomColor: borderColor,
                },
              ]}
            >
              <Ionicons
                name="checkmark-circle"
                size={15}
                color="#10B981"
                style={{ marginRight: 6 }}
              />
              <NativeText
                style={{
                  color: isDarkmode ? "#6EE7B7" : "#047857",
                  fontSize: 12,
                  fontWeight: "600",
                  flex: 1,
                }}
              >
                {appliedBanner}
              </NativeText>
            </View>
          ) : null}

          <ScrollView
            style={styles.bodyScroll}
            contentContainerStyle={styles.bodyScrollContent}
            showsVerticalScrollIndicator={true}
          >
            {rankedPendingTasks.length === 0 ? (
              <View style={styles.emptyWrap}>
                <Ionicons
                  name="checkmark-done-circle-outline"
                  size={34}
                  color={mutedText}
                  style={{ marginBottom: 8 }}
                />
                <NativeText
                  style={{ color: fieldText, fontSize: 14, fontWeight: "700" }}
                >
                  All tasks completed
                </NativeText>
                <NativeText
                  style={{
                    color: mutedText,
                    fontSize: 12.5,
                    marginTop: 4,
                    textAlign: "center",
                  }}
                >
                  Add an active task to compute dynamic priority rankings and
                  free-slot schedules.
                </NativeText>
              </View>
            ) : (
              <>
                {/* 1. Ranked Priority Queue */}
                <NativeText
                  style={[styles.sectionHeading, { color: mutedText }]}
                >
                  PRIORITY QUEUE ({rankedPendingTasks.length} ACTIVE) — TAP TO
                  FIND FREE SLOTS
                </NativeText>

                <View style={styles.queueList}>
                  {rankedPendingTasks.map((task, idx) => {
                    const insight = priorityScoreMap[task.key];
                    const score = getEffectivePriorityScore(
                      task,
                      priorityScoreMap
                    );
                    const meta = getPriorityScoreMeta(score);
                    const durationMins =
                      insight?.suggestedMinutes ??
                      estimateSmartDurationMinutes(task, taskArray);
                    const isSelected = task.key === selectedTaskKey;

                    return (
                      <Pressable
                        key={task.key}
                        onPress={() => setSelectedTaskKey(task.key)}
                        style={[
                          styles.queueCard,
                          {
                            backgroundColor: isSelected
                              ? isDarkmode
                                ? "rgba(231, 82, 70, 0.14)"
                                : "rgba(231, 82, 70, 0.08)"
                              : subtleSurface,
                            borderColor: isSelected ? "#E75246" : borderColor,
                          },
                        ]}
                      >
                        <View style={styles.queueCardTop}>
                          <NativeText
                            style={{
                              color: mutedText,
                              fontSize: 11.5,
                              fontWeight: "700",
                              marginRight: 6,
                            }}
                          >
                            #{idx + 1}
                          </NativeText>
                          <NativeText
                            numberOfLines={1}
                            style={{
                              color: fieldText,
                              fontSize: 13.5,
                              fontWeight: "700",
                              flex: 1,
                              marginRight: 8,
                            }}
                          >
                            {task.taskTitle || "Untitled task"}
                          </NativeText>
                          <View
                            style={[
                              styles.scorePill,
                              { backgroundColor: meta.bg },
                            ]}
                          >
                            <NativeText
                              style={{
                                color: meta.text,
                                fontSize: 11,
                                fontWeight: "800",
                              }}
                            >
                              {meta.label} · {score.toFixed(2)}
                            </NativeText>
                          </View>
                        </View>

                        <View style={styles.queueCardBottom}>
                          <NativeText
                            numberOfLines={1}
                            style={{
                              color: mutedText,
                              fontSize: 11.5,
                              flex: 1,
                              marginRight: 8,
                            }}
                          >
                            {insight?.reason ||
                              `${task.priority || "Low"} priority · ~${durationMins}m`}
                          </NativeText>
                          <NativeText
                            style={{
                              color: mutedText,
                              fontSize: 11,
                              fontWeight: "600",
                            }}
                          >
                            {durationMins}m
                            {task.dueDate ? ` · ${task.dueDate}` : ""}
                          </NativeText>
                        </View>
                      </Pressable>
                    );
                  })}
                </View>

                {/* 2. Non-Overlapping Free-Slot Recommendations for Selected Task */}
                {selectedTask ? (
                  <View
                    style={[
                      styles.slotsSection,
                      { borderTopColor: borderColor },
                    ]}
                  >
                    <View style={styles.slotsHeaderRow}>
                      <View style={{ flex: 1 }}>
                        <NativeText
                          style={[styles.sectionHeading, { color: mutedText }]}
                        >
                          RECOMMENDED FREE SLOTS
                        </NativeText>
                        <NativeText
                          numberOfLines={1}
                          style={{
                            color: fieldText,
                            fontSize: 13.5,
                            fontWeight: "700",
                            marginTop: 2,
                          }}
                        >
                          {selectedTask.taskTitle || "Untitled task"}
                        </NativeText>
                      </View>
                      <Pressable
                        onPress={() => {
                          onClose();
                          onOpenDetail(selectedTask);
                        }}
                        style={[
                          styles.openDetailBtn,
                          { borderColor, backgroundColor: subtleSurface },
                        ]}
                      >
                        <NativeText
                          style={{
                            color: fieldText,
                            fontSize: 11.5,
                            fontWeight: "600",
                          }}
                        >
                          Details
                        </NativeText>
                      </Pressable>
                    </View>

                    {recommendedSlots.length === 0 ? (
                      <NativeText
                        style={{
                          color: mutedText,
                          fontSize: 12.5,
                          marginTop: 8,
                        }}
                      >
                        No open 09:00–18:00 slots found in the next 7 days.
                      </NativeText>
                    ) : (
                      <View style={styles.slotsList}>
                        {recommendedSlots.map((slot, index) => {
                          const loadPct = Math.min(
                            100,
                            Math.round(
                              (slot.dayLoadAfterMinutes /
                                slot.capacityMinutes) *
                                100
                            )
                          );
                          const isApplying = applyingSlotId === slot.id;
                          return (
                            <View
                              key={slot.id}
                              style={[
                                styles.slotCard,
                                {
                                  backgroundColor: subtleSurface,
                                  borderColor:
                                    index === 0 ? "#E75246" : borderColor,
                                },
                              ]}
                            >
                              <View style={{ flex: 1, marginRight: 10 }}>
                                <View style={styles.slotTopRow}>
                                  <NativeText
                                    style={{
                                      color: fieldText,
                                      fontSize: 13,
                                      fontWeight: "700",
                                    }}
                                  >
                                    {slot.dayLabel}
                                  </NativeText>
                                  {index === 0 ? (
                                    <View style={styles.bestFitPill}>
                                      <NativeText
                                        style={{
                                          color: "#E75246",
                                          fontSize: 10,
                                          fontWeight: "800",
                                        }}
                                      >
                                        BEST FIT
                                      </NativeText>
                                    </View>
                                  ) : null}
                                </View>

                                <NativeText
                                  style={{
                                    color: "#E75246",
                                    fontSize: 12.5,
                                    fontWeight: "700",
                                    marginTop: 2,
                                  }}
                                >
                                  {slot.startTime} – {slot.endTime} (
                                  {slot.durationMinutes} min)
                                </NativeText>

                                <NativeText
                                  style={{
                                    color: mutedText,
                                    fontSize: 11.5,
                                    marginTop: 3,
                                  }}
                                >
                                  {slot.reason}
                                </NativeText>

                                {/* Daily Capacity Load Indicator */}
                                <View style={styles.capacityTrack}>
                                  <View
                                    style={[
                                      styles.capacityFill,
                                      {
                                        width: `${loadPct}%`,
                                        backgroundColor:
                                          loadPct >= 90
                                            ? "#DC4C3E"
                                            : loadPct >= 65
                                            ? "#F0883E"
                                            : "#10B981",
                                      },
                                    ]}
                                  />
                                </View>
                              </View>

                              <Pressable
                                disabled={isApplying}
                                onPress={() =>
                                  void handleSelectApplySlot(slot)
                                }
                                style={[
                                  styles.applySlotBtn,
                                  { opacity: isApplying ? 0.65 : 1 },
                                ]}
                              >
                                <NativeText
                                  style={{
                                    color: "#FFFFFF",
                                    fontSize: 12,
                                    fontWeight: "700",
                                  }}
                                >
                                  {isApplying ? "Saving..." : "Apply slot"}
                                </NativeText>
                              </Pressable>
                            </View>
                          );
                        })}
                      </View>
                    )}
                  </View>
                ) : null}
              </>
            )}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: "rgba(0, 0, 0, 0.55)",
  },
  backdropMobile: {
    justifyContent: "flex-end",
  },
  backdropDesktop: {
    justifyContent: "center",
    alignItems: "center",
    padding: 24,
  },
  sheetContainer: {
    borderWidth: 1,
    overflow: "hidden",
    maxHeight: "86%",
  },
  sheetMobile: {
    width: "100%",
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    borderBottomWidth: 0,
  },
  sheetDesktop: {
    width: "100%",
    maxWidth: 620,
    borderRadius: 16,
  },
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: 1,
  },
  titleLine: {
    flexDirection: "row",
    alignItems: "center",
  },
  engineBadgeRow: {
    flexDirection: "row",
    alignItems: "center",
    marginTop: 4,
  },
  engineBadge: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
  },
  aiRankBtn: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 8,
    borderWidth: 1,
    marginRight: 8,
  },
  closeBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: "center",
    justifyContent: "center",
  },
  infoBanner: {
    flexDirection: "row",
    alignItems: "flex-start",
    paddingHorizontal: 16,
    paddingVertical: 9,
    borderBottomWidth: 1,
  },
  successBanner: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingVertical: 9,
    borderBottomWidth: 1,
  },
  bodyScroll: {
    flexGrow: 0,
  },
  bodyScrollContent: {
    padding: 16,
    paddingBottom: 24,
  },
  emptyWrap: {
    alignItems: "center",
    paddingVertical: 32,
  },
  sectionHeading: {
    fontSize: 11,
    fontWeight: "700",
    letterSpacing: 0.6,
    marginBottom: 8,
  },
  queueList: {
    gap: 8,
  },
  queueCard: {
    borderRadius: 10,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  queueCardTop: {
    flexDirection: "row",
    alignItems: "center",
  },
  queueCardBottom: {
    flexDirection: "row",
    alignItems: "center",
    marginTop: 5,
  },
  scorePill: {
    paddingHorizontal: 7,
    paddingVertical: 2.5,
    borderRadius: 6,
  },
  slotsSection: {
    marginTop: 18,
    paddingTop: 14,
    borderTopWidth: 1,
  },
  slotsHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 10,
  },
  openDetailBtn: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 7,
    borderWidth: 1,
  },
  slotsList: {
    gap: 10,
  },
  slotCard: {
    flexDirection: "row",
    alignItems: "center",
    borderRadius: 10,
    borderWidth: 1,
    padding: 12,
  },
  slotTopRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  bestFitPill: {
    backgroundColor: "rgba(231, 82, 70, 0.16)",
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  capacityTrack: {
    height: 4,
    borderRadius: 2,
    backgroundColor: "rgba(148, 163, 184, 0.25)",
    marginTop: 7,
    overflow: "hidden",
  },
  capacityFill: {
    height: "100%",
    borderRadius: 2,
  },
  applySlotBtn: {
    backgroundColor: "#E75246",
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 8,
  },
});
