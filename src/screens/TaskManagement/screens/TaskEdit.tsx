import React, {
  useState,
  useEffect,
  useMemo,
  useCallback,
  useRef,
} from "react";
import {
  View,
  Platform,
  KeyboardAvoidingView,
  Image,
  ScrollView,
  StyleSheet,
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
import { getFirestore, doc, getDoc, updateDoc } from "firebase/firestore";
import { getAuth } from "firebase/auth";
import { getStorage, ref, uploadBytes, getDownloadURL } from "firebase/storage";
import * as DocumentPicker from "expo-document-picker";
import {
  MOBILE_BREAKPOINT,
  useCommentKeyboardScroll,
} from "../hooks/responsiveLayout";
import {
  TaskItem,
  TaskThemeColors,
  MONTH_SHORT_NAMES,
  parseDDMMYYYYToDate,
} from "../views/TaskListView";
import {
  AttributeFieldKey,
  AttributeOptionsMap,
  AsanaAttributeDropdown,
  AsanaAssigneeDropdown,
  loadSavedAttributeOptions,
  saveAttributeOptions,
  loadSavedAssignees,
  saveAssignees,
  resolveAttributeTag,
  mapEffortLabelToMinutes,
  getUserInitials,
} from "../views/TaskBoardView";
import {
  TaskStep,
  TaskAttachment,
  CommentSortOrder,
  COMMENT_SORT_OPTIONS,
  OpenPopoverType,
  AsanaDueDatePopover,
  SubtaskGripHandle,
  getDueDateRowDisplay,
  getStartOfDayMs,
  parseFlexibleTimeInput,
  getFileTypeLabel,
  isImageAttachment,
  stopWebEventPropagation,
} from "./TaskAdd";
import type { TaskComment } from "../types/taskTypes";
import { showMessage } from "../../utils/showMessage";

type EditableAttachment =
  | {
      kind: "existing";
      id: string;
      name: string;
      url: string;
      mimeType: string;
      fileTypeLabel: string;
      size?: number;
    }
  | {
      kind: "local";
      id: string;
      name: string;
      uri: string;
      mimeType: string;
      fileTypeLabel: string;
      size?: number;
      file?: File;
    };

type MentionSuggestion = {
  id: string;
  label: string;
  subtitle: string;
  kind: "teammate" | "project" | "subtask";
};

const STATUS_ITEMS: { label: string; value: string }[] = [
  { label: "To do", value: "To Do" },
  { label: "In progress", value: "In Progress" },
  { label: "Done", value: "Completed" },
];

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

function formatActivityTimestamp(ts?: number): string {
  if (!ts || ts <= 0) return "Recently";
  const d = new Date(ts);
  if (isNaN(d.getTime())) return "Recently";
  return `${d.getDate()} ${MONTH_SHORT_NAMES[d.getMonth()]} ${d.getFullYear()}`;
}

export type TaskEditPaneProps = {
  task: MainStackParamList["TaskEdit"];
  projectName?: string;
  projectIconColor?: string;
  embedded?: boolean;
  isExpanded?: boolean;
  onToggleExpand?: () => void;
  onClose?: () => void;
  onTaskSaved?: (updatedTask: TaskItem) => void;
};

export function TaskEditPane({
  task,
  projectName = "Personal to-dos",
  projectIconColor = "#89A8F6",
  embedded = false,
  isExpanded = false,
  onToggleExpand,
  onClose,
  onTaskSaved,
}: TaskEditPaneProps) {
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
  const creatorDisplayName =
    task.CreatedUser?.CreatedUserName || currentUserDisplayName;
  const creatorInitials = getUserInitials(creatorDisplayName) || "SL";

  // Core Asana task fields (initialized immediately from task props)
  const [taskTitle, setTaskTitle] = useState<string>(task.taskTitle ?? "");
  const [taskDescription, setTaskDescription] = useState<string>(
    task.taskDescription ?? ""
  );
  const [assignee, setAssignee] = useState<string>(
    task.CreatedUser?.CreatedUserName ?? ""
  );
  const [taskStartDate, setTaskStartDate] = useState<string>("");
  const [dueDate, setDueDate] = useState<string>(task.dueDate ?? "");
  const [startTime, setStartTime] = useState<string>("");
  const [dueTime, setDueTime] = useState<string>(
    task.reminderTime && task.reminderTime !== "-" ? task.reminderTime : ""
  );
  const [recurrence, setRecurrence] = useState<string>(
    task.recurrence || "None"
  );
  const [recurrenceDays, setRecurrenceDays] = useState<number[]>(() => {
    if (task.recurrence === "Weekly") {
      const parsedDue = parseDDMMYYYYToDate(task.dueDate);
      return parsedDue ? [parsedDue.getDay()] : [];
    }
    return [];
  });
  const [status, setStatus] = useState<string>(() => {
    const initialSteps: TaskStep[] = Array.isArray(task.steps)
      ? task.steps
      : [];
    const validSteps = initialSteps.filter((s) => (s.title || "").trim().length > 0);
    if (validSteps.length > 0) {
      const completedCount = validSteps.filter((s) => s.completed).length;
      if (completedCount === 0) return "To Do";
      if (completedCount === validSteps.length) return "Completed";
      return "In Progress";
    }
    return task.status || "To Do";
  });
  const [priority, setPriority] = useState<string>(task.priority ?? "");
  const [effort, setEffort] = useState<string>(() =>
    inferEffortFromMinutes(task.estimatedMinutes)
  );
  const [category, setCategory] = useState<string>(() => {
    const raw = (task.category ?? "").trim();
    return raw.toLowerCase() === "inbox" || raw === "-" ? "" : raw;
  });
  const effortChangedByUserRef = useRef<boolean>(false);

  // Subtasks + 3-dots Drag/Swipe Reordering State
  const [steps, setSteps] = useState<TaskStep[]>(() =>
    Array.isArray(task.steps) ? task.steps : []
  );
  const [focusedStepId, setFocusedStepId] = useState<string | null>(null);
  const [draggingStepId, setDraggingStepId] = useState<string | null>(null);
  const [reorderMenuStepId, setReorderMenuStepId] = useState<string | null>(
    null
  );
  const stepsRef = useRef<TaskStep[]>(steps);
  const subtaskRowDomNodesRef = useRef<Record<string, any>>({});

  useEffect(() => {
    stepsRef.current = steps;
  }, [steps]);

  // Universal Multi-Document Attachments (Existing Remote + Newly Picked Local)
  const [attachments, setAttachments] = useState<EditableAttachment[]>(() => {
    if (!task.attachmentURL) return [];
    const name = extractFileNameFromUrl(task.attachmentURL);
    return [
      {
        kind: "existing",
        id: "legacy_att_0",
        name,
        url: task.attachmentURL,
        mimeType: "",
        fileTypeLabel: getFileTypeLabel(name),
      },
    ];
  });

  // Comments + Sort + @ Mention State
  const [commentSortOrder, setCommentSortOrder] =
    useState<CommentSortOrder>("oldest");
  const [commentInput, setCommentInput] = useState<string>("");
  const [commentFocused, setCommentFocused] = useState<boolean>(false);
  const [showMentionPopup, setShowMentionPopup] = useState<boolean>(false);
  const [mentionQuery, setMentionQuery] = useState<string>("");
  const [comments, setComments] = useState<TaskComment[]>([]);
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

  const sortedComments = useMemo(() => {
    const copy = [...comments];
    copy.sort((a, b) =>
      commentSortOrder === "oldest"
        ? a.createdAt - b.createdAt
        : b.createdAt - a.createdAt
    );
    return copy;
  }, [comments, commentSortOrder]);

  // UI & Editable Shared Option Lists
  const [projectsExpanded, setProjectsExpanded] = useState<boolean>(true);
  const [openPopover, setOpenPopover] = useState<OpenPopoverType>(null);
  const [attributeOptions, setAttributeOptions] = useState<AttributeOptionsMap>(
    () => loadSavedAttributeOptions()
  );
  const [customAssignees, setCustomAssignees] = useState<string[]>(() =>
    loadSavedAssignees()
  );
  const [deletedAssignees, setDeletedAssignees] = useState<string[]>([]);
  const [loading, setLoading] = useState<boolean>(false);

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

  // Single lightweight Firestore document read to hydrate fields not carried in route params
  useEffect(() => {
    let cancelled = false;
    const hydrateFullTask = async () => {
      if (!task.key) return;
      try {
        const db = getFirestore();
        const snap = await getDoc(doc(db, "Task", task.key));
        if (cancelled || !snap.exists()) return;
        const data = snap.data() as Record<string, any>;

        if (typeof data.effort === "string" && data.effort.trim()) {
          setEffort(data.effort.trim());
        }
        if (typeof data.taskStartDate === "string") {
          setTaskStartDate(data.taskStartDate.trim());
        }
        if (typeof data.startTime === "string") {
          setStartTime(data.startTime.trim());
        }
        if (typeof data.dueTime === "string" && data.dueTime.trim()) {
          setDueTime(data.dueTime.trim());
        }
        if (Array.isArray(data.recurrenceDays)) {
          const validDays = data.recurrenceDays.filter(
            (d: unknown): d is number =>
              typeof d === "number" && d >= 0 && d <= 6
          );
          setRecurrenceDays(validDays);
        }
        if (Array.isArray(data.comments)) {
          setComments(data.comments as TaskComment[]);
        }
        if (Array.isArray(data.attachments) && data.attachments.length > 0) {
          const mapped: EditableAttachment[] = data.attachments
            .filter((att: any) => att && typeof att.url === "string" && att.url)
            .map((att: any, idx: number) => ({
              kind: "existing" as const,
              id: att.id || `existing_att_${idx}`,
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
              kind: "existing",
              id: "legacy_att_0",
              name,
              url: data.attachmentURL,
              mimeType: "",
              fileTypeLabel: typeLabel,
            },
          ]);
        }
      } catch (error) {
        console.error("Failed to hydrate full task fields:", error);
      }
    };

    void hydrateFullTask();
    return () => {
      cancelled = true;
    };
  }, [task.key]);

  // Dismiss popovers on Escape key on Web
  useEffect(() => {
    if (Platform.OS !== "web" || typeof window === "undefined") return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpenPopover(null);
        setReorderMenuStepId(null);
        setShowMentionPopup(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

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
    pushName(assignee);
    pushName(currentUserDisplayName);
    customAssignees.forEach((a) => pushName(a));
    return Array.from(map.values());
  }, [assignee, currentUserDisplayName, customAssignees, deletedAssignees]);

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

  // Zero-cost local keyword inference for "Auto-fill field value"
  const handleAutoFillField = useCallback(
    (field: AttributeFieldKey) => {
      const combined = `${taskTitle} ${taskDescription}`.toLowerCase();
      const pickMatchingOption = (preferred: string): string => {
        const match = attributeOptions[field].find(
          (o) => o.label.toLowerCase() === preferred.toLowerCase()
        );
        return match
          ? match.label
          : attributeOptions[field][0]?.label || preferred;
      };

      if (field === "priority") {
        if (
          /\b(urgent|asap|critical|exam|deadline|due|fyp|final)\b/.test(combined)
        ) {
          setPriority(pickMatchingOption("High"));
        } else if (
          /\b(review|prepare|plan|report|meeting|assignment)\b/.test(combined)
        ) {
          setPriority(pickMatchingOption("Medium"));
        } else {
          setPriority(pickMatchingOption("Low"));
        }
        return;
      }

      if (field === "effort") {
        effortChangedByUserRef.current = true;
        if (
          /\b(project|fyp|report|reorganize|research|refactor|build)\b/.test(
            combined
          )
        ) {
          setEffort(pickMatchingOption("Large"));
        } else if (
          /\b(call|email|pay|schedule|book|buy|return)\b/.test(combined)
        ) {
          setEffort(pickMatchingOption("Small"));
        } else {
          setEffort(pickMatchingOption("Medium"));
        }
        return;
      }

      if (field === "category") {
        if (
          /\b(bill|pay|bank|budget|tax|insurance|finance|money)\b/.test(
            combined
          )
        ) {
          setCategory(pickMatchingOption("Finance"));
        } else if (
          /\b(dentist|doctor|gym|workout|health|medicine|run)\b/.test(combined)
        ) {
          setCategory(pickMatchingOption("Health"));
        } else if (
          /\b(assignment|study|exam|lecture|fyp|quiz|class|course)\b/.test(
            combined
          )
        ) {
          setCategory(pickMatchingOption("Study"));
        } else if (
          /\b(closet|clean|home|house|kitchen|laundry|room)\b/.test(combined)
        ) {
          setCategory(pickMatchingOption("Home"));
        } else if (
          /\b(order|errand|grocer|pickup|delivery|return)\b/.test(combined)
        ) {
          setCategory(pickMatchingOption("Errands"));
        } else if (
          /\b(report|meeting|client|code|deploy|work)\b/.test(combined)
        ) {
          setCategory(pickMatchingOption("Work"));
        } else {
          setCategory(pickMatchingOption("Personal"));
        }
      }
    },
    [taskTitle, taskDescription, attributeOptions]
  );

  // Status & Subtasks Synchronization
  const calculateProgress = (
    currentSteps: TaskStep[],
    currentStatus: string
  ): number => {
    const validSteps = currentSteps.filter((s) => s.title.trim().length > 0);
    if (validSteps.length > 0) {
      const completedCount = validSteps.filter((s) => s.completed).length;
      return Math.round((completedCount / validSteps.length) * 100);
    }
    if (currentStatus === "Completed") return 100;
    if (currentStatus === "In Progress") return 50;
    return 0;
  };

  const syncStatusFromSteps = (nextSteps: TaskStep[]) => {
    const validSteps = nextSteps.filter((s) => s.title.trim().length > 0);
    if (validSteps.length === 0) return;
    const completedCount = validSteps.filter((s) => s.completed).length;
    if (completedCount === 0) setStatus("To Do");
    else if (completedCount === validSteps.length) setStatus("Completed");
    else setStatus("In Progress");
  };

  const handleStatusChange = (newStatus: string) => {
    setStatus(newStatus);
    if (steps.length === 0) return;

    if (newStatus === "Completed") {
      setSteps((prev) => prev.map((step) => ({ ...step, completed: true })));
    } else if (newStatus === "To Do") {
      setSteps((prev) => prev.map((step) => ({ ...step, completed: false })));
    } else if (newStatus === "In Progress") {
      const completedCount = steps.filter((s) => s.completed).length;
      if (completedCount === 0 || completedCount === steps.length) {
        setSteps((prev) =>
          prev.map((step, idx) => ({ ...step, completed: idx === 0 }))
        );
      }
    }
  };

  const handleAddInlineSubtask = () => {
    const newId = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const newStep: TaskStep = {
      id: newId,
      title: "",
      completed: status === "Completed",
    };
    setSteps((prev) => [...prev, newStep]);
    setFocusedStepId(newId);
  };

  const handleChangeSubtaskTitle = (id: string, text: string) => {
    setSteps((prev) =>
      prev.map((step) => (step.id === id ? { ...step, title: text } : step))
    );
  };

  const handleToggleSubtask = (id: string) => {
    const nextSteps = steps.map((step) =>
      step.id === id ? { ...step, completed: !step.completed } : step
    );
    setSteps(nextSteps);
    syncStatusFromSteps(nextSteps);
  };

  const handleRemoveSubtask = (id: string) => {
    setReorderMenuStepId((prev) => (prev === id ? null : prev));
    const nextSteps = steps.filter((step) => step.id !== id);
    setSteps(nextSteps);
    syncStatusFromSteps(nextSteps);
  };

  const handleMoveSubtask = useCallback((fromIdx: number, toIdx: number) => {
    setSteps((prev) => {
      if (
        fromIdx < 0 ||
        toIdx < 0 ||
        fromIdx >= prev.length ||
        toIdx >= prev.length ||
        fromIdx === toIdx
      ) {
        return prev;
      }
      const next = [...prev];
      const [moved] = next.splice(fromIdx, 1);
      next.splice(toIdx, 0, moved);
      return next;
    });
  }, []);

  // Web 3-Dots Vertical Drag / Swap + Click Menu Fallback
  const handleWebStartStepDrag = useCallback(
    (stepId: string, mouseEvent: any) => {
      if (Platform.OS !== "web" || typeof window === "undefined") return;
      if (mouseEvent.button !== undefined && mouseEvent.button !== 0) return;
      if (typeof mouseEvent.stopPropagation === "function") {
        mouseEvent.stopPropagation();
      }
      if (typeof mouseEvent.preventDefault === "function") {
        mouseEvent.preventDefault();
      }

      const startY = mouseEvent.clientY ?? 0;
      let didDrag = false;

      const onWindowMouseMove = (moveEvt: MouseEvent) => {
        const dy = moveEvt.clientY - startY;
        if (!didDrag) {
          if (Math.abs(dy) < 5) return;
          didDrag = true;
          setReorderMenuStepId(null);
          setDraggingStepId(stepId);
        }

        const currentSteps = stepsRef.current;
        const currentIdx = currentSteps.findIndex((s) => s.id === stepId);
        if (currentIdx < 0) return;

        let targetIdx = currentIdx;
        for (let i = 0; i < currentSteps.length; i++) {
          const rowNode = subtaskRowDomNodesRef.current[currentSteps[i].id];
          if (rowNode && typeof rowNode.getBoundingClientRect === "function") {
            const rect = rowNode.getBoundingClientRect();
            const midY = rect.top + rect.height / 2;
            if (i < currentIdx && moveEvt.clientY < midY) {
              targetIdx = i;
              break;
            }
            if (i > currentIdx && moveEvt.clientY > midY) {
              targetIdx = i;
            }
          }
        }

        if (targetIdx !== currentIdx) {
          handleMoveSubtask(currentIdx, targetIdx);
        }
      };

      const onWindowMouseUp = () => {
        window.removeEventListener("mousemove", onWindowMouseMove);
        window.removeEventListener("mouseup", onWindowMouseUp);
        setDraggingStepId(null);

        if (!didDrag) {
          setReorderMenuStepId((prev) => (prev === stepId ? null : stepId));
        }
      };

      window.addEventListener("mousemove", onWindowMouseMove);
      window.addEventListener("mouseup", onWindowMouseUp);
    },
    [handleMoveSubtask]
  );

  const handleToggleSubtaskClickMenu = useCallback((stepId: string) => {
    setReorderMenuStepId((prev) => (prev === stepId ? null : stepId));
  }, []);

  // @ Mention Logic & Notification Count
  const mentionSuggestions = useMemo<MentionSuggestion[]>(() => {
    const all: MentionSuggestion[] = [
      ...assigneeOptions.map((person) => ({
        id: `teammate-${person}`,
        label: person,
        subtitle: "Teammate",
        kind: "teammate" as const,
      })),
      {
        id: "project-personal",
        label: projectName,
        subtitle: "Project",
        kind: "project" as const,
      },
      ...steps
        .filter((s) => s.title.trim().length > 0)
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
  }, [assigneeOptions, projectName, steps, mentionQuery]);

  const notifiedPeopleCount = useMemo(() => {
    const allText = [commentInput, ...comments.map((c) => c.commentText)]
      .join(" ")
      .toLowerCase();

    const matched = new Set<string>();
    assigneeOptions.forEach((person) => {
      if (allText.includes(`@${person.toLowerCase()}`)) {
        matched.add(person.toLowerCase());
      }
    });
    return matched.size;
  }, [commentInput, comments, assigneeOptions]);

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

  const handleAddComment = () => {
    const trimmed = commentInput.trim();
    if (!trimmed) return;
    const newComment: TaskComment = {
      id: `cmt_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      commentText: trimmed,
      CreatedUserId: currentUser?.uid || "local",
      CreatedUserName: currentUserDisplayName,
      createdAt: Date.now(),
    };
    setComments((prev) => [...prev, newComment]);
    setCommentInput("");
    setShowMentionPopup(false);
    setMentionQuery("");
    scrollCommentIntoView(80);
  };

  // Universal Document Picker (All File Types)
  const pickDocument = async () => {
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: "*/*",
        copyToCacheDirectory: true,
        multiple: true,
      });

      if (!result.canceled && Array.isArray(result.assets)) {
        const newlyPicked: EditableAttachment[] = result.assets.map(
          (asset) => ({
            kind: "local" as const,
            id: `att_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            name: asset.name || "Document",
            uri: asset.uri,
            mimeType: asset.mimeType || "application/octet-stream",
            fileTypeLabel: getFileTypeLabel(asset.name, asset.mimeType),
            size: asset.size,
            file: asset.file,
          })
        );
        setAttachments((prev) => [...prev, ...newlyPicked]);
      }
    } catch (error) {
      console.error("Document picker error:", error);
      showMessage(
        "Attachment error",
        "Couldn't pick document. Please try again."
      );
    }
  };

  const handleDownloadOrPreviewAttachment = async (att: EditableAttachment) => {
    const targetUrl = att.kind === "existing" ? att.url : att.uri;

    if (Platform.OS === "web" && typeof document !== "undefined") {
      try {
        const href =
          att.kind === "local" && att.file
            ? URL.createObjectURL(att.file)
            : targetUrl;
        const link = document.createElement("a");
        link.href = href;
        link.download = att.name;
        link.target = "_blank";
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        if (att.kind === "local" && att.file) {
          setTimeout(() => URL.revokeObjectURL(href), 2000);
        }
        return;
      } catch {
        // Fallback below
      }
    }
    try {
      await Linking.openURL(targetUrl);
    } catch {
      showMessage("Attachment", `${att.name} (${att.fileTypeLabel})`);
    }
  };

  const uploadLocalAttachment = async (
    att: Extract<EditableAttachment, { kind: "local" }>,
    userId: string
  ): Promise<TaskAttachment> => {
    const storage = getStorage();
    const safeName = (att.name || `file_${Date.now()}`).replace(
      /[^a-zA-Z0-9._-]/g,
      "_"
    );
    const fileRef = ref(storage, `Task/${userId}_${Date.now()}_${safeName}`);

    if (att.file) {
      const snapshot = await uploadBytes(fileRef, att.file, {
        contentType:
          att.mimeType || att.file.type || "application/octet-stream",
      });
      const url = await getDownloadURL(snapshot.ref);
      return {
        id: att.id,
        name: att.name,
        url,
        mimeType: att.mimeType,
        fileTypeLabel: att.fileTypeLabel,
        size: att.size,
      };
    }

    const response = await fetch(att.uri);
    const blob = await response.blob();
    try {
      const snapshot = await uploadBytes(fileRef, blob, {
        contentType: att.mimeType || blob.type || "application/octet-stream",
      });
      const url = await getDownloadURL(snapshot.ref);
      return {
        id: att.id,
        name: att.name,
        url,
        mimeType: att.mimeType,
        fileTypeLabel: att.fileTypeLabel,
        size: att.size,
      };
    } finally {
      const closeable = blob as Blob & { close?: () => void };
      closeable.close?.();
    }
  };

  const handleUpdateTask = async () => {
    if (loading) return;

    const trimmedTitle = taskTitle.trim();
    if (!trimmedTitle) {
      showMessage("Validation", "Please write a task name.");
      return;
    }

    if (dueDate.trim() && !parseDDMMYYYYToDate(dueDate)) {
      showMessage("Validation", "Please select a valid due date.");
      return;
    }

    if (taskStartDate.trim() && !parseDDMMYYYYToDate(taskStartDate)) {
      showMessage("Validation", "Please select a valid start date.");
      return;
    }

    const parsedStartObj = parseDDMMYYYYToDate(taskStartDate);
    const parsedDueObj = parseDDMMYYYYToDate(dueDate);
    if (
      parsedStartObj &&
      parsedDueObj &&
      getStartOfDayMs(parsedStartObj) > getStartOfDayMs(parsedDueObj)
    ) {
      showMessage("Validation", "Start date cannot be later than due date.");
      return;
    }

    if (startTime.trim() && !parseFlexibleTimeInput(startTime)) {
      showMessage("Validation", "Please enter a valid start time (HH:MM).");
      return;
    }

    if (dueTime.trim() && !parseFlexibleTimeInput(dueTime)) {
      showMessage("Validation", "Please enter a valid due time (HH:MM).");
      return;
    }

    const auth = getAuth();
    const activeUser = auth.currentUser;
    if (!activeUser) {
      showMessage("Login required", "Please sign in first.");
      return;
    }

    try {
      setLoading(true);
      const db = getFirestore();
      const now = Date.now();

      const cleanedSteps = steps
        .map((s) => ({ ...s, title: s.title.trim() }))
        .filter((s) => s.title.length > 0);

      const finalComments = [...comments];
      if (commentInput.trim()) {
        finalComments.push({
          id: `cmt_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          commentText: commentInput.trim(),
          CreatedUserId: activeUser.uid,
          CreatedUserName: currentUserDisplayName,
          createdAt: now,
        });
      }

      // Cost optimization: preserve existing uploaded attachments, upload only newly picked local files
      const finalAttachments: TaskAttachment[] = [];
      for (const att of attachments) {
        if (att.kind === "existing") {
          finalAttachments.push({
            id: att.id,
            name: att.name,
            url: att.url,
            mimeType: att.mimeType,
            fileTypeLabel: att.fileTypeLabel,
            ...(att.size !== undefined ? { size: att.size } : {}),
          });
        } else {
          const uploaded = await uploadLocalAttachment(att, activeUser.uid);
          finalAttachments.push(uploaded);
        }
      }

      const primaryAttachment = finalAttachments[0];
      const computedProgress = calculateProgress(cleanedSteps, status);
      const resolvedEstimatedMins = effortChangedByUserRef.current
        ? effort
          ? mapEffortLabelToMinutes(effort)
          : 0
        : task.estimatedMinutes !== undefined && task.estimatedMinutes > 0
        ? task.estimatedMinutes
        : effort
        ? mapEffortLabelToMinutes(effort)
        : 60;

      const normalizedStartTime = startTime.trim()
        ? parseFlexibleTimeInput(startTime) || startTime.trim()
        : "";
      const normalizedDueTime = dueTime.trim()
        ? parseFlexibleTimeInput(dueTime) || dueTime.trim()
        : "";

      let resolvedStartTimestamp =
        task.startDate && task.startDate > 0 ? task.startDate : now;
      if (parsedStartObj) {
        const startCopy = new Date(parsedStartObj.getTime());
        if (normalizedStartTime) {
          const [sh, sm] = normalizedStartTime.split(":").map(Number);
          startCopy.setHours(sh, sm, 0, 0);
        }
        resolvedStartTimestamp = startCopy.getTime();
      }

      const updatedPayload = {
        taskTitle: trimmedTitle,
        taskDescription: taskDescription.trim(),
        steps: cleanedSteps,
        category: category.trim(),
        priority: priority.trim(),
        effort: effort.trim(),
        status,
        recurrence: recurrence || "None",
        recurrenceDays: recurrence === "Weekly" ? recurrenceDays : [],
        taskStartDate: taskStartDate.trim(),
        startTime: normalizedStartTime,
        dueDate: dueDate.trim(),
        dueTime: normalizedDueTime,
        reminderTime: normalizedDueTime || "-",
        estimatedMinutes: resolvedEstimatedMins,
        progressPercent: computedProgress,
        attachmentURL: primaryAttachment?.url || "",
        attachmentName: primaryAttachment?.name || "",
        attachmentType: primaryAttachment?.fileTypeLabel || "",
        attachments: finalAttachments,
        startDate: resolvedStartTimestamp,
        updatedDate: now,
        comments: finalComments,
        CreatedUser: {
          ...(task.CreatedUser || {}),
          CreatedUserId: task.CreatedUser?.CreatedUserId || activeUser.uid,
          CreatedUserName:
            assignee.trim() ||
            task.CreatedUser?.CreatedUserName ||
            activeUser.displayName ||
            activeUser.email ||
            "User",
          CreatedUserPhoto:
            task.CreatedUser?.CreatedUserPhoto ?? activeUser.photoURL ?? null,
        },
      };

      await updateDoc(doc(db, "Task", task.key), updatedPayload);

      const savedTask: TaskItem = {
        key: task.key,
        ...updatedPayload,
      };
      if (onTaskSaved) {
        onTaskSaved(savedTask);
      } else {
        onClose?.();
      }
    } catch (error) {
      console.error("Error updating task:", error);
      showMessage(
        "Save failed",
        error instanceof Error
          ? error.message
          : "Something went wrong while updating the task."
      );
    } finally {
      setLoading(false);
    }
  };

  const isCompleted = status === "Completed";
  const statusDisplayLabel =
    STATUS_ITEMS.find((s) => s.value === status)?.label || "To do";
  const priorityTag = resolveAttributeTag("priority", priority, attributeOptions);
  const effortTag = resolveAttributeTag("effort", effort, attributeOptions);
  const categoryTag = resolveAttributeTag("category", category, attributeOptions);
  const completedStepsCount = steps.filter((s) => s.completed).length;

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

  const handleClearDueSchedule = useCallback(() => {
    setTaskStartDate("");
    setDueDate("");
    setStartTime("");
    setDueTime("");
    setRecurrence("None");
    setRecurrenceDays([]);
  }, []);

  const isMobile = windowWidth < MOBILE_BREAKPOINT;
  const isFlushEmbedded = embedded && (!isExpanded || isMobile);
  const isNarrowScreen = isFlushEmbedded || windowWidth < 520;
  const duePopoverWidth = isNarrowScreen
    ? Math.max(
        264,
        Math.min(
          308,
          (!isMobile && isFlushEmbedded
            ? Math.round(windowWidth * 0.5)
            : windowWidth) - 44
        )
      )
    : 308;

  const isCustomFieldPopoverOpen =
    openPopover === "priority" ||
    openPopover === "effort" ||
    openPopover === "category";

  const togglePopover = (target: OpenPopoverType) => {
    setReorderMenuStepId(null);
    setShowMentionPopup(false);
    setOpenPopover((prev) => (prev === target ? null : target));
  };

  const renderCustomFieldRow = (
    field: AttributeFieldKey,
    label: string,
    currentVal: string,
    tag: { label: string; bg: string; text: string } | null,
    isLastRow: boolean
  ) => {
    const isRowActive = openPopover === field;
    return (
      <View
        key={field}
        style={[
          styles.customFieldRow,
          {
            borderBottomColor: themeColors.borderColor,
            borderBottomWidth: isLastRow ? 0 : 1,
            zIndex: isRowActive ? 6000 : 1,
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
            {label}
          </NativeText>
        </View>

        <View
          {...(Platform.OS === "web"
            ? ({ onMouseDown: stopWebEventPropagation } as any)
            : {})}
          style={[
            styles.customFieldValueCellWrap,
            { zIndex: isRowActive ? 6000 : 1 },
          ]}
        >
          <Pressable
            onPress={() => togglePopover(field)}
            style={[
              styles.customFieldValueBtn,
              {
                borderColor: isRowActive ? "#E75246" : "transparent",
                backgroundColor: isRowActive
                  ? isDark
                    ? "rgba(231, 82, 70, 0.08)"
                    : "#FFFFFF"
                  : "transparent",
              },
            ]}
          >
            {tag ? (
              <View style={[styles.attrPill, { backgroundColor: tag.bg }]}>
                <NativeText
                  style={{
                    color: tag.text,
                    fontSize: 11.5,
                    fontWeight: "700",
                  }}
                >
                  {tag.label}
                </NativeText>
              </View>
            ) : (
              <NativeText style={{ color: themeColors.mutedText, fontSize: 13 }}>
                —
              </NativeText>
            )}
          </Pressable>

          {isRowActive ? (
            <View style={styles.customFieldDropdownAnchor}>
              <AsanaAttributeDropdown
                field={field}
                currentValue={currentVal}
                options={attributeOptions[field]}
                themeColors={themeColors}
                onSelect={(val) => {
                  if (field === "priority") setPriority(val);
                  else if (field === "effort") {
                    effortChangedByUserRef.current = true;
                    setEffort(val);
                  } else {
                    setCategory(val);
                  }
                }}
                onAddOption={handleAddAttributeOption}
                onDeleteOption={handleDeleteAttributeOption}
                onAutoFill={() => handleAutoFillField(field)}
                onClose={() => setOpenPopover(null)}
              />
            </View>
          ) : null}
        </View>
      </View>
    );
  };

  return (
    <ScrollView
      ref={scrollViewRef}
      onLayout={handleScrollLayout}
      onContentSizeChange={handleScrollContentSizeChange}
      scrollEnabled={!draggingStepId}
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
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode={Platform.OS === "ios" ? "interactive" : "on-drag"}
    >
      <View
        {...(Platform.OS === "web"
          ? ({
              onMouseDown: () => {
                if (openPopover) setOpenPopover(null);
                if (reorderMenuStepId) setReorderMenuStepId(null);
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
        {/* 1. Asana Top Action Bar (Desktop: [✓ Mark complete] ... [ER +] [⤢] [Save Changes] [✕] | Mobile: single balanced row with [✕] top-right) */}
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
          <Pressable
            onPress={() =>
              handleStatusChange(isCompleted ? "To Do" : "Completed")
            }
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

          <View
            style={[
              styles.topBarRightActions,
              isMobile && { gap: 8, flexShrink: 0 },
            ]}
          >
            <Pressable
              accessibilityLabel="Assign task"
              hitSlop={4}
              {...(Platform.OS === "web"
                ? ({ onMouseDown: stopWebEventPropagation } as any)
                : {})}
              onPress={() => togglePopover("assignee")}
              style={[
                styles.topAvatarChip,
                { backgroundColor: themeColors.subtleSurface },
                isMobile && {
                  width: 34,
                  height: 34,
                  borderRadius: 17,
                  paddingHorizontal: 0,
                  paddingVertical: 0,
                  justifyContent: "center",
                },
              ]}
            >
              <View style={styles.asanaAvatarPink}>
                <NativeText style={styles.asanaAvatarText}>
                  {getUserInitials(assignee) || creatorInitials}
                </NativeText>
              </View>
              {!isMobile ? (
                <Ionicons
                  name="add"
                  size={14}
                  color={themeColors.mutedText}
                  style={{ marginLeft: 3 }}
                />
              ) : null}
            </Pressable>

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

            <Pressable
              disabled={loading || !taskTitle.trim()}
              onPress={() => void handleUpdateTask()}
              style={[
                styles.primarySaveBtn,
                isMobile && {
                  borderRadius: 18,
                  paddingHorizontal: 14,
                  height: 34,
                  paddingVertical: 0,
                  justifyContent: "center",
                },
                {
                  opacity: loading || !taskTitle.trim() ? 0.5 : 1,
                },
              ]}
            >
              <NativeText
                numberOfLines={1}
                style={{
                  color: "#FFFFFF",
                  fontSize: 12.5,
                  fontWeight: "700",
                }}
              >
                {loading ? "Saving..." : isMobile ? "Save" : "Save changes"}
              </NativeText>
            </Pressable>

            {embedded && onClose ? (
              <Pressable
                onPress={onClose}
                hitSlop={6}
                accessibilityLabel="Close edit task panel"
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
              {/* 2. Large Borderless Task Title Input */}
              <NativeTextInput
                placeholder="Write a task name"
                placeholderTextColor={themeColors.mutedText}
                value={taskTitle}
                onChangeText={setTaskTitle}
                autoCapitalize="sentences"
                style={[
                  styles.asanaTitleInput,
                  { color: themeColors.fieldText },
                  Platform.OS === "web"
                    ? ({ outlineStyle: "none" } as any)
                    : null,
                ]}
              />

              {/* 3. Asana Metadata Rows (Assignee, Due date) */}
              <View
                style={[
                  styles.metaSection,
                  {
                    zIndex:
                      openPopover === "assignee" || openPopover === "dueDate"
                        ? 6000
                        : 10,
                  },
                ]}
              >
                {/* Row: Assignee */}
                <View
                  style={[
                    styles.metaRow,
                    { zIndex: openPopover === "assignee" ? 6000 : 4 },
                  ]}
                >
                  <NativeText
                    style={[styles.metaLabel, { color: themeColors.mutedText }]}
                  >
                    Assignee
                  </NativeText>
                  <View
                    {...(Platform.OS === "web"
                      ? ({ onMouseDown: stopWebEventPropagation } as any)
                      : {})}
                    style={{ position: "relative", flex: 1 }}
                  >
                    <View style={styles.metaInlineFlexRow}>
                      <Pressable
                        onPress={() => togglePopover("assignee")}
                        style={styles.metaClickableValue}
                      >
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
                      </Pressable>

                      {assignee.trim() ? (
                        <Pressable
                          onPress={() => setAssignee("")}
                          style={{ padding: 4, marginLeft: 4 }}
                        >
                          <Ionicons
                            name="close"
                            size={14}
                            color={themeColors.mutedText}
                          />
                        </Pressable>
                      ) : null}
                    </View>

                    {openPopover === "assignee" ? (
                      <View style={styles.metaPopoverAnchor}>
                        <AsanaAssigneeDropdown
                          currentAssignee={assignee}
                          assignees={assigneeOptions}
                          themeColors={themeColors}
                          onSelect={setAssignee}
                          onAddAssignee={handleAddAssigneeOption}
                          onDeleteAssignee={handleDeleteAssigneeOption}
                          onClose={() => setOpenPopover(null)}
                        />
                      </View>
                    ) : null}
                  </View>
                </View>

                {/* Row: Due date (Unified Asana Date, Time & Repeat Popover) */}
                <View
                  style={[
                    styles.metaRow,
                    {
                      zIndex: openPopover === "dueDate" ? 6000 : 3,
                    },
                  ]}
                >
                  <NativeText
                    style={[styles.metaLabel, { color: themeColors.mutedText }]}
                  >
                    Due date
                  </NativeText>
                  <View
                    {...(Platform.OS === "web"
                      ? ({ onMouseDown: stopWebEventPropagation } as any)
                      : {})}
                    style={{ position: "relative", flex: 1, minWidth: 0 }}
                  >
                    <View style={styles.metaDateControlsWrap}>
                      <Pressable
                        onPress={() => togglePopover("dueDate")}
                        style={[
                          styles.metaClickableValue,
                          { flexShrink: 1, minWidth: 0 },
                        ]}
                      >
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
                        {recurrence !== "None" ? (
                          <Ionicons
                            name="repeat-outline"
                            size={14}
                            color={themeColors.mutedText}
                            style={{ marginLeft: 7 }}
                          />
                        ) : null}
                      </Pressable>

                      {dueDateDisplay.hasDate ? (
                        <Pressable
                          accessibilityLabel="Clear due date"
                          onPress={handleClearDueSchedule}
                          style={{ padding: 4 }}
                        >
                          <Ionicons
                            name="close"
                            size={15}
                            color={themeColors.mutedText}
                          />
                        </Pressable>
                      ) : null}
                    </View>

                    {openPopover === "dueDate" ? (
                      <View
                        style={[
                          styles.asanaDuePopoverAnchor,
                          {
                            width: duePopoverWidth,
                            left: isNarrowScreen ? -112 : 0,
                          },
                        ]}
                      >
                        <AsanaDueDatePopover
                          taskStartDate={taskStartDate}
                          dueDate={dueDate}
                          startTime={startTime}
                          dueTime={dueTime}
                          recurrence={recurrence}
                          recurrenceDays={recurrenceDays}
                          themeColors={themeColors}
                          onChangeStartDate={setTaskStartDate}
                          onChangeDueDate={setDueDate}
                          onChangeStartTime={setStartTime}
                          onChangeDueTime={setDueTime}
                          onChangeRecurrence={setRecurrence}
                          onChangeRecurrenceDays={setRecurrenceDays}
                          onClearAll={handleClearDueSchedule}
                        />
                      </View>
                    ) : null}
                  </View>
                </View>
              </View>

              {/* 4. Asana "Projects [1]" + "Personal to-dos [To do ⌄]" + Custom Fields Table */}
              <View
                style={[
                  styles.projectsBlock,
                  {
                    zIndex:
                      openPopover === "status" || isCustomFieldPopoverOpen
                        ? 5000
                        : 5,
                  },
                ]}
              >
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
                      zIndex: openPopover === "status" ? 6000 : 10,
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

                  <View
                    {...(Platform.OS === "web"
                      ? ({ onMouseDown: stopWebEventPropagation } as any)
                      : {})}
                    style={{ position: "relative", zIndex: 6000 }}
                  >
                    <Pressable
                      onPress={() => togglePopover("status")}
                      style={styles.statusInlineBtn}
                    >
                      <NativeText
                        style={{
                          color: themeColors.mutedText,
                          fontSize: 12.5,
                          fontWeight: "600",
                          marginRight: 3,
                        }}
                      >
                        {statusDisplayLabel}
                      </NativeText>
                      <Ionicons
                        name="chevron-down"
                        size={12}
                        color={themeColors.mutedText}
                      />
                    </Pressable>

                    {openPopover === "status" ? (
                      <View
                        style={[
                          styles.compactDropdownMenu,
                          {
                            top: 28,
                            left: 0,
                            backgroundColor: themeColors.cardSurface,
                            borderColor: themeColors.borderColor,
                          },
                        ]}
                      >
                        {STATUS_ITEMS.map((st) => {
                          const selected = status === st.value;
                          return (
                            <Pressable
                              key={st.value}
                              onPress={() => {
                                handleStatusChange(st.value);
                                setOpenPopover(null);
                              }}
                              style={styles.compactMenuRow}
                            >
                              <View style={{ width: 20 }}>
                                {selected ? (
                                  <Ionicons
                                    name="checkmark"
                                    size={14}
                                    color="#E75246"
                                  />
                                ) : null}
                              </View>
                              <NativeText
                                style={{
                                  color: themeColors.fieldText,
                                  fontSize: 13,
                                  fontWeight: selected ? "600" : "400",
                                }}
                              >
                                {st.label}
                              </NativeText>
                            </Pressable>
                          );
                        })}
                      </View>
                    ) : null}
                  </View>
                </View>

                {projectsExpanded ? (
                  <View
                    style={[
                      styles.customFieldsTable,
                      {
                        borderColor: themeColors.borderColor,
                        backgroundColor: themeColors.cardSurface,
                        zIndex: isCustomFieldPopoverOpen ? 6000 : 2,
                      },
                    ]}
                  >
                    {renderCustomFieldRow(
                      "priority",
                      "Priority",
                      priority,
                      priorityTag,
                      false
                    )}
                    {renderCustomFieldRow(
                      "effort",
                      "Effort",
                      effort,
                      effortTag,
                      false
                    )}
                    {renderCustomFieldRow(
                      "category",
                      "Category",
                      category,
                      categoryTag,
                      true
                    )}
                  </View>
                ) : null}
              </View>

              {/* 5. Description Section ("What is this task about?") */}
              <View style={styles.sectionBlock}>
                <NativeText
                  style={[
                    styles.sectionHeading,
                    { color: themeColors.fieldText },
                  ]}
                >
                  Description
                </NativeText>
                <NativeTextInput
                  placeholder="What is this task about?"
                  placeholderTextColor={themeColors.mutedText}
                  value={taskDescription}
                  onChangeText={setTaskDescription}
                  multiline
                  numberOfLines={4}
                  autoCapitalize="sentences"
                  style={[
                    styles.descriptionInput,
                    {
                      color: themeColors.fieldText,
                      borderColor: themeColors.borderColor,
                    },
                    Platform.OS === "web"
                      ? ({ outlineStyle: "none" } as any)
                      : null,
                  ]}
                />
              </View>

              {/* 6. Subtasks Section (Drag/Swipe/Click 3-Dots Reordering) */}
              <View
                style={[
                  styles.sectionBlock,
                  { zIndex: reorderMenuStepId || draggingStepId ? 3000 : 2 },
                ]}
              >
                <View style={styles.sectionHeaderInline}>
                  <NativeText
                    style={[
                      styles.sectionHeading,
                      { color: themeColors.fieldText, marginBottom: 0 },
                    ]}
                  >
                    Subtasks
                  </NativeText>
                  {steps.length > 0 ? (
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
                        {completedStepsCount} / {steps.length}
                      </NativeText>
                    </View>
                  ) : null}
                  <Pressable
                    onPress={handleAddInlineSubtask}
                    style={styles.sectionPlusBtn}
                  >
                    <Ionicons
                      name="add"
                      size={17}
                      color={themeColors.mutedText}
                    />
                  </Pressable>
                </View>

                <View
                  style={[
                    styles.subtasksListWrap,
                    { borderTopColor: themeColors.borderColor },
                  ]}
                >
                  {steps.map((step, idx) => {
                    const isFocused = focusedStepId === step.id;
                    const isDragging = draggingStepId === step.id;
                    const isMenuOpen = reorderMenuStepId === step.id;

                    return (
                      <View
                        key={step.id}
                        ref={(node) => {
                          subtaskRowDomNodesRef.current[step.id] = node;
                        }}
                        style={[
                          styles.subtaskRow,
                          {
                            borderBottomColor: isDragging
                              ? "#E75246"
                              : themeColors.borderColor,
                            backgroundColor: isDragging
                              ? isDark
                                ? "rgba(231, 82, 70, 0.24)"
                                : "#E0ECFF"
                              : isFocused
                              ? isDark
                                ? "rgba(231, 82, 70, 0.14)"
                                : "#EEF4FF"
                              : "transparent",
                            zIndex: isMenuOpen ? 5000 : isDragging ? 4000 : 1,
                          },
                        ]}
                      >
                        <View style={{ position: "relative" }}>
                          <SubtaskGripHandle
                            stepId={step.id}
                            index={idx}
                            total={steps.length}
                            isDragging={isDragging}
                            mutedText={themeColors.mutedText}
                            onWebMouseDown={handleWebStartStepDrag}
                            onMobileMoveStep={handleMoveSubtask}
                            onMobileDragState={setDraggingStepId}
                            onToggleClickMenu={handleToggleSubtaskClickMenu}
                          />

                          {isMenuOpen ? (
                            <View
                              {...(Platform.OS === "web"
                                ? ({
                                    onMouseDown: stopWebEventPropagation,
                                  } as any)
                                : {})}
                              style={[
                                styles.subtaskReorderMenu,
                                {
                                  backgroundColor: themeColors.cardSurface,
                                  borderColor: themeColors.borderColor,
                                },
                              ]}
                            >
                              <Pressable
                                disabled={idx === 0}
                                onPress={() => {
                                  handleMoveSubtask(idx, idx - 1);
                                  setReorderMenuStepId(null);
                                }}
                                style={[
                                  styles.compactMenuRow,
                                  { opacity: idx === 0 ? 0.35 : 1 },
                                ]}
                              >
                                <Ionicons
                                  name="arrow-up-outline"
                                  size={14}
                                  color={themeColors.fieldText}
                                  style={{ marginRight: 8 }}
                                />
                                <NativeText
                                  style={{
                                    color: themeColors.fieldText,
                                    fontSize: 12.5,
                                  }}
                                >
                                  Move up
                                </NativeText>
                              </Pressable>

                              <Pressable
                                disabled={idx === steps.length - 1}
                                onPress={() => {
                                  handleMoveSubtask(idx, idx + 1);
                                  setReorderMenuStepId(null);
                                }}
                                style={[
                                  styles.compactMenuRow,
                                  {
                                    opacity:
                                      idx === steps.length - 1 ? 0.35 : 1,
                                  },
                                ]}
                              >
                                <Ionicons
                                  name="arrow-down-outline"
                                  size={14}
                                  color={themeColors.fieldText}
                                  style={{ marginRight: 8 }}
                                />
                                <NativeText
                                  style={{
                                    color: themeColors.fieldText,
                                    fontSize: 12.5,
                                  }}
                                >
                                  Move down
                                </NativeText>
                              </Pressable>
                            </View>
                          ) : null}
                        </View>

                        <Pressable
                          onPress={() => handleToggleSubtask(step.id)}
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
                        </Pressable>

                        <NativeTextInput
                          value={step.title}
                          onChangeText={(txt) =>
                            handleChangeSubtaskTitle(step.id, txt)
                          }
                          onFocus={() => setFocusedStepId(step.id)}
                          onBlur={() =>
                            setFocusedStepId((prev) =>
                              prev === step.id ? null : prev
                            )
                          }
                          onSubmitEditing={handleAddInlineSubtask}
                          autoFocus={focusedStepId === step.id}
                          placeholder="Subtask name..."
                          placeholderTextColor={themeColors.mutedText}
                          style={[
                            styles.subtaskTextInput,
                            {
                              color: step.completed
                                ? themeColors.mutedText
                                : themeColors.fieldText,
                              textDecorationLine: step.completed
                                ? "line-through"
                                : "none",
                            },
                            Platform.OS === "web"
                              ? ({ outlineStyle: "none" } as any)
                              : null,
                          ]}
                        />

                        <Pressable
                          onPress={() => handleRemoveSubtask(step.id)}
                          style={{ padding: 4 }}
                        >
                          <Ionicons
                            name="trash-outline"
                            size={15}
                            color="#DC4C3E"
                          />
                        </Pressable>
                      </View>
                    );
                  })}

                  <Pressable
                    onPress={handleAddInlineSubtask}
                    style={[
                      styles.addSubtaskRowBtn,
                      { borderBottomColor: themeColors.borderColor },
                    ]}
                  >
                    <NativeText
                      style={{
                        color: themeColors.mutedText,
                        fontSize: 13,
                        fontWeight: "500",
                      }}
                    >
                      Add subtask
                    </NativeText>
                  </Pressable>
                </View>
              </View>

              {/* 7. Attachments + Section (Existing Remote + Newly Picked Files) */}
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
                  <Pressable
                    onPress={() => void pickDocument()}
                    style={styles.sectionPlusBtn}
                  >
                    <Ionicons
                      name="add"
                      size={17}
                      color={themeColors.mutedText}
                    />
                  </Pressable>
                </View>

                {attachments.length > 0 ? (
                  <View style={styles.attachmentsGrid}>
                    {attachments.map((att) => {
                      const isImg = isImageAttachment(att.name, att.mimeType);
                      const previewUri =
                        att.kind === "existing" ? att.url : att.uri;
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
                              source={{ uri: previewUri }}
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
                                onPress={() =>
                                  void handleDownloadOrPreviewAttachment(att)
                                }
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

                          <Pressable
                            onPress={() =>
                              setAttachments((prev) =>
                                prev.filter((item) => item.id !== att.id)
                              )
                            }
                            style={styles.attachmentRemoveBtn}
                          >
                            <Ionicons
                              name="close"
                              size={14}
                              color={themeColors.mutedText}
                            />
                          </Pressable>
                        </View>
                      );
                    })}

                    <Pressable
                      onPress={() => void pickDocument()}
                      style={[
                        styles.attachmentAddMoreTile,
                        {
                          backgroundColor: themeColors.subtleSurface,
                          borderColor: themeColors.borderColor,
                        },
                      ]}
                    >
                      <Ionicons
                        name="add"
                        size={22}
                        color={themeColors.mutedText}
                      />
                    </Pressable>
                  </View>
                ) : null}
              </View>
            </View>

            {/* 8. Bottom Asana Comments Footer with Sort Dropdown & Interactive @ Mention Output */}
            <View
              style={[
                styles.activityFooter,
                {
                  backgroundColor: themeColors.subtleSurface,
                  borderTopColor: themeColors.borderColor,
                  zIndex: openPopover === "commentSort" ? 5000 : 1,
                },
              ]}
            >
              <View
                style={[
                  styles.activityTabsRow,
                  {
                    zIndex: openPopover === "commentSort" ? 6000 : 2,
                  },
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
                    Comments
                  </NativeText>
                </View>

                <View
                  {...(Platform.OS === "web"
                    ? ({ onMouseDown: stopWebEventPropagation } as any)
                    : {})}
                  style={{ position: "relative", zIndex: 6000 }}
                >
                  <Pressable
                    onPress={() => togglePopover("commentSort")}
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

                  {openPopover === "commentSort" ? (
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
                              setOpenPopover(null);
                            }}
                            style={({ pressed }) => [
                              styles.commentSortOptionRow,
                              pressed
                                ? {
                                    backgroundColor: themeColors.subtleSurface,
                                  }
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
                <NativeText
                  style={{
                    color: themeColors.fieldText,
                    fontSize: 12.5,
                    marginLeft: 9,
                  }}
                >
                  <NativeText style={{ fontWeight: "700" }}>
                    {creatorDisplayName}
                  </NativeText>{" "}
                  created this task{" "}
                  <NativeText style={{ color: themeColors.mutedText }}>
                    ·{" "}
                    {formatActivityTimestamp(
                      task.startDate || task.updatedDate
                    )}
                  </NativeText>
                </NativeText>
              </View>

              {sortedComments.map((cmt) => (
                <View key={cmt.id} style={styles.addedCommentRow}>
                  <View style={styles.asanaAvatarPink}>
                    <NativeText style={styles.asanaAvatarText}>
                      {getUserInitials(cmt.CreatedUserName) || "SL"}
                    </NativeText>
                  </View>
                  <View style={{ flex: 1, marginLeft: 9 }}>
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
                        color: themeColors.fieldText,
                        fontSize: 13,
                        marginTop: 2,
                      }}
                    >
                      {cmt.commentText}
                    </NativeText>
                  </View>
                  <Pressable
                    onPress={() =>
                      setComments((prev) => prev.filter((c) => c.id !== cmt.id))
                    }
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
                                  style={[
                                    styles.asanaAvatarText,
                                    { fontSize: 9 },
                                  ]}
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

                {/* Composer Bottom Toolbar ([+] [@]   ...   0 people will be notified [↑]) */}
                <View style={styles.commentComposerToolbar}>
                  <View style={styles.commentToolbarLeft}>
                    <Pressable
                      onPress={() => void pickDocument()}
                      style={styles.commentToolIconBtn}
                    >
                      <Ionicons
                        name="add"
                        size={17}
                        color={themeColors.mutedText}
                      />
                    </Pressable>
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
                      onPress={handleAddComment}
                      disabled={!commentInput.trim()}
                      style={[
                        styles.commentSendBtn,
                        {
                          backgroundColor: commentInput.trim()
                            ? "#E75246"
                            : "transparent",
                          borderColor: commentInput.trim()
                            ? "#E75246"
                            : themeColors.borderColor,
                          opacity: commentInput.trim() ? 1 : 0.55,
                        },
                      ]}
                    >
                      <Ionicons
                        name="arrow-up"
                        size={14}
                        color={
                          commentInput.trim()
                            ? "#FFFFFF"
                            : themeColors.fieldText
                        }
                      />
                    </Pressable>
                  </View>
                </View>
              </View>

              {/* Bottom Submit Bar */}
              <View style={styles.bottomSubmitBar}>
                <Pressable
                  onPress={() => onClose?.()}
                  style={[
                    styles.cancelFooterBtn,
                    { borderColor: themeColors.borderColor },
                  ]}
                >
                  <NativeText
                    style={{
                      color: themeColors.mutedText,
                      fontSize: 13,
                      fontWeight: "600",
                    }}
                  >
                    Cancel
                  </NativeText>
                </Pressable>

                <Pressable
                  disabled={loading || !taskTitle.trim()}
                  onPress={() => void handleUpdateTask()}
                  style={[
                    styles.primaryFooterSubmitBtn,
                    { opacity: loading || !taskTitle.trim() ? 0.5 : 1 },
                  ]}
                >
                  <NativeText
                    style={{
                      color: "#FFFFFF",
                      fontSize: 13,
                      fontWeight: "700",
                    }}
                  >
                    {loading ? "Saving changes..." : "Save changes"}
                  </NativeText>
                </Pressable>
              </View>
            </View>
          </View>
    </ScrollView>
  );
}

export default function TaskEdit({
  navigation,
  route,
}: NativeStackScreenProps<MainStackParamList, "TaskEdit">) {
  const { isDarkmode } = useTheme();
  const isDark = Boolean(isDarkmode);

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === "ios" ? "padding" : "height"}
      enabled
      style={styles.container}
    >
      <Layout>
        <TopNav
          middleContent="Edit task"
          leftContent={
            <Ionicons
              name="chevron-back"
              size={20}
              color={isDark ? themeColor.white100 : themeColor.dark}
            />
          }
          leftAction={() => navigation.goBack()}
        />
        <TaskEditPane
          task={route.params}
          onClose={() => navigation.goBack()}
          onTaskSaved={() => navigation.goBack()}
        />
      </Layout>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  pageScrollContent: {
    flexGrow: 1,
    padding: 16,
    paddingBottom: 64,
    alignItems: "center",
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
    gap: 10,
  },
  topAvatarChip: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 6,
    paddingVertical: 4,
    borderRadius: 16,
  },
  topIconBtn: {
    width: 30,
    height: 30,
    borderRadius: 6,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  primarySaveBtn: {
    backgroundColor: "#E75246",
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 6,
  },
  asanaPaneBody: {
    paddingHorizontal: 22,
    paddingTop: 18,
    paddingBottom: 24,
  },
  asanaTitleInput: {
    fontSize: 22,
    fontWeight: "600",
    paddingVertical: 6,
    marginBottom: 14,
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
  metaInlineFlexRow: {
    flexDirection: "row",
    alignItems: "center",
  },
  metaDateControlsWrap: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 8,
  },
  metaClickableValue: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 4,
    paddingHorizontal: 4,
    borderRadius: 6,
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
  metaPopoverAnchor: {
    position: "absolute",
    top: 36,
    left: 0,
    zIndex: 7000,
  },
  asanaDuePopoverAnchor: {
    position: "absolute",
    top: 38,
    left: 0,
    zIndex: 7500,
  },
  compactDropdownMenu: {
    position: "absolute",
    top: 36,
    left: 0,
    width: 170,
    borderRadius: 10,
    borderWidth: 1,
    paddingVertical: 6,
    zIndex: 7000,
    elevation: 18,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.18,
    shadowRadius: 12,
  },
  compactMenuRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 12,
    paddingVertical: 8,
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
  statusInlineBtn: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 6,
    paddingVertical: 3,
    borderRadius: 5,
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
  customFieldValueCellWrap: {
    flex: 1,
    position: "relative",
  },
  customFieldValueBtn: {
    flex: 1,
    minHeight: 38,
    paddingHorizontal: 12,
    justifyContent: "center",
    borderWidth: 1.5,
  },
  customFieldDropdownAnchor: {
    position: "absolute",
    top: 39,
    left: 0,
    zIndex: 8000,
  },
  attrPill: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 5,
    alignSelf: "flex-start",
  },
  sectionBlock: {
    marginBottom: 24,
    zIndex: 1,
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
  sectionPlusBtn: {
    marginLeft: 6,
    padding: 3,
    borderRadius: 5,
  },
  descriptionInput: {
    minHeight: 92,
    fontSize: 13.5,
    lineHeight: 20,
    textAlignVertical: "top",
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderWidth: 1,
    borderRadius: 8,
  },
  subtasksListWrap: {
    borderTopWidth: 1,
  },
  subtaskRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 7,
    paddingHorizontal: 6,
    borderBottomWidth: 1,
    position: "relative",
  },
  subtaskReorderMenu: {
    position: "absolute",
    top: 28,
    left: 0,
    width: 138,
    borderRadius: 8,
    borderWidth: 1,
    paddingVertical: 4,
    zIndex: 6000,
    elevation: 16,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.2,
    shadowRadius: 10,
  },
  subtaskCheckCircle: {
    width: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 1.5,
    alignItems: "center",
    justifyContent: "center",
    marginRight: 9,
  },
  subtaskTextInput: {
    flex: 1,
    fontSize: 13.5,
    paddingVertical: 3,
  },
  addSubtaskRowBtn: {
    paddingVertical: 10,
    paddingHorizontal: 10,
    borderBottomWidth: 1,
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
  attachmentRemoveBtn: {
    padding: 3,
    alignSelf: "flex-start",
  },
  attachmentAddMoreTile: {
    width: 56,
    height: 56,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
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
    marginBottom: 12,
  },
  addedCommentRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    marginBottom: 10,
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
  bottomSubmitBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "flex-end",
    gap: 10,
    marginTop: 16,
  },
  cancelFooterBtn: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 6,
    borderWidth: 1,
  },
  primaryFooterSubmitBtn: {
    backgroundColor: "#E75246",
    paddingHorizontal: 18,
    paddingVertical: 8,
    borderRadius: 6,
  },
});
