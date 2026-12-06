import React, { useState, useEffect, useMemo, useCallback, useRef } from "react";
import {
  View,
  ScrollView,
  StyleSheet,
  Image,
  Platform,
  Alert,
  KeyboardAvoidingView,
  Pressable,
  Linking,
  useWindowDimensions,
  Text as NativeText,
  TextInput as NativeTextInput,
} from "react-native";
import { MainStackParamList } from "../../../types/navigation";
import { NativeStackScreenProps } from "@react-navigation/native-stack";
import { Layout, TopNav, useTheme, themeColor } from "react-native-rapi-ui";
import { Ionicons } from "@expo/vector-icons";
import { getFirestore, doc, onSnapshot, updateDoc } from "firebase/firestore";
import { getAuth } from "firebase/auth";
import {
  MOBILE_BREAKPOINT,
  useCommentKeyboardScroll,
} from "../hooks/responsiveLayout";
import {
  dispatchCommentMentionNotifications,
  extractMentionedCandidates,
} from "../hooks/taskMentions";
import type { MentionCandidate, TaskComment } from "../types/taskTypes";
import {
  TaskThemeColors,
  MONTH_SHORT_NAMES,
  WEEKDAY_SHORT_NAMES,
  parseDDMMYYYYToDate,
} from "../views/TaskListView";
import {
  AttributeOptionsMap,
  loadSavedAttributeOptions,
  loadSavedAssignees,
  resolveAttributeTag,
  getUserInitials,
} from "../views/TaskBoardView";
import {
  TaskStep,
  TaskAttachment,
  CommentSortOrder,
  COMMENT_SORT_OPTIONS,
  getDueDateRowDisplay,
  getFileTypeLabel,
  isImageAttachment,
  stopWebEventPropagation,
} from "./TaskAdd";
import { showMessage } from "../../utils/showMessage";

export type { TaskComment };

type MentionSuggestion = {
  id: string;
  label: string;
  subtitle: string;
  kind: "teammate" | "project" | "subtask";
};

const STATUS_DISPLAY_LABELS: Record<string, string> = {
  "To Do": "To do",
  "In Progress": "In progress",
  Completed: "Done",
};

function inferEffortFromMinutes(mins?: number): string {
  if (!mins || mins <= 0) return "";
  if (mins <= 45) return "Small";
  if (mins <= 90) return "Medium";
  return "Large";
}

function extractFileNameFromUrl(url: string, fallback = "Attachment"): string {
  try {
    const clean = decodeURIComponent(url.split("?")[0] || "");
    const lastSeg = clean.split("/").pop() || "";
    const stripped = lastSeg.replace(/^[^_]+_\d+_/, "").trim();
    return stripped || fallback;
  } catch {
    return fallback;
  }
}

function formatActivityDate(ts?: number): string {
  if (!ts || ts <= 0) return "Recently";
  const d = new Date(ts);
  if (isNaN(d.getTime())) return "Recently";
  return `${d.getDate()} ${MONTH_SHORT_NAMES[d.getMonth()]} ${d.getFullYear()}`;
}

function formatCommentTime(ts?: number): string {
  if (!ts || ts <= 0) return "";
  const d = new Date(ts);
  if (isNaN(d.getTime())) return "";
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  return `${d.getDate()} ${MONTH_SHORT_NAMES[d.getMonth()]}, ${hh}:${mm}`;
}

function formatRecurrenceSummary(
  recurrence: string,
  recurrenceDays: number[]
): string {
  const trimmed = (recurrence || "").trim();
  if (!trimmed || trimmed === "None") return "";
  if (trimmed === "Weekly" && recurrenceDays.length > 0) {
    const labels = [...recurrenceDays]
      .filter((d) => d >= 0 && d <= 6)
      .sort((a, b) => a - b)
      .map((d) => WEEKDAY_SHORT_NAMES[d]);
    if (labels.length > 0) {
      return `Weekly · ${labels.join(", ")}`;
    }
  }
  return trimmed;
}

function computeTaskProgress(
  currentSteps: TaskStep[],
  currentStatus: string
): number {
  const validSteps = currentSteps.filter(
    (s) => (s.title || "").trim().length > 0
  );
  if (validSteps.length > 0) {
    const completed = validSteps.filter((s) => s.completed).length;
    return Math.round((completed / validSteps.length) * 100);
  }
  if (currentStatus === "Completed") return 100;
  if (currentStatus === "In Progress") return 50;
  return 0;
}

export type TaskDetailPaneProps = {
  task: MainStackParamList["TaskDetail"];
  embedded?: boolean;
  isExpanded?: boolean;
  canEditTasks?: boolean;
  canComment?: boolean;
  projectId?: string;
  projectName?: string;
  projectIconColor?: string;
  mentionCandidates?: MentionCandidate[];
  onToggleExpand?: () => void;
  onClose?: () => void;
  onOpenEdit?: () => void;
  onTaskUpdated?: (
    taskKey: string,
    updates: { comments: TaskComment[] }
  ) => void;
};

export function TaskDetailPane({
  task,
  embedded = false,
  isExpanded = false,
  canEditTasks = true,
  canComment = true,
  projectId = "personal_todos",
  projectName = "Personal to-dos",
  projectIconColor = "#89A8F6",
  mentionCandidates = [],
  onToggleExpand,
  onClose,
  onOpenEdit,
  onTaskUpdated,
}: TaskDetailPaneProps) {
  const { isDarkmode } = useTheme();
  const isDark = Boolean(isDarkmode);
  const { width: windowWidth } = useWindowDimensions();

  const currentUser = useMemo(() => {
    try {
      return getAuth().currentUser;
    } catch {
      return null;
    }
  }, []);

  const currentUserDisplayName =
    currentUser?.displayName || currentUser?.email || "User";

  const {
    key,
    taskTitle = "Untitled task",
    taskDescription = "",
    steps: propSteps = [],
    category: propCategory = "",
    priority: propPriority = "",
    status: propStatus = "To Do",
    recurrence: propRecurrence = "None",
    dueDate: propDueDate = "",
    reminderTime: propReminderTime = "-",
    estimatedMinutes: propEstimatedMinutes = 0,
    attachmentURL: propAttachmentURL = "",
    CreatedUser,
    startDate: propStartDate,
    updatedDate: propUpdatedDate,
    comments: propComments = [],
  } = task;

  // Hydrated & interactive task state (initialized immediately from props)
  const [title, setTitle] = useState<string>(taskTitle);
  const [description, setDescription] = useState<string>(taskDescription);
  const [assignee, setAssignee] = useState<string>(
    CreatedUser?.CreatedUserName ?? ""
  );
  const [status, setStatus] = useState<string>(propStatus || "To Do");
  const [priority, setPriority] = useState<string>(
    propPriority && propPriority !== "-" ? propPriority : ""
  );
  const [effort, setEffort] = useState<string>(() =>
    inferEffortFromMinutes(propEstimatedMinutes)
  );
  const [category, setCategory] = useState<string>(
    propCategory && propCategory !== "-" ? propCategory : ""
  );
  const [estimatedMinutes, setEstimatedMinutes] = useState<number>(
    propEstimatedMinutes ?? 0
  );
  const [taskStartDate, setTaskStartDate] = useState<string>("");
  const [startTime, setStartTime] = useState<string>("");
  const [dueDate, setDueDate] = useState<string>(
    propDueDate && propDueDate !== "-" ? propDueDate : ""
  );
  const [dueTime, setDueTime] = useState<string>(
    propReminderTime && propReminderTime !== "-" ? propReminderTime : ""
  );
  const [recurrence, setRecurrence] = useState<string>(
    propRecurrence || "None"
  );
  const [recurrenceDays, setRecurrenceDays] = useState<number[]>(() => {
    if (propRecurrence === "Weekly") {
      const parsed = parseDDMMYYYYToDate(propDueDate);
      return parsed ? [parsed.getDay()] : [];
    }
    return [];
  });
  const [steps, setSteps] = useState<TaskStep[]>(() =>
    Array.isArray(propSteps) ? propSteps : []
  );
  const [attachments, setAttachments] = useState<TaskAttachment[]>(() => {
    if (!propAttachmentURL) return [];
    const name = extractFileNameFromUrl(propAttachmentURL);
    return [
      {
        id: "legacy_att_0",
        name,
        url: propAttachmentURL,
        mimeType: "",
        fileTypeLabel: getFileTypeLabel(name),
      },
    ];
  });
  const [comments, setComments] = useState<TaskComment[]>(() =>
    Array.isArray(propComments) ? propComments : []
  );
  const [createdTimestamp, setCreatedTimestamp] = useState<number>(
    propStartDate || propUpdatedDate || 0
  );
  const [updatedTimestamp, setUpdatedTimestamp] = useState<number>(
    propUpdatedDate || 0
  );

  // UI state
  const [projectsExpanded, setProjectsExpanded] = useState<boolean>(true);
  const [commentSortOrder, setCommentSortOrder] =
    useState<CommentSortOrder>("oldest");
  const [sortMenuOpen, setSortMenuOpen] = useState<boolean>(false);
  const [commentInput, setCommentInput] = useState<string>("");
  const [commentFocused, setCommentFocused] = useState<boolean>(false);
  const [showMentionPopup, setShowMentionPopup] = useState<boolean>(false);
  const [mentionQuery, setMentionQuery] = useState<string>("");
  const [submittingComment, setSubmittingComment] = useState<boolean>(false);
  const [updatingTask, setUpdatingTask] = useState<boolean>(false);
  const commentInputRef = useRef<any>(null);
  const {
    scrollViewRef,
    scrollCommentIntoView,
    handleCommentFocus,
    handleCommentBlur,
    handleScrollLayout,
    handleScrollContentSizeChange,
  } = useCommentKeyboardScroll(
    Platform.OS !== "web" || windowWidth < MOBILE_BREAKPOINT
  );

  const [attributeOptions] = useState<AttributeOptionsMap>(() =>
    loadSavedAttributeOptions()
  );
  const [savedAssignees] = useState<string[]>(() => loadSavedAssignees());

  const themeColors = useMemo<TaskThemeColors>(
    () => ({
      isDarkmode: isDark,
      pageBackground: isDark ? "#17171E" : "#F5F6FA",
      cardSurface: isDark ? "#20232A" : "#FFFFFF",
      subtleSurface: isDark ? "#2A2E39" : "#F8F9FB",
      borderColor: isDark ? "#343946" : "#E5E7EB",
      fieldText: isDark ? "#FFFFFF" : "#1E1F21",
      mutedText: isDark ? "#A0A6B5" : "#6D6E6F",
    }),
    [isDark]
  );

  // Real-time Firestore onSnapshot listener so collaborators see live task & comment updates
  useEffect(() => {
    if (!key) return;
    const db = getFirestore();
    const unsub = onSnapshot(
      doc(db, "Task", key),
      (snap) => {
        if (!snap.exists()) return;
        const data = snap.data() as Record<string, any>;

        if (typeof data.taskTitle === "string") setTitle(data.taskTitle);
        if (typeof data.taskDescription === "string") {
          setDescription(data.taskDescription);
        }
        if (typeof data.status === "string" && data.status) {
          setStatus(data.status);
        }
        if (typeof data.priority === "string") setPriority(data.priority);
        if (typeof data.category === "string") setCategory(data.category);
        if (typeof data.effort === "string" && data.effort.trim()) {
          setEffort(data.effort.trim());
        }
        if (typeof data.estimatedMinutes === "number") {
          setEstimatedMinutes(data.estimatedMinutes);
        }
        if (typeof data.taskStartDate === "string") {
          setTaskStartDate(data.taskStartDate.trim());
        }
        if (typeof data.startTime === "string") {
          setStartTime(data.startTime.trim());
        }
        if (typeof data.dueDate === "string") {
          setDueDate(data.dueDate.trim());
        }
        if (typeof data.dueTime === "string" && data.dueTime.trim()) {
          setDueTime(data.dueTime.trim());
        } else if (
          typeof data.reminderTime === "string" &&
          data.reminderTime.trim() &&
          data.reminderTime.trim() !== "-"
        ) {
          setDueTime(data.reminderTime.trim());
        }
        if (typeof data.recurrence === "string") {
          setRecurrence(data.recurrence || "None");
        }
        if (Array.isArray(data.recurrenceDays)) {
          const validDays = data.recurrenceDays.filter(
            (d: unknown): d is number =>
              typeof d === "number" && d >= 0 && d <= 6
          );
          setRecurrenceDays(validDays);
        }
        if (Array.isArray(data.steps)) {
          setSteps(data.steps as TaskStep[]);
        }
        if (Array.isArray(data.comments)) {
          setComments(data.comments as TaskComment[]);
        }
        if (typeof data.startDate === "number" && data.startDate > 0) {
          setCreatedTimestamp(data.startDate);
        }
        if (typeof data.updatedDate === "number" && data.updatedDate > 0) {
          setUpdatedTimestamp(data.updatedDate);
        }
        if (data.CreatedUser?.CreatedUserName) {
          setAssignee(String(data.CreatedUser.CreatedUserName));
        }

        if (Array.isArray(data.attachments) && data.attachments.length > 0) {
          const mapped: TaskAttachment[] = data.attachments
            .filter((att: any) => att && typeof att.url === "string" && att.url)
            .map((att: any, idx: number) => ({
              id: att.id || `att_${idx}`,
              name: att.name || extractFileNameFromUrl(att.url),
              url: att.url,
              mimeType: att.mimeType || "",
              fileTypeLabel:
                att.fileTypeLabel ||
                getFileTypeLabel(att.name || "", att.mimeType),
              size: att.size,
            }));
          setAttachments(mapped);
        } else if (
          typeof data.attachmentURL === "string" &&
          data.attachmentURL.trim()
        ) {
          const name =
            (typeof data.attachmentName === "string" &&
              data.attachmentName.trim()) ||
            extractFileNameFromUrl(data.attachmentURL);
          const typeLabel =
            (typeof data.attachmentType === "string" &&
              data.attachmentType.trim()) ||
            getFileTypeLabel(name);
          setAttachments([
            {
              id: "legacy_att_0",
              name,
              url: data.attachmentURL,
              mimeType: "",
              fileTypeLabel: typeLabel,
            },
          ]);
        }
      },
      (error) => {
        console.error("Failed to subscribe to task detail:", error);
      }
    );

    return () => {
      unsub();
    };
  }, [key]);

  // Dismiss popovers on Escape key on Web
  useEffect(() => {
    if (Platform.OS !== "web" || typeof window === "undefined") return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setSortMenuOpen(false);
        setShowMentionPopup(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const assigneeOptions = useMemo(() => {
    const map = new Map<string, string>();
    const pushName = (name?: string | null) => {
      const trimmed = (name ?? "").trim();
      if (!trimmed) return;
      const lower = trimmed.toLowerCase();
      if (!map.has(lower)) map.set(lower, trimmed);
    };
    pushName(assignee);
    pushName(currentUserDisplayName);
    savedAssignees.forEach((a) => pushName(a));
    return Array.from(map.values());
  }, [assignee, currentUserDisplayName, savedAssignees]);

  const sortedComments = useMemo(() => {
    const copy = [...comments];
    copy.sort((a, b) =>
      commentSortOrder === "oldest"
        ? a.createdAt - b.createdAt
        : b.createdAt - a.createdAt
    );
    return copy;
  }, [comments, commentSortOrder]);

  const effectiveMentionCandidates = useMemo<MentionCandidate[]>(() => {
    const selfUid = currentUser?.uid ?? "";
    const selfEmail = (currentUser?.email ?? "").trim().toLowerCase();
    const selfName = (currentUser?.displayName ?? "").trim().toLowerCase();
    const isSelf = (cand: MentionCandidate) => {
      if (selfUid && cand.uid && cand.uid === selfUid) return true;
      const candEmail = (cand.email || "").trim().toLowerCase();
      if (selfEmail && candEmail && candEmail === selfEmail) return true;
      const candName = (cand.name || "").trim().toLowerCase();
      if (selfName && candName && candName === selfName) return true;
      return false;
    };

    const map = new Map<string, MentionCandidate>();
    const addCandidate = (cand: MentionCandidate) => {
      if (isSelf(cand)) return;
      const cleanEmail = (cand.email || "").trim().toLowerCase();
      const cleanName = (cand.name || "").trim();
      if (!cleanName && !cleanEmail) return;
      const dedupeKey = cleanEmail || cand.uid || cleanName.toLowerCase();
      const existing = map.get(dedupeKey);
      if (!existing) {
        map.set(dedupeKey, {
          uid: cand.uid,
          name: cleanName || cleanEmail.split("@")[0] || "User",
          email: cleanEmail,
        });
      } else if (!existing.uid && cand.uid) {
        map.set(dedupeKey, { ...existing, uid: cand.uid });
      }
    };

    mentionCandidates.forEach(addCandidate);
    if (CreatedUser?.CreatedUserId || CreatedUser?.CreatedUserName) {
      addCandidate({
        uid: CreatedUser.CreatedUserId,
        name: CreatedUser.CreatedUserName || "",
        email: "",
      });
    }
    return Array.from(map.values());
  }, [CreatedUser, currentUser, mentionCandidates]);

  const mentionSuggestions = useMemo<MentionSuggestion[]>(() => {
    const selfEmail = (currentUser?.email ?? "").trim().toLowerCase();
    const selfName = (currentUser?.displayName ?? "").trim().toLowerCase();
    const selfPrefix = selfEmail ? selfEmail.split("@")[0] : "";
    const teammateSet = new Set<string>();
    const teammateEntries: MentionSuggestion[] = [];

    effectiveMentionCandidates.forEach((cand) => {
      const label = cand.name || cand.email;
      const keyNorm = label.toLowerCase();
      if (!label || teammateSet.has(keyNorm)) return;
      teammateSet.add(keyNorm);
      teammateEntries.push({
        id: `teammate-${cand.uid || cand.email || label}`,
        label,
        subtitle: cand.email || "Teammate",
        kind: "teammate",
      });
    });

    assigneeOptions.forEach((person) => {
      const keyNorm = person.trim().toLowerCase();
      if (
        !keyNorm ||
        keyNorm === selfName ||
        keyNorm === selfEmail ||
        (selfPrefix && keyNorm === selfPrefix) ||
        teammateSet.has(keyNorm)
      ) {
        return;
      }
      teammateSet.add(keyNorm);
      teammateEntries.push({
        id: `teammate-${person}`,
        label: person,
        subtitle: "Teammate",
        kind: "teammate",
      });
    });

    const all: MentionSuggestion[] = [
      ...teammateEntries,
      {
        id: "project-personal",
        label: projectName,
        subtitle: "Project",
        kind: "project" as const,
      },
      ...steps
        .filter((s) => (s.title || "").trim().length > 0)
        .map((s) => ({
          id: `subtask-${s.id}`,
          label: s.title.trim(),
          subtitle: "Subtask",
          kind: "subtask" as const,
        })),
    ];

    const q = mentionQuery.trim().toLowerCase();
    if (!q) return all;
    return all.filter(
      (item) =>
        item.label.toLowerCase().includes(q) ||
        item.subtitle.toLowerCase().includes(q)
    );
  }, [
    assigneeOptions,
    currentUser,
    effectiveMentionCandidates,
    projectName,
    steps,
    mentionQuery,
  ]);

  const notifiedPeopleCount = useMemo(() => {
    const allText = [commentInput, ...comments.map((c) => c.commentText)].join(
      " "
    );
    const matchedCandidates = extractMentionedCandidates(
      allText,
      effectiveMentionCandidates
    );
    const matched = new Set<string>(
      matchedCandidates.map((c) =>
        (c.email || c.uid || c.name).toLowerCase()
      )
    );
    const lowerText = allText.toLowerCase();
    assigneeOptions.forEach((person) => {
      if (lowerText.includes(`@${person.toLowerCase()}`)) {
        matched.add(person.toLowerCase());
      }
    });
    return matched.size;
  }, [commentInput, comments, assigneeOptions, effectiveMentionCandidates]);

  const handleToggleComplete = async () => {
    if (!canEditTasks) {
      showMessage(
        "Permission restricted",
        "Your project role does not allow editing tasks."
      );
      return;
    }
    if (updatingTask || !key) return;
    const nextStatus = status === "Completed" ? "To Do" : "Completed";
    const nextSteps = steps.map((s) => ({
      ...s,
      completed: nextStatus === "Completed",
    }));
    const nextProgress = computeTaskProgress(nextSteps, nextStatus);
    const now = Date.now();

    const prevStatus = status;
    const prevSteps = steps;
    setStatus(nextStatus);
    setSteps(nextSteps);
    setUpdatedTimestamp(now);

    try {
      setUpdatingTask(true);
      const db = getFirestore();
      await updateDoc(doc(db, "Task", key), {
        status: nextStatus,
        steps: nextSteps,
        progressPercent: nextProgress,
        updatedDate: now,
      });
    } catch (error) {
      setStatus(prevStatus);
      setSteps(prevSteps);
      showMessage(
        "Update failed",
        error instanceof Error ? error.message : "Couldn't update task status."
      );
    } finally {
      setUpdatingTask(false);
    }
  };

  const handleToggleSubtask = useCallback(
    async (stepId: string) => {
      if (!canEditTasks) {
        showMessage(
          "Permission restricted",
          "Your project role does not allow editing subtasks."
        );
        return;
      }
      if (updatingTask || !key) return;
      const nextSteps = steps.map((s) =>
        s.id === stepId ? { ...s, completed: !s.completed } : s
      );
      const validSteps = nextSteps.filter(
        (s) => (s.title || "").trim().length > 0
      );
      let nextStatus = status;
      if (validSteps.length > 0) {
        const doneCount = validSteps.filter((s) => s.completed).length;
        if (doneCount === 0) nextStatus = "To Do";
        else if (doneCount === validSteps.length) nextStatus = "Completed";
        else nextStatus = "In Progress";
      }
      const nextProgress = computeTaskProgress(nextSteps, nextStatus);
      const now = Date.now();

      const prevSteps = steps;
      const prevStatus = status;
      setSteps(nextSteps);
      setStatus(nextStatus);
      setUpdatedTimestamp(now);

      try {
        setUpdatingTask(true);
        const db = getFirestore();
        await updateDoc(doc(db, "Task", key), {
          steps: nextSteps,
          status: nextStatus,
          progressPercent: nextProgress,
          updatedDate: now,
        });
      } catch (error) {
        setSteps(prevSteps);
        setStatus(prevStatus);
        showMessage(
          "Update failed",
          error instanceof Error ? error.message : "Couldn't update subtask."
        );
      } finally {
        setUpdatingTask(false);
      }
    },
    [canEditTasks, updatingTask, key, steps, status]
  );

  const handleDownloadAttachment = async (att: TaskAttachment) => {
    if (Platform.OS === "web" && typeof document !== "undefined") {
      try {
        const link = document.createElement("a");
        link.href = att.url;
        link.download = att.name;
        link.target = "_blank";
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        return;
      } catch {
        // Fallback below
      }
    }
    try {
      await Linking.openURL(att.url);
    } catch {
      showMessage("Attachment", `${att.name} (${att.fileTypeLabel})`);
    }
  };

  const handleCommentTextChange = (text: string) => {
    setCommentInput(text);
    const match = text.match(/(?:^|\s)@([^\s@]*)$/);
    if (match) {
      setShowMentionPopup(true);
      setMentionQuery(match[1] || "");
    } else if (showMentionPopup) {
      setShowMentionPopup(false);
      setMentionQuery("");
    }
  };

  const handleClickAtButton = () => {
    setCommentFocused(true);
    setCommentInput((prev) => {
      if (prev.endsWith("@")) return prev;
      const needsSpace = prev.length > 0 && !/\s$/.test(prev);
      return `${prev}${needsSpace ? " " : ""}@`;
    });
    setMentionQuery("");
    setShowMentionPopup(true);
    commentInputRef.current?.focus();
  };

  const handleSelectMention = (item: MentionSuggestion) => {
    setCommentInput((prev) => {
      if (/(?:^|\s)@[^\s@]*$/.test(prev)) {
        return prev.replace(/(^|\s)@[^\s@]*$/, `$1@${item.label} `);
      }
      const needsSpace = prev.length > 0 && !/\s$/.test(prev);
      return `${prev}${needsSpace ? " " : ""}@${item.label} `;
    });
    setShowMentionPopup(false);
    setMentionQuery("");
    commentInputRef.current?.focus();
  };

  const handleAddComment = async () => {
    if (!canComment) {
      showMessage(
        "Viewer access",
        "Viewers have read-only access and cannot post comments."
      );
      return;
    }
    const trimmed = commentInput.trim();
    if (!trimmed) return;

    const auth = getAuth();
    const activeUser = auth.currentUser;
    if (!activeUser) {
      showMessage("Login required", "Please sign in to post a comment.");
      return;
    }

    try {
      setSubmittingComment(true);
      const db = getFirestore();
      const now = Date.now();

      const newComment: TaskComment = {
        id: `cmt_${now}_${Math.random().toString(36).slice(2, 6)}`,
        commentText: trimmed,
        CreatedUserId: activeUser.uid,
        CreatedUserName:
          activeUser.displayName || activeUser.email || "Anonymous",
        createdAt: now,
      };

      const updatedComments = [...comments, newComment];

      await updateDoc(doc(db, "Task", key), {
        comments: updatedComments,
        updatedDate: now,
      });

      // Notify every @mentioned teammate in real time (Inbox + Expo notification)
      if (trimmed.includes("@")) {
        void dispatchCommentMentionNotifications(db, {
          taskKey: key,
          taskTitle: taskTitle || "Untitled task",
          projectId,
          commentId: newComment.id,
          commentText: trimmed,
          senderUid: activeUser.uid,
          senderName:
            activeUser.displayName ||
            (activeUser.email ? activeUser.email.split("@")[0] : "Teammate"),
          senderEmail: activeUser.email || "",
          candidates: effectiveMentionCandidates,
        });
      }

      setComments(updatedComments);
      setUpdatedTimestamp(now);
      onTaskUpdated?.(key, { comments: updatedComments });
      setCommentInput("");
      setShowMentionPopup(false);
      setMentionQuery("");
      scrollCommentIntoView(80);
    } catch (error) {
      showMessage(
        "Comment failed",
        error instanceof Error ? error.message : "Couldn't add comment."
      );
    } finally {
      setSubmittingComment(false);
    }
  };

  const handleDeleteComment = useCallback(
    async (commentId: string) => {
      try {
        const db = getFirestore();
        const updatedComments = comments.filter((c) => c.id !== commentId);
        const now = Date.now();

        await updateDoc(doc(db, "Task", key), {
          comments: updatedComments,
          updatedDate: now,
        });

        setComments(updatedComments);
        setUpdatedTimestamp(now);
        onTaskUpdated?.(key, { comments: updatedComments });
      } catch (error) {
        showMessage(
          "Delete failed",
          error instanceof Error ? error.message : "Couldn't delete comment."
        );
      }
    },
    [comments, key, onTaskUpdated]
  );

  const confirmDeleteComment = useCallback(
    (commentId: string) => {
      if (Platform.OS === "web") {
        const confirmed = window.confirm(
          "Are you sure you want to delete this comment?"
        );
        if (confirmed) {
          void handleDeleteComment(commentId);
        }
      } else {
        Alert.alert(
          "Confirm delete",
          "Are you sure you want to delete this comment?",
          [
            { text: "Cancel", style: "cancel" },
            {
              text: "Delete",
              style: "destructive",
              onPress: () => void handleDeleteComment(commentId),
            },
          ]
        );
      }
    },
    [handleDeleteComment]
  );

  const isCompleted = status === "Completed";
  const statusDisplayLabel = STATUS_DISPLAY_LABELS[status] || status || "To do";
  const priorityTag = resolveAttributeTag("priority", priority, attributeOptions);
  const effortTag = resolveAttributeTag("effort", effort, attributeOptions);
  const categoryTag = resolveAttributeTag("category", category, attributeOptions);

  const dueDateDisplay = useMemo(
    () =>
      getDueDateRowDisplay(
        taskStartDate,
        dueDate,
        startTime,
        dueTime,
        themeColors
      ),
    [taskStartDate, dueDate, startTime, dueTime, themeColors]
  );

  const recurrenceSummary = useMemo(
    () => formatRecurrenceSummary(recurrence, recurrenceDays),
    [recurrence, recurrenceDays]
  );

  const completedStepsCount = steps.filter((s) => s.completed).length;
  const computedProgress = computeTaskProgress(steps, status);
  const creatorName =
    CreatedUser?.CreatedUserName || assignee || "Unknown user";
  const creatorInitials = getUserInitials(creatorName) || "SL";
  const isMobile = windowWidth < MOBILE_BREAKPOINT;
  const isFlushEmbedded = embedded && (!isExpanded || isMobile);

  return (
    <ScrollView
      ref={scrollViewRef}
      onLayout={handleScrollLayout}
      onContentSizeChange={handleScrollContentSizeChange}
      style={{
        flex: 1,
        backgroundColor: isFlushEmbedded
          ? themeColors.cardSurface
          : themeColors.pageBackground,
      }}
      contentContainerStyle={[
        styles.pageScrollContent,
        {
          backgroundColor: isFlushEmbedded
            ? themeColors.cardSurface
            : themeColors.pageBackground,
          padding: isFlushEmbedded ? 0 : 16,
          paddingBottom: isMobile && commentFocused ? 12 : 64,
          alignItems: isFlushEmbedded ? "stretch" : "center",
        },
      ]}
      showsVerticalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode={Platform.OS === "ios" ? "interactive" : "on-drag"}
    >
      <View
        {...(Platform.OS === "web"
          ? ({
              onMouseDown: () => {
                if (sortMenuOpen) setSortMenuOpen(false);
                if (showMentionPopup) setShowMentionPopup(false);
              },
            } as any)
          : {})}
        style={[
          styles.asanaPaneCard,
          {
            backgroundColor: themeColors.cardSurface,
            borderColor: themeColors.borderColor,
          },
          isFlushEmbedded
            ? {
                maxWidth: "100%",
                borderRadius: 0,
                borderWidth: 0,
                shadowOpacity: 0,
                elevation: 0,
              }
            : null,
        ]}
      >
        {/* 1. Asana Top Action Bar (Desktop: [✓ Mark complete] ... [Edit] [⤢] [✕] | Mobile: single balanced row with [✕] top-right) */}
        <View
          style={[
            styles.asanaPaneTopBar,
            { borderBottomColor: themeColors.borderColor },
            isMobile && {
              flexWrap: "nowrap",
              paddingHorizontal: 14,
              paddingVertical: 10,
              gap: 8,
            },
          ]}
        >
          {canEditTasks ? (
            <Pressable
              disabled={updatingTask}
              onPress={() => void handleToggleComplete()}
              hitSlop={4}
              style={[
                styles.markCompleteBtn,
                isMobile && {
                  borderRadius: 18,
                  paddingHorizontal: 11,
                  height: 34,
                  paddingVertical: 0,
                },
                {
                  backgroundColor: isCompleted
                    ? isDark
                      ? "rgba(94, 194, 130, 0.2)"
                      : "#ECFDF5"
                    : themeColors.cardSurface,
                  borderColor: isCompleted
                    ? "#5EC282"
                    : themeColors.borderColor,
                  opacity: updatingTask ? 0.65 : 1,
                },
              ]}
            >
              <Ionicons
                name="checkmark"
                size={15}
                color={isCompleted ? "#2E9E5B" : themeColors.mutedText}
                style={{ marginRight: 5 }}
              />
              <NativeText
                numberOfLines={1}
                style={{
                  color: isCompleted ? "#2E9E5B" : themeColors.fieldText,
                  fontSize: 12.5,
                  fontWeight: "600",
                }}
              >
                {isMobile
                  ? isCompleted
                    ? "Done"
                    : "Complete"
                  : isCompleted
                  ? "Completed"
                  : "Mark complete"}
              </NativeText>
            </Pressable>
          ) : (
            <View
              style={[
                styles.markCompleteBtn,
                isMobile && {
                  borderRadius: 18,
                  paddingHorizontal: 11,
                  height: 34,
                  paddingVertical: 0,
                },
                {
                  backgroundColor: themeColors.subtleSurface,
                  borderColor: themeColors.borderColor,
                },
              ]}
            >
              <Ionicons
                name="eye-outline"
                size={14}
                color={themeColors.mutedText}
                style={{ marginRight: 5 }}
              />
              <NativeText
                numberOfLines={1}
                style={{
                  color: themeColors.mutedText,
                  fontSize: 12,
                  fontWeight: "600",
                }}
              >
                {canComment ? "Commenter" : "View only"}
              </NativeText>
            </View>
          )}

          <View
            style={[
              styles.topBarRightActions,
              isMobile && { gap: 8, flexShrink: 0 },
            ]}
          >
            {onOpenEdit && canEditTasks ? (
              <Pressable
                onPress={onOpenEdit}
                hitSlop={4}
                accessibilityLabel="Edit task"
                style={[
                  styles.topEditBtn,
                  isMobile && {
                    borderRadius: 18,
                    paddingHorizontal: 12,
                    height: 34,
                    paddingVertical: 0,
                  },
                  { borderColor: themeColors.borderColor },
                ]}
              >
                <Ionicons
                  name="create-outline"
                  size={15}
                  color={themeColors.mutedText}
                  style={{ marginRight: 5 }}
                />
                <NativeText
                  style={{
                    color: themeColors.fieldText,
                    fontSize: 12.5,
                    fontWeight: "600",
                  }}
                >
                  Edit
                </NativeText>
              </Pressable>
            ) : null}

            {embedded && onToggleExpand ? (
              <Pressable
                onPress={onToggleExpand}
                accessibilityLabel={
                  isExpanded
                    ? "Restore half right screen"
                    : "Enlarge to full screen"
                }
                style={[
                  styles.topIconBtn,
                  {
                    borderColor: isExpanded
                      ? "#E75246"
                      : themeColors.borderColor,
                    backgroundColor: isExpanded
                      ? isDark
                        ? "rgba(231, 82, 70, 0.22)"
                        : "#E0ECFF"
                      : "transparent",
                  },
                ]}
              >
                <Ionicons
                  name={isExpanded ? "contract-outline" : "expand-outline"}
                  size={16}
                  color={isExpanded ? "#E75246" : themeColors.mutedText}
                />
              </Pressable>
            ) : null}

            {embedded && onClose ? (
              <Pressable
                onPress={onClose}
                hitSlop={6}
                accessibilityLabel="Close task detail panel"
                style={[
                  styles.topIconBtn,
                  {
                    borderColor: themeColors.borderColor,
                    backgroundColor: isMobile
                      ? themeColors.subtleSurface
                      : "transparent",
                  },
                  isMobile && {
                    width: 34,
                    height: 34,
                    borderRadius: 17,
                  },
                ]}
              >
                <Ionicons
                  name="close"
                  size={17}
                  color={isMobile ? themeColors.fieldText : themeColors.mutedText}
                />
              </Pressable>
            ) : null}
          </View>
        </View>

        {/* Main Pane Body */}
        <View
          style={[
            styles.asanaPaneBody,
            isMobile && { paddingHorizontal: 16 },
          ]}
        >
          {/* 2. Large Task Title */}
          <NativeText
            style={[
              styles.asanaTitleText,
              {
                color: themeColors.fieldText,
                textDecorationLine: isCompleted ? "line-through" : "none",
                opacity: isCompleted ? 0.72 : 1,
              },
            ]}
          >
            {priority === "Urgent" ? "⭐ " : ""}
            {title || "Untitled task"}
          </NativeText>

          {/* 3. Asana Metadata Rows (Assignee, Due date) */}
          <View style={styles.metaSection}>
            {/* Row: Assignee */}
            <View style={styles.metaRow}>
              <NativeText
                style={[styles.metaLabel, { color: themeColors.mutedText }]}
              >
                Assignee
              </NativeText>
              <View style={styles.metaValueRow}>
                {assignee.trim() ? (
                  <View style={styles.asanaAvatarPink}>
                    <NativeText style={styles.asanaAvatarText}>
                      {getUserInitials(assignee)}
                    </NativeText>
                  </View>
                ) : (
                  <View
                    style={[
                      styles.dashedCircleIcon,
                      { borderColor: themeColors.mutedText },
                    ]}
                  >
                    <Ionicons
                      name="person-outline"
                      size={14}
                      color={themeColors.mutedText}
                    />
                  </View>
                )}
                <NativeText
                  style={{
                    color: assignee.trim()
                      ? themeColors.fieldText
                      : themeColors.mutedText,
                    fontSize: 13.5,
                    fontWeight: assignee.trim() ? "600" : "400",
                    marginLeft: 9,
                  }}
                >
                  {assignee.trim() || "No assignee"}
                </NativeText>
              </View>
            </View>

            {/* Row: Due date + Start/Due Time + Recurrence */}
            <View style={styles.metaRow}>
              <NativeText
                style={[styles.metaLabel, { color: themeColors.mutedText }]}
              >
                Due date
              </NativeText>
              <View style={styles.metaDateValueWrap}>
                <View style={[styles.metaValueRow, { flexShrink: 1, minWidth: 0 }]}>
                  <View
                    style={[
                      styles.dashedCircleIcon,
                      {
                        flexShrink: 0,
                        borderColor: dueDateDisplay.hasDate
                          ? dueDateDisplay.accentColor
                          : themeColors.mutedText,
                        borderStyle: dueDateDisplay.hasDate
                          ? "solid"
                          : "dashed",
                      },
                    ]}
                  >
                    <Ionicons
                      name="calendar-outline"
                      size={14}
                      color={
                        dueDateDisplay.hasDate
                          ? dueDateDisplay.accentColor
                          : themeColors.mutedText
                      }
                    />
                  </View>
                  <NativeText
                    style={{
                      flexShrink: 1,
                      color: dueDateDisplay.hasDate
                        ? dueDateDisplay.accentColor
                        : themeColors.mutedText,
                      fontSize: 13.5,
                      fontWeight: dueDateDisplay.hasDate ? "600" : "400",
                      marginLeft: 9,
                    }}
                  >
                    {dueDateDisplay.label}
                  </NativeText>
                </View>

                {recurrenceSummary ? (
                  <View
                    style={[
                      styles.repeatBadgeChip,
                      {
                        backgroundColor: themeColors.subtleSurface,
                        borderColor: themeColors.borderColor,
                      },
                    ]}
                  >
                    <Ionicons
                      name="repeat-outline"
                      size={13}
                      color={themeColors.mutedText}
                      style={{ marginRight: 4 }}
                    />
                    <NativeText
                      style={{
                        color: themeColors.mutedText,
                        fontSize: 11.5,
                        fontWeight: "600",
                      }}
                    >
                      {recurrenceSummary}
                    </NativeText>
                  </View>
                ) : null}
              </View>
            </View>
          </View>

          {/* 4. Asana "Projects [1]" + "Personal to-dos [Status]" + Custom Fields Table */}
          <View style={styles.projectsBlock}>
            <View style={styles.projectsHeaderRow}>
              <NativeText
                style={{
                  color: themeColors.fieldText,
                  fontSize: 13,
                  fontWeight: "700",
                  marginRight: 6,
                }}
              >
                Projects
              </NativeText>
              <View
                style={[
                  styles.countPill,
                  { backgroundColor: themeColors.subtleSurface },
                ]}
              >
                <NativeText
                  style={{
                    color: themeColors.mutedText,
                    fontSize: 11,
                    fontWeight: "600",
                  }}
                >
                  1
                </NativeText>
              </View>
            </View>

            <View
              style={[
                styles.projectBannerRow,
                {
                  backgroundColor: themeColors.subtleSurface,
                  borderColor: themeColors.borderColor,
                  borderBottomLeftRadius: projectsExpanded ? 0 : 8,
                  borderBottomRightRadius: projectsExpanded ? 0 : 8,
                },
              ]}
            >
              <Pressable
                onPress={() => setProjectsExpanded((prev) => !prev)}
                style={styles.projectBannerLeft}
              >
                <Ionicons
                  name={projectsExpanded ? "caret-down" : "caret-forward"}
                  size={12}
                  color={themeColors.mutedText}
                  style={{ marginRight: 8 }}
                />
                <View
                  style={[
                    styles.projectBlueSquare,
                    { backgroundColor: projectIconColor },
                  ]}
                />
                <NativeText
                  style={{
                    color: themeColors.fieldText,
                    fontSize: 13,
                    fontWeight: "600",
                    marginRight: 10,
                  }}
                >
                  {projectName}
                </NativeText>
              </Pressable>

              <NativeText
                style={{
                  color: themeColors.mutedText,
                  fontSize: 12.5,
                  fontWeight: "600",
                }}
              >
                {statusDisplayLabel}
              </NativeText>
            </View>

            {projectsExpanded ? (
              <View
                style={[
                  styles.customFieldsTable,
                  {
                    borderColor: themeColors.borderColor,
                    backgroundColor: themeColors.cardSurface,
                  },
                ]}
              >
                {/* Priority Row */}
                <View
                  style={[
                    styles.customFieldRow,
                    {
                      borderBottomColor: themeColors.borderColor,
                      borderBottomWidth: 1,
                    },
                  ]}
                >
                  <View
                    style={[
                      styles.customFieldLabelCell,
                      { borderRightColor: themeColors.borderColor },
                    ]}
                  >
                    <Ionicons
                      name="chevron-down-circle-outline"
                      size={14}
                      color={themeColors.mutedText}
                      style={{ marginRight: 7 }}
                    />
                    <NativeText
                      style={{
                        color: themeColors.mutedText,
                        fontSize: 12.5,
                        fontWeight: "500",
                      }}
                    >
                      Priority
                    </NativeText>
                  </View>
                  <View style={styles.customFieldValueCell}>
                    {priorityTag ? (
                      <View
                        style={[
                          styles.attrPill,
                          { backgroundColor: priorityTag.bg },
                        ]}
                      >
                        <NativeText
                          style={{
                            color: priorityTag.text,
                            fontSize: 11.5,
                            fontWeight: "700",
                          }}
                        >
                          {priorityTag.label}
                        </NativeText>
                      </View>
                    ) : (
                      <NativeText
                        style={{ color: themeColors.mutedText, fontSize: 13 }}
                      >
                        —
                      </NativeText>
                    )}
                  </View>
                </View>

                {/* Effort Row */}
                <View
                  style={[
                    styles.customFieldRow,
                    {
                      borderBottomColor: themeColors.borderColor,
                      borderBottomWidth: 1,
                    },
                  ]}
                >
                  <View
                    style={[
                      styles.customFieldLabelCell,
                      { borderRightColor: themeColors.borderColor },
                    ]}
                  >
                    <Ionicons
                      name="chevron-down-circle-outline"
                      size={14}
                      color={themeColors.mutedText}
                      style={{ marginRight: 7 }}
                    />
                    <NativeText
                      style={{
                        color: themeColors.mutedText,
                        fontSize: 12.5,
                        fontWeight: "500",
                      }}
                    >
                      Effort
                    </NativeText>
                  </View>
                  <View style={styles.customFieldValueCell}>
                    <View
                      style={{
                        flexDirection: "row",
                        alignItems: "center",
                        gap: 8,
                      }}
                    >
                      {effortTag ? (
                        <View
                          style={[
                            styles.attrPill,
                            { backgroundColor: effortTag.bg },
                          ]}
                        >
                          <NativeText
                            style={{
                              color: effortTag.text,
                              fontSize: 11.5,
                              fontWeight: "700",
                            }}
                          >
                            {effortTag.label}
                          </NativeText>
                        </View>
                      ) : (
                        <NativeText
                          style={{ color: themeColors.mutedText, fontSize: 13 }}
                        >
                          —
                        </NativeText>
                      )}
                      {estimatedMinutes > 0 ? (
                        <NativeText
                          style={{
                            color: themeColors.mutedText,
                            fontSize: 11.5,
                          }}
                        >
                          ({estimatedMinutes} mins)
                        </NativeText>
                      ) : null}
                    </View>
                  </View>
                </View>

                {/* Category Row */}
                <View
                  style={[
                    styles.customFieldRow,
                    { borderBottomWidth: 0 },
                  ]}
                >
                  <View
                    style={[
                      styles.customFieldLabelCell,
                      { borderRightColor: themeColors.borderColor },
                    ]}
                  >
                    <Ionicons
                      name="chevron-down-circle-outline"
                      size={14}
                      color={themeColors.mutedText}
                      style={{ marginRight: 7 }}
                    />
                    <NativeText
                      style={{
                        color: themeColors.mutedText,
                        fontSize: 12.5,
                        fontWeight: "500",
                      }}
                    >
                      Category
                    </NativeText>
                  </View>
                  <View style={styles.customFieldValueCell}>
                    {categoryTag ? (
                      <View
                        style={[
                          styles.attrPill,
                          { backgroundColor: categoryTag.bg },
                        ]}
                      >
                        <NativeText
                          style={{
                            color: categoryTag.text,
                            fontSize: 11.5,
                            fontWeight: "700",
                          }}
                        >
                          {categoryTag.label}
                        </NativeText>
                      </View>
                    ) : (
                      <NativeText
                        style={{ color: themeColors.mutedText, fontSize: 13 }}
                      >
                        —
                      </NativeText>
                    )}
                  </View>
                </View>
              </View>
            ) : null}
          </View>

          {/* 5. Description Section */}
          <View style={styles.sectionBlock}>
            <NativeText
              style={[styles.sectionHeading, { color: themeColors.fieldText }]}
            >
              Description
            </NativeText>
            <View
              style={[
                styles.descriptionReadBox,
                {
                  borderColor: themeColors.borderColor,
                  backgroundColor: themeColors.subtleSurface,
                },
              ]}
            >
              <NativeText
                style={{
                  color: description.trim()
                    ? themeColors.fieldText
                    : themeColors.mutedText,
                  fontSize: 13.5,
                  lineHeight: 20,
                }}
              >
                {description.trim() || "No description added."}
              </NativeText>
            </View>
          </View>

          {/* 6. Subtasks Section (Interactive check circles + progress bar) */}
          <View style={styles.sectionBlock}>
            <View style={styles.sectionHeaderInline}>
              <NativeText
                style={[
                  styles.sectionHeading,
                  { color: themeColors.fieldText, marginBottom: 0 },
                ]}
              >
                Subtasks
              </NativeText>
              <View
                style={[
                  styles.countPill,
                  {
                    backgroundColor: themeColors.subtleSurface,
                    marginLeft: 8,
                  },
                ]}
              >
                <NativeText
                  style={{
                    color: themeColors.mutedText,
                    fontSize: 11,
                    fontWeight: "600",
                  }}
                >
                  {completedStepsCount} / {steps.length} · {computedProgress}%
                </NativeText>
              </View>
            </View>

            {steps.length > 0 ? (
              <View
                style={[
                  styles.progressTrack,
                  { backgroundColor: themeColors.subtleSurface },
                ]}
              >
                <View
                  style={[
                    styles.progressFill,
                    {
                      width: `${Math.min(Math.max(computedProgress, 0), 100)}%`,
                    },
                  ]}
                />
              </View>
            ) : null}

            <View
              style={[
                styles.subtasksListWrap,
                { borderTopColor: themeColors.borderColor },
              ]}
            >
              {steps.length === 0 ? (
                <NativeText
                  style={{
                    color: themeColors.mutedText,
                    fontSize: 13,
                    paddingVertical: 10,
                  }}
                >
                  No subtasks added.
                </NativeText>
              ) : (
                steps.map((step) => (
                  <Pressable
                    key={step.id}
                    disabled={updatingTask || !canEditTasks}
                    onPress={() => void handleToggleSubtask(step.id)}
                    style={[
                      styles.subtaskRow,
                      { borderBottomColor: themeColors.borderColor },
                    ]}
                  >
                    <View
                      style={[
                        styles.subtaskCheckCircle,
                        {
                          backgroundColor: step.completed
                            ? "#5EC282"
                            : "transparent",
                          borderColor: step.completed
                            ? "#5EC282"
                            : themeColors.mutedText,
                        },
                      ]}
                    >
                      <Ionicons
                        name="checkmark"
                        size={11}
                        color={
                          step.completed ? "#FFFFFF" : themeColors.mutedText
                        }
                      />
                    </View>
                    <NativeText
                      style={{
                        flex: 1,
                        fontSize: 13.5,
                        color: step.completed
                          ? themeColors.mutedText
                          : themeColors.fieldText,
                        textDecorationLine: step.completed
                          ? "line-through"
                          : "none",
                      }}
                    >
                      {step.title}
                    </NativeText>
                  </Pressable>
                ))
              )}
            </View>
          </View>

          {/* 7. Attachments Section (Multi-Document Cards) */}
          <View style={styles.sectionBlock}>
            <View style={styles.sectionHeaderInline}>
              <NativeText
                style={[
                  styles.sectionHeading,
                  { color: themeColors.fieldText, marginBottom: 0 },
                ]}
              >
                Attachments
              </NativeText>
              {attachments.length > 0 ? (
                <View
                  style={[
                    styles.countPill,
                    {
                      backgroundColor: themeColors.subtleSurface,
                      marginLeft: 8,
                    },
                  ]}
                >
                  <NativeText
                    style={{
                      color: themeColors.mutedText,
                      fontSize: 11,
                      fontWeight: "600",
                    }}
                  >
                    {attachments.length}
                  </NativeText>
                </View>
              ) : null}
            </View>

            {attachments.length === 0 ? (
              <NativeText
                style={{
                  color: themeColors.mutedText,
                  fontSize: 13,
                  paddingVertical: 4,
                }}
              >
                No attachments.
              </NativeText>
            ) : (
              <View style={styles.attachmentsGrid}>
                {attachments.map((att) => {
                  const isImg = isImageAttachment(att.name, att.mimeType);
                  return (
                    <View
                      key={att.id}
                      style={[
                        styles.asanaAttachmentCard,
                        {
                          backgroundColor: themeColors.cardSurface,
                          borderColor: themeColors.borderColor,
                        },
                      ]}
                    >
                      {isImg ? (
                        <Image
                          source={{ uri: att.url }}
                          style={styles.attachmentThumbSmall}
                        />
                      ) : (
                        <View
                          style={[
                            styles.attachmentDocIconBox,
                            { backgroundColor: themeColors.subtleSurface },
                          ]}
                        >
                          <Ionicons
                            name="document-text-outline"
                            size={20}
                            color={themeColors.mutedText}
                          />
                        </View>
                      )}

                      <View style={styles.attachmentCardMeta}>
                        <NativeText
                          numberOfLines={1}
                          style={{
                            color: themeColors.fieldText,
                            fontSize: 12.5,
                            fontWeight: "600",
                          }}
                        >
                          {att.name}
                        </NativeText>
                        <View style={styles.attachmentCardSubRow}>
                          <NativeText
                            style={{
                              color: themeColors.mutedText,
                              fontSize: 11,
                              fontWeight: "600",
                            }}
                          >
                            {att.fileTypeLabel}
                          </NativeText>
                          <NativeText
                            style={{
                              color: themeColors.mutedText,
                              fontSize: 11,
                              marginHorizontal: 4,
                            }}
                          >
                            ·
                          </NativeText>
                          <Pressable
                            onPress={() => void handleDownloadAttachment(att)}
                          >
                            <NativeText
                              style={{
                                color: "#E75246",
                                fontSize: 11,
                                fontWeight: "600",
                              }}
                            >
                              Download
                            </NativeText>
                          </Pressable>
                        </View>
                      </View>
                    </View>
                  );
                })}
              </View>
            )}
          </View>
        </View>

        {/* 8. Bottom Asana Comments Footer (No "All activity", with Sort Dropdown & @ Mentions) */}
        <View
          style={[
            styles.activityFooter,
            {
              backgroundColor: themeColors.subtleSurface,
              borderTopColor: themeColors.borderColor,
              zIndex: sortMenuOpen ? 5000 : 1,
            },
            isFlushEmbedded
              ? { borderBottomLeftRadius: 0, borderBottomRightRadius: 0 }
              : null,
          ]}
        >
          <View
            style={[
              styles.activityTabsRow,
              { zIndex: sortMenuOpen ? 6000 : 2 },
            ]}
          >
            <View
              style={[
                styles.activityTabPill,
                {
                  backgroundColor: isDark
                    ? "rgba(231, 82, 70, 0.22)"
                    : "#E0ECFF",
                },
              ]}
            >
              <NativeText
                style={{
                  color: "#E75246",
                  fontSize: 12,
                  fontWeight: "600",
                }}
              >
                Comments{comments.length > 0 ? ` (${comments.length})` : ""}
              </NativeText>
            </View>

            <View
              {...(Platform.OS === "web"
                ? ({ onMouseDown: stopWebEventPropagation } as any)
                : {})}
              style={{ position: "relative", zIndex: 6000 }}
            >
              <Pressable
                onPress={() => {
                  setShowMentionPopup(false);
                  setSortMenuOpen((prev) => !prev);
                }}
                style={styles.commentSortTriggerBtn}
              >
                <Ionicons
                  name="swap-vertical-outline"
                  size={14}
                  color={themeColors.mutedText}
                  style={{ marginRight: 5 }}
                />
                <NativeText
                  style={{
                    color: themeColors.mutedText,
                    fontSize: 12.5,
                    fontWeight: "600",
                  }}
                >
                  {commentSortOrder === "oldest" ? "Oldest" : "Newest"}
                </NativeText>
              </Pressable>

              {sortMenuOpen ? (
                <View
                  style={[
                    styles.commentSortDropdownMenu,
                    {
                      width: Math.min(295, Math.max(230, windowWidth - 64)),
                      backgroundColor: themeColors.cardSurface,
                      borderColor: themeColors.borderColor,
                    },
                  ]}
                >
                  {COMMENT_SORT_OPTIONS.map((opt) => {
                    const selected = commentSortOrder === opt.value;
                    return (
                      <Pressable
                        key={opt.value}
                        onPress={() => {
                          setCommentSortOrder(opt.value);
                          setSortMenuOpen(false);
                        }}
                        style={({ pressed }) => [
                          styles.commentSortOptionRow,
                          pressed
                            ? { backgroundColor: themeColors.subtleSurface }
                            : null,
                        ]}
                      >
                        <View style={styles.commentSortCheckCol}>
                          {selected ? (
                            <Ionicons
                              name="checkmark"
                              size={16}
                              color={themeColors.mutedText}
                            />
                          ) : null}
                        </View>
                        <View style={{ flex: 1 }}>
                          <NativeText
                            style={{
                              color: themeColors.fieldText,
                              fontSize: 14,
                              fontWeight: "500",
                            }}
                          >
                            {opt.label}
                          </NativeText>
                          <NativeText
                            style={{
                              color: themeColors.mutedText,
                              fontSize: 12,
                              marginTop: 3,
                              lineHeight: 16,
                            }}
                          >
                            {opt.description}
                          </NativeText>
                        </View>
                      </Pressable>
                    );
                  })}
                </View>
              ) : null}
            </View>
          </View>

          <View style={styles.activityItemRow}>
            <View style={styles.asanaAvatarPink}>
              <NativeText style={styles.asanaAvatarText}>
                {creatorInitials}
              </NativeText>
            </View>
            <View style={{ flex: 1, marginLeft: 9 }}>
              <NativeText
                style={{
                  color: themeColors.fieldText,
                  fontSize: 12.5,
                }}
              >
                <NativeText style={{ fontWeight: "700" }}>
                  {creatorName}
                </NativeText>{" "}
                created this task{" "}
                <NativeText style={{ color: themeColors.mutedText }}>
                  · {formatActivityDate(createdTimestamp)}
                </NativeText>
              </NativeText>
              {updatedTimestamp > 0 && updatedTimestamp !== createdTimestamp ? (
                <NativeText
                  style={{
                    color: themeColors.mutedText,
                    fontSize: 11,
                    marginTop: 2,
                  }}
                >
                  Updated {formatCommentTime(updatedTimestamp)}
                </NativeText>
              ) : null}
            </View>
          </View>

          {sortedComments.map((cmt) => (
            <View key={cmt.id} style={styles.addedCommentRow}>
              <View style={styles.asanaAvatarPink}>
                <NativeText style={styles.asanaAvatarText}>
                  {getUserInitials(cmt.CreatedUserName) || "SL"}
                </NativeText>
              </View>
              <View style={{ flex: 1, marginLeft: 9 }}>
                <View style={styles.commentMetaLine}>
                  <NativeText
                    style={{
                      color: themeColors.fieldText,
                      fontSize: 12,
                      fontWeight: "700",
                    }}
                  >
                    {cmt.CreatedUserName}
                  </NativeText>
                  <NativeText
                    style={{
                      color: themeColors.mutedText,
                      fontSize: 11,
                      marginLeft: 8,
                    }}
                  >
                    {formatCommentTime(cmt.createdAt)}
                  </NativeText>
                </View>
                <NativeText
                  style={{
                    color: themeColors.fieldText,
                    fontSize: 13,
                    marginTop: 2,
                    lineHeight: 19,
                  }}
                >
                  {cmt.commentText}
                </NativeText>
              </View>
              <Pressable
                accessibilityLabel="Delete comment"
                onPress={() => confirmDeleteComment(cmt.id)}
                style={{ padding: 4 }}
              >
                <Ionicons
                  name="close"
                  size={14}
                  color={themeColors.mutedText}
                />
              </Pressable>
            </View>
          ))}

          {/* Rounded Comment Composer Box with Interactive @ Mention Popup */}
          {canComment ? (
          <View
            {...(Platform.OS === "web"
              ? ({ onMouseDown: stopWebEventPropagation } as any)
              : {})}
            style={[
              styles.commentComposerBox,
              {
                backgroundColor: themeColors.cardSurface,
                borderColor:
                  commentFocused || showMentionPopup
                    ? "#E75246"
                    : themeColors.borderColor,
                borderWidth: commentFocused || showMentionPopup ? 1.5 : 1,
                zIndex: showMentionPopup ? 5000 : 10,
              },
            ]}
          >
            <NativeTextInput
              ref={commentInputRef}
              placeholder="Add a comment or @mention a teammate"
              placeholderTextColor={themeColors.mutedText}
              value={commentInput}
              onChangeText={handleCommentTextChange}
              onFocus={() => {
                setCommentFocused(true);
                handleCommentFocus();
              }}
              onBlur={() => {
                setCommentFocused(false);
                handleCommentBlur();
              }}
              onContentSizeChange={handleScrollContentSizeChange}
              multiline
              style={[
                styles.commentComposerInput,
                { color: themeColors.fieldText },
                Platform.OS === "web"
                  ? ({ outlineStyle: "none" } as any)
                  : null,
              ]}
            />

            {showMentionPopup ? (
              <View
                style={[
                  styles.mentionPopoverCard,
                  {
                    backgroundColor: themeColors.cardSurface,
                    borderColor: themeColors.borderColor,
                  },
                ]}
              >
                <NativeText
                  style={[
                    styles.mentionHelperPrompt,
                    { color: themeColors.mutedText },
                  ]}
                >
                  Mention a teammate or link to a task, project, page, or
                  message.
                </NativeText>

                {mentionSuggestions.length > 0 ? (
                  <ScrollView
                    style={[
                      styles.mentionSuggestionsScroll,
                      { borderTopColor: themeColors.borderColor },
                    ]}
                    nestedScrollEnabled
                    showsVerticalScrollIndicator={true}
                  >
                    {mentionSuggestions.map((s) => (
                      <Pressable
                        key={s.id}
                        onPress={() => handleSelectMention(s)}
                        style={styles.mentionSuggestionRow}
                      >
                        {s.kind === "teammate" ? (
                          <View
                            style={[
                              styles.asanaAvatarPink,
                              {
                                width: 22,
                                height: 22,
                                borderRadius: 11,
                                marginRight: 9,
                              },
                            ]}
                          >
                            <NativeText
                              style={[styles.asanaAvatarText, { fontSize: 9 }]}
                            >
                              {getUserInitials(s.label)}
                            </NativeText>
                          </View>
                        ) : s.kind === "project" ? (
                          <View
                            style={[
                              styles.projectBlueSquare,
                              { marginRight: 10, marginLeft: 4 },
                            ]}
                          />
                        ) : (
                          <Ionicons
                            name="checkmark-circle-outline"
                            size={16}
                            color={themeColors.mutedText}
                            style={{ marginRight: 9, marginLeft: 2 }}
                          />
                        )}
                        <View style={{ flex: 1 }}>
                          <NativeText
                            numberOfLines={1}
                            style={{
                              color: themeColors.fieldText,
                              fontSize: 12.5,
                              fontWeight: "600",
                            }}
                          >
                            {s.label}
                          </NativeText>
                        </View>
                        <NativeText
                          style={{
                            color: themeColors.mutedText,
                            fontSize: 11,
                          }}
                        >
                          {s.subtitle}
                        </NativeText>
                      </Pressable>
                    ))}
                  </ScrollView>
                ) : null}
              </View>
            ) : null}

            {/* Composer Bottom Toolbar ([@]   ...   N people will be notified [↑]) */}
            <View style={styles.commentComposerToolbar}>
              <View style={styles.commentToolbarLeft}>
                <Pressable
                  onPress={handleClickAtButton}
                  style={[
                    styles.commentToolIconBtn,
                    showMentionPopup
                      ? {
                          backgroundColor: isDark
                            ? "rgba(231, 82, 70, 0.24)"
                            : "#E0ECFF",
                          borderRadius: 5,
                        }
                      : null,
                  ]}
                >
                  <Ionicons
                    name="at-outline"
                    size={16}
                    color={
                      showMentionPopup ? "#E75246" : themeColors.mutedText
                    }
                  />
                </Pressable>
              </View>

              <View style={styles.commentToolbarRight}>
                <NativeText
                  style={{
                    color: themeColors.mutedText,
                    fontSize: 11.5,
                    marginRight: 10,
                  }}
                >
                  {notifiedPeopleCount}{" "}
                  {notifiedPeopleCount === 1 ? "person" : "people"} will be
                  notified
                </NativeText>
                <Pressable
                  onPress={() => void handleAddComment()}
                  disabled={submittingComment || !commentInput.trim()}
                  style={[
                    styles.commentSendBtn,
                    {
                      backgroundColor: commentInput.trim()
                        ? "#E75246"
                        : "transparent",
                      borderColor: commentInput.trim()
                        ? "#E75246"
                        : themeColors.borderColor,
                      opacity:
                        submittingComment || !commentInput.trim() ? 0.55 : 1,
                    },
                  ]}
                >
                  <Ionicons
                    name="arrow-up"
                    size={14}
                    color={
                      commentInput.trim() ? "#FFFFFF" : themeColors.fieldText
                    }
                  />
                </Pressable>
              </View>
            </View>
          </View>
          ) : (
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                gap: 8,
                paddingHorizontal: 14,
                paddingVertical: 11,
                borderRadius: 10,
                borderWidth: 1,
                borderColor: themeColors.borderColor,
                backgroundColor: themeColors.subtleSurface,
                marginTop: 8,
              }}
            >
              <Ionicons
                name="eye-outline"
                size={15}
                color={themeColors.mutedText}
              />
              <NativeText
                style={{
                  color: themeColors.mutedText,
                  fontSize: 12.5,
                }}
              >
                Viewer access — commenting and task editing are disabled.
              </NativeText>
            </View>
          )}
        </View>
      </View>
    </ScrollView>
  );
}

export default function TaskDetail({
  route,
  navigation,
}: NativeStackScreenProps<MainStackParamList, "TaskDetail">) {
  const { isDarkmode } = useTheme();
  const isDark = Boolean(isDarkmode);

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === "ios" ? "padding" : "height"}
      enabled
      style={{ flex: 1 }}
    >
      <Layout>
        <TopNav
          middleContent="Task detail"
          leftContent={
            <Ionicons
              name="chevron-back"
              size={20}
              color={isDark ? themeColor.white100 : themeColor.dark}
            />
          }
          leftAction={() => navigation.goBack()}
        />
        <TaskDetailPane
          task={route.params}
          onOpenEdit={() =>
            navigation.navigate("TaskEdit", {
              key: route.params.key,
              taskTitle: route.params.taskTitle,
              taskDescription: route.params.taskDescription,
              steps: route.params.steps,
              category: route.params.category,
              priority: route.params.priority,
              status: route.params.status,
              recurrence: route.params.recurrence,
              dueDate: route.params.dueDate,
              reminderTime: route.params.reminderTime,
              estimatedMinutes: route.params.estimatedMinutes,
              progressPercent: route.params.progressPercent,
              attachmentURL: route.params.attachmentURL,
              startDate: route.params.startDate,
              updatedDate: route.params.updatedDate,
              CreatedUser: route.params.CreatedUser,
            })
          }
        />
      </Layout>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  pageScrollContent: {
    flexGrow: 1,
    paddingBottom: 64,
  },
  asanaPaneCard: {
    width: "100%",
    maxWidth: 920,
    borderRadius: 12,
    borderWidth: 1,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.06,
    shadowRadius: 8,
    elevation: 2,
  },
  asanaPaneTopBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 18,
    paddingVertical: 12,
    borderBottomWidth: 1,
    flexWrap: "wrap",
    gap: 10,
  },
  markCompleteBtn: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 6,
    borderWidth: 1,
  },
  topBarRightActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  topEditBtn: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 6,
    borderWidth: 1,
  },
  topIconBtn: {
    width: 30,
    height: 30,
    borderRadius: 6,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  asanaPaneBody: {
    paddingHorizontal: 22,
    paddingTop: 18,
    paddingBottom: 24,
  },
  asanaTitleText: {
    fontSize: 22,
    fontWeight: "600",
    marginBottom: 16,
    lineHeight: 28,
  },
  metaSection: {
    gap: 12,
    marginBottom: 18,
  },
  metaRow: {
    flexDirection: "row",
    alignItems: "center",
    minHeight: 34,
  },
  metaLabel: {
    width: 118,
    fontSize: 12.5,
    fontWeight: "500",
  },
  metaValueRow: {
    flexDirection: "row",
    alignItems: "center",
  },
  metaDateValueWrap: {
    flex: 1,
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 8,
  },
  repeatBadgeChip: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    borderWidth: 1,
  },
  dashedCircleIcon: {
    width: 26,
    height: 26,
    borderRadius: 13,
    borderWidth: 1.2,
    borderStyle: "dashed",
    alignItems: "center",
    justifyContent: "center",
  },
  asanaAvatarPink: {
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
  projectsBlock: {
    marginBottom: 22,
  },
  projectsHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 8,
  },
  countPill: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 5,
  },
  projectBannerRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderWidth: 1,
    borderTopLeftRadius: 8,
    borderTopRightRadius: 8,
  },
  projectBannerLeft: {
    flexDirection: "row",
    alignItems: "center",
  },
  projectBlueSquare: {
    width: 12,
    height: 12,
    borderRadius: 3,
    backgroundColor: "#6CA0F6",
    marginRight: 8,
  },
  customFieldsTable: {
    borderLeftWidth: 1,
    borderRightWidth: 1,
    borderBottomWidth: 1,
    borderBottomLeftRadius: 8,
    borderBottomRightRadius: 8,
  },
  customFieldRow: {
    flexDirection: "row",
    alignItems: "stretch",
    minHeight: 38,
  },
  customFieldLabelCell: {
    width: 145,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 12,
    borderRightWidth: 1,
  },
  customFieldValueCell: {
    flex: 1,
    paddingHorizontal: 12,
    justifyContent: "center",
  },
  attrPill: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 5,
    alignSelf: "flex-start",
  },
  sectionBlock: {
    marginBottom: 24,
  },
  sectionHeading: {
    fontSize: 13.5,
    fontWeight: "700",
    marginBottom: 8,
  },
  sectionHeaderInline: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 8,
  },
  descriptionReadBox: {
    minHeight: 72,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderWidth: 1,
    borderRadius: 8,
  },
  progressTrack: {
    width: "100%",
    height: 6,
    borderRadius: 3,
    overflow: "hidden",
    marginBottom: 10,
  },
  progressFill: {
    height: "100%",
    backgroundColor: "#5EC282",
  },
  subtasksListWrap: {
    borderTopWidth: 1,
  },
  subtaskRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 9,
    paddingHorizontal: 4,
    borderBottomWidth: 1,
  },
  subtaskCheckCircle: {
    width: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 1.5,
    alignItems: "center",
    justifyContent: "center",
    marginRight: 10,
  },
  attachmentsGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 10,
  },
  asanaAttachmentCard: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 10,
    paddingVertical: 9,
    borderRadius: 8,
    borderWidth: 1,
    minWidth: 215,
    maxWidth: 270,
    gap: 10,
  },
  attachmentThumbSmall: {
    width: 38,
    height: 38,
    borderRadius: 6,
    resizeMode: "cover",
  },
  attachmentDocIconBox: {
    width: 38,
    height: 38,
    borderRadius: 6,
    alignItems: "center",
    justifyContent: "center",
  },
  attachmentCardMeta: {
    flex: 1,
  },
  attachmentCardSubRow: {
    flexDirection: "row",
    alignItems: "center",
    marginTop: 2,
  },
  activityFooter: {
    borderTopWidth: 1,
    paddingHorizontal: 22,
    paddingVertical: 16,
    borderBottomLeftRadius: 12,
    borderBottomRightRadius: 12,
  },
  activityTabsRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 14,
    position: "relative",
  },
  activityTabPill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 6,
  },
  commentSortTriggerBtn: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
  },
  commentSortDropdownMenu: {
    position: "absolute",
    top: 30,
    right: 0,
    borderRadius: 10,
    borderWidth: 1,
    paddingVertical: 6,
    zIndex: 8000,
    elevation: 18,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.16,
    shadowRadius: 14,
  },
  commentSortOptionRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  commentSortCheckCol: {
    width: 24,
    paddingTop: 2,
    alignItems: "flex-start",
  },
  activityItemRow: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 14,
  },
  addedCommentRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    marginBottom: 12,
  },
  commentMetaLine: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
  },
  commentComposerBox: {
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingTop: 10,
    paddingBottom: 8,
    position: "relative",
  },
  commentComposerInput: {
    minHeight: 44,
    fontSize: 13.5,
    textAlignVertical: "top",
  },
  mentionPopoverCard: {
    marginTop: 6,
    marginBottom: 6,
    borderWidth: 1,
    borderRadius: 8,
    maxWidth: 420,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.14,
    shadowRadius: 10,
    elevation: 10,
    overflow: "hidden",
  },
  mentionHelperPrompt: {
    fontSize: 12.5,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  mentionSuggestionsScroll: {
    maxHeight: 150,
    borderTopWidth: 1,
  },
  mentionSuggestionRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  commentComposerToolbar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: 6,
    flexWrap: "wrap",
    gap: 8,
  },
  commentToolbarLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  commentToolIconBtn: {
    padding: 4,
    alignItems: "center",
    justifyContent: "center",
  },
  commentToolbarRight: {
    flexDirection: "row",
    alignItems: "center",
  },
  commentSendBtn: {
    width: 28,
    height: 28,
    borderRadius: 6,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
});
