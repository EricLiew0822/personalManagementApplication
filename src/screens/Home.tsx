import React, { useContext } from "react";
import ModuleSwitcher from "../components/ModuleSwitcher";
import ModuleMoreMenu from "../components/ModuleMoreMenu";
import { Ionicons } from "@expo/vector-icons";
import { NativeStackScreenProps } from "@react-navigation/native-stack";
import { Pressable, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { AuthContext } from "../provider/AuthProvider";
import { useAppPreferences } from "../provider/AppPreferencesProvider";
import { MainStackParamList } from "../types/navigation";
import {
  ActionButton,
  AppCard,
  AppScreen,
  ModuleCard,
  PageHeader,
  SectionTitle,
} from "../components/AppUI";
import { radii, spacing, useAppTheme } from "../theme/appTheme";

export default function Home({
  navigation,
}: NativeStackScreenProps<MainStackParamList, "MainTabs">) {
  const auth = useContext(AuthContext);
  const { locale, t, tr } = useAppPreferences();
  const { colors, isDarkmode } = useAppTheme();
  const { width } = useWindowDimensions();
  const wide = width >= 760;
  const name = auth.displayName || auth.email?.split("@")[0] || "there";
  const now = new Date();
  const greeting =
    now.getHours() < 12
      ? t("goodMorning")
      : now.getHours() < 18
      ? t("goodAfternoon")
      : t("goodEvening");
  const date = now.toLocaleDateString(locale, {
    weekday: "long",
    month: "long",
    day: "numeric",
  });

  return (
    <AppScreen>
      {/* Consistent module switcher chip (same on every module) */}
      <View style={styles.topRow}>
        <ModuleSwitcher current="today" />
        {/* Consistent "•••" menu (same on every module) */}
        <ModuleMoreMenu
          title="Today"
          items={[
            { label: "Open task workspace", icon: "checkbox-outline", onPress: () => (navigation as any).navigate("MainTabs", { screen: "Tasks" }) },
            { label: "Review your finances", icon: "wallet-outline", onPress: () => (navigation as any).navigate("MainTabs", { screen: "Money" }) },
            { label: "Notifications", icon: "notifications-outline", onPress: () => navigation.navigate("SettingsSheet", { open: "notifications" }) },
            { label: "Settings", icon: "settings-outline", onPress: () => navigation.navigate("Settings") },
            { label: "About", icon: "information-circle-outline", onPress: () => navigation.navigate("About") },
            // Sign out lives only under Account
            { label: "Account", icon: "person-circle-outline", onPress: () => (navigation as any).navigate("MainTabs", { screen: "Profile" }) },
          ]}
        />
      </View>
      <PageHeader
        eyebrow={date}
        title={`${greeting}, ${name}`}
        description={t("homeSubtitle")}
      />

      <View
        style={[
          styles.hero,
          !wide && styles.heroCompact,
          isDarkmode
            ? {
                backgroundColor: "#23252C",
                borderWidth: 1,
                borderColor: "#353842",
              }
            : { backgroundColor: colors.secondary },
        ]}
      >
        <View style={styles.heroCopy}>
          <Text
            style={[
              styles.heroEyebrow,
              isDarkmode && { color: colors.primary },
            ]}
          >
            {tr("TODAY'S FOCUS")}
          </Text>
          <Text
            style={[
              styles.heroTitle,
              !wide && styles.heroTitleCompact,
              isDarkmode && { color: colors.text },
            ]}
          >
            {tr("Make space for what matters most.")}
          </Text>
          <Text
            style={[
              styles.heroText,
              isDarkmode && { color: "#B8BCC4" },
            ]}
          >
            {tr(
              "Review your task plan first, then check the money and health signals that need attention."
            )}
          </Text>
        </View>
        <ActionButton
          label="Open task workspace"
          icon="arrow-forward"
          onPress={() => navigation.navigate("TaskList")}
          style={[styles.heroAction, !wide && styles.heroActionCompact]}
        />
      </View>

      <SectionTitle>Your command center</SectionTitle>
      <View style={[styles.moduleGrid, !wide && styles.stack]}>
        <ModuleCard
          icon="checkbox-outline"
          title="Tasks"
          description="Plan work, review projects, and move your priorities forward."
          meta="Open task workspace"
          color="#3178C6"
          onPress={() => navigation.navigate("TaskList")}
        />
        <ModuleCard
          icon="wallet-outline"
          title="Money"
          description="See safe-to-spend guidance, accounts, bills, and forecasts."
          meta="Review your finances"
          onPress={() => navigation.navigate("MoneyManagement")}
        />
        <ModuleCard
          icon="heart-outline"
          title="Health"
          description="Track your daily readiness, nutrition, movement, and recovery."
          meta="View today's health"
          color={colors.success}
          onPress={() => navigation.navigate("HealthFitness")}
        />
      </View>

      <SectionTitle>Quick actions</SectionTitle>
      <AppCard style={styles.quickCard}>
        <View style={styles.quickGrid}>
          <QuickAction icon="add-circle-outline" label="New task" onPress={() => navigation.navigate("TaskAdd")} />
          <QuickAction icon="card-outline" label="Transaction" onPress={() => navigation.navigate("MoneyAdd")} />
          <QuickAction icon="restaurant-outline" label="Log meal" onPress={() => navigation.navigate("HealthLogMeal")} />
          <QuickAction icon="walk-outline" label="Log workout" onPress={() => navigation.navigate("HealthLogExercise")} />
        </View>
      </AppCard>
    </AppScreen>
  );
}

function QuickAction({
  icon,
  label,
  onPress,
}: {
  icon: React.ComponentProps<typeof Ionicons>["name"];
  label: string;
  onPress: () => void;
}) {
  const { colors } = useAppTheme();
  const { tr } = useAppPreferences();
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [
        styles.quickAction,
        { backgroundColor: colors.surfaceSubtle },
        pressed && { opacity: 0.7 },
      ]}
    >
      <View style={[styles.quickIcon, { backgroundColor: colors.primarySoft }]}>
        <Ionicons name={icon} size={20} color={colors.primary} />
      </View>
      <Text style={[styles.quickLabel, { color: colors.text }]}>{tr(label)}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  topRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 12,
  },
  hero: {
    borderRadius: radii.xl,
    padding: spacing.xl,
    flexDirection: "row",
    alignItems: "flex-end",
    justifyContent: "space-between",
    flexWrap: "wrap",
    gap: spacing.xl,
  },
  heroCopy: { flex: 1, minWidth: 240, maxWidth: 650 },
  heroEyebrow: { color: "#FFB1AA", fontSize: 11, fontWeight: "800", letterSpacing: 1.2 },
  heroTitle: { color: "#FFFFFF", fontSize: 27, lineHeight: 33, fontWeight: "800", marginTop: 8 },
  heroText: { color: "#DCE3EC", fontSize: 14, lineHeight: 21, marginTop: 8 },
  heroAction: { minWidth: 190 },
  // Phone (< 760px) overrides for the hero card
  heroCompact: { padding: spacing.lg + 4, gap: spacing.lg },
  heroTitleCompact: { fontSize: 23, lineHeight: 29 },
  heroActionCompact: { minWidth: 0, width: "100%" },
  moduleGrid: { flexDirection: "row", gap: spacing.md },
  stack: { flexDirection: "column" },
  quickCard: { padding: spacing.sm },
  quickGrid: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  quickAction: {
    minWidth: 140,
    flex: 1,
    borderRadius: radii.md,
    padding: spacing.md,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
  },
  quickIcon: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center" },
  quickLabel: { fontSize: 13, fontWeight: "700" },
});
