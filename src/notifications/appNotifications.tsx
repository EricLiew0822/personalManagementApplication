// Shared local-notification helper for every module (Tasks, Money, Health).
// - One foreground handler, set at app start (not only after opening Tasks)
// - One permission flow: only asked on a user action, never from a background alert
// - One registry of Android channels (ids unchanged, so users' channel settings stay)
// - One tap router: every notification carries { module, screen?, params? }
import { useEffect, useRef } from "react";
import { Platform } from "react-native";
import * as Notifications from "expo-notifications";
import { AndroidImportance } from "expo-notifications";

export type NotificationPermission = "granted" | "denied" | "undetermined" | "unsupported";
export type AppModule = "tasks" | "money" | "health";

/** Payload every notification carries so a tap opens the right place. */
export type AppNotificationData = {
  module?: AppModule;
  /** MainStack route to open (e.g. "MoneyForecast") */
  screen?: string;
  params?: Record<string, unknown>;
  [key: string]: unknown;
};

export const CHANNELS = {
  tasks: {
    id: "task-inbox-alerts",
    name: "Task & Inbox alerts",
    importance: AndroidImportance.HIGH,
    vibrationPattern: [0, 200, 150, 200],
    lightColor: "#4573D2",
    enableVibrate: true,
    showBadge: true,
  },
  money: { id: "money-alerts", name: "Money alerts", importance: AndroidImportance.HIGH },
  health: { id: "reminders", name: "Daily reminders", importance: AndroidImportance.DEFAULT },
} as const;
export type ChannelKey = keyof typeof CHANNELS;

const supported = Platform.OS !== "web";
let handlerConfigured = false;

/** Call once at app start so alerts also show while the app is open. */
export function configureNotificationHandler(): void {
  if (!supported || handlerConfigured) return;
  try {
    Notifications.setNotificationHandler({
      handleNotification: async () => ({
        shouldShowBanner: true,
        shouldShowList: true,
        shouldPlaySound: true,
        shouldSetBadge: true,
      }),
    });
    handlerConfigured = true;
  } catch (error) {
    console.warn("Failed to configure notification handler:", error);
  }
}

export async function ensureChannel(key: ChannelKey): Promise<void> {
  if (Platform.OS !== "android") return;
  const { id, ...config } = CHANNELS[key];
  const vibration = "vibrationPattern" in config ? [...config.vibrationPattern] : undefined;
  try {
    await Notifications.setNotificationChannelAsync(id, { ...config, vibrationPattern: vibration });
  } catch (error) {
    console.warn(`Failed to create Android channel "${id}":`, error);
  }
}

function normalize(status?: string): NotificationPermission {
  if (status === "granted") return "granted";
  if (status === "denied") return "denied";
  return "undetermined";
}

/** Current permission, never prompts. */
export async function getNotificationPermission(): Promise<NotificationPermission> {
  if (!supported) return "unsupported";
  try {
    return normalize((await Notifications.getPermissionsAsync()).status);
  } catch {
    return "unsupported";
  }
}

/** Prompts if needed. Only call from a user action (Settings, turning a reminder on). */
export async function requestNotificationPermission(channel?: ChannelKey): Promise<NotificationPermission> {
  if (!supported) return "unsupported";
  try {
    if (channel) await ensureChannel(channel);
    const existing = await Notifications.getPermissionsAsync();
    if (existing.status === "granted") return "granted";
    return normalize((await Notifications.requestPermissionsAsync()).status);
  } catch (error) {
    console.warn("Failed to request notification permissions:", error);
    return "denied";
  }
}

/** Shows an alert now. Does nothing (no prompt) if permission isn't granted. */
export async function notifyNow(input: {
  channel: ChannelKey;
  title: string;
  body: string;
  data?: AppNotificationData;
  identifier?: string;
}): Promise<boolean> {
  if (!supported) return false;
  try {
    if ((await getNotificationPermission()) !== "granted") return false;
    await ensureChannel(input.channel);
    await Notifications.scheduleNotificationAsync({
      ...(input.identifier ? { identifier: input.identifier } : {}),
      content: {
        title: input.title,
        body: input.body,
        sound: true,
        data: (input.data ?? {}) as Record<string, unknown>,
      },
      trigger: Platform.OS === "android" ? { channelId: CHANNELS[input.channel].id } : null,
    });
    return true;
  } catch (error) {
    console.warn("Could not send notification:", error);
    return false;
  }
}

/**
 * Single tap listener for the whole app (mount once inside the navigator tree).
 * Money / Health taps open their screen; task taps open the Tasks tab, then the
 * Task module's own listener (useTaskNotificationResponses) opens the exact task.
 */
export function NotificationRouter({
  navigateTo,
}: {
  navigateTo: (routeName: string, params?: Record<string, any>) => void;
}) {
  const navigateRef = useRef(navigateTo);
  const handled = useRef<Set<string>>(new Set());
  useEffect(() => {
    navigateRef.current = navigateTo;
  }, [navigateTo]);

  useEffect(() => {
    if (!supported) return;
    let cancelled = false;

    const route = (data: AppNotificationData) => {
      if (data.screen) {
        navigateRef.current(data.screen, data.params);
      } else if (data.module === "money") {
        navigateRef.current("MainTabs", { screen: "Money" });
      } else if (data.module === "health") {
        navigateRef.current("MainTabs", { screen: "Health" });
      } else if (data.module === "tasks" || data.taskKey || data.inboxId || data.kind) {
        // Task payloads (older ones have no `module`): open the Tasks tab;
        // the Task module then opens the specific task itself.
        navigateRef.current("MainTabs", { screen: "Tasks" });
      }
    };

    const handle = (response: Notifications.NotificationResponse | null | undefined, coldStart = false) => {
      if (!response) return;
      const id = response.notification.request.identifier;
      if (handled.current.has(id)) return;
      handled.current.add(id);
      const data = (response.notification.request.content.data ?? {}) as AppNotificationData;
      // On a cold start the navigator may not be ready yet: try again shortly.
      if (coldStart) setTimeout(() => !cancelled && route(data), 600);
      else route(data);
    };

    const sub = Notifications.addNotificationResponseReceivedListener((r) => handle(r));
    void Notifications.getLastNotificationResponseAsync()
      .then((r) => handle(r, true))
      .catch(() => {});
    return () => {
      cancelled = true;
      sub.remove();
    };
  }, []);

  return null;
}
