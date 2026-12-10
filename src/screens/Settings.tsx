import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useLatestRef } from "../hooks/useLatestRef";
import { Ionicons } from "@expo/vector-icons";
import { NativeStackScreenProps } from "@react-navigation/native-stack";
import {
  ActivityIndicator,
  AppState,
  Linking,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import {
  doc,
  onSnapshot,
  setDoc,
} from "firebase/firestore";
import {
  AppCard,
  AppScreen,
  PageHeader,
  SectionTitle,
} from "../components/AppUI";
import { useDesktopShell } from "../components/DesktopShell";
import {
  CURRENCY_OPTIONS,
  LANGUAGE_OPTIONS,
  UNIT_OPTIONS,
  useAppPreferences,
  type AppThemeMode,
} from "../provider/AppPreferencesProvider";
import { useHealth } from "./HealthFitness/data/HealthProvider";
import {
  parseTime,
  remindersSupported,
  scheduleDailyReminder,
} from "./HealthFitness/data/healthReminders";
import {
  cancelAllTaskReminders,
  getScheduledTaskReminderCount,
  getTaskNotificationPermissionStatus,
  requestTaskNotificationPermissions,
  syncInboxBadgeCount,
  TaskNotificationPermissionStatus,
  triggerInboxLocalNotification,
} from "./TaskManagement/hooks/taskNotifications";
import { MainStackParamList } from "../types/navigation";
import { radii, spacing, useAppTheme } from "../theme/appTheme";
import { auth, db } from "../config/firebase";

type ActiveModal =
  | "notifications"
  | "taskReminders"
  | "healthReminders"
  | "colorMode"
  | "language"
  | "currency"
  | "units"
  | "switching" // brief gap between two popups (iOS can't open one while another closes)
  | null;

const COLOR_MODE_OPTIONS: { mode: AppThemeMode; label: string; detail: string }[] = [
  { mode: "system", label: "Automatic", detail: "Follow your device setting" },
  { mode: "light", label: "Light", detail: "Always use the light theme" },
  { mode: "dark", label: "Dark", detail: "Always use the dark theme" },
];

const HEALTH_TIME_PRESETS = ["08:00", "12:30", "18:00", "21:00"];

// Bare host used when Settings is opened as a direct popup (no page behind it)
function SheetHost({ children }: { children: React.ReactNode; maxWidth?: number }) {
  return <View style={{ flex: 1 }}>{children}</View>;
}

export default function Settings({
  navigation,
  route,
}: NativeStackScreenProps<MainStackParamList, "Settings">) {
  // Direct mode: opened from the Account tab to show one popup only
  const directOpen = route.params?.open;
  const { colors, isDarkmode, toggleTheme } = useAppTheme();
  const {
    language,
    languageOption,
    locale,
    currency,
    currencyOption,
    themeMode,
    setThemeMode,
    units,
    unitOption,
    setLanguage,
    setCurrency,
    setUnits,
    resetRegionalDefaults,
    formatWeight,
    formatCurrencyAmount,
    t,
    tr,
  } = useAppPreferences();
  const { data: healthData, store: healthStore } = useHealth();
  const { tasksBridge } = useDesktopShell();

  const uid = auth.currentUser?.uid ?? "";

  const [activeModal, setActiveModal] = useState<ActiveModal>(directOpen ?? null);

  // In direct mode, leave once no popup is showing (closed here, or on return
  // from a screen opened from a popup, e.g. Money preferences)
  const activeModalRef = useLatestRef<ActiveModal>(activeModal);
  useEffect(() => {
    if (!directOpen) return;
    const leaveIfIdle = () => {
      if (activeModalRef.current === null && navigation.isFocused() && navigation.canGoBack()) {
        navigation.goBack();
      }
    };
    leaveIfIdle();
    return navigation.addListener("focus", leaveIfIdle);
  }, [activeModal, activeModalRef, directOpen, navigation]);
  const [hoveredRow, setHoveredRow] = useState<string | null>(null);
  const [banner, setBanner] = useState<{
    tone: "success" | "info" | "warning";
    text: string;
  } | null>(null);

  // Live Task reminder state from TaskProject/{uid} + Expo Notifications
  const [taskPrefsLoaded, setTaskPrefsLoaded] = useState(false);
  const [taskNotifEnabled, setTaskNotifEnabled] = useState(false);
  const [taskNotifPermission, setTaskNotifPermission] =
    useState<TaskNotificationPermissionStatus>(
      Platform.OS === "web" ? "unsupported" : "undetermined"
    );
  const [scheduledTaskCount, setScheduledTaskCount] = useState(0);
  const [taskBusy, setTaskBusy] = useState(false);
  const [taskModalMessage, setTaskModalMessage] = useState<string | null>(null);

  // Health reminder editor draft state (backed by HealthGoal/{uid} via useHealth)
  const savedHealthTime = (healthData.goals.reminderTime || "").trim();
  const [healthEnabledDraft, setHealthEnabledDraft] = useState(
    Boolean(savedHealthTime)
  );
  const [healthTimeDraft, setHealthTimeDraft] = useState(
    savedHealthTime || "18:00"
  );
  const [healthSaving, setHealthSaving] = useState(false);
  const [healthModalError, setHealthModalError] = useState<string | null>(null);

  // Auto-dismiss transient status banner
  useEffect(() => {
    if (!banner) return;
    const timer = setTimeout(() => setBanner(null), 3200);
    return () => clearTimeout(timer);
  }, [banner]);

  // Subscribe to live TaskProject/{uid}.notificationsEnabled in Firestore
  useEffect(() => {
    if (!uid) return;

    const ref = doc(db, "TaskProject", uid);
    const unsub = onSnapshot(
      ref,
      (snap) => {
        const data = snap.data();
        setTaskNotifEnabled(Boolean(data?.notificationsEnabled));
        setTaskPrefsLoaded(true);
      },
      () => {
        setTaskPrefsLoaded(true);
      }
    );
    return unsub;
  }, [uid]);

  const effectiveTaskPrefsLoaded = !uid || taskPrefsLoaded;
  const effectiveTaskNotifEnabled = uid ? taskNotifEnabled : false;

  // Refresh live OS notification permission & scheduled task reminder count
  const refreshTaskNotifDeviceState = useCallback(async () => {
    const status = await getTaskNotificationPermissionStatus();
    setTaskNotifPermission(status);
    const count = await getScheduledTaskReminderCount();
    setScheduledTaskCount(count);
  }, []);

  useEffect(() => {
    let active = true;
    const syncDeviceState = async () => {
      const status = await getTaskNotificationPermissionStatus();
      const count = await getScheduledTaskReminderCount();
      if (!active) return;
      setTaskNotifPermission(status);
      setScheduledTaskCount(count);
    };
    void syncDeviceState();
    const unsubFocus = navigation.addListener("focus", () => {
      void syncDeviceState();
    });
    return () => {
      active = false;
      unsubFocus();
    };
  }, [navigation]);

  // Notifications sheet: keep the permission row current (also after
  // returning from the phone's Settings app)
  useEffect(() => {
    if (activeModal !== "notifications" || Platform.OS === "web") return;
    const timer = setTimeout(() => void refreshTaskNotifDeviceState(), 0);
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") void refreshTaskNotifDeviceState();
    });
    return () => {
      clearTimeout(timer);
      sub.remove();
    };
  }, [activeModal, refreshTaskNotifDeviceState]);

  // One app-wide permission (Tasks, Health and Money alerts share it)
  const handleAllowNotifications = async () => {
    if (taskNotifPermission === "granted") return;
    if (taskNotifPermission === "denied") {
      void Linking.openSettings().catch(() => {});
      return;
    }
    const status = await requestTaskNotificationPermissions();
    setTaskNotifPermission(status);
  };

  const navigateToMainTab = (
    screen: "Profile" | "Tasks" | "Health",
    params?: Record<string, unknown>
  ) => {
    (
      navigation as unknown as {
        navigate: (name: string, p?: Record<string, unknown>) => void;
      }
    ).navigate("MainTabs", params ? { screen, params } : { screen });
  };

  const handleBack = () => {
    if (navigation.canGoBack()) {
      navigation.goBack();
    } else {
      navigateToMainTab("Profile");
    }
  };

  // Close the current popup, then open the next one once it has gone
  const switchModal = (openNext: () => void) => {
    setActiveModal("switching");
    setTimeout(openNext, Platform.OS === "ios" ? 350 : 0);
  };

  const openTaskRemindersModal = () => {
    setTaskModalMessage(null);
    void refreshTaskNotifDeviceState();
    setActiveModal("taskReminders");
  };

  const openHealthRemindersModal = () => {
    const current = (healthData.goals.reminderTime || "").trim();
    setHealthEnabledDraft(Boolean(current));
    setHealthTimeDraft(current || "18:00");
    setHealthModalError(null);
    setActiveModal("healthReminders");
  };

  const handleToggleTaskReminders = async () => {
    if (!uid || taskBusy) return;
    setTaskBusy(true);
    setTaskModalMessage(null);

    try {
      const nextEnabled = !taskNotifEnabled;

      if (nextEnabled && Platform.OS !== "web") {
        const status = await requestTaskNotificationPermissions();
        setTaskNotifPermission(status);
        if (status !== "granted") {
          setTaskModalMessage(
            "Notifications are blocked in your device settings. Enable them to receive task alerts."
          );
          return;
        }
      }

      await setDoc(
        doc(db, "TaskProject", uid),
        {
          notificationsEnabled: nextEnabled,
          updatedDate: Date.now(),
        },
        { merge: true }
      );
      setTaskNotifEnabled(nextEnabled);

      if (!nextEnabled && Platform.OS !== "web") {
        await cancelAllTaskReminders();
        await syncInboxBadgeCount(0);
      }

      await refreshTaskNotifDeviceState();

      if (nextEnabled) {
        setTaskModalMessage(
          Platform.OS === "web"
            ? "Saved to your account. Live Inbox alerts are active on web; push notifications fire on iOS & Android."
            : "Task reminders enabled. Scheduled alerts will sync with your due tasks."
        );
      } else {
        setTaskModalMessage("Task reminders turned off.");
      }
    } catch (error) {
      setTaskModalMessage(
        error instanceof Error
          ? error.message
          : "Couldn't update task reminder preference."
      );
    } finally {
      setTaskBusy(false);
    }
  };

  const handleSendTaskTestAlert = async () => {
    if (Platform.OS === "web") {
      setTaskModalMessage(
        "Test push notifications require an iOS or Android device. In-app Inbox alerts work automatically on web."
      );
      return;
    }
    setTaskBusy(true);
    setTaskModalMessage(null);
    try {
      const status = await requestTaskNotificationPermissions();
      setTaskNotifPermission(status);
      if (status !== "granted") {
        setTaskModalMessage(
          "Please allow notifications in your phone settings first."
        );
        return;
      }
      const sent = await triggerInboxLocalNotification({
        title: "Task reminder test",
        body: "Task & Inbox notifications are active and working.",
        data: { kind: "test" },
      });
      setTaskModalMessage(
        sent
          ? "Test notification sent to this device."
          : "Couldn't send test notification right now."
      );
    } finally {
      setTaskBusy(false);
    }
  };

  const handleOpenTaskInbox = () => {
    setActiveModal(null);
    tasksBridge?.onSelectSection("inbox");
    navigateToMainTab("Tasks");
  };

  const handleSaveHealthReminder = async () => {
    if (healthSaving) return;
    setHealthModalError(null);

    const nextTime = healthEnabledDraft ? healthTimeDraft.trim() : "";
    if (healthEnabledDraft && !parseTime(nextTime)) {
      setHealthModalError(
        "Enter a valid 24-hour time in HH:MM format (e.g. 08:30 or 18:00)."
      );
      return;
    }

    setHealthSaving(true);
    try {
      const scheduleMsg = await scheduleDailyReminder(nextTime);
      await healthStore.saveGoals({
        ...healthData.goals,
        reminderTime: nextTime,
      });
      setActiveModal(null);
      setBanner({
        tone: "success",
        text: nextTime
          ? remindersSupported
            ? scheduleMsg
            : `Health reminder saved for ${nextTime} daily (fires on mobile).`
          : "Daily health reminder turned off.",
      });
    } catch (error) {
      setHealthModalError(
        error instanceof Error
          ? error.message
          : "Couldn't save health reminder."
      );
    } finally {
      setHealthSaving(false);
    }
  };

  const handleOpenHealthGoals = () => {
    setActiveModal(null);
    navigateToMainTab("Health", { screen: "HealthGoals" });
  };

  const handleOpenMoneySettings = () => {
    setActiveModal(null);
    navigation.navigate("MoneyPreferences");
  };

  const sampleDatePreview = useMemo(() => {
    try {
      return new Date().toLocaleDateString(locale, {
        month: "short",
        day: "numeric",
        year: "numeric",
      });
    } catch {
      return new Date().toLocaleDateString();
    }
  }, [locale]);

  const taskReminderDescription = useMemo(() => {
    if (!effectiveTaskPrefsLoaded) return "Loading task reminder status...";
    if (Platform.OS === "web") {
      return effectiveTaskNotifEnabled
        ? "Enabled · In-app Inbox alerts active (push on mobile)"
        : "Off · Tap to enable task & Inbox alerts";
    }
    if (taskNotifPermission === "denied") {
      return "Blocked in device settings · Tap to manage";
    }
    if (effectiveTaskNotifEnabled && taskNotifPermission === "granted") {
      return scheduledTaskCount > 0
        ? `Enabled · ${scheduledTaskCount} scheduled ${
            scheduledTaskCount === 1 ? "reminder" : "reminders"
          }`
        : "Enabled · Active for upcoming tasks & Inbox";
    }
    return "Off · Tap to enable due-task and Inbox alerts";
  }, [
    effectiveTaskNotifEnabled,
    effectiveTaskPrefsLoaded,
    scheduledTaskCount,
    taskNotifPermission,
  ]);

  const healthReminderDescription = useMemo(() => {
    if (!savedHealthTime) {
      return "Off · Tap to schedule a daily meal & workout reminder";
    }
    return remindersSupported
      ? `Daily at ${savedHealthTime}`
      : `Saved for ${savedHealthTime} daily (fires on mobile)`;
  }, [savedHealthTime]);

  const isRegionalCustomized =
    language !== "en-MY" || currency !== "MYR" || units !== "metric";

  const Container = directOpen ? SheetHost : AppScreen;

  return (
    <Container maxWidth={760}>
      {!directOpen ? (
      <>
      <Pressable
        accessibilityRole="button"
        onPress={handleBack}
        style={({ pressed }) => [styles.back, pressed && { opacity: 0.72 }]}
      >
        <Ionicons name="arrow-back" size={20} color={colors.primary} />
        <Text style={[styles.backText, { color: colors.primary }]}>
          {navigation.canGoBack() ? t("back") : t("profile")}
        </Text>
      </Pressable>

      <PageHeader
        eyebrow={t("eyebrowPreferences")}
        title={t("settingsTitle")}
        description={t("settingsSubtitle")}
      />

      {banner ? (
        <View
          style={[
            styles.banner,
            {
              backgroundColor:
                banner.tone === "warning"
                  ? colors.warningSoft
                  : banner.tone === "success"
                  ? colors.successSoft
                  : colors.secondarySoft,
              borderColor:
                banner.tone === "warning"
                  ? colors.warning
                  : banner.tone === "success"
                  ? colors.success
                  : colors.borderStrong,
            },
          ]}
        >
          <Ionicons
            name={
              banner.tone === "warning"
                ? "alert-circle-outline"
                : "checkmark-circle-outline"
            }
            size={18}
            color={
              banner.tone === "warning"
                ? colors.warning
                : banner.tone === "success"
                ? colors.success
                : colors.info
            }
          />
          <Text style={[styles.bannerText, { color: colors.text }]}>
            {tr(banner.text)}
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t("close")}
            onPress={() => setBanner(null)}
          >
            <Ionicons name="close" size={16} color={colors.textMuted} />
          </Pressable>
        </View>
      ) : null}

      <SectionTitle>{t("sectionAppearance")}</SectionTitle>
      <AppCard style={styles.cardCompact}>
        <SettingRow
          icon={isDarkmode ? "moon-outline" : "sunny-outline"}
          title={t("darkMode")}
          description={isDarkmode ? t("darkModeOn") : t("darkModeOff")}
          hovered={hoveredRow === "darkMode"}
          onHoverIn={() => setHoveredRow("darkMode")}
          onHoverOut={() =>
            setHoveredRow((prev) => (prev === "darkMode" ? null : prev))
          }
          onPress={toggleTheme}
          right={
            <ThemeToggleSwitch
              value={isDarkmode}
              isDarkmode={isDarkmode}
              accessibilityLabel={t("darkMode")}
              onValueChange={toggleTheme}
            />
          }
        />
      </AppCard>

      <SectionTitle>{t("sectionNotifications")}</SectionTitle>
      <AppCard style={styles.cardCompact}>
        <SettingRow
          icon="notifications-outline"
          title={t("taskReminders")}
          description={tr(taskReminderDescription)}
          hovered={hoveredRow === "taskReminders"}
          onHoverIn={() => setHoveredRow("taskReminders")}
          onHoverOut={() =>
            setHoveredRow((prev) => (prev === "taskReminders" ? null : prev))
          }
          onPress={openTaskRemindersModal}
          right={
            <View style={styles.rightCluster}>
              <StatusPill
                active={effectiveTaskNotifEnabled}
                label={tr(effectiveTaskNotifEnabled ? "On" : "Off")}
              />
              <Ionicons
                name="chevron-forward"
                size={18}
                color={colors.textMuted}
              />
            </View>
          }
        />
        <View style={[styles.divider, { backgroundColor: colors.border }]} />
        <SettingRow
          icon="heart-outline"
          title={t("healthReminders")}
          description={tr(healthReminderDescription)}
          hovered={hoveredRow === "healthReminders"}
          onHoverIn={() => setHoveredRow("healthReminders")}
          onHoverOut={() =>
            setHoveredRow((prev) => (prev === "healthReminders" ? null : prev))
          }
          onPress={openHealthRemindersModal}
          right={
            <View style={styles.rightCluster}>
              <StatusPill
                active={Boolean(savedHealthTime)}
                label={savedHealthTime || tr("Off")}
              />
              <Ionicons
                name="chevron-forward"
                size={18}
                color={colors.textMuted}
              />
            </View>
          }
        />
      </AppCard>

      <SectionTitle>{t("sectionRegional")}</SectionTitle>
      <AppCard style={styles.cardCompact}>
        <SettingRow
          icon="language-outline"
          title={t("language")}
          description={`${languageOption.label} · ${sampleDatePreview}`}
          hovered={hoveredRow === "language"}
          onHoverIn={() => setHoveredRow("language")}
          onHoverOut={() =>
            setHoveredRow((prev) => (prev === "language" ? null : prev))
          }
          onPress={() => setActiveModal("language")}
          right={
            <View style={styles.rightCluster}>
              <Text style={[styles.valueTag, { color: colors.textSecondary }]}>
                {languageOption.nativeLabel}
              </Text>
              <Ionicons
                name="chevron-forward"
                size={18}
                color={colors.textMuted}
              />
            </View>
          }
        />
        <View style={[styles.divider, { backgroundColor: colors.border }]} />
        <SettingRow
          icon="cash-outline"
          title={t("currency")}
          description={`${tr(currencyOption.name)} (${currencyOption.code}) · ${formatCurrencyAmount(
            125000
          )}`}
          hovered={hoveredRow === "currency"}
          onHoverIn={() => setHoveredRow("currency")}
          onHoverOut={() =>
            setHoveredRow((prev) => (prev === "currency" ? null : prev))
          }
          onPress={() => setActiveModal("currency")}
          right={
            <View style={styles.rightCluster}>
              <Text style={[styles.valueTag, { color: colors.textSecondary }]}>
                {currencyOption.code}
              </Text>
              <Ionicons
                name="chevron-forward"
                size={18}
                color={colors.textMuted}
              />
            </View>
          }
        />
        <View style={[styles.divider, { backgroundColor: colors.border }]} />
        <SettingRow
          icon="speedometer-outline"
          title={t("units")}
          description={`${tr(unitOption.label)} · ${tr(unitOption.detail)} (${formatWeight(
            65
          )})`}
          hovered={hoveredRow === "units"}
          onHoverIn={() => setHoveredRow("units")}
          onHoverOut={() =>
            setHoveredRow((prev) => (prev === "units" ? null : prev))
          }
          onPress={() => setActiveModal("units")}
          right={
            <View style={styles.rightCluster}>
              <Text style={[styles.valueTag, { color: colors.textSecondary }]}>
                {tr(unitOption.label)}
              </Text>
              <Ionicons
                name="chevron-forward"
                size={18}
                color={colors.textMuted}
              />
            </View>
          }
        />
      </AppCard>

      {isRegionalCustomized ? (
        <Pressable
          accessibilityRole="button"
          onPress={() => {
            resetRegionalDefaults();
            setBanner({
              tone: "info",
              text: "Regional preferences reset to English (MY), MYR, and Metric.",
            });
          }}
          style={({ pressed }) => [
            styles.resetBtn,
            { borderColor: colors.border, backgroundColor: colors.surface },
            pressed && { opacity: 0.78 },
          ]}
        >
          <Ionicons
            name="refresh-outline"
            size={15}
            color={colors.textSecondary}
          />
          <Text
            style={[styles.resetBtnText, { color: colors.textSecondary }]}
          >
            {t("resetDefaults")}
          </Text>
        </Pressable>
      ) : null}
      </>
      ) : null}

      {/* Notifications chooser (direct mode from the Account tab) */}
      <SettingsModal
        visible={activeModal === "notifications"}
        title={t("sectionNotifications")}
        subtitle={tr("Choose which reminders to manage.")}
        onClose={() => setActiveModal(null)}
      >
        {/* One app-wide permission row (shared notification helper) */}
        {Platform.OS !== "web" ? (
          <NotificationPermissionRow
            status={taskNotifPermission}
            onPress={() => void handleAllowNotifications()}
          />
        ) : null}
        <View style={{ gap: 8 }}>
          <OptionRow
            title={t("taskReminders")}
            subtitle={tr(taskReminderDescription)}
            selected={false}
            onPress={() => switchModal(openTaskRemindersModal)}
          />
          <OptionRow
            title={t("healthReminders")}
            subtitle={tr(healthReminderDescription)}
            selected={false}
            onPress={() => switchModal(openHealthRemindersModal)}
          />
        </View>
      </SettingsModal>

      {/* Task Reminders Modal */}
      <SettingsModal
        visible={activeModal === "taskReminders"}
        title={t("taskReminders")}
        subtitle={tr(
          "Manage due-task notifications and Inbox alerts synced to your account."
        )}
        onClose={() => !taskBusy && setActiveModal(null)}
      >
        <View
          style={[
            styles.modalSwitchBox,
            {
              backgroundColor: colors.surfaceSubtle,
              borderColor: colors.border,
            },
          ]}
        >
          <View style={{ flex: 1 }}>
            <Text style={[styles.modalItemTitle, { color: colors.text }]}>
              {tr("Enable task & Inbox alerts")}
            </Text>
            <Text
              style={[styles.modalItemSub, { color: colors.textSecondary }]}
            >
              {tr(
                `Syncs with Task Management (${
                  effectiveTaskNotifEnabled ? "Active" : "Off"
                }).`
              )}
            </Text>
          </View>
          {taskBusy ? (
            <ActivityIndicator size="small" color={colors.primary} />
          ) : (
            <ThemeToggleSwitch
              value={effectiveTaskNotifEnabled}
              isDarkmode={isDarkmode}
              accessibilityLabel="Toggle task reminders"
              onValueChange={() => void handleToggleTaskReminders()}
            />
          )}
        </View>

        <View
          style={[
            styles.metaBox,
            { backgroundColor: colors.surface, borderColor: colors.border },
          ]}
        >
          <MetaLine
            label={tr("Permission")}
            value={tr(
              Platform.OS === "web"
                ? "Web browser (in-app Inbox)"
                : taskNotifPermission === "granted"
                ? "Allowed"
                : taskNotifPermission === "denied"
                ? "Blocked in OS settings"
                : "Not requested yet"
            )}
          />
          {Platform.OS !== "web" ? (
            <MetaLine
              label={tr("Scheduled reminders")}
              value={String(scheduledTaskCount)}
            />
          ) : null}
        </View>

        {taskModalMessage ? (
          <Text
            style={[
              styles.modalNotice,
              {
                color: colors.textSecondary,
                backgroundColor: colors.surfaceSubtle,
              },
            ]}
          >
            {tr(taskModalMessage)}
          </Text>
        ) : null}

        <View style={styles.modalActions}>
          {Platform.OS !== "web" ? (
            <Pressable
              accessibilityRole="button"
              disabled={taskBusy}
              onPress={() => void handleSendTaskTestAlert()}
              style={({ pressed }) => [
                styles.secondaryBtn,
                {
                  borderColor: colors.borderStrong,
                  backgroundColor: pressed
                    ? colors.surfaceSubtle
                    : colors.surface,
                },
              ]}
            >
              <Ionicons
                name="paper-plane-outline"
                size={15}
                color={colors.text}
              />
              <Text style={[styles.secondaryBtnText, { color: colors.text }]}>
                {tr("Send test alert")}
              </Text>
            </Pressable>
          ) : null}
          <Pressable
            accessibilityRole="button"
            onPress={handleOpenTaskInbox}
            style={({ pressed }) => [
              styles.primaryBtn,
              {
                backgroundColor: pressed
                  ? colors.primaryPressed
                  : colors.primary,
              },
            ]}
          >
            <Text style={[styles.primaryBtnText, { color: colors.onPrimary }]}>
              {tr("Open task Inbox")}
            </Text>
          </Pressable>
        </View>
      </SettingsModal>

      {/* Health Reminders Modal */}
      <SettingsModal
        visible={activeModal === "healthReminders"}
        title={t("healthReminders")}
        subtitle={tr(
          "Set your daily reminder time for meals, workouts, sleep, and check-ins."
        )}
        onClose={() => !healthSaving && setActiveModal(null)}
      >
        <View
          style={[
            styles.modalSwitchBox,
            {
              backgroundColor: colors.surfaceSubtle,
              borderColor: colors.border,
            },
          ]}
        >
          <View style={{ flex: 1 }}>
            <Text style={[styles.modalItemTitle, { color: colors.text }]}>
              {tr("Daily health reminder")}
            </Text>
            <Text
              style={[styles.modalItemSub, { color: colors.textSecondary }]}
            >
              {tr(
                healthEnabledDraft
                  ? `Scheduled for ${healthTimeDraft || "18:00"} daily`
                  : "No daily reminder scheduled"
              )}
            </Text>
          </View>
          <ThemeToggleSwitch
            value={healthEnabledDraft}
            isDarkmode={isDarkmode}
            accessibilityLabel="Toggle daily health reminder"
            onValueChange={() => {
              setHealthModalError(null);
              setHealthEnabledDraft((prev) => !prev);
            }}
          />
        </View>

        {healthEnabledDraft ? (
          <View style={{ gap: 10 }}>
            <Text style={[styles.fieldLabel, { color: colors.textSecondary }]}>
              {tr("Quick presets")}
            </Text>
            <View style={styles.presetRow}>
              {HEALTH_TIME_PRESETS.map((preset) => {
                const selected = healthTimeDraft.trim() === preset;
                return (
                  <Pressable
                    key={preset}
                    accessibilityRole="button"
                    onPress={() => {
                      setHealthTimeDraft(preset);
                      setHealthModalError(null);
                    }}
                    style={[
                      styles.presetChip,
                      {
                        borderColor: selected ? colors.primary : colors.border,
                        backgroundColor: selected
                          ? colors.primarySoft
                          : colors.surface,
                      },
                    ]}
                  >
                    <Text
                      style={{
                        color: selected ? colors.primary : colors.text,
                        fontSize: 13,
                        fontWeight: selected ? "700" : "500",
                      }}
                    >
                      {preset}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <Text style={[styles.fieldLabel, { color: colors.textSecondary }]}>
              {tr("Custom time (24-hour HH:MM)")}
            </Text>
            <TextInput
              value={healthTimeDraft}
              onChangeText={(val) => {
                setHealthTimeDraft(val);
                setHealthModalError(null);
              }}
              placeholder="18:00"
              placeholderTextColor={colors.textMuted}
              keyboardType="numbers-and-punctuation"
              maxLength={5}
              style={[
                styles.timeInput,
                {
                  color: colors.text,
                  backgroundColor: colors.surfaceSubtle,
                  borderColor: healthModalError
                    ? colors.danger
                    : colors.borderStrong,
                },
              ]}
            />
          </View>
        ) : null}

        {!remindersSupported ? (
          <Text
            style={[
              styles.modalNotice,
              {
                color: colors.textSecondary,
                backgroundColor: colors.surfaceSubtle,
              },
            ]}
          >
            {tr(
              "Your reminder time is saved to Firebase and synced across devices; local notifications trigger on iOS and Android."
            )}
          </Text>
        ) : null}

        {healthModalError ? (
          <Text
            style={[
              styles.modalNotice,
              { color: colors.danger, backgroundColor: colors.dangerSoft },
            ]}
          >
            {healthModalError}
          </Text>
        ) : null}

        <View style={styles.modalActions}>
          <Pressable
            accessibilityRole="button"
            disabled={healthSaving}
            onPress={handleOpenHealthGoals}
            style={({ pressed }) => [
              styles.secondaryBtn,
              {
                borderColor: colors.borderStrong,
                backgroundColor: pressed
                  ? colors.surfaceSubtle
                  : colors.surface,
              },
            ]}
          >
            <Text style={[styles.secondaryBtnText, { color: colors.text }]}>
              {tr("Open health goals")}
            </Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            disabled={healthSaving}
            onPress={() => void handleSaveHealthReminder()}
            style={({ pressed }) => [
              styles.primaryBtn,
              {
                backgroundColor: pressed
                  ? colors.primaryPressed
                  : colors.primary,
                opacity: healthSaving ? 0.65 : 1,
              },
            ]}
          >
            <Text style={[styles.primaryBtnText, { color: colors.onPrimary }]}>
              {healthSaving ? t("saving") : t("save")}
            </Text>
          </Pressable>
        </View>
      </SettingsModal>

      {/* Language Picker Modal */}
      <SettingsModal
        visible={activeModal === "language"}
        title={t("language")}
        subtitle={tr(
          "Choose the display language for the workspace, dates, and number formatting."
        )}
        onClose={() => setActiveModal(null)}
      >
        <ScrollView style={styles.optionList}>
          {LANGUAGE_OPTIONS.map((opt) => {
            const selected = opt.code === language;
            let dateSample = "";
            try {
              dateSample = new Date().toLocaleDateString(opt.locale, {
                weekday: "short",
                month: "short",
                day: "numeric",
              });
            } catch {
              dateSample = opt.locale;
            }
            return (
              <OptionRow
                key={opt.code}
                title={opt.label}
                subtitle={`${opt.nativeLabel} · ${dateSample}`}
                selected={selected}
                onPress={() => {
                  setLanguage(opt.code);
                  setActiveModal(null);
                  setBanner({
                    tone: "success",
                    text: `Language updated to ${opt.label}.`,
                  });
                }}
              />
            );
          })}
        </ScrollView>
      </SettingsModal>

      {/* Currency Picker Modal */}
      <SettingsModal
        visible={activeModal === "currency"}
        title={t("currency")}
        subtitle={tr(
          "Controls how amounts and prices are displayed across Money Management."
        )}
        onClose={() => setActiveModal(null)}
      >
        <ScrollView style={styles.optionList}>
          {CURRENCY_OPTIONS.map((opt) => {
            const selected = opt.code === currency;
            const preview = `${opt.symbol} ${(1250).toLocaleString(locale, {
              minimumFractionDigits: 2,
              maximumFractionDigits: 2,
            })}`;
            return (
              <OptionRow
                key={opt.code}
                badge={opt.symbol}
                title={`${tr(opt.name)} (${opt.code})`}
                subtitle={tr(`Preview: ${preview}`)}
                selected={selected}
                onPress={() => {
                  setCurrency(opt.code);
                  setActiveModal(null);
                  setBanner({
                    tone: "success",
                    text: `Display currency set to ${tr(opt.name)} (${opt.code}).`,
                  });
                }}
              />
            );
          })}
        </ScrollView>
        <View style={styles.modalActions}>
          <Pressable
            accessibilityRole="button"
            onPress={handleOpenMoneySettings}
            style={({ pressed }) => [
              styles.secondaryBtn,
              {
                borderColor: colors.borderStrong,
                backgroundColor: pressed
                  ? colors.surfaceSubtle
                  : colors.surface,
              },
            ]}
          >
            <Ionicons name="wallet-outline" size={15} color={colors.text} />
            <Text style={[styles.secondaryBtnText, { color: colors.text }]}>
              {tr("Open money settings")}
            </Text>
          </Pressable>
        </View>
      </SettingsModal>

      {/* Units Picker Modal */}
      <SettingsModal
        visible={activeModal === "units"}
        title={t("units")}
        subtitle={tr(
          "Choose how body weight is displayed and entered in Health & Fitness."
        )}
        onClose={() => setActiveModal(null)}
      >
        <View style={{ gap: 8 }}>
          {UNIT_OPTIONS.map((opt) => {
            const selected = opt.code === units;
            const sample = opt.code === "imperial" ? "143.3 lb" : "65.0 kg";
            return (
              <OptionRow
                key={opt.code}
                badge={opt.weightUnit.toUpperCase()}
                title={tr(opt.label)}
                subtitle={`${tr(opt.detail)} · ${sample}`}
                selected={selected}
                onPress={() => {
                  setUnits(opt.code);
                  setActiveModal(null);
                  setBanner({
                    tone: "success",
                    text: `Units updated to ${tr(opt.label)} (${opt.weightUnit}).`,
                  });
                }}
              />
            );
          })}
        </View>
        <View style={styles.modalActions}>
          <Pressable
            accessibilityRole="button"
            onPress={handleOpenHealthGoals}
            style={({ pressed }) => [
              styles.secondaryBtn,
              {
                borderColor: colors.borderStrong,
                backgroundColor: pressed
                  ? colors.surfaceSubtle
                  : colors.surface,
              },
            ]}
          >
            <Ionicons name="fitness-outline" size={15} color={colors.text} />
            <Text style={[styles.secondaryBtnText, { color: colors.text }]}>
              {tr("Open health goals")}
            </Text>
          </Pressable>
        </View>
      </SettingsModal>

      {/* Color Mode Picker Modal */}
      <SettingsModal
        visible={activeModal === "colorMode"}
        title={tr("Color mode")}
        subtitle={tr("Choose how the app looks.")}
        onClose={() => setActiveModal(null)}
      >
        <View style={{ gap: 8 }}>
          {COLOR_MODE_OPTIONS.map((opt) => (
            <OptionRow
              key={opt.mode}
              title={tr(opt.label)}
              subtitle={tr(opt.detail)}
              selected={opt.mode === themeMode}
              onPress={() => {
                setThemeMode(opt.mode);
                setActiveModal(null);
                setBanner({
                  tone: "success",
                  text: `Color mode set to ${tr(opt.label)}.`,
                });
              }}
            />
          ))}
        </View>
      </SettingsModal>
    </Container>
  );
}

function StatusPill({ active, label }: { active: boolean; label: string }) {
  const { colors } = useAppTheme();
  return (
    <View
      style={[
        styles.statusPill,
        {
          backgroundColor: active ? colors.successSoft : colors.surfaceSubtle,
          borderColor: active ? colors.success : colors.border,
        },
      ]}
    >
      <Text
        style={[
          styles.statusPillText,
          { color: active ? colors.success : colors.textSecondary },
        ]}
      >
        {label}
      </Text>
    </View>
  );
}

function MetaLine({ label, value }: { label: string; value: string }) {
  const { colors } = useAppTheme();
  return (
    <View style={styles.metaLine}>
      <Text style={[styles.metaLabel, { color: colors.textSecondary }]}>
        {label}
      </Text>
      <Text style={[styles.metaValue, { color: colors.text }]}>{value}</Text>
    </View>
  );
}

function SettingsModal({
  visible,
  title,
  subtitle,
  onClose,
  children,
}: {
  visible: boolean;
  title: string;
  subtitle: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  const { colors } = useAppTheme();
  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
    >
      <Pressable style={styles.modalBackdrop} onPress={onClose}>
        <Pressable
          onPress={(e) => e.stopPropagation()}
          style={[
            styles.modalCard,
            {
              backgroundColor: colors.surface,
              borderColor: colors.borderStrong,
            },
          ]}
        >
          <View
            style={[styles.modalHeader, { borderBottomColor: colors.border }]}
          >
            <View style={{ flex: 1, paddingRight: 12 }}>
              <Text style={[styles.modalTitle, { color: colors.text }]}>
                {title}
              </Text>
              <Text
                style={[styles.modalSubtitle, { color: colors.textSecondary }]}
              >
                {subtitle}
              </Text>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close dialog"
              onPress={onClose}
              style={({ pressed }) => [
                styles.modalCloseBtn,
                {
                  backgroundColor: pressed
                    ? colors.surfaceSubtle
                    : "transparent",
                },
              ]}
            >
              <Ionicons name="close" size={18} color={colors.textMuted} />
            </Pressable>
          </View>
          <View style={styles.modalBody}>{children}</View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

function NotificationPermissionRow({
  status,
  onPress,
}: {
  status: TaskNotificationPermissionStatus;
  onPress: () => void;
}) {
  const { colors } = useAppTheme();
  const { tr } = useAppPreferences();
  const granted = status === "granted";
  const action = granted
    ? tr("Allowed")
    : status === "denied"
    ? tr("Open Settings")
    : tr("Allow");
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${tr("Allow notifications")}: ${action}`}
      disabled={granted}
      onPress={onPress}
      style={({ pressed }) => [
        styles.optionRow,
        {
          marginBottom: 12,
          borderColor: colors.border,
          backgroundColor: pressed ? colors.surfaceSubtle : colors.surface,
        },
      ]}
    >
      <Ionicons
        name={granted ? "notifications" : "notifications-off-outline"}
        size={20}
        color={granted ? colors.success : colors.textSecondary}
      />
      <View style={{ flex: 1 }}>
        <Text style={[styles.modalItemTitle, { color: colors.text }]}>
          {tr("Allow notifications")}
        </Text>
        <Text style={[styles.modalItemSub, { color: colors.textSecondary }]}>
          {tr(
            status === "denied"
              ? "Blocked on this phone · Tasks, Health and Money alerts"
              : "Tasks, Health and Money alerts"
          )}
        </Text>
      </View>
      {granted ? (
        <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
          <Text style={{ color: colors.success, fontSize: 13, fontWeight: "700" }}>
            {action}
          </Text>
          <Ionicons name="checkmark-circle" size={16} color={colors.success} />
        </View>
      ) : (
        <View
          style={{
            paddingHorizontal: 12,
            paddingVertical: 6,
            borderRadius: 999,
            backgroundColor: colors.primary,
          }}
        >
          <Text style={{ color: colors.onPrimary, fontSize: 13, fontWeight: "700" }}>
            {action}
          </Text>
        </View>
      )}
    </Pressable>
  );
}

function OptionRow({
  badge,
  title,
  subtitle,
  selected,
  onPress,
}: {
  badge?: string;
  title: string;
  subtitle: string;
  selected: boolean;
  onPress: () => void;
}) {
  const { colors } = useAppTheme();
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ checked: selected }}
      onPress={onPress}
      style={({ pressed }) => [
        styles.optionRow,
        {
          borderColor: selected ? colors.primary : colors.border,
          backgroundColor: selected
            ? colors.primarySoft
            : pressed
            ? colors.surfaceSubtle
            : colors.surface,
        },
      ]}
    >
      {badge ? (
        <View
          style={[
            styles.optionBadge,
            {
              backgroundColor: selected ? colors.primary : colors.surfaceSubtle,
            },
          ]}
        >
          <Text
            style={{
              color: selected ? colors.onPrimary : colors.text,
              fontSize: 12,
              fontWeight: "700",
            }}
          >
            {badge}
          </Text>
        </View>
      ) : null}
      <View style={{ flex: 1 }}>
        <Text style={[styles.modalItemTitle, { color: colors.text }]}>
          {title}
        </Text>
        <Text style={[styles.modalItemSub, { color: colors.textSecondary }]}>
          {subtitle}
        </Text>
      </View>
      <Ionicons
        name={selected ? "checkmark-circle" : "ellipse-outline"}
        size={20}
        color={selected ? colors.primary : colors.textMuted}
      />
    </Pressable>
  );
}

function ThemeToggleSwitch({
  value,
  isDarkmode,
  accessibilityLabel,
  onValueChange,
}: {
  value: boolean;
  isDarkmode: boolean;
  accessibilityLabel: string;
  onValueChange: () => void;
}) {
  const trackColor = value ? "#22C55E" : isDarkmode ? "#3F424A" : "#CBD5E1";

  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityState={{ checked: value }}
      accessibilityLabel={accessibilityLabel}
      onPress={(e) => {
        e.stopPropagation?.();
        onValueChange();
      }}
      style={({ pressed }) => [
        styles.switchTrack,
        {
          backgroundColor: trackColor,
          justifyContent: value ? "flex-end" : "flex-start",
        },
        pressed && { opacity: 0.85 },
      ]}
    >
      <View style={styles.switchThumb} />
    </Pressable>
  );
}

function SettingRow({
  icon,
  title,
  description,
  right,
  onPress,
  hovered,
  onHoverIn,
  onHoverOut,
}: {
  icon: React.ComponentProps<typeof Ionicons>["name"];
  title: string;
  description: string;
  right?: React.ReactNode;
  onPress: () => void;
  hovered?: boolean;
  onHoverIn?: () => void;
  onHoverOut?: () => void;
}) {
  const { colors } = useAppTheme();
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      onHoverIn={onHoverIn}
      onHoverOut={onHoverOut}
      style={({ pressed }) => [
        styles.row,
        (pressed || hovered) && {
          backgroundColor: colors.surfaceSubtle,
        },
      ]}
    >
      <View style={[styles.icon, { backgroundColor: colors.primarySoft }]}>
        <Ionicons name={icon} size={20} color={colors.primary} />
      </View>
      <View style={styles.copy}>
        <Text style={[styles.title, { color: colors.text }]}>{title}</Text>
        <Text style={[styles.description, { color: colors.textSecondary }]}>
          {description}
        </Text>
      </View>
      {right}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  back: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginBottom: spacing.lg,
    alignSelf: "flex-start",
  },
  backText: { fontWeight: "700" },
  banner: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
    borderRadius: radii.md,
    borderWidth: 1,
    marginBottom: spacing.md,
  },
  bannerText: {
    flex: 1,
    fontSize: 13,
    fontWeight: "500",
    lineHeight: 18,
  },
  cardCompact: {
    padding: spacing.xs,
    gap: 2,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md,
    borderRadius: radii.md,
  },
  icon: {
    width: 42,
    height: 42,
    borderRadius: radii.md,
    alignItems: "center",
    justifyContent: "center",
  },
  copy: { flex: 1, minWidth: 0 },
  title: { fontSize: 15, fontWeight: "700" },
  description: { fontSize: 13, lineHeight: 18, marginTop: 2 },
  divider: { height: 1, marginLeft: 66, marginRight: spacing.md },
  rightCluster: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  valueTag: {
    fontSize: 12.5,
    fontWeight: "600",
  },
  statusPill: {
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: radii.pill,
    borderWidth: 1,
  },
  statusPillText: {
    fontSize: 11.5,
    fontWeight: "700",
  },
  resetBtn: {
    marginTop: spacing.lg,
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: radii.md,
    borderWidth: 1,
  },
  resetBtnText: {
    fontSize: 13,
    fontWeight: "600",
  },
  switchTrack: {
    width: 48,
    height: 28,
    borderRadius: 999,
    padding: 3,
    flexDirection: "row",
    alignItems: "center",
  },
  switchThumb: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: "#FFFFFF",
    shadowColor: "#000000",
    shadowOpacity: 0.18,
    shadowRadius: 3,
    shadowOffset: { width: 0, height: 1 },
    elevation: 2,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: "rgba(0, 0, 0, 0.52)",
    justifyContent: "center",
    alignItems: "center",
    padding: spacing.lg,
  },
  modalCard: {
    width: "100%",
    maxWidth: 460,
    maxHeight: "85%",
    borderRadius: radii.lg,
    borderWidth: 1,
    overflow: "hidden",
    shadowColor: "#000000",
    shadowOpacity: 0.28,
    shadowRadius: 24,
    shadowOffset: { width: 0, height: 12 },
    elevation: 18,
  },
  modalHeader: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    borderBottomWidth: 1,
  },
  modalTitle: {
    fontSize: 17,
    fontWeight: "700",
  },
  modalSubtitle: {
    fontSize: 12.5,
    lineHeight: 18,
    marginTop: 3,
  },
  modalCloseBtn: {
    width: 30,
    height: 30,
    borderRadius: radii.sm,
    alignItems: "center",
    justifyContent: "center",
  },
  modalBody: {
    padding: spacing.lg,
    gap: spacing.md,
  },
  modalSwitchBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    padding: spacing.md,
    borderRadius: radii.md,
    borderWidth: 1,
  },
  modalItemTitle: {
    fontSize: 14,
    fontWeight: "700",
  },
  modalItemSub: {
    fontSize: 12.5,
    lineHeight: 17,
    marginTop: 2,
  },
  metaBox: {
    borderRadius: radii.md,
    borderWidth: 1,
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
    gap: 8,
  },
  metaLine: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  metaLabel: {
    fontSize: 12.5,
    fontWeight: "500",
  },
  metaValue: {
    fontSize: 12.5,
    fontWeight: "700",
  },
  modalNotice: {
    fontSize: 12.5,
    lineHeight: 18,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: radii.sm,
  },
  fieldLabel: {
    fontSize: 12,
    fontWeight: "700",
  },
  presetRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  presetChip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: radii.pill,
    borderWidth: 1,
  },
  timeInput: {
    borderWidth: 1,
    borderRadius: radii.md,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 15,
    fontWeight: "600",
  },
  optionList: {
    maxHeight: 320,
  },
  optionRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 12,
    paddingVertical: 11,
    borderRadius: radii.md,
    borderWidth: 1,
    marginBottom: 8,
  },
  optionBadge: {
    minWidth: 38,
    height: 30,
    paddingHorizontal: 8,
    borderRadius: radii.sm,
    alignItems: "center",
    justifyContent: "center",
  },
  modalActions: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "flex-end",
    gap: 10,
    marginTop: 4,
  },
  secondaryBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: radii.md,
    borderWidth: 1,
  },
  secondaryBtnText: {
    fontSize: 13,
    fontWeight: "600",
  },
  primaryBtn: {
    paddingHorizontal: 16,
    paddingVertical: 9,
    borderRadius: radii.md,
  },
  primaryBtnText: {
    fontSize: 13,
    fontWeight: "700",
  },
});
