import React from "react";
import { Ionicons } from "@expo/vector-icons";
import { NativeStackScreenProps } from "@react-navigation/native-stack";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { AppCard, AppScreen, PageHeader, SectionTitle } from "../components/AppUI";
import { MainStackParamList } from "../types/navigation";
import { radii, spacing, useAppTheme } from "../theme/appTheme";
import { useAppPreferences } from "../provider/AppPreferencesProvider";

export default function About({
  navigation,
}: NativeStackScreenProps<MainStackParamList, "About">) {
  const { colors } = useAppTheme();
  const { tr } = useAppPreferences();
  return (
    <AppScreen maxWidth={760}>
      <Pressable onPress={() => navigation.goBack()} style={styles.back}>
        <Ionicons name="arrow-back" size={20} color={colors.primary} />
        <Text style={[styles.backText, { color: colors.primary }]}>{tr("Profile")}</Text>
      </Pressable>
      <PageHeader
        eyebrow="Personal Management"
        title="One place for the life you’re building."
        description="Plan meaningful work, make confident money decisions, and build healthier routines without switching between disconnected tools."
      />

      <View style={[styles.mark, { backgroundColor: colors.primaryStrong }]}>
        <Ionicons name="sparkles-outline" size={34} color="#FFFFFF" />
      </View>

      <SectionTitle>What this app brings together</SectionTitle>
      <View style={styles.grid}>
        <Feature icon="checkbox-outline" title="Focused work" text="Projects, planning, scheduling, and collaboration." />
        <Feature icon="wallet-outline" title="Financial clarity" text="Accounts, spending, forecasts, investments, and debt." />
        <Feature icon="heart-outline" title="Daily wellbeing" text="Nutrition, activity, sleep, progress, and coaching." />
      </View>

      <SectionTitle>Application</SectionTitle>
      <AppCard>
        <View style={styles.versionRow}>
          <Text style={[styles.versionLabel, { color: colors.textSecondary }]}>{tr("Version")}</Text>
          <Text style={[styles.versionValue, { color: colors.text }]}>1.0.0</Text>
        </View>
      </AppCard>
    </AppScreen>
  );
}

function Feature({
  icon,
  title,
  text,
}: {
  icon: React.ComponentProps<typeof Ionicons>["name"];
  title: string;
  text: string;
}) {
  const { colors } = useAppTheme();
  const { tr } = useAppPreferences();
  return (
    <AppCard style={styles.feature}>
      <View style={[styles.featureIcon, { backgroundColor: colors.primarySoft }]}>
        <Ionicons name={icon} size={22} color={colors.primary} />
      </View>
      <Text style={[styles.featureTitle, { color: colors.text }]}>{tr(title)}</Text>
      <Text style={[styles.featureText, { color: colors.textSecondary }]}>{tr(text)}</Text>
    </AppCard>
  );
}

const styles = StyleSheet.create({
  back: { flexDirection: "row", alignItems: "center", gap: 6, marginBottom: spacing.lg, alignSelf: "flex-start" },
  backText: { fontWeight: "700" },
  mark: { width: 64, height: 64, borderRadius: radii.lg, alignItems: "center", justifyContent: "center" },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: spacing.md },
  feature: { flex: 1, minWidth: 190 },
  featureIcon: { width: 42, height: 42, borderRadius: radii.md, alignItems: "center", justifyContent: "center" },
  featureTitle: { fontSize: 16, fontWeight: "800", marginTop: spacing.md },
  featureText: { fontSize: 13, lineHeight: 19, marginTop: spacing.xs },
  versionRow: { flexDirection: "row", justifyContent: "space-between" },
  versionLabel: { fontSize: 14 },
  versionValue: { fontSize: 14, fontWeight: "700" },
});
