import React, { useState, useEffect, useMemo, useCallback, useRef } from "react";
import {
  Animated,
  View,
  Pressable,
  StyleSheet,
  Platform,
  Modal,
  ScrollView,
  Keyboard,
  ActivityIndicator,
  useWindowDimensions,
  Text as NativeText,
  TextInput as NativeTextInput,
} from "react-native";
import ModuleSwitcher from "../../../components/ModuleSwitcher";
import { Ionicons } from "@expo/vector-icons";
import {
  TaskItem,
  TaskThemeColors,
  parseDDMMYYYYToDate,
  formatDateToDDMMYYYY,
} from "../views/TaskListView";
import {
  ProjectSettingsState,
  ExtraProjectItem,
  getUserInitials,
} from "./TaskProjectHeader";
import type {
  ProjectInvitationItem,
  TaskMentionNotificationItem,
} from "../types/taskTypes";
import {
  useResponsiveLayout,
  useMobileKeyboardInset,
} from "../hooks/responsiveLayout";
import { useAppPreferences } from "../../../provider/AppPreferencesProvider";
import { TaskNotificationPermissionStatus } from "../hooks/taskNotifications";
import {
  AnimatedStaggerItem,
  AnimatedSidebarContainer,
  AnimatedScalePressable,
  AnimatedBadgePulse,
  MobileViewScrollerPill,
} from "../hooks/taskAnimations";
import GlassSurface from "../../../components/GlassSurface";
import {
  setNavBarCollapsed,
  useCollapseOnScroll,
  useNavBarCollapseProgress,
} from "../../../components/navBarCollapse";
import {
  InboxUrgencyResult,
  buildInboxAlertsFingerprint,
  scoreInboxAlertsOnDevice,
  rankInboxUrgencyWithAI,
  getInboxTierStyle,
} from "../engines/taskIntelligence";
import { auth } from "../../../config/firebase";

export type WorkspaceNavSection =
  | "home"
  | "inbox"
  | "my_tasks"
  | "projects"
  | "project_detail";

export const PRIMARY_PROJECT_ID = "personal_todos";

export type WorkspaceProjectEntry = {
  id: string;
  name: string;
  description: string;
  iconColor: string;
  isFavorite: boolean;
  updatedDate: number;
  memberCount: number;
  isShared?: boolean;
  ownerUid?: string;
  ownerName?: string;
  rawProjectId?: string;
};

const PROJECT_ICON_COLORS = [
  "#89A8F6",
  "#F59E0B",
  "#34D399",
  "#F472B6",
  "#A78BFA",
  "#FB7185",
  "#38BDF8",
];

const MY_TASKS_TABS: { key: string; label: string }[] = [
  { key: "list", label: "List" },
  { key: "board", label: "Board" },
  { key: "schedule", label: "Timeline" },
  { key: "calendar", label: "Calendar" },
  { key: "dashboard", label: "Dashboard" },
];

type AnchorRect = {
  x: number;
  y: number;
  width: number;
  height: number;
};

function getSignedInIdentity() {
  try {
    const user = auth.currentUser;
    const email = user?.email ?? "user@workspace.local";
    const name =
      user?.displayName?.trim() ||
      (user?.email ? user.email.split("@")[0] : "My account");
    return {
      uid: user?.uid ?? "guest",
      name,
      email,
      initials: getUserInitials(user?.displayName, user?.email),
    };
  } catch {
    return {
      uid: "guest",
      name: "My account",
      email: "user@workspace.local",
      initials: "ME",
    };
  }
}

export function buildAllProjectsList(
  projectSettings: ProjectSettingsState,
  acceptedInvitations: ProjectInvitationItem[] = []
): WorkspaceProjectEntry[] {
  const memberCount = 1 + projectSettings.members.length;
  const primary: WorkspaceProjectEntry = {
    id: PRIMARY_PROJECT_ID,
    name: projectSettings.projectName || "Personal to-dos",
    description: projectSettings.projectDescription || "",
    iconColor: "#89A8F6",
    isFavorite: Boolean(projectSettings.isFavorite),
    updatedDate: projectSettings.updatedDate || 0,
    memberCount,
  };
  const extras: WorkspaceProjectEntry[] = (
    projectSettings.extraProjects ?? []
  ).map((ep: ExtraProjectItem) => ({
    id: ep.id,
    name: ep.name,
    description: ep.description || "",
    iconColor: ep.iconColor || "#89A8F6",
    isFavorite: Boolean(ep.isFavorite),
    updatedDate: ep.updatedDate || 0,
    memberCount:
      1 + (Array.isArray(ep.members) ? ep.members.length : 0),
  }));

  const seenShared = new Set<string>();
  const shared: WorkspaceProjectEntry[] = [];
  acceptedInvitations.forEach((inv) => {
    if (inv.status !== "accepted") return;
    const sharedKey = `shared:${inv.ownerUid}:${inv.projectId}`;
    if (seenShared.has(sharedKey)) return;
    seenShared.add(sharedKey);
    shared.push({
      id: sharedKey,
      name: inv.projectName || "Shared project",
      description:
        inv.projectDescription ||
        `Shared by ${inv.ownerName || inv.ownerEmail}`,
      iconColor: inv.projectIconColor || "#A78BFA",
      isFavorite: false,
      updatedDate: inv.respondedAt || inv.createdAt || 0,
      memberCount: 2,
      isShared: true,
      ownerUid: inv.ownerUid,
      ownerName: inv.ownerName || inv.ownerEmail,
      rawProjectId: inv.projectId,
    });
  });

  return [primary, ...extras, ...shared];
}

function formatShortUpdatedLabel(ts?: number): string {
  if (!ts || ts <= 0) return "Just now";
  const d = new Date(ts);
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
  return `${d.getDate()} ${months[d.getMonth()]} ${d.getFullYear()}`;
}

/* ============================================================================
 * 1. TaskTopGlobalBar (Replaces TopNav "Task List")
 * ========================================================================== */

export type TaskTopGlobalBarProps = {
  sidebarOpen: boolean;
  isDarkmode: boolean;
  themeColors: TaskThemeColors;
  taskArray: TaskItem[];
  projects: WorkspaceProjectEntry[];
  onToggleSidebar: () => void;
  onToggleTheme: () => void;
  onCreateTask: () => void;
  onOpenCreateProject: () => void;
  onSelectTask: (task: TaskItem) => void;
  onSelectProject: (projectId: string) => void;
};

export function TaskTopGlobalBar({
  sidebarOpen,
  isDarkmode,
  themeColors,
  taskArray,
  projects,
  onToggleSidebar,
  onToggleTheme,
  onCreateTask,
  onOpenCreateProject,
  onSelectTask,
  onSelectProject,
}: TaskTopGlobalBarProps) {
  const { width: windowWidth } = useWindowDimensions();
  const isCompact = windowWidth < 560;

  const [searchQuery, setSearchQuery] = useState<string>("");
  const [searchFocused, setSearchFocused] = useState<boolean>(false);
  const searchContainerRef = useRef<React.ComponentRef<typeof View> | null>(
    null
  );

  const [createMenuAnchor, setCreateMenuAnchor] = useState<AnchorRect | null>(
    null
  );
  const createBtnRef = useRef<React.ComponentRef<typeof View> | null>(null);

  const openCreateMenu = useCallback(() => {
    if (createMenuAnchor) {
      setCreateMenuAnchor(null);
      return;
    }
    const node = createBtnRef.current;
    if (node && typeof node.measureInWindow === "function") {
      node.measureInWindow(
        (x: number, y: number, width: number, height: number) => {
          setCreateMenuAnchor(
            width > 0 || height > 0
              ? { x, y, width, height }
              : { x: 56, y: 48, width: 100, height: 32 }
          );
        }
      );
    } else {
      setCreateMenuAnchor({ x: 56, y: 48, width: 100, height: 32 });
    }
  }, [createMenuAnchor]);

  const searchMatches = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return { projects: [] as WorkspaceProjectEntry[], tasks: [] as TaskItem[] };
    const matchedProjects = projects
      .filter((p) => p.name.toLowerCase().includes(q))
      .slice(0, 4);
    const matchedTasks = taskArray
      .filter(
        (t) =>
          (t.taskTitle ?? "").toLowerCase().includes(q) ||
          (t.category ?? "").toLowerCase().includes(q) ||
          (t.taskDescription ?? "").toLowerCase().includes(q)
      )
      .slice(0, 6);
    return { projects: matchedProjects, tasks: matchedTasks };
  }, [projects, searchQuery, taskArray]);

  const showSearchDropdown = searchFocused && searchQuery.trim().length > 0;

  useEffect(() => {
    if (
      !showSearchDropdown ||
      Platform.OS !== "web" ||
      typeof document === "undefined"
    ) {
      return;
    }
    const handlePointerDown = (e: MouseEvent) => {
      const el = searchContainerRef.current as unknown as {
        contains?: (target: EventTarget | null) => boolean;
      } | null;
      if (el && typeof el.contains === "function" && el.contains(e.target)) {
        return;
      }
      setSearchFocused(false);
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setSearchFocused(false);
      }
    };
    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [showSearchDropdown]);

  const barBg = isDarkmode ? "#1E1F21" : "#25262A";
  const barBorder = isDarkmode ? "#2E3035" : "#35373D";
  const searchBg = isDarkmode ? "#2D2E32" : "#383A40";

  return (
    <View
      style={[
        styles.topGlobalBar,
        {
          backgroundColor: barBg,
          borderBottomColor: barBorder,
        },
      ]}
    >
      {/* Left: Hamburger Icon + Coral "+ Create" Pill */}
      <View style={styles.topBarLeft}>
        <View nativeID="task-sidebar-hamburger-btn" collapsable={false}>
          <Pressable
            accessibilityLabel={
              sidebarOpen ? "Close navigation sidebar" : "Open navigation sidebar"
            }
            onPress={onToggleSidebar}
            style={({ pressed }) => [
              styles.hamburgerBtn,
              sidebarOpen && {
                backgroundColor: "rgba(255, 255, 255, 0.14)",
                borderWidth: 1,
                borderColor: "rgba(255, 255, 255, 0.16)",
              },
              pressed && {
                backgroundColor: "rgba(255, 255, 255, 0.2)",
                transform: [{ scale: 0.93 }],
              },
              Platform.OS === "web"
                ? ({
                    transitionProperty: "background-color, transform, border-color",
                    transitionDuration: "160ms",
                    transitionTimingFunction: "ease",
                  } as any)
                : null,
            ]}
          >
            <Ionicons
              name={sidebarOpen ? "chevron-back-outline" : "menu-outline"}
              size={sidebarOpen ? 20 : 22}
              color="#E5E7EB"
            />
          </Pressable>
        </View>

        <View ref={createBtnRef} collapsable={false}>
          <Pressable
            accessibilityLabel="Create task or project"
            onPress={openCreateMenu}
            style={({ pressed }) => [
              styles.createPillBtn,
              pressed && { backgroundColor: "rgba(255, 255, 255, 0.12)" },
            ]}
          >
            <View style={styles.createPlusCircle}>
              <Ionicons name="add" size={14} color="#FFFFFF" />
            </View>
            {!isCompact ? (
              <NativeText style={styles.createPillLabel}>Create</NativeText>
            ) : null}
          </Pressable>
        </View>
      </View>

      {/* Center: Compact Search Bar + Non-Modal Floating Results Dropdown */}
      <View
        ref={searchContainerRef}
        collapsable={false}
        style={styles.topSearchContainer}
      >
        <View
          style={[
            styles.topSearchBox,
            {
              backgroundColor: searchBg,
              borderColor: searchFocused
                ? "#FF756A"
                : "rgba(255, 255, 255, 0.12)",
            },
          ]}
        >
          <Ionicons
            name="search-outline"
            size={15}
            color="#9CA3AF"
            style={{ marginRight: 6 }}
          />
          <NativeTextInput
            value={searchQuery}
            onChangeText={setSearchQuery}
            onFocus={() => setSearchFocused(true)}
            placeholder={isCompact ? "Search..." : "Search tasks or projects"}
            placeholderTextColor="#9CA3AF"
            style={[
              styles.topSearchInput,
              Platform.OS === "web" ? ({ outlineStyle: "none" } as any) : null,
            ]}
          />
          {searchQuery ? (
            <Pressable
              accessibilityLabel="Clear search"
              onPress={() => setSearchQuery("")}
              style={{ padding: 2 }}
            >
              <Ionicons name="close-circle" size={15} color="#9CA3AF" />
            </Pressable>
          ) : null}
        </View>

        {showSearchDropdown ? (
          <View
            style={[
              styles.searchDropdownCard,
              {
                backgroundColor: themeColors.cardSurface,
                borderColor: themeColors.borderColor,
              },
            ]}
          >
            <ScrollView
              keyboardShouldPersistTaps="handled"
              style={{ maxHeight: 340 }}
            >
              {searchMatches.projects.length === 0 &&
              searchMatches.tasks.length === 0 ? (
                <View style={{ padding: 14 }}>
                  <NativeText
                    style={{ color: themeColors.mutedText, fontSize: 12.5 }}
                  >
                    No tasks or projects match &ldquo;{searchQuery.trim()}
                    &rdquo;.
                  </NativeText>
                </View>
              ) : (
                <>
                  {searchMatches.projects.length > 0 ? (
                    <>
                      <NativeText
                        style={[
                          styles.searchSectionHeading,
                          { color: themeColors.mutedText },
                        ]}
                      >
                        PROJECTS
                      </NativeText>
                      {searchMatches.projects.map((proj) => (
                        <Pressable
                          key={`sr-p-${proj.id}`}
                          onPress={() => {
                            setSearchFocused(false);
                            setSearchQuery("");
                            onSelectProject(proj.id);
                          }}
                          style={({ pressed }) => [
                            styles.floatingMenuRow,
                            pressed && {
                              backgroundColor: themeColors.subtleSurface,
                            },
                          ]}
                        >
                          <View
                            style={[
                              styles.miniProjectIcon,
                              { backgroundColor: proj.iconColor },
                            ]}
                          >
                            <Ionicons name="list" size={11} color="#152238" />
                          </View>
                          <NativeText
                            numberOfLines={1}
                            style={{
                              flex: 1,
                              color: themeColors.fieldText,
                              fontSize: 13,
                              fontWeight: "500",
                            }}
                          >
                            {proj.name}
                          </NativeText>
                        </Pressable>
                      ))}
                    </>
                  ) : null}

                  {searchMatches.tasks.length > 0 ? (
                    <>
                      <NativeText
                        style={[
                          styles.searchSectionHeading,
                          { color: themeColors.mutedText },
                        ]}
                      >
                        TASKS
                      </NativeText>
                      {searchMatches.tasks.map((task) => (
                        <Pressable
                          key={`sr-t-${task.key}`}
                          onPress={() => {
                            setSearchFocused(false);
                            setSearchQuery("");
                            onSelectTask(task);
                          }}
                          style={({ pressed }) => [
                            styles.floatingMenuRow,
                            pressed && {
                              backgroundColor: themeColors.subtleSurface,
                            },
                          ]}
                        >
                          <Ionicons
                            name={
                              task.status === "Completed"
                                ? "checkmark-circle"
                                : "checkmark-circle-outline"
                            }
                            size={15}
                            color={
                              task.status === "Completed"
                                ? "#2E9E5B"
                                : themeColors.mutedText
                            }
                            style={{ marginRight: 8 }}
                          />
                          <View style={{ flex: 1 }}>
                            <NativeText
                              numberOfLines={1}
                              style={{
                                color: themeColors.fieldText,
                                fontSize: 13,
                                fontWeight: "500",
                              }}
                            >
                              {task.taskTitle || "Untitled task"}
                            </NativeText>
                            {task.dueDate ? (
                              <NativeText
                                style={{
                                  color: themeColors.mutedText,
                                  fontSize: 11,
                                }}
                              >
                                Due {task.dueDate}
                              </NativeText>
                            ) : null}
                          </View>
                        </Pressable>
                      ))}
                    </>
                  ) : null}
                </>
              )}
            </ScrollView>
          </View>
        ) : null}
      </View>

      {/* Right: Theme Switcher + User Initials Avatar */}
      <View style={styles.topBarRight}>
      </View>

      {/* Anchored "+ Create" Dropdown Modal */}
      {createMenuAnchor ? (
        <Modal
          transparent
          statusBarTranslucent
          visible
          animationType="fade"
          onRequestClose={() => setCreateMenuAnchor(null)}
        >
          <View style={styles.modalOverlayRoot}>
            <Pressable
              accessibilityLabel="Close create menu"
              onPress={() => setCreateMenuAnchor(null)}
              style={styles.modalDismissLayer}
            />
            <View
              style={[
                styles.floatingMenuCard,
                {
                  top: createMenuAnchor.y + createMenuAnchor.height + 6,
                  left: Math.max(12, createMenuAnchor.x),
                  width: 176,
                  backgroundColor: themeColors.cardSurface,
                  borderColor: themeColors.borderColor,
                },
              ]}
            >
              <Pressable
                onPress={() => {
                  setCreateMenuAnchor(null);
                  onCreateTask();
                }}
                style={({ pressed }) => [
                  styles.floatingMenuRow,
                  pressed && { backgroundColor: themeColors.subtleSurface },
                ]}
              >
                <Ionicons
                  name="checkmark-circle-outline"
                  size={16}
                  color={themeColors.fieldText}
                  style={{ marginRight: 9 }}
                />
                <NativeText
                  style={{
                    color: themeColors.fieldText,
                    fontSize: 13,
                    fontWeight: "500",
                  }}
                >
                  Task
                </NativeText>
              </Pressable>

              <Pressable
                onPress={() => {
                  setCreateMenuAnchor(null);
                  onOpenCreateProject();
                }}
                style={({ pressed }) => [
                  styles.floatingMenuRow,
                  pressed && { backgroundColor: themeColors.subtleSurface },
                ]}
              >
                <Ionicons
                  name="clipboard-outline"
                  size={16}
                  color={themeColors.fieldText}
                  style={{ marginRight: 9 }}
                />
                <NativeText
                  style={{
                    color: themeColors.fieldText,
                    fontSize: 13,
                    fontWeight: "500",
                  }}
                >
                  Project
                </NativeText>
              </Pressable>
            </View>
          </View>
        </Modal>
      ) : null}
    </View>
  );
}

/* ============================================================================
 * 2. TaskSidebarNav (Asana-style Main Left Navigation Drawer)
 * ========================================================================== */

export type TaskSidebarNavProps = {
  open: boolean;
  isWideScreen: boolean;
  activeSection: WorkspaceNavSection;
  activeProjectId: string;
  projects: WorkspaceProjectEntry[];
  inboxAlertCount: number;
  isDarkmode: boolean;
  onSelectSection: (section: WorkspaceNavSection) => void;
  onSelectProject: (projectId: string) => void;
  onOpenCreateProject: () => void;
  onCloseDrawer: () => void;
  onLogoutModule: () => void;
};

export function TaskSidebarNav({
  open,
  isWideScreen,
  activeSection,
  activeProjectId,
  projects,
  inboxAlertCount,
  isDarkmode,
  onSelectSection,
  onSelectProject,
  onOpenCreateProject,
  onCloseDrawer,
  onLogoutModule,
}: TaskSidebarNavProps) {
  const [workExpanded, setWorkExpanded] = useState<boolean>(true);
  const sidebarContainerRef = useRef<React.ComponentRef<typeof View> | null>(
    null
  );

  useEffect(() => {
    if (Platform.OS !== "web" || !isWideScreen || !open) return;
    const handlePointerDown = (e: MouseEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      const sidebarNode = sidebarContainerRef.current as unknown as HTMLElement | null;
      if (
        sidebarNode &&
        typeof sidebarNode.contains === "function" &&
        sidebarNode.contains(target)
      ) {
        return;
      }
      const hamburgerNode = document.getElementById("task-sidebar-hamburger-btn");
      if (hamburgerNode && hamburgerNode.contains(target)) {
        return;
      }
      onCloseDrawer();
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onCloseDrawer();
      }
    };
    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [isWideScreen, onCloseDrawer, open]);

  if (!isWideScreen && !open) return null;

  const sidebarBg = isDarkmode ? "#1E1F21" : "#25262A";
  const sidebarBorder = isDarkmode ? "#2E3035" : "#35373D";
  const activeItemBg = "rgba(255, 255, 255, 0.13)";
  const hoverItemBg = "rgba(255, 255, 255, 0.07)";

  const handleNavClick = (section: WorkspaceNavSection) => {
    onSelectSection(section);
    if (!isWideScreen) onCloseDrawer();
  };

  const handleProjectClick = (projectId: string) => {
    onSelectProject(projectId);
    if (!isWideScreen) onCloseDrawer();
  };

  const sidebarBody = (
    <AnimatedSidebarContainer
      open={open}
      animateWidth={isWideScreen}
      sidebarWidth={232}
      style={[
        styles.sidebarPanel,
        {
          backgroundColor: sidebarBg,
          borderRightColor: sidebarBorder,
        },
        isWideScreen && open && Platform.OS === "web"
          ? ({
              boxShadow: isDarkmode
                ? "4px 0 20px rgba(0, 0, 0, 0.35)"
                : "4px 0 18px rgba(15, 23, 42, 0.14)",
            } as any)
          : null,
      ]}
    >
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={styles.sidebarScrollContent}
        showsVerticalScrollIndicator={false}
      >


        {/* Home */}
        <Pressable
          onPress={() => handleNavClick("home")}
          style={({ pressed }) => [
            styles.sidebarNavItem,
            activeSection === "home"
              ? { backgroundColor: activeItemBg }
              : pressed
              ? { backgroundColor: hoverItemBg }
              : null,
          ]}
        >
          <Ionicons
            name="home-outline"
            size={17}
            color={activeSection === "home" ? "#FFFFFF" : "#C5C8CE"}
            style={{ marginRight: 10 }}
          />
          <NativeText
            style={[
              styles.sidebarNavText,
              activeSection === "home" && { color: "#FFFFFF", fontWeight: "600" },
            ]}
          >
            Home
          </NativeText>
        </Pressable>

        {/* Inbox */}
        <Pressable
          onPress={() => handleNavClick("inbox")}
          style={({ pressed }) => [
            styles.sidebarNavItem,
            activeSection === "inbox"
              ? { backgroundColor: activeItemBg }
              : pressed
              ? { backgroundColor: hoverItemBg }
              : null,
          ]}
        >
          <Ionicons
            name="notifications-outline"
            size={17}
            color={activeSection === "inbox" ? "#FFFFFF" : "#C5C8CE"}
            style={{ marginRight: 10 }}
          />
          <NativeText
            style={[
              styles.sidebarNavText,
              { flex: 1 },
              activeSection === "inbox" && {
                color: "#FFFFFF",
                fontWeight: "600",
              },
            ]}
          >
            Inbox
          </NativeText>
          {inboxAlertCount > 0 ? (
            <AnimatedBadgePulse count={inboxAlertCount}>
              <View style={styles.inboxBadgePill}>
                <NativeText style={styles.inboxBadgeText}>
                  {inboxAlertCount > 99 ? "99+" : inboxAlertCount}
                </NativeText>
              </View>
            </AnimatedBadgePulse>
          ) : null}
        </Pressable>

        {/* Divider */}
        <View style={styles.sidebarDivider} />

        {/* My tasks */}
        <Pressable
          onPress={() => handleNavClick("my_tasks")}
          style={({ pressed }) => [
            styles.sidebarNavItem,
            activeSection === "my_tasks"
              ? { backgroundColor: activeItemBg }
              : pressed
              ? { backgroundColor: hoverItemBg }
              : null,
          ]}
        >
          <Ionicons
            name="checkmark-circle-outline"
            size={17}
            color={activeSection === "my_tasks" ? "#FFFFFF" : "#C5C8CE"}
            style={{ marginRight: 10 }}
          />
          <NativeText
            style={[
              styles.sidebarNavText,
              activeSection === "my_tasks" && {
                color: "#FFFFFF",
                fontWeight: "600",
              },
            ]}
          >
            My tasks
          </NativeText>
        </Pressable>

        {/* Projects */}
        <Pressable
          onPress={() => handleNavClick("projects")}
          style={({ pressed }) => [
            styles.sidebarNavItem,
            activeSection === "projects"
              ? { backgroundColor: activeItemBg }
              : pressed
              ? { backgroundColor: hoverItemBg }
              : null,
          ]}
        >
          <Ionicons
            name="clipboard-outline"
            size={17}
            color={activeSection === "projects" ? "#FFFFFF" : "#C5C8CE"}
            style={{ marginRight: 10 }}
          />
          <NativeText
            style={[
              styles.sidebarNavText,
              activeSection === "projects" && {
                color: "#FFFFFF",
                fontWeight: "600",
              },
            ]}
          >
            Projects
          </NativeText>
        </Pressable>

        {/* Collapsible Work Projects Group */}
        <View style={styles.sidebarWorkHeaderRow}>
          <Pressable
            onPress={() => setWorkExpanded((prev) => !prev)}
            style={styles.sidebarWorkToggleLeft}
          >
            <Ionicons
              name={workExpanded ? "caret-down" : "caret-forward"}
              size={11}
              color="#9CA3AF"
              style={{ marginRight: 6 }}
            />
            <NativeText style={styles.sidebarWorkTitle}>Projects</NativeText>
          </Pressable>
          <Pressable
            accessibilityLabel="Create new project"
            onPress={() => {
              if (!isWideScreen) onCloseDrawer();
              onOpenCreateProject();
            }}
            style={({ pressed }) => [
              styles.sidebarWorkAddBtn,
              pressed && { backgroundColor: hoverItemBg },
            ]}
          >
            <Ionicons name="add" size={16} color="#9CA3AF" />
          </Pressable>
        </View>

        {workExpanded
          ? projects.map((proj) => {
              const isSelected =
                activeSection === "project_detail" &&
                activeProjectId === proj.id;
              return (
                <Pressable
                  key={`sb-proj-${proj.id}`}
                  onPress={() => handleProjectClick(proj.id)}
                  style={({ pressed }) => [
                    styles.sidebarNavItem,
                    isSelected
                      ? { backgroundColor: activeItemBg }
                      : pressed
                      ? { backgroundColor: hoverItemBg }
                      : null,
                  ]}
                >
                  <View
                    style={[
                      styles.sidebarProjectIcon,
                      { backgroundColor: proj.iconColor || "#89A8F6" },
                    ]}
                  >
                    <Ionicons name="list" size={12} color="#152238" />
                  </View>
                  <NativeText
                    numberOfLines={1}
                    style={[
                      styles.sidebarNavText,
                      { flex: 1 },
                      isSelected && { color: "#FFFFFF", fontWeight: "600" },
                    ]}
                  >
                    {proj.name}
                  </NativeText>
                </Pressable>
              );
            })
          : null}
      </ScrollView>

      {/* Bottom pinned "Back to Today" (exits the Task module; sign-out lives under Account) */}
      <View
        style={[
          styles.sidebarFooter,
          { borderTopColor: "rgba(255, 255, 255, 0.1)" },
        ]}
      >
        <Pressable
          accessibilityLabel="Back to Today"
          onPress={onLogoutModule}
          style={({ pressed }) => [
            styles.sidebarLogoutBtn,
            pressed && { backgroundColor: "rgba(255, 255, 255, 0.08)" },
          ]}
        >
          <Ionicons
            name="home-outline"
            size={18}
            color="#C9CDD4"
            style={{ marginRight: 10 }}
          />
          <NativeText style={[styles.sidebarLogoutText, { color: "#C9CDD4" }]}>
            Back to Today
          </NativeText>
        </Pressable>
      </View>
    </AnimatedSidebarContainer>
  );

  // Docked collapsible left panel on desktop/tablet; overlay modal drawer on mobile
  if (isWideScreen) {
    return (
      <View
        ref={sidebarContainerRef}
        collapsable={false}
        style={{ height: "100%", zIndex: open ? 40 : 1 }}
      >
        {sidebarBody}
      </View>
    );
  }

  return (
    <Modal
      transparent
      statusBarTranslucent
      visible
      animationType="fade"
      onRequestClose={onCloseDrawer}
    >
      <View style={styles.mobileDrawerRoot}>
        <Pressable
          accessibilityLabel="Close navigation drawer"
          onPress={onCloseDrawer}
          style={styles.mobileDrawerBackdrop}
        />
        <View style={styles.mobileDrawerSheet}>{sidebarBody}</View>
      </View>
    </Modal>
  );
}

/* ============================================================================
 * 3. CreateProjectModal
 * ========================================================================== */

export type CreateProjectModalProps = {
  themeColors: TaskThemeColors;
  onClose: () => void;
  onCreateProject: (input: {
    name: string;
    description: string;
    iconColor: string;
  }) => void;
};

export function CreateProjectModal({
  themeColors,
  onClose,
  onCreateProject,
}: CreateProjectModalProps) {
  const {
    width: windowWidth,
    height: windowHeight,
    insets,
  } = useResponsiveLayout();
  const keyboardInset = useMobileKeyboardInset();
  const { isDarkmode, cardSurface, subtleSurface, borderColor, fieldText, mutedText } =
    themeColors;

  const [name, setName] = useState<string>("");
  const [description, setDescription] = useState<string>("");
  const [iconColor, setIconColor] = useState<string>(PROJECT_ICON_COLORS[0]);

  const scrollViewRef =
    useRef<React.ComponentRef<typeof ScrollView> | null>(null);
  const focusedFieldRef = useRef<"name" | "description" | null>(null);
  const scrollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const scrollToField = useCallback(
    (field: "name" | "description", delayMs = 80) => {
      if (scrollTimerRef.current) {
        clearTimeout(scrollTimerRef.current);
        scrollTimerRef.current = null;
      }
      const runScroll = () => {
        if (field === "name") {
          scrollViewRef.current?.scrollTo({ y: 0, animated: true });
        } else {
          scrollViewRef.current?.scrollToEnd({ animated: true });
        }
      };
      if (delayMs <= 0) {
        runScroll();
        return;
      }
      scrollTimerRef.current = setTimeout(() => {
        scrollTimerRef.current = null;
        runScroll();
      }, delayMs);
    },
    []
  );

  const handleFieldFocus = useCallback(
    (field: "name" | "description") => {
      focusedFieldRef.current = field;
      scrollToField(field, 90);
    },
    [scrollToField]
  );

  const handleFieldBlur = useCallback(() => {
    focusedFieldRef.current = null;
  }, []);

  useEffect(() => {
    if (Platform.OS === "web") return;
    const didShowSub = Keyboard.addListener("keyboardDidShow", () => {
      if (focusedFieldRef.current) {
        scrollToField(focusedFieldRef.current, 40);
      }
    });
    return () => {
      didShowSub.remove();
    };
  }, [scrollToField]);

  useEffect(() => {
    return () => {
      if (scrollTimerRef.current) {
        clearTimeout(scrollTimerRef.current);
        scrollTimerRef.current = null;
      }
    };
  }, []);

  const topPad = Math.max(16, insets.top + 12);
  const bottomPad =
    keyboardInset > 0 ? keyboardInset + 12 : Math.max(16, insets.bottom + 12);
  const maxCardHeight = Math.max(220, windowHeight - topPad - bottomPad);

  const canSave = name.trim().length > 0;
  const handleSubmit = useCallback(() => {
    const trimmed = name.trim();
    if (!trimmed) return;
    onCreateProject({
      name: trimmed,
      description: description.trim(),
      iconColor,
    });
    onClose();
  }, [description, iconColor, name, onClose, onCreateProject]);

  return (
    <Modal
      transparent
      statusBarTranslucent
      visible
      animationType="fade"
      onRequestClose={onClose}
    >
      <View
        style={[
          styles.centeredModalRoot,
          { paddingTop: topPad, paddingBottom: bottomPad },
        ]}
      >
        <Pressable
          accessibilityLabel="Close create project modal"
          onPress={onClose}
          style={styles.centeredModalBackdrop}
        />
        <View
          style={[
            styles.createProjectCard,
            {
              width: Math.min(430, Math.max(290, windowWidth - 28)),
              maxHeight: maxCardHeight,
              backgroundColor: cardSurface,
              borderColor,
            },
          ]}
        >
          <View
            style={[
              styles.createProjectHeader,
              { borderBottomColor: borderColor },
            ]}
          >
            <NativeText
              style={{ color: fieldText, fontSize: 16, fontWeight: "700" }}
            >
              Create project
            </NativeText>
            <Pressable
              accessibilityLabel="Close"
              onPress={onClose}
              style={styles.smallCloseBtn}
            >
              <Ionicons name="close" size={18} color={mutedText} />
            </Pressable>
          </View>

          <ScrollView
            ref={scrollViewRef}
            style={{ flexGrow: 0, flexShrink: 1 }}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode={
              Platform.OS === "ios" ? "interactive" : "on-drag"
            }
            showsVerticalScrollIndicator
            bounces={false}
          >
            <View style={{ padding: 18, gap: 14 }}>
              <View>
                <NativeText
                  style={{
                    color: fieldText,
                    fontSize: 12.5,
                    fontWeight: "600",
                    marginBottom: 6,
                  }}
                >
                  Project name
                </NativeText>
                <NativeTextInput
                  autoFocus
                  value={name}
                  onChangeText={setName}
                  onFocus={() => handleFieldFocus("name")}
                  onBlur={handleFieldBlur}
                  onSubmitEditing={handleSubmit}
                  placeholder="e.g. Semester Capstone, Sprint Q4"
                  placeholderTextColor={mutedText}
                  style={[
                    styles.modalTextInput,
                    {
                      color: fieldText,
                      backgroundColor: isDarkmode ? "#1A1D24" : "#FFFFFF",
                      borderColor,
                    },
                    Platform.OS === "web"
                      ? ({ outlineStyle: "none" } as any)
                      : null,
                  ]}
                />
              </View>

              <View>
                <NativeText
                  style={{
                    color: fieldText,
                    fontSize: 12.5,
                    fontWeight: "600",
                    marginBottom: 6,
                  }}
                >
                  Color
                </NativeText>
                <View style={styles.colorSwatchesRow}>
                  {PROJECT_ICON_COLORS.map((swatch) => {
                    const selected = iconColor === swatch;
                    return (
                      <Pressable
                        key={swatch}
                        onPress={() => setIconColor(swatch)}
                        style={[
                          styles.colorSwatchBtn,
                          { backgroundColor: swatch },
                          selected && {
                            borderWidth: 2,
                            borderColor: fieldText,
                          },
                        ]}
                      >
                        {selected ? (
                          <Ionicons name="checkmark" size={13} color="#152238" />
                        ) : null}
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              <View>
                <NativeText
                  style={{
                    color: fieldText,
                    fontSize: 12.5,
                    fontWeight: "600",
                    marginBottom: 6,
                  }}
                >
                  Description (optional)
                </NativeText>
                <NativeTextInput
                  multiline
                  value={description}
                  onChangeText={setDescription}
                  onFocus={() => handleFieldFocus("description")}
                  onBlur={handleFieldBlur}
                  onContentSizeChange={() => {
                    if (focusedFieldRef.current === "description") {
                      scrollToField("description", 20);
                    }
                  }}
                  placeholder="What is this project for?"
                  placeholderTextColor={mutedText}
                  style={[
                    styles.modalTextInput,
                    {
                      color: fieldText,
                      backgroundColor: isDarkmode ? "#1A1D24" : "#FFFFFF",
                      borderColor,
                      minHeight: 68,
                      textAlignVertical: "top",
                    },
                    Platform.OS === "web"
                      ? ({ outlineStyle: "none" } as any)
                      : null,
                  ]}
                />
              </View>
            </View>

            <View
              style={[
                styles.createProjectFooter,
                { borderTopColor: borderColor },
              ]}
            >
              <Pressable
                onPress={onClose}
                style={[
                  styles.secondaryBtn,
                  { borderColor, backgroundColor: subtleSurface },
                ]}
              >
                <NativeText
                  style={{ color: fieldText, fontSize: 13, fontWeight: "500" }}
                >
                  Cancel
                </NativeText>
              </Pressable>
              <Pressable
                disabled={!canSave}
                onPress={handleSubmit}
                style={[
                  styles.primaryBtn,
                  {
                    backgroundColor: canSave ? "#E75246" : subtleSurface,
                    opacity: canSave ? 1 : 0.6,
                  },
                ]}
              >
                <NativeText
                  style={{
                    color: canSave ? "#FFFFFF" : mutedText,
                    fontSize: 13,
                    fontWeight: "600",
                  }}
                >
                  Create project
                </NativeText>
              </Pressable>
            </View>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

/* ============================================================================
 * 4. TaskMyTasksHeader (Compact Header for "My tasks" Sidebar Section)
 * ========================================================================== */

export type TaskMyTasksHeaderProps = {
  viewMode: string;
  taskCount: number;
  themeColors: TaskThemeColors;
  onSelectViewMode: (mode: string) => void;
  onNavigateAdd?: () => void;
};

export function TaskMyTasksHeader({
  viewMode,
  taskCount,
  themeColors,
  onSelectViewMode,
}: TaskMyTasksHeaderProps) {
  const { tr } = useAppPreferences();
  const { isDarkmode, cardSurface, borderColor, fieldText, mutedText } =
    themeColors;
  const activeTabBg = isDarkmode ? "rgba(79, 134, 247, 0.18)" : "#EEF2FD";
  const activeTabText = isDarkmode ? "#7EA8FF" : "#3162D1";

  return (
    <View
      style={[
        styles.myTasksHeader,
        { backgroundColor: cardSurface, borderBottomColor: borderColor },
      ]}
    >
      <View style={styles.myTasksTopRow}>
        <NativeText
          style={{ color: fieldText, fontSize: 17, fontWeight: "600" }}
        >
          {tr("My tasks")}
        </NativeText>
        <NativeText style={{ color: mutedText, fontSize: 12, marginLeft: 4 }}>
          ({taskCount})
        </NativeText>
      </View>

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.myTasksTabsRow}
      >
        {MY_TASKS_TABS.map((tab) => {
          const isActive = viewMode === tab.key;
          return (
            <Pressable
              key={tab.key}
              onPress={() => onSelectViewMode(tab.key)}
              style={[
                styles.myTasksTabPill,
                isActive ? { backgroundColor: activeTabBg } : null,
              ]}
            >
              <NativeText
                style={{
                  color: isActive ? activeTabText : mutedText,
                  fontSize: 13,
                  fontWeight: isActive ? "600" : "500",
                }}
              >
                {tr(tab.label)}
              </NativeText>
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}

/* ============================================================================
 * 5. TaskHomeSection ("Home" Sidebar View)
 * ========================================================================== */

export type TaskHomeSectionProps = {
  taskArray: TaskItem[];
  projects: WorkspaceProjectEntry[];
  themeColors: TaskThemeColors;
  onToggleStatus: (item: TaskItem, nextStatus: string) => Promise<void>;
  onOpenDetail: (item: TaskItem) => void;
  onSelectProject: (projectId: string) => void;
  onOpenCreateProject: () => void;
  onCreateTask: () => void;
};

export function TaskHomeSection({
  taskArray,
  projects,
  themeColors,
  onToggleStatus,
  onOpenDetail,
  onSelectProject,
  onOpenCreateProject,
  onCreateTask,
}: TaskHomeSectionProps) {
  const onBarScroll = useCollapseOnScroll();
  const { locale, t, tr } = useAppPreferences();
  const { cardSurface, subtleSurface, borderColor, fieldText, mutedText } =
    themeColors;
  const { isMobile, mobileWithControlsClearance } = useResponsiveLayout();
  const owner = getSignedInIdentity();
  const [priorityTab, setPriorityTab] = useState<
    "upcoming" | "overdue" | "completed"
  >("upcoming");

  const now = new Date();
  const hour = now.getHours();
  const greeting =
    hour < 12
      ? t("goodMorning")
      : hour < 18
      ? t("goodAfternoon")
      : t("goodEvening");

  const { upcomingList, overdueList, completedList } = useMemo(() => {
    const todayDate = new Date();
    const todayStartMs = new Date(
      todayDate.getFullYear(),
      todayDate.getMonth(),
      todayDate.getDate()
    ).getTime();
    const upcoming: TaskItem[] = [];
    const overdue: TaskItem[] = [];
    const completed: TaskItem[] = [];
    taskArray.forEach((t) => {
      if (t.status === "Completed") {
        completed.push(t);
        return;
      }
      const due = parseDDMMYYYYToDate(t.dueDate);
      if (due && due.getTime() < todayStartMs) {
        overdue.push(t);
      } else {
        upcoming.push(t);
      }
    });
    return {
      upcomingList: upcoming,
      overdueList: overdue,
      completedList: completed,
    };
  }, [taskArray]);

  const activeList =
    priorityTab === "upcoming"
      ? upcomingList
      : priorityTab === "overdue"
      ? overdueList
      : completedList;

  const dateHeaderStr = (() => {
    try {
      return now.toLocaleDateString(locale, {
        weekday: "long",
        month: "long",
        day: "numeric",
      });
    } catch {
      return now.toLocaleDateString();
    }
  })();

  return (
    <ScrollView
      style={{ flex: 1 }}
      onScroll={onBarScroll}
      scrollEventThrottle={16}
      contentContainerStyle={[
        styles.sectionPageContent,
        isMobile && {
          paddingHorizontal: 14,
          paddingTop: 12,
          paddingBottom: mobileWithControlsClearance,
        },
      ]}
    >
      <View style={styles.sectionCenteredContainer}>
        {/* Greeting Header */}
        <AnimatedStaggerItem index={0}>
        <View style={styles.homeGreetingBlock}>
          <NativeText style={{ color: mutedText, fontSize: 13 }}>
            {dateHeaderStr}
          </NativeText>
          <NativeText
            style={{
              color: fieldText,
              fontSize: 24,
              fontWeight: "700",
              marginTop: 4,
            }}
          >
            {greeting}, {owner.name}
          </NativeText>

          <View
            style={[
              styles.homeSummaryPill,
              { backgroundColor: cardSurface, borderColor },
            ]}
          >
            <NativeText style={{ color: fieldText, fontSize: 12.5 }}>
              <NativeText style={{ fontWeight: "700", color: "#2E9E5B" }}>
                {completedList.length}
              </NativeText>{" "}
              {tr("Completed")}
            </NativeText>
            <NativeText style={{ color: mutedText }}>·</NativeText>
            <NativeText style={{ color: fieldText, fontSize: 12.5 }}>
              <NativeText style={{ fontWeight: "700", color: "#E75246" }}>
                {upcomingList.length}
              </NativeText>{" "}
              {tr("Upcoming")}
            </NativeText>
            <NativeText style={{ color: mutedText }}>·</NativeText>
            <NativeText style={{ color: fieldText, fontSize: 12.5 }}>
              <NativeText style={{ fontWeight: "700", color: "#DC4C3E" }}>
                {overdueList.length}
              </NativeText>{" "}
              {tr("Overdue")}
            </NativeText>
          </View>
        </View>
        </AnimatedStaggerItem>

        {/* Card 1: My Tasks / Priorities */}
        <AnimatedStaggerItem index={1}>
        <View
          style={[
            styles.sectionCard,
            { backgroundColor: cardSurface, borderColor },
          ]}
        >
          <View style={styles.sectionCardHeaderRow}>
            <NativeText
              style={{ color: fieldText, fontSize: 15.5, fontWeight: "700" }}
            >
              {tr("My tasks")}
            </NativeText>
            <Pressable
              onPress={onCreateTask}
              style={[
                styles.inlineActionChip,
                { borderColor, backgroundColor: subtleSurface },
              ]}
            >
              <Ionicons
                name="add"
                size={14}
                color={fieldText}
                style={{ marginRight: 3 }}
              />
              <NativeText
                style={{ color: fieldText, fontSize: 12, fontWeight: "600" }}
              >
                {tr("Create task")}
              </NativeText>
            </Pressable>
          </View>

          <View
            style={[
              styles.homePriorityTabs,
              { borderBottomColor: borderColor },
            ]}
          >
            {(
              [
                {
                  key: "upcoming",
                  label: tr(`Upcoming (${upcomingList.length})`),
                },
                { key: "overdue", label: tr(`Overdue (${overdueList.length})`) },
                {
                  key: "completed",
                  label: tr(`Completed (${completedList.length})`),
                },
              ] as const
            ).map((tb) => {
              const active = priorityTab === tb.key;
              return (
                <Pressable
                  key={tb.key}
                  onPress={() => setPriorityTab(tb.key)}
                  style={[
                    styles.homePriorityTabBtn,
                    active && {
                      borderBottomWidth: 2,
                      borderBottomColor: "#E75246",
                    },
                  ]}
                >
                  <NativeText
                    style={{
                      color: active ? fieldText : mutedText,
                      fontSize: 12.5,
                      fontWeight: active ? "600" : "500",
                    }}
                  >
                    {tb.label}
                  </NativeText>
                </Pressable>
              );
            })}
          </View>

          {activeList.length === 0 ? (
            <View style={{ paddingVertical: 22, alignItems: "center" }}>
              <NativeText style={{ color: mutedText, fontSize: 13 }}>
                No {priorityTab} tasks right now.
              </NativeText>
            </View>
          ) : (
            activeList.slice(0, 8).map((task) => {
              const isDone = task.status === "Completed";
              return (
                <View
                  key={`hm-t-${task.key}`}
                  style={[
                    styles.homeTaskRow,
                    { borderBottomColor: borderColor },
                  ]}
                >
                  <Pressable
                    accessibilityLabel="Toggle task completion"
                    onPress={() =>
                      void onToggleStatus(
                        task,
                        isDone ? "To Do" : "Completed"
                      )
                    }
                    style={{ padding: 4, marginRight: 6 }}
                  >
                    <Ionicons
                      name={
                        isDone
                          ? "checkmark-circle"
                          : "checkmark-circle-outline"
                      }
                      size={18}
                      color={isDone ? "#2E9E5B" : mutedText}
                    />
                  </Pressable>
                  <Pressable
                    onPress={() => onOpenDetail(task)}
                    style={{
                      flex: 1,
                      flexDirection: "row",
                      alignItems: "center",
                      justifyContent: "space-between",
                    }}
                  >
                    <NativeText
                      numberOfLines={1}
                      style={{
                        flex: 1,
                        color: isDone ? mutedText : fieldText,
                        fontSize: 13.5,
                        textDecorationLine: isDone ? "line-through" : "none",
                        marginRight: 10,
                      }}
                    >
                      {task.taskTitle || "Untitled task"}
                    </NativeText>
                    {task.dueDate ? (
                      <NativeText
                        style={{
                          color:
                            priorityTab === "overdue" ? "#DC4C3E" : mutedText,
                          fontSize: 12,
                          fontWeight: priorityTab === "overdue" ? "600" : "400",
                        }}
                      >
                        {task.dueDate}
                      </NativeText>
                    ) : null}
                  </Pressable>
                </View>
              );
            })
          )}
        </View>
        </AnimatedStaggerItem>

        {/* Card 2: Projects Quick Grid */}
        <AnimatedStaggerItem index={2}>
        <View
          style={[
            styles.sectionCard,
            { backgroundColor: cardSurface, borderColor },
          ]}
        >
          <View style={styles.sectionCardHeaderRow}>
            <NativeText
              style={{ color: fieldText, fontSize: 15.5, fontWeight: "700" }}
            >
              {tr("Projects")}
            </NativeText>
            <Pressable
              onPress={onOpenCreateProject}
              style={[
                styles.inlineActionChip,
                { borderColor, backgroundColor: subtleSurface },
              ]}
            >
              <Ionicons
                name="add"
                size={14}
                color={fieldText}
                style={{ marginRight: 3 }}
              />
              <NativeText
                style={{ color: fieldText, fontSize: 12, fontWeight: "600" }}
              >
                {tr("Create project")}
              </NativeText>
            </Pressable>
          </View>

          <View style={styles.homeProjectsGrid}>
            {projects.map((proj) => (
              <Pressable
                key={`hm-p-${proj.id}`}
                onPress={() => onSelectProject(proj.id)}
                style={({ pressed }) => [
                  styles.homeProjectTile,
                  {
                    backgroundColor: subtleSurface,
                    borderColor,
                    opacity: pressed ? 0.85 : 1,
                  },
                ]}
              >
                <View
                  style={[
                    styles.homeProjectIconBox,
                    { backgroundColor: proj.iconColor || "#89A8F6" },
                  ]}
                >
                  <Ionicons name="list" size={18} color="#152238" />
                </View>
                <View style={{ flex: 1 }}>
                  <NativeText
                    numberOfLines={1}
                    style={{
                      color: fieldText,
                      fontSize: 13.5,
                      fontWeight: "600",
                    }}
                  >
                    {tr(proj.name)}
                  </NativeText>
                  <NativeText style={{ color: "#2E9E5B", fontSize: 11.5 }}>
                    {tr(
                      `Joined · ${proj.memberCount} ${
                        proj.memberCount === 1 ? "member" : "members"
                      }`
                    )}
                  </NativeText>
                </View>
              </Pressable>
            ))}
          </View>
        </View>
        </AnimatedStaggerItem>
      </View>
    </ScrollView>
  );
}

/* ============================================================================
 * 6. TaskInboxSection ("Inbox" Sidebar View)
 * ========================================================================== */

export type InboxNotificationItem = {
  id: string;
  kind: "overdue" | "comments" | "recent";
  title: string;
  subtitle: string;
  badgeColor: string;
  iconName: React.ComponentProps<typeof Ionicons>["name"];
  timestamp: number;
  task: TaskItem;
};

export function buildInboxNotifications(
  taskArray: TaskItem[],
  readIds: string[],
  clearedBeforeMs = 0
): InboxNotificationItem[] {
  const todayDate = new Date();
  const todayStartMs = new Date(
    todayDate.getFullYear(),
    todayDate.getMonth(),
    todayDate.getDate()
  ).getTime();
  const readSet = new Set(readIds);
  const items: InboxNotificationItem[] = [];

  taskArray.forEach((task) => {
    const dueStr = (task.dueDate ?? "").trim();
    const due = parseDDMMYYYYToDate(dueStr);

    if (task.status !== "Completed" && due && due.getTime() < todayStartMs) {
      const odId = `od-${task.key}-${dueStr}`;
      if (!readSet.has(odId)) {
        items.push({
          id: odId,
          kind: "overdue",
          title: `Overdue: ${task.taskTitle || "Untitled task"}`,
          subtitle: `Due ${dueStr} · ${task.priority || "Medium"} priority`,
          badgeColor: "#DC4C3E",
          iconName: "alert-circle-outline",
          timestamp: due.getTime(),
          task,
        });
      }
    }

    if (Array.isArray(task.comments) && task.comments.length > 0) {
      const latest = task.comments[task.comments.length - 1];
      const commentTs = latest.createdAt || task.updatedDate || 0;
      const cmId = `cm-${task.key}-${latest.id || commentTs || task.comments.length}`;
      const clearedByWatermark =
        clearedBeforeMs > 0 && commentTs > 0 && commentTs <= clearedBeforeMs;
      if (!readSet.has(cmId) && !clearedByWatermark) {
        items.push({
          id: cmId,
          kind: "comments",
          title: `${latest.CreatedUserName || "Teammate"} commented on ${
            task.taskTitle || "task"
          }`,
          subtitle: latest.commentText || "New comment",
          badgeColor: "#E75246",
          iconName: "chatbubble-ellipses-outline",
          timestamp: commentTs,
          task,
        });
      }
    }

    const updateTs = task.updatedDate || task.startDate || 0;
    const updId = `upd-${task.key}-${updateTs}`;
    const updCleared =
      clearedBeforeMs > 0 && updateTs > 0 && updateTs <= clearedBeforeMs;
    if (!readSet.has(updId) && !updCleared) {
      items.push({
        id: updId,
        kind: "recent",
        title: `${task.taskTitle || "Untitled task"}`,
        subtitle: `Status: ${task.status || "To Do"}${
          dueStr ? ` · Due ${dueStr}` : ""
        }`,
        badgeColor: task.status === "Completed" ? "#2E9E5B" : "#64748B",
        iconName:
          task.status === "Completed"
            ? "checkmark-circle-outline"
            : "time-outline",
        timestamp: updateTs,
        task,
      });
    }
  });

  items.sort((a, b) => b.timestamp - a.timestamp);
  return items;
}

export type TaskInboxSectionProps = {
  taskArray: TaskItem[];
  themeColors: TaskThemeColors;
  readIds: string[];
  clearedBeforeMs?: number;
  pendingInvitations?: ProjectInvitationItem[];
  respondingInviteId?: string | null;
  onAcceptInvitation?: (invite: ProjectInvitationItem) => void;
  onDeclineInvitation?: (invite: ProjectInvitationItem) => void;
  mentionNotifications?: TaskMentionNotificationItem[];
  onOpenMention?: (mention: TaskMentionNotificationItem) => void;
  notificationsEnabled?: boolean;
  notificationPermission?: TaskNotificationPermissionStatus;
  scheduledReminderCount?: number;
  onToggleNotifications?: () => void;
  onSendTestNotification?: () => void;
  onMarkRead: (id: string) => void;
  onMarkAllRead: (ids: string[]) => void;
  onOpenDetail: (item: TaskItem) => void;
};

export function TaskInboxSection({
  taskArray,
  themeColors,
  readIds,
  clearedBeforeMs = 0,
  pendingInvitations = [],
  respondingInviteId = null,
  onAcceptInvitation,
  onDeclineInvitation,
  mentionNotifications = [],
  onOpenMention,
  notificationsEnabled = false,
  notificationPermission = "undetermined",
  scheduledReminderCount = 0,
  onToggleNotifications,
  onSendTestNotification,
  onMarkRead,
  onMarkAllRead,
  onOpenDetail,
}: TaskInboxSectionProps) {
  const onBarScroll = useCollapseOnScroll();
  const { tr } = useAppPreferences();
  const { cardSurface, subtleSurface, borderColor, fieldText, mutedText } =
    themeColors;
  const { isMobile, mobileNavClearance } = useResponsiveLayout();
  const [filterKind, setFilterKind] = useState<
    "all" | "invitations" | "overdue" | "comments" | "recent"
  >("all");
  const [smartFocusEnabled, setSmartFocusEnabled] = useState<boolean>(false);
  const [showSuppressedNoise, setShowSuppressedNoise] = useState<boolean>(false);
  const [aiUrgencyResult, setAiUrgencyResult] =
    useState<InboxUrgencyResult | null>(null);
  const [filteringAI, setFilteringAI] = useState<boolean>(false);

  const notifications = useMemo(
    () => buildInboxNotifications(taskArray, readIds, clearedBeforeMs),
    [clearedBeforeMs, readIds, taskArray]
  );

  const alertsFingerprint = useMemo(
    () => buildInboxAlertsFingerprint(notifications),
    [notifications]
  );

  const effectiveUrgencyResult = useMemo<InboxUrgencyResult>(() => {
    if (aiUrgencyResult && aiUrgencyResult.fingerprint === alertsFingerprint) {
      return aiUrgencyResult;
    }
    return scoreInboxAlertsOnDevice(notifications);
  }, [aiUrgencyResult, alertsFingerprint, notifications]);

  const handleRunAIUrgencyFilter = useCallback(async () => {
    setSmartFocusEnabled(true);
    setFilteringAI(true);
    try {
      const result = await rankInboxUrgencyWithAI(notifications);
      setAiUrgencyResult(result);
    } finally {
      setFilteringAI(false);
    }
  }, [notifications]);

  const visibleInvitations =
    filterKind === "all" || filterKind === "invitations"
      ? pendingInvitations
      : [];

  const visibleMentions =
    filterKind === "all" || filterKind === "comments"
      ? mentionNotifications
      : [];

  const filteredItems = useMemo(() => {
    if (filterKind === "invitations") return [];
    const base = notifications.filter((item) =>
      filterKind === "all" ? true : item.kind === filterKind
    );
    if (!smartFocusEnabled) return base;
    return [...base].sort((a, b) => {
      const scoreA = effectiveUrgencyResult.map[a.id]?.urgencyScore ?? 0;
      const scoreB = effectiveUrgencyResult.map[b.id]?.urgencyScore ?? 0;
      if (scoreB !== scoreA) return scoreB - scoreA;
      return b.timestamp - a.timestamp;
    });
  }, [effectiveUrgencyResult.map, filterKind, notifications, smartFocusEnabled]);

  const primaryItems = useMemo(() => {
    if (!smartFocusEnabled) return filteredItems;
    return filteredItems.filter(
      (item) => !effectiveUrgencyResult.map[item.id]?.suppressByDefault
    );
  }, [effectiveUrgencyResult.map, filteredItems, smartFocusEnabled]);

  const suppressedItems = useMemo(() => {
    if (!smartFocusEnabled) return [];
    return filteredItems.filter((item) =>
      Boolean(effectiveUrgencyResult.map[item.id]?.suppressByDefault)
    );
  }, [effectiveUrgencyResult.map, filteredItems, smartFocusEnabled]);

  return (
    <ScrollView
      style={{ flex: 1 }}
      onScroll={onBarScroll}
      scrollEventThrottle={16}
      contentContainerStyle={[
        styles.sectionPageContent,
        isMobile && {
          paddingHorizontal: 14,
          paddingTop: 12,
          paddingBottom: mobileNavClearance,
        },
      ]}
    >
      <View style={styles.sectionCenteredContainer}>
        <View style={styles.projectsPageHeaderRow}>
          {!isMobile ? (
            <NativeText
              style={{ color: fieldText, fontSize: 21, fontWeight: "700" }}
            >
              {tr("Inbox")}
            </NativeText>
          ) : (
            <View />
          )}
          {notifications.length > 0 || mentionNotifications.length > 0 ? (
            <Pressable
              onPress={() => onMarkAllRead(notifications.map((n) => n.id))}
              style={[
                styles.inlineActionChip,
                { borderColor, backgroundColor: cardSurface },
              ]}
            >
              <Ionicons
                name="checkmark-done-outline"
                size={14}
                color={fieldText}
                style={{ marginRight: 5 }}
              />
              <NativeText
                style={{ color: fieldText, fontSize: 12.5, fontWeight: "500" }}
              >
                {tr("Mark all read")}
              </NativeText>
            </Pressable>
          ) : null}
        </View>

        <AnimatedStaggerItem index={0}>
        <View
          style={[
            styles.inboxNotifBanner,
            { backgroundColor: cardSurface, borderColor },
          ]}
        >
          <View style={styles.inboxNotifBannerLeft}>
            <View
              style={[
                styles.inboxItemIcon,
                {
                  backgroundColor:
                    notificationsEnabled && notificationPermission === "granted"
                      ? "rgba(231, 82, 70, 0.14)"
                      : subtleSurface,
                },
              ]}
            >
              <Ionicons
                name={
                  notificationsEnabled && notificationPermission === "granted"
                    ? "notifications"
                    : "notifications-outline"
                }
                size={16}
                color={
                  notificationsEnabled && notificationPermission === "granted"
                    ? "#E75246"
                    : mutedText
                }
              />
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <NativeText
                style={{
                  color: fieldText,
                  fontSize: 13,
                  fontWeight: "600",
                }}
              >
                Device Alerts &amp; Reminders
              </NativeText>
              <NativeText
                style={{
                  color: mutedText,
                  fontSize: 11.5,
                  marginTop: 1,
                }}
              >
                {notificationPermission === "unsupported"
                  ? "Local device notifications are available on iOS & Android."
                  : notificationsEnabled && notificationPermission === "granted"
                  ? `Active · ${scheduledReminderCount} upcoming task ${
                      scheduledReminderCount === 1 ? "reminder" : "reminders"
                    } scheduled`
                  : notificationPermission === "denied"
                  ? "Notifications are blocked in device settings."
                  : "Get notified for due reminders, comments, and Inbox activity."}
              </NativeText>
            </View>
          </View>

          {notificationPermission !== "unsupported" ? (
            <View style={styles.inboxNotifActions}>
              {notificationsEnabled &&
              notificationPermission === "granted" &&
              onSendTestNotification ? (
                <Pressable
                  onPress={onSendTestNotification}
                  style={[
                    styles.inlineActionChip,
                    { borderColor, backgroundColor: subtleSurface },
                  ]}
                >
                  <Ionicons
                    name="paper-plane-outline"
                    size={13}
                    color={fieldText}
                    style={{ marginRight: 5 }}
                  />
                  <NativeText
                    style={{
                      color: fieldText,
                      fontSize: 12,
                      fontWeight: "500",
                    }}
                  >
                    Test
                  </NativeText>
                </Pressable>
              ) : null}

              {onToggleNotifications ? (
                <Pressable
                  onPress={onToggleNotifications}
                  style={[
                    styles.inlineActionChip,
                    {
                      borderColor:
                        notificationsEnabled &&
                        notificationPermission === "granted"
                          ? borderColor
                          : "#E75246",
                      backgroundColor:
                        notificationsEnabled &&
                        notificationPermission === "granted"
                          ? cardSurface
                          : "#E75246",
                    },
                  ]}
                >
                  <NativeText
                    style={{
                      color:
                        notificationsEnabled &&
                        notificationPermission === "granted"
                          ? fieldText
                          : "#FFFFFF",
                      fontSize: 12,
                      fontWeight: "600",
                    }}
                  >
                    {notificationsEnabled && notificationPermission === "granted"
                      ? "Mute"
                      : "Enable"}
                  </NativeText>
                </Pressable>
              ) : null}
            </View>
          ) : null}
        </View>
        </AnimatedStaggerItem>

        <View style={styles.filterPillsRow}>
          <Pressable
            onPress={() => setSmartFocusEnabled((prev) => !prev)}
            style={[
              styles.filterPillBtn,
              {
                flexDirection: "row",
                alignItems: "center",
                borderColor: smartFocusEnabled ? "#10B981" : borderColor,
                backgroundColor: smartFocusEnabled
                  ? "rgba(16, 185, 129, 0.16)"
                  : cardSurface,
              },
            ]}
          >
            <Ionicons
              name={smartFocusEnabled ? "funnel" : "funnel-outline"}
              size={12.5}
              color={smartFocusEnabled ? "#10B981" : mutedText}
              style={{ marginRight: 5 }}
            />
            <NativeText
              style={{
                color: smartFocusEnabled ? "#10B981" : fieldText,
                fontSize: 12.5,
                fontWeight: smartFocusEnabled ? "700" : "500",
              }}
            >
              {smartFocusEnabled ? "Smart focus: On" : "Smart focus"}
            </NativeText>
          </Pressable>

          {notifications.length > 0 ? (
            <Pressable
              disabled={filteringAI}
              onPress={() => void handleRunAIUrgencyFilter()}
              style={[
                styles.filterPillBtn,
                {
                  flexDirection: "row",
                  alignItems: "center",
                  borderColor: "#E75246",
                  backgroundColor: "rgba(231, 82, 70, 0.12)",
                  opacity: filteringAI ? 0.65 : 1,
                },
              ]}
            >
              {filteringAI ? (
                <ActivityIndicator
                  size="small"
                  color="#E75246"
                  style={{ marginRight: 5 }}
                />
              ) : (
                <Ionicons
                  name="sparkles-outline"
                  size={12.5}
                  color="#E75246"
                  style={{ marginRight: 5 }}
                />
              )}
              <NativeText
                style={{
                  color: "#E75246",
                  fontSize: 12.5,
                  fontWeight: "700",
                }}
              >
                {filteringAI ? "Filtering..." : "AI filter"}
              </NativeText>
            </Pressable>
          ) : null}

          {(
            [
              { key: "all", label: "All activity" },
              {
                key: "invitations",
                label:
                  pendingInvitations.length > 0
                    ? `Invitations (${pendingInvitations.length})`
                    : "Invitations",
              },
              { key: "overdue", label: "Overdue" },
              { key: "comments", label: "Comments" },
              { key: "recent", label: "Recent updates" },
            ] as const
          ).map((f) => {
            const active = filterKind === f.key;
            return (
              <Pressable
                key={f.key}
                onPress={() => setFilterKind(f.key)}
                style={[
                  styles.filterPillBtn,
                  {
                    borderColor: active ? "#E75246" : borderColor,
                    backgroundColor: active ? "#E75246" : cardSurface,
                  },
                ]}
              >
                <NativeText
                  style={{
                    color: active ? "#FFFFFF" : fieldText,
                    fontSize: 12.5,
                    fontWeight: active ? "600" : "500",
                  }}
                >
                  {f.label}
                </NativeText>
              </Pressable>
            );
          })}
        </View>

        {smartFocusEnabled ? (
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
              paddingHorizontal: 12,
              paddingVertical: 8,
              borderRadius: 10,
              borderWidth: 1,
              borderColor,
              backgroundColor: subtleSurface,
              marginBottom: 10,
              gap: 8,
            }}
          >
            <Ionicons
              name={
                effectiveUrgencyResult.source === "ai"
                  ? "cloud-done-outline"
                  : "hardware-chip-outline"
              }
              size={14}
              color={
                effectiveUrgencyResult.source === "ai" ? "#E75246" : "#10B981"
              }
            />
            <NativeText
              style={{
                flex: 1,
                color: mutedText,
                fontSize: 11.5,
                lineHeight: 16,
              }}
            >
              {effectiveUrgencyResult.note ||
                `Ranked by urgency (on-device S(t) engine) · ${suppressedItems.length} low-noise ${
                  suppressedItems.length === 1 ? "alert" : "alerts"
                } folded.`}
            </NativeText>
          </View>
        ) : null}

        <View
          style={[
            styles.sectionCard,
            { backgroundColor: cardSurface, borderColor, padding: 0 },
          ]}
        >
          {visibleInvitations.length === 0 &&
          visibleMentions.length === 0 &&
          filteredItems.length === 0 ? (
            <View style={{ padding: 28, alignItems: "center" }}>
              <Ionicons
                name="notifications-off-outline"
                size={28}
                color={mutedText}
                style={{ marginBottom: 8 }}
              />
              <NativeText style={{ color: mutedText, fontSize: 13.5 }}>
                You&apos;re all caught up!
              </NativeText>
            </View>
          ) : (
            <>
              {visibleInvitations.map((invite, idx) => {
                const isBusy = respondingInviteId === invite.id;
                return (
                  <AnimatedStaggerItem key={`inv-${invite.id}`} index={idx + 1}>
                    <View
                      style={[
                        styles.inboxItemRow,
                        {
                          borderBottomColor: borderColor,
                          backgroundColor: "rgba(139, 92, 246, 0.08)",
                          alignItems: "flex-start",
                        },
                      ]}
                    >
                      <View
                        style={[
                          styles.inboxItemIcon,
                          {
                            backgroundColor: "rgba(139, 92, 246, 0.16)",
                            marginTop: 2,
                          },
                        ]}
                      >
                        <Ionicons
                          name="mail-unread-outline"
                          size={16}
                          color="#8B5CF6"
                        />
                      </View>
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <View
                          style={{
                            flexDirection: "row",
                            alignItems: "center",
                            gap: 6,
                          }}
                        >
                          <View
                            style={[
                              styles.unreadBlueDot,
                              { backgroundColor: "#8B5CF6" },
                            ]}
                          />
                          <NativeText
                            numberOfLines={1}
                            style={{
                              flex: 1,
                              color: fieldText,
                              fontSize: 13.5,
                              fontWeight: "700",
                            }}
                          >
                            Project invite: {invite.projectName}
                          </NativeText>
                        </View>
                        <NativeText
                          numberOfLines={2}
                          style={{
                            color: mutedText,
                            fontSize: 12,
                            marginTop: 2,
                          }}
                        >
                          {invite.ownerName} ({invite.ownerEmail}) invited you
                          as {invite.role}
                        </NativeText>

                        <View
                          style={{
                            flexDirection: "row",
                            alignItems: "center",
                            gap: 8,
                            marginTop: 10,
                          }}
                        >
                          <Pressable
                            disabled={isBusy}
                            onPress={() => onAcceptInvitation?.(invite)}
                            style={[
                              styles.inlineActionChip,
                              {
                                borderColor: "#E75246",
                                backgroundColor: "#E75246",
                                opacity: isBusy ? 0.6 : 1,
                              },
                            ]}
                          >
                            <Ionicons
                              name="checkmark"
                              size={13}
                              color="#FFFFFF"
                              style={{ marginRight: 4 }}
                            />
                            <NativeText
                              style={{
                                color: "#FFFFFF",
                                fontSize: 12,
                                fontWeight: "600",
                              }}
                            >
                              {isBusy ? "Joining..." : "Accept"}
                            </NativeText>
                          </Pressable>

                          <Pressable
                            disabled={isBusy}
                            onPress={() => onDeclineInvitation?.(invite)}
                            style={[
                              styles.inlineActionChip,
                              {
                                borderColor,
                                backgroundColor: cardSurface,
                                opacity: isBusy ? 0.6 : 1,
                              },
                            ]}
                          >
                            <NativeText
                              style={{
                                color: fieldText,
                                fontSize: 12,
                                fontWeight: "500",
                              }}
                            >
                              Decline
                            </NativeText>
                          </Pressable>
                        </View>
                      </View>
                      <NativeText style={{ color: mutedText, fontSize: 11 }}>
                        {invite.createdAt
                          ? formatDateToDDMMYYYY(new Date(invite.createdAt))
                          : ""}
                      </NativeText>
                    </View>
                  </AnimatedStaggerItem>
                );
              })}

              {visibleMentions.map((mention, idx) => (
                <AnimatedStaggerItem
                  key={`mnt-${mention.id}`}
                  index={visibleInvitations.length + idx + 1}
                >
                  <Pressable
                    onPress={() => onOpenMention?.(mention)}
                    style={({ pressed }) => [
                      styles.inboxItemRow,
                      {
                        borderBottomColor: borderColor,
                        backgroundColor: pressed
                          ? subtleSurface
                          : "rgba(245, 158, 11, 0.08)",
                      },
                    ]}
                  >
                    <View
                      style={[
                        styles.inboxItemIcon,
                        { backgroundColor: "rgba(245, 158, 11, 0.16)" },
                      ]}
                    >
                      <Ionicons name="at-outline" size={16} color="#F59E0B" />
                    </View>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <View
                        style={{
                          flexDirection: "row",
                          alignItems: "center",
                          gap: 6,
                        }}
                      >
                        <View
                          style={[
                            styles.unreadBlueDot,
                            { backgroundColor: "#F59E0B" },
                          ]}
                        />
                        <NativeText
                          numberOfLines={1}
                          style={{
                            flex: 1,
                            color: fieldText,
                            fontSize: 13.5,
                            fontWeight: "700",
                          }}
                        >
                          {mention.senderName} mentioned you in{" "}
                          {mention.taskTitle}
                        </NativeText>
                      </View>
                      <NativeText
                        numberOfLines={2}
                        style={{
                          color: mutedText,
                          fontSize: 12,
                          marginTop: 2,
                        }}
                      >
                        {mention.commentText}
                      </NativeText>
                    </View>
                    <NativeText style={{ color: mutedText, fontSize: 11 }}>
                      {mention.createdAt
                        ? formatDateToDDMMYYYY(new Date(mention.createdAt))
                        : ""}
                    </NativeText>
                  </Pressable>
                </AnimatedStaggerItem>
              ))}

              {primaryItems.slice(0, 25).map((item, idx) => {
                const urgency = effectiveUrgencyResult.map[item.id];
                const tierStyle = urgency
                  ? getInboxTierStyle(urgency.tier)
                  : null;
                return (
              <AnimatedStaggerItem
                key={item.id}
                index={
                  visibleInvitations.length + visibleMentions.length + idx + 1
                }
              >
              <Pressable
                onPress={() => {
                  onMarkRead(item.id);
                  onOpenDetail(item.task);
                }}
                style={({ pressed }) => [
                  styles.inboxItemRow,
                  {
                    borderBottomColor: borderColor,
                    backgroundColor: pressed
                      ? subtleSurface
                      : "rgba(231, 82, 70, 0.06)",
                  },
                ]}
              >
                <View
                  style={[
                    styles.inboxItemIcon,
                    { backgroundColor: subtleSurface },
                  ]}
                >
                  <Ionicons
                    name={item.iconName}
                    size={16}
                    color={item.badgeColor}
                  />
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <View
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      gap: 6,
                    }}
                  >
                    <View style={styles.unreadBlueDot} />
                    <NativeText
                      numberOfLines={1}
                      style={{
                        flex: 1,
                        color: fieldText,
                        fontSize: 13.5,
                        fontWeight: "700",
                      }}
                    >
                      {item.title}
                    </NativeText>
                    {smartFocusEnabled && urgency && tierStyle ? (
                      <View
                        style={{
                          paddingHorizontal: 6,
                          paddingVertical: 2,
                          borderRadius: 5,
                          backgroundColor: tierStyle.bg,
                        }}
                      >
                        <NativeText
                          style={{
                            color: tierStyle.text,
                            fontSize: 10,
                            fontWeight: "800",
                          }}
                        >
                          {urgency.tier} · {urgency.urgencyScore.toFixed(2)}
                        </NativeText>
                      </View>
                    ) : null}
                  </View>
                  <NativeText
                    numberOfLines={2}
                    style={{
                      color: mutedText,
                      fontSize: 12,
                      marginTop: 2,
                    }}
                  >
                    {item.subtitle}
                  </NativeText>
                  {smartFocusEnabled && urgency?.reason ? (
                    <NativeText
                      numberOfLines={1}
                      style={{
                        color: tierStyle?.text || mutedText,
                        fontSize: 11,
                        fontWeight: "600",
                        marginTop: 3,
                      }}
                    >
                      {urgency.reason}
                    </NativeText>
                  ) : null}
                </View>
                <NativeText style={{ color: mutedText, fontSize: 11 }}>
                  {item.timestamp
                    ? formatDateToDDMMYYYY(new Date(item.timestamp))
                    : ""}
                </NativeText>
              </Pressable>
              </AnimatedStaggerItem>
                );
              })}

              {smartFocusEnabled && suppressedItems.length > 0 ? (
                <View style={{ borderTopWidth: 1, borderTopColor: borderColor }}>
                  <Pressable
                    onPress={() => setShowSuppressedNoise((prev) => !prev)}
                    style={({ pressed }) => [
                      styles.inboxItemRow,
                      {
                        borderBottomColor: showSuppressedNoise
                          ? borderColor
                          : "transparent",
                        backgroundColor: pressed
                          ? subtleSurface
                          : "transparent",
                        paddingVertical: 11,
                      },
                    ]}
                  >
                    <Ionicons
                      name={
                        showSuppressedNoise
                          ? "chevron-down-outline"
                          : "eye-off-outline"
                      }
                      size={15}
                      color={mutedText}
                      style={{ marginRight: 8 }}
                    />
                    <NativeText
                      style={{
                        flex: 1,
                        color: mutedText,
                        fontSize: 12.5,
                        fontWeight: "600",
                      }}
                    >
                      {showSuppressedNoise
                        ? `Hide ${suppressedItems.length} low-noise ${
                            suppressedItems.length === 1 ? "update" : "updates"
                          }`
                        : `${suppressedItems.length} low-noise ${
                            suppressedItems.length === 1 ? "update" : "updates"
                          } suppressed — tap to view`}
                    </NativeText>
                  </Pressable>

                  {showSuppressedNoise
                    ? suppressedItems.slice(0, 15).map((item) => {
                        const urgency = effectiveUrgencyResult.map[item.id];
                        return (
                          <Pressable
                            key={`sup-${item.id}`}
                            onPress={() => {
                              onMarkRead(item.id);
                              onOpenDetail(item.task);
                            }}
                            style={({ pressed }) => [
                              styles.inboxItemRow,
                              {
                                borderBottomColor: borderColor,
                                opacity: 0.75,
                                backgroundColor: pressed
                                  ? subtleSurface
                                  : "transparent",
                              },
                            ]}
                          >
                            <View
                              style={[
                                styles.inboxItemIcon,
                                { backgroundColor: subtleSurface },
                              ]}
                            >
                              <Ionicons
                                name={item.iconName}
                                size={15}
                                color={mutedText}
                              />
                            </View>
                            <View style={{ flex: 1, minWidth: 0 }}>
                              <NativeText
                                numberOfLines={1}
                                style={{
                                  color: fieldText,
                                  fontSize: 13,
                                  fontWeight: "600",
                                }}
                              >
                                {item.title}
                              </NativeText>
                              <NativeText
                                numberOfLines={1}
                                style={{
                                  color: mutedText,
                                  fontSize: 11.5,
                                  marginTop: 2,
                                }}
                              >
                                {urgency?.reason || item.subtitle}
                              </NativeText>
                            </View>
                            <NativeText
                              style={{ color: mutedText, fontSize: 11 }}
                            >
                              {item.timestamp
                                ? formatDateToDDMMYYYY(new Date(item.timestamp))
                                : ""}
                            </NativeText>
                          </Pressable>
                        );
                      })
                    : null}
                </View>
              ) : null}
            </>
          )}
        </View>
      </View>
    </ScrollView>
  );
}

/* ============================================================================
 * 7. TaskProjectsSection ("Projects" Directory View — Matching Image 2)
 * ========================================================================== */

export type TaskProjectsSectionProps = {
  projects: WorkspaceProjectEntry[];
  projectSettings: ProjectSettingsState;
  themeColors: TaskThemeColors;
  onSelectProject: (projectId: string) => void;
  onOpenCreateProject: () => void;
};

export function TaskProjectsSection({
  projects,
  projectSettings,
  themeColors,
  onSelectProject,
  onOpenCreateProject,
}: TaskProjectsSectionProps) {
  const onBarScroll = useCollapseOnScroll();
  const { tr } = useAppPreferences();
  const { width: windowWidth, isMobile, mobileWithControlsClearance } =
    useResponsiveLayout();
  const { isDarkmode, cardSurface, subtleSurface, borderColor, fieldText, mutedText } =
    themeColors;
  const owner = getSignedInIdentity();

  const [findQuery, setFindQuery] = useState<string>("");
  const [ownerFilter, setOwnerFilter] = useState<"all" | "me">("all");
  const [memberFilter, setMemberFilter] = useState<"all" | "shared">("all");
  const [openFilterMenu, setOpenFilterMenu] = useState<{
    kind: "owner" | "members";
    rect: AnchorRect;
  } | null>(null);

  const filterRefs = useRef<
    Record<string, React.ComponentRef<typeof View> | null>
  >({});

  const openFilterPopover = useCallback(
    (kind: "owner" | "members") => {
      if (openFilterMenu?.kind === kind) {
        setOpenFilterMenu(null);
        return;
      }
      const node = filterRefs.current[kind];
      if (node && typeof node.measureInWindow === "function") {
        node.measureInWindow(
          (x: number, y: number, width: number, height: number) => {
            setOpenFilterMenu({
              kind,
              rect:
                width > 0 || height > 0
                  ? { x, y, width, height }
                  : { x: 24, y: 180, width: 100, height: 32 },
            });
          }
        );
      } else {
        setOpenFilterMenu({
          kind,
          rect: { x: 24, y: 180, width: 100, height: 32 },
        });
      }
    },
    [openFilterMenu?.kind]
  );

  const filteredProjects = useMemo(() => {
    const q = findQuery.trim().toLowerCase();
    return projects.filter((p) => {
      if (q && !p.name.toLowerCase().includes(q)) return false;
      if (memberFilter === "shared" && p.memberCount <= 1) return false;
      return true;
    });
  }, [findQuery, memberFilter, projects]);

  return (
    <ScrollView
      style={{ flex: 1 }}
      onScroll={onBarScroll}
      scrollEventThrottle={16}
      contentContainerStyle={[
        styles.sectionPageContent,
        isMobile && {
          paddingHorizontal: 14,
          paddingTop: 12,
          paddingBottom: mobileWithControlsClearance,
        },
      ]}
    >
      <View style={styles.projectsWideContainer}>
        {/* Header Row: Projects + Create project */}
        {!isMobile ? (
          <View style={styles.projectsPageHeaderRow}>
            <NativeText
              style={{ color: fieldText, fontSize: 21, fontWeight: "700" }}
            >
              {tr("Projects")}
            </NativeText>
            <Pressable
              onPress={onOpenCreateProject}
              style={({ pressed }) => [
                styles.projectsCreateBtn,
                {
                  borderColor,
                  backgroundColor: pressed ? subtleSurface : cardSurface,
                },
              ]}
            >
              <NativeText
                style={{ color: fieldText, fontSize: 12.5, fontWeight: "600" }}
              >
                {tr("Create project")}
              </NativeText>
            </Pressable>
          </View>
        ) : null}

        {/* Search Input: "Find a project" */}
        <View
          style={[
            styles.projectsSearchInputWrap,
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
            value={findQuery}
            onChangeText={setFindQuery}
            placeholder={tr("Find a project")}
            placeholderTextColor={mutedText}
            style={[
              styles.projectsSearchInput,
              { color: fieldText },
              Platform.OS === "web" ? ({ outlineStyle: "none" } as any) : null,
            ]}
          />
          {findQuery ? (
            <Pressable onPress={() => setFindQuery("")}>
              <Ionicons name="close-circle" size={16} color={mutedText} />
            </Pressable>
          ) : null}
        </View>

        {/* Filter Pills: Owner ⌄ | Members ⌄ */}
        <View style={styles.filterPillsRow}>
          <View
            ref={(node) => {
              filterRefs.current.owner = node;
            }}
            collapsable={false}
          >
            <Pressable
              onPress={() => openFilterPopover("owner")}
              style={[
                styles.projectsFilterChip,
                {
                  borderColor: ownerFilter !== "all" ? "#E75246" : borderColor,
                  backgroundColor: cardSurface,
                },
              ]}
            >
              <NativeText
                style={{
                  color: ownerFilter !== "all" ? "#E75246" : fieldText,
                  fontSize: 12.5,
                  fontWeight: "500",
                  marginRight: 4,
                }}
              >
                {ownerFilter === "me" ? `Owner: ${owner.name}` : "Owner"}
              </NativeText>
              <Ionicons name="chevron-down" size={13} color={mutedText} />
            </Pressable>
          </View>

          <View
            ref={(node) => {
              filterRefs.current.members = node;
            }}
            collapsable={false}
          >
            <Pressable
              onPress={() => openFilterPopover("members")}
              style={[
                styles.projectsFilterChip,
                {
                  borderColor: memberFilter !== "all" ? "#E75246" : borderColor,
                  backgroundColor: cardSurface,
                },
              ]}
            >
              <NativeText
                style={{
                  color: memberFilter !== "all" ? "#E75246" : fieldText,
                  fontSize: 12.5,
                  fontWeight: "500",
                  marginRight: 4,
                }}
              >
                {memberFilter === "shared" ? "Members: shared" : "Members"}
              </NativeText>
              <Ionicons name="chevron-down" size={13} color={mutedText} />
            </Pressable>
          </View>

          {ownerFilter !== "all" || memberFilter !== "all" ? (
            <Pressable
              onPress={() => {
                setOwnerFilter("all");
                setMemberFilter("all");
              }}
              style={{ justifyContent: "center", paddingHorizontal: 6 }}
            >
              <NativeText
                style={{ color: "#E75246", fontSize: 12, fontWeight: "600" }}
              >
                Clear filters
              </NativeText>
            </Pressable>
          ) : null}
        </View>

        {/* Projects List: Stacked Mobile Cards (< 768px) or 3-Column Desktop Table */}
        {isMobile ? (
          <View style={{ gap: 10 }}>
            {filteredProjects.length === 0 ? (
              <View
                style={[
                  styles.projectsTableCard,
                  {
                    backgroundColor: cardSurface,
                    borderColor,
                    padding: 26,
                    alignItems: "center",
                  },
                ]}
              >
                <NativeText style={{ color: mutedText, fontSize: 13 }}>
                  No projects match your filter.
                </NativeText>
              </View>
            ) : (
              filteredProjects.map((proj) => (
                <Pressable
                  key={`mob-p-${proj.id}`}
                  onPress={() => onSelectProject(proj.id)}
                  style={({ pressed }) => [
                    styles.mobileProjectCard,
                    {
                      backgroundColor: pressed ? subtleSurface : cardSurface,
                      borderColor,
                    },
                  ]}
                >
                  <View
                    style={[
                      styles.projectsRowIcon,
                      {
                        width: 36,
                        height: 36,
                        borderRadius: 9,
                        backgroundColor: proj.iconColor || "#89A8F6",
                      },
                    ]}
                  >
                    <Ionicons name="list" size={17} color="#152238" />
                  </View>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <NativeText
                      numberOfLines={1}
                      style={{
                        color: fieldText,
                        fontSize: 15,
                        fontWeight: "600",
                      }}
                    >
                      {proj.name}
                    </NativeText>
                    <View
                      style={{
                        flexDirection: "row",
                        alignItems: "center",
                        marginTop: 4,
                        gap: 8,
                      }}
                    >
                      <NativeText
                        style={{
                          color: "#2E9E5B",
                          fontSize: 12,
                          fontWeight: "500",
                        }}
                      >
                        Joined
                      </NativeText>
                      <NativeText style={{ color: mutedText, fontSize: 11.5 }}>
                        · {formatShortUpdatedLabel(proj.updatedDate)}
                      </NativeText>
                    </View>
                  </View>
                  <View
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      gap: 8,
                    }}
                  >
                    <View style={{ flexDirection: "row", alignItems: "center" }}>
                      <View
                        style={[
                          styles.projAvatarCircle,
                          {
                            backgroundColor: "#F5B4F3",
                            borderColor: cardSurface,
                            zIndex: 2,
                          },
                        ]}
                      >
                        <NativeText
                          style={{
                            color: "#1F2937",
                            fontSize: 10,
                            fontWeight: "700",
                          }}
                        >
                          {owner.initials}
                        </NativeText>
                      </View>
                      {projectSettings.members.slice(0, 1).map((m) => (
                        <View
                          key={`mp-av-${m.id}`}
                          style={[
                            styles.projAvatarCircle,
                            {
                              marginLeft: -7,
                              backgroundColor: m.avatarColor || "#93C5FD",
                              borderColor: cardSurface,
                              zIndex: 1,
                            },
                          ]}
                        >
                          <NativeText
                            style={{
                              color: "#1F2937",
                              fontSize: 9.5,
                              fontWeight: "700",
                            }}
                          >
                            {getUserInitials(m.name, m.email)}
                          </NativeText>
                        </View>
                      ))}
                    </View>
                    <Ionicons
                      name="chevron-forward"
                      size={16}
                      color={mutedText}
                    />
                  </View>
                </Pressable>
              ))
            )}
          </View>
        ) : (
          <View
            style={[
              styles.projectsTableCard,
              { backgroundColor: cardSurface, borderColor },
            ]}
          >
            <View
              style={[
                styles.projectsTableHeaderRow,
                { borderBottomColor: borderColor },
              ]}
            >
              <NativeText
                style={[styles.projectsColName, { color: mutedText }]}
              >
                {tr("Name")}
              </NativeText>
              <NativeText
                style={[styles.projectsColMembers, { color: mutedText }]}
              >
                {tr("Members")}
              </NativeText>
              <NativeText
                style={[styles.projectsColModified, { color: mutedText }]}
              >
                {tr("Last modified")}
              </NativeText>
            </View>

            {filteredProjects.length === 0 ? (
              <View style={{ padding: 26, alignItems: "center" }}>
                <NativeText style={{ color: mutedText, fontSize: 13 }}>
                  No projects match your filter.
                </NativeText>
              </View>
            ) : (
              filteredProjects.map((proj) => {
                return (
                  <Pressable
                    key={`tbl-p-${proj.id}`}
                    onPress={() => onSelectProject(proj.id)}
                    style={({ pressed }) => [
                      styles.projectsTableRow,
                      {
                        borderBottomColor: borderColor,
                        backgroundColor: pressed ? subtleSurface : "transparent",
                      },
                    ]}
                  >
                    {/* Name + Joined */}
                    <View style={styles.projectsNameCell}>
                      <View
                        style={[
                          styles.projectsRowIcon,
                          { backgroundColor: proj.iconColor || "#89A8F6" },
                        ]}
                      >
                        <Ionicons name="list" size={14} color="#152238" />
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
                          {proj.name}
                        </NativeText>
                        <NativeText
                          style={{
                            color: "#2E9E5B",
                            fontSize: 11.5,
                            fontWeight: "500",
                          }}
                        >
                          Joined
                        </NativeText>
                      </View>
                    </View>

                    {/* Members Avatars */}
                    <View style={styles.projectsMembersCell}>
                      <View
                        style={[
                          styles.projAvatarCircle,
                          {
                            backgroundColor: "#F5B4F3",
                            borderColor: cardSurface,
                            zIndex: 3,
                          },
                        ]}
                      >
                        <NativeText
                          style={{
                            color: "#1F2937",
                            fontSize: 10,
                            fontWeight: "700",
                          }}
                        >
                          {owner.initials}
                        </NativeText>
                      </View>
                      {projectSettings.members.slice(0, 1).map((m) => (
                        <View
                          key={`p-av-${m.id}`}
                          style={[
                            styles.projAvatarCircle,
                            {
                              marginLeft: -7,
                              backgroundColor: m.avatarColor || "#93C5FD",
                              borderColor: cardSurface,
                              zIndex: 2,
                            },
                          ]}
                        >
                          <NativeText
                            style={{
                              color: "#1F2937",
                              fontSize: 9.5,
                              fontWeight: "700",
                            }}
                          >
                            {getUserInitials(m.name, m.email)}
                          </NativeText>
                        </View>
                      ))}
                      <View
                        style={[
                          styles.projAvatarCircle,
                          {
                            marginLeft: -7,
                            backgroundColor: isDarkmode ? "#2D323E" : "#ECEEF2",
                            borderColor: cardSurface,
                            zIndex: 1,
                          },
                        ]}
                      >
                        <Ionicons
                          name="ellipsis-horizontal"
                          size={11}
                          color={mutedText}
                        />
                      </View>
                    </View>

                    {/* Last modified */}
                    <View style={styles.projectsModifiedCell}>
                      <NativeText style={{ color: mutedText, fontSize: 12 }}>
                        {formatShortUpdatedLabel(proj.updatedDate)}
                      </NativeText>
                    </View>
                  </Pressable>
                );
              })
            )}
          </View>
        )}
      </View>

      {/* Anchored Filter Dropdown Modal */}
      {openFilterMenu ? (
        <Modal
          transparent
          statusBarTranslucent
          visible
          animationType="fade"
          onRequestClose={() => setOpenFilterMenu(null)}
        >
          <View style={styles.modalOverlayRoot}>
            <Pressable
              accessibilityLabel="Close filter dropdown"
              onPress={() => setOpenFilterMenu(null)}
              style={styles.modalDismissLayer}
            />
            <View
              style={[
                styles.floatingMenuCard,
                {
                  top: openFilterMenu.rect.y + openFilterMenu.rect.height + 4,
                  left: Math.max(
                    12,
                    Math.min(openFilterMenu.rect.x, windowWidth - 192)
                  ),
                  width: 180,
                  backgroundColor: cardSurface,
                  borderColor,
                },
              ]}
            >
              {openFilterMenu.kind === "owner" ? (
                <>
                  <Pressable
                    onPress={() => {
                      setOwnerFilter("all");
                      setOpenFilterMenu(null);
                    }}
                    style={styles.floatingMenuRow}
                  >
                    <NativeText
                      style={{
                        flex: 1,
                        color: ownerFilter === "all" ? "#E75246" : fieldText,
                        fontSize: 12.5,
                      }}
                    >
                      All owners
                    </NativeText>
                    {ownerFilter === "all" ? (
                      <Ionicons name="checkmark" size={14} color="#E75246" />
                    ) : null}
                  </Pressable>
                  <Pressable
                    onPress={() => {
                      setOwnerFilter("me");
                      setOpenFilterMenu(null);
                    }}
                    style={styles.floatingMenuRow}
                  >
                    <NativeText
                      style={{
                        flex: 1,
                        color: ownerFilter === "me" ? "#E75246" : fieldText,
                        fontSize: 12.5,
                      }}
                    >
                      Owned by me
                    </NativeText>
                    {ownerFilter === "me" ? (
                      <Ionicons name="checkmark" size={14} color="#E75246" />
                    ) : null}
                  </Pressable>
                </>
              ) : openFilterMenu.kind === "members" ? (
                <>
                  <Pressable
                    onPress={() => {
                      setMemberFilter("all");
                      setOpenFilterMenu(null);
                    }}
                    style={styles.floatingMenuRow}
                  >
                    <NativeText
                      style={{
                        flex: 1,
                        color: memberFilter === "all" ? "#E75246" : fieldText,
                        fontSize: 12.5,
                      }}
                    >
                      Any members
                    </NativeText>
                    {memberFilter === "all" ? (
                      <Ionicons name="checkmark" size={14} color="#E75246" />
                    ) : null}
                  </Pressable>
                  <Pressable
                    onPress={() => {
                      setMemberFilter("shared");
                      setOpenFilterMenu(null);
                    }}
                    style={styles.floatingMenuRow}
                  >
                    <NativeText
                      style={{
                        flex: 1,
                        color:
                          memberFilter === "shared" ? "#E75246" : fieldText,
                        fontSize: 12.5,
                      }}
                    >
                      Shared (2+ members)
                    </NativeText>
                    {memberFilter === "shared" ? (
                      <Ionicons name="checkmark" size={14} color="#E75246" />
                    ) : null}
                  </Pressable>
                </>
              ) : null}
            </View>
          </View>
        </Modal>
      ) : null}
    </ScrollView>
  );
}

/* ============================================================================
 * 8. TaskMobileTopHeader (Compact Single-Row Mobile Header < 768px)
 * ========================================================================== */

export type TaskMobileTopHeaderProps = {
  navSection: WorkspaceNavSection;
  activeProjectId: string;
  projectName: string;
  projects: WorkspaceProjectEntry[];
  taskCount: number;
  isDarkmode: boolean;
  themeColors: TaskThemeColors;
  onToggleTheme: () => void;
  onSelectProject: (projectId: string) => void;
  onOpenCreateProject: () => void;
  onRenameProject: (nextName: string) => void;
  onOpenShareModal: () => void;
  onLogoutModule: () => void;
};

export function TaskMobileTopHeader({
  navSection,
  activeProjectId,
  projectName,
  projects,
  taskCount,
  isDarkmode,
  themeColors,
  onToggleTheme,
  onSelectProject,
  onOpenCreateProject,
  onRenameProject,
  onOpenShareModal,
  onLogoutModule,
}: TaskMobileTopHeaderProps) {
  const { cardSurface, subtleSurface, borderColor, fieldText, mutedText } =
    themeColors;
  const [showOptionsSheet, setShowOptionsSheet] = useState<boolean>(false);
  const [showProjectSheet, setShowProjectSheet] = useState<boolean>(false);
  const [isEditingName, setIsEditingName] = useState<boolean>(false);
  const [nameDraft, setNameDraft] = useState<string>(projectName);
  const renameTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const nameInputRef = useRef<any>(null);

  useEffect(() => {
    return () => {
      if (renameTimerRef.current) clearTimeout(renameTimerRef.current);
    };
  }, []);

  const commitRename = useCallback(() => {
    const trimmed = nameDraft.trim() || "Personal to-dos";
    setIsEditingName(false);
    if (trimmed !== projectName) {
      onRenameProject(trimmed);
    }
  }, [nameDraft, onRenameProject, projectName]);

  const startMobileRename = useCallback(() => {
    setShowOptionsSheet(false);
    setNameDraft(projectName);
    if (renameTimerRef.current) clearTimeout(renameTimerRef.current);
    renameTimerRef.current = setTimeout(() => {
      setIsEditingName(true);
      setTimeout(() => {
        nameInputRef.current?.focus?.();
      }, 40);
    }, 80);
  }, [projectName]);

  const headerTitle =
    navSection === "project_detail"
      ? projectName || "Personal to-dos"
      : navSection === "my_tasks"
      ? "My tasks"
      : navSection === "home"
      ? "Home"
      : navSection === "inbox"
      ? "Inbox"
      : "Projects";

  const pillSurface = isDarkmode
    ? "rgba(255, 255, 255, 0.07)"
    : "rgba(15, 23, 42, 0.05)";

  return (
    <View
      style={[
        styles.mobileTopHeader,
        {
          backgroundColor: themeColors.pageBackground,
          borderBottomColor: isDarkmode
            ? "rgba(255, 255, 255, 0.08)"
            : borderColor,
        },
      ]}
    >
      {/* Consistent module switcher chip (same on every module) */}
      <ModuleSwitcher current="tasks" style={{ alignSelf: "center" }} />

      {/* Left: Section / Project Title */}
      <View style={styles.mobileHeaderTitleArea}>
        {navSection === "project_detail" && isEditingName ? (
          <NativeTextInput
            ref={nameInputRef}
            autoFocus
            selectTextOnFocus
            value={nameDraft}
            onChangeText={setNameDraft}
            onBlur={commitRename}
            onSubmitEditing={commitRename}
            maxLength={60}
            style={[
              styles.mobileRenameInput,
              {
                color: fieldText,
                backgroundColor: cardSurface,
                borderColor: "#E75246",
              },
              Platform.OS === "web" ? ({ outlineStyle: "none" } as any) : null,
            ]}
          />
        ) : navSection === "project_detail" ? (
          <Pressable
            accessibilityLabel="Switch project"
            onPress={() => setShowProjectSheet(true)}
            hitSlop={6}
            style={({ pressed }) => [
              styles.mobileProjectTitleBtn,
              pressed && { opacity: 0.75 },
            ]}
          >
            <NativeText
              numberOfLines={1}
              style={[styles.mobileHeaderTitleText, { color: fieldText }]}
            >
              {headerTitle}
            </NativeText>
            <Ionicons
              name="chevron-down"
              size={16}
              color={mutedText}
              style={{ marginLeft: 5, marginTop: 2 }}
            />
          </Pressable>
        ) : (
          <View style={styles.mobileProjectTitleBtn}>
            <NativeText
              numberOfLines={1}
              style={[styles.mobileHeaderTitleText, { color: fieldText }]}
            >
              {headerTitle}
            </NativeText>
            {navSection === "my_tasks" ? (
              <NativeText
                style={{
                  color: mutedText,
                  fontSize: 13,
                  fontWeight: "500",
                  marginLeft: 7,
                  marginTop: 2,
                }}
              >
                {taskCount}
              </NativeText>
            ) : null}
          </View>
        )}
      </View>

      {/* Right: Compact More Options Button (Theme toggle lives inside 3-dots sheet) */}
      <Pressable
        accessibilityLabel="More options"
        onPress={() => setShowOptionsSheet(true)}
        hitSlop={4}
        style={({ pressed }) => [
          styles.mobileHeaderActionPill,
          {
            backgroundColor: pillSurface,
            borderColor: isDarkmode
              ? "rgba(255, 255, 255, 0.14)"
              : borderColor,
            opacity: pressed ? 0.65 : 1,
          },
        ]}
      >
        <Ionicons name="ellipsis-horizontal" size={18} color={fieldText} />
      </Pressable>

      {/* Native Project Switcher Bottom Sheet */}
      {showProjectSheet ? (
        <Modal
          transparent
          statusBarTranslucent
          visible
          animationType="slide"
          onRequestClose={() => setShowProjectSheet(false)}
        >
          <View style={styles.mobileSheetRoot}>
            <Pressable
              accessibilityLabel="Close project switcher"
              onPress={() => setShowProjectSheet(false)}
              style={styles.mobileSheetBackdrop}
            />
            <View
              style={[
                styles.mobileSheetCard,
                {
                  backgroundColor: cardSurface,
                  borderColor,
                },
              ]}
            >
              <View style={styles.mobileSheetHandle} />
              <View style={styles.mobileSheetTitleRow}>
                <NativeText
                  style={{ color: fieldText, fontSize: 16, fontWeight: "700" }}
                >
                  Projects
                </NativeText>
                <Pressable
                  onPress={() => {
                    setShowProjectSheet(false);
                    onOpenCreateProject();
                  }}
                  style={[
                    styles.inlineActionChip,
                    { borderColor, backgroundColor: subtleSurface },
                  ]}
                >
                  <Ionicons
                    name="add"
                    size={15}
                    color={fieldText}
                    style={{ marginRight: 3 }}
                  />
                  <NativeText
                    style={{
                      color: fieldText,
                      fontSize: 12.5,
                      fontWeight: "600",
                    }}
                  >
                    New
                  </NativeText>
                </Pressable>
              </View>
              <ScrollView style={{ maxHeight: 320 }}>
                {projects.map((proj) => {
                  const isActive = proj.id === activeProjectId;
                  return (
                    <Pressable
                      key={`mob-sw-${proj.id}`}
                      onPress={() => {
                        setShowProjectSheet(false);
                        onSelectProject(proj.id);
                      }}
                      style={({ pressed }) => [
                        styles.mobileSheetRow,
                        (pressed || isActive) && {
                          backgroundColor: subtleSurface,
                        },
                      ]}
                    >
                      <View
                        style={[
                          styles.sidebarProjectIcon,
                          {
                            width: 26,
                            height: 26,
                            borderRadius: 6,
                            backgroundColor: proj.iconColor || "#89A8F6",
                          },
                        ]}
                      >
                        <Ionicons name="list" size={13} color="#152238" />
                      </View>
                      <NativeText
                        numberOfLines={1}
                        style={{
                          flex: 1,
                          color: fieldText,
                          fontSize: 14.5,
                          fontWeight: isActive ? "700" : "500",
                        }}
                      >
                        {proj.name}
                      </NativeText>
                      {isActive ? (
                        <Ionicons name="checkmark" size={18} color="#E75246" />
                      ) : null}
                    </Pressable>
                  );
                })}
              </ScrollView>
            </View>
          </View>
        </Modal>
      ) : null}

      {/* Native Options Bottom Sheet ("...") */}
      {showOptionsSheet ? (
        <Modal
          transparent
          statusBarTranslucent
          visible
          animationType="slide"
          onRequestClose={() => setShowOptionsSheet(false)}
        >
          <View style={styles.mobileSheetRoot}>
            <Pressable
              accessibilityLabel="Close options menu"
              onPress={() => setShowOptionsSheet(false)}
              style={styles.mobileSheetBackdrop}
            />
            <View
              style={[
                styles.mobileSheetCard,
                {
                  backgroundColor: cardSurface,
                  borderColor,
                },
              ]}
            >
              <View style={styles.mobileSheetHandle} />
              <NativeText
                style={{
                  color: mutedText,
                  fontSize: 12,
                  fontWeight: "600",
                  paddingHorizontal: 16,
                  paddingBottom: 8,
                }}
              >
                {headerTitle}
              </NativeText>

              {navSection === "project_detail" ? (
                <>
                  <Pressable
                    onPress={startMobileRename}
                    style={({ pressed }) => [
                      styles.mobileSheetRow,
                      pressed && { backgroundColor: subtleSurface },
                    ]}
                  >
                    <Ionicons
                      name="pencil-outline"
                      size={18}
                      color={fieldText}
                      style={{ marginRight: 12 }}
                    />
                    <NativeText
                      style={{
                        color: fieldText,
                        fontSize: 15,
                        fontWeight: "500",
                      }}
                    >
                      Rename project
                    </NativeText>
                  </Pressable>

                  <Pressable
                    onPress={() => {
                      setShowOptionsSheet(false);
                      onOpenShareModal();
                    }}
                    style={({ pressed }) => [
                      styles.mobileSheetRow,
                      pressed && { backgroundColor: subtleSurface },
                    ]}
                  >
                    <Ionicons
                      name="people-outline"
                      size={18}
                      color={fieldText}
                      style={{ marginRight: 12 }}
                    />
                    <NativeText
                      style={{
                        color: fieldText,
                        fontSize: 15,
                        fontWeight: "500",
                      }}
                    >
                      Share & access settings
                    </NativeText>
                  </Pressable>

                  <Pressable
                    onPress={() => {
                      setShowOptionsSheet(false);
                      setShowProjectSheet(true);
                    }}
                    style={({ pressed }) => [
                      styles.mobileSheetRow,
                      pressed && { backgroundColor: subtleSurface },
                    ]}
                  >
                    <Ionicons
                      name="layers-outline"
                      size={18}
                      color={fieldText}
                      style={{ marginRight: 12 }}
                    />
                    <NativeText
                      style={{
                        color: fieldText,
                        fontSize: 15,
                        fontWeight: "500",
                      }}
                    >
                      Switch project
                    </NativeText>
                  </Pressable>
                </>
              ) : null}

              <Pressable
                onPress={() => {
                  setShowOptionsSheet(false);
                  onOpenCreateProject();
                }}
                style={({ pressed }) => [
                  styles.mobileSheetRow,
                  pressed && { backgroundColor: subtleSurface },
                ]}
              >
                <Ionicons
                  name="add-circle-outline"
                  size={18}
                  color={fieldText}
                  style={{ marginRight: 12 }}
                />
                <NativeText
                  style={{
                    color: fieldText,
                    fontSize: 15,
                    fontWeight: "500",
                  }}
                >
                  Create project
                </NativeText>
              </Pressable>

              <View
                style={{
                  height: 1,
                  backgroundColor: borderColor,
                  marginVertical: 6,
                  marginHorizontal: 14,
                }}
              />

              <Pressable
                onPress={() => {
                  setShowOptionsSheet(false);
                  onLogoutModule();
                }}
                style={({ pressed }) => [
                  styles.mobileSheetRow,
                  pressed && { backgroundColor: subtleSurface },
                ]}
              >
                {/* Leaves the Task module (sign-out lives under Account) */}
                <Ionicons
                  name="home-outline"
                  size={18}
                  color={mutedText}
                  style={{ marginRight: 12 }}
                />
                <NativeText
                  style={{
                    color: fieldText,
                    fontSize: 15,
                    fontWeight: "600",
                  }}
                >
                  Back to Today
                </NativeText>
              </Pressable>
            </View>
          </View>
        </Modal>
      ) : null}
    </View>
  );
}

/* ============================================================================
 * 9. TaskMobileFloatingBar (Floating 5-Tab Pill Bar + Thumb Controls & FAB)
 * ========================================================================== */

const MOBILE_VIEW_OPTIONS: {
  key: string;
  label: string;
  icon: React.ComponentProps<typeof Ionicons>["name"];
  projectOnly?: boolean;
}[] = [
  {
    key: "overview",
    label: "Overview",
    icon: "document-text-outline",
    projectOnly: true,
  },
  { key: "list", label: "List", icon: "list-outline" },
  { key: "board", label: "Board", icon: "grid-outline" },
  { key: "calendar", label: "Calendar", icon: "calendar-outline" },
  { key: "dashboard", label: "Dashboard", icon: "stats-chart-outline" },
];

export type TaskMobileFloatingBarProps = {
  navSection: WorkspaceNavSection;
  viewMode: string;
  listScope: "upcoming" | "today";
  inboxAlertCount: number;
  taskArray: TaskItem[];
  projects: WorkspaceProjectEntry[];
  isDarkmode: boolean;
  themeColors: TaskThemeColors;
  onSelectSection: (section: WorkspaceNavSection) => void;
  onSelectViewMode: (mode: string) => void;
  onToggleListScope: () => void;
  onTriggerBoardControls: () => void;
  onTriggerCalendarToday: () => void;
  canCreateTask?: boolean;
  onCreateTask: () => void;
  onOpenCreateProject: () => void;
  onSelectTask: (task: TaskItem) => void;
  onSelectProject: (projectId: string) => void;
};

export function TaskMobileFloatingBar({
  navSection,
  viewMode,
  listScope,
  inboxAlertCount,
  taskArray,
  projects,
  isDarkmode,
  themeColors,
  onSelectSection,
  onSelectViewMode,
  onToggleListScope,
  onTriggerBoardControls,
  onTriggerCalendarToday,
  canCreateTask = true,
  onCreateTask,
  onOpenCreateProject,
  onSelectTask,
  onSelectProject,
}: TaskMobileFloatingBarProps) {
  const { floatingBarBottomOffset, insets } = useResponsiveLayout();
  const { cardSurface, subtleSurface, borderColor, fieldText, mutedText } =
    themeColors;

  const [showViewSheet, setShowViewSheet] = useState<boolean>(false);
  const [showSearchModal, setShowSearchModal] = useState<boolean>(false);
  const [searchQuery, setSearchQuery] = useState<string>("");

  const isTaskViewSection =
    navSection === "my_tasks" || navSection === "project_detail";
  const showFloatingFabOnly =
    navSection === "home" || navSection === "projects";

  const availableViews = useMemo(
    () =>
      MOBILE_VIEW_OPTIONS.filter(
        (v) => !v.projectOnly || navSection === "project_detail"
      ),
    [navSection]
  );

  const searchMatches = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) {
      return {
        projects: projects.slice(0, 4),
        tasks: taskArray.slice(0, 6),
      };
    }
    return {
      projects: projects
        .filter((p) => p.name.toLowerCase().includes(q))
        .slice(0, 5),
      tasks: taskArray
        .filter(
          (t) =>
            (t.taskTitle ?? "").toLowerCase().includes(q) ||
            (t.category ?? "").toLowerCase().includes(q) ||
            (t.taskDescription ?? "").toLowerCase().includes(q)
        )
        .slice(0, 12),
    };
  }, [projects, searchQuery, taskArray]);

  const dockBorder = isDarkmode
    ? "rgba(255, 255, 255, 0.14)"
    : "rgba(15, 23, 42, 0.12)";
  const activeCapsuleBg = isDarkmode
    ? "rgba(255, 255, 255, 0.14)"
    : "rgba(224, 82, 76, 0.12)";
  const activeTabTint = "#E0524C";
  const barTint = isDarkmode
    ? "rgba(28, 30, 36, 0.88)"
    : "rgba(255, 255, 255, 0.85)";
  const inactiveTabTint = isDarkmode ? "#A0A6B5" : "#64748B";


  const showLeftContextBtn =
    viewMode === "board" || viewMode === "list" || viewMode === "calendar";

  // Safari-style collapse (shared state in components/navBarCollapse.ts)
  const { tr } = useAppPreferences();
  const { collapsed: barCollapsed, progress: barProgress } =
    useNavBarCollapseProgress();
  useEffect(() => {
    setNavBarCollapsed(false); // switching section / view starts expanded
  }, [navSection, viewMode]);
  const compactSection =
    navSection === "inbox"
      ? { label: "Inbox", icon: "notifications" as const }
      : navSection === "my_tasks"
      ? { label: "My tasks", icon: "checkmark-circle" as const }
      : navSection === "projects" || navSection === "project_detail"
      ? { label: "Projects", icon: "folder" as const }
      : { label: "Home", icon: "home" as const };
  const barFullStyle = {
    opacity: barProgress.interpolate({ inputRange: [0, 0.6], outputRange: [1, 0], extrapolate: "clamp" }),
    transform: [
      { translateY: barProgress.interpolate({ inputRange: [0, 1], outputRange: [0, 14] }) },
      { scale: barProgress.interpolate({ inputRange: [0, 1], outputRange: [1, 0.86] }) },
    ],
  };
  const barControlsStyle = {
    opacity: barProgress.interpolate({ inputRange: [0, 0.5], outputRange: [1, 0], extrapolate: "clamp" }),
    transform: [{ translateY: barProgress.interpolate({ inputRange: [0, 1], outputRange: [0, 60] }) }],
  };
  const barCompactStyle = {
    opacity: barProgress.interpolate({ inputRange: [0.4, 1], outputRange: [0, 1], extrapolate: "clamp" }),
    transform: [{ scale: barProgress.interpolate({ inputRange: [0, 1], outputRange: [0.8, 1] }) }],
  };

  return (
    <>
      <View
        pointerEvents="box-none"
        style={[
          styles.mobileFloatingOverlay,
          { bottom: floatingBarBottomOffset },
        ]}
      >
        <Animated.View
          pointerEvents={barCollapsed ? "none" : "box-none"}
          style={[{ width: "100%", alignItems: "center" }, barControlsStyle]}
        >
        {/* Row 1: Thumb-Zone Action Controls (View Switcher + Context Action + Coral FAB) */}
        {isTaskViewSection ? (
          <View
            pointerEvents="box-none"
            style={styles.mobileThumbControlsRow}
          >
            {/* Left Contextual Action Button (Filter on Board, Today/Upcoming on List, Today on Calendar) */}
            {showLeftContextBtn ? (
              <GlassSurface clear interactive style={{ borderRadius: 22 }}>
              <Pressable
                accessibilityLabel={
                  viewMode === "board"
                    ? "Filter and sort board"
                    : viewMode === "list"
                    ? listScope === "today"
                      ? "Switch to Upcoming"
                      : "Switch to Today"
                    : "Jump to Today"
                }
                onPress={() => {
                  if (viewMode === "board") {
                    onTriggerBoardControls();
                  } else if (viewMode === "list") {
                    onToggleListScope();
                  } else if (viewMode === "calendar") {
                    onTriggerCalendarToday();
                  }
                }}
                style={({ pressed }) => [
                  styles.mobileContextCircleBtn,
                  {
                    backgroundColor:
                      viewMode === "board"
                        ? "#2B5CC7"
                        : viewMode === "list" && listScope === "today"
                        ? "#DC4C3E"
                        : "transparent", // glass shows through
                    borderColor:
                      viewMode === "board" ||
                      (viewMode === "list" && listScope === "today")
                        ? "transparent"
                        : dockBorder,
                    opacity: pressed ? 0.82 : 1,
                  },
                ]}
              >
                <Ionicons
                  name={
                    viewMode === "board"
                      ? "options-outline"
                      : viewMode === "list"
                      ? listScope === "today"
                        ? "today-outline"
                        : "calendar-outline"
                      : "today-outline"
                  }
                  size={20}
                  color={
                    viewMode === "board" ||
                    (viewMode === "list" && listScope === "today")
                      ? "#FFFFFF"
                      : fieldText
                  }
                />
              </Pressable>
              </GlassSurface>
            ) : (
              <View style={{ width: 44, height: 44 }} />
            )}

            {/* Center Scrollable + Clickable View Switcher Pill (Board ↕) */}
            <GlassSurface clear interactive style={{ borderRadius: 22 }}>
              <MobileViewScrollerPill
                options={availableViews}
                activeKey={viewMode}
                onSelectKey={onSelectViewMode}
                onOpenSheet={() => setShowViewSheet(true)}
                dockBg="transparent"
                dockBorder={dockBorder}
                fieldText={fieldText}
                mutedText={mutedText}
                style={styles.mobileViewSwitcherPill}
              />
            </GlassSurface>

            {/* Right Coral/Red "+" FAB (Hidden for Viewers/Commenters inside read-only projects) */}
            {canCreateTask ? (
              <AnimatedScalePressable
                scaleTo={0.9}
                accessibilityLabel="Add new task"
                onPress={onCreateTask}
                style={styles.mobileFabBtn}
              >
                <Ionicons name="add" size={26} color="#FFFFFF" />
              </AnimatedScalePressable>
            ) : (
              <View style={{ width: 52, height: 52 }} />
            )}
          </View>
        ) : showFloatingFabOnly ? (
          <View
            pointerEvents="box-none"
            style={styles.mobileFabOnlyRow}
          >
            <AnimatedScalePressable
              scaleTo={0.9}
              accessibilityLabel={
                navSection === "projects" ? "Create new project" : "Add new task"
              }
              onPress={
                navSection === "projects" ? onOpenCreateProject : onCreateTask
              }
              style={styles.mobileFabBtn}
            >
              <Ionicons name="add" size={26} color="#FFFFFF" />
            </AnimatedScalePressable>
          </View>
        ) : null}
        </Animated.View>

        {/* Collapsed: compact capsule with the current section (tap to expand) */}
        <Animated.View
          pointerEvents={barCollapsed ? "box-none" : "none"}
          style={[styles.mobileCompactBarWrap, barCompactStyle]}
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${tr(compactSection.label)}, show navigation`}
            onPress={() => setNavBarCollapsed(false)}
            hitSlop={8}
          >
            <GlassSurface style={[styles.mobileCompactBar, { borderColor: dockBorder }]}>
            <View
              pointerEvents="none"
              style={[StyleSheet.absoluteFill, { borderRadius: 18, backgroundColor: barTint }]}
            />
              <Ionicons name={compactSection.icon} size={16} color={activeTabTint} />
              <NativeText numberOfLines={1} style={styles.mobileCompactBarText}>
                {tr(compactSection.label)}
              </NativeText>
            </GlassSurface>
          </Pressable>
        </Animated.View>

        <Animated.View
          pointerEvents={barCollapsed ? "none" : "box-none"}
          style={[{ width: "100%", alignItems: "center" }, barFullStyle]}
        >
        {/* Row 2: Floating 5-Tab Rounded Pill Bar (Inbox | My tasks | Home | Projects | Search) */}
        {/* Frosted glass + near-solid tint: the bar content stays the focus */}
        <GlassSurface
          style={[styles.mobileFloatingPillBar, { borderColor: dockBorder }]}
        >
          <View
            pointerEvents="none"
            style={[StyleSheet.absoluteFill, { borderRadius: 30, backgroundColor: barTint }]}
          />
          {(
            [
              {
                key: "inbox",
                label: "Inbox",
                icon: "notifications-outline",
                activeIcon: "notifications",
                isActive: navSection === "inbox",
                badge: inboxAlertCount,
                onPress: () => onSelectSection("inbox"),
              },
              {
                key: "my_tasks",
                label: "My tasks",
                icon: "checkmark-circle-outline",
                activeIcon: "checkmark-circle",
                isActive: navSection === "my_tasks",
                onPress: () => onSelectSection("my_tasks"),
              },
              {
                key: "home",
                label: "Home",
                icon: "home-outline",
                activeIcon: "home",
                isActive: navSection === "home",
                onPress: () => onSelectSection("home"),
              },
              {
                key: "projects",
                label: "Projects",
                icon: "folder-outline",
                activeIcon: "folder",
                isActive:
                  navSection === "projects" || navSection === "project_detail",
                onPress: () => onSelectSection("projects"),
              },
              {
                key: "search",
                label: "Search",
                icon: "search-outline",
                activeIcon: "search",
                isActive: showSearchModal,
                onPress: () => setShowSearchModal(true),
              },
            ] as const
          ).map((tab) => {
            const badgeCount = "badge" in tab ? tab.badge : 0;
            return (
              <AnimatedScalePressable
                key={tab.key}
                scaleTo={0.93}
                containerStyle={{ flex: 1 }}
                accessibilityLabel={tab.label}
                onPress={tab.onPress}
                style={({ pressed }) => [
                  styles.mobilePillTabItem,
                  tab.isActive
                    ? { backgroundColor: activeCapsuleBg }
                    : pressed
                    ? { opacity: 0.72 }
                    : null,
                ]}
              >
                <View style={{ position: "relative" }}>
                  <Ionicons
                    name={tab.isActive ? tab.activeIcon : tab.icon}
                    size={20}
                    color={tab.isActive ? activeTabTint : inactiveTabTint}
                  />
                  {badgeCount > 0 ? (
                    <AnimatedBadgePulse
                      count={badgeCount}
                      style={styles.mobileTabBadgeDot}
                    >
                      <NativeText style={styles.mobileTabBadgeText}>
                        {badgeCount > 9 ? "9+" : badgeCount}
                      </NativeText>
                    </AnimatedBadgePulse>
                  ) : null}
                </View>
                <NativeText
                  numberOfLines={1}
                  style={{
                    color: tab.isActive ? activeTabTint : inactiveTabTint,
                    fontSize: 10.5,
                    fontWeight: tab.isActive ? "700" : "500",
                    marginTop: 2,
                  }}
                >
                  {tab.label}
                </NativeText>
              </AnimatedScalePressable>
            );
          })}
        </GlassSurface>
        </Animated.View>
      </View>

      {/* View Switcher Bottom Sheet */}
      {showViewSheet ? (
        <Modal
          transparent
          statusBarTranslucent
          visible
          animationType="slide"
          onRequestClose={() => setShowViewSheet(false)}
        >
          <View style={styles.mobileSheetRoot}>
            <Pressable
              accessibilityLabel="Close view switcher"
              onPress={() => setShowViewSheet(false)}
              style={styles.mobileSheetBackdrop}
            />
            <View
              style={[
                styles.mobileSheetCard,
                {
                  backgroundColor: cardSurface,
                  borderColor,
                  paddingBottom: Math.max(20, insets.bottom + 12),
                },
              ]}
            >
              <View style={styles.mobileSheetHandle} />
              <NativeText
                style={{
                  color: fieldText,
                  fontSize: 16,
                  fontWeight: "700",
                  paddingHorizontal: 16,
                  paddingBottom: 10,
                }}
              >
                Layout view
              </NativeText>

              {availableViews.map((opt) => {
                const isSelected = viewMode === opt.key;
                return (
                  <Pressable
                    key={`mview-${opt.key}`}
                    onPress={() => {
                      setShowViewSheet(false);
                      onSelectViewMode(opt.key);
                    }}
                    style={({ pressed }) => [
                      styles.mobileSheetRow,
                      (pressed || isSelected) && {
                        backgroundColor: subtleSurface,
                      },
                    ]}
                  >
                    <Ionicons
                      name={opt.icon}
                      size={19}
                      color={isSelected ? "#E75246" : fieldText}
                      style={{ marginRight: 12 }}
                    />
                    <NativeText
                      style={{
                        flex: 1,
                        color: isSelected ? "#E75246" : fieldText,
                        fontSize: 15,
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
            </View>
          </View>
        </Modal>
      ) : null}

      {/* Mobile Full-Width Search Modal */}
      {showSearchModal ? (
        <Modal
          transparent
          statusBarTranslucent
          visible
          animationType="fade"
          onRequestClose={() => setShowSearchModal(false)}
        >
          <View
            style={[
              styles.mobileSearchModalRoot,
              {
                backgroundColor: themeColors.pageBackground,
                paddingTop: Math.max(14, insets.top + 8),
              },
            ]}
          >
            <View
              style={[
                styles.mobileSearchHeader,
                { borderBottomColor: borderColor },
              ]}
            >
              <View
                style={[
                  styles.mobileSearchInputBox,
                  {
                    backgroundColor: cardSurface,
                    borderColor,
                  },
                ]}
              >
                <Ionicons
                  name="search-outline"
                  size={17}
                  color={mutedText}
                  style={{ marginRight: 8 }}
                />
                <NativeTextInput
                  autoFocus
                  value={searchQuery}
                  onChangeText={setSearchQuery}
                  placeholder="Search tasks or projects..."
                  placeholderTextColor={mutedText}
                  style={[
                    { flex: 1, color: fieldText, fontSize: 15, paddingVertical: 6 },
                    Platform.OS === "web"
                      ? ({ outlineStyle: "none" } as any)
                      : null,
                  ]}
                />
                {searchQuery ? (
                  <Pressable
                    onPress={() => setSearchQuery("")}
                    hitSlop={6}
                    style={{ padding: 2 }}
                  >
                    <Ionicons name="close-circle" size={17} color={mutedText} />
                  </Pressable>
                ) : null}
              </View>

              <Pressable
                onPress={() => {
                  setShowSearchModal(false);
                  setSearchQuery("");
                }}
                hitSlop={6}
                style={{ paddingHorizontal: 8, paddingVertical: 6 }}
              >
                <NativeText
                  style={{ color: "#E75246", fontSize: 14.5, fontWeight: "600" }}
                >
                  Cancel
                </NativeText>
              </Pressable>
            </View>

            <ScrollView
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={{
                padding: 14,
                paddingBottom: Math.max(28, insets.bottom + 16),
              }}
            >
              {searchMatches.projects.length === 0 &&
              searchMatches.tasks.length === 0 ? (
                <View style={{ padding: 28, alignItems: "center" }}>
                  <NativeText style={{ color: mutedText, fontSize: 14 }}>
                    No tasks or projects match &ldquo;{searchQuery.trim()}
                    &rdquo;.
                  </NativeText>
                </View>
              ) : (
                <>
                  {searchMatches.projects.length > 0 ? (
                    <>
                      <NativeText
                        style={[
                          styles.searchSectionHeading,
                          { color: mutedText, paddingHorizontal: 4 },
                        ]}
                      >
                        PROJECTS
                      </NativeText>
                      {searchMatches.projects.map((proj) => (
                        <Pressable
                          key={`msr-p-${proj.id}`}
                          onPress={() => {
                            setShowSearchModal(false);
                            setSearchQuery("");
                            onSelectProject(proj.id);
                          }}
                          style={({ pressed }) => [
                            styles.mobileSearchResultRow,
                            {
                              backgroundColor: pressed
                                ? subtleSurface
                                : cardSurface,
                              borderColor,
                            },
                          ]}
                        >
                          <View
                            style={[
                              styles.sidebarProjectIcon,
                              {
                                width: 28,
                                height: 28,
                                borderRadius: 7,
                                backgroundColor: proj.iconColor || "#89A8F6",
                              },
                            ]}
                          >
                            <Ionicons name="list" size={14} color="#152238" />
                          </View>
                          <NativeText
                            numberOfLines={1}
                            style={{
                              flex: 1,
                              color: fieldText,
                              fontSize: 14.5,
                              fontWeight: "600",
                            }}
                          >
                            {proj.name}
                          </NativeText>
                          <Ionicons
                            name="chevron-forward"
                            size={16}
                            color={mutedText}
                          />
                        </Pressable>
                      ))}
                    </>
                  ) : null}

                  {searchMatches.tasks.length > 0 ? (
                    <>
                      <NativeText
                        style={[
                          styles.searchSectionHeading,
                          {
                            color: mutedText,
                            paddingHorizontal: 4,
                            marginTop: 10,
                          },
                        ]}
                      >
                        TASKS
                      </NativeText>
                      {searchMatches.tasks.map((task) => (
                        <Pressable
                          key={`msr-t-${task.key}`}
                          onPress={() => {
                            setShowSearchModal(false);
                            setSearchQuery("");
                            onSelectTask(task);
                          }}
                          style={({ pressed }) => [
                            styles.mobileSearchResultRow,
                            {
                              backgroundColor: pressed
                                ? subtleSurface
                                : cardSurface,
                              borderColor,
                            },
                          ]}
                        >
                          <Ionicons
                            name={
                              task.status === "Completed"
                                ? "checkmark-circle"
                                : "checkmark-circle-outline"
                            }
                            size={19}
                            color={
                              task.status === "Completed"
                                ? "#2E9E5B"
                                : mutedText
                            }
                            style={{ marginRight: 10 }}
                          />
                          <View style={{ flex: 1 }}>
                            <NativeText
                              numberOfLines={1}
                              style={{
                                color: fieldText,
                                fontSize: 14.5,
                                fontWeight: "500",
                              }}
                            >
                              {task.taskTitle || "Untitled task"}
                            </NativeText>
                            {task.dueDate || task.category ? (
                              <NativeText
                                style={{
                                  color: mutedText,
                                  fontSize: 12,
                                  marginTop: 2,
                                }}
                              >
                                {[
                                  task.dueDate ? `Due ${task.dueDate}` : "",
                                  task.category || "",
                                ]
                                  .filter(Boolean)
                                  .join(" · ")}
                              </NativeText>
                            ) : null}
                          </View>
                        </Pressable>
                      ))}
                    </>
                  ) : null}
                </>
              )}
            </ScrollView>
          </View>
        </Modal>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  topGlobalBar: {
    height: 48,
    paddingHorizontal: 12,
    borderBottomWidth: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    zIndex: 500,
    overflow: "visible",
  },
  topBarLeft: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "flex-start",
    gap: 10,
  },
  hamburgerBtn: {
    width: 34,
    height: 34,
    borderRadius: 7,
    alignItems: "center",
    justifyContent: "center",
  },
  createPillBtn: {
    flexDirection: "row",
    alignItems: "center",
    height: 32,
    paddingLeft: 5,
    paddingRight: 11,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.2)",
    gap: 6,
  },
  createPlusCircle: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: "#F06A6A",
    alignItems: "center",
    justifyContent: "center",
  },
  createPillLabel: {
    color: "#FFFFFF",
    fontSize: 13,
    fontWeight: "600",
  },
  topSearchContainer: {
    width: 420,
    maxWidth: 420,
    flexShrink: 1,
    position: "relative",
    zIndex: 9999,
    overflow: "visible",
  },
  topSearchBox: {
    width: "100%",
    height: 32,
    borderRadius: 16,
    borderWidth: 1,
    paddingHorizontal: 12,
    flexDirection: "row",
    alignItems: "center",
  },
  searchDropdownCard: {
    position: "absolute",
    top: 38,
    left: 0,
    right: 0,
    borderRadius: 10,
    borderWidth: 1,
    paddingVertical: 4,
    zIndex: 9999,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.28,
    shadowRadius: 20,
    elevation: 24,
    overflow: "hidden",
  },
  topSearchInput: {
    flex: 1,
    color: "#F3F4F6",
    fontSize: 12.5,
    paddingVertical: 2,
  },
  topBarRight: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "flex-end",
    gap: 8,
  },
  topBarIconBtn: {
    width: 32,
    height: 32,
    borderRadius: 7,
    alignItems: "center",
    justifyContent: "center",
  },
  modalOverlayRoot: {
    flex: 1,
    position: "relative",
  },
  modalDismissLayer: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  floatingMenuCard: {
    position: "absolute",
    borderRadius: 8,
    borderWidth: 1,
    paddingVertical: 4,
    zIndex: 2,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.24,
    shadowRadius: 18,
    elevation: 20,
    overflow: "hidden",
  },
  floatingMenuRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  searchSectionHeading: {
    fontSize: 10.5,
    fontWeight: "700",
    letterSpacing: 0.6,
    paddingHorizontal: 12,
    paddingTop: 8,
    paddingBottom: 4,
  },
  miniProjectIcon: {
    width: 18,
    height: 18,
    borderRadius: 4,
    alignItems: "center",
    justifyContent: "center",
    marginRight: 8,
  },
  sidebarPanel: {
    width: 232,
    height: "100%",
    borderRightWidth: 1,
    justifyContent: "space-between",
  },
  sidebarScrollContent: {
    paddingHorizontal: 10,
    paddingTop: 12,
    paddingBottom: 16,
  },
  sidebarHeaderLabel: {
    color: "#9CA3AF",
    fontSize: 12,
    fontWeight: "600",
    paddingHorizontal: 10,
    marginBottom: 8,
  },
  sidebarNavItem: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 7,
    marginBottom: 2,
  },
  sidebarNavText: {
    color: "#E5E7EB",
    fontSize: 13.5,
    fontWeight: "500",
  },
  inboxBadgePill: {
    backgroundColor: "#DC4C3E",
    borderRadius: 10,
    paddingHorizontal: 6,
    paddingVertical: 1,
    minWidth: 20,
    alignItems: "center",
  },
  inboxBadgeText: {
    color: "#FFFFFF",
    fontSize: 10.5,
    fontWeight: "700",
  },
  sidebarDivider: {
    height: 1,
    backgroundColor: "rgba(255, 255, 255, 0.1)",
    marginVertical: 10,
    marginHorizontal: 6,
  },
  sidebarWorkHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 8,
    marginTop: 14,
    marginBottom: 6,
  },
  sidebarWorkToggleLeft: {
    flexDirection: "row",
    alignItems: "center",
  },
  sidebarWorkTitle: {
    color: "#9CA3AF",
    fontSize: 12.5,
    fontWeight: "600",
  },
  sidebarWorkAddBtn: {
    width: 24,
    height: 24,
    borderRadius: 5,
    alignItems: "center",
    justifyContent: "center",
  },
  sidebarProjectIcon: {
    width: 20,
    height: 20,
    borderRadius: 5,
    alignItems: "center",
    justifyContent: "center",
    marginRight: 9,
  },
  sidebarFooter: {
    borderTopWidth: 1,
    padding: 10,
  },
  sidebarLogoutBtn: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 10,
    paddingVertical: 9,
    borderRadius: 7,
  },
  sidebarLogoutText: {
    color: "#F87171",
    fontSize: 13.5,
    fontWeight: "600",
  },
  mobileDrawerRoot: {
    flex: 1,
    flexDirection: "row",
    position: "relative",
  },
  mobileDrawerBackdrop: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: "rgba(0, 0, 0, 0.45)",
  },
  mobileDrawerSheet: {
    height: "100%",
    zIndex: 2,
    paddingTop: Platform.OS === "web" ? 48 : 0,
  },
  centeredModalRoot: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    position: "relative",
  },
  centeredModalBackdrop: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: "rgba(0, 0, 0, 0.45)",
  },
  createProjectCard: {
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
  createProjectHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 18,
    paddingVertical: 14,
    borderBottomWidth: 1,
  },
  smallCloseBtn: {
    width: 28,
    height: 28,
    borderRadius: 6,
    alignItems: "center",
    justifyContent: "center",
  },
  modalTextInput: {
    borderWidth: 1,
    borderRadius: 7,
    paddingHorizontal: 10,
    paddingVertical: 8,
    fontSize: 13,
  },
  colorSwatchesRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  colorSwatchBtn: {
    width: 26,
    height: 26,
    borderRadius: 6,
    alignItems: "center",
    justifyContent: "center",
  },
  createProjectFooter: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "flex-end",
    gap: 8,
    paddingHorizontal: 18,
    paddingVertical: 12,
    borderTopWidth: 1,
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
  myTasksHeader: {
    paddingHorizontal: 18,
    paddingTop: 10,
    paddingBottom: 6,
    borderBottomWidth: 1,
  },
  myTasksTopRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    minHeight: 34,
  },
  myTasksTabsRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    marginTop: 6,
    paddingBottom: 2,
  },
  myTasksTabPill: {
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 6,
  },
  sectionPageContent: {
    padding: 22,
    alignItems: "center",
  },
  sectionCenteredContainer: {
    width: "100%",
    maxWidth: 860,
    gap: 16,
  },
  homeGreetingBlock: {
    alignItems: "center",
    paddingVertical: 10,
  },
  homeSummaryPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginTop: 12,
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 20,
    borderWidth: 1,
  },
  sectionCard: {
    borderRadius: 12,
    borderWidth: 1,
    padding: 16,
    overflow: "hidden",
  },
  sectionCardHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 10,
  },
  inlineActionChip: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 6,
    borderWidth: 1,
  },
  homePriorityTabs: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    borderBottomWidth: 1,
    marginBottom: 6,
  },
  homePriorityTabBtn: {
    paddingBottom: 8,
  },
  homeTaskRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 9,
    borderBottomWidth: 1,
  },
  homeProjectsGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10,
  },
  homeProjectTile: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    padding: 12,
    borderRadius: 9,
    borderWidth: 1,
    minWidth: 210,
    flex: 1,
  },
  homeProjectIconBox: {
    width: 34,
    height: 34,
    borderRadius: 8,
    alignItems: "center",
    justifyContent: "center",
  },
  filterPillsRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 8,
    marginBottom: 12,
  },
  filterPillBtn: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
    borderWidth: 1,
  },
  inboxNotifBanner: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 11,
    borderRadius: 10,
    borderWidth: 1,
    marginBottom: 12,
  },
  inboxNotifBannerLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    flex: 1,
    minWidth: 200,
  },
  inboxNotifActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  inboxItemRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    gap: 12,
  },
  inboxItemIcon: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
  },
  unreadBlueDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
    backgroundColor: "#E75246",
  },
  projectsWideContainer: {
    width: "100%",
    maxWidth: 1080,
  },
  projectsPageHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 16,
  },
  projectsCreateBtn: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 7,
    borderWidth: 1,
  },
  projectsSearchInputWrap: {
    flexDirection: "row",
    alignItems: "center",
    borderRadius: 20,
    borderWidth: 1,
    paddingHorizontal: 14,
    height: 38,
    marginBottom: 14,
  },
  projectsSearchInput: {
    flex: 1,
    fontSize: 13,
    paddingVertical: 4,
  },
  projectsFilterChip: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
    borderWidth: 1,
  },
  projectsTableCard: {
    borderRadius: 10,
    borderWidth: 1,
    overflow: "hidden",
  },
  projectsTableHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderBottomWidth: 1,
  },
  projectsColName: {
    flex: 3,
    fontSize: 12,
    fontWeight: "500",
  },
  projectsColMembers: {
    flex: 1.5,
    fontSize: 12,
    fontWeight: "500",
  },
  projectsColModified: {
    flex: 1.3,
    fontSize: 12,
    fontWeight: "500",
    textAlign: "right",
  },
  projectsTableRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
  },
  projectsNameCell: {
    flex: 3,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingRight: 10,
  },
  projectsRowIcon: {
    width: 28,
    height: 28,
    borderRadius: 7,
    alignItems: "center",
    justifyContent: "center",
  },
  projectsMembersCell: {
    flex: 1.5,
    flexDirection: "row",
    alignItems: "center",
  },
  projAvatarCircle: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 1.5,
    alignItems: "center",
    justifyContent: "center",
  },
  projectsModifiedCell: {
    flex: 1.3,
    alignItems: "flex-end",
  },
  mobileProjectCard: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 14,
    paddingVertical: 13,
    borderRadius: 12,
    borderWidth: 1,
    gap: 12,
    minHeight: 64,
  },
  mobileTopHeader: {
    height: 52,
    paddingHorizontal: 16,
    borderBottomWidth: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    zIndex: 400,
  },
  mobileHeaderTitleArea: {
    flex: 1,
    minWidth: 0,
    justifyContent: "center",
  },
  mobileProjectTitleBtn: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    maxWidth: "100%",
    paddingVertical: 4,
  },
  mobileHeaderTitleText: {
    fontSize: 20,
    fontWeight: "700",
    flexShrink: 1,
  },
  mobileRenameInput: {
    fontSize: 18,
    fontWeight: "700",
    borderWidth: 1.5,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 5,
    width: "100%",
  },
  mobileHeaderActionPill: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  mobileSheetRoot: {
    flex: 1,
    justifyContent: "flex-end",
  },
  mobileSheetBackdrop: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: "rgba(0, 0, 0, 0.5)",
  },
  mobileSheetCard: {
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    borderWidth: 1,
    borderBottomWidth: 0,
    paddingTop: 10,
    paddingBottom: 24,
    zIndex: 2,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: -6 },
    shadowOpacity: 0.28,
    shadowRadius: 18,
    elevation: 24,
  },
  mobileSheetHandle: {
    width: 38,
    height: 4,
    borderRadius: 2,
    backgroundColor: "rgba(148, 163, 184, 0.45)",
    alignSelf: "center",
    marginBottom: 12,
  },
  mobileSheetTitleRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingBottom: 10,
  },
  mobileSheetRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 18,
    paddingVertical: 13,
    minHeight: 48,
  },
  mobileFloatingOverlay: {
    position: "absolute",
    left: 0,
    right: 0,
    zIndex: 800,
    alignItems: "center",
  },
  mobileThumbControlsRow: {
    width: "100%",
    paddingHorizontal: 18,
    marginBottom: 10,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  mobileFabOnlyRow: {
    width: "100%",
    paddingHorizontal: 18,
    marginBottom: 10,
    flexDirection: "row",
    justifyContent: "flex-end",
  },
  mobileContextCircleBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.24,
    shadowRadius: 10,
    elevation: 10,
  },
  mobileViewSwitcherPill: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    height: 44,
    minWidth: 136,
    paddingHorizontal: 20,
    borderRadius: 22,
    borderWidth: 1,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.24,
    shadowRadius: 10,
    elevation: 10,
  },
  mobileFabBtn: {
    width: 50,
    height: 50,
    borderRadius: 25,
    backgroundColor: "#E0524C",
    alignItems: "center",
    justifyContent: "center",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 5 },
    shadowOpacity: 0.32,
    shadowRadius: 12,
    elevation: 12,
  },
  mobileCompactBarWrap: {
    position: "absolute",
    bottom: 0,
    left: 0,
    right: 0,
    alignItems: "center",
  },
  mobileCompactBar: {
    height: 36,
    borderRadius: 18,
    borderWidth: 1,
    paddingHorizontal: 16,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.22,
    shadowRadius: 10,
    elevation: 10,
  },
  mobileCompactBarText: {
    color: "#E0524C",
    fontSize: 13,
    fontWeight: "700",
  },
  mobileFloatingPillBar: {
    width: "92%",
    maxWidth: 420,
    height: 60,
    borderRadius: 30,
    borderWidth: 1,
    paddingHorizontal: 6,
    paddingVertical: 5,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.3,
    shadowRadius: 16,
    elevation: 16,
  },
  mobilePillTabItem: {
    flex: 1,
    height: 48,
    borderRadius: 24,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 2,
  },
  mobileTabBadgeDot: {
    position: "absolute",
    top: -4,
    right: -10,
    backgroundColor: "#DC4C3E",
    borderRadius: 8,
    minWidth: 16,
    height: 16,
    paddingHorizontal: 3,
    alignItems: "center",
    justifyContent: "center",
  },
  mobileTabBadgeText: {
    color: "#FFFFFF",
    fontSize: 9.5,
    fontWeight: "700",
  },
  mobileSearchModalRoot: {
    flex: 1,
  },
  mobileSearchHeader: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 14,
    paddingBottom: 12,
    borderBottomWidth: 1,
    gap: 6,
  },
  mobileSearchInputBox: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 12,
    height: 42,
  },
  mobileSearchResultRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 10,
    borderWidth: 1,
    marginBottom: 8,
  },
});
