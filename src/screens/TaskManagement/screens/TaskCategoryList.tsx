import React, { useState, useEffect, useCallback, useMemo } from "react";
import {
  ActivityIndicator,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text as NativeText,
  TextInput as NativeTextInput,
  View,
} from "react-native";
import { MainStackParamList } from "../../../types/navigation";
import { NativeStackScreenProps } from "@react-navigation/native-stack";
import { useTheme } from "react-native-rapi-ui";
import { Ionicons } from "@expo/vector-icons";
import { getAuth } from "firebase/auth";
import {
  getFirestore,
  getDocs,
  collection,
  query,
  where,
  deleteDoc,
  doc,
} from "firebase/firestore";
import { useDesktopShell } from "../../../components/DesktopShell";
import { useAppPreferences } from "../../../provider/AppPreferencesProvider";
import { useResponsiveLayout } from "../hooks/responsiveLayout";
import { AnimatedStaggerItem } from "../hooks/taskAnimations";
import { TaskThemeColors } from "../types/taskTypes";
import { showMessage } from "../../utils/showMessage";

type TaskCategory = {
  key: string;
  categoryName: string;
  categoryDescription?: string;
  startDate?: number;
  updatedDate?: number;
  isDefault?: boolean;
  CreatedUser?: {
    CreatedUserId: string;
    CreatedUserName?: string | null;
    CreatedUserPhoto?: string | null;
  };
};

type CategoryTypeFilter = "all" | "custom" | "default";

type CategoryBadgeVisual = {
  icon: keyof typeof Ionicons.glyphMap;
  backgroundColor: string;
};

const DEFAULT_CATEGORIES: TaskCategory[] = [
  {
    key: "default_work",
    categoryName: "Work",
    categoryDescription: "Default category for work and office tasks",
    isDefault: true,
  },
  {
    key: "default_personal",
    categoryName: "Personal",
    categoryDescription: "Default category for personal errands and goals",
    isDefault: true,
  },
  {
    key: "default_study",
    categoryName: "Study",
    categoryDescription: "Default category for assignments and learning",
    isDefault: true,
  },
  {
    key: "default_health",
    categoryName: "Health",
    categoryDescription: "Default category for fitness and health habits",
    isDefault: true,
  },
];

const CUSTOM_BADGE_PALETTE = [
  "#FDBA74",
  "#F9A8D4",
  "#93C5FD",
  "#6EE7B7",
  "#C4B5FD",
  "#FCD34D",
];

function getCategoryBadgeStyle(category: TaskCategory): CategoryBadgeVisual {
  const normalized = (category.categoryName || "").trim().toLowerCase();
  if (category.isDefault) {
    if (normalized === "work") {
      return { icon: "briefcase-outline", backgroundColor: "#89A8F6" };
    }
    if (normalized === "personal") {
      return { icon: "person-outline", backgroundColor: "#C4B5FD" };
    }
    if (normalized === "study") {
      return { icon: "book-outline", backgroundColor: "#7DD3FC" };
    }
    if (normalized === "health") {
      return { icon: "heart-outline", backgroundColor: "#86EFAC" };
    }
  }

  const seed = category.categoryName || category.key || "category";
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) % 997;
  }
  return {
    icon: "pricetag-outline",
    backgroundColor: CUSTOM_BADGE_PALETTE[hash % CUSTOM_BADGE_PALETTE.length],
  };
}

function formatUpdatedLabel(timestamp?: number, isDefault?: boolean): string {
  if (!timestamp) {
    return isDefault ? "Built-in" : "—";
  }

  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) {
    return isDefault ? "Built-in" : "—";
  }

  const now = new Date();
  const isSameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();

  if (isSameDay) {
    const hours = String(date.getHours()).padStart(2, "0");
    const mins = String(date.getMinutes()).padStart(2, "0");
    return `Today, ${hours}:${mins}`;
  }

  const months = [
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
  ];
  return `${date.getDate()} ${months[date.getMonth()]} ${date.getFullYear()}`;
}

export default function TaskCategoryList({
  navigation,
}: NativeStackScreenProps<MainStackParamList, "TaskCategoryList">) {
  const { isDarkmode } = useTheme();
  const { tr } = useAppPreferences();
  const { isDesktopShell } = useDesktopShell();
  const { isMobile, insets, mobileNavClearance } = useResponsiveLayout();
  const auth = getAuth();
  const db = getFirestore();

  const [loading, setLoading] = useState<boolean>(true);
  const [categoryArray, setCategoryArray] =
    useState<TaskCategory[]>(DEFAULT_CATEGORIES);
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [typeFilter, setTypeFilter] = useState<CategoryTypeFilter>("all");
  const [hoveredRowKey, setHoveredRowKey] = useState<string | null>(null);
  const [hoveredDeleteKey, setHoveredDeleteKey] = useState<string | null>(null);
  const [pendingDeleteCategory, setPendingDeleteCategory] =
    useState<TaskCategory | null>(null);
  const [deleting, setDeleting] = useState<boolean>(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const themeColors = useMemo<TaskThemeColors>(
    () => ({
      isDarkmode: Boolean(isDarkmode),
      pageBackground: isDarkmode ? "#171719" : "#F7F7F8",
      cardSurface: isDarkmode ? "#202124" : "#FFFFFF",
      subtleSurface: isDarkmode ? "#292A2E" : "#F1F2F4",
      borderColor: isDarkmode ? "#383A40" : "#E2E4E8",
      fieldText: isDarkmode ? "#F7F7F8" : "#202124",
      mutedText: isDarkmode ? "#BABDC3" : "#656970",
    }),
    [isDarkmode]
  );

  const {
    pageBackground,
    cardSurface,
    subtleSurface,
    borderColor,
    fieldText,
    mutedText,
  } = themeColors;

  useEffect(() => {
    if (!statusMessage) return;
    const timer = setTimeout(() => setStatusMessage(null), 2800);
    return () => clearTimeout(timer);
  }, [statusMessage]);

  const fetchCategories = useCallback(async () => {
    const currentUser = auth.currentUser;

    if (!currentUser) {
      showMessage("Login required", "You must be logged in to view categories.");
      setLoading(false);
      return;
    }

    try {
      setLoading(true);
      const q = query(
        collection(db, "TaskCategory"),
        where("CreatedUser.CreatedUserId", "==", currentUser.uid)
      );

      const querySnapshot = await getDocs(q);
      const customCategories: TaskCategory[] = querySnapshot.docs.map(
        (document) => {
          const data = document.data();
          return {
            key: document.id,
            categoryName: data.categoryName ?? "",
            categoryDescription: data.categoryDescription ?? "",
            startDate: data.startDate ?? 0,
            updatedDate: data.updatedDate ?? 0,
            isDefault: false,
            CreatedUser: data.CreatedUser ?? undefined,
          };
        }
      );

      customCategories.sort(
        (a, b) => (b.updatedDate ?? 0) - (a.updatedDate ?? 0)
      );

      setCategoryArray([...customCategories, ...DEFAULT_CATEGORIES]);
    } catch (error) {
      console.error("Error fetching task categories:", error);
      showMessage("Load failed", "Couldn't fetch categories.");
    } finally {
      setLoading(false);
    }
  }, [auth, db]);

  useEffect(() => {
    const initialTimer = setTimeout(() => {
      void fetchCategories();
    }, 0);
    const unsubscribe = navigation.addListener("focus", () => {
      void fetchCategories();
    });
    return () => {
      clearTimeout(initialTimer);
      unsubscribe();
    };
  }, [fetchCategories, navigation]);

  const deleteRow = useCallback(
    async (rowKey: string, categoryName?: string) => {
      try {
        setDeleting(true);
        await deleteDoc(doc(db, "TaskCategory", rowKey));

        setCategoryArray((previousCategories) =>
          previousCategories.filter((category) => category.key !== rowKey)
        );
        setPendingDeleteCategory(null);
        setStatusMessage(
          categoryName
            ? `Deleted "${categoryName}".`
            : "Category deleted successfully."
        );
      } catch (error) {
        console.error("Error deleting category:", error);
        showMessage(
          "Delete failed",
          error instanceof Error
            ? error.message
            : "Couldn't delete category. Please try again."
        );
      } finally {
        setDeleting(false);
      }
    },
    [db]
  );

  const requestDelete = useCallback((category: TaskCategory) => {
    if (category.isDefault) return;
    setPendingDeleteCategory(category);
  }, []);

  const handleConfirmDelete = useCallback(() => {
    if (!pendingDeleteCategory || deleting) return;
    void deleteRow(pendingDeleteCategory.key, pendingDeleteCategory.categoryName);
  }, [deleteRow, deleting, pendingDeleteCategory]);

  // Handle the selection of a category
  const handleSelectCategory = useCallback(
    (category: TaskCategory) => {
      navigation.navigate("TaskAdd", {
        selectedCategory: JSON.stringify({
          categoryID: category.key,
          categoryName: category.categoryName,
        }),
      });
    },
    [navigation]
  );

  const categoryCounts = useMemo(() => {
    const custom = categoryArray.filter((c) => !c.isDefault).length;
    const defaults = categoryArray.length - custom;
    return {
      all: categoryArray.length,
      custom,
      default: defaults,
    };
  }, [categoryArray]);

  const filteredCategories = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return categoryArray.filter((item) => {
      if (typeFilter === "custom" && item.isDefault) return false;
      if (typeFilter === "default" && !item.isDefault) return false;
      if (!q) return true;
      const nameMatch = (item.categoryName || "").toLowerCase().includes(q);
      const descMatch = (item.categoryDescription || "")
        .toLowerCase()
        .includes(q);
      return nameMatch || descMatch;
    });
  }, [categoryArray, searchQuery, typeFilter]);

  const hasActiveFilters = searchQuery.trim().length > 0 || typeFilter !== "all";

  const clearFilters = () => {
    setSearchQuery("");
    setTypeFilter("all");
  };

  const renderTypePill = (isDefault?: boolean) => (
    <View
      style={[
        styles.typePill,
        isDefault
          ? {
              backgroundColor: subtleSurface,
              borderColor,
            }
          : {
              backgroundColor: isDarkmode
                ? "rgba(231, 82, 70, 0.16)"
                : "rgba(231, 82, 70, 0.11)",
              borderColor: isDarkmode
                ? "rgba(96, 142, 236, 0.35)"
                : "rgba(231, 82, 70, 0.28)",
            },
      ]}
    >
      <NativeText
        style={[
          styles.typePillText,
          {
            color: isDefault
              ? mutedText
              : isDarkmode
              ? "#FF756A"
              : "#E75246",
          },
        ]}
      >
        {tr(isDefault ? "Default" : "Custom")}
      </NativeText>
    </View>
  );

  return (
    <View style={[styles.screenRoot, { backgroundColor: pageBackground }]}>
      {/* Mobile Top Bar */}
      {isMobile ? (
        <View
          style={[
            styles.mobileTopHeader,
            {
              backgroundColor: cardSurface,
              borderBottomColor: borderColor,
              paddingTop: Math.max(insets.top, 0),
              height: 52 + Math.max(insets.top, 0),
            },
          ]}
        >
          <View style={styles.mobileHeaderLeft}>
            {navigation.canGoBack() ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Go back"
                onPress={() => navigation.goBack()}
                style={({ pressed }) => [
                  styles.iconBackBtn,
                  { backgroundColor: pressed ? subtleSurface : "transparent" },
                ]}
              >
                <Ionicons name="chevron-back" size={20} color={fieldText} />
              </Pressable>
            ) : null}
            <NativeText
              numberOfLines={1}
              style={{ color: fieldText, fontSize: 17, fontWeight: "700" }}
            >
              {tr("Categories")}
            </NativeText>
          </View>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Add new category"
            onPress={() => navigation.navigate("TaskCategoryAdd")}
            style={({ pressed }) => [
              styles.headerCreateBtn,
              {
                borderColor,
                backgroundColor: pressed ? subtleSurface : cardSurface,
              },
            ]}
          >
            <Ionicons name="add" size={15} color={fieldText} />
            <NativeText
              style={{ color: fieldText, fontSize: 12.5, fontWeight: "600" }}
            >
              {tr("New")}
            </NativeText>
          </Pressable>
        </View>
      ) : null}

      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={[
          styles.pageContent,
          isMobile && {
            paddingHorizontal: 14,
            paddingTop: 12,
            paddingBottom: mobileNavClearance,
          },
        ]}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.wideContainer}>
          {/* Desktop / Tablet Header Row (mimics TaskProjectsSection) */}
          {!isMobile ? (
            <View style={styles.pageHeaderRow}>
              <View style={{ flex: 1, minWidth: 0 }}>
                <View style={styles.titleLineRow}>
                  {!isDesktopShell && navigation.canGoBack() ? (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="Go back"
                      onPress={() => navigation.goBack()}
                      style={({ pressed }) => [
                        styles.iconBackBtn,
                        {
                          backgroundColor: pressed
                            ? subtleSurface
                            : "transparent",
                        },
                      ]}
                    >
                      <Ionicons
                        name="chevron-back"
                        size={20}
                        color={fieldText}
                      />
                    </Pressable>
                  ) : null}
                  <NativeText
                    style={{
                      color: fieldText,
                      fontSize: 21,
                      fontWeight: "700",
                    }}
                  >
                    {tr("Categories")}
                  </NativeText>
                  <View
                    style={[
                      styles.countBadge,
                      { backgroundColor: subtleSurface, borderColor },
                    ]}
                  >
                    <NativeText
                      style={{
                        color: mutedText,
                        fontSize: 11.5,
                        fontWeight: "600",
                      }}
                    >
                      {categoryCounts.all}
                    </NativeText>
                  </View>
                </View>
                <NativeText
                  style={{
                    color: mutedText,
                    fontSize: 12.5,
                    marginTop: 3,
                  }}
                >
                  {tr(
                    `${categoryCounts.custom} custom · ${categoryCounts.default} default · Select a category to create a task with it`
                  )}
                </NativeText>
              </View>

              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Add new category"
                onPress={() => navigation.navigate("TaskCategoryAdd")}
                style={({ pressed }) => [
                  styles.headerCreateBtn,
                  {
                    borderColor,
                    backgroundColor: pressed ? subtleSurface : cardSurface,
                  },
                ]}
              >
                <Ionicons name="add" size={15} color={fieldText} />
                <NativeText
                  style={{
                    color: fieldText,
                    fontSize: 12.5,
                    fontWeight: "600",
                  }}
                >
                  {tr("New category")}
                </NativeText>
              </Pressable>
            </View>
          ) : null}

          {/* Search Input (mimics "Find a project") */}
          <View
            style={[
              styles.searchInputWrap,
              {
                backgroundColor: cardSurface,
                borderColor,
              },
            ]}
          >
            <Ionicons
              name="search-outline"
              size={16}
              color={mutedText}
              style={{ marginRight: 8 }}
            />
            <NativeTextInput
              value={searchQuery}
              onChangeText={setSearchQuery}
              placeholder={tr("Find a category")}
              placeholderTextColor={mutedText}
              style={[
                styles.searchInput,
                { color: fieldText },
                Platform.OS === "web" ? ({ outlineStyle: "none" } as any) : null,
              ]}
            />
            {searchQuery ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Clear search"
                onPress={() => setSearchQuery("")}
              >
                <Ionicons name="close-circle" size={16} color={mutedText} />
              </Pressable>
            ) : null}
          </View>

          {/* Filter Pills Row */}
          <View style={styles.filterPillsRow}>
            {(
              [
                { key: "all", label: `All (${categoryCounts.all})` },
                { key: "custom", label: `Custom (${categoryCounts.custom})` },
                {
                  key: "default",
                  label: `Default (${categoryCounts.default})`,
                },
              ] as const
            ).map((chip) => {
              const active = typeFilter === chip.key;
              return (
                <Pressable
                  key={chip.key}
                  accessibilityRole="button"
                  onPress={() => setTypeFilter(chip.key)}
                  style={({ pressed }) => [
                    styles.filterChip,
                    {
                      borderColor: active ? "#E75246" : borderColor,
                      backgroundColor: active
                        ? isDarkmode
                          ? "rgba(231, 82, 70, 0.16)"
                          : "rgba(231, 82, 70, 0.10)"
                        : pressed
                        ? subtleSurface
                        : cardSurface,
                    },
                  ]}
                >
                  <NativeText
                    style={{
                      color: active
                        ? isDarkmode
                          ? "#FF756A"
                          : "#E75246"
                        : fieldText,
                      fontSize: 12.5,
                      fontWeight: active ? "600" : "500",
                    }}
                  >
                    {tr(chip.label)}
                  </NativeText>
                </Pressable>
              );
            })}

            {hasActiveFilters ? (
              <Pressable
                accessibilityRole="button"
                onPress={clearFilters}
                style={{ justifyContent: "center", paddingHorizontal: 6 }}
              >
                <NativeText
                  style={{ color: "#E75246", fontSize: 12, fontWeight: "600" }}
                >
                  {tr("Clear filters")}
                </NativeText>
              </Pressable>
            ) : null}
          </View>

          {/* Inline feedback banner after deletion */}
          {statusMessage ? (
            <View
              style={[
                styles.statusBanner,
                {
                  backgroundColor: isDarkmode
                    ? "rgba(46, 158, 91, 0.14)"
                    : "rgba(46, 158, 91, 0.10)",
                  borderColor: isDarkmode
                    ? "rgba(46, 158, 91, 0.35)"
                    : "rgba(46, 158, 91, 0.28)",
                },
              ]}
            >
              <Ionicons
                name="checkmark-circle-outline"
                size={16}
                color="#2E9E5B"
              />
              <NativeText
                style={{
                  color: fieldText,
                  fontSize: 12.5,
                  fontWeight: "500",
                  flex: 1,
                }}
              >
                {statusMessage}
              </NativeText>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Dismiss notification"
                onPress={() => setStatusMessage(null)}
              >
                <Ionicons name="close" size={15} color={mutedText} />
              </Pressable>
            </View>
          ) : null}

          {/* Content Area: Loading / Empty / Mobile Cards / Desktop Table */}
          {loading ? (
            <View
              style={[
                styles.tableCard,
                styles.emptyCardContent,
                { backgroundColor: cardSurface, borderColor },
              ]}
            >
              <ActivityIndicator size="small" color="#E75246" />
              <NativeText
                style={{ color: mutedText, fontSize: 13, marginTop: 10 }}
              >
                {tr("Loading categories...")}
              </NativeText>
            </View>
          ) : filteredCategories.length === 0 ? (
            <View
              style={[
                styles.tableCard,
                styles.emptyCardContent,
                { backgroundColor: cardSurface, borderColor },
              ]}
            >
              <View
                style={[
                  styles.emptyIconCircle,
                  { backgroundColor: subtleSurface, borderColor },
                ]}
              >
                <Ionicons name="pricetag-outline" size={20} color={mutedText} />
              </View>
              <NativeText
                style={{
                  color: fieldText,
                  fontSize: 14,
                  fontWeight: "600",
                  marginTop: 10,
                }}
              >
                {tr(
                  hasActiveFilters
                    ? "No categories match your filter"
                    : "No categories found"
                )}
              </NativeText>
              <NativeText
                style={{
                  color: mutedText,
                  fontSize: 12.5,
                  marginTop: 4,
                  textAlign: "center",
                }}
              >
                {tr(
                  hasActiveFilters
                    ? "Try a different keyword or reset your filters."
                    : "Create your first custom category to organize tasks."
                )}
              </NativeText>
              <View style={{ flexDirection: "row", gap: 8, marginTop: 14 }}>
                {hasActiveFilters ? (
                  <Pressable
                    onPress={clearFilters}
                    style={({ pressed }) => [
                      styles.secondaryBtn,
                      {
                        borderColor,
                        backgroundColor: pressed ? subtleSurface : cardSurface,
                      },
                    ]}
                  >
                    <NativeText
                      style={{
                        color: fieldText,
                        fontSize: 12.5,
                        fontWeight: "600",
                      }}
                    >
                      {tr("Clear filters")}
                    </NativeText>
                  </Pressable>
                ) : null}
                <Pressable
                  onPress={() => navigation.navigate("TaskCategoryAdd")}
                  style={({ pressed }) => [
                    styles.primaryBtn,
                    {
                      backgroundColor: pressed ? "#C83F35" : "#E75246",
                    },
                  ]}
                >
                  <NativeText
                    style={{
                      color: "#FFFFFF",
                      fontSize: 12.5,
                      fontWeight: "600",
                    }}
                  >
                    {tr("New category")}
                  </NativeText>
                </Pressable>
              </View>
            </View>
          ) : isMobile ? (
            <View style={{ gap: 10 }}>
              {filteredCategories.map((item, index) => {
                const badge = getCategoryBadgeStyle(item);
                const updatedLabel = formatUpdatedLabel(
                  item.updatedDate,
                  item.isDefault
                );
                return (
                  <AnimatedStaggerItem key={`mob-cat-${item.key}`} index={index}>
                    <Pressable
                      onPress={() => handleSelectCategory(item)}
                      style={({ pressed }) => [
                        styles.mobileCard,
                        {
                          backgroundColor: pressed ? subtleSurface : cardSurface,
                          borderColor,
                        },
                      ]}
                    >
                      <View
                        style={[
                          styles.mobileIconBox,
                          { backgroundColor: badge.backgroundColor },
                        ]}
                      >
                        <Ionicons
                          name={badge.icon}
                          size={17}
                          color="#152238"
                        />
                      </View>

                      <View style={{ flex: 1, minWidth: 0 }}>
                        <View style={styles.mobileTitleRow}>
                          <NativeText
                            numberOfLines={1}
                            style={{
                              color: fieldText,
                              fontSize: 15,
                              fontWeight: "600",
                              flexShrink: 1,
                            }}
                          >
                            {item.isDefault
                              ? tr(item.categoryName || "Unnamed category")
                              : item.categoryName || "Unnamed category"}
                          </NativeText>
                          {renderTypePill(item.isDefault)}
                        </View>

                        {item.categoryDescription ? (
                          <NativeText
                            numberOfLines={2}
                            style={{
                              color: mutedText,
                              fontSize: 12.5,
                              marginTop: 3,
                              lineHeight: 17,
                            }}
                          >
                            {item.isDefault
                              ? tr(item.categoryDescription)
                              : item.categoryDescription}
                          </NativeText>
                        ) : null}

                        <NativeText
                          style={{
                            color: mutedText,
                            fontSize: 11.5,
                            marginTop: 5,
                            opacity: 0.85,
                          }}
                        >
                          {tr(
                            item.isDefault
                              ? "Built-in · Tap to use"
                              : `Updated ${updatedLabel}`
                          )}
                        </NativeText>
                      </View>

                      <View style={styles.mobileCardActions}>
                        {!item.isDefault ? (
                          <Pressable
                            accessibilityRole="button"
                            accessibilityLabel={`Delete ${item.categoryName}`}
                            hitSlop={6}
                            onPress={(e) => {
                              e.stopPropagation?.();
                              requestDelete(item);
                            }}
                            style={({ pressed }) => [
                              styles.iconActionBtn,
                              {
                                backgroundColor: pressed
                                  ? "rgba(220, 76, 62, 0.16)"
                                  : "transparent",
                              },
                            ]}
                          >
                            <Ionicons
                              name="trash-outline"
                              size={16}
                              color="#DC4C3E"
                            />
                          </Pressable>
                        ) : null}
                        <Ionicons
                          name="chevron-forward"
                          size={16}
                          color={mutedText}
                        />
                      </View>
                    </Pressable>
                  </AnimatedStaggerItem>
                );
              })}
            </View>
          ) : (
            <View
              style={[
                styles.tableCard,
                { backgroundColor: cardSurface, borderColor },
              ]}
            >
              {/* Table Column Header */}
              <View
                style={[
                  styles.tableHeaderRow,
                  { borderBottomColor: borderColor },
                ]}
              >
                <NativeText style={[styles.colName, { color: mutedText }]}>
                  {tr("Name")}
                </NativeText>
                <NativeText style={[styles.colType, { color: mutedText }]}>
                  {tr("Type")}
                </NativeText>
                <NativeText style={[styles.colUpdated, { color: mutedText }]}>
                  {tr("Last updated")}
                </NativeText>
                <NativeText style={[styles.colActions, { color: mutedText }]}>
                  {tr("Actions")}
                </NativeText>
              </View>

              {/* Table Rows */}
              {filteredCategories.map((item, index) => {
                const badge = getCategoryBadgeStyle(item);
                const isLast = index === filteredCategories.length - 1;
                const isHovered = hoveredRowKey === item.key;
                const isDeleteHovered = hoveredDeleteKey === item.key;
                const updatedLabel = formatUpdatedLabel(
                  item.updatedDate,
                  item.isDefault
                );

                return (
                  <AnimatedStaggerItem
                    key={`tbl-cat-${item.key}`}
                    index={index}
                  >
                    <Pressable
                      onPress={() => handleSelectCategory(item)}
                      onHoverIn={() => setHoveredRowKey(item.key)}
                      onHoverOut={() =>
                        setHoveredRowKey((prev) =>
                          prev === item.key ? null : prev
                        )
                      }
                      style={({ pressed }) => [
                        styles.tableRow,
                        {
                          borderBottomWidth: isLast ? 0 : 1,
                          borderBottomColor: borderColor,
                          backgroundColor:
                            pressed || isHovered
                              ? subtleSurface
                              : "transparent",
                        },
                      ]}
                    >
                      {/* Name + Description */}
                      <View style={styles.nameCell}>
                        <View
                          style={[
                            styles.rowIconBox,
                            { backgroundColor: badge.backgroundColor },
                          ]}
                        >
                          <Ionicons
                            name={badge.icon}
                            size={14}
                            color="#152238"
                          />
                        </View>
                        <View style={{ flex: 1, minWidth: 0 }}>
                          <NativeText
                            numberOfLines={1}
                            style={{
                              color: fieldText,
                              fontSize: 13.5,
                              fontWeight: "600",
                            }}
                          >
                            {item.isDefault
                              ? tr(item.categoryName || "Unnamed category")
                              : item.categoryName || "Unnamed category"}
                          </NativeText>
                          {item.categoryDescription ? (
                            <NativeText
                              numberOfLines={1}
                              style={{
                                color: mutedText,
                                fontSize: 12,
                                marginTop: 2,
                              }}
                            >
                              {item.isDefault
                                ? tr(item.categoryDescription)
                                : item.categoryDescription}
                            </NativeText>
                          ) : null}
                        </View>
                      </View>

                      {/* Type Pill */}
                      <View style={styles.typeCell}>
                        {renderTypePill(item.isDefault)}
                      </View>

                      {/* Last Updated */}
                      <View style={styles.updatedCell}>
                        <NativeText
                          numberOfLines={1}
                          style={{ color: mutedText, fontSize: 12 }}
                        >
                          {tr(updatedLabel)}
                        </NativeText>
                      </View>

                      {/* Actions */}
                      <View style={styles.actionsCell}>
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={`Select ${item.categoryName}`}
                          onPress={(e) => {
                            e.stopPropagation?.();
                            handleSelectCategory(item);
                          }}
                          style={({ pressed }) => [
                            styles.selectChipBtn,
                            {
                              borderColor:
                                pressed || isHovered ? "#E75246" : borderColor,
                              backgroundColor: pressed
                                ? "rgba(231, 82, 70, 0.16)"
                                : cardSurface,
                            },
                          ]}
                        >
                          <NativeText
                            style={{
                              color:
                                isHovered
                                  ? isDarkmode
                                    ? "#FF756A"
                                    : "#E75246"
                                  : fieldText,
                              fontSize: 12,
                              fontWeight: "600",
                            }}
                          >
                            {tr("Select")}
                          </NativeText>
                        </Pressable>

                        {!item.isDefault ? (
                          <Pressable
                            accessibilityRole="button"
                            accessibilityLabel={`Delete ${item.categoryName}`}
                            onHoverIn={() => setHoveredDeleteKey(item.key)}
                            onHoverOut={() =>
                              setHoveredDeleteKey((prev) =>
                                prev === item.key ? null : prev
                              )
                            }
                            onPress={(e) => {
                              e.stopPropagation?.();
                              requestDelete(item);
                            }}
                            style={({ pressed }) => [
                              styles.iconActionBtn,
                              {
                                backgroundColor:
                                  pressed || isDeleteHovered
                                    ? "rgba(220, 76, 62, 0.16)"
                                    : "transparent",
                              },
                            ]}
                          >
                            <Ionicons
                              name="trash-outline"
                              size={15}
                              color={
                                isDeleteHovered ? "#EF4444" : mutedText
                              }
                            />
                          </Pressable>
                        ) : (
                          <View style={styles.iconActionSpacer} />
                        )}
                      </View>
                    </Pressable>
                  </AnimatedStaggerItem>
                );
              })}
            </View>
          )}
        </View>
      </ScrollView>

      {/* Themed Delete Confirmation Modal */}
      <Modal
        visible={Boolean(pendingDeleteCategory)}
        transparent
        animationType="fade"
        onRequestClose={() => {
          if (!deleting) setPendingDeleteCategory(null);
        }}
      >
        <View style={styles.modalRoot}>
          <Pressable
            style={styles.modalBackdrop}
            onPress={() => {
              if (!deleting) setPendingDeleteCategory(null);
            }}
          />
          <View
            style={[
              styles.modalCard,
              { backgroundColor: cardSurface, borderColor },
            ]}
          >
            <View
              style={[styles.modalHeader, { borderBottomColor: borderColor }]}
            >
              <NativeText
                style={{ color: fieldText, fontSize: 15, fontWeight: "700" }}
              >
                {tr("Delete category")}
              </NativeText>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Close dialog"
                disabled={deleting}
                onPress={() => setPendingDeleteCategory(null)}
                style={({ pressed }) => [
                  styles.smallCloseBtn,
                  { backgroundColor: pressed ? subtleSurface : "transparent" },
                ]}
              >
                <Ionicons name="close" size={17} color={mutedText} />
              </Pressable>
            </View>

            <View style={styles.modalBody}>
              <NativeText
                style={{
                  color: fieldText,
                  fontSize: 13.5,
                  lineHeight: 20,
                }}
              >
                Are you sure you want to delete{" "}
                <NativeText style={{ fontWeight: "700" }}>
                  &ldquo;{pendingDeleteCategory?.categoryName || "this category"}
                  &rdquo;
                </NativeText>
                ?
              </NativeText>
              <NativeText
                style={{
                  color: mutedText,
                  fontSize: 12.5,
                  lineHeight: 18,
                  marginTop: 6,
                }}
              >
                {tr(
                  "Existing tasks will not be deleted, but this custom category will be permanently removed from your list."
                )}
              </NativeText>
            </View>

            <View style={[styles.modalFooter, { borderTopColor: borderColor }]}>
              <Pressable
                disabled={deleting}
                onPress={() => setPendingDeleteCategory(null)}
                style={({ pressed }) => [
                  styles.secondaryBtn,
                  {
                    borderColor,
                    backgroundColor: pressed ? subtleSurface : cardSurface,
                    opacity: deleting ? 0.5 : 1,
                  },
                ]}
              >
                <NativeText
                  style={{
                    color: fieldText,
                    fontSize: 12.5,
                    fontWeight: "600",
                  }}
                >
                  {tr("Cancel")}
                </NativeText>
              </Pressable>
              <Pressable
                disabled={deleting}
                onPress={handleConfirmDelete}
                style={({ pressed }) => [
                  styles.primaryBtn,
                  {
                    backgroundColor: pressed ? "#C0392B" : "#DC4C3E",
                    opacity: deleting ? 0.7 : 1,
                  },
                ]}
              >
                <NativeText
                  style={{
                    color: "#FFFFFF",
                    fontSize: 12.5,
                    fontWeight: "600",
                  }}
                >
                  {tr(deleting ? "Deleting..." : "Delete")}
                </NativeText>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  screenRoot: {
    flex: 1,
  },
  mobileTopHeader: {
    paddingHorizontal: 14,
    borderBottomWidth: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  mobileHeaderLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    flex: 1,
    minWidth: 0,
  },
  iconBackBtn: {
    width: 32,
    height: 32,
    borderRadius: 7,
    alignItems: "center",
    justifyContent: "center",
    marginLeft: -4,
  },
  pageContent: {
    padding: 22,
    paddingBottom: 40,
    alignItems: "center",
  },
  wideContainer: {
    width: "100%",
    maxWidth: 1080,
  },
  pageHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    marginBottom: 16,
  },
  titleLineRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  countBadge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 10,
    borderWidth: 1,
  },
  headerCreateBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 7,
    borderWidth: 1,
  },
  searchInputWrap: {
    flexDirection: "row",
    alignItems: "center",
    borderRadius: 20,
    borderWidth: 1,
    paddingHorizontal: 14,
    height: 38,
    marginBottom: 14,
  },
  searchInput: {
    flex: 1,
    fontSize: 13,
    paddingVertical: 4,
  },
  filterPillsRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 8,
    marginBottom: 14,
  },
  filterChip: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
    borderWidth: 1,
  },
  statusBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 8,
    borderWidth: 1,
    marginBottom: 12,
  },
  tableCard: {
    borderRadius: 10,
    borderWidth: 1,
    overflow: "hidden",
  },
  emptyCardContent: {
    paddingVertical: 34,
    paddingHorizontal: 20,
    alignItems: "center",
  },
  emptyIconCircle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  tableHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderBottomWidth: 1,
  },
  colName: {
    flex: 3.2,
    fontSize: 12,
    fontWeight: "500",
  },
  colType: {
    flex: 1,
    fontSize: 12,
    fontWeight: "500",
  },
  colUpdated: {
    flex: 1.3,
    fontSize: 12,
    fontWeight: "500",
  },
  colActions: {
    flex: 1.2,
    fontSize: 12,
    fontWeight: "500",
    textAlign: "right",
  },
  tableRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  nameCell: {
    flex: 3.2,
    flexDirection: "row",
    alignItems: "center",
    gap: 11,
    paddingRight: 12,
    minWidth: 0,
  },
  rowIconBox: {
    width: 28,
    height: 28,
    borderRadius: 7,
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  typeCell: {
    flex: 1,
    alignItems: "flex-start",
    paddingRight: 8,
  },
  typePill: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 10,
    borderWidth: 1,
  },
  typePillText: {
    fontSize: 11,
    fontWeight: "600",
  },
  updatedCell: {
    flex: 1.3,
    paddingRight: 8,
  },
  actionsCell: {
    flex: 1.2,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "flex-end",
    gap: 6,
  },
  selectChipBtn: {
    paddingHorizontal: 11,
    paddingVertical: 5,
    borderRadius: 6,
    borderWidth: 1,
  },
  iconActionBtn: {
    width: 28,
    height: 28,
    borderRadius: 6,
    alignItems: "center",
    justifyContent: "center",
  },
  iconActionSpacer: {
    width: 28,
    height: 28,
  },
  mobileCard: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 14,
    paddingVertical: 13,
    borderRadius: 12,
    borderWidth: 1,
    gap: 12,
    minHeight: 68,
  },
  mobileIconBox: {
    width: 36,
    height: 36,
    borderRadius: 9,
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  mobileTitleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  mobileCardActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    flexShrink: 0,
  },
  secondaryBtn: {
    paddingHorizontal: 13,
    paddingVertical: 7,
    borderRadius: 7,
    borderWidth: 1,
  },
  primaryBtn: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 7,
  },
  modalRoot: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    position: "relative",
    paddingHorizontal: 16,
  },
  modalBackdrop: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: "rgba(0, 0, 0, 0.5)",
  },
  modalCard: {
    width: "100%",
    maxWidth: 400,
    borderRadius: 12,
    borderWidth: 1,
    zIndex: 2,
    overflow: "hidden",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 12 },
    shadowOpacity: 0.25,
    shadowRadius: 24,
    elevation: 24,
  },
  modalHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 18,
    paddingVertical: 13,
    borderBottomWidth: 1,
  },
  smallCloseBtn: {
    width: 28,
    height: 28,
    borderRadius: 6,
    alignItems: "center",
    justifyContent: "center",
  },
  modalBody: {
    paddingHorizontal: 18,
    paddingVertical: 16,
  },
  modalFooter: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "flex-end",
    gap: 8,
    paddingHorizontal: 18,
    paddingVertical: 12,
    borderTopWidth: 1,
  },
});
