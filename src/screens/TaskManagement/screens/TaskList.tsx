import React, { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { useLatestRef } from "../../../hooks/useLatestRef";
import {
  View,
  StyleSheet,
  Platform,
  Alert,
  Linking,
  BackHandler,
} from "react-native";
import { StatusBar } from "expo-status-bar";
import * as Calendar from "expo-calendar";
import { MainStackParamList } from "../../../types/navigation";
import { NativeStackScreenProps } from "@react-navigation/native-stack";
import { Layout, Text, useTheme } from "react-native-rapi-ui";
import { useDesktopShell } from "../../../components/DesktopShell";
import {
  collection,
  getDoc,
  onSnapshot,
  setDoc,
  addDoc,
  deleteDoc,
  updateDoc,
  doc,
} from "firebase/firestore";
import { onAuthStateChanged } from "firebase/auth";
import { getStorage, ref, deleteObject } from "firebase/storage";
import { TaskStep, TaskAddPane, TaskAddPrefill } from "./TaskAdd";
import { TaskDetailPane, TaskComment } from "./TaskDetail";
import { TaskEditPane } from "./TaskEdit";
import TaskProjectHeader, {
  TaskOverviewView,
  ShareProjectModal,
  ProjectSettingsState,
  ProjectOwnerInfo,
  ExtraProjectItem,
  DEFAULT_PROJECT_SETTINGS,
} from "../components/TaskProjectHeader";
import {
  TaskTopGlobalBar,
  TaskSidebarNav,
  CreateProjectModal,
  TaskMyTasksHeader,
  TaskHomeSection,
  TaskInboxSection,
  TaskProjectsSection,
  TaskMobileTopHeader,
  TaskMobileFloatingBar,
  WorkspaceNavSection,
  PRIMARY_PROJECT_ID,
  buildAllProjectsList,
  buildInboxNotifications,
} from "../components/TaskWorkspaceNav";
import {
  useResponsiveLayout,
  useMobileKeyboardInset,
} from "../hooks/responsiveLayout";
import {
  AnimatedSectionTransition,
  AnimatedRightPaneContainer,
} from "../hooks/taskAnimations";
import {
  collectProjectMemberEmails,
  fetchAccessibleTasksForUser,
  getProjectRolePermissions,
  normalizeEmail,
  resolveTaskProjectId,
  resolveUserPermissionsForTask,
  subscribeToAccessibleTasksForUser,
  syncProjectMemberEmailsToTasks,
} from "../data/projectAccess";
import {
  reconcileMissingOwnedProjects,
  respondToProjectInvitation,
  subscribeToIncomingInvitations,
  syncMemberRolesToInvitations,
  revokeProjectInvitations,
} from "../data/projectInvitations";
import {
  markAllMentionsRead,
  markMentionRead,
  subscribeToUserMentions,
} from "../data/taskMentions";
import type {
  MentionCandidate,
  ProjectInvitationItem,
  TaskMentionNotificationItem,
} from "../types/taskTypes";
import {
  configureTaskNotificationHandler,
  getTaskNotificationPermissionStatus,
  requestTaskNotificationPermissions,
  scheduleTaskReminder,
  cancelTaskReminder,
  syncAllTaskReminders,
  getScheduledTaskReminderCount,
  triggerInboxLocalNotification,
  notifyNewInboxItems,
  syncInboxBadgeCount,
  useTaskNotificationResponses,
  TaskNotificationPermissionStatus,
  TaskNotificationPayload,
} from "../hooks/taskNotifications";

import TaskListView, {
  TaskItem,
  showTaskMessage,
  formatDateToDDMMYYYY,
} from "../views/TaskListView";
import TaskBoardView from "../views/TaskBoardView";
import TaskTimelineView from "../views/TaskTimelineView";
import TaskDashboardView from "../views/TaskDashboardView";
import TaskCalendarView from "../views/TaskCalendarView";
import TaskSmartScheduleSheet from "../components/TaskSmartScheduleSheet";
import TaskAICaptureSheet from "../components/TaskAICaptureSheet";
import {
  PriorityInsightsResult,
  FreeSlotRecommendation,
  ParsedNLPCompositeTask,
  buildOnDevicePriorityInsights,
  buildTaskFingerprint,
  rankTasksWithAI,
} from "../engines/taskIntelligence";
import { useTaskThemeColors } from "../hooks/taskTheme";
import { auth, db } from "../../../config/firebase";

export type { TaskItem };

function parseTaskDateTimeRange(task: TaskItem): {
  startDate: Date;
  endDate: Date;
} {
  const now = new Date();
  let year = now.getFullYear();
  let month = now.getMonth();
  let day = now.getDate();

  if (task.dueDate) {
    const parts = task.dueDate.trim().split("/");
    if (parts.length === 3) {
      const parsedDay = Number(parts[0]);
      const parsedMonth = Number(parts[1]) - 1;
      const parsedYear = Number(parts[2]);
      if (!isNaN(parsedDay) && !isNaN(parsedMonth) && !isNaN(parsedYear)) {
        day = parsedDay;
        month = parsedMonth;
        year = parsedYear;
      }
    }
  }

  let hour = 9;
  let minute = 0;
  if (task.reminderTime && task.reminderTime.includes(":")) {
    const timeParts = task.reminderTime.trim().split(":");
    const parsedHour = Number(timeParts[0]);
    const parsedMinute = Number(timeParts[1]);
    if (!isNaN(parsedHour) && !isNaN(parsedMinute)) {
      hour = parsedHour;
      minute = parsedMinute;
    }
  }

  const durationMins =
    task.estimatedMinutes && task.estimatedMinutes > 0
      ? task.estimatedMinutes
      : 60;
  const startDate = new Date(year, month, day, hour, minute, 0);
  const endDate = new Date(startDate.getTime() + durationMins * 60000);
  return { startDate, endDate };
}

function buildGoogleCalendarUrl(task: TaskItem): string {
  const { startDate, endDate } = parseTaskDateTimeRange(task);
  const toICSFormat = (d: Date) =>
    d
      .toISOString()
      .replace(/[-:]/g, "")
      .replace(/\.\d{3}/, "");
  const title = encodeURIComponent(task.taskTitle || "Task");
  const details = encodeURIComponent(
    `${task.taskDescription || ""}\nCategory: ${task.category || "General"} | Priority: ${task.priority || "Low"} | Status: ${task.status || "To Do"}`
  );
  const dates = `${toICSFormat(startDate)}/${toICSFormat(endDate)}`;
  return `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${title}&details=${details}&dates=${dates}`;
}

type RightPaneState =
  | null
  | {
      mode: "add";
      prefillDueDate?: string;
      prefillTitle?: string;
      prefillDescription?: string;
      prefillPriority?: string;
      prefillEffort?: string;
      prefillCategory?: string;
      prefillDueTime?: string;
      prefillStatus?: string;
      prefillRecurrence?: string;
      prefillRecurrenceDays?: number[];
      prefillSteps?: TaskStep[];
      sessionId: number;
    }
  | { mode: "detail"; task: TaskItem }
  | { mode: "edit"; task: TaskItem };

export default function TaskList({
  navigation,
}: NativeStackScreenProps<MainStackParamList, "TaskList">) {
  const { isDarkmode, setTheme } = useTheme();
  const { isMobile, isDesktop, insets } = useResponsiveLayout();
  const keyboardInset = useMobileKeyboardInset();
  const isWideViewport = !isMobile;
  const storage = getStorage();
  const { isDesktopShell, setTasksBridge } = useDesktopShell();

  const [loading, setLoading] = useState<boolean>(true);
  const [taskArray, setTaskArray] = useState<TaskItem[]>([]);
  const [syncingCalendar, setSyncingCalendar] = useState<boolean>(false);

  // Split-Screen Right Pane State (Defaults to half-right screen, user can enlarge to full screen)
  const [rightPane, setRightPane] = useState<RightPaneState>(null);
  const [isPaneFullScreen, setIsPaneFullScreen] = useState<boolean>(false);
  const [draftAddTask, setDraftAddTask] = useState<{
    title: string;
    dueDate: string;
  } | null>(null);

  // Main Workspace Navigation & Active View Tab State
  const [navSection, setNavSection] =
    useState<WorkspaceNavSection>("home");
  const [activeProjectId, setActiveProjectId] =
    useState<string>(PRIMARY_PROJECT_ID);
  const [sidebarOpen, setSidebarOpen] = useState<boolean>(false);
  const [showCreateProjectModal, setShowCreateProjectModal] =
    useState<boolean>(false);
  const [showMobileShareModal, setShowMobileShareModal] =
    useState<boolean>(false);
  const [showSmartScheduleSheet, setShowSmartScheduleSheet] =
    useState<boolean>(false);
  const [showAICaptureSheet, setShowAICaptureSheet] = useState<boolean>(false);
  const [smartScheduleInitialTaskKey, setSmartScheduleInitialTaskKey] =
    useState<string | null>(null);
  const [aiPriorityResult, setAiPriorityResult] =
    useState<PriorityInsightsResult | null>(null);
  const [isRankingAI, setIsRankingAI] = useState<boolean>(false);
  const [viewMode, setViewMode] = useState<string>("list");
  const [viewSwitchDirection, setViewSwitchDirection] = useState<1 | -1>(1);
  const navHistoryRef = useRef<
    { navSection: WorkspaceNavSection; activeProjectId: string; viewMode: string }[]
  >([]);
  const currentNavStateRef = useLatestRef({
    navSection,
    activeProjectId,
    viewMode,
  });
  const editOpenedFromDetailRef = useRef<boolean>(false);

  const pushCurrentNavToHistory = useCallback(
    (next: {
      navSection?: WorkspaceNavSection;
      activeProjectId?: string;
      viewMode?: string;
    }) => {
      const cur = currentNavStateRef.current;
      const nextSection = next.navSection ?? cur.navSection;
      const nextProj = next.activeProjectId ?? cur.activeProjectId;
      const nextView = next.viewMode ?? cur.viewMode;
      if (
        cur.navSection === nextSection &&
        cur.activeProjectId === nextProj &&
        cur.viewMode === nextView
      ) {
        return;
      }
      navHistoryRef.current = [...navHistoryRef.current.slice(-24), { ...cur }];
    },
    [currentNavStateRef]
  );

  const handleSelectViewMode = useCallback(
    (nextMode: string) => {
      const order = [
        "overview",
        "list",
        "board",
        "schedule",
        "calendar",
        "dashboard",
      ];
      pushCurrentNavToHistory({ viewMode: nextMode });
      setViewMode((prev) => {
        const prevIdx = order.indexOf(prev);
        const nextIdx = order.indexOf(nextMode);
        if (prevIdx !== -1 && nextIdx !== -1 && prevIdx !== nextIdx) {
          setViewSwitchDirection(nextIdx > prevIdx ? 1 : -1);
        }
        return nextMode;
      });
    },
    [pushCurrentNavToHistory]
  );
  const [listScope, setListScope] = useState<"upcoming" | "today">("upcoming");
  const hasManuallyChangedListScopeRef = useRef<boolean>(false);
  const handleChangeListScope = useCallback((next: "upcoming" | "today") => {
    hasManuallyChangedListScopeRef.current = true;
    setListScope(next);
  }, []);
  const handleToggleListScope = useCallback(() => {
    hasManuallyChangedListScopeRef.current = true;
    setListScope((prev) => (prev === "today" ? "upcoming" : "today"));
  }, []);
  useEffect(() => {
    if (!hasManuallyChangedListScopeRef.current) {
      setListScope("upcoming");
    }
  }, [isMobile]);
  const [isTimelineFullScreen, setIsTimelineFullScreen] =
    useState<boolean>(false);
  const [projectSettings, setProjectSettings] = useState<ProjectSettingsState>(
    DEFAULT_PROJECT_SETTINGS
  );
  const projectSettingsRef = useRef<ProjectSettingsState>(
    DEFAULT_PROJECT_SETTINGS
  );
  const prevAuthUidRef = useRef<string>(auth.currentUser?.uid ?? "");
  const reconciledOwnedProjectsUidRef = useRef<string>("");
  const [notificationPermission, setNotificationPermission] =
    useState<TaskNotificationPermissionStatus>(
      Platform.OS === "web" ? "unsupported" : "undetermined"
    );
  const [scheduledReminderCount, setScheduledReminderCount] =
    useState<number>(0);
  const pendingNotificationRef = useRef<TaskNotificationPayload | null>(null);
  const notifiedInboxIdsRef = useRef<Set<string>>(new Set());
  const [incomingInvitations, setIncomingInvitations] = useState<
    ProjectInvitationItem[]
  >([]);
  const [respondingInviteId, setRespondingInviteId] = useState<string | null>(
    null
  );
  const [currentUserUid, setCurrentUserUid] = useState<string>(
    () => auth.currentUser?.uid ?? ""
  );
  const [sharedOwnerState, setSharedOwnerState] = useState<{
    key: string;
    settings: ProjectSettingsState;
  } | null>(null);
  const [mentionNotifications, setMentionNotifications] = useState<
    TaskMentionNotificationItem[]
  >([]);

  const boardControlsTriggerRef = useRef<(() => void) | null>(null);
  const calendarTodayTriggerRef = useRef<(() => void) | null>(null);

  const themeColors = useTaskThemeColors();

  const fetchTasks = useCallback(
    async (explicitUser?: { uid: string; email?: string | null }) => {
      try {
        setLoading(true);
        const currentUser = auth.currentUser;
        const activeUid = explicitUser?.uid ?? currentUser?.uid;
        const activeEmail = explicitUser?.email ?? currentUser?.email;

        if (!activeUid) {
          setTaskArray([]);
          return;
        }

        const data = await fetchAccessibleTasksForUser(
          db,
          activeUid,
          activeEmail
        );
        setTaskArray(data);
      } catch (error) {
        console.error("Error fetching tasks:", error);
        showTaskMessage(
          "Load failed",
          error instanceof Error ? error.message : "Couldn't fetch tasks."
        );
      } finally {
        setLoading(false);
      }
    },
    []
  );

  const applyProjectSettingsData = useCallback(
    (data: Partial<ProjectSettingsState>) => {
      setProjectSettings((prev) => {
        const next: ProjectSettingsState = {
          ...prev,
          ...data,
          projectName:
            typeof data.projectName === "string" && data.projectName.trim()
              ? data.projectName.trim()
              : prev.projectName,
          members: Array.isArray(data.members) ? data.members : prev.members,
          extraProjects: Array.isArray(data.extraProjects)
            ? data.extraProjects
            : prev.extraProjects,
          readInboxIds: Array.isArray(data.readInboxIds)
            ? data.readInboxIds.filter(
                (id): id is string => typeof id === "string"
              )
            : prev.readInboxIds ?? [],
          inboxClearedBeforeMs:
            typeof data.inboxClearedBeforeMs === "number"
              ? data.inboxClearedBeforeMs
              : prev.inboxClearedBeforeMs ?? 0,
          notificationsEnabled:
            typeof data.notificationsEnabled === "boolean"
              ? data.notificationsEnabled
              : prev.notificationsEnabled ?? false,
          updatedDate:
            typeof data.updatedDate === "number"
              ? data.updatedDate
              : prev.updatedDate,
        };
        projectSettingsRef.current = next;
        return next;
      });
    },
    []
  );

  const saveProjectSettings = useCallback(
    (patch: Partial<ProjectSettingsState>) => {
      const updatedMs = Date.now();
      const payload: Partial<ProjectSettingsState> = {
        ...patch,
        updatedDate: updatedMs,
      };
      projectSettingsRef.current = {
        ...projectSettingsRef.current,
        ...payload,
      };
      setProjectSettings((prev) => ({
        ...prev,
        ...payload,
      }));
      const uid = auth.currentUser?.uid;
      if (uid) {
        void setDoc(doc(db, "TaskProject", uid), payload, {
          merge: true,
        }).catch((error) => {
          console.warn("Failed to save TaskProject settings:", error);
        });
      }
    },
    []
  );

  const pendingInvitations = useMemo(
    () => incomingInvitations.filter((inv) => inv.status === "pending"),
    [incomingInvitations]
  );

  const acceptedInvitations = useMemo(
    () => incomingInvitations.filter((inv) => inv.status === "accepted"),
    [incomingInvitations]
  );

  const allProjects = useMemo(
    () => buildAllProjectsList(projectSettings, acceptedInvitations),
    [acceptedInvitations, projectSettings]
  );

  const activeExtraProject = useMemo(() => {
    if (activeProjectId === PRIMARY_PROJECT_ID) return null;
    return (
      (projectSettings.extraProjects ?? []).find(
        (ep) => ep.id === activeProjectId
      ) ?? null
    );
  }, [activeProjectId, projectSettings.extraProjects]);

  const activeSharedInvitation = useMemo(() => {
    if (!activeProjectId.startsWith("shared:")) return null;
    return (
      acceptedInvitations.find(
        (inv) => `shared:${inv.ownerUid}:${inv.projectId}` === activeProjectId
      ) ?? null
    );
  }, [acceptedInvitations, activeProjectId]);

  const sharedOwnerKey = activeSharedInvitation
    ? `${activeSharedInvitation.ownerUid}:${activeSharedInvitation.projectId}`
    : null;

  const sharedOwnerSettings =
    sharedOwnerKey && sharedOwnerState?.key === sharedOwnerKey
      ? sharedOwnerState.settings
      : null;

  // Real-time onSnapshot for live owner project settings when viewing a shared project (read-only)
  useEffect(() => {
    if (!activeSharedInvitation?.ownerUid || !sharedOwnerKey) {
      return;
    }
    const unsub = onSnapshot(
      doc(db, "TaskProject", activeSharedInvitation.ownerUid),
      (snap) => {
        if (!snap.exists()) {
          setSharedOwnerState(null);
          return;
        }
        const data = snap.data() as Partial<ProjectSettingsState>;
        if (activeSharedInvitation.projectId === PRIMARY_PROJECT_ID) {
          setSharedOwnerState({
            key: sharedOwnerKey,
            settings: {
              ...DEFAULT_PROJECT_SETTINGS,
              ...data,
              members: Array.isArray(data.members) ? data.members : [],
            },
          });
          return;
        }
        const matchedExtra = (
          Array.isArray(data.extraProjects) ? data.extraProjects : []
        ).find((ep) => ep.id === activeSharedInvitation.projectId);
        setSharedOwnerState({
          key: sharedOwnerKey,
          settings: {
            ...DEFAULT_PROJECT_SETTINGS,
            ...data,
            projectName:
              matchedExtra?.name || activeSharedInvitation.projectName,
            projectDescription:
              matchedExtra?.description ??
              activeSharedInvitation.projectDescription ??
              "",
            isFavorite: false,
            members: Array.isArray(matchedExtra?.members)
              ? matchedExtra.members
              : [],
            updatedDate:
              matchedExtra?.updatedDate ||
              activeSharedInvitation.respondedAt ||
              activeSharedInvitation.createdAt,
          },
        });
      },
      (error) => {
        console.warn("Shared TaskProject onSnapshot error:", error);
      }
    );
    return () => {
      unsub();
    };
  }, [activeSharedInvitation, sharedOwnerKey]);

  const activeProjectOwnerInfo = useMemo<ProjectOwnerInfo | undefined>(() => {
    if (!activeSharedInvitation) return undefined;
    return {
      uid: activeSharedInvitation.ownerUid,
      name:
        activeSharedInvitation.ownerName ||
        activeSharedInvitation.ownerEmail.split("@")[0] ||
        "Project owner",
      email: activeSharedInvitation.ownerEmail,
    };
  }, [activeSharedInvitation]);

  const activeProjectPermissions = useMemo(() => {
    if (navSection === "project_detail" && activeSharedInvitation) {
      const currentEmail = normalizeEmail(auth.currentUser?.email);
      const liveMember = sharedOwnerSettings?.members?.find(
        (m) =>
          (m.uid && m.uid === currentUserUid) ||
          (currentEmail && normalizeEmail(m.email) === currentEmail)
      );
      return getProjectRolePermissions(
        liveMember?.role ?? activeSharedInvitation.role,
        false
      );
    }
    return getProjectRolePermissions("Project admin", true);
  }, [
    activeSharedInvitation,
    currentUserUid,
    navSection,
    sharedOwnerSettings?.members,
  ]);

  const resolveLivePermissionsForTask = useCallback(
    (task: TaskItem) => {
      const uid = currentUserUid || auth.currentUser?.uid;
      if (activeSharedInvitation) {
        const taskOwner = task.projectOwnerId || task.CreatedUser?.CreatedUserId;
        const taskProjId = resolveTaskProjectId(task, PRIMARY_PROJECT_ID);
        if (
          taskOwner === activeSharedInvitation.ownerUid &&
          taskProjId === activeSharedInvitation.projectId
        ) {
          const currentEmail = normalizeEmail(auth.currentUser?.email);
          const liveMember = sharedOwnerSettings?.members?.find(
            (m) =>
              (m.uid && m.uid === uid) ||
              (currentEmail && normalizeEmail(m.email) === currentEmail)
          );
          return getProjectRolePermissions(
            liveMember?.role ?? activeSharedInvitation.role,
            false
          );
        }
      }
      return resolveUserPermissionsForTask(
        task,
        uid,
        acceptedInvitations,
        PRIMARY_PROJECT_ID
      );
    },
    [
      acceptedInvitations,
      activeSharedInvitation,
      currentUserUid,
      sharedOwnerSettings?.members,
    ]
  );

  const activeProjectSettings = useMemo<ProjectSettingsState>(() => {
    if (activeSharedInvitation) {
      if (sharedOwnerSettings) {
        return sharedOwnerSettings;
      }
      return {
        ...projectSettings,
        projectName: activeSharedInvitation.projectName || "Shared project",
        projectDescription:
          activeSharedInvitation.projectDescription ||
          `Shared by ${
            activeSharedInvitation.ownerName || activeSharedInvitation.ownerEmail
          }`,
        isFavorite: false,
        members: [
          {
            id: `member_${activeSharedInvitation.receiverUid}`,
            uid: activeSharedInvitation.receiverUid,
            name: activeSharedInvitation.receiverName,
            email: activeSharedInvitation.receiverEmail,
            role: activeSharedInvitation.role,
            avatarColor: "#89A8F6",
            inviteStatus: "accepted",
          },
        ],
        updatedDate:
          activeSharedInvitation.respondedAt || activeSharedInvitation.createdAt,
      };
    }
    if (!activeExtraProject) return projectSettings;
    return {
      ...projectSettings,
      projectName: activeExtraProject.name,
      projectDescription: activeExtraProject.description,
      isFavorite: activeExtraProject.isFavorite,
      members: Array.isArray(activeExtraProject.members)
        ? activeExtraProject.members
        : [],
      updatedDate: activeExtraProject.updatedDate,
    };
  }, [
    activeExtraProject,
    activeSharedInvitation,
    projectSettings,
    sharedOwnerSettings,
  ]);

  const activeProjectMemberEmails = useMemo(() => {
    if (activeSharedInvitation) {
      return collectProjectMemberEmails(activeSharedInvitation.ownerEmail, [
        {
          id: activeSharedInvitation.receiverUid,
          uid: activeSharedInvitation.receiverUid,
          name: activeSharedInvitation.receiverName,
          email: activeSharedInvitation.receiverEmail,
          role: activeSharedInvitation.role,
          avatarColor: "#89A8F6",
          inviteStatus: "accepted",
        },
      ]);
    }
    return collectProjectMemberEmails(
      auth.currentUser?.email,
      activeProjectSettings.members
    );
  }, [activeProjectSettings.members, activeSharedInvitation]);

  const createProjectContext = useMemo(() => {
    const currentUser = auth.currentUser;
    if (navSection === "project_detail") {
      return {
        projectId: activeSharedInvitation
          ? activeSharedInvitation.projectId
          : activeProjectId,
        projectOwnerId: activeSharedInvitation
          ? activeSharedInvitation.ownerUid
          : currentUser?.uid,
        memberEmails: activeProjectMemberEmails,
      };
    }
    return {
      projectId: PRIMARY_PROJECT_ID,
      projectOwnerId: currentUser?.uid,
      memberEmails: collectProjectMemberEmails(
        currentUser?.email,
        projectSettings.members
      ),
    };
  }, [
    activeProjectId,
    activeProjectMemberEmails,
    activeSharedInvitation,
    navSection,
    projectSettings.members,
  ]);

  const resolveProjectMeta = useCallback(
    (projectId?: string, ownerUid?: string) => {
      const normalizedId = (projectId ?? "").trim() || PRIMARY_PROJECT_ID;
      const uid = currentUserUid || auth.currentUser?.uid || "";
      const isOtherOwner = Boolean(ownerUid && uid && ownerUid !== uid);

      const matched = isOtherOwner
        ? allProjects.find(
            (p) =>
              p.isShared &&
              p.ownerUid === ownerUid &&
              p.rawProjectId === normalizedId
          ) ??
          allProjects.find(
            (p) => p.id === normalizedId || p.rawProjectId === normalizedId
          )
        : allProjects.find((p) => !p.isShared && p.id === normalizedId) ??
          allProjects.find(
            (p) => p.id === normalizedId || p.rawProjectId === normalizedId
          );

      return {
        name:
          matched?.name || projectSettings.projectName || "Personal to-dos",
        iconColor: matched?.iconColor || "#89A8F6",
      };
    },
    [allProjects, currentUserUid, projectSettings.projectName]
  );

  const createProjectMeta = useMemo(
    () =>
      resolveProjectMeta(
        createProjectContext.projectId,
        createProjectContext.projectOwnerId
      ),
    [
      createProjectContext.projectId,
      createProjectContext.projectOwnerId,
      resolveProjectMeta,
    ]
  );

  const myCreatedTasks = useMemo(() => {
    const uid = currentUserUid || auth.currentUser?.uid || "";
    if (!uid) return [];
    return taskArray.filter((t) => t.CreatedUser?.CreatedUserId === uid);
  }, [currentUserUid, taskArray]);

  const scopedViewTasks = useMemo(() => {
    if (navSection === "my_tasks") return myCreatedTasks;
    if (navSection !== "project_detail") return taskArray;
    if (activeSharedInvitation) {
      return taskArray.filter((t) => {
        const taskOwner = t.projectOwnerId || t.CreatedUser?.CreatedUserId;
        return (
          taskOwner === activeSharedInvitation.ownerUid &&
          resolveTaskProjectId(t, PRIMARY_PROJECT_ID) ===
            activeSharedInvitation.projectId
        );
      });
    }
    const uid = currentUserUid || auth.currentUser?.uid || "";
    return taskArray.filter((t) => {
      const matchesProject =
        resolveTaskProjectId(t, PRIMARY_PROJECT_ID) === activeProjectId;
      if (!matchesProject) return false;
      if (!uid) return true;
      const taskOwner = t.projectOwnerId || t.CreatedUser?.CreatedUserId;
      return !taskOwner || taskOwner === uid;
    });
  }, [
    activeProjectId,
    activeSharedInvitation,
    currentUserUid,
    myCreatedTasks,
    navSection,
    taskArray,
  ]);

  const handleUpdateActiveProjectSettings = useCallback(
    (patch: Partial<ProjectSettingsState>) => {
      if (!activeProjectPermissions.canManageProject || activeSharedInvitation) {
        showTaskMessage(
          "Owner only",
          "Only the project owner (Project admin) can edit project settings and permissions."
        );
        return;
      }
      const currentUser = auth.currentUser;
      const syncMembersIfNeeded = (
        projectId: string,
        nextMembers?: ProjectSettingsState["members"]
      ) => {
        if (!currentUser?.uid || nextMembers === undefined) return;
        const nextEmails = collectProjectMemberEmails(
          currentUser.email,
          nextMembers
        );
        setTaskArray((prev) =>
          prev.map((t) => {
            const isOwner =
              t.projectOwnerId === currentUser.uid ||
              t.CreatedUser?.CreatedUserId === currentUser.uid;
            if (
              isOwner &&
              resolveTaskProjectId(t, PRIMARY_PROJECT_ID) === projectId
            ) {
              return {
                ...t,
                projectId,
                projectOwnerId: t.projectOwnerId || currentUser.uid,
                memberEmails: nextEmails,
              };
            }
            return t;
          })
        );
        void syncProjectMemberEmailsToTasks(
          db,
          taskArray,
          projectId,
          currentUser.uid,
          PRIMARY_PROJECT_ID,
          nextEmails
        );
        void syncMemberRolesToInvitations(
          db,
          currentUser.uid,
          projectId,
          nextMembers
        );
      };

      if (activeProjectId === PRIMARY_PROJECT_ID) {
        saveProjectSettings(patch);
        syncMembersIfNeeded(PRIMARY_PROJECT_ID, patch.members);
        return;
      }
      const nowMs = Date.now();
      const currentExtras = projectSettingsRef.current.extraProjects ?? [];
      const updatedExtras: ExtraProjectItem[] = currentExtras.map((ep) =>
        ep.id === activeProjectId
          ? {
              ...ep,
              name:
                typeof patch.projectName === "string"
                  ? patch.projectName
                  : ep.name,
              description:
                typeof patch.projectDescription === "string"
                  ? patch.projectDescription
                  : ep.description,
              isFavorite:
                patch.isFavorite !== undefined
                  ? patch.isFavorite
                  : ep.isFavorite,
              members:
                patch.members !== undefined ? patch.members : ep.members ?? [],
              updatedDate: nowMs,
            }
          : ep
      );
      const sharedPatch: Partial<ProjectSettingsState> = {
        extraProjects: updatedExtras,
      };
      if (patch.accessScope !== undefined)
        sharedPatch.accessScope = patch.accessScope;
      if (patch.notifyOnTaskAdd !== undefined)
        sharedPatch.notifyOnTaskAdd = patch.notifyOnTaskAdd;
      if (patch.collaboratorRole !== undefined)
        sharedPatch.collaboratorRole = patch.collaboratorRole;
      if (patch.workspaceRole !== undefined)
        sharedPatch.workspaceRole = patch.workspaceRole;
      if (patch.ownerRole !== undefined) sharedPatch.ownerRole = patch.ownerRole;
      saveProjectSettings(sharedPatch);
      syncMembersIfNeeded(activeProjectId, patch.members);
    },
    [
      activeProjectId,
      activeProjectPermissions.canManageProject,
      activeSharedInvitation,
      saveProjectSettings,
      taskArray,
    ]
  );

  const handleCreateProject = useCallback(
    (input: { name: string; description: string; iconColor: string }) => {
      const nowMs = Date.now();
      const newProject: ExtraProjectItem = {
        id: `proj_${nowMs}_${Math.random().toString(36).slice(2, 6)}`,
        name: input.name,
        description: input.description,
        iconColor: input.iconColor,
        isFavorite: false,
        members: [],
        updatedDate: nowMs,
      };
      const currentExtras = projectSettingsRef.current.extraProjects ?? [];
      saveProjectSettings({
        extraProjects: [...currentExtras, newProject],
      });
      pushCurrentNavToHistory({
        navSection: "project_detail",
        activeProjectId: newProject.id,
        viewMode: "list",
      });
      setActiveProjectId(newProject.id);
      setNavSection("project_detail");
      setViewMode("list");
    },
    [pushCurrentNavToHistory, saveProjectSettings]
  );

  const handleSelectProject = useCallback(
    (projectId: string) => {
      pushCurrentNavToHistory({
        navSection: "project_detail",
        activeProjectId: projectId,
      });
      setActiveProjectId(projectId);
      setNavSection("project_detail");
    },
    [pushCurrentNavToHistory]
  );

  const handleSelectNavSection = useCallback(
    (section: WorkspaceNavSection) => {
      // Slide in from the side of the tapped dock tab
      const DOCK_ORDER: WorkspaceNavSection[] = ["inbox", "my_tasks", "home", "projects"];
      const fromIdx = DOCK_ORDER.indexOf(currentNavStateRef.current.navSection);
      const toIdx = DOCK_ORDER.indexOf(section);
      if (fromIdx >= 0 && toIdx >= 0 && fromIdx !== toIdx) {
        setViewSwitchDirection(toIdx > fromIdx ? 1 : -1);
      }
      const nextView =
        section === "my_tasks" && currentNavStateRef.current.viewMode === "overview"
          ? "list"
          : currentNavStateRef.current.viewMode;
      pushCurrentNavToHistory({ navSection: section, viewMode: nextView });
      setNavSection(section);
      if (section === "my_tasks") {
        setViewMode((prev) => (prev === "overview" ? "list" : prev));
      }
    },
    [currentNavStateRef, pushCurrentNavToHistory]
  );

  const handleLogoutModule = useCallback(() => {
    setSidebarOpen(false);
    if (navigation.canGoBack()) {
      navigation.goBack();
    } else if (
      (navigation.getState?.()?.routeNames as string[] | undefined)?.includes(
        "Today"
      )
    ) {
      (navigation as any).navigate("Today");
    } else {
      navigation.navigate("MainTabs");
    }
  }, [navigation]);

  const readInboxIds = useMemo(
    () => projectSettings.readInboxIds ?? [],
    [projectSettings.readInboxIds]
  );
  const inboxClearedBeforeMs = projectSettings.inboxClearedBeforeMs ?? 0;

  const pruneReadInboxIds = useCallback(
    (ids: string[]) => {
      const deduped = Array.from(new Set(ids));
      const relevant =
        taskArray.length > 0
          ? deduped.filter((entry) =>
              taskArray.some(
                (t) =>
                  entry.startsWith(`od-${t.key}-`) ||
                  entry.startsWith(`cm-${t.key}-`) ||
                  entry.startsWith(`upd-${t.key}-`)
              )
            )
          : deduped;
      return relevant.slice(-200);
    },
    [taskArray]
  );

  const handleMarkInboxRead = useCallback(
    (id: string) => {
      if (readInboxIds.includes(id)) return;
      const nextIds = pruneReadInboxIds([...readInboxIds, id]);
      saveProjectSettings({ readInboxIds: nextIds });
    },
    [pruneReadInboxIds, readInboxIds, saveProjectSettings]
  );

  const handleMarkAllInboxRead = useCallback(
    (ids: string[]) => {
      const nextIds = pruneReadInboxIds([...readInboxIds, ...ids]);
      saveProjectSettings({
        readInboxIds: nextIds,
        inboxClearedBeforeMs: Date.now(),
      });
      if (mentionNotifications.length > 0) {
        void markAllMentionsRead(
          db,
          mentionNotifications.map((m) => m.id)
        );
      }
    },
    [mentionNotifications, pruneReadInboxIds, readInboxIds, saveProjectSettings]
  );

  const notificationsEnabled = Boolean(projectSettings.notificationsEnabled);

  const inboxNotifications = useMemo(
    () => buildInboxNotifications(taskArray, readInboxIds, inboxClearedBeforeMs),
    [inboxClearedBeforeMs, readInboxIds, taskArray]
  );

  // Hide mentions whose task was deleted or is no longer accessible (kept while tasks load).
  const visibleMentionNotifications = useMemo(() => {
    if (loading) return mentionNotifications;
    const taskKeys = new Set(taskArray.map((t) => t.key));
    return mentionNotifications.filter((m) => taskKeys.has(m.taskKey));
  }, [loading, mentionNotifications, taskArray]);

  const inboxAlertCount =
    inboxNotifications.length +
    pendingInvitations.length +
    visibleMentionNotifications.length;

  const handleRespondInvitation = useCallback(
    async (
      invite: ProjectInvitationItem,
      decision: "accepted" | "declined"
    ) => {
      const currentUid = auth.currentUser?.uid;
      if (!currentUid || respondingInviteId) return;
      setRespondingInviteId(invite.id);
      try {
        const res = await respondToProjectInvitation(
          db,
          invite,
          decision,
          currentUid,
          PRIMARY_PROJECT_ID
        );
        if (!res.ok) {
          showTaskMessage(
            "Couldn't update invitation",
            res.error || "Please try again."
          );
          return;
        }
        if (decision === "accepted") {
          showTaskMessage(
            "Joined project",
            `You are now a member of "${invite.projectName}".`
          );
          void fetchTasks();
        } else {
          showTaskMessage(
            "Invitation declined",
            `Declined invitation to "${invite.projectName}".`
          );
        }
      } catch (error) {
        showTaskMessage(
          "Action failed",
          error instanceof Error
            ? error.message
            : "Couldn't process invitation."
        );
      } finally {
        setRespondingInviteId(null);
      }
    },
    [fetchTasks, respondingInviteId]
  );

  useEffect(() => {
    let tasksUnsub: (() => void) | null = null;
    let projectUnsub: (() => void) | null = null;
    let inviteUnsub: (() => void) | null = null;
    let mentionUnsub: (() => void) | null = null;

    const detachAllListeners = () => {
      tasksUnsub?.();
      tasksUnsub = null;
      projectUnsub?.();
      projectUnsub = null;
      inviteUnsub?.();
      inviteUnsub = null;
      mentionUnsub?.();
      mentionUnsub = null;
    };

    const attachListenersForUser = (uid: string, email?: string | null) => {
      detachAllListeners();
      setLoading(true);
      tasksUnsub = subscribeToAccessibleTasksForUser(
        db,
        uid,
        email,
        (tasks) => {
          setTaskArray(tasks);
          setLoading(false);
        },
        () => {
          setLoading(false);
        }
      );
      projectUnsub = onSnapshot(
        doc(db, "TaskProject", uid),
        (snap) => {
          const data = snap.exists()
            ? (snap.data() as Partial<ProjectSettingsState>)
            : {};
          if (snap.exists()) {
            applyProjectSettingsData(data);
          }
          if (reconciledOwnedProjectsUidRef.current !== uid) {
            reconciledOwnedProjectsUidRef.current = uid;
            const currentExtras = Array.isArray(data.extraProjects)
              ? data.extraProjects
              : [];
            void reconcileMissingOwnedProjects(
              db,
              uid,
              currentExtras,
              PRIMARY_PROJECT_ID
            );
          }
        },
        (error) => {
          console.warn("TaskProject onSnapshot error:", error);
        }
      );
      inviteUnsub = subscribeToIncomingInvitations(
        db,
        uid,
        setIncomingInvitations
      );
      mentionUnsub = subscribeToUserMentions(db, uid, setMentionNotifications);
    };

    const authUnsub = onAuthStateChanged(auth, (user) => {
      const nextUid = user?.uid ?? "";
      setCurrentUserUid(nextUid);
      if (prevAuthUidRef.current !== nextUid) {
        prevAuthUidRef.current = nextUid;
        reconciledOwnedProjectsUidRef.current = "";
        projectSettingsRef.current = DEFAULT_PROJECT_SETTINGS;
        setProjectSettings(DEFAULT_PROJECT_SETTINGS);
        setActiveProjectId(PRIMARY_PROJECT_ID);
        setSharedOwnerState(null);
      }
      if (user?.uid) {
        attachListenersForUser(user.uid, user.email);
      } else {
        detachAllListeners();
        setTaskArray([]);
        setIncomingInvitations([]);
        setMentionNotifications([]);
        setLoading(false);
      }
    });

    return () => {
      detachAllListeners();
      authUnsub();
    };
  }, [applyProjectSettingsData]);

  const deleteAttachmentFromStorage = useCallback(
    async (attachmentURL?: string) => {
      if (!attachmentURL) return;
      try {
        const fileRef = ref(storage, attachmentURL);
        await deleteObject(fileRef);
      } catch (error) {
        console.warn("Failed to delete attachment:", attachmentURL, error);
      }
    },
    [storage]
  );

  const deleteRow = useCallback(
    async (rowKey: string, attachmentURL?: string) => {
      try {
        await deleteDoc(doc(db, "Task", rowKey));
        await deleteAttachmentFromStorage(attachmentURL);
        void cancelTaskReminder(rowKey);

        setTaskArray((previousTasks) =>
          previousTasks.filter((task) => task.key !== rowKey)
        );
        setRightPane((prev) =>
          (prev?.mode === "detail" || prev?.mode === "edit") &&
          prev.task.key === rowKey
            ? null
            : prev
        );

        showTaskMessage("Success", "Task deleted successfully.");
      } catch (error) {
        showTaskMessage(
          "Delete failed",
          error instanceof Error
            ? error.message
            : "Couldn't delete task. Please try again."
        );
      }
    },
    [deleteAttachmentFromStorage]
  );

  const confirmDelete = useCallback(
    (rowKey: string, attachmentURL?: string) => {
      const targetTask = taskArray.find((t) => t.key === rowKey);
      if (targetTask) {
        const perms = resolveLivePermissionsForTask(targetTask);
        if (!perms.canEditTasks) {
          showTaskMessage(
            "Permission restricted",
            `Your role (${perms.role}) does not allow deleting tasks in this project.`
          );
          return;
        }
      }
      if (Platform.OS === "web") {
        const confirmed = window.confirm(
          "Are you sure you want to delete this task?"
        );
        if (confirmed) {
          void deleteRow(rowKey, attachmentURL);
        }
      } else {
        Alert.alert(
          "Confirm delete",
          "Are you sure you want to delete this task?",
          [
            { text: "Cancel", style: "cancel" },
            {
              text: "Delete",
              style: "destructive",
              onPress: () => void deleteRow(rowKey, attachmentURL),
            },
          ]
        );
      }
    },
    [deleteRow, resolveLivePermissionsForTask, taskArray]
  );

  // Deletes an owned project: revokes its invitations first (so it can't be restored),
  // then deletes its tasks, then removes it from extraProjects.
  const deleteProject = useCallback(
    async (projectId: string) => {
      const uid = auth.currentUser?.uid;
      if (!uid) return;
      const projectTasks = taskArray.filter(
        (t) => resolveTaskProjectId(t, PRIMARY_PROJECT_ID) === projectId
      );
      try {
        await revokeProjectInvitations(db, uid, projectId);
        await Promise.all(
          projectTasks.map(async (t) => {
            await deleteDoc(doc(db, "Task", t.key));
            const urls = new Set<string>(
              [
                t.attachmentURL,
                ...(t.attachments ?? []).map((a) => a.url),
              ].filter((u): u is string => Boolean(u))
            );
            await Promise.all(
              Array.from(urls).map((u) => deleteAttachmentFromStorage(u))
            );
            void cancelTaskReminder(t.key);
          })
        );
        const deletedKeys = new Set(projectTasks.map((t) => t.key));
        setTaskArray((prev) => prev.filter((t) => !deletedKeys.has(t.key)));
        saveProjectSettings({
          extraProjects: (projectSettingsRef.current.extraProjects ?? []).filter(
            (ep) => ep.id !== projectId
          ),
        });
        navHistoryRef.current = navHistoryRef.current.filter(
          (entry) => entry.activeProjectId !== projectId
        );
        setRightPane(null);
        setActiveProjectId(PRIMARY_PROJECT_ID);
        setNavSection("home");
        showTaskMessage("Success", "Project deleted.");
      } catch (error) {
        showTaskMessage(
          "Delete failed",
          error instanceof Error
            ? error.message
            : "Couldn't delete project. Please try again."
        );
      }
    },
    [deleteAttachmentFromStorage, saveProjectSettings, taskArray]
  );

  const confirmDeleteProject = useCallback(() => {
    const project = (projectSettingsRef.current.extraProjects ?? []).find(
      (ep) => ep.id === activeProjectId
    );
    if (!project || !activeProjectPermissions.canManageProject) return;
    const taskCount = taskArray.filter(
      (t) => resolveTaskProjectId(t, PRIMARY_PROJECT_ID) === project.id
    ).length;
    const message = `Delete "${project.name}" and its ${taskCount} task${
      taskCount === 1 ? "" : "s"
    }? Members will lose access. This can't be undone.`;
    if (Platform.OS === "web") {
      if (window.confirm(message)) {
        void deleteProject(project.id);
      }
    } else {
      Alert.alert("Delete project", message, [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete",
          style: "destructive",
          onPress: () => void deleteProject(project.id),
        },
      ]);
    }
  }, [
    activeProjectId,
    activeProjectPermissions.canManageProject,
    deleteProject,
    taskArray,
  ]);

  const updateTaskStatusQuick = useCallback(
    async (item: TaskItem, nextStatus: string) => {
      const perms = resolveLivePermissionsForTask(item);
      if (!perms.canEditTasks) {
        showTaskMessage(
          "Permission restricted",
          `Your role (${perms.role}) does not allow updating task status.`
        );
        return;
      }
      const existingSteps: TaskStep[] = Array.isArray(item.steps)
        ? item.steps
        : [];
      let updatedSteps = existingSteps;
      let nextProgress = item.progressPercent ?? 0;

      if (nextStatus === "Completed") {
        updatedSteps = existingSteps.map((s) => ({ ...s, completed: true }));
        nextProgress = 100;
      } else if (nextStatus === "To Do") {
        updatedSteps = existingSteps.map((s) => ({ ...s, completed: false }));
        nextProgress = 0;
      } else if (nextStatus === "In Progress") {
        if (existingSteps.length > 0) {
          const doneCount = existingSteps.filter((s) => s.completed).length;
          if (doneCount === 0 || doneCount === existingSteps.length) {
            updatedSteps = existingSteps.map((s, idx) => ({
              ...s,
              completed: idx === 0,
            }));
          }
          const newDone = updatedSteps.filter((s) => s.completed).length;
          nextProgress = Math.round((newDone / updatedSteps.length) * 100);
        } else {
          nextProgress = 50;
        }
      }

      const now = Date.now();
      setTaskArray((prev) =>
        prev.map((t) =>
          t.key === item.key
            ? {
                ...t,
                status: nextStatus,
                steps: updatedSteps,
                progressPercent: nextProgress,
                updatedDate: now,
              }
            : t
        )
      );

      try {
        await updateDoc(doc(db, "Task", item.key), {
          status: nextStatus,
          steps: updatedSteps,
          progressPercent: nextProgress,
          updatedDate: now,
        });
        if (nextStatus === "Completed") {
          void cancelTaskReminder(item.key);
        } else if (notificationsEnabled) {
          void scheduleTaskReminder({ ...item, status: nextStatus });
        }
      } catch (error) {
        console.error("Failed to quick-update status:", error);
        void fetchTasks();
      }
    },
    [
      fetchTasks,
      notificationsEnabled,
      resolveLivePermissionsForTask,
    ]
  );

  const updateTaskFieldsQuick = useCallback(
    async (taskKey: string, updates: Partial<TaskItem>) => {
      const targetTask = taskArray.find((t) => t.key === taskKey);
      if (targetTask) {
        const perms = resolveLivePermissionsForTask(targetTask);
        if (!perms.canEditTasks) {
          showTaskMessage(
            "Permission restricted",
            `Your role (${perms.role}) does not allow editing tasks.`
          );
          return;
        }
      }
      const now = Date.now();
      const payload = { ...updates, updatedDate: now };

      setTaskArray((prev) =>
        prev.map((t) => (t.key === taskKey ? { ...t, ...payload } : t))
      );

      try {
        await updateDoc(doc(db, "Task", taskKey), payload as any);
      } catch (error) {
        console.error("Failed to quick-update task fields:", error);
        void fetchTasks();
      }
    },
    [fetchTasks, resolveLivePermissionsForTask, taskArray]
  );

  const createBoardTaskInline = useCallback(
    async (input: {
      taskTitle: string;
      status: string;
      priority?: string;
      effort?: string;
      estimatedMinutes?: number;
      category?: string;
      dueDate?: string;
      assigneeName?: string;
    }) => {
      if (
        navSection === "project_detail" &&
        !activeProjectPermissions.canEditTasks
      ) {
        showTaskMessage(
          "Permission restricted",
          `Your role (${activeProjectPermissions.role}) does not allow creating tasks in this project.`
        );
        return false;
      }
      const trimmedTitle = input.taskTitle.trim();
      if (!trimmedTitle) {
        showTaskMessage("Validation", "Please write a task name.");
        return false;
      }

      const currentUser = auth.currentUser;
      if (!currentUser) {
        showTaskMessage("Authentication", "Please log in to add a task.");
        return false;
      }

      try {
        const now = Date.now();
        const assigneeDisplayName =
          (input.assigneeName ?? "").trim() ||
          currentUser.displayName ||
          currentUser.email ||
          "User";

        const newTaskPayload: Omit<TaskItem, "key"> = {
          taskTitle: trimmedTitle,
          taskDescription: "",
          steps: [],
          category: (input.category ?? "").trim(),
          priority: (input.priority ?? "").trim(),
          effort: (input.effort ?? "").trim(),
          status: input.status || "To Do",
          recurrence: "None",
          dueDate: (input.dueDate ?? "").trim(),
          reminderTime: "09:00",
          estimatedMinutes: input.estimatedMinutes ?? 60,
          progressPercent: input.status === "Completed" ? 100 : 0,
          attachmentURL: "",
          startDate: now,
          updatedDate: now,
          comments: [],
          projectId: createProjectContext.projectId,
          projectOwnerId: createProjectContext.projectOwnerId || currentUser.uid,
          memberEmails: createProjectContext.memberEmails,
          CreatedUser: {
            CreatedUserId: currentUser.uid,
            CreatedUserName: assigneeDisplayName,
            CreatedUserPhoto: currentUser.photoURL || null,
          },
        };

        const docRef = await addDoc(collection(db, "Task"), newTaskPayload);
        const createdTask: TaskItem = { key: docRef.id, ...newTaskPayload };
        setTaskArray((prev) => [
          createdTask,
          ...prev.filter((t) => t.key !== createdTask.key),
        ]);
        if (notificationsEnabled) {
          void scheduleTaskReminder(createdTask);
        }
        return true;
      } catch (error) {
        console.error("Failed to create inline board task:", error);
        showTaskMessage(
          "Create failed",
          error instanceof Error ? error.message : "Couldn't add task."
        );
        return false;
      }
    },
    [
      activeProjectPermissions.canEditTasks,
      activeProjectPermissions.role,
      createProjectContext,
      navSection,
      notificationsEnabled,
    ]
  );

  const buildDetailParams = useCallback(
    (item: TaskItem): MainStackParamList["TaskDetail"] => ({
      key: item.key,
      taskTitle: item.taskTitle ?? "",
      taskDescription: item.taskDescription ?? "",
      steps: item.steps ?? [],
      category: item.category ?? "",
      priority: item.priority ?? "",
      status: item.status ?? "To Do",
      recurrence: item.recurrence ?? "None",
      dueDate: item.dueDate ?? "",
      reminderTime: item.reminderTime ?? "-",
      estimatedMinutes: item.estimatedMinutes ?? 0,
      progressPercent: item.progressPercent ?? 0,
      attachmentURL: item.attachmentURL ?? "",
      startDate: item.startDate ?? 0,
      updatedDate: item.updatedDate ?? 0,
      comments: item.comments ?? [],
      CreatedUser: item.CreatedUser,
    }),
    []
  );

  const buildEditParams = useCallback(
    (item: TaskItem): MainStackParamList["TaskEdit"] => ({
      key: item.key,
      taskTitle: item.taskTitle ?? "",
      taskDescription: item.taskDescription ?? "",
      steps: item.steps ?? [],
      category: item.category ?? "",
      priority: item.priority ?? "",
      status: item.status ?? "To Do",
      recurrence: item.recurrence ?? "None",
      dueDate: item.dueDate ?? "",
      reminderTime: item.reminderTime ?? "-",
      estimatedMinutes: item.estimatedMinutes ?? 0,
      progressPercent: item.progressPercent ?? 0,
      attachmentURL: item.attachmentURL ?? "",
      startDate: item.startDate ?? 0,
      updatedDate: item.updatedDate ?? 0,
      CreatedUser: item.CreatedUser,
    }),
    []
  );

  const openDetailPane = useCallback((item: TaskItem) => {
    editOpenedFromDetailRef.current = false;
    setRightPane({ mode: "detail", task: item });
    setIsPaneFullScreen(false);
    setDraftAddTask(null);
  }, []);

  const openEditPane = useCallback(
    (item: TaskItem) => {
      const perms = resolveLivePermissionsForTask(item);
      if (!perms.canEditTasks) {
        showTaskMessage(
          "Permission restricted",
          `Your role (${perms.role}) does not allow editing tasks.`
        );
        return;
      }
      setRightPane((prev) => {
        editOpenedFromDetailRef.current =
          prev?.mode === "detail" && prev.task.key === item.key;
        return { mode: "edit", task: item };
      });
      setIsPaneFullScreen(false);
      setDraftAddTask(null);
    },
    [resolveLivePermissionsForTask]
  );

  const openAddPane = useCallback(
    (prefill?: string | TaskAddPrefill) => {
      if (
        navSection === "project_detail" &&
        !activeProjectPermissions.canEditTasks
      ) {
        showTaskMessage(
          "Permission restricted",
          `Your role (${activeProjectPermissions.role}) does not allow creating tasks in this project.`
        );
        return;
      }
      const normalized: TaskAddPrefill =
        typeof prefill === "string" ? { dueDate: prefill } : prefill ?? {};
      const hasRichPrefill = Boolean(
        typeof prefill === "object" &&
          prefill !== null &&
          (prefill.title ||
            prefill.description ||
            prefill.priority ||
            prefill.effort ||
            prefill.category ||
            prefill.dueTime ||
            prefill.status ||
            prefill.recurrence ||
            (Array.isArray(prefill.steps) && prefill.steps.length > 0))
      );

      setRightPane((prev) => {
        if (prev?.mode === "add" && !hasRichPrefill) {
          return {
            ...prev,
            prefillDueDate: normalized.dueDate,
          };
        }
        return {
          mode: "add",
          prefillDueDate: normalized.dueDate,
          prefillTitle: normalized.title,
          prefillDescription: normalized.description,
          prefillPriority: normalized.priority,
          prefillEffort: normalized.effort,
          prefillCategory: normalized.category,
          prefillDueTime: normalized.dueTime,
          prefillStatus: normalized.status,
          prefillRecurrence: normalized.recurrence,
          prefillRecurrenceDays: normalized.recurrenceDays,
          prefillSteps: normalized.steps,
          sessionId: Date.now(),
        };
      });
      setIsPaneFullScreen(false);
      setDraftAddTask((prev) => ({
        title: normalized.title ?? (hasRichPrefill ? "" : prev?.title || ""),
        dueDate: normalized.dueDate || "",
      }));
    },
    [
      activeProjectPermissions.canEditTasks,
      activeProjectPermissions.role,
      navSection,
    ]
  );

  const handleCloseRightPane = useCallback(() => {
    editOpenedFromDetailRef.current = false;
    setRightPane(null);
    setIsPaneFullScreen(false);
    setDraftAddTask(null);
  }, []);

  const handleTogglePaneFullScreen = useCallback(() => {
    setIsPaneFullScreen((prev) => !prev);
  }, []);

  const handleTaskCreatedInPane = useCallback(
    (newTask: TaskItem) => {
      setTaskArray((prev) => [
        newTask,
        ...prev.filter((t) => t.key !== newTask.key),
      ]);
      setRightPane(null);
      setIsPaneFullScreen(false);
      setDraftAddTask(null);
      if (notificationsEnabled) {
        void scheduleTaskReminder(newTask);
      }
    },
    [notificationsEnabled]
  );

  const handleTaskSavedInPane = useCallback(
    (updatedTask: TaskItem) => {
      setTaskArray((prev) =>
        prev.map((t) =>
          t.key === updatedTask.key ? { ...t, ...updatedTask } : t
        )
      );
      setRightPane(null);
      setIsPaneFullScreen(false);
      setDraftAddTask(null);
      if (notificationsEnabled) {
        if (updatedTask.status === "Completed") {
          void cancelTaskReminder(updatedTask.key);
        } else {
          void scheduleTaskReminder(updatedTask);
        }
      }
    },
    [notificationsEnabled]
  );

  const handleTaskUpdatedInPane = useCallback(
    (taskKey: string, updates: { comments: TaskComment[] }) => {
      setTaskArray((prev) =>
        prev.map((t) => (t.key === taskKey ? { ...t, ...updates } : t))
      );
      setRightPane((prev) =>
        prev?.mode === "detail" && prev.task.key === taskKey
          ? { ...prev, task: { ...prev.task, ...updates } }
          : prev
      );
    },
    []
  );

  // Configure expo-notifications foreground handler and check initial OS permission
  useEffect(() => {
    configureTaskNotificationHandler();
    let mounted = true;
    void getTaskNotificationPermissionStatus().then((status) => {
      if (mounted) setNotificationPermission(status);
    });
    void getScheduledTaskReminderCount().then((count) => {
      if (mounted) setScheduledReminderCount(count);
    });
    return () => {
      mounted = false;
    };
  }, []);

  // Sync OS app icon badge count with unread Inbox alerts
  useEffect(() => {
    void syncInboxBadgeCount(notificationsEnabled ? inboxAlertCount : 0);
  }, [inboxAlertCount, notificationsEnabled]);

  // Pop up local OS notification banners for all new unread Inbox items (Invitations, @Mentions, Overdue, Comments, Recent updates)
  useEffect(() => {
    if (!notificationsEnabled || notificationPermission !== "granted") return;
    const invitationAlerts = pendingInvitations.map((inv) => ({
      id: `inv-${inv.id}`,
      kind: "invitation" as const,
      title: `Join "${inv.projectName}"`,
      subtitle: `${inv.ownerName} (${inv.ownerEmail}) invited you as ${inv.role}. Tap to respond in Inbox.`,
      invitationId: inv.id,
    }));
    const mentionAlerts = visibleMentionNotifications.map((m) => ({
      id: `mnt-${m.id}`,
      kind: "mention" as const,
      title: `${m.senderName} mentioned you in ${m.taskTitle}`,
      subtitle: m.commentText,
      taskKey: m.taskKey,
      mentionId: m.id,
    }));
    const combined = [
      ...invitationAlerts,
      ...mentionAlerts,
      ...inboxNotifications,
    ];
    if (combined.length === 0) return;
    void notifyNewInboxItems(combined, notifiedInboxIdsRef.current);
  }, [
    inboxNotifications,
    notificationPermission,
    notificationsEnabled,
    pendingInvitations,
    visibleMentionNotifications,
  ]);

  // Reconcile scheduled local task reminders whenever tasks or setting change
  useEffect(() => {
    let active = true;
    void syncAllTaskReminders(taskArray, notificationsEnabled).then((count) => {
      if (active) setScheduledReminderCount(count);
    });
    return () => {
      active = false;
    };
  }, [notificationsEnabled, taskArray]);

  // Handle notification tap -> open matching task detail and mark Inbox item / @mention read
  const openNotificationTarget = useCallback(
    (payload: TaskNotificationPayload) => {
      if (payload.mentionId) {
        void markMentionRead(db, payload.mentionId);
      }
      if (payload.inboxId && !payload.mentionId) {
        handleMarkInboxRead(payload.inboxId);
      }
      if (payload.taskKey) {
        const matched = taskArray.find((t) => t.key === payload.taskKey);
        if (matched) {
          setNavSection("inbox");
          openDetailPane(matched);
          return true;
        }
        return false;
      }
      setNavSection("inbox");
      return true;
    },
    [handleMarkInboxRead, openDetailPane, taskArray]
  );

  const handleOpenMention = useCallback(
    async (mention: TaskMentionNotificationItem) => {
      void markMentionRead(db, mention.id);
      const localMatch = taskArray.find((t) => t.key === mention.taskKey);
      if (localMatch) {
        openDetailPane(localMatch);
        return;
      }
      try {
        const snap = await getDoc(doc(db, "Task", mention.taskKey));
        if (snap.exists()) {
          const loaded: TaskItem = {
            key: snap.id,
            ...(snap.data() as Omit<TaskItem, "key">),
          };
          setTaskArray((prev) =>
            prev.some((t) => t.key === loaded.key) ? prev : [loaded, ...prev]
          );
          openDetailPane(loaded);
          return;
        }
      } catch (error) {
        console.warn("Failed to load mentioned task:", mention.taskKey, error);
      }
      showTaskMessage(
        "Task unavailable",
        `Could not open "${mention.taskTitle}". It may have been deleted.`
      );
    },
    [openDetailPane, taskArray]
  );

  useTaskNotificationResponses((payload) => {
    const handled = openNotificationTarget(payload);
    if (!handled) {
      pendingNotificationRef.current = payload;
    }
  });

  useEffect(() => {
    if (!pendingNotificationRef.current || taskArray.length === 0) return;
    const payload = pendingNotificationRef.current;
    if (openNotificationTarget(payload)) {
      pendingNotificationRef.current = null;
    }
  }, [openNotificationTarget, taskArray]);

  const handleToggleNotifications = useCallback(async () => {
    if (Platform.OS === "web") {
      showTaskMessage(
        "Device alerts",
        "Local push notifications are supported on iOS and Android devices."
      );
      return;
    }

    if (notificationsEnabled && notificationPermission === "granted") {
      saveProjectSettings({ notificationsEnabled: false });
      const count = await syncAllTaskReminders(taskArray, false);
      setScheduledReminderCount(count);
      await syncInboxBadgeCount(0);
      return;
    }

    const status = await requestTaskNotificationPermissions();
    setNotificationPermission(status);
    if (status !== "granted") {
      showTaskMessage(
        "Permission required",
        "Please enable notifications for this app in your device settings to receive Inbox and task reminders."
      );
      return;
    }

    notifiedInboxIdsRef.current.clear();
    saveProjectSettings({ notificationsEnabled: true });
    const count = await syncAllTaskReminders(taskArray, true);
    setScheduledReminderCount(count);
    await syncInboxBadgeCount(inboxAlertCount);
  }, [
    inboxAlertCount,
    notificationPermission,
    notificationsEnabled,
    saveProjectSettings,
    taskArray,
  ]);

  const handleSendTestNotification = useCallback(async () => {
    const sent = await triggerInboxLocalNotification({
      title: "Task Inbox alert",
      body:
        inboxAlertCount > 0
          ? `You have ${inboxAlertCount} unread Inbox ${
              inboxAlertCount === 1 ? "alert" : "alerts"
            }. Tap to view.`
          : "Inbox notifications are active and working!",
      data: {
        taskKey: taskArray[0]?.key,
        kind: "test",
      },
    });
    if (!sent) {
      showTaskMessage(
        "Notification unavailable",
        "Enable notifications on an iOS or Android device to preview alerts."
      );
    }
  }, [inboxAlertCount, taskArray]);

  const syncTasksToPersonalCalendar = useCallback(
    async (
      targetTask?: TaskItem,
      selectedDateStr?: string,
      cursorDate?: Date
    ) => {
      const refDateStr = selectedDateStr || formatDateToDDMMYYYY(new Date());
      const refCursor = cursorDate || new Date();

      const selectedDateTasks = taskArray.filter(
        (t) => (t.dueDate ?? "").trim() === refDateStr
      );
      const activeMonthSuffix = `/${String(refCursor.getMonth() + 1).padStart(
        2,
        "0"
      )}/${refCursor.getFullYear()}`;
      const activeMonthTasks = taskArray.filter((t) =>
        (t.dueDate ?? "").trim().endsWith(activeMonthSuffix)
      );

      const tasksToSync: TaskItem[] = targetTask
        ? [targetTask]
        : selectedDateTasks.length > 0
        ? selectedDateTasks
        : activeMonthTasks.length > 0
        ? activeMonthTasks
        : taskArray.slice(0, 5);

      if (tasksToSync.length === 0) {
        showTaskMessage(
          "No tasks to sync",
          "Add a task first before syncing to your personal calendar."
        );
        return;
      }

      setSyncingCalendar(true);
      try {
        if (
          Platform.OS !== "web" &&
          typeof Calendar.requestCalendarPermissions === "function"
        ) {
          const { status } = await Calendar.requestCalendarPermissions();
          if (status !== "granted") {
            showTaskMessage(
              "Permission required",
              "Please grant calendar permission to sync tasks to your personal calendar."
            );
            return;
          }

          let targetCalendar: Calendar.ExpoCalendar | null = null;
          if (
            Platform.OS === "ios" &&
            typeof Calendar.getDefaultCalendarSync === "function"
          ) {
            try {
              targetCalendar = Calendar.getDefaultCalendarSync();
            } catch {
              targetCalendar = null;
            }
          }

          if (!targetCalendar) {
            const calendars = await Calendar.getCalendars(
              Calendar.EntityTypes.EVENT
            );
            targetCalendar =
              calendars.find((c) => c.allowsModifications && c.isPrimary) ||
              calendars.find((c) => c.allowsModifications) ||
              calendars[0] ||
              null;
          }

          if (!targetCalendar) {
            targetCalendar = await Calendar.createCalendar({
              title: "Task Management calendar",
              color: "#E75246",
              entityType: Calendar.EntityTypes.EVENT,
            });
          }

          let createdCount = 0;
          for (const task of tasksToSync) {
            const { startDate, endDate } = parseTaskDateTimeRange(task);
            await targetCalendar.createEvent({
              title: `[${task.category || "Task"}] ${
                task.taskTitle || "Untitled task"
              }`,
              notes: `${task.taskDescription || ""}\nPriority: ${
                task.priority || "Low"
              } | Status: ${task.status || "To Do"}`,
              startDate,
              endDate,
            });
            createdCount += 1;
          }

          showTaskMessage(
            "Synced to personal calendar",
            `Successfully synced ${createdCount} ${
              createdCount === 1 ? "task" : "tasks"
            } to "${targetCalendar.title || "Device Calendar"}".`
          );
          return;
        }
        throw new Error("EXPO_GO_OR_WEB_FALLBACK");
      } catch {
        const primaryTask = tasksToSync[0];
        const gcalUrl = buildGoogleCalendarUrl(primaryTask);
        try {
          await Linking.openURL(gcalUrl);
        } catch {
          showTaskMessage(
            "Personal calendar sync",
            `Prepared calendar event for "${
              primaryTask.taskTitle || "Task"
            }" (${primaryTask.dueDate || refDateStr}).`
          );
        }
      } finally {
        setSyncingCalendar(false);
      }
    },
    [taskArray]
  );

  const activeDetailTask = useMemo(() => {
    if (rightPane?.mode !== "detail") return null;
    return (
      taskArray.find((t) => t.key === rightPane.task.key) ?? rightPane.task
    );
  }, [rightPane, taskArray]);

  const activeDetailPermissions = useMemo(() => {
    if (!activeDetailTask) {
      return getProjectRolePermissions("Project admin", true);
    }
    return resolveLivePermissionsForTask(activeDetailTask);
  }, [activeDetailTask, resolveLivePermissionsForTask]);

  const activeMentionCandidates = useMemo<MentionCandidate[]>(() => {
    const list: MentionCandidate[] = [];
    if (activeProjectOwnerInfo) {
      list.push({
        uid: activeProjectOwnerInfo.uid,
        name: activeProjectOwnerInfo.name,
        email: activeProjectOwnerInfo.email,
      });
    } else {
      const cu = auth.currentUser;
      if (cu?.uid) {
        list.push({
          uid: cu.uid,
          name:
            cu.displayName || (cu.email ? cu.email.split("@")[0] : "Owner"),
          email: cu.email || "",
        });
      }
    }
    (activeProjectSettings.members ?? []).forEach((m) => {
      if (m.inviteStatus === "pending") return;
      list.push({
        uid: m.uid,
        name: m.name,
        email: m.email,
      });
    });
    if (activeDetailTask?.CreatedUser?.CreatedUserId) {
      list.push({
        uid: activeDetailTask.CreatedUser.CreatedUserId,
        name: activeDetailTask.CreatedUser.CreatedUserName || "",
        email: "",
      });
    }
    return list;
  }, [activeDetailTask, activeProjectOwnerInfo, activeProjectSettings.members]);

  const activeEditTask = useMemo(() => {
    if (rightPane?.mode !== "edit") return null;
    return (
      taskArray.find((t) => t.key === rightPane.task.key) ?? rightPane.task
    );
  }, [rightPane, taskArray]);

  const isSplitPaneOpen = Boolean(rightPane && !isPaneFullScreen && !isMobile);
  const isWideSidebarScreen = isDesktop;
  const effectiveViewMode =
    isMobile && viewMode === "schedule" ? "list" : viewMode;
  const isActiveTimelineFullScreen =
    !isMobile &&
    (navSection === "project_detail" || navSection === "my_tasks") &&
    effectiveViewMode === "schedule" &&
    isTimelineFullScreen;

  const handleRegisterBoardControls = useCallback(
    (fn: (() => void) | null) => {
      boardControlsTriggerRef.current = fn;
    },
    []
  );

  const handleRegisterCalendarToday = useCallback(
    (fn: (() => void) | null) => {
      calendarTodayTriggerRef.current = fn;
    },
    []
  );

  // Shared Stage 2 Priority Insights (zero-cost on-device baseline + cached Gemini AI overlay)
  const scopedTasksFingerprint = useMemo(
    () => buildTaskFingerprint(scopedViewTasks),
    [scopedViewTasks]
  );

  const effectivePriorityInsights = useMemo<PriorityInsightsResult>(() => {
    if (
      aiPriorityResult &&
      aiPriorityResult.fingerprint === scopedTasksFingerprint
    ) {
      return aiPriorityResult;
    }
    return buildOnDevicePriorityInsights(scopedViewTasks);
  }, [aiPriorityResult, scopedTasksFingerprint, scopedViewTasks]);

  const handleOpenSmartScheduler = useCallback((taskKey?: string) => {
    setSmartScheduleInitialTaskKey(taskKey ?? null);
    setShowSmartScheduleSheet(true);
  }, []);

  const handleRunAIRank = useCallback(async () => {
    setIsRankingAI(true);
    try {
      const result = await rankTasksWithAI(scopedViewTasks);
      setAiPriorityResult(result);
    } finally {
      setIsRankingAI(false);
    }
  }, [scopedViewTasks]);

  const handleApplyFreeSlot = useCallback(
    async (task: TaskItem, slot: FreeSlotRecommendation) => {
      await updateTaskFieldsQuick(task.key, {
        taskStartDate: slot.dateStr,
        dueDate: slot.dateStr,
        startTime: slot.startTime,
        dueTime: slot.endTime,
        reminderTime: slot.startTime,
        estimatedMinutes: slot.durationMinutes,
      });
    },
    [updateTaskFieldsQuick]
  );

  const handleOpenAICapture = useCallback(() => {
    if (
      navSection === "project_detail" &&
      !activeProjectPermissions.canEditTasks
    ) {
      showTaskMessage(
        "Permission restricted",
        `Your role (${activeProjectPermissions.role}) does not allow creating tasks in this project.`
      );
      return;
    }
    setShowAICaptureSheet(true);
  }, [
    activeProjectPermissions.canEditTasks,
    activeProjectPermissions.role,
    navSection,
  ]);

  const handleCreateTaskFromAICapture = useCallback(
    async (parsed: ParsedNLPCompositeTask): Promise<boolean> => {
      const trimmedTitle = parsed.taskTitle.trim();
      if (!trimmedTitle) {
        showTaskMessage("Validation", "Please provide a task title.");
        return false;
      }
      const currentUser = auth.currentUser;
      if (!currentUser) {
        showTaskMessage("Authentication", "Please log in to add a task.");
        return false;
      }

      try {
        const now = Date.now();
        const assigneeDisplayName =
          currentUser.displayName || currentUser.email || "User";

        const newTaskPayload: Omit<TaskItem, "key"> = {
          taskTitle: trimmedTitle,
          taskDescription: parsed.taskDescription.trim(),
          steps: parsed.steps,
          category: parsed.category.trim(),
          priority: parsed.priority.trim() || "Medium",
          effort: parsed.effort.trim() || "Medium",
          status: "To Do",
          recurrence: parsed.recurrence || "None",
          recurrenceDays:
            parsed.recurrence === "Weekly" ? parsed.recurrenceDays : [],
          taskStartDate: parsed.taskStartDate || parsed.dueDate || "",
          startTime: parsed.startTime || "",
          dueDate: parsed.dueDate || "",
          dueTime: parsed.dueTime || "",
          reminderTime: parsed.reminderTime || parsed.dueTime || "09:00",
          estimatedMinutes: parsed.estimatedMinutes || 60,
          progressPercent: 0,
          attachmentURL: "",
          startDate: now,
          updatedDate: now,
          comments: [],
          projectId: createProjectContext.projectId,
          projectOwnerId:
            createProjectContext.projectOwnerId || currentUser.uid,
          memberEmails: createProjectContext.memberEmails,
          CreatedUser: {
            CreatedUserId: currentUser.uid,
            CreatedUserName: assigneeDisplayName,
            CreatedUserPhoto: currentUser.photoURL || null,
          },
        };

        const docRef = await addDoc(collection(db, "Task"), newTaskPayload);
        const createdTask: TaskItem = { key: docRef.id, ...newTaskPayload };
        setTaskArray((prev) => [
          createdTask,
          ...prev.filter((t) => t.key !== createdTask.key),
        ]);
        if (notificationsEnabled) {
          void scheduleTaskReminder(createdTask);
        }
        return true;
      } catch (error) {
        console.error("Failed to create task from AI Capture:", error);
        showTaskMessage(
          "Create failed",
          error instanceof Error ? error.message : "Couldn't add task."
        );
        return false;
      }
    },
    [createProjectContext, notificationsEnabled]
  );

  const handleOpenAICaptureInForm = useCallback(
    (parsed: ParsedNLPCompositeTask) => {
      openAddPane({
        title: parsed.taskTitle,
        description: parsed.taskDescription,
        priority: parsed.priority,
        effort: parsed.effort,
        estimatedMinutes: parsed.estimatedMinutes,
        category: parsed.category,
        dueDate: parsed.dueDate,
        dueTime: parsed.dueTime,
        status: "To Do",
        recurrence: parsed.recurrence,
        recurrenceDays: parsed.recurrenceDays,
        steps: parsed.steps,
      });
    },
    [openAddPane]
  );

  // Mobile Swipe-Right & Hardware Back Navigation across all internal interfaces
  const handleMobileBack = useCallback(() => {
    if (showAICaptureSheet) {
      setShowAICaptureSheet(false);
      return;
    }
    if (showSmartScheduleSheet) {
      setShowSmartScheduleSheet(false);
      return;
    }
    if (showCreateProjectModal) {
      setShowCreateProjectModal(false);
      return;
    }
    if (showMobileShareModal) {
      setShowMobileShareModal(false);
      return;
    }
    if (rightPane) {
      if (rightPane.mode === "edit" && editOpenedFromDetailRef.current) {
        editOpenedFromDetailRef.current = false;
        setRightPane({
          mode: "detail",
          task: activeEditTask ?? rightPane.task,
        });
        return;
      }
      handleCloseRightPane();
      return;
    }
    const prevEntry = navHistoryRef.current.pop();
    if (prevEntry) {
      setViewSwitchDirection(-1);
      setNavSection(prevEntry.navSection);
      setActiveProjectId(prevEntry.activeProjectId);
      setViewMode(prevEntry.viewMode);
      return;
    }
    handleLogoutModule();
  }, [
    activeEditTask,
    handleCloseRightPane,
    handleLogoutModule,
    rightPane,
    showAICaptureSheet,
    showCreateProjectModal,
    showMobileShareModal,
    showSmartScheduleSheet,
  ]);

  useEffect(() => {
    if (!isDesktopShell) {
      setTasksBridge(null);
      return;
    }
    setTasksBridge({
      activeSection: navSection,
      activeProjectId,
      inboxAlertCount,
      projects: allProjects.map((p) => ({
        id: p.id,
        name: p.name,
        iconColor: p.iconColor,
        isShared: p.isShared,
      })),
      onSelectSection: handleSelectNavSection,
      onSelectProject: handleSelectProject,
      onOpenCreateProject: () => setShowCreateProjectModal(true),
      onOpenCreateTask: () => openAddPane(),
    });
    return () => setTasksBridge(null);
  }, [
    activeProjectId,
    allProjects,
    handleSelectNavSection,
    handleSelectProject,
    inboxAlertCount,
    isDesktopShell,
    navSection,
    openAddPane,
    setTasksBridge,
  ]);

  useEffect(() => {
    if (Platform.OS !== "android") return;
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      handleMobileBack();
      return true;
    });
    return () => sub.remove();
  }, [handleMobileBack]);

  return (
    <Layout edges={isMobile ? ["top", "left", "right"] : undefined}>
      <StatusBar style={isDarkmode ? "light" : "dark"} />
      {/* Desktop/Tablet Top Bar (768px-959px) or Compact Mobile Header (< 768px); hidden on >= 960px where DesktopAppShell provides the unified Asana top bar */}
      {!isActiveTimelineFullScreen && !(isMobile && rightPane) && !isDesktopShell ? (
        isMobile ? (
          <TaskMobileTopHeader
            navSection={navSection}
            activeProjectId={activeProjectId}
            projectName={activeProjectSettings.projectName}
            projects={allProjects}
            taskCount={
              navSection === "my_tasks"
                ? myCreatedTasks.length
                : scopedViewTasks.length
            }
            isDarkmode={Boolean(isDarkmode)}
            themeColors={themeColors}
            onToggleTheme={() => setTheme(isDarkmode ? "light" : "dark")}
            onSelectProject={handleSelectProject}
            onOpenCreateProject={() => setShowCreateProjectModal(true)}
            onRenameProject={(nextName) =>
              handleUpdateActiveProjectSettings({ projectName: nextName })
            }
            onOpenShareModal={() => setShowMobileShareModal(true)}
            onLogoutModule={handleLogoutModule}
          />
        ) : (
          <TaskTopGlobalBar
            sidebarOpen={sidebarOpen}
            isDarkmode={Boolean(isDarkmode)}
            themeColors={themeColors}
            taskArray={taskArray}
            projects={allProjects}
            onToggleSidebar={() => setSidebarOpen((prev) => !prev)}
            onToggleTheme={() => setTheme(isDarkmode ? "light" : "dark")}
            onCreateTask={() => openAddPane()}
            onOpenCreateProject={() => setShowCreateProjectModal(true)}
            onSelectTask={openDetailPane}
            onSelectProject={handleSelectProject}
          />
        )
      ) : null}

      <View
        style={[
          styles.splitWorkspace,
          { backgroundColor: themeColors.pageBackground },
        ]}
      >
        {/* Main Collapsible Sidebar Navigation (Tablet 768px-959px; Desktop >= 960px uses unified DesktopAppShell drawer) */}
        {!isMobile && !isActiveTimelineFullScreen && !isDesktopShell ? (
          <TaskSidebarNav
            open={sidebarOpen}
            isWideScreen={isWideSidebarScreen}
            activeSection={navSection}
            activeProjectId={activeProjectId}
            projects={allProjects}
            inboxAlertCount={inboxAlertCount}
            isDarkmode={Boolean(isDarkmode)}
            onSelectSection={handleSelectNavSection}
            onSelectProject={handleSelectProject}
            onOpenCreateProject={() => setShowCreateProjectModal(true)}
            onCloseDrawer={() => setSidebarOpen(false)}
            onLogoutModule={handleLogoutModule}
          />
        ) : null}

        {!(rightPane && isPaneFullScreen) ? (
          <View
            onTouchStart={() => {
              if (Platform.OS !== "web" && isWideSidebarScreen && sidebarOpen) {
                setSidebarOpen(false);
              }
            }}
            style={[
              styles.leftWorkspacePane,
              {
                backgroundColor: themeColors.pageBackground,
                display: isMobile && rightPane ? "none" : "flex",
              },
            ]}
          >
            <AnimatedSectionTransition
              slideDirection={viewSwitchDirection}
              transitionKey={`${navSection}-${
                navSection === "project_detail" || navSection === "my_tasks"
                  ? `${activeProjectId}-${effectiveViewMode}`
                  : "section"
              }`}
            >
            {navSection === "home" ? (
              <TaskHomeSection
                taskArray={myCreatedTasks}
                projects={allProjects}
                themeColors={themeColors}
                onToggleStatus={updateTaskStatusQuick}
                onOpenDetail={openDetailPane}
                onSelectProject={handleSelectProject}
                onOpenCreateProject={() => setShowCreateProjectModal(true)}
                onCreateTask={() => openAddPane()}
              />
            ) : navSection === "inbox" ? (
              <TaskInboxSection
                taskArray={taskArray}
                themeColors={themeColors}
                readIds={readInboxIds}
                clearedBeforeMs={inboxClearedBeforeMs}
                pendingInvitations={pendingInvitations}
                respondingInviteId={respondingInviteId}
                onAcceptInvitation={(inv) =>
                  void handleRespondInvitation(inv, "accepted")
                }
                onDeclineInvitation={(inv) =>
                  void handleRespondInvitation(inv, "declined")
                }
                mentionNotifications={visibleMentionNotifications}
                onOpenMention={(mention) => void handleOpenMention(mention)}
                notificationsEnabled={notificationsEnabled}
                notificationPermission={notificationPermission}
                scheduledReminderCount={scheduledReminderCount}
                onToggleNotifications={() => void handleToggleNotifications()}
                onSendTestNotification={() => void handleSendTestNotification()}
                onMarkRead={handleMarkInboxRead}
                onMarkAllRead={handleMarkAllInboxRead}
                onOpenDetail={openDetailPane}
              />
            ) : navSection === "projects" ? (
              <TaskProjectsSection
                projects={allProjects}
                projectSettings={projectSettings}
                themeColors={themeColors}
                onSelectProject={handleSelectProject}
                onOpenCreateProject={() => setShowCreateProjectModal(true)}
              />
            ) : (
              <>
                {/* Desktop/Tablet Section Header & View Tabs (Mobile uses Floating View Switcher) */}
                {!isMobile && !isActiveTimelineFullScreen ? (
                  navSection === "my_tasks" ? (
                    <TaskMyTasksHeader
                      viewMode={viewMode}
                      taskCount={myCreatedTasks.length}
                      themeColors={themeColors}
                      onSelectViewMode={handleSelectViewMode}
                      onNavigateAdd={() => openAddPane()}
                    />
                  ) : (
                    <TaskProjectHeader
                      projectId={
                        activeSharedInvitation
                          ? activeSharedInvitation.projectId
                          : activeProjectId
                      }
                      projectSettings={activeProjectSettings}
                      viewMode={viewMode}
                      themeColors={themeColors}
                      iconColor={
                        activeSharedInvitation?.projectIconColor ??
                        activeExtraProject?.iconColor ??
                        "#89A8F6"
                      }
                      canManageProject={
                        activeProjectPermissions.canManageProject
                      }
                      currentUserRole={activeProjectPermissions.role}
                      projectOwner={activeProjectOwnerInfo}
                      onSelectViewMode={handleSelectViewMode}
                      onUpdateSettings={handleUpdateActiveProjectSettings}
                      onNavigateAdd={() => openAddPane()}
                      onDeleteProject={
                        activeExtraProject &&
                        !activeSharedInvitation &&
                        activeProjectPermissions.canManageProject
                          ? confirmDeleteProject
                          : undefined
                      }
                    />
                  )
                ) : null}

                {loading ? (
                  <Text style={styles.center}>Loading tasks...</Text>
                ) : effectiveViewMode === "overview" &&
                  navSection === "project_detail" ? (
                  <TaskOverviewView
                    projectId={
                      activeSharedInvitation
                        ? activeSharedInvitation.projectId
                        : activeProjectId
                    }
                    projectIconColor={
                      activeSharedInvitation?.projectIconColor ??
                      activeExtraProject?.iconColor ??
                      "#89A8F6"
                    }
                    projectSettings={activeProjectSettings}
                    taskArray={scopedViewTasks}
                    themeColors={themeColors}
                    canManageProject={activeProjectPermissions.canManageProject}
                    canEditTasks={activeProjectPermissions.canEditTasks}
                    currentUserRole={activeProjectPermissions.role}
                    projectOwner={activeProjectOwnerInfo}
                    onUpdateSettings={handleUpdateActiveProjectSettings}
                    onSelectViewMode={handleSelectViewMode}
                    onNavigateAdd={() => openAddPane()}
                  />
                ) : effectiveViewMode === "dashboard" ? (
                  <TaskDashboardView
                    taskArray={scopedViewTasks}
                    themeColors={themeColors}
                    canEditTasks={activeProjectPermissions.canEditTasks}
                    onNavigateAdd={openAddPane}
                    onSelectViewMode={handleSelectViewMode}
                    onOpenDetail={openDetailPane}
                  />
                ) : effectiveViewMode === "calendar" ? (
                  <TaskCalendarView
                    taskArray={scopedViewTasks}
                    themeColors={themeColors}
                    syncingCalendar={syncingCalendar}
                    isSplitPaneOpen={isSplitPaneOpen}
                    canEditTasks={activeProjectPermissions.canEditTasks}
                    draftTask={rightPane?.mode === "add" ? draftAddTask : null}
                    onToggleStatus={updateTaskStatusQuick}
                    onUpdateTaskFields={updateTaskFieldsQuick}
                    onOpenDetail={openDetailPane}
                    onNavigateAdd={openAddPane}
                    onSyncCalendar={syncTasksToPersonalCalendar}
                    onRegisterJumpToday={handleRegisterCalendarToday}
                  />
                ) : !isMobile && effectiveViewMode === "schedule" ? (
                  <TaskTimelineView
                    taskArray={scopedViewTasks}
                    themeColors={themeColors}
                    isSplitPaneOpen={isSplitPaneOpen}
                    isFullScreen={isActiveTimelineFullScreen}
                    canEditTasks={activeProjectPermissions.canEditTasks}
                    priorityScoreMap={effectivePriorityInsights.map}
                    onOpenSmartScheduler={handleOpenSmartScheduler}
                    onToggleFullScreen={() =>
                      setIsTimelineFullScreen((prev) => !prev)
                    }
                    onToggleStatus={updateTaskStatusQuick}
                    onOpenDetail={openDetailPane}
                    onOpenEdit={openEditPane}
                    onNavigateAdd={openAddPane}
                  />
                ) : effectiveViewMode === "board" ? (
                  <TaskBoardView
                    taskArray={scopedViewTasks}
                    themeColors={themeColors}
                    canEditTasks={activeProjectPermissions.canEditTasks}
                    priorityScoreMap={effectivePriorityInsights.map}
                    onOpenSmartScheduler={handleOpenSmartScheduler}
                    onOpenAICapture={handleOpenAICapture}
                    onToggleStatus={updateTaskStatusQuick}
                    onUpdateTaskFields={updateTaskFieldsQuick}
                    onCreateInlineTask={createBoardTaskInline}
                    onOpenDetail={openDetailPane}
                    onOpenEdit={openEditPane}
                    onConfirmDelete={confirmDelete}
                    onNavigateAdd={openAddPane}
                    onRegisterMobileControlsTrigger={
                      handleRegisterBoardControls
                    }
                  />
                ) : (
                  <TaskListView
                    taskArray={scopedViewTasks}
                    setTaskArray={setTaskArray}
                    themeColors={themeColors}
                    projectId={createProjectContext.projectId}
                    projectOwnerId={createProjectContext.projectOwnerId}
                    memberEmails={createProjectContext.memberEmails}
                    canEditTasks={activeProjectPermissions.canEditTasks}
                    priorityScoreMap={effectivePriorityInsights.map}
                    onOpenSmartScheduler={handleOpenSmartScheduler}
                    onOpenAICapture={handleOpenAICapture}
                    listScope={listScope}
                    onChangeListScope={handleChangeListScope}
                    onToggleStatus={updateTaskStatusQuick}
                    onOpenDetail={openDetailPane}
                    onOpenEdit={openEditPane}
                    onConfirmDelete={confirmDelete}
                    onNavigateAdd={openAddPane}
                    onSyncCalendar={syncTasksToPersonalCalendar}
                    onRefreshTasks={fetchTasks}
                  />
                )}
              </>
            )}
            </AnimatedSectionTransition>
          </View>
        ) : null}

        {rightPane ? (
          <AnimatedRightPaneContainer
            paneKey={
              rightPane.mode === "add"
                ? `add-${rightPane.sessionId}`
                : `${rightPane.mode}-${rightPane.task.key}`
            }
            isMobile={!isWideViewport}
            style={[
              !isWideViewport
                ? [
                    styles.rightPaneMobileOverlay,
                    {
                      paddingBottom:
                        keyboardInset > 0 ? keyboardInset : insets.bottom,
                    },
                  ]
                : isPaneFullScreen
                ? styles.rightPaneFullScreen
                : styles.rightPaneHalf,
              {
                backgroundColor: themeColors.cardSurface,
                borderLeftColor: themeColors.borderColor,
              },
            ]}
          >
            {rightPane.mode === "add" ? (
              <TaskAddPane
                key={`add-${rightPane.sessionId}`}
                prefillDueDate={rightPane.prefillDueDate}
                prefillTitle={rightPane.prefillTitle}
                prefillDescription={rightPane.prefillDescription}
                prefillPriority={rightPane.prefillPriority}
                prefillEffort={rightPane.prefillEffort}
                prefillDueTime={rightPane.prefillDueTime}
                prefillStatus={rightPane.prefillStatus}
                prefillRecurrence={rightPane.prefillRecurrence}
                prefillRecurrenceDays={rightPane.prefillRecurrenceDays}
                prefillSteps={rightPane.prefillSteps}
                selectedCategory={rightPane.prefillCategory}
                projectId={createProjectContext.projectId}
                projectOwnerId={createProjectContext.projectOwnerId}
                projectName={createProjectMeta.name}
                projectIconColor={createProjectMeta.iconColor}
                memberEmails={createProjectContext.memberEmails}
                embedded
                isExpanded={isMobile ? true : isPaneFullScreen}
                onToggleExpand={
                  isMobile ? undefined : handleTogglePaneFullScreen
                }
                onClose={handleCloseRightPane}
                onTaskCreated={handleTaskCreatedInPane}
                onDraftChange={setDraftAddTask}
              />
            ) : rightPane.mode === "edit" && activeEditTask ? (
              (() => {
                const editProjectMeta = resolveProjectMeta(
                  activeEditTask.projectId,
                  activeEditTask.projectOwnerId ||
                    activeEditTask.CreatedUser?.CreatedUserId
                );
                return (
                  <TaskEditPane
                    key={`edit-${activeEditTask.key}`}
                    task={buildEditParams(activeEditTask)}
                    projectName={editProjectMeta.name}
                    projectIconColor={editProjectMeta.iconColor}
                    embedded
                    isExpanded={isMobile ? true : isPaneFullScreen}
                    onToggleExpand={
                      isMobile ? undefined : handleTogglePaneFullScreen
                    }
                    onClose={handleCloseRightPane}
                    onTaskSaved={handleTaskSavedInPane}
                  />
                );
              })()
            ) : activeDetailTask ? (
              (() => {
                const detailProjectMeta = resolveProjectMeta(
                  activeDetailTask.projectId,
                  activeDetailTask.projectOwnerId ||
                    activeDetailTask.CreatedUser?.CreatedUserId
                );
                return (
                  <TaskDetailPane
                    key={`detail-${activeDetailTask.key}`}
                    task={buildDetailParams(activeDetailTask)}
                    embedded
                    isExpanded={isMobile ? true : isPaneFullScreen}
                    canEditTasks={activeDetailPermissions.canEditTasks}
                    canComment={activeDetailPermissions.canComment}
                    projectId={
                      activeDetailTask.projectId ||
                      createProjectContext.projectId
                    }
                    projectName={detailProjectMeta.name}
                    projectIconColor={detailProjectMeta.iconColor}
                    mentionCandidates={activeMentionCandidates}
                    onToggleExpand={
                      isMobile ? undefined : handleTogglePaneFullScreen
                    }
                    onClose={handleCloseRightPane}
                    onOpenEdit={
                      activeDetailPermissions.canEditTasks
                        ? () => openEditPane(activeDetailTask)
                        : undefined
                    }
                    onTaskUpdated={handleTaskUpdatedInPane}
                  />
                );
              })()
            ) : null}
          </AnimatedRightPaneContainer>
        ) : null}

        {/* Mobile Floating 5-Tab Pill Bar + Thumb Action Row (< 768px) */}
        {isMobile && !rightPane && !isActiveTimelineFullScreen ? (
          <TaskMobileFloatingBar
            navSection={navSection}
            viewMode={effectiveViewMode}
            listScope={listScope}
            inboxAlertCount={inboxAlertCount}
            taskArray={taskArray}
            projects={allProjects}
            isDarkmode={Boolean(isDarkmode)}
            themeColors={themeColors}
            onSelectSection={handleSelectNavSection}
            onSelectViewMode={handleSelectViewMode}
            onToggleListScope={handleToggleListScope}
            onTriggerBoardControls={() => boardControlsTriggerRef.current?.()}
            onTriggerCalendarToday={() => calendarTodayTriggerRef.current?.()}
            canCreateTask={
              navSection !== "project_detail" ||
              activeProjectPermissions.canEditTasks
            }
            onCreateTask={() => openAddPane()}
            onOpenCreateProject={() => setShowCreateProjectModal(true)}
            onSelectTask={openDetailPane}
            onSelectProject={handleSelectProject}
          />
        ) : null}
      </View>

      {showCreateProjectModal ? (
        <CreateProjectModal
          themeColors={themeColors}
          onClose={() => setShowCreateProjectModal(false)}
          onCreateProject={handleCreateProject}
        />
      ) : null}

      {showMobileShareModal ? (
        <ShareProjectModal
          projectId={
            activeSharedInvitation
              ? activeSharedInvitation.projectId
              : activeProjectId
          }
          projectIconColor={
            activeSharedInvitation?.projectIconColor ??
            activeExtraProject?.iconColor ??
            "#89A8F6"
          }
          projectSettings={activeProjectSettings}
          themeColors={themeColors}
          canManageProject={activeProjectPermissions.canManageProject}
          currentUserRole={activeProjectPermissions.role}
          projectOwner={activeProjectOwnerInfo}
          onUpdateSettings={handleUpdateActiveProjectSettings}
          onClose={() => setShowMobileShareModal(false)}
        />
      ) : null}

      <TaskSmartScheduleSheet
        visible={showSmartScheduleSheet}
        taskArray={scopedViewTasks}
        themeColors={themeColors}
        priorityScoreMap={effectivePriorityInsights.map}
        intelligenceSource={effectivePriorityInsights.source}
        intelligenceNote={effectivePriorityInsights.note}
        isRankingAI={isRankingAI}
        initialTaskKey={smartScheduleInitialTaskKey}
        onClose={() => setShowSmartScheduleSheet(false)}
        onRunAIRank={() => void handleRunAIRank()}
        onApplyFreeSlot={handleApplyFreeSlot}
        onOpenDetail={openDetailPane}
      />

      <TaskAICaptureSheet
        visible={showAICaptureSheet}
        themeColors={themeColors}
        canEditTasks={activeProjectPermissions.canEditTasks}
        onClose={() => setShowAICaptureSheet(false)}
        onCreateParsedTask={handleCreateTaskFromAICapture}
        onOpenInFullForm={handleOpenAICaptureInForm}
      />
    </Layout>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  splitWorkspace: {
    flex: 1,
    flexDirection: "row",
    position: "relative",
  },
  leftWorkspacePane: {
    flex: 1,
    minWidth: 0,
    zIndex: 1,
  },
  rightPaneHalf: {
    width: "50%",
    borderLeftWidth: 1,
    zIndex: 20,
    shadowColor: "#000",
    shadowOffset: { width: -2, height: 0 },
    shadowOpacity: 0.08,
    shadowRadius: 8,
    elevation: 6,
  },
  rightPaneFullScreen: {
    flex: 1,
    width: "100%",
    zIndex: 30,
  },
  rightPaneMobileOverlay: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    width: "100%",
    zIndex: 9500,
    elevation: 32,
  },
  toolbarContainer: {
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderBottomWidth: 1,
  },
  toolbarHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  center: {
    textAlign: "center",
    marginTop: 45,
  },
});
