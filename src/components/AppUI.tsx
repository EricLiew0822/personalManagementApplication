import { Ionicons } from "@expo/vector-icons";
import type { ComponentProps, ReactNode } from "react";
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useFloatingTabBarSpace } from "./FloatingTabBar";
import { useCollapseOnScroll } from "./navBarCollapse";
import { radii, spacing, useAppTheme } from "../theme/appTheme";
import { useAppPreferences } from "../provider/AppPreferencesProvider";

type IconName = ComponentProps<typeof Ionicons>["name"];

export function AppScreen({
  children,
  scroll = true,
  maxWidth = 1180,
  style,
}: {
  children: ReactNode;
  scroll?: boolean;
  maxWidth?: number;
  style?: StyleProp<ViewStyle>;
}) {
  const { colors } = useAppTheme();
  const { width } = useWindowDimensions();
  // Keep content below the status bar / notch on phones (0 on desktop web)
  const insets = useSafeAreaInsets();
  // Room for the floating glass tab bar (0 outside tab screens)
  const tabBarSpace = useFloatingTabBarSpace();
  // Safari-style bar: collapse on scroll down, expand on scroll up
  const onBarScroll = useCollapseOnScroll();
  const horizontal = width >= 768 ? spacing.xl : spacing.lg;
  const contentStyle = [
    styles.screenContent,
    {
      maxWidth,
      paddingHorizontal: horizontal,
      paddingTop: insets.top + (width >= 768 ? spacing.xl : spacing.lg),
      paddingBottom: Math.max(64, tabBarSpace),
    },
    style,
  ];

  if (!scroll) {
    return (
      <View style={[styles.screen, { backgroundColor: colors.background }]}>
        <View style={contentStyle}>{children}</View>
      </View>
    );
  }

  return (
    <ScrollView
      style={[styles.screen, { backgroundColor: colors.background }]}
      contentContainerStyle={contentStyle}
      keyboardShouldPersistTaps="handled"
      onScroll={onBarScroll}
      scrollEventThrottle={16}
    >
      {children}
    </ScrollView>
  );
}

export function PageHeader({
  eyebrow,
  title,
  description,
  action,
}: {
  eyebrow?: string;
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  const { colors } = useAppTheme();
  const { tr } = useAppPreferences();
  return (
    <View style={styles.pageHeader}>
      <View style={styles.headerCopy}>
        {eyebrow ? (
          <Text style={[styles.eyebrow, { color: colors.primary }]}>{tr(eyebrow)}</Text>
        ) : null}
        <Text style={[styles.pageTitle, { color: colors.text }]}>{tr(title)}</Text>
        {description ? (
          <Text style={[styles.pageDescription, { color: colors.textSecondary }]}>
            {tr(description)}
          </Text>
        ) : null}
      </View>
      {action}
    </View>
  );
}

export function AppCard({
  children,
  onPress,
  style,
  accessibilityLabel,
}: {
  children: ReactNode;
  onPress?: () => void;
  style?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
}) {
  const { colors } = useAppTheme();
  const cardStyle = [
    styles.card,
    { backgroundColor: colors.surface, borderColor: colors.border },
    style,
  ];
  if (!onPress) return <View style={cardStyle}>{children}</View>;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      onPress={onPress}
      style={({ pressed }) => [cardStyle, pressed && styles.pressed]}
    >
      {children}
    </Pressable>
  );
}

export function ModuleCard({
  icon,
  title,
  description,
  meta,
  color,
  onPress,
}: {
  icon: IconName;
  title: string;
  description: string;
  meta: string;
  color?: string;
  onPress: () => void;
}) {
  const { colors } = useAppTheme();
  const { tr } = useAppPreferences();
  const accent = color ?? colors.primary;
  return (
    <AppCard onPress={onPress} accessibilityLabel={`Open ${title}`} style={styles.moduleCard}>
      <View style={[styles.iconTile, { backgroundColor: `${accent}18` }]}>
        <Ionicons name={icon} size={22} color={accent} />
      </View>
      <View style={styles.moduleCopy}>
        <View style={styles.moduleTitleRow}>
          <Text style={[styles.moduleTitle, { color: colors.text }]}>{tr(title)}</Text>
          <Ionicons name="arrow-forward" size={18} color={colors.textMuted} />
        </View>
        <Text style={[styles.moduleDescription, { color: colors.textSecondary }]}>
          {tr(description)}
        </Text>
        <Text style={[styles.moduleMeta, { color: accent }]}>{tr(meta)}</Text>
      </View>
    </AppCard>
  );
}

export function ActionButton({
  label,
  icon,
  onPress,
  variant = "primary",
  style,
}: {
  label: string;
  icon?: IconName;
  onPress: () => void;
  variant?: "primary" | "secondary" | "ghost";
  style?: StyleProp<ViewStyle>;
}) {
  const { colors } = useAppTheme();
  const { tr } = useAppPreferences();
  const primary = variant === "primary";
  const backgroundColor = primary
    ? colors.primaryStrong
    : variant === "secondary"
      ? colors.secondarySoft
      : "transparent";
  const foreground = primary ? colors.onPrimary : variant === "secondary" ? colors.secondary : colors.primary;
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [
        styles.action,
        { backgroundColor },
        variant === "ghost" && { borderColor: colors.border, borderWidth: 1 },
        pressed && styles.pressed,
        style,
      ]}
    >
      {icon ? <Ionicons name={icon} size={18} color={foreground} /> : null}
      <Text style={[styles.actionText, { color: foreground }]}>{tr(label)}</Text>
    </Pressable>
  );
}

export function SectionTitle({
  children,
  action,
}: {
  children: ReactNode;
  action?: ReactNode;
}) {
  const { colors } = useAppTheme();
  const { trNode } = useAppPreferences();
  return (
    <View style={styles.sectionTitleRow}>
      <Text style={[styles.sectionTitle, { color: colors.text }]}>{trNode(children)}</Text>
      {action}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  screenContent: {
    width: "100%",
    alignSelf: "center",
    paddingBottom: 64,
  },
  pageHeader: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: spacing.lg,
    marginBottom: spacing.xl,
  },
  headerCopy: { flex: 1, maxWidth: 700 },
  eyebrow: {
    fontSize: 12,
    fontWeight: "800",
    letterSpacing: 1.2,
    textTransform: "uppercase",
    marginBottom: spacing.sm,
  },
  pageTitle: {
    fontSize: 30,
    lineHeight: 36,
    fontWeight: "800",
    letterSpacing: -0.8,
  },
  pageDescription: {
    fontSize: 15,
    lineHeight: 22,
    marginTop: spacing.sm,
  },
  card: {
    borderWidth: 1,
    borderRadius: radii.lg,
    padding: spacing.lg,
  },
  pressed: { opacity: 0.78, transform: [{ scale: 0.995 }] },
  moduleCard: {
    flex: 1,
    minWidth: 260,
    flexDirection: "row",
    gap: spacing.md,
  },
  iconTile: {
    width: 44,
    height: 44,
    borderRadius: radii.md,
    alignItems: "center",
    justifyContent: "center",
  },
  moduleCopy: { flex: 1 },
  moduleTitleRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.sm,
  },
  moduleTitle: { fontSize: 17, fontWeight: "800" },
  moduleDescription: { fontSize: 13, lineHeight: 19, marginTop: spacing.xs },
  moduleMeta: { fontSize: 12, fontWeight: "700", marginTop: spacing.md },
  action: {
    minHeight: 46,
    paddingHorizontal: spacing.lg,
    borderRadius: radii.md,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.sm,
  },
  actionText: { fontSize: 14, fontWeight: "800" },
  sectionTitleRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: spacing.xl,
    marginBottom: spacing.md,
  },
  sectionTitle: { fontSize: 19, fontWeight: "800", letterSpacing: -0.2 },
});
