import React, { useMemo, useState } from "react";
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
} from "../engines/taskIntelligence";
import { hasGeminiApiKey } from "../../../config/gemini";

// Text still grows with the phone's font size, but only up to a size the layout can hold
const MAX_FONT_SCALE = 1.3;
// Below this width the "AI re-rank" button shows its icon only
const COMPACT_HEADER_WIDTH = 380;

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
  const { isMobile, insets, width } = useResponsiveLayout();
  const compactHeader = width < COMPACT_HEADER_WIDTH;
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

  // On open (or a new initial task): clear the banner and preselect initialTaskKey
  const openKey = visible ? `open:${initialTaskKey ?? ""}` : "closed";
  const [lastOpenKey, setLastOpenKey] = useState(openKey);
  if (openKey !== lastOpenKey) {
    setLastOpenKey(openKey);
    if (visible) {
      setAppliedBanner(null);
      if (initialTaskKey) setSelectedTaskKey(initialTaskKey);
    }
  }

  // Selection always points at a pending task: fall back to the top-ranked one
  const selectedTask = useMemo(
    () =>
      rankedPendingTasks.find((t) => t.key === selectedTaskKey) ??
      rankedPendingTasks[0] ??
      null,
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

  const geminiConfigured = hasGeminiApiKey();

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
            <View style={styles.headerTextCol}>
              <View style={styles.titleLine}>
                <Ionicons
                  name="sparkles"
                  size={16}
                  color="#E75246"
                  style={{ marginRight: 6 }}
                />
                <NativeText
                  maxFontSizeMultiplier={MAX_FONT_SCALE}
                  numberOfLines={2}
                  style={[styles.titleText, { color: fieldText }]}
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
                    maxFontSizeMultiplier={MAX_FONT_SCALE}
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
              accessibilityLabel="AI re-rank"
              style={[
                styles.aiRankBtn,
                compactHeader && styles.aiRankBtnCompact,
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
                  style={compactHeader ? undefined : { marginRight: 6 }}
                />
              ) : (
                <Ionicons
                  name="sparkles-outline"
                  size={compactHeader ? 16 : 14}
                  color="#E75246"
                  style={compactHeader ? undefined : { marginRight: 5 }}
                />
              )}
              {compactHeader ? null : (
                <NativeText
                  maxFontSizeMultiplier={MAX_FONT_SCALE}
                  numberOfLines={1}
                  style={{ color: "#E75246", fontSize: 12.5, fontWeight: "700" }}
                >
                  {isRankingAI ? "Ranking..." : "AI re-rank"}
                </NativeText>
              )}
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
                maxFontSizeMultiplier={MAX_FONT_SCALE}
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
                maxFontSizeMultiplier={MAX_FONT_SCALE}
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
                  maxFontSizeMultiplier={MAX_FONT_SCALE}
                  style={{ color: fieldText, fontSize: 14, fontWeight: "700" }}
                >
                  All tasks completed
                </NativeText>
                <NativeText
                  maxFontSizeMultiplier={MAX_FONT_SCALE}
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
                  maxFontSizeMultiplier={MAX_FONT_SCALE}
                  style={[styles.sectionHeading, { color: mutedText }]}
                >
                  PRIORITY QUEUE · {rankedPendingTasks.length} ACTIVE
                </NativeText>
                <NativeText
                  maxFontSizeMultiplier={MAX_FONT_SCALE}
                  style={[styles.sectionHint, { color: mutedText }]}
                >
                  Tap a task to see free slots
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
                    const isSelected = task.key === selectedTask?.key;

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
                            maxFontSizeMultiplier={MAX_FONT_SCALE}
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
                            maxFontSizeMultiplier={MAX_FONT_SCALE}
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
                              styles.noShrink,
                              { backgroundColor: meta.bg },
                            ]}
                          >
                            <NativeText
                              maxFontSizeMultiplier={MAX_FONT_SCALE}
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
                            maxFontSizeMultiplier={MAX_FONT_SCALE}
                            numberOfLines={1}
                            style={[
                              styles.shrinkText,
                              { color: mutedText, fontSize: 11.5, marginRight: 8 },
                            ]}
                          >
                            {insight?.reason ||
                              `${task.priority || "Low"} priority · ~${durationMins}m`}
                          </NativeText>
                          <NativeText
                            maxFontSizeMultiplier={MAX_FONT_SCALE}
                            numberOfLines={1}
                            style={[
                              styles.noShrink,
                              { color: mutedText, fontSize: 11, fontWeight: "600" },
                            ]}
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
                      <View style={styles.shrinkCol}>
                        <NativeText
                          maxFontSizeMultiplier={MAX_FONT_SCALE}
                          style={[styles.sectionHeading, { color: mutedText }]}
                        >
                          RECOMMENDED FREE SLOTS
                        </NativeText>
                        <NativeText
                          maxFontSizeMultiplier={MAX_FONT_SCALE}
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
                          styles.noShrink,
                          { borderColor, backgroundColor: subtleSurface },
                        ]}
                      >
                        <NativeText
                          maxFontSizeMultiplier={MAX_FONT_SCALE}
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
                        maxFontSizeMultiplier={MAX_FONT_SCALE}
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
                              <View style={styles.slotTextCol}>
                                <View style={styles.slotTopRow}>
                                  <NativeText
                                    maxFontSizeMultiplier={MAX_FONT_SCALE}
                                    numberOfLines={1}
                                    style={[
                                      styles.shrinkText,
                                      { color: fieldText, fontSize: 13, fontWeight: "700" },
                                    ]}
                                  >
                                    {slot.dayLabel}
                                  </NativeText>
                                  {index === 0 ? (
                                    <View style={[styles.bestFitPill, styles.noShrink]}>
                                      <NativeText
                                        maxFontSizeMultiplier={MAX_FONT_SCALE}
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
                                  maxFontSizeMultiplier={MAX_FONT_SCALE}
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
                                  maxFontSizeMultiplier={MAX_FONT_SCALE}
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
                                  styles.noShrink,
                                  { opacity: isApplying ? 0.65 : 1 },
                                ]}
                              >
                                <NativeText
                                  maxFontSizeMultiplier={MAX_FONT_SCALE}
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
  headerTextCol: {
    flex: 1,
    minWidth: 0,
    marginRight: 10,
  },
  titleLine: {
    flexDirection: "row",
    alignItems: "center",
  },
  titleText: {
    flexShrink: 1,
    fontSize: 16,
    fontWeight: "700",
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
    flexShrink: 0,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 8,
    borderWidth: 1,
    marginRight: 8,
  },
  aiRankBtnCompact: {
    width: 34,
    height: 34,
    paddingHorizontal: 0,
    paddingVertical: 0,
    justifyContent: "center",
  },
  closeBtn: {
    flexShrink: 0,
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
  sectionHint: {
    fontSize: 11.5,
    marginTop: -4,
    marginBottom: 10,
  },
  // Row helpers: text that may give up space, and items that must stay whole
  shrinkText: {
    flex: 1,
    flexShrink: 1,
    minWidth: 0,
  },
  shrinkCol: {
    flex: 1,
    minWidth: 0,
    marginRight: 10,
  },
  noShrink: {
    flexShrink: 0,
  },
  slotTextCol: {
    flex: 1,
    minWidth: 0,
    marginRight: 10,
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
