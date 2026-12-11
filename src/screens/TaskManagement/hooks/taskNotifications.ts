import { useEffect, useRef } from "react";
import { Platform } from "react-native";
import * as Notifications from "expo-notifications";
import { TaskItem } from "../types/taskTypes";
import {
  configureNotificationHandler,
  ensureChannel,
  getNotificationPermission,
  requestNotificationPermission,
} from "../../../notifications/appNotifications";

export const TASK_NOTIFICATION_CHANNEL_ID = "task-inbox-alerts";
const TASK_REMINDER_ID_PREFIX = "task-reminder-";

export type TaskNotificationPermissionStatus =
  | "granted"
  | "denied"
  | "undetermined"
  | "unsupported";

export type TaskNotificationPayload = {
  taskKey?: string;
  inboxId?: string;
  invitationId?: string;
  mentionId?: string;
  kind?:
    | "reminder"
    | "overdue"
    | "comments"
    | "recent"
    | "invitation"
    | "mention"
    | "test";
};

// Handler, channel and permission now live in the shared helper
// (src/notifications/appNotifications); names kept for existing callers.
export function configureTaskNotificationHandler(): void {
  configureNotificationHandler();
}

export async function ensureTaskNotificationChannel(): Promise<void> {
  await ensureChannel("tasks");
}

export async function getTaskNotificationPermissionStatus(): Promise<TaskNotificationPermissionStatus> {
  return getNotificationPermission();
}

export async function requestTaskNotificationPermissions(): Promise<TaskNotificationPermissionStatus> {
  return requestNotificationPermission("tasks");
}

function parseTimeString(raw?: string): { hour: number; minute: number } {
  const cleaned = (raw ?? "").trim();
  if (!cleaned || cleaned === "-") {
    return { hour: 9, minute: 0 };
  }

  const amPmMatch = cleaned.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
  if (amPmMatch) {
    let hour = Number(amPmMatch[1]);
    const minute = Number(amPmMatch[2]);
    const period = amPmMatch[3].toUpperCase();
    if (period === "PM" && hour < 12) hour += 12;
    if (period === "AM" && hour === 12) hour = 0;
    if (
      !Number.isNaN(hour) &&
      !Number.isNaN(minute) &&
      hour >= 0 &&
      hour <= 23 &&
      minute >= 0 &&
      minute <= 59
    ) {
      return { hour, minute };
    }
  }

  if (cleaned.includes(":")) {
    const [hStr, mStr] = cleaned.split(":");
    const hour = Number(hStr);
    const minute = Number(mStr);
    if (
      !Number.isNaN(hour) &&
      !Number.isNaN(minute) &&
      hour >= 0 &&
      hour <= 23 &&
      minute >= 0 &&
      minute <= 59
    ) {
      return { hour, minute };
    }
  }

  return { hour: 9, minute: 0 };
}

export function parseTaskReminderTriggerDate(task: TaskItem): Date | null {
  if (!task.key || task.status === "Completed") return null;
  const dueStr = (task.dueDate ?? "").trim();
  if (!dueStr) return null;

  const parts = dueStr.split("/");
  if (parts.length !== 3) return null;

  const day = Number(parts[0]);
  const month = Number(parts[1]) - 1;
  const year = Number(parts[2]);
  if (Number.isNaN(day) || Number.isNaN(month) || Number.isNaN(year)) {
    return null;
  }

  const preferredTime =
    (task.dueTime ?? "").trim() || (task.reminderTime ?? "").trim();
  const { hour, minute } = parseTimeString(preferredTime);

  const triggerDate = new Date(year, month, day, hour, minute, 0, 0);
  if (
    Number.isNaN(triggerDate.getTime()) ||
    triggerDate.getTime() <= Date.now() + 5000
  ) {
    return null;
  }
  return triggerDate;
}

export function getTaskReminderIdentifier(taskKey: string): string {
  return `${TASK_REMINDER_ID_PREFIX}${taskKey}`;
}

export async function cancelTaskReminder(taskKey: string): Promise<void> {
  if (Platform.OS === "web" || !taskKey) return;
  try {
    await Notifications.cancelScheduledNotificationAsync(
      getTaskReminderIdentifier(taskKey)
    );
  } catch {
    // Ignore if no scheduled notification exists for this identifier.
  }
}

export async function scheduleTaskReminder(task: TaskItem): Promise<boolean> {
  if (Platform.OS === "web" || !task.key) return false;
  try {
    await cancelTaskReminder(task.key);
    const triggerDate = parseTaskReminderTriggerDate(task);
    if (!triggerDate) return false;

    const permission = await getTaskNotificationPermissionStatus();
    if (permission !== "granted") return false;

    await ensureTaskNotificationChannel();

    const trigger: Notifications.DateTriggerInput = {
      type: Notifications.SchedulableTriggerInputTypes.DATE,
      date: triggerDate,
      ...(Platform.OS === "android"
        ? { channelId: TASK_NOTIFICATION_CHANNEL_ID }
        : {}),
    };

    const priorityLabel = task.priority ? ` · ${task.priority} priority` : "";
    await Notifications.scheduleNotificationAsync({
      identifier: getTaskReminderIdentifier(task.key),
      content: {
        title: `Task reminder: ${task.taskTitle || "Untitled task"}`,
        body: `Due ${task.dueDate}${
          task.dueTime || (task.reminderTime && task.reminderTime !== "-")
            ? ` at ${task.dueTime || task.reminderTime}`
            : ""
        }${priorityLabel}`,
        sound: true,
        data: {
          taskKey: task.key,
          kind: "reminder",
        } satisfies TaskNotificationPayload,
      },
      trigger,
    });
    return true;
  } catch (error) {
    console.warn("Failed to schedule task reminder:", task.key, error);
    return false;
  }
}

export async function cancelAllTaskReminders(): Promise<void> {
  if (Platform.OS === "web") return;
  try {
    const scheduled = await Notifications.getAllScheduledNotificationsAsync();
    const taskReminderIds = scheduled
      .map((item) => item.identifier)
      .filter((id) => id.startsWith(TASK_REMINDER_ID_PREFIX));

    await Promise.all(
      taskReminderIds.map((id) =>
        Notifications.cancelScheduledNotificationAsync(id).catch(() => {})
      )
    );
  } catch (error) {
    console.warn("Failed to cancel task reminders:", error);
  }
}

export async function getScheduledTaskReminderCount(): Promise<number> {
  if (Platform.OS === "web") return 0;
  try {
    const scheduled = await Notifications.getAllScheduledNotificationsAsync();
    return scheduled.filter((item) =>
      item.identifier.startsWith(TASK_REMINDER_ID_PREFIX)
    ).length;
  } catch {
    return 0;
  }
}

export async function syncAllTaskReminders(
  tasks: TaskItem[],
  enabled: boolean
): Promise<number> {
  if (Platform.OS === "web") return 0;
  if (!enabled) {
    await cancelAllTaskReminders();
    return 0;
  }

  const permission = await getTaskNotificationPermissionStatus();
  if (permission !== "granted") {
    return 0;
  }

  try {
    await cancelAllTaskReminders();
    let scheduledCount = 0;
    for (const task of tasks) {
      const ok = await scheduleTaskReminder(task);
      if (ok) scheduledCount += 1;
    }
    return scheduledCount;
  } catch (error) {
    console.warn("Failed to sync task reminders:", error);
    return 0;
  }
}

export type InboxAlertEntry = {
  id: string;
  kind: "overdue" | "comments" | "recent" | "invitation" | "mention";
  title: string;
  subtitle: string;
  task?: TaskItem;
  taskKey?: string;
  invitationId?: string;
  mentionId?: string;
};

export async function triggerInboxLocalNotification(input: {
  identifier?: string;
  title: string;
  body: string;
  data?: TaskNotificationPayload;
}): Promise<boolean> {
  if (Platform.OS === "web") return false;
  try {
    const permission = await getTaskNotificationPermissionStatus();
    if (permission !== "granted") return false;

    await ensureTaskNotificationChannel();

    const trigger: Notifications.NotificationTriggerInput =
      Platform.OS === "android"
        ? { channelId: TASK_NOTIFICATION_CHANNEL_ID }
        : null;

    await Notifications.scheduleNotificationAsync({
      ...(input.identifier ? { identifier: input.identifier } : {}),
      content: {
        title: input.title,
        body: input.body,
        sound: true,
        data: (input.data ?? { kind: "recent" }) as Record<string, unknown>,
      },
      trigger,
    });
    return true;
  } catch (error) {
    console.warn("Failed to trigger Inbox local notification:", error);
    return false;
  }
}

export async function notifyNewInboxItems(
  items: InboxAlertEntry[],
  notifiedIds: Set<string>
): Promise<number> {
  if (Platform.OS === "web" || items.length === 0) return 0;

  const permission = await getTaskNotificationPermissionStatus();
  if (permission !== "granted") return 0;

  const unseen = items.filter((item) => !notifiedIds.has(item.id));
  if (unseen.length === 0) return 0;

  // Mark all unseen IDs upfront so concurrent renders cannot double-fire
  unseen.forEach((item) => notifiedIds.add(item.id));

  const maxIndividual = unseen.length > 5 ? 4 : unseen.length;
  const toShow = unseen.slice(0, maxIndividual);
  let sentCount = 0;

  for (const item of toShow) {
    const kindPrefix =
      item.kind === "overdue"
        ? ""
        : item.kind === "invitation"
        ? "Project invitation · "
        : item.kind === "mention"
        ? "@Mention · "
        : item.kind === "comments"
        ? "Inbox comment · "
        : "Inbox update · ";
    const resolvedTaskKey = item.taskKey || item.task?.key;
    const ok = await triggerInboxLocalNotification({
      identifier: `inbox-${item.id}`,
      title: `${kindPrefix}${item.title}`,
      body: item.subtitle,
      data: {
        ...(resolvedTaskKey ? { taskKey: resolvedTaskKey } : {}),
        ...(item.invitationId ? { invitationId: item.invitationId } : {}),
        ...(item.mentionId ? { mentionId: item.mentionId } : {}),
        inboxId: item.id,
        kind: item.kind,
      },
    });
    if (ok) sentCount += 1;
  }

  const remaining = unseen.length - toShow.length;
  if (remaining > 0) {
    const ok = await triggerInboxLocalNotification({
      title: `Inbox · ${remaining} more ${
        remaining === 1 ? "alert" : "alerts"
      }`,
      body: "Tap to view all unread Inbox messages.",
      data: {
        kind: "recent",
      },
    });
    if (ok) sentCount += 1;
  }

  return sentCount;
}

export async function syncInboxBadgeCount(unreadCount: number): Promise<void> {
  if (Platform.OS === "web") return;
  try {
    const permission = await getTaskNotificationPermissionStatus();
    if (permission !== "granted") return;
    await Notifications.setBadgeCountAsync(Math.max(0, Math.floor(unreadCount)));
  } catch {
    // Badge updates may be unsupported on certain Android launchers.
  }
}

export function useTaskNotificationResponses(
  onOpenTask: (payload: TaskNotificationPayload) => void
): void {
  const onOpenTaskRef = useRef(onOpenTask);
  const handledIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    onOpenTaskRef.current = onOpenTask;
  }, [onOpenTask]);

  useEffect(() => {
    if (Platform.OS === "web") return;

    const handleResponse = (
      response: Notifications.NotificationResponse | null | undefined
    ) => {
      if (!response) return;
      const notifId = response.notification.request.identifier;
      if (handledIdsRef.current.has(notifId)) return;
      handledIdsRef.current.add(notifId);

      const rawData = response.notification.request.content.data as
        | TaskNotificationPayload
        | undefined;
      if (rawData && (rawData.taskKey || rawData.inboxId || rawData.kind)) {
        onOpenTaskRef.current(rawData);
      }
    };

    const sub =
      Notifications.addNotificationResponseReceivedListener(handleResponse);

    void Notifications.getLastNotificationResponseAsync()
      .then((initialResponse) => {
        handleResponse(initialResponse);
      })
      .catch(() => {});

    return () => {
      sub.remove();
    };
  }, []);
}
