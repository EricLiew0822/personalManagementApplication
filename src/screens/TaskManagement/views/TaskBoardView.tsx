import React, { useState, useRef, useMemo, useEffect, useCallback } from "react";
import { useCollapseOnScroll } from "../../../components/navBarCollapse";
import {
  View,
  Pressable,
  StyleSheet,
  Image,
  ScrollView,
  Modal,
  PanResponder,
  Animated,
  Platform,
  Text as NativeText,
  TextInput as NativeTextInput,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useResponsiveLayout, getTaskPopLiftStyle } from "../hooks/responsiveLayout";
import {
  PriorityInsight,
  compareTasksByPriorityScore,
  getEffectivePriorityScore,
  getPriorityScoreMeta,
} from "../engines/taskIntelligence";
import {
  TaskItem,
  TaskThemeColors,
  MONTH_SHORT_NAMES,
  ExpoDateTimePickerField,
  formatDateToDDMMYYYY,
  parseDDMMYYYYToDate,
  parseDueDateTimestamp,
} from "./TaskListView";
import { auth } from "../../../config/firebase";

const DEFAULT_BOARD_SECTIONS = [
  { label: "To do", statusValue: "To Do" },
  { label: "In progress", statusValue: "In Progress" },
  { label: "Done", statusValue: "Completed" },
] as const;

const COLUMN_WIDTH = 282;
const COLUMN_GAP = 14;

const ATTR_OPTIONS_STORAGE_KEY = "myMiniProject_boardAttrOptions_v1";
const ASSIGNEE_OPTIONS_STORAGE_KEY = "myMiniProject_boardAssignees_v1";

export type AttributeFieldKey = "priority" | "effort" | "category";
type ActivePopoverKind = AttributeFieldKey | "assignee" | "dueDate";

export type AttributeOption = {
  id: string;
  label: string;
  bg: string;
  text: string;
};

export type AttributeOptionsMap = Record<AttributeFieldKey, AttributeOption[]>;

type ActivePopoverState = {
  targetKey: string; // task.key or "__inline_add__"
  field: ActivePopoverKind;
} | null;

export type BoardFilterState =
  | { kind: "all" }
  | { kind: "incomplete" }
  | { kind: "completed" }
  | { kind: "dueSoon" }
  | { kind: "priority"; value: string }
  | { kind: "category"; value: string };

const FIELD_LABELS: Record<AttributeFieldKey, string> = {
  priority: "Priority",
  effort: "Effort",
  category: "Category",
};

const COLOR_SWATCHES: { bg: string; text: string }[] = [
  { bg: "#F8BD49", text: "#3D2800" }, // Amber
  { bg: "#F0883E", text: "#3D1A00" }, // Orange
  { bg: "#F28B82", text: "#3B110E" }, // Coral Red
  { bg: "#A7F3D0", text: "#064E3B" }, // Mint
  { bg: "#6EE7B7", text: "#064E3B" }, // Emerald
  { bg: "#4DB6AC", text: "#042F2E" }, // Teal
  { bg: "#93C5FD", text: "#1E3A8A" }, // Sky Blue
  { bg: "#D8B4FE", text: "#3B0764" }, // Lavender
  { bg: "#F9A8D4", text: "#500724" }, // Pink
  { bg: "#CBD5E1", text: "#1E293B" }, // Slate
];

const DEFAULT_ATTRIBUTE_OPTIONS: AttributeOptionsMap = {
  priority: [
    { id: "prio-low", label: "Low", bg: "#F8BD49", text: "#3D2800" },
    { id: "prio-medium", label: "Medium", bg: "#F0883E", text: "#3D1A00" },
    { id: "prio-high", label: "High", bg: "#F28B82", text: "#3B110E" },
  ],
  effort: [
    { id: "eff-small", label: "Small", bg: "#A7F3D0", text: "#064E3B" },
    { id: "eff-medium", label: "Medium", bg: "#6EE7B7", text: "#064E3B" },
    { id: "eff-large", label: "Large", bg: "#4DB6AC", text: "#042F2E" },
  ],
  category: [
    { id: "cat-personal", label: "Personal", bg: "#6EE7B7", text: "#064E3B" },
    { id: "cat-study", label: "Study", bg: "#93C5FD", text: "#1E3A8A" },
    { id: "cat-work", label: "Work", bg: "#D8B4FE", text: "#3B0764" },
    { id: "cat-finance", label: "Finance", bg: "#93C5FD", text: "#1E3A8A" },
    { id: "cat-health", label: "Health", bg: "#F9A8D4", text: "#500724" },
    { id: "cat-home", label: "Home", bg: "#6EE7B7", text: "#064E3B" },
    { id: "cat-errands", label: "Errands", bg: "#D8B4FE", text: "#3B0764" },
  ],
};

export function loadSavedAttributeOptions(): AttributeOptionsMap {
  if (Platform.OS === "web" && typeof window !== "undefined") {
    try {
      const raw = window.localStorage.getItem(ATTR_OPTIONS_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (
          parsed &&
          Array.isArray(parsed.priority) &&
          Array.isArray(parsed.effort) &&
          Array.isArray(parsed.category)
        ) {
          return {
            ...(parsed as AttributeOptionsMap),
            category: (parsed.category as AttributeOption[]).filter(
              (opt) => (opt?.label ?? "").trim().toLowerCase() !== "inbox"
            ),
          };
        }
      }
    } catch {
      // Fallback to defaults
    }
  }
  return DEFAULT_ATTRIBUTE_OPTIONS;
}

export function saveAttributeOptions(next: AttributeOptionsMap) {
  if (Platform.OS === "web" && typeof window !== "undefined") {
    try {
      window.localStorage.setItem(
        ATTR_OPTIONS_STORAGE_KEY,
        JSON.stringify(next)
      );
    } catch {
      // Ignore storage quota errors
    }
  }
}

export function loadSavedAssignees(): string[] {
  if (Platform.OS === "web" && typeof window !== "undefined") {
    try {
      const raw = window.localStorage.getItem(ASSIGNEE_OPTIONS_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          return parsed.filter((s) => typeof s === "string" && s.trim().length > 0);
        }
      }
    } catch {
      // Ignore
    }
  }
  return [];
}

export function saveAssignees(list: string[]) {
  if (Platform.OS === "web" && typeof window !== "undefined") {
    try {
      window.localStorage.setItem(
        ASSIGNEE_OPTIONS_STORAGE_KEY,
        JSON.stringify(list)
      );
    } catch {
      // Ignore
    }
  }
}

function getFallbackTagStyle(
  field: AttributeFieldKey,
  value: string
): { label: string; bg: string; text: string } {
  const lower = value.trim().toLowerCase();
  if (field === "priority") {
    if (lower === "urgent" || lower === "high") {
      return { label: value, bg: "#F28B82", text: "#3B110E" };
    }
    if (lower === "medium") {
      return { label: value, bg: "#F0883E", text: "#3D1A00" };
    }
    return { label: value, bg: "#F8BD49", text: "#3D2800" };
  }
  if (field === "effort") {
    if (lower === "small") {
      return { label: value, bg: "#A7F3D0", text: "#064E3B" };
    }
    if (lower === "large") {
      return { label: value, bg: "#4DB6AC", text: "#042F2E" };
    }
    return { label: value, bg: "#6EE7B7", text: "#064E3B" };
  }
  if (lower === "health") {
    return { label: value, bg: "#F9A8D4", text: "#500724" };
  }
  if (lower === "study" || lower === "finance") {
    return { label: value, bg: "#93C5FD", text: "#1E3A8A" };
  }
  if (lower === "work" || lower === "errands") {
    return { label: value, bg: "#D8B4FE", text: "#3B0764" };
  }
  return { label: value, bg: "#6EE7B7", text: "#064E3B" };
}

export function resolveAttributeTag(
  field: AttributeFieldKey,
  value: string | undefined,
  optionsMap: AttributeOptionsMap
): { label: string; bg: string; text: string } | null {
  const trimmed = (value ?? "").trim();
  if (!trimmed) return null;
  if (
    field === "category" &&
    (trimmed.toLowerCase() === "inbox" || trimmed === "-")
  ) {
    return null;
  }
  const matched = optionsMap[field].find(
    (opt) => opt.label.toLowerCase() === trimmed.toLowerCase()
  );
  if (matched) {
    return { label: matched.label, bg: matched.bg, text: matched.text };
  }
  return getFallbackTagStyle(field, trimmed);
}

function resolveTaskEffortValue(item: TaskItem): string {
  if (typeof item.effort === "string") {
    return item.effort.trim();
  }
  const mins = item.estimatedMinutes;
  if (!mins || mins <= 0) return "";
  if (mins <= 30) return "Small";
  if (mins <= 90) return "Medium";
  return "Large";
}

export function mapEffortLabelToMinutes(effortLabel: string): number {
  const lower = effortLabel.trim().toLowerCase();
  if (!lower) return 0;
  if (lower === "small") return 30;
  if (lower === "medium") return 60;
  if (lower === "large") return 120;
  return 60;
}

export function getUserInitials(name?: string): string {
  const trimmed = (name ?? "").trim();
  if (!trimmed) return "";
  const parts = trimmed.split(/\s+/);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
  }
  return trimmed.slice(0, 2).toUpperCase();
}

function formatAsanaCardDate(dueDateStr?: string): {
  label: string;
  isOverdueOrSoon: boolean;
} {
  const parsed = parseDDMMYYYYToDate(dueDateStr);
  if (!parsed) {
    return { label: (dueDateStr || "").trim(), isOverdueOrSoon: false };
  }
  const day = parsed.getDate();
  const mon = MONTH_SHORT_NAMES[parsed.getMonth()];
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
  const isOverdueOrSoon = parsed.getTime() <= todayStart + 86400000 * 3;
  return { label: `${day} ${mon}`, isOverdueOrSoon };
}

function stopWebEventPropagation(e: any) {
  if (Platform.OS === "web" && e && typeof e.stopPropagation === "function") {
    e.stopPropagation();
  }
}

/**
 * Dark Asana-style Hover Tooltip with downward pointer arrow
 */
function TooltipBadge({ label }: { label: string }) {
  return (
    <View pointerEvents="none" style={styles.tooltipWrap}>
      <View style={styles.tooltipBubble}>
        <NativeText
          numberOfLines={1}
          style={[
            styles.tooltipText,
            Platform.OS === "web" ? ({ whiteSpace: "nowrap" } as any) : null,
          ]}
        >
          {label}
        </NativeText>
      </View>
      <View style={styles.tooltipArrowDown} />
    </View>
  );
}

/**
 * Asana Floating Dropdown Menu for Priority / Effort / Category
 * Includes "—" clear option, colored pill selection with checkmark, and "Edit options" (Add / Delete)
 */
export function AsanaAttributeDropdown({
  field,
  currentValue,
  options,
  themeColors,
  onSelect,
  onAddOption,
  onDeleteOption,
  onAutoFill,
  onClose,
}: {
  field: AttributeFieldKey;
  currentValue: string;
  options: AttributeOption[];
  themeColors: TaskThemeColors;
  onSelect: (nextValue: string) => void;
  onAddOption: (
    field: AttributeFieldKey,
    label: string,
    swatch: { bg: string; text: string }
  ) => void;
  onDeleteOption: (field: AttributeFieldKey, optionId: string) => void;
  onAutoFill?: () => void;
  onClose: () => void;
}) {
  const { isDarkmode, cardSurface, subtleSurface, borderColor, fieldText, mutedText } =
    themeColors;

  const [isEditingOptions, setIsEditingOptions] = useState<boolean>(false);
  const [newOptionLabel, setNewOptionLabel] = useState<string>("");
  const [selectedSwatchIdx, setSelectedSwatchIdx] = useState<number>(0);

  const handleConfirmAdd = () => {
    const trimmed = newOptionLabel.trim();
    if (!trimmed) return;
    onAddOption(field, trimmed, COLOR_SWATCHES[selectedSwatchIdx] || COLOR_SWATCHES[0]);
    setNewOptionLabel("");
  };

  return (
    <View
      {...(Platform.OS === "web"
        ? ({ onMouseDown: stopWebEventPropagation } as any)
        : {})}
      style={[
        styles.attrDropdownContainer,
        {
          backgroundColor: cardSurface,
          borderColor: borderColor,
        },
      ]}
    >
      {/* Top Header Strip */}
      <View
        style={[
          styles.attrDropdownHeader,
          { borderBottomColor: borderColor },
        ]}
      >
        <NativeText
          style={{
            color: mutedText,
            fontSize: 12,
            fontWeight: "600",
          }}
        >
          {isEditingOptions ? `Edit ${FIELD_LABELS[field]}` : FIELD_LABELS[field]}
        </NativeText>
        <Pressable
          onPress={() => {
            if (isEditingOptions) {
              setIsEditingOptions(false);
            } else {
              onClose();
            }
          }}
          style={{ paddingHorizontal: 4, paddingVertical: 2 }}
        >
          {isEditingOptions ? (
            <NativeText
              style={{ color: "#E75246", fontSize: 12, fontWeight: "700" }}
            >
              Done
            </NativeText>
          ) : (
            <Ionicons name="close" size={14} color={mutedText} />
          )}
        </Pressable>
      </View>

      {!isEditingOptions ? (
        <>
          {/* Selection Mode */}
          <ScrollView
            style={{ maxHeight: 205 }}
            nestedScrollEnabled
            showsVerticalScrollIndicator={true}
          >
            {/* Clear / Unset Option ("—") */}
            <Pressable
              onPress={() => {
                onSelect("");
                onClose();
              }}
              style={[
                styles.attrDropdownRow,
                !currentValue.trim()
                  ? {
                      backgroundColor: isDarkmode
                        ? "rgba(231, 82, 70, 0.16)"
                        : "#F3F4F6",
                    }
                  : null,
              ]}
            >
              <View
                style={[
                  styles.attrSelectedLeftBar,
                  {
                    backgroundColor: !currentValue.trim()
                      ? "#E75246"
                      : "transparent",
                  },
                ]}
              />
              <View style={styles.attrCheckCol}>
                {!currentValue.trim() ? (
                  <Ionicons name="checkmark" size={14} color={fieldText} />
                ) : null}
              </View>
              <NativeText style={{ color: fieldText, fontSize: 13 }}>—</NativeText>
            </Pressable>

            {options.map((opt) => {
              const isSelected =
                currentValue.trim().toLowerCase() === opt.label.toLowerCase();
              return (
                <Pressable
                  key={opt.id}
                  onPress={() => {
                    onSelect(opt.label);
                    onClose();
                  }}
                  style={[
                    styles.attrDropdownRow,
                    isSelected
                      ? {
                          backgroundColor: isDarkmode
                            ? "rgba(231, 82, 70, 0.16)"
                            : "#F3F4F6",
                        }
                      : null,
                  ]}
                >
                  <View
                    style={[
                      styles.attrSelectedLeftBar,
                      {
                        backgroundColor: isSelected ? "#E75246" : "transparent",
                      },
                    ]}
                  />
                  <View style={styles.attrCheckCol}>
                    {isSelected ? (
                      <Ionicons name="checkmark" size={14} color={fieldText} />
                    ) : null}
                  </View>
                  <View
                    style={[
                      styles.asanaAttributePill,
                      { backgroundColor: opt.bg },
                    ]}
                  >
                    <NativeText
                      style={{
                        color: opt.text,
                        fontSize: 11.5,
                        fontWeight: "700",
                      }}
                    >
                      {opt.label}
                    </NativeText>
                  </View>
                </Pressable>
              );
            })}
          </ScrollView>

          {/* Footer: "✏️ Edit options" + optional "✨ Auto-fill field value" */}
          <Pressable
            onPress={() => setIsEditingOptions(true)}
            style={[
              styles.attrDropdownFooterBtn,
              { borderTopColor: borderColor },
            ]}
          >
            <Ionicons
              name="pencil-outline"
              size={14}
              color={mutedText}
              style={{ marginRight: 8 }}
            />
            <NativeText
              style={{ color: fieldText, fontSize: 12.5, fontWeight: "500" }}
            >
              Edit options
            </NativeText>
          </Pressable>

          {onAutoFill ? (
            <Pressable
              onPress={() => {
                onAutoFill();
                onClose();
              }}
              style={[
                styles.attrDropdownFooterBtn,
                {
                  borderTopColor: borderColor,
                  backgroundColor: isDarkmode
                    ? "rgba(231, 82, 70, 0.14)"
                    : "#F3F4F6",
                },
              ]}
            >
              <Ionicons
                name="sparkles-outline"
                size={14}
                color="#E75246"
                style={{ marginRight: 8 }}
              />
              <NativeText
                style={{ color: fieldText, fontSize: 12.5, fontWeight: "500" }}
              >
                Auto-fill field value
              </NativeText>
            </Pressable>
          ) : null}
        </>
      ) : (
        /* Edit Options Mode (Delete Existing + Add New Option) */
        <View style={{ padding: 10 }}>
          <ScrollView
            style={{ maxHeight: 150, marginBottom: 8 }}
            nestedScrollEnabled
            showsVerticalScrollIndicator={true}
          >
            {options.length === 0 ? (
              <NativeText
                style={{
                  color: mutedText,
                  fontSize: 12,
                  paddingVertical: 6,
                  textAlign: "center",
                }}
              >
                No options yet. Add one below.
              </NativeText>
            ) : (
              options.map((opt) => (
                <View key={opt.id} style={styles.attrEditOptionRow}>
                  <View
                    style={[
                      styles.asanaAttributePill,
                      { backgroundColor: opt.bg },
                    ]}
                  >
                    <NativeText
                      style={{
                        color: opt.text,
                        fontSize: 11.5,
                        fontWeight: "700",
                      }}
                    >
                      {opt.label}
                    </NativeText>
                  </View>
                  <Pressable
                    onPress={() => onDeleteOption(field, opt.id)}
                    style={styles.attrDeleteOptionBtn}
                  >
                    <Ionicons name="trash-outline" size={14} color="#DC4C3E" />
                  </Pressable>
                </View>
              ))
            )}
          </ScrollView>

          <View
            style={[
              styles.attrAddNewBox,
              { borderTopColor: borderColor },
            ]}
          >
            <NativeTextInput
              placeholder="New option name..."
              placeholderTextColor={mutedText}
              value={newOptionLabel}
              onChangeText={setNewOptionLabel}
              onSubmitEditing={handleConfirmAdd}
              style={[
                styles.attrNewOptionInput,
                {
                  color: fieldText,
                  backgroundColor: subtleSurface,
                  borderColor: borderColor,
                },
              ]}
            />

            <View style={styles.swatchRow}>
              {COLOR_SWATCHES.map((sw, idx) => {
                const isChosen = selectedSwatchIdx === idx;
                return (
                  <Pressable
                    key={sw.bg}
                    onPress={() => setSelectedSwatchIdx(idx)}
                    style={[
                      styles.swatchDot,
                      {
                        backgroundColor: sw.bg,
                        borderColor: isChosen ? fieldText : "transparent",
                        borderWidth: isChosen ? 2 : 1,
                      },
                    ]}
                  />
                );
              })}
            </View>

            <Pressable
              onPress={handleConfirmAdd}
              style={[
                styles.attrAddConfirmBtn,
                { opacity: newOptionLabel.trim() ? 1 : 0.5 },
              ]}
            >
              <Ionicons
                name="add"
                size={14}
                color="#FFFFFF"
                style={{ marginRight: 4 }}
              />
              <NativeText
                style={{ color: "#FFFFFF", fontSize: 12, fontWeight: "700" }}
              >
                Add option
              </NativeText>
            </Pressable>
          </View>
        </View>
      )}
    </View>
  );
}

/**
 * Asana Floating Assignee Dropdown Menu with Editable List (Add / Delete Assignees)
 */
export function AsanaAssigneeDropdown({
  currentAssignee,
  assignees,
  themeColors,
  onSelect,
  onAddAssignee,
  onDeleteAssignee,
  onClose,
}: {
  currentAssignee: string;
  assignees: string[];
  themeColors: TaskThemeColors;
  onSelect: (nextName: string) => void;
  onAddAssignee: (name: string) => void;
  onDeleteAssignee: (name: string) => void;
  onClose: () => void;
}) {
  const { isDarkmode, cardSurface, subtleSurface, borderColor, fieldText, mutedText } =
    themeColors;

  const [isEditing, setIsEditing] = useState<boolean>(false);
  const [newName, setNewName] = useState<string>("");

  const handleAdd = () => {
    const trimmed = newName.trim();
    if (!trimmed) return;
    onAddAssignee(trimmed);
    setNewName("");
  };

  return (
    <View
      {...(Platform.OS === "web"
        ? ({ onMouseDown: stopWebEventPropagation } as any)
        : {})}
      style={[
        styles.attrDropdownContainer,
        { backgroundColor: cardSurface, borderColor: borderColor },
      ]}
    >
      <View
        style={[styles.attrDropdownHeader, { borderBottomColor: borderColor }]}
      >
        <NativeText
          style={{ color: mutedText, fontSize: 12, fontWeight: "600" }}
        >
          {isEditing ? "Edit assignees" : "Assignee"}
        </NativeText>
        <Pressable
          onPress={() => {
            if (isEditing) setIsEditing(false);
            else onClose();
          }}
          style={{ paddingHorizontal: 4, paddingVertical: 2 }}
        >
          {isEditing ? (
            <NativeText
              style={{ color: "#E75246", fontSize: 12, fontWeight: "700" }}
            >
              Done
            </NativeText>
          ) : (
            <Ionicons name="close" size={14} color={mutedText} />
          )}
        </Pressable>
      </View>

      {!isEditing ? (
        <>
          <ScrollView
            style={{ maxHeight: 190 }}
            nestedScrollEnabled
            showsVerticalScrollIndicator={true}
          >
            <Pressable
              onPress={() => {
                onSelect("");
                onClose();
              }}
              style={[
                styles.attrDropdownRow,
                !currentAssignee.trim()
                  ? {
                      backgroundColor: isDarkmode
                        ? "rgba(231, 82, 70, 0.16)"
                        : "#F3F4F6",
                    }
                  : null,
              ]}
            >
              <View
                style={[
                  styles.attrSelectedLeftBar,
                  {
                    backgroundColor: !currentAssignee.trim()
                      ? "#E75246"
                      : "transparent",
                  },
                ]}
              />
              <View style={styles.attrCheckCol}>
                {!currentAssignee.trim() ? (
                  <Ionicons name="checkmark" size={14} color={fieldText} />
                ) : null}
              </View>
              <NativeText style={{ color: mutedText, fontSize: 12.5 }}>
                — Unassigned
              </NativeText>
            </Pressable>

            {assignees.map((person) => {
              const isSelected =
                currentAssignee.trim().toLowerCase() === person.toLowerCase();
              return (
                <Pressable
                  key={person}
                  onPress={() => {
                    onSelect(person);
                    onClose();
                  }}
                  style={[
                    styles.attrDropdownRow,
                    isSelected
                      ? {
                          backgroundColor: isDarkmode
                            ? "rgba(231, 82, 70, 0.16)"
                            : "#F3F4F6",
                        }
                      : null,
                  ]}
                >
                  <View
                    style={[
                      styles.attrSelectedLeftBar,
                      {
                        backgroundColor: isSelected ? "#E75246" : "transparent",
                      },
                    ]}
                  />
                  <View style={styles.attrCheckCol}>
                    {isSelected ? (
                      <Ionicons name="checkmark" size={14} color={fieldText} />
                    ) : null}
                  </View>
                  <View
                    style={[
                      styles.asanaAvatarCircle,
                      { width: 20, height: 20, borderRadius: 10, marginRight: 8 },
                    ]}
                  >
                    <NativeText
                      style={[styles.asanaAvatarInitials, { fontSize: 9 }]}
                    >
                      {getUserInitials(person)}
                    </NativeText>
                  </View>
                  <NativeText
                    numberOfLines={1}
                    style={{
                      color: fieldText,
                      fontSize: 12.5,
                      fontWeight: isSelected ? "700" : "500",
                      flex: 1,
                    }}
                  >
                    {person}
                  </NativeText>
                </Pressable>
              );
            })}
          </ScrollView>

          <Pressable
            onPress={() => setIsEditing(true)}
            style={[
              styles.attrDropdownFooterBtn,
              { borderTopColor: borderColor },
            ]}
          >
            <Ionicons
              name="pencil-outline"
              size={14}
              color={mutedText}
              style={{ marginRight: 8 }}
            />
            <NativeText
              style={{ color: fieldText, fontSize: 12.5, fontWeight: "500" }}
            >
              Edit options
            </NativeText>
          </Pressable>
        </>
      ) : (
        <View style={{ padding: 10 }}>
          <ScrollView style={{ maxHeight: 140, marginBottom: 8 }} nestedScrollEnabled>
            {assignees.map((person) => (
              <View key={person} style={styles.attrEditOptionRow}>
                <NativeText
                  numberOfLines={1}
                  style={{ color: fieldText, fontSize: 12.5, flex: 1 }}
                >
                  {person}
                </NativeText>
                <Pressable
                  onPress={() => onDeleteAssignee(person)}
                  style={styles.attrDeleteOptionBtn}
                >
                  <Ionicons name="trash-outline" size={14} color="#DC4C3E" />
                </Pressable>
              </View>
            ))}
          </ScrollView>
          <View style={[styles.attrAddNewBox, { borderTopColor: borderColor }]}>
            <NativeTextInput
              placeholder="Add assignee name..."
              placeholderTextColor={mutedText}
              value={newName}
              onChangeText={setNewName}
              onSubmitEditing={handleAdd}
              style={[
                styles.attrNewOptionInput,
                {
                  color: fieldText,
                  backgroundColor: subtleSurface,
                  borderColor: borderColor,
                },
              ]}
            />
            <Pressable
              onPress={handleAdd}
              style={[
                styles.attrAddConfirmBtn,
                { opacity: newName.trim() ? 1 : 0.5 },
              ]}
            >
              <Ionicons
                name="add"
                size={14}
                color="#FFFFFF"
                style={{ marginRight: 4 }}
              />
              <NativeText
                style={{ color: "#FFFFFF", fontSize: 12, fontWeight: "700" }}
              >
                Add assignee
              </NativeText>
            </Pressable>
          </View>
        </View>
      )}
    </View>
  );
}

type AsanaCardInnerProps = {
  item: TaskItem;
  themeColors: TaskThemeColors;
  attributeOptions: AttributeOptionsMap;
  assigneeOptions: string[];
  activePopover: ActivePopoverState;
  setActivePopover: React.Dispatch<React.SetStateAction<ActivePopoverState>>;
  isGhostOverlay?: boolean;
  isDimmedSource?: boolean;
  onToggleStatus: (item: TaskItem, nextStatus: string) => Promise<void>;
  onUpdateTaskFields: (
    taskKey: string,
    updates: Partial<TaskItem>
  ) => Promise<void>;
  onAddAttributeOption: (
    field: AttributeFieldKey,
    label: string,
    swatch: { bg: string; text: string }
  ) => void;
  onDeleteAttributeOption: (field: AttributeFieldKey, optionId: string) => void;
  onAddAssigneeOption: (name: string) => void;
  onDeleteAssigneeOption: (name: string) => void;
  onOpenDetail: (item: TaskItem) => void;
  onOpenEdit: (item: TaskItem) => void;
  onConfirmDelete: (rowKey: string, attachmentURL?: string) => void;
  onOpenMoveMenu?: (item: TaskItem) => void;
  onWebMouseDownCard?: (e: any) => void;
  shouldSuppressClick?: () => boolean;
  canEditTasks?: boolean;
  priorityScore?: number;
};

function AsanaCardSurface({
  item,
  themeColors,
  attributeOptions,
  assigneeOptions,
  activePopover,
  setActivePopover,
  isGhostOverlay = false,
  isDimmedSource = false,
  onToggleStatus,
  onUpdateTaskFields,
  onAddAttributeOption,
  onDeleteAttributeOption,
  onAddAssigneeOption,
  onDeleteAssigneeOption,
  onOpenDetail,
  onOpenEdit,
  onConfirmDelete,
  onOpenMoveMenu,
  onWebMouseDownCard,
  shouldSuppressClick,
  canEditTasks = true,
  priorityScore,
}: AsanaCardInnerProps) {
  const { isDarkmode, cardSurface, subtleSurface, borderColor, fieldText, mutedText } =
    themeColors;

  const [cardHovered, setCardHovered] = useState<boolean>(false);
  const [cardPressed, setCardPressed] = useState<boolean>(false);
  const [hoveredHint, setHoveredHint] = useState<
    | null
    | "priority"
    | "effort"
    | "category"
    | "complete"
    | "assignee"
    | "dueDate"
    | "edit"
  >(null);

  const isCompleted = item.status === "Completed";
  const effortValue = resolveTaskEffortValue(item);
  const priorityTag = resolveAttributeTag(
    "priority",
    item.priority,
    attributeOptions
  );
  const effortTag = resolveAttributeTag(
    "effort",
    effortValue,
    attributeOptions
  );
  const categoryTag = resolveAttributeTag(
    "category",
    item.category,
    attributeOptions
  );

  const { label: dateLabel, isOverdueOrSoon } = formatAsanaCardDate(
    item.dueDate
  );
  const assigneeName = (item.CreatedUser?.CreatedUserName ?? "").trim();
  const initials = getUserInitials(assigneeName);
  const steps = Array.isArray(item.steps) ? item.steps : [];
  const completedSteps = steps.filter((s) => s.completed).length;

  const isPopoverOpenOnThisCard =
    !isGhostOverlay && activePopover?.targetKey === item.key;
  const openField = isPopoverOpenOnThisCard ? activePopover?.field : null;

  const toggleCardPopover = (field: ActivePopoverKind) => {
    if (!canEditTasks || shouldSuppressClick?.()) return;
    setHoveredHint(null);
    setActivePopover((prev) =>
      prev && prev.targetKey === item.key && prev.field === field
        ? null
        : { targetKey: item.key, field }
    );
  };

  const handleSelectAttribute = (field: AttributeFieldKey, nextVal: string) => {
    if (field === "priority") {
      void onUpdateTaskFields(item.key, { priority: nextVal });
    } else if (field === "effort") {
      void onUpdateTaskFields(item.key, {
        effort: nextVal,
        estimatedMinutes: mapEffortLabelToMinutes(nextVal),
      });
    } else if (field === "category") {
      void onUpdateTaskFields(item.key, { category: nextVal });
    }
  };

  const handleSelectAssignee = (nextName: string) => {
    void onUpdateTaskFields(item.key, {
      CreatedUser: {
        ...(item.CreatedUser || {}),
        CreatedUserName: nextName,
      },
    });
  };

  const handleSelectDueDate = (picked: Date) => {
    const formatted = formatDateToDDMMYYYY(picked);
    void onUpdateTaskFields(item.key, { dueDate: formatted });
    setActivePopover(null);
  };

  const webMouseProps: any =
    Platform.OS === "web" && !isGhostOverlay
      ? {
          onMouseDown: onWebMouseDownCard,
          onMouseEnter: () => setCardHovered(true),
          onMouseLeave: () => {
            setCardHovered(false);
            setHoveredHint(null);
          },
        }
      : {};

  const isCardPopped =
    !isGhostOverlay &&
    !isDimmedSource &&
    !isPopoverOpenOnThisCard &&
    (cardHovered || cardPressed);

  return (
    <View
      {...webMouseProps}
      style={[
        styles.asanaCard,
        {
          backgroundColor: cardSurface,
          borderColor: isGhostOverlay
            ? "#E75246"
            : isDimmedSource
            ? "#E75246"
            : isPopoverOpenOnThisCard
            ? isDarkmode
              ? "#FF756A"
              : "#4B5563"
            : cardHovered || cardPressed
            ? isDarkmode
              ? "#FF756A"
              : "#E75246"
            : isDarkmode
            ? "#343946"
            : "#E5E7EB",
          borderStyle: isDimmedSource ? "dashed" : "solid",
          opacity: isDimmedSource ? 0.32 : 1,
          zIndex: isPopoverOpenOnThisCard
            ? 4000
            : hoveredHint
            ? 2000
            : isCardPopped
            ? 500
            : 1,
        },
        !isGhostOverlay && !isDimmedSource && !isPopoverOpenOnThisCard
          ? getTaskPopLiftStyle(isCardPopped, "boardCard", isDarkmode)
          : null,
        isGhostOverlay ? styles.asanaGhostOverlayShadow : null,
        Platform.OS === "web"
          ? ({
              cursor: !canEditTasks
                ? "pointer"
                : isGhostOverlay
                ? "grabbing"
                : "grab",
              userSelect: "none",
            } as any)
          : null,
      ]}
    >
      {/* Row 1: Checkmark Circle + Task Title + Hover Edit Pencil */}
      <View style={styles.asanaCardTitleRow}>
        <View style={{ position: "relative", zIndex: hoveredHint === "complete" ? 500 : 1 }}>
          {canEditTasks && hoveredHint === "complete" && !isPopoverOpenOnThisCard ? (
            <TooltipBadge
              label={isCompleted ? "Mark incomplete" : "Mark complete"}
            />
          ) : null}
          <Pressable
            disabled={!canEditTasks}
            {...(Platform.OS === "web"
              ? ({ onMouseDown: stopWebEventPropagation } as any)
              : {})}
            onHoverIn={() => {
              if (canEditTasks) setHoveredHint("complete");
            }}
            onHoverOut={() =>
              setHoveredHint((prev) => (prev === "complete" ? null : prev))
            }
            onPress={() => {
              if (!canEditTasks || shouldSuppressClick?.()) return;
              void onToggleStatus(item, isCompleted ? "To Do" : "Completed");
            }}
            style={[
              styles.asanaCheckCircle,
              {
                backgroundColor: isCompleted ? "#5EC282" : "transparent",
                borderColor: isCompleted ? "#5EC282" : mutedText,
                opacity: canEditTasks ? 1 : 0.55,
              },
            ]}
          >
            <Ionicons
              name="checkmark"
              size={11}
              color={isCompleted ? "#FFFFFF" : mutedText}
            />
          </Pressable>
        </View>

        <Pressable
          style={{ flex: 1, paddingRight: 4 }}
          onPressIn={() => setCardPressed(true)}
          onPressOut={() => setCardPressed(false)}
          onPress={() => {
            if (shouldSuppressClick?.()) return;
            onOpenDetail(item);
          }}
        >
          <NativeText
            style={{
              color: isCompleted ? mutedText : fieldText,
              fontSize: 13.5,
              fontWeight: "600",
              textDecorationLine: isCompleted ? "line-through" : "none",
            }}
          >
            {item.taskTitle || "Untitled task"}
          </NativeText>
        </Pressable>

        {/* Top-Right Asana Hover Pencil Icon (Editors & Admins only) */}
        {canEditTasks ? (
          <View style={{ position: "relative", zIndex: hoveredHint === "edit" ? 500 : 1 }}>
            {hoveredHint === "edit" && !isPopoverOpenOnThisCard ? (
              <TooltipBadge label="Edit task" />
            ) : null}
            <Pressable
              {...(Platform.OS === "web"
                ? ({ onMouseDown: stopWebEventPropagation } as any)
                : {})}
              onHoverIn={() => setHoveredHint("edit")}
              onHoverOut={() =>
                setHoveredHint((prev) => (prev === "edit" ? null : prev))
              }
              onPress={() => {
                if (shouldSuppressClick?.()) return;
                onOpenEdit(item);
              }}
              style={[
                styles.asanaHoverEditIconBtn,
                {
                  backgroundColor: cardHovered ? subtleSurface : "transparent",
                  borderColor: cardHovered ? borderColor : "transparent",
                  opacity: Platform.OS === "web" ? (cardHovered ? 1 : 0.45) : 0.85,
                },
              ]}
            >
              <Ionicons name="pencil-outline" size={13} color={mutedText} />
            </Pressable>
          </View>
        ) : null}
      </View>

      {item.attachmentURL ? (
        /\.(png|jpe?g|gif|webp|bmp|heic)(\?|$)/i.test(
          item.attachmentName || item.attachmentURL
        ) && !item.attachmentType?.match(/^(PDF|DOC|DOCX|XLS|XLSX|PPT|PPTX|TXT|CSV|ZIP|RAR)$/i) ? (
          <Pressable
            onPressIn={() => setCardPressed(true)}
            onPressOut={() => setCardPressed(false)}
            onPress={() => {
              if (shouldSuppressClick?.()) return;
              onOpenDetail(item);
            }}
          >
            <Image
              source={{ uri: item.attachmentURL }}
              {...(Platform.OS === "web" ? ({ draggable: false } as any) : {})}
              style={styles.asanaCardImage}
            />
          </Pressable>
        ) : (
          <Pressable
            onPress={() => {
              if (shouldSuppressClick?.()) return;
              onOpenDetail(item);
            }}
            style={{
              flexDirection: "row",
              alignItems: "center",
              paddingHorizontal: 9,
              paddingVertical: 7,
              borderRadius: 6,
              borderWidth: 1,
              borderColor: borderColor,
              backgroundColor: subtleSurface,
              marginBottom: 10,
              gap: 7,
            }}
          >
            <Ionicons name="document-text-outline" size={16} color="#E75246" />
            <NativeText
              numberOfLines={1}
              style={{
                color: fieldText,
                fontSize: 12,
                fontWeight: "600",
                flex: 1,
              }}
            >
              {item.attachmentName || "Attached document"}
            </NativeText>
            {item.attachmentType ? (
              <NativeText
                style={{ color: mutedText, fontSize: 10.5, fontWeight: "700" }}
              >
                {item.attachmentType}
              </NativeText>
            ) : null}
          </Pressable>
        )
      ) : null}

      {/* Row 2: 3 Interactive Asana Attribute Pills ([Priority] [Effort] [Category]) with Hover Hints & Clickable Editable Lists */}
      <View style={styles.asanaPillsRow}>
        {/* Priority Pill */}
        <View
          style={{
            position: "relative",
            zIndex: hoveredHint === "priority" ? 900 : 2,
          }}
        >
          {hoveredHint === "priority" && !isPopoverOpenOnThisCard ? (
            <TooltipBadge label="Priority" />
          ) : null}
          <Pressable
            {...(Platform.OS === "web"
              ? ({ onMouseDown: stopWebEventPropagation } as any)
              : {})}
            onHoverIn={() => setHoveredHint("priority")}
            onHoverOut={() =>
              setHoveredHint((prev) => (prev === "priority" ? null : prev))
            }
            onPress={() => toggleCardPopover("priority")}
            style={[
              styles.asanaAttributePill,
              priorityTag
                ? { backgroundColor: priorityTag.bg }
                : [
                    styles.asanaEmptyAttributePill,
                    { borderColor: borderColor, backgroundColor: subtleSurface },
                  ],
            ]}
          >
            <NativeText
              style={{
                color: priorityTag ? priorityTag.text : mutedText,
                fontSize: 11,
                fontWeight: priorityTag ? "700" : "500",
              }}
            >
              {priorityTag ? priorityTag.label : "+ Priority"}
            </NativeText>
          </Pressable>
        </View>

        {/* Effort Pill */}
        <View
          style={{
            position: "relative",
            zIndex: hoveredHint === "effort" ? 900 : 2,
          }}
        >
          {hoveredHint === "effort" && !isPopoverOpenOnThisCard ? (
            <TooltipBadge label="Effort" />
          ) : null}
          <Pressable
            {...(Platform.OS === "web"
              ? ({ onMouseDown: stopWebEventPropagation } as any)
              : {})}
            onHoverIn={() => setHoveredHint("effort")}
            onHoverOut={() =>
              setHoveredHint((prev) => (prev === "effort" ? null : prev))
            }
            onPress={() => toggleCardPopover("effort")}
            style={[
              styles.asanaAttributePill,
              effortTag
                ? { backgroundColor: effortTag.bg }
                : [
                    styles.asanaEmptyAttributePill,
                    { borderColor: borderColor, backgroundColor: subtleSurface },
                  ],
            ]}
          >
            <NativeText
              style={{
                color: effortTag ? effortTag.text : mutedText,
                fontSize: 11,
                fontWeight: effortTag ? "700" : "500",
              }}
            >
              {effortTag ? effortTag.label : "+ Effort"}
            </NativeText>
          </Pressable>
        </View>

        {/* Category Pill */}
        <View
          style={{
            position: "relative",
            zIndex: hoveredHint === "category" ? 900 : 2,
          }}
        >
          {hoveredHint === "category" && !isPopoverOpenOnThisCard ? (
            <TooltipBadge label="Category" />
          ) : null}
          <Pressable
            {...(Platform.OS === "web"
              ? ({ onMouseDown: stopWebEventPropagation } as any)
              : {})}
            onHoverIn={() => setHoveredHint("category")}
            onHoverOut={() =>
              setHoveredHint((prev) => (prev === "category" ? null : prev))
            }
            onPress={() => toggleCardPopover("category")}
            style={[
              styles.asanaAttributePill,
              categoryTag
                ? { backgroundColor: categoryTag.bg }
                : [
                    styles.asanaEmptyAttributePill,
                    { borderColor: borderColor, backgroundColor: subtleSurface },
                  ],
            ]}
          >
            <NativeText
              style={{
                color: categoryTag ? categoryTag.text : mutedText,
                fontSize: 11,
                fontWeight: categoryTag ? "700" : "500",
              }}
            >
              {categoryTag ? categoryTag.label : "+ Category"}
            </NativeText>
          </Pressable>
        </View>

        {typeof priorityScore === "number" && !isCompleted ? (() => {
          const scoreMeta = getPriorityScoreMeta(priorityScore);
          return (
            <View
              style={[
                styles.asanaAttributePill,
                { backgroundColor: scoreMeta.bg },
              ]}
            >
              <NativeText
                style={{
                  color: scoreMeta.text,
                  fontSize: 10.5,
                  fontWeight: "800",
                }}
              >
                {scoreMeta.label} {priorityScore.toFixed(2)}
              </NativeText>
            </View>
          );
        })() : null}
      </View>

      {/* Row 3: Bottom Assignee + Due Date + Subtasks + Quick Del */}
      <View style={styles.asanaCardFooterRow}>
        <View style={styles.asanaCardFooterLeft}>
          {/* Interactive Assignee Icon (Dashed circle when unassigned, initials circle when assigned) */}
          <View
            style={{
              position: "relative",
              zIndex: hoveredHint === "assignee" ? 900 : 1,
            }}
          >
            {hoveredHint === "assignee" && !isPopoverOpenOnThisCard ? (
              <TooltipBadge
                label={assigneeName ? `Assignee: ${assigneeName}` : "Assignee"}
              />
            ) : null}
            <Pressable
              {...(Platform.OS === "web"
                ? ({ onMouseDown: stopWebEventPropagation } as any)
                : {})}
              onHoverIn={() => setHoveredHint("assignee")}
              onHoverOut={() =>
                setHoveredHint((prev) => (prev === "assignee" ? null : prev))
              }
              onPress={() => toggleCardPopover("assignee")}
              style={
                initials
                  ? styles.asanaAvatarCircle
                  : [styles.asanaDashedCircleIcon, { borderColor: mutedText }]
              }
            >
              {initials ? (
                <NativeText style={styles.asanaAvatarInitials}>
                  {initials}
                </NativeText>
              ) : (
                <Ionicons name="person-outline" size={13} color={mutedText} />
              )}
            </Pressable>
          </View>

          {/* Interactive Due Date / Calendar Icon */}
          <View
            style={{
              position: "relative",
              zIndex: hoveredHint === "dueDate" ? 900 : 1,
            }}
          >
            {hoveredHint === "dueDate" && !isPopoverOpenOnThisCard ? (
              <TooltipBadge label="Due date" />
            ) : null}
            <Pressable
              {...(Platform.OS === "web"
                ? ({ onMouseDown: stopWebEventPropagation } as any)
                : {})}
              onHoverIn={() => setHoveredHint("dueDate")}
              onHoverOut={() =>
                setHoveredHint((prev) => (prev === "dueDate" ? null : prev))
              }
              onPress={() => toggleCardPopover("dueDate")}
              style={
                dateLabel
                  ? styles.asanaDateInlineBtn
                  : [styles.asanaDashedCircleIcon, { borderColor: mutedText }]
              }
            >
              {dateLabel ? (
                <NativeText
                  style={{
                    color: isCompleted
                      ? mutedText
                      : isOverdueOrSoon
                      ? "#DC4C3E"
                      : mutedText,
                    fontSize: 11.5,
                    fontWeight: "500",
                  }}
                >
                  {dateLabel}
                </NativeText>
              ) : (
                <Ionicons name="calendar-outline" size={13} color={mutedText} />
              )}
            </Pressable>
          </View>

          {steps.length > 0 ? (
            <NativeText style={{ color: mutedText, fontSize: 11 }}>
              • ☑ {completedSteps}/{steps.length}
            </NativeText>
          ) : null}
        </View>

        {canEditTasks ? (
          <View style={styles.asanaCardQuickBtns}>
            {onOpenMoveMenu ? (
              <Pressable
                accessibilityLabel="Move task to another column"
                hitSlop={6}
                {...(Platform.OS === "web"
                  ? ({ onMouseDown: stopWebEventPropagation } as any)
                  : {})}
                onPress={() => {
                  if (shouldSuppressClick?.()) return;
                  onOpenMoveMenu(item);
                }}
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  paddingHorizontal: 5,
                  paddingVertical: 2,
                  marginRight: 4,
                }}
              >
                <Ionicons
                  name="swap-horizontal-outline"
                  size={13}
                  color={mutedText}
                  style={{ marginRight: 2 }}
                />
                <NativeText
                  style={{ color: mutedText, fontSize: 11, fontWeight: "600" }}
                >
                  Move
                </NativeText>
              </Pressable>
            ) : null}
            <Pressable
              {...(Platform.OS === "web"
                ? ({ onMouseDown: stopWebEventPropagation } as any)
                : {})}
              onPress={() => {
                if (shouldSuppressClick?.()) return;
                onConfirmDelete(item.key, item.attachmentURL);
              }}
              style={{ paddingHorizontal: 4, paddingVertical: 2 }}
            >
              <NativeText
                style={{ color: "#DC4C3E", fontSize: 11, fontWeight: "600" }}
              >
                Del
              </NativeText>
            </Pressable>
          </View>
        ) : null}
      </View>

      {/* Active Floating Popover Menu anchored inside this Card (matches Screenshot 3) */}
      {isPopoverOpenOnThisCard &&
      (openField === "priority" ||
        openField === "effort" ||
        openField === "category") ? (
        <View
          style={[
            styles.cardPopoverAnchor,
            { top: item.attachmentURL ? 176 : 68 },
          ]}
        >
          <AsanaAttributeDropdown
            field={openField}
            currentValue={
              openField === "priority"
                ? item.priority ?? ""
                : openField === "effort"
                ? effortValue
                : item.category ?? ""
            }
            options={attributeOptions[openField]}
            themeColors={themeColors}
            onSelect={(val) => handleSelectAttribute(openField, val)}
            onAddOption={onAddAttributeOption}
            onDeleteOption={onDeleteAttributeOption}
            onClose={() => setActivePopover(null)}
          />
        </View>
      ) : null}

      {isPopoverOpenOnThisCard && openField === "assignee" ? (
        <View style={[styles.cardPopoverAnchor, { top: "100%", marginTop: 4 }]}>
          <AsanaAssigneeDropdown
            currentAssignee={assigneeName}
            assignees={assigneeOptions}
            themeColors={themeColors}
            onSelect={handleSelectAssignee}
            onAddAssignee={onAddAssigneeOption}
            onDeleteAssignee={onDeleteAssigneeOption}
            onClose={() => setActivePopover(null)}
          />
        </View>
      ) : null}

      {isPopoverOpenOnThisCard && openField === "dueDate" ? (
        <View
          {...(Platform.OS === "web"
            ? ({ onMouseDown: stopWebEventPropagation } as any)
            : {})}
          style={[
            styles.cardDatePopoverAnchor,
            { backgroundColor: cardSurface, borderColor: borderColor },
          ]}
        >
          <ExpoDateTimePickerField
            mode="date"
            valueDate={parseDDMMYYYYToDate(item.dueDate) || new Date()}
            isDarkmode={isDarkmode}
            onSelectDate={handleSelectDueDate}
            onClose={() => setActivePopover(null)}
          />
          {item.dueDate ? (
            <Pressable
              onPress={() => {
                void onUpdateTaskFields(item.key, { dueDate: "" });
                setActivePopover(null);
              }}
              style={[
                styles.clearDateBtn,
                { borderTopColor: borderColor },
              ]}
            >
              <NativeText
                style={{ color: "#DC4C3E", fontSize: 12, fontWeight: "600" }}
              >
                Clear due date
              </NativeText>
            </Pressable>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

/**
 * Asana-style In-Column Inline "+ Add task" Composer Card (matches Screenshot 4)
 */
function AsanaInlineAddCard({
  columnStatus,
  themeColors,
  attributeOptions,
  assigneeOptions,
  activePopover,
  setActivePopover,
  onAddAttributeOption,
  onDeleteAttributeOption,
  onAddAssigneeOption,
  onDeleteAssigneeOption,
  onSaveInlineTask,
  onCancel,
}: {
  columnStatus: string;
  themeColors: TaskThemeColors;
  attributeOptions: AttributeOptionsMap;
  assigneeOptions: string[];
  activePopover: ActivePopoverState;
  setActivePopover: React.Dispatch<React.SetStateAction<ActivePopoverState>>;
  onAddAttributeOption: (
    field: AttributeFieldKey,
    label: string,
    swatch: { bg: string; text: string }
  ) => void;
  onDeleteAttributeOption: (field: AttributeFieldKey, optionId: string) => void;
  onAddAssigneeOption: (name: string) => void;
  onDeleteAssigneeOption: (name: string) => void;
  onSaveInlineTask: (payload: {
    taskTitle: string;
    status: string;
    priority?: string;
    effort?: string;
    estimatedMinutes?: number;
    category?: string;
    dueDate?: string;
    assigneeName?: string;
  }) => Promise<boolean>;
  onCancel: () => void;
}) {
  const { isDarkmode, cardSurface, subtleSurface, borderColor, fieldText, mutedText } =
    themeColors;

  const [taskTitle, setTaskTitle] = useState<string>("");
  const [priority, setPriority] = useState<string>("");
  const [effort, setEffort] = useState<string>("");
  const [category, setCategory] = useState<string>("");
  const [assignee, setAssignee] = useState<string>("");
  const [dueDate, setDueDate] = useState<string>("");
  const [saving, setSaving] = useState<boolean>(false);
  const [hoveredHint, setHoveredHint] = useState<ActivePopoverKind | null>(null);

  const isPopoverOpenHere = activePopover?.targetKey === "__inline_add__";
  const openField = isPopoverOpenHere ? activePopover?.field : null;

  const toggleComposerPopover = (field: ActivePopoverKind) => {
    setHoveredHint(null);
    setActivePopover((prev) =>
      prev && prev.targetKey === "__inline_add__" && prev.field === field
        ? null
        : { targetKey: "__inline_add__", field }
    );
  };

  const handleSubmit = async () => {
    const trimmed = taskTitle.trim();
    if (!trimmed || saving) return;
    setSaving(true);
    try {
      const ok = await onSaveInlineTask({
        taskTitle: trimmed,
        status: columnStatus,
        priority,
        effort,
        estimatedMinutes: mapEffortLabelToMinutes(effort) || 60,
        category,
        dueDate,
        assigneeName: assignee,
      });
      if (ok) {
        setActivePopover(null);
        onCancel();
      }
    } finally {
      setSaving(false);
    }
  };

  const priorityTag = resolveAttributeTag("priority", priority, attributeOptions);
  const effortTag = resolveAttributeTag("effort", effort, attributeOptions);
  const categoryTag = resolveAttributeTag("category", category, attributeOptions);
  const assigneeInitials = getUserInitials(assignee);
  const { label: formattedDate } = formatAsanaCardDate(dueDate);

  const renderStackedFieldPill = (
    field: AttributeFieldKey,
    tag: { label: string; bg: string; text: string } | null
  ) => (
    <View
      style={{
        position: "relative",
        alignSelf: "flex-start",
        zIndex: hoveredHint === field ? 50 : 1,
      }}
    >
      {hoveredHint === field && openField !== field ? (
        <TooltipBadge label={FIELD_LABELS[field]} />
      ) : null}
      <Pressable
        onHoverIn={() => setHoveredHint(field)}
        onHoverOut={() =>
          setHoveredHint((prev) => (prev === field ? null : prev))
        }
        onPress={() => toggleComposerPopover(field)}
        style={[
          styles.inlineComposerFieldPill,
          tag
            ? { backgroundColor: tag.bg, borderColor: "transparent" }
            : {
                backgroundColor: subtleSurface,
                borderColor: borderColor,
              },
        ]}
      >
        <Ionicons
          name="chevron-down-circle-outline"
          size={13}
          color={tag ? tag.text : mutedText}
          style={{ marginRight: 5 }}
        />
        <NativeText
          style={{
            color: tag ? tag.text : mutedText,
            fontSize: 12,
            fontWeight: tag ? "700" : "500",
          }}
        >
          {tag ? tag.label : FIELD_LABELS[field]}
        </NativeText>
      </Pressable>
    </View>
  );

  const inlineAttributePopoverTop =
    openField === "priority" ? 72 : openField === "effort" ? 105 : 138;

  return (
    <View
      {...(Platform.OS === "web"
        ? ({ onMouseDown: stopWebEventPropagation } as any)
        : {})}
      style={[
        styles.asanaCard,
        styles.inlineAddCard,
        {
          backgroundColor: cardSurface,
          borderColor: isDarkmode ? "#FF756A" : "#6B7280",
          zIndex: isPopoverOpenHere ? 5000 : 100,
        },
      ]}
    >
      {/* Row 1: Checkmark circle + "Write a task name" input */}
      <View style={styles.inlineAddTitleRow}>
        <View
          style={[
            styles.asanaCheckCircle,
            { borderColor: mutedText, marginTop: 2 },
          ]}
        >
          <Ionicons name="checkmark" size={11} color={mutedText} />
        </View>
        <NativeTextInput
          placeholder="Write a task name"
          placeholderTextColor={mutedText}
          value={taskTitle}
          onChangeText={setTaskTitle}
          onSubmitEditing={() => void handleSubmit()}
          autoFocus
          style={[
            styles.inlineAddTitleInput,
            { color: fieldText },
            Platform.OS === "web" ? ({ outlineStyle: "none" } as any) : null,
          ]}
        />
      </View>

      {/* Stacked Selector Rows: Priority, Effort, Category (matches Screenshot 4) */}
      <View style={[styles.inlineComposerFieldsStack, { zIndex: 2 }]}>
        {renderStackedFieldPill("priority", priorityTag)}
        {renderStackedFieldPill("effort", effortTag)}
        {renderStackedFieldPill("category", categoryTag)}
      </View>

      {/* Footer: Dashed Assignee Circle + Dashed Calendar Circle + Cancel/Add */}
      <View style={[styles.inlineComposerFooterRow, { zIndex: 1 }]}>
        <View style={styles.inlineComposerFooterIcons}>
          {/* Dashed Assignee Icon */}
          <View
            style={{
              position: "relative",
              zIndex: hoveredHint === "assignee" ? 50 : 1,
            }}
          >
            {hoveredHint === "assignee" && openField !== "assignee" ? (
              <TooltipBadge
                label={assignee ? `Assignee: ${assignee}` : "Assignee"}
              />
            ) : null}
            <Pressable
              onHoverIn={() => setHoveredHint("assignee")}
              onHoverOut={() =>
                setHoveredHint((prev) => (prev === "assignee" ? null : prev))
              }
              onPress={() => toggleComposerPopover("assignee")}
              style={
                assigneeInitials
                  ? styles.asanaAvatarCircle
                  : [styles.asanaDashedCircleIcon, { borderColor: mutedText }]
              }
            >
              {assigneeInitials ? (
                <NativeText style={styles.asanaAvatarInitials}>
                  {assigneeInitials}
                </NativeText>
              ) : (
                <Ionicons name="person-outline" size={14} color={mutedText} />
              )}
            </Pressable>
          </View>

          {/* Dashed Calendar Due Date Icon */}
          <View
            style={{
              position: "relative",
              zIndex: hoveredHint === "dueDate" ? 50 : 1,
            }}
          >
            {hoveredHint === "dueDate" && openField !== "dueDate" ? (
              <TooltipBadge label="Due date" />
            ) : null}
            <Pressable
              onHoverIn={() => setHoveredHint("dueDate")}
              onHoverOut={() =>
                setHoveredHint((prev) => (prev === "dueDate" ? null : prev))
              }
              onPress={() => toggleComposerPopover("dueDate")}
              style={
                formattedDate
                  ? [
                      styles.inlineSelectedDatePill,
                      {
                        backgroundColor: subtleSurface,
                        borderColor: borderColor,
                      },
                    ]
                  : [styles.asanaDashedCircleIcon, { borderColor: mutedText }]
              }
            >
              <Ionicons
                name="calendar-outline"
                size={13}
                color={formattedDate ? "#E75246" : mutedText}
              />
              {formattedDate ? (
                <NativeText
                  style={{
                    color: fieldText,
                    fontSize: 11,
                    fontWeight: "600",
                    marginLeft: 4,
                  }}
                >
                  {formattedDate}
                </NativeText>
              ) : null}
            </Pressable>
          </View>
        </View>

        <View style={styles.inlineComposerActions}>
          <Pressable
            onPress={() => {
              setActivePopover(null);
              onCancel();
            }}
            style={{ paddingHorizontal: 6, paddingVertical: 5 }}
          >
            <NativeText style={{ color: mutedText, fontSize: 11.5, fontWeight: "600" }}>
              Cancel
            </NativeText>
          </Pressable>
          <Pressable
            disabled={!taskTitle.trim() || saving}
            onPress={() => void handleSubmit()}
            style={[
              styles.inlineComposerSaveBtn,
              { opacity: taskTitle.trim() && !saving ? 1 : 0.45 },
            ]}
          >
            <NativeText
              style={{ color: "#FFFFFF", fontSize: 11.5, fontWeight: "700" }}
            >
              {saving ? "..." : "Add"}
            </NativeText>
          </Pressable>
        </View>
      </View>

      {/* Single Last-Child Floating Popover Layer (Guarantees Zero Overlap with Footer or Other Pills) */}
      {isPopoverOpenHere &&
      (openField === "priority" ||
        openField === "effort" ||
        openField === "category") ? (
        <View
          style={[
            styles.cardPopoverAnchor,
            { top: inlineAttributePopoverTop, left: 12, zIndex: 9999 },
          ]}
        >
          <AsanaAttributeDropdown
            field={openField}
            currentValue={
              openField === "priority"
                ? priority
                : openField === "effort"
                ? effort
                : category
            }
            options={attributeOptions[openField]}
            themeColors={themeColors}
            onSelect={(val) => {
              if (openField === "priority") setPriority(val);
              else if (openField === "effort") setEffort(val);
              else setCategory(val);
            }}
            onAddOption={onAddAttributeOption}
            onDeleteOption={onDeleteAttributeOption}
            onClose={() => setActivePopover(null)}
          />
        </View>
      ) : null}

      {isPopoverOpenHere && openField === "assignee" ? (
        <View
          style={[
            styles.cardPopoverAnchor,
            { top: "100%", marginTop: 4, left: 10, zIndex: 9999 },
          ]}
        >
          <AsanaAssigneeDropdown
            currentAssignee={assignee}
            assignees={assigneeOptions}
            themeColors={themeColors}
            onSelect={setAssignee}
            onAddAssignee={onAddAssigneeOption}
            onDeleteAssignee={onDeleteAssigneeOption}
            onClose={() => setActivePopover(null)}
          />
        </View>
      ) : null}

      {isPopoverOpenHere && openField === "dueDate" ? (
        <View
          style={[
            styles.cardDatePopoverAnchor,
            {
              top: "100%",
              marginTop: 6,
              left: 0,
              zIndex: 9999,
              backgroundColor: cardSurface,
              borderColor: borderColor,
            },
          ]}
        >
          <ExpoDateTimePickerField
            mode="date"
            valueDate={parseDDMMYYYYToDate(dueDate) || new Date()}
            isDarkmode={isDarkmode}
            onSelectDate={(picked) => {
              setDueDate(formatDateToDDMMYYYY(picked));
              setActivePopover(null);
            }}
            onClose={() => setActivePopover(null)}
          />
          {dueDate ? (
            <Pressable
              onPress={() => {
                setDueDate("");
                setActivePopover(null);
              }}
              style={[
                styles.clearDateBtn,
                { borderTopColor: borderColor },
              ]}
            >
              <NativeText
                style={{ color: "#DC4C3E", fontSize: 12, fontWeight: "600" }}
              >
                Clear due date
              </NativeText>
            </Pressable>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

type DraggableCardProps = {
  item: TaskItem;
  sourceColumnStatus: string;
  themeColors: TaskThemeColors;
  attributeOptions: AttributeOptionsMap;
  assigneeOptions: string[];
  activePopover: ActivePopoverState;
  setActivePopover: React.Dispatch<React.SetStateAction<ActivePopoverState>>;
  isBeingDragged: boolean;
  onNativeDragStart: (task: TaskItem, sourceStatus: string) => void;
  onNativeDragMove: (sourceStatus: string, dx: number, dy: number) => void;
  onNativeDragRelease: (
    task: TaskItem,
    sourceStatus: string,
    dx: number,
    dy: number
  ) => void;
  onWebStartDrag: (
    task: TaskItem,
    sourceStatus: string,
    mouseEvent: any
  ) => void;
  shouldSuppressClick: () => boolean;
  onToggleStatus: (item: TaskItem, nextStatus: string) => Promise<void>;
  onUpdateTaskFields: (
    taskKey: string,
    updates: Partial<TaskItem>
  ) => Promise<void>;
  onAddAttributeOption: (
    field: AttributeFieldKey,
    label: string,
    swatch: { bg: string; text: string }
  ) => void;
  onDeleteAttributeOption: (field: AttributeFieldKey, optionId: string) => void;
  onAddAssigneeOption: (name: string) => void;
  onDeleteAssigneeOption: (name: string) => void;
  onOpenDetail: (item: TaskItem) => void;
  onOpenEdit: (item: TaskItem) => void;
  onConfirmDelete: (rowKey: string, attachmentURL?: string) => void;
  onOpenMoveMenu?: (item: TaskItem) => void;
  disableNativeDrag?: boolean;
  canEditTasks?: boolean;
  priorityScore?: number;
};

function DraggableAsanaCard({
  item,
  sourceColumnStatus,
  themeColors,
  attributeOptions,
  assigneeOptions,
  activePopover,
  setActivePopover,
  isBeingDragged,
  onNativeDragStart,
  onNativeDragMove,
  onNativeDragRelease,
  onWebStartDrag,
  shouldSuppressClick,
  onToggleStatus,
  onUpdateTaskFields,
  onAddAttributeOption,
  onDeleteAttributeOption,
  onAddAssigneeOption,
  onDeleteAssigneeOption,
  onOpenDetail,
  onOpenEdit,
  onConfirmDelete,
  onOpenMoveMenu,
  disableNativeDrag = false,
  canEditTasks = true,
  priorityScore,
}: DraggableCardProps) {
  const pan = useRef(new Animated.ValueXY({ x: 0, y: 0 })).current;
  const hasOpenPopover = activePopover?.targetKey === item.key;

  // Mobile / Expo Go Touch Drag via Capture-Phase PanResponder (disabled on narrow phones so horizontal column swipe never conflicts)
  const panResponder = useMemo(() => {
    if (Platform.OS === "web" || hasOpenPopover || disableNativeDrag) {
      return { panHandlers: {} };
    }
    return PanResponder.create({
      onStartShouldSetPanResponder: () => false,
      onMoveShouldSetPanResponder: (_evt, gestureState) =>
        Math.abs(gestureState.dx) > 5 || Math.abs(gestureState.dy) > 5,
      onMoveShouldSetPanResponderCapture: (_evt, gestureState) =>
        Math.abs(gestureState.dx) > 5 || Math.abs(gestureState.dy) > 5,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => {
        pan.setValue({ x: 0, y: 0 });
        onNativeDragStart(item, sourceColumnStatus);
      },
      onPanResponderMove: (_evt, gestureState) => {
        pan.setValue({ x: gestureState.dx, y: gestureState.dy });
        onNativeDragMove(sourceColumnStatus, gestureState.dx, gestureState.dy);
      },
      onPanResponderRelease: (_evt, gestureState) => {
        const finalDx = gestureState.dx;
        const finalDy = gestureState.dy;
        Animated.spring(pan, {
          toValue: { x: 0, y: 0 },
          useNativeDriver: false,
          bounciness: 4,
        }).start();
        onNativeDragRelease(item, sourceColumnStatus, finalDx, finalDy);
      },
      onPanResponderTerminate: () => {
        Animated.spring(pan, {
          toValue: { x: 0, y: 0 },
          useNativeDriver: false,
        }).start();
        onNativeDragRelease(item, sourceColumnStatus, 0, 0);
      },
    });
  }, [
    disableNativeDrag,
    hasOpenPopover,
    item,
    sourceColumnStatus,
    onNativeDragStart,
    onNativeDragMove,
    onNativeDragRelease,
    pan,
  ]);

  if (Platform.OS === "web") {
    return (
      <AsanaCardSurface
        item={item}
        themeColors={themeColors}
        attributeOptions={attributeOptions}
        assigneeOptions={assigneeOptions}
        activePopover={activePopover}
        setActivePopover={setActivePopover}
        isDimmedSource={isBeingDragged}
        onToggleStatus={onToggleStatus}
        onUpdateTaskFields={onUpdateTaskFields}
        onAddAttributeOption={onAddAttributeOption}
        onDeleteAttributeOption={onDeleteAttributeOption}
        onAddAssigneeOption={onAddAssigneeOption}
        onDeleteAssigneeOption={onDeleteAssigneeOption}
        onOpenDetail={onOpenDetail}
        onOpenEdit={onOpenEdit}
        onConfirmDelete={onConfirmDelete}
        onOpenMoveMenu={onOpenMoveMenu}
        shouldSuppressClick={shouldSuppressClick}
        canEditTasks={canEditTasks}
        onWebMouseDownCard={(e) => {
          if (!canEditTasks || hasOpenPopover || disableNativeDrag) return;
          onWebStartDrag(item, sourceColumnStatus, e);
        }}
      />
    );
  }

  return (
    <Animated.View
      {...panResponder.panHandlers}
      style={[
        styles.asanaCardAnimatedWrap,
        {
          transform: [
            { translateX: pan.x },
            { translateY: pan.y },
            { scale: isBeingDragged ? 1.03 : 1 },
          ],
          zIndex: isBeingDragged ? 9999 : hasOpenPopover ? 5000 : 1,
          elevation: isBeingDragged ? 16 : hasOpenPopover ? 14 : 1,
        },
      ]}
    >
      <AsanaCardSurface
        item={item}
        themeColors={themeColors}
        attributeOptions={attributeOptions}
        assigneeOptions={assigneeOptions}
        activePopover={activePopover}
        setActivePopover={setActivePopover}
        isGhostOverlay={isBeingDragged}
        onToggleStatus={onToggleStatus}
        onUpdateTaskFields={onUpdateTaskFields}
        onAddAttributeOption={onAddAttributeOption}
        onDeleteAttributeOption={onDeleteAttributeOption}
        onAddAssigneeOption={onAddAssigneeOption}
        onDeleteAssigneeOption={onDeleteAssigneeOption}
        onOpenDetail={onOpenDetail}
        onOpenEdit={onOpenEdit}
        onConfirmDelete={onConfirmDelete}
        onOpenMoveMenu={onOpenMoveMenu}
        shouldSuppressClick={shouldSuppressClick}
        canEditTasks={canEditTasks}
        priorityScore={priorityScore}
      />
    </Animated.View>
  );
}

export type TaskBoardViewProps = {
  taskArray: TaskItem[];
  themeColors: TaskThemeColors;
  canEditTasks?: boolean;
  priorityScoreMap?: Record<string, PriorityInsight>;
  onOpenSmartScheduler?: (taskKey?: string) => void;
  onOpenAICapture?: () => void;
  onToggleStatus: (item: TaskItem, nextStatus: string) => Promise<void>;
  onUpdateTaskFields: (
    taskKey: string,
    updates: Partial<TaskItem>
  ) => Promise<void>;
  onCreateInlineTask: (payload: {
    taskTitle: string;
    status: string;
    priority?: string;
    effort?: string;
    estimatedMinutes?: number;
    category?: string;
    dueDate?: string;
    assigneeName?: string;
  }) => Promise<boolean>;
  onOpenDetail: (item: TaskItem) => void;
  onOpenEdit: (item: TaskItem) => void;
  onConfirmDelete: (rowKey: string, attachmentURL?: string) => void;
  onNavigateAdd: (prefillDueDate?: string) => void;
  onRegisterMobileControlsTrigger?: (fn: (() => void) | null) => void;
};

export default function TaskBoardView({
  taskArray,
  themeColors,
  canEditTasks = true,
  priorityScoreMap,
  onOpenSmartScheduler,
  onOpenAICapture,
  onToggleStatus,
  onUpdateTaskFields,
  onCreateInlineTask,
  onOpenDetail,
  onOpenEdit,
  onConfirmDelete,
  onNavigateAdd,
  onRegisterMobileControlsTrigger,
}: TaskBoardViewProps) {
  // Safari-style bar: collapse on scroll down, expand on scroll up
  const onBarScroll = useCollapseOnScroll();
  const {
    width: windowWidth,
    isMobile,
    isDesktop,
    isTouchDevice,
    insets,
    mobileWithControlsClearance,
  } = useResponsiveLayout();
  const {
    isDarkmode,
    cardSurface,
    subtleSurface,
    borderColor,
    fieldText,
    mutedText,
  } = themeColors;

  const [boardContainerWidth, setBoardContainerWidth] = useState<number>(0);
  const [boardViewportHeight, setBoardViewportHeight] = useState<number>(0);
  const [showMobileControlsSheet, setShowMobileControlsSheet] =
    useState<boolean>(false);
  const [moveTargetTask, setMoveTargetTask] = useState<TaskItem | null>(null);

  useEffect(() => {
    if (!onRegisterMobileControlsTrigger) return;
    onRegisterMobileControlsTrigger(() => setShowMobileControlsSheet(true));
    return () => onRegisterMobileControlsTrigger(null);
  }, [onRegisterMobileControlsTrigger]);

  const [boardFilter, setBoardFilter] = useState<BoardFilterState>({
    kind: "all",
  });
  const [showFilterMenu, setShowFilterMenu] = useState<boolean>(false);
  const [sortMode, setSortMode] = useState<
    "none" | "priorityScore" | "startDate" | "dueDate" | "assignee"
  >("none");
  const [showSortMenu, setShowSortMenu] = useState<boolean>(false);
  const [showAddSplitMenu, setShowAddSplitMenu] = useState<boolean>(false);

  // Editable Option Lists State (Priority, Effort, Category, Assignee)
  const [attributeOptions, setAttributeOptions] = useState<AttributeOptionsMap>(
    () => loadSavedAttributeOptions()
  );
  const [customAssignees, setCustomAssignees] = useState<string[]>(() =>
    loadSavedAssignees()
  );
  const [deletedAssignees, setDeletedAssignees] = useState<string[]>([]);

  // Active floating dropdown popover & inline Asana add-task composer state
  const [activePopover, setActivePopover] = useState<ActivePopoverState>(null);
  const [inlineAddColumnStatus, setInlineAddColumnStatus] = useState<
    string | null
  >(null);

  // Drag-and-drop state
  const [draggingTask, setDraggingTask] = useState<TaskItem | null>(null);
  const [dragSourceStatus, setDragSourceStatus] = useState<string | null>(null);
  const [hoveredColumnStatus, setHoveredColumnStatus] = useState<string | null>(
    null
  );
  const [webGhostPos, setWebGhostPos] = useState<{ x: number; y: number }>({
    x: 0,
    y: 0,
  });

  const columnLayoutsRef = useRef<
    Record<string, { x: number; width: number }>
  >({});
  const columnDomNodesRef = useRef<Record<string, any>>({});
  const hoveredColumnRef = useRef<string | null>(null);
  const suppressClickUntilRef = useRef<number>(0);

  const shouldSuppressClick = useCallback(() => {
    return Date.now() < suppressClickUntilRef.current;
  }, []);

  // Editable Assignee list combining saved custom assignees + current user + existing task assignees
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

    try {
      const currentUser = auth.currentUser;
      if (currentUser) {
        pushName(currentUser.displayName || currentUser.email);
      }
    } catch {
      // Ignore if auth not initialized
    }

    taskArray.forEach((t) => pushName(t.CreatedUser?.CreatedUserName));
    customAssignees.forEach((a) => pushName(a));
    return Array.from(map.values());
  }, [taskArray, customAssignees, deletedAssignees]);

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

  const allBoardSections = useMemo(() => [...DEFAULT_BOARD_SECTIONS], []);

  const filteredAndSortedTasks = useMemo(() => {
    const filtered = taskArray.filter((t) => {
      if (boardFilter.kind === "incomplete") return t.status !== "Completed";
      if (boardFilter.kind === "completed") return t.status === "Completed";
      if (boardFilter.kind === "dueSoon") {
        if (t.status === "Completed" || !t.dueDate) return false;
        return formatAsanaCardDate(t.dueDate).isOverdueOrSoon;
      }
      if (boardFilter.kind === "priority") {
        return (
          (t.priority ?? "").trim().toLowerCase() ===
          boardFilter.value.toLowerCase()
        );
      }
      if (boardFilter.kind === "category") {
        return (
          (t.category ?? "").trim().toLowerCase() ===
          boardFilter.value.toLowerCase()
        );
      }
      return true;
    });

    if (sortMode === "none") {
      return filtered;
    }

    return [...filtered].sort((a, b) => {
      if (sortMode === "priorityScore") {
        return compareTasksByPriorityScore(a, b, priorityScoreMap);
      }
      if (sortMode === "startDate") {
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
      if (sortMode === "dueDate") {
        return (
          parseDueDateTimestamp(a.dueDate) - parseDueDateTimestamp(b.dueDate)
        );
      }
      if (sortMode === "assignee") {
        const nameA = (a.CreatedUser?.CreatedUserName ?? "").toLowerCase();
        const nameB = (b.CreatedUser?.CreatedUserName ?? "").toLowerCase();
        return nameA.localeCompare(nameB);
      }
      return 0;
    });
  }, [taskArray, boardFilter, sortMode, priorityScoreMap]);

  const activeFilterButtonLabel = useMemo(() => {
    if (boardFilter.kind === "all") return "Filter";
    if (boardFilter.kind === "incomplete") return "Filter: Incomplete";
    if (boardFilter.kind === "completed") return "Filter: Completed";
    if (boardFilter.kind === "dueSoon") return "Filter: Due soon";
    return `Filter: ${boardFilter.value}`;
  }, [boardFilter]);

  // Close open popovers on Escape key on Web
  useEffect(() => {
    if (Platform.OS !== "web" || typeof window === "undefined") return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setActivePopover(null);
        setShowFilterMenu(false);
        setShowSortMenu(false);
        setShowAddSplitMenu(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  // Web DOM BoundingBox Column Detection (100% immune to scroll offset or window layout)
  const detectWebColumnAtClientX = useCallback(
    (clientX: number, clientY: number): string | null => {
      for (let i = 0; i < allBoardSections.length; i++) {
        const sec = allBoardSections[i];
        const node = columnDomNodesRef.current[sec.statusValue];
        if (node && typeof node.getBoundingClientRect === "function") {
          const rect = node.getBoundingClientRect();
          if (
            clientX >= rect.left - 10 &&
            clientX <= rect.right + 10 &&
            clientY >= rect.top - 40 &&
            clientY <= rect.bottom + 120
          ) {
            return sec.statusValue;
          }
        }
      }
      for (let i = 0; i < allBoardSections.length; i++) {
        const sec = allBoardSections[i];
        const node = columnDomNodesRef.current[sec.statusValue];
        if (node && typeof node.getBoundingClientRect === "function") {
          const rect = node.getBoundingClientRect();
          if (clientX >= rect.left - 10 && clientX <= rect.right + 10) {
            return sec.statusValue;
          }
        }
      }
      return null;
    },
    [allBoardSections]
  );

  // Web Pointer Drag Handler (Mouse Drag across To do / In progress / Done)
  const handleWebStartDrag = useCallback(
    (task: TaskItem, sourceStatus: string, mouseEvent: any) => {
      if (Platform.OS !== "web" || typeof window === "undefined") return;
      if (mouseEvent.button !== undefined && mouseEvent.button !== 0) return;

      const startClientX = mouseEvent.clientX ?? 0;
      const startClientY = mouseEvent.clientY ?? 0;

      let offsetX = COLUMN_WIDTH / 2;
      let offsetY = 36;
      if (
        mouseEvent.currentTarget &&
        typeof mouseEvent.currentTarget.getBoundingClientRect === "function"
      ) {
        const cardRect = mouseEvent.currentTarget.getBoundingClientRect();
        offsetX = startClientX - cardRect.left;
        offsetY = startClientY - cardRect.top;
      }

      let isDraggingNow = false;

      const onWindowMouseMove = (moveEvt: MouseEvent) => {
        const dx = moveEvt.clientX - startClientX;
        const dy = moveEvt.clientY - startClientY;

        if (!isDraggingNow) {
          if (Math.abs(dx) < 5 && Math.abs(dy) < 5) return;
          isDraggingNow = true;
          setActivePopover(null);
          setDraggingTask(task);
          setDragSourceStatus(sourceStatus);
          setHoveredColumnStatus(sourceStatus);
          hoveredColumnRef.current = sourceStatus;
        }

        setWebGhostPos({
          x: moveEvt.clientX - offsetX,
          y: moveEvt.clientY - offsetY,
        });

        const detectedCol = detectWebColumnAtClientX(
          moveEvt.clientX,
          moveEvt.clientY
        );
        if (detectedCol && detectedCol !== hoveredColumnRef.current) {
          hoveredColumnRef.current = detectedCol;
          setHoveredColumnStatus(detectedCol);
        }
      };

      const onWindowMouseUp = (upEvt: MouseEvent) => {
        window.removeEventListener("mousemove", onWindowMouseMove);
        window.removeEventListener("mouseup", onWindowMouseUp);

        if (isDraggingNow) {
          suppressClickUntilRef.current = Date.now() + 180;
          const finalCol =
            detectWebColumnAtClientX(upEvt.clientX, upEvt.clientY) ||
            hoveredColumnRef.current;

          setDraggingTask(null);
          setDragSourceStatus(null);
          setHoveredColumnStatus(null);
          hoveredColumnRef.current = null;

          if (finalCol && finalCol !== sourceStatus) {
            void onToggleStatus(task, finalCol);
          }
        }
      };

      window.addEventListener("mousemove", onWindowMouseMove);
      window.addEventListener("mouseup", onWindowMouseUp);
    },
    [detectWebColumnAtClientX, onToggleStatus]
  );

  useEffect(() => {
    return () => {
      setDraggingTask(null);
      setHoveredColumnStatus(null);
    };
  }, []);

  const effectiveColumnWidth = useMemo(() => {
    if (isMobile) {
      return Math.max(264, Math.min(316, Math.round(windowWidth * 0.8)));
    }
    if (isDesktop && boardContainerWidth > 0 && allBoardSections.length > 0) {
      const avail =
        boardContainerWidth -
        40 -
        COLUMN_GAP * Math.max(0, allBoardSections.length - 1);
      return Math.max(
        COLUMN_WIDTH,
        Math.min(420, Math.floor(avail / allBoardSections.length))
      );
    }
    return COLUMN_WIDTH;
  }, [allBoardSections.length, boardContainerWidth, isDesktop, isMobile, windowWidth]);

  // Native Mobile Column Detection (by onLayout horizontal offsets)
  const detectNativeTargetColumn = (
    sourceStatus: string,
    dx: number
  ): string | null => {
    const sourceIndex = allBoardSections.findIndex(
      (s) => s.statusValue === sourceStatus
    );
    if (sourceIndex < 0) return null;

    const sourceLayout = columnLayoutsRef.current[sourceStatus];
    const sourceStartX = sourceLayout
      ? sourceLayout.x
      : sourceIndex * (effectiveColumnWidth + COLUMN_GAP);
    const draggedCenterX = sourceStartX + effectiveColumnWidth / 2 + dx;

    for (let i = 0; i < allBoardSections.length; i++) {
      const sec = allBoardSections[i];
      const layout = columnLayoutsRef.current[sec.statusValue];
      const colX = layout ? layout.x : i * (effectiveColumnWidth + COLUMN_GAP);
      const colW = layout ? layout.width : effectiveColumnWidth;

      if (draggedCenterX >= colX - 12 && draggedCenterX <= colX + colW + 12) {
        return sec.statusValue;
      }
    }

    const stepOffset = Math.round(dx / (effectiveColumnWidth + COLUMN_GAP));
    const targetIdx = Math.max(
      0,
      Math.min(allBoardSections.length - 1, sourceIndex + stepOffset)
    );
    return allBoardSections[targetIdx].statusValue;
  };

  const handleNativeCardDragStart = (task: TaskItem, sourceStatus: string) => {
    setActivePopover(null);
    setDraggingTask(task);
    setDragSourceStatus(sourceStatus);
    setHoveredColumnStatus(sourceStatus);
    hoveredColumnRef.current = sourceStatus;
  };

  const handleNativeCardDragMove = (
    sourceStatus: string,
    dx: number,
    _dy: number
  ) => {
    const targetCol = detectNativeTargetColumn(sourceStatus, dx);
    if (targetCol && targetCol !== hoveredColumnRef.current) {
      hoveredColumnRef.current = targetCol;
      setHoveredColumnStatus(targetCol);
    }
  };

  const handleNativeCardDragRelease = (
    task: TaskItem,
    sourceStatus: string,
    dx: number,
    _dy: number
  ) => {
    suppressClickUntilRef.current = Date.now() + 180;
    const targetCol = detectNativeTargetColumn(sourceStatus, dx);
    setDraggingTask(null);
    setDragSourceStatus(null);
    setHoveredColumnStatus(null);
    hoveredColumnRef.current = null;

    if (targetCol && targetCol !== sourceStatus && Math.abs(dx) > 40) {
      void onToggleStatus(task, targetCol);
    }
  };

  const handleOpenInlineAddInColumn = (statusValue: string) => {
    setActivePopover(null);
    setShowFilterMenu(false);
    setShowSortMenu(false);
    setShowAddSplitMenu(false);
    setInlineAddColumnStatus(statusValue);
  };

  const columnBoxBg = isDarkmode ? "#1C1F26" : "#F3F4F6";
  const headerBoxBg = isDarkmode ? "#222630" : "#F3F4F6";

  return (
    <View
      onLayout={(e) => {
        const nextW = Math.round(e.nativeEvent.layout.width);
        if (nextW > 0 && nextW !== boardContainerWidth) {
          setBoardContainerWidth(nextW);
        }
      }}
      {...(Platform.OS === "web"
        ? ({
            onMouseDown: () => {
              if (activePopover) setActivePopover(null);
              if (showFilterMenu) setShowFilterMenu(false);
              if (showSortMenu) setShowSortMenu(false);
              if (showAddSplitMenu) setShowAddSplitMenu(false);
            },
          } as any)
        : {})}
      style={styles.boardPageWrap}
    >
      {/* Mobile Active Filter/Sort Indicator Strip */}
      {isMobile && (boardFilter.kind !== "all" || sortMode !== "none") ? (
        <View
          style={[
            styles.mobileBoardActiveFilterBar,
            { backgroundColor: subtleSurface, borderBottomColor: borderColor },
          ]}
        >
          <NativeText
            numberOfLines={1}
            style={{ color: fieldText, fontSize: 12, fontWeight: "600", flex: 1 }}
          >
            {[
              boardFilter.kind !== "all" ? `Filter: ${boardFilter.kind}` : "",
              sortMode !== "none"
                ? `Sort: ${
                    sortMode === "priorityScore" ? "Smart priority" : sortMode
                  }`
                : "",
            ]
              .filter(Boolean)
              .join(" · ")}
          </NativeText>
          <Pressable
            onPress={() => {
              setBoardFilter({ kind: "all" });
              setSortMode("none");
            }}
            hitSlop={8}
          >
            <NativeText
              style={{ color: "#E75246", fontSize: 12, fontWeight: "700" }}
            >
              Reset
            </NativeText>
          </Pressable>
        </View>
      ) : null}

      {/* 1. Asana Board Top Action Bar (Desktop & Tablet >= 768px) */}
      {!isMobile ? (
      <View
        style={[
          styles.asanaBoardToolbar,
          {
            backgroundColor: cardSurface,
            borderBottomColor: borderColor,
            zIndex: showFilterMenu || showSortMenu || showAddSplitMenu ? 5000 : 20,
          },
        ]}
      >
        {/* Split [+ Add task | v] Button (Editors & Admins only) */}
        {canEditTasks ? (
          <View
            {...(Platform.OS === "web"
              ? ({ onMouseDown: stopWebEventPropagation } as any)
              : {})}
            style={{ position: "relative", zIndex: 5000 }}
          >
            <View
              style={[
                styles.asanaAddTaskSplitBtn,
                { backgroundColor: cardSurface, borderColor: borderColor },
              ]}
            >
              <Pressable
                onPress={() => handleOpenInlineAddInColumn("To Do")}
                style={styles.asanaAddTaskLeftPart}
              >
                <Ionicons
                  name="add"
                  size={15}
                  color={fieldText}
                  style={{ marginRight: 4 }}
                />
                <NativeText
                  style={{ color: fieldText, fontSize: 12, fontWeight: "600" }}
                >
                  Add task
                </NativeText>
              </Pressable>
              <Pressable
                onPress={() => {
                  setShowFilterMenu(false);
                  setShowSortMenu(false);
                  setShowAddSplitMenu((prev) => !prev);
                }}
                style={[
                  styles.asanaAddTaskRightPart,
                  { borderLeftColor: borderColor },
                ]}
              >
                <Ionicons name="chevron-down" size={12} color={mutedText} />
              </Pressable>
            </View>

            {showAddSplitMenu ? (
              <View
                style={[
                  styles.addSplitMenuPopover,
                  { backgroundColor: cardSurface, borderColor: borderColor },
                ]}
              >
                <Pressable
                  onPress={() => handleOpenInlineAddInColumn("To Do")}
                  style={styles.sortDropdownRow}
                >
                  <Ionicons
                    name="add-circle-outline"
                    size={15}
                    color={fieldText}
                    style={{ marginRight: 8 }}
                  />
                  <NativeText style={{ color: fieldText, fontSize: 13 }}>
                    Add task inline
                  </NativeText>
                </Pressable>
                <Pressable
                  onPress={() => {
                    setShowAddSplitMenu(false);
                    onNavigateAdd();
                  }}
                  style={styles.sortDropdownRow}
                >
                  <Ionicons
                    name="document-text-outline"
                    size={15}
                    color={fieldText}
                    style={{ marginRight: 8 }}
                  />
                  <NativeText style={{ color: fieldText, fontSize: 13 }}>
                    Open full Task Add form
                  </NativeText>
                </Pressable>
              </View>
            ) : null}
          </View>
        ) : (
          <View />
        )}

        <View style={styles.asanaToolbarRightActions}>
          {/* [≡ Filter] Button + Floating Selectable Filter Popover List */}
          <View
            {...(Platform.OS === "web"
              ? ({ onMouseDown: stopWebEventPropagation } as any)
              : {})}
            style={{ position: "relative", zIndex: showFilterMenu ? 6000 : 5000 }}
          >
            <Pressable
              onPress={() => {
                setShowAddSplitMenu(false);
                setShowSortMenu(false);
                setShowFilterMenu((prev) => !prev);
              }}
              style={[
                styles.asanaToolbarActionBtn,
                showFilterMenu
                  ? {
                      backgroundColor: subtleSurface,
                      borderRadius: 6,
                      paddingHorizontal: 8,
                    }
                  : null,
              ]}
            >
              <Ionicons
                name="filter-outline"
                size={13}
                color={
                  boardFilter.kind !== "all"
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
                    boardFilter.kind !== "all"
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
                    const isSelected = boardFilter.kind === opt.kind;
                    return (
                      <Pressable
                        key={opt.kind}
                        onPress={() => {
                          setBoardFilter({ kind: opt.kind });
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
                        style={[
                          styles.filterGroupLabel,
                          { color: mutedText },
                        ]}
                      >
                        PRIORITY
                      </NativeText>
                      {attributeOptions.priority.map((opt) => {
                        const isSelected =
                          boardFilter.kind === "priority" &&
                          boardFilter.value.toLowerCase() ===
                            opt.label.toLowerCase();
                        return (
                          <Pressable
                            key={opt.id}
                            onPress={() => {
                              setBoardFilter({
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
                                styles.asanaAttributePill,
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
                        style={[
                          styles.filterGroupLabel,
                          { color: mutedText },
                        ]}
                      >
                        CATEGORY
                      </NativeText>
                      {attributeOptions.category.map((opt) => {
                        const isSelected =
                          boardFilter.kind === "category" &&
                          boardFilter.value.toLowerCase() ===
                            opt.label.toLowerCase();
                        return (
                          <Pressable
                            key={opt.id}
                            onPress={() => {
                              setBoardFilter({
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
                                styles.asanaAttributePill,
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
                setShowAddSplitMenu(false);
                setShowFilterMenu(false);
                setShowSortMenu((prev) => !prev);
              }}
              style={[
                styles.asanaToolbarActionBtn,
                showSortMenu
                  ? {
                      backgroundColor: subtleSurface,
                      borderRadius: 6,
                      paddingHorizontal: 8,
                    }
                  : null,
              ]}
            >
              <Ionicons
                name="swap-vertical-outline"
                size={13}
                color={
                  showSortMenu || sortMode !== "none" ? fieldText : mutedText
                }
                style={{ marginRight: 4 }}
              />
              <NativeText
                style={{
                  color:
                    showSortMenu || sortMode !== "none" ? fieldText : mutedText,
                  fontSize: 12,
                  fontWeight: "600",
                }}
              >
                {sortMode === "none"
                  ? "Sort"
                  : sortMode === "priorityScore"
                  ? "Sort: Smart priority"
                  : sortMode === "startDate"
                  ? "Sort: Start date"
                  : sortMode === "dueDate"
                  ? "Sort: Due date"
                  : "Sort: Assignee"}
              </NativeText>
            </Pressable>

            {showSortMenu ? (
              <View
                style={[
                  styles.sortDropdownPopover,
                  {
                    backgroundColor: cardSurface,
                    borderColor: borderColor,
                  },
                ]}
              >
                {(
                  [
                    { label: "None", value: "none" },
                    { label: "Smart priority", value: "priorityScore" },
                    { label: "Start date", value: "startDate" },
                    { label: "Due date", value: "dueDate" },
                    { label: "Assignee", value: "assignee" },
                  ] as const
                ).map((opt) => {
                  const isSelected = sortMode === opt.value;
                  return (
                    <Pressable
                      key={opt.value}
                      onPress={() => {
                        setSortMode(opt.value);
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
                        {opt.label}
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
                setShowAddSplitMenu(false);
                setShowFilterMenu(false);
                setShowSortMenu(false);
                onOpenSmartScheduler();
              }}
              style={[
                styles.asanaToolbarActionBtn,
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

          {canEditTasks && onOpenAICapture ? (
            <Pressable
              onPress={() => {
                setShowAddSplitMenu(false);
                setShowFilterMenu(false);
                setShowSortMenu(false);
                onOpenAICapture();
              }}
              style={[
                styles.asanaToolbarActionBtn,
                {
                  backgroundColor: isDarkmode
                    ? "rgba(16, 185, 129, 0.16)"
                    : "rgba(16, 185, 129, 0.10)",
                  borderRadius: 6,
                  paddingHorizontal: 8,
                },
              ]}
            >
              <Ionicons
                name="chatbubbles-outline"
                size={13}
                color="#10B981"
                style={{ marginRight: 4 }}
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
      </View>
      ) : null}

      {/* 2. Horizontal Board Columns: 3 Vertical Section Rectangles ("To do", "In progress", "Done") */}
      <View
        style={styles.boardColumnsViewport}
        onLayout={(e) => {
          const nextH = Math.round(e.nativeEvent.layout.height);
          if (nextH > 0 && nextH !== boardViewportHeight) {
            setBoardViewportHeight(nextH);
          }
        }}
      >
        <ScrollView
          horizontal
          style={styles.boardHorizontalScroll}
          showsHorizontalScrollIndicator={!isMobile}
          scrollEnabled={!draggingTask}
          snapToInterval={
            isMobile ? effectiveColumnWidth + COLUMN_GAP : undefined
          }
          snapToAlignment={isMobile ? "start" : undefined}
          decelerationRate={isMobile ? "fast" : "normal"}
          contentContainerStyle={[
            styles.boardColumnsScrollContent,
            isMobile && {
              paddingHorizontal: 14,
              paddingTop: 12,
              paddingBottom: 0,
            },
          ]}
        >
        {allBoardSections.map((section) => {
          const columnTasks = filteredAndSortedTasks.filter((t) => {
            const st = (t.status || "To Do").trim();
            if (section.statusValue === "To Do") {
              return st !== "In Progress" && st !== "Completed";
            }
            return st === section.statusValue;
          });
          const isAddingInThisColumn =
            inlineAddColumnStatus === section.statusValue;
          const isHoveredTarget =
            draggingTask !== null &&
            hoveredColumnStatus === section.statusValue &&
            dragSourceStatus !== section.statusValue;

          const hasOpenPopoverInColumn =
            (isAddingInThisColumn &&
              activePopover?.targetKey === "__inline_add__") ||
            columnTasks.some((t) => activePopover?.targetKey === t.key);

          const hasDraggingTaskInColumn = columnTasks.some(
            (t) => t.key === draggingTask?.key
          );

          return (
            <View
              key={section.statusValue}
              ref={(node) => {
                columnDomNodesRef.current[section.statusValue] = node;
              }}
              onLayout={(e) => {
                columnLayoutsRef.current[section.statusValue] = {
                  x: e.nativeEvent.layout.x,
                  width: e.nativeEvent.layout.width,
                };
              }}
              style={[
                styles.asanaColumnWrapper,
                {
                  width: effectiveColumnWidth,
                  height:
                    boardViewportHeight > 0
                      ? Math.max(
                          220,
                          boardViewportHeight - (isMobile ? 12 : 24)
                        )
                      : undefined,
                  zIndex: hasDraggingTaskInColumn
                    ? 7000
                    : hasOpenPopoverInColumn
                    ? 5000
                    : 1,
                },
              ]}
            >
              {/* Top Separate Header Rectangle ("To do  4", "In progress  3", "Done  0") */}
              <View
                style={[
                  styles.asanaColHeaderBox,
                  {
                    backgroundColor: headerBoxBg,
                    borderColor: isHoveredTarget ? "#E75246" : "transparent",
                    borderWidth: isHoveredTarget ? 1.5 : 1,
                  },
                ]}
              >
                <NativeText
                  style={{
                    color: fieldText,
                    fontSize: 14,
                    fontWeight: "700",
                    marginRight: 8,
                  }}
                >
                  {section.label}
                </NativeText>
                <NativeText
                  style={{
                    color: mutedText,
                    fontSize: 13,
                    fontWeight: "600",
                    flex: 1,
                  }}
                >
                  {columnTasks.length + (isAddingInThisColumn ? 1 : 0)}
                </NativeText>
                {isMobile && canEditTasks ? (
                  <Pressable
                    accessibilityLabel={`Add task to ${section.label}`}
                    hitSlop={8}
                    onPress={() =>
                      handleOpenInlineAddInColumn(section.statusValue)
                    }
                    style={{ paddingHorizontal: 4, paddingVertical: 2 }}
                  >
                    <Ionicons name="add" size={20} color={mutedText} />
                  </Pressable>
                ) : null}
              </View>

              {/* Vertical Body Rectangle Holding Inline Add Card + Task Cards + Ghost Drop Slot + "+ Add task" */}
              <View
                style={[
                  styles.asanaColBodyBox,
                  {
                    backgroundColor: columnBoxBg,
                    borderColor: isHoveredTarget ? "#E75246" : "transparent",
                    borderWidth: isHoveredTarget ? 2 : 1,
                  },
                ]}
              >
                <ScrollView
                  onScroll={onBarScroll}
                  scrollEventThrottle={16}
                  nestedScrollEnabled
                  scrollEnabled={!draggingTask}
                  showsVerticalScrollIndicator={!isMobile}
                  keyboardShouldPersistTaps="handled"
                  style={styles.asanaColScrollView}
                  contentContainerStyle={[
                    styles.asanaColScrollContent,
                    {
                      paddingBottom: isMobile
                        ? mobileWithControlsClearance + 28
                        : 200,
                    },
                  ]}
                >
                  {/* Asana Dashed Ghost Drop Slot when hovering a card over this column */}
                  {isHoveredTarget ? (
                    <View style={styles.asanaGhostDropSlot}>
                      <Ionicons
                        name="download-outline"
                        size={16}
                        color="#E75246"
                        style={{ marginBottom: 4 }}
                      />
                      <NativeText
                        style={{
                          color: "#E75246",
                          fontSize: 12,
                          fontWeight: "700",
                        }}
                      >
                        Drop to move to &ldquo;{section.label}&rdquo;
                      </NativeText>
                    </View>
                  ) : null}

                  {/* Inline Asana Add Task Card at Top of Column (matches Screenshot 4) */}
                  {canEditTasks && isAddingInThisColumn ? (
                    <AsanaInlineAddCard
                      columnStatus={section.statusValue}
                      themeColors={themeColors}
                      attributeOptions={attributeOptions}
                      assigneeOptions={assigneeOptions}
                      activePopover={activePopover}
                      setActivePopover={setActivePopover}
                      onAddAttributeOption={handleAddAttributeOption}
                      onDeleteAttributeOption={handleDeleteAttributeOption}
                      onAddAssigneeOption={handleAddAssigneeOption}
                      onDeleteAssigneeOption={handleDeleteAssigneeOption}
                      onSaveInlineTask={onCreateInlineTask}
                      onCancel={() => setInlineAddColumnStatus(null)}
                    />
                  ) : null}

                  {columnTasks.map((item) => (
                    <DraggableAsanaCard
                      key={item.key}
                      item={item}
                      sourceColumnStatus={section.statusValue}
                      themeColors={themeColors}
                      attributeOptions={attributeOptions}
                      assigneeOptions={assigneeOptions}
                      activePopover={activePopover}
                      setActivePopover={setActivePopover}
                      isBeingDragged={draggingTask?.key === item.key}
                      onNativeDragStart={handleNativeCardDragStart}
                      onNativeDragMove={handleNativeCardDragMove}
                      onNativeDragRelease={handleNativeCardDragRelease}
                      onWebStartDrag={handleWebStartDrag}
                      shouldSuppressClick={shouldSuppressClick}
                      onToggleStatus={onToggleStatus}
                      onUpdateTaskFields={onUpdateTaskFields}
                      onAddAttributeOption={handleAddAttributeOption}
                      onDeleteAttributeOption={handleDeleteAttributeOption}
                      onAddAssigneeOption={handleAddAssigneeOption}
                      onDeleteAssigneeOption={handleDeleteAssigneeOption}
                      onOpenDetail={onOpenDetail}
                      onOpenEdit={onOpenEdit}
                      onConfirmDelete={onConfirmDelete}
                      onOpenMoveMenu={
                        canEditTasks && isTouchDevice
                          ? (t) => setMoveTargetTask(t)
                          : undefined
                      }
                      disableNativeDrag={isMobile || !canEditTasks}
                      canEditTasks={canEditTasks}
                      priorityScore={
                        sortMode === "priorityScore"
                          ? getEffectivePriorityScore(item, priorityScoreMap)
                          : undefined
                      }
                    />
                  ))}

                  {/* Bottom "+ Add task" inside the Vertical Column Rectangle */}
                  {canEditTasks ? (
                    <Pressable
                      onPress={() =>
                        handleOpenInlineAddInColumn(section.statusValue)
                      }
                      style={styles.asanaColAddTaskBtn}
                    >
                      <Ionicons
                        name="add"
                        size={16}
                        color={mutedText}
                        style={{ marginRight: 6 }}
                      />
                      <NativeText
                        style={{
                          color: mutedText,
                          fontSize: 13,
                          fontWeight: "600",
                        }}
                      >
                        Add task
                      </NativeText>
                    </Pressable>
                  ) : null}
                </ScrollView>
              </View>
            </View>
          );
        })}
        </ScrollView>
      </View>

      {/* 3. Top-Level Floating Asana Drag Card Overlay on Web (Follows Cursor Above All Columns Without Clipping) */}
      {Platform.OS === "web" && draggingTask ? (
        <View
          pointerEvents="none"
          style={[
            styles.webFloatingGhostCard,
            {
              left: webGhostPos.x,
              top: webGhostPos.y,
            } as any,
          ]}
        >
          <AsanaCardSurface
            item={draggingTask}
            themeColors={themeColors}
            attributeOptions={attributeOptions}
            assigneeOptions={assigneeOptions}
            activePopover={null}
            setActivePopover={setActivePopover}
            isGhostOverlay={true}
            onToggleStatus={onToggleStatus}
            onUpdateTaskFields={onUpdateTaskFields}
            onAddAttributeOption={handleAddAttributeOption}
            onDeleteAttributeOption={handleDeleteAttributeOption}
            onAddAssigneeOption={handleAddAssigneeOption}
            onDeleteAssigneeOption={handleDeleteAssigneeOption}
            onOpenDetail={onOpenDetail}
            onOpenEdit={onOpenEdit}
            onConfirmDelete={onConfirmDelete}
          />
        </View>
      ) : null}

      {/* 4. Mobile Touch Quick Move-to-Column Bottom Sheet */}
      {moveTargetTask ? (
        <Modal
          transparent
          statusBarTranslucent
          visible
          animationType="slide"
          onRequestClose={() => setMoveTargetTask(null)}
        >
          <View style={styles.boardMobileSheetRoot}>
            <Pressable
              accessibilityLabel="Close move menu"
              onPress={() => setMoveTargetTask(null)}
              style={styles.boardMobileSheetBackdrop}
            />
            <View
              style={[
                styles.boardMobileSheetCard,
                {
                  backgroundColor: cardSurface,
                  borderColor,
                  paddingBottom: Math.max(20, insets.bottom + 12),
                },
              ]}
            >
              <View style={styles.boardMobileSheetHandle} />
              <NativeText
                numberOfLines={1}
                style={{
                  color: fieldText,
                  fontSize: 15.5,
                  fontWeight: "700",
                  paddingHorizontal: 18,
                  marginBottom: 4,
                }}
              >
                Move &ldquo;{moveTargetTask.taskTitle || "Untitled task"}&rdquo;
              </NativeText>
              <NativeText
                style={{
                  color: mutedText,
                  fontSize: 12.5,
                  paddingHorizontal: 18,
                  marginBottom: 10,
                }}
              >
                Choose destination column
              </NativeText>
              {allBoardSections.map((sec) => {
                const currentStatus = (moveTargetTask.status || "To Do").trim();
                const isCurrent =
                  sec.statusValue === "To Do"
                    ? currentStatus !== "In Progress" &&
                      currentStatus !== "Completed"
                    : currentStatus === sec.statusValue;
                return (
                  <Pressable
                    key={`mv-${sec.statusValue}`}
                    onPress={() => {
                      const target = moveTargetTask;
                      setMoveTargetTask(null);
                      if (!isCurrent) {
                        void onToggleStatus(target, sec.statusValue);
                      }
                    }}
                    style={({ pressed }) => [
                      styles.boardMobileSheetRow,
                      (pressed || isCurrent) && {
                        backgroundColor: subtleSurface,
                      },
                    ]}
                  >
                    <NativeText
                      style={{
                        flex: 1,
                        color: isCurrent ? "#E75246" : fieldText,
                        fontSize: 15,
                        fontWeight: isCurrent ? "700" : "500",
                      }}
                    >
                      {sec.label}
                    </NativeText>
                    {isCurrent ? (
                      <Ionicons name="checkmark" size={18} color="#E75246" />
                    ) : null}
                  </Pressable>
                );
              })}
            </View>
          </View>
        </Modal>
      ) : null}

      {/* 5. Mobile Filter & Sort Bottom Sheet (Triggered by Floating Blue Action Button) */}
      {showMobileControlsSheet ? (
        <Modal
          transparent
          statusBarTranslucent
          visible
          animationType="slide"
          onRequestClose={() => setShowMobileControlsSheet(false)}
        >
          <View style={styles.boardMobileSheetRoot}>
            <Pressable
              accessibilityLabel="Close board filter and sort"
              onPress={() => setShowMobileControlsSheet(false)}
              style={styles.boardMobileSheetBackdrop}
            />
            <View
              style={[
                styles.boardMobileSheetCard,
                {
                  backgroundColor: cardSurface,
                  borderColor,
                  maxHeight: "78%",
                  paddingBottom: Math.max(20, insets.bottom + 12),
                },
              ]}
            >
              <View style={styles.boardMobileSheetHandle} />
              <View
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  justifyContent: "space-between",
                  paddingHorizontal: 18,
                  paddingBottom: 10,
                }}
              >
                <NativeText
                  style={{ color: fieldText, fontSize: 16, fontWeight: "700" }}
                >
                  Filter & Sort
                </NativeText>
                <Pressable
                  onPress={() => {
                    setBoardFilter({ kind: "all" });
                    setSortMode("none");
                  }}
                  hitSlop={8}
                >
                  <NativeText
                    style={{
                      color: "#E75246",
                      fontSize: 13,
                      fontWeight: "600",
                    }}
                  >
                    Reset all
                  </NativeText>
                </Pressable>
              </View>

              <ScrollView>
                <NativeText
                  style={[
                    styles.filterGroupLabel,
                    { color: mutedText, paddingHorizontal: 18 },
                  ]}
                >
                  FILTER TASKS
                </NativeText>
                {(
                  [
                    { label: "All tasks", kind: "all" },
                    { label: "Incomplete tasks", kind: "incomplete" },
                    { label: "Completed tasks", kind: "completed" },
                    { label: "Due soon / Overdue", kind: "dueSoon" },
                  ] as const
                ).map((opt) => {
                  const isSelected = boardFilter.kind === opt.kind;
                  return (
                    <Pressable
                      key={`mf-${opt.kind}`}
                      onPress={() => setBoardFilter({ kind: opt.kind })}
                      style={({ pressed }) => [
                        styles.boardMobileSheetRow,
                        (pressed || isSelected) && {
                          backgroundColor: subtleSurface,
                        },
                      ]}
                    >
                      <NativeText
                        style={{
                          flex: 1,
                          color: isSelected ? "#E75246" : fieldText,
                          fontSize: 14.5,
                          fontWeight: isSelected ? "700" : "500",
                        }}
                      >
                        {opt.label}
                      </NativeText>
                      {isSelected ? (
                        <Ionicons name="checkmark" size={18} color="#E75246" />
                      ) : null}
                    </Pressable>
                  );
                })}

                <View
                  style={[
                    styles.filterGroupDivider,
                    { backgroundColor: borderColor, marginHorizontal: 18 },
                  ]}
                />

                <NativeText
                  style={[
                    styles.filterGroupLabel,
                    { color: mutedText, paddingHorizontal: 18 },
                  ]}
                >
                  SORT BY
                </NativeText>
                {(
                  [
                    { label: "None", value: "none" },
                    { label: "Smart priority", value: "priorityScore" },
                    { label: "Start date", value: "startDate" },
                    { label: "Due date", value: "dueDate" },
                    { label: "Assignee", value: "assignee" },
                  ] as const
                ).map((opt) => {
                  const isSelected = sortMode === opt.value;
                  return (
                    <Pressable
                      key={`ms-${opt.value}`}
                      onPress={() => setSortMode(opt.value)}
                      style={({ pressed }) => [
                        styles.boardMobileSheetRow,
                        (pressed || isSelected) && {
                          backgroundColor: subtleSurface,
                        },
                      ]}
                    >
                      <NativeText
                        style={{
                          flex: 1,
                          color: isSelected ? "#E75246" : fieldText,
                          fontSize: 14.5,
                          fontWeight: isSelected ? "700" : "500",
                        }}
                      >
                        {opt.label}
                      </NativeText>
                      {isSelected ? (
                        <Ionicons name="checkmark" size={18} color="#E75246" />
                      ) : null}
                    </Pressable>
                  );
                })}

                {onOpenSmartScheduler ? (
                  <>
                    <View
                      style={[
                        styles.filterGroupDivider,
                        { backgroundColor: borderColor, marginHorizontal: 18 },
                      ]}
                    />
                    <Pressable
                      onPress={() => {
                        setShowMobileControlsSheet(false);
                        onOpenSmartScheduler();
                      }}
                      style={({ pressed }) => [
                        styles.boardMobileSheetRow,
                        pressed && { backgroundColor: subtleSurface },
                      ]}
                    >
                      <Ionicons
                        name="sparkles-outline"
                        size={17}
                        color="#E75246"
                        style={{ marginRight: 10 }}
                      />
                      <NativeText
                        style={{
                          flex: 1,
                          color: "#E75246",
                          fontSize: 14.5,
                          fontWeight: "700",
                        }}
                      >
                        Smart Priority &amp; Free Slots
                      </NativeText>
                      <Ionicons
                        name="chevron-forward"
                        size={16}
                        color="#E75246"
                      />
                    </Pressable>
                  </>
                ) : null}

                {canEditTasks && onOpenAICapture ? (
                  <Pressable
                    onPress={() => {
                      setShowMobileControlsSheet(false);
                      onOpenAICapture();
                    }}
                    style={({ pressed }) => [
                      styles.boardMobileSheetRow,
                      pressed && { backgroundColor: subtleSurface },
                    ]}
                  >
                    <Ionicons
                      name="chatbubbles-outline"
                      size={17}
                      color="#10B981"
                      style={{ marginRight: 10 }}
                    />
                    <NativeText
                      style={{
                        flex: 1,
                        color: isDarkmode ? "#6EE7B7" : "#047857",
                        fontSize: 14.5,
                        fontWeight: "700",
                      }}
                    >
                      AI Task Capture &amp; Subtasks
                    </NativeText>
                    <Ionicons
                      name="chevron-forward"
                      size={16}
                      color="#10B981"
                    />
                  </Pressable>
                ) : null}
              </ScrollView>
            </View>
          </View>
        </Modal>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  boardPageWrap: {
    flex: 1,
    position: "relative",
  },
  asanaBoardToolbar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    flexWrap: "wrap",
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderBottomWidth: 1,
    gap: 10,
  },
  asanaAddTaskSplitBtn: {
    flexDirection: "row",
    alignItems: "center",
    borderRadius: 6,
    borderWidth: 1,
    overflow: "hidden",
  },
  asanaAddTaskLeftPart: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  asanaAddTaskRightPart: {
    paddingHorizontal: 7,
    paddingVertical: 6,
    borderLeftWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  addSplitMenuPopover: {
    position: "absolute",
    top: 34,
    left: 0,
    width: 210,
    borderRadius: 10,
    borderWidth: 1,
    paddingVertical: 6,
    zIndex: 6000,
    elevation: 16,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.16,
    shadowRadius: 10,
  },
  asanaToolbarRightActions: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 12,
  },
  asanaToolbarActionBtn: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 4,
    paddingVertical: 4,
  },
  boardColumnsViewport: {
    flex: 1,
    minHeight: 0,
  },
  boardHorizontalScroll: {
    flex: 1,
  },
  boardColumnsScrollContent: {
    paddingHorizontal: 20,
    paddingTop: 16,
    paddingBottom: 8,
    alignItems: "flex-start",
  },
  asanaColumnWrapper: {
    width: COLUMN_WIDTH,
    marginRight: COLUMN_GAP,
  },
  asanaColHeaderBox: {
    flexDirection: "row",
    alignItems: "center",
    borderRadius: 8,
    paddingHorizontal: 14,
    paddingVertical: 11,
    marginBottom: 8,
  },
  asanaColBodyBox: {
    flex: 1,
    minHeight: 86,
    borderRadius: 10,
    overflow: "hidden",
  },
  asanaColScrollView: {
    flex: 1,
  },
  asanaColScrollContent: {
    padding: 10,
    gap: 10,
  },
  asanaGhostDropSlot: {
    height: 88,
    borderRadius: 8,
    borderWidth: 2,
    borderStyle: "dashed",
    borderColor: "#E75246",
    backgroundColor: "rgba(231, 82, 70, 0.10)",
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 12,
  },
  asanaCardAnimatedWrap: {
    width: "100%",
  },
  asanaCard: {
    position: "relative",
    borderRadius: 8,
    borderWidth: 1,
    padding: 13,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.06,
    shadowRadius: 3,
  },
  inlineAddCard: {
    borderWidth: 1.5,
    padding: 13,
  },
  inlineAddTitleRow: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 12,
  },
  inlineAddTitleInput: {
    flex: 1,
    fontSize: 13.5,
    fontWeight: "600",
    paddingVertical: 2,
  },
  inlineComposerFieldsStack: {
    gap: 8,
    marginBottom: 14,
  },
  inlineComposerFieldPill: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
    borderWidth: 1,
  },
  inlineComposerFooterRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: 2,
  },
  inlineComposerFooterIcons: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  inlineSelectedDatePill: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 14,
    borderWidth: 1,
  },
  inlineComposerActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  inlineComposerSaveBtn: {
    backgroundColor: "#E75246",
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 6,
  },
  asanaGhostOverlayShadow: {
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.32,
    shadowRadius: 18,
    elevation: 20,
  },
  webFloatingGhostCard: {
    position: "fixed" as any,
    width: COLUMN_WIDTH - 20,
    zIndex: 99999,
    transform: [{ rotate: "2deg" }, { scale: 1.03 }],
  },
  asanaCardTitleRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    marginBottom: 10,
  },
  asanaCheckCircle: {
    width: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 1.5,
    alignItems: "center",
    justifyContent: "center",
    marginRight: 9,
    marginTop: 1,
  },
  asanaHoverEditIconBtn: {
    width: 24,
    height: 24,
    borderRadius: 6,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    marginLeft: 4,
  },
  asanaCardImage: {
    width: "100%",
    height: 100,
    borderRadius: 6,
    resizeMode: "cover",
    marginBottom: 10,
  },
  asanaPillsRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
    marginBottom: 12,
  },
  asanaAttributePill: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 5,
    alignSelf: "flex-start",
  },
  asanaEmptyAttributePill: {
    borderWidth: 1,
    borderStyle: "dashed",
  },
  asanaCardFooterRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  asanaCardFooterLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  asanaAvatarCircle: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: "#F5A3F7",
    alignItems: "center",
    justifyContent: "center",
  },
  asanaAvatarInitials: {
    color: "#1E1F21",
    fontSize: 10,
    fontWeight: "800",
  },
  asanaDashedCircleIcon: {
    width: 25,
    height: 25,
    borderRadius: 13,
    borderWidth: 1.2,
    borderStyle: "dashed",
    alignItems: "center",
    justifyContent: "center",
  },
  asanaDateInlineBtn: {
    paddingHorizontal: 4,
    paddingVertical: 2,
    borderRadius: 4,
  },
  asanaCardQuickBtns: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  // Hover Tooltip Styles (Dark charcoal bubble + downward triangle matching Screenshots 1 & 2)
  tooltipWrap: {
    position: "absolute",
    bottom: "100%",
    marginBottom: 6,
    alignSelf: "center",
    alignItems: "center",
    zIndex: 9999,
  },
  tooltipBubble: {
    backgroundColor: "#242424",
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 6,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 4,
    elevation: 8,
  },
  tooltipText: {
    color: "#FFFFFF",
    fontSize: 11.5,
    fontWeight: "600",
  },
  tooltipArrowDown: {
    width: 0,
    height: 0,
    borderLeftWidth: 5,
    borderRightWidth: 5,
    borderTopWidth: 5,
    borderLeftColor: "transparent",
    borderRightColor: "transparent",
    borderTopColor: "#242424",
  },
  // Card Popover Anchor & Attribute Dropdown Styles (matching Screenshot 3)
  cardPopoverAnchor: {
    position: "absolute",
    top: 42,
    left: 10,
    zIndex: 7000,
  },
  cardDatePopoverAnchor: {
    position: "absolute",
    top: "100%",
    left: 0,
    marginTop: 6,
    width: 266,
    borderRadius: 10,
    borderWidth: 1,
    padding: 8,
    zIndex: 7000,
    elevation: 20,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.22,
    shadowRadius: 14,
  },
  clearDateBtn: {
    borderTopWidth: 1,
    marginTop: 6,
    paddingTop: 8,
    paddingBottom: 2,
    alignItems: "center",
  },
  attrDropdownContainer: {
    width: 224,
    borderRadius: 10,
    borderWidth: 1,
    overflow: "hidden",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.2,
    shadowRadius: 14,
    elevation: 18,
  },
  attrDropdownHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderBottomWidth: 1,
  },
  attrDropdownRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 8,
    paddingRight: 12,
    position: "relative",
  },
  attrSelectedLeftBar: {
    width: 3,
    alignSelf: "stretch",
    marginRight: 7,
  },
  attrCheckCol: {
    width: 20,
    alignItems: "center",
    justifyContent: "center",
    marginRight: 4,
  },
  attrDropdownFooterBtn: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderTopWidth: 1,
  },
  attrEditOptionRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 5,
    paddingHorizontal: 4,
  },
  attrDeleteOptionBtn: {
    padding: 4,
    borderRadius: 4,
  },
  attrAddNewBox: {
    borderTopWidth: 1,
    paddingTop: 8,
    gap: 8,
  },
  attrNewOptionInput: {
    borderWidth: 1,
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 6,
    fontSize: 12,
  },
  swatchRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
  },
  swatchDot: {
    width: 18,
    height: 18,
    borderRadius: 9,
  },
  attrAddConfirmBtn: {
    backgroundColor: "#E75246",
    borderRadius: 6,
    paddingVertical: 6,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
  },
  asanaColAddTaskBtn: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 8,
    paddingHorizontal: 8,
  },
  sortDropdownPopover: {
    position: "absolute",
    top: 32,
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
    top: 32,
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
  mobileBoardActiveFilterBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderBottomWidth: 1,
    gap: 10,
  },
  boardMobileSheetRoot: {
    flex: 1,
    justifyContent: "flex-end",
  },
  boardMobileSheetBackdrop: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: "rgba(0, 0, 0, 0.5)",
  },
  boardMobileSheetCard: {
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    borderWidth: 1,
    borderBottomWidth: 0,
    paddingTop: 10,
    zIndex: 2,
  },
  boardMobileSheetHandle: {
    width: 38,
    height: 4,
    borderRadius: 2,
    backgroundColor: "rgba(148, 163, 184, 0.45)",
    alignSelf: "center",
    marginBottom: 12,
  },
  boardMobileSheetRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 18,
    paddingVertical: 13,
    minHeight: 46,
  },
});
