import React, { useCallback, useState } from "react";
import {
  Image,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useFocusEffect } from "@react-navigation/native";
import ModuleMoreMenu, { confirmSignOut } from "../components/ModuleMoreMenu";
import { AppScreen } from "../components/AppUI";
import { radii, spacing, useAppTheme } from "../theme/appTheme";
import { useAppPreferences, type AppThemeMode } from "../provider/AppPreferencesProvider";
import type { SettingsSheetKey } from "../types/navigation";
import { auth } from "../config/firebase";
import { useDesktopShell } from "../components/DesktopShell";

type IconName = React.ComponentProps<typeof Ionicons>["name"];
type ProfileAction = "edit" | "qr" | "scan";

const APP_VERSION = "1.0.0";

/**
 * Account hub. Read-only overview that links to the existing
 * Profile details (ProfileDetails stack route), Settings, About and Log out.
 * Uses the cached Firebase auth user only — no extra Firestore reads.
 */
export default function Account({ navigation }: { navigation: any }) {
  const { colors } = useAppTheme();
  const { tr, languageOption, currency, unitOption, themeMode } = useAppPreferences();
  const { isDesktopShell } = useDesktopShell();
  const [colorSheetOpen, setColorSheetOpen] = useState(false);
  const [user, setUser] = useState(() => readUser());

  // Refresh after returning from Profile details (name/photo may have changed).
  useFocusEffect(
    useCallback(() => {
      setUser(readUser());
    }, [])
  );

  const openProfile = (action?: ProfileAction) =>
    navigation.navigate("ProfileDetails", action ? { action } : undefined);
  // Open one Settings popup directly over this screen (see SettingsSheet route)
  const openSetting = (open: SettingsSheetKey) =>
    navigation.navigate("SettingsSheet", { open });
  const openAbout = () => navigation.navigate("About");

  // Shared sign-out confirmation (same as every module's "•••" menu)
  const handleLogout = () => confirmSignOut(tr);

  const initials = getInitials(user.name || user.email);

  return (
    <AppScreen maxWidth={760}>
      {/* Header: edit · title · more */}
      <View style={styles.header}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={tr("Edit profile")}
          onPress={() => openProfile("edit")}
          hitSlop={10}
        >
          <Ionicons name="pencil-outline" size={22} color={colors.textSecondary} />
        </Pressable>
        <Text style={[styles.headerTitle, { color: colors.text }]}>{tr("Account")}</Text>
        {/* Consistent "•••" menu (same on every module) */}
        <ModuleMoreMenu
          title="Account"
          footer="signout"
          items={[
            { label: "Settings", icon: "settings-outline", onPress: () => navigation.navigate("Settings") },
            { label: "About", icon: "information-circle-outline", onPress: openAbout },
          ]}
        />
      </View>

      {/* Identity */}
      <View style={styles.identity}>
        {user.photoURL ? (
          <Image source={{ uri: user.photoURL }} style={styles.avatar} />
        ) : (
          <View style={[styles.avatar, { backgroundColor: colors.primarySoft }]}>
            <Text style={[styles.avatarText, { color: colors.primary }]}>{initials}</Text>
          </View>
        )}
        <Pressable style={styles.nameRow} onPress={() => openProfile()} hitSlop={6}>
          <Text style={[styles.name, { color: colors.text }]} numberOfLines={1}>
            {user.name || tr("Profile")}
          </Text>
          <Ionicons name="chevron-forward" size={20} color={colors.textMuted} />
        </Pressable>
        {user.email ? (
          <Text style={[styles.email, { color: colors.textSecondary }]}>{user.email}</Text>
        ) : null}
      </View>

      {/* Quick tiles */}
      <View style={styles.tiles}>
        <Tile icon="qr-code-outline" label={tr("My QR code")} onPress={() => openProfile("qr")} />
        <Tile icon="scan-outline" label={tr("Scan QR code")} onPress={() => openProfile("scan")} />
      </View>

      {/* Account */}
      <SectionLabel text={tr("Account")} />
      <Row
        leading={
          <View style={[styles.smallAvatar, { backgroundColor: colors.primarySoft }]}>
            <Text style={[styles.smallAvatarText, { color: colors.primary }]}>{initials}</Text>
          </View>
        }
        label={tr("Personal information")}
        onPress={() => openProfile()}
      />

      {/* Settings */}
      <SectionLabel text={tr("Settings")} />
      <Row
        icon="notifications-outline"
        label={tr("Notifications")}
        onPress={() => openSetting("notifications")}
      />
      <Row
        icon="color-palette-outline"
        label={tr("Color mode")}
        value={tr(THEME_MODE_LABELS[themeMode])}
        // Desktop: centered dialog like the other settings; phones: bottom sheet
        onPress={() => (isDesktopShell ? openSetting("colorMode") : setColorSheetOpen(true))}
      />
      <Row
        icon="language-outline"
        label={tr("Language")}
        value={languageOption.nativeLabel}
        onPress={() => openSetting("language")}
      />
      <Row
        icon="cash-outline"
        label={tr("Currency")}
        value={currency}
        onPress={() => openSetting("currency")}
      />
      <Row
        icon="speedometer-outline"
        label={tr("Units")}
        value={tr(unitOption.label)}
        onPress={() => openSetting("units")}
      />

      {/* Support */}
      <SectionLabel text={tr("Support")} />
      <Row
        icon="information-circle-outline"
        label={tr("About")}
        value={`v${APP_VERSION}`}
        onPress={openAbout}
      />

      <View style={[styles.divider, { backgroundColor: colors.border }]} />
      <Row
        icon="log-out-outline"
        label={tr("Log out")}
        onPress={handleLogout}
        color={colors.danger}
        hideChevron
      />
      <View style={{ height: spacing.xl }} />

      <ColorModeSheet visible={colorSheetOpen} onClose={() => setColorSheetOpen(false)} />
    </AppScreen>
  );
}

const THEME_MODE_LABELS: Record<AppThemeMode, string> = {
  system: "Automatic",
  light: "Light",
  dark: "Dark",
};

const THEME_MODE_ICONS: Record<AppThemeMode, IconName> = {
  system: "contrast-outline",
  light: "ellipse-outline",
  dark: "ellipse",
};

/** Bottom sheet: Automatic (follow phone) · Light · Dark */
function ColorModeSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const { colors } = useAppTheme();
  const { tr, themeMode, setThemeMode } = useAppPreferences();
  const choose = (mode: AppThemeMode) => {
    setThemeMode(mode);
    onClose();
  };
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.sheetBackdrop} onPress={onClose} accessibilityLabel={tr("Close")}>
        <Pressable
          onPress={(e) => e.stopPropagation()}
          style={[styles.sheet, { backgroundColor: colors.surfaceRaised }]}
        >
          <View style={[styles.sheetHandle, { backgroundColor: colors.borderStrong }]} />
          <Text style={[styles.sheetTitle, { color: colors.text }]}>{tr("Color mode")}</Text>
          {(Object.keys(THEME_MODE_LABELS) as AppThemeMode[]).map((mode) => {
            const selected = themeMode === mode;
            return (
              <Pressable
                key={mode}
                accessibilityRole="radio"
                accessibilityState={{ checked: selected }}
                onPress={() => choose(mode)}
                style={({ pressed }) => [styles.sheetRow, { opacity: pressed ? 0.6 : 1 }]}
              >
                <Ionicons name={THEME_MODE_ICONS[mode]} size={28} color={colors.textMuted} />
                <Text style={[styles.sheetRowLabel, { color: colors.text }]}>
                  {tr(THEME_MODE_LABELS[mode])}
                </Text>
                {selected ? <Ionicons name="checkmark" size={22} color={colors.info} /> : null}
              </Pressable>
            );
          })}
        </Pressable>
      </Pressable>
    </Modal>
  );
}

function readUser() {
  const u = auth.currentUser;
  const email = u?.email ?? "";
  const photo = typeof u?.photoURL === "string" && /^https?:\/\//i.test(u.photoURL) ? u.photoURL : "";
  return {
    name: (u?.displayName ?? "").trim() || email.split("@")[0] || "",
    email,
    photoURL: photo,
  };
}

function getInitials(source: string) {
  const parts = source.replace(/@.*/, "").split(/[\s._-]+/).filter(Boolean);
  if (parts.length === 0) return "?";
  const letters = parts.length === 1 ? parts[0].slice(0, 2) : parts[0][0] + parts[1][0];
  return letters.toUpperCase();
}

function SectionLabel({ text }: { text: string }) {
  const { colors } = useAppTheme();
  return <Text style={[styles.section, { color: colors.textMuted }]}>{text}</Text>;
}

function Tile({ icon, label, onPress }: { icon: IconName; label: string; onPress: () => void }) {
  const { colors } = useAppTheme();
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [
        styles.tile,
        { backgroundColor: colors.surface, borderColor: colors.border, opacity: pressed ? 0.7 : 1 },
      ]}
    >
      <Ionicons name={icon} size={22} color={colors.textSecondary} />
      <Text style={[styles.tileText, { color: colors.text }]}>{label}</Text>
    </Pressable>
  );
}

function Row({
  icon,
  leading,
  label,
  value,
  onPress,
  color,
  hideChevron,
}: {
  icon?: IconName;
  leading?: React.ReactNode;
  label: string;
  value?: string;
  onPress: () => void;
  color?: string;
  hideChevron?: boolean;
}) {
  const { colors } = useAppTheme();
  const tint = color ?? colors.text;
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [styles.row, { opacity: pressed ? 0.6 : 1 }]}
    >
      <View style={styles.rowLeading}>
        {leading ?? <Ionicons name={icon ?? "ellipse-outline"} size={22} color={color ?? colors.textSecondary} />}
      </View>
      <Text style={[styles.rowLabel, { color: tint }]} numberOfLines={1}>
        {label}
      </Text>
      {value ? (
        <Text style={[styles.rowValue, { color: colors.textSecondary }]} numberOfLines={1}>
          {value}
        </Text>
      ) : null}
      {!hideChevron ? <Ionicons name="chevron-forward" size={18} color={colors.textMuted} /> : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: spacing.lg,
    zIndex: 10,
  },
  headerTitle: { fontSize: 17, fontWeight: "700" },
  identity: { alignItems: "center", marginBottom: spacing.lg },
  avatar: { width: 96, height: 96, borderRadius: 48, alignItems: "center", justifyContent: "center" },
  avatarText: { fontSize: 34, fontWeight: "600" },
  nameRow: { flexDirection: "row", alignItems: "center", gap: 4, marginTop: spacing.md, maxWidth: "90%" },
  name: { fontSize: 24, fontWeight: "700" },
  email: { fontSize: 14, marginTop: 4 },
  tiles: { flexDirection: "row", gap: spacing.md, marginBottom: spacing.lg },
  tile: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingVertical: spacing.lg,
    borderRadius: radii.lg,
    borderWidth: StyleSheet.hairlineWidth,
  },
  tileText: { fontSize: 15, fontWeight: "600" },
  section: { fontSize: 14, fontWeight: "600", marginTop: spacing.lg, marginBottom: spacing.xs },
  row: { flexDirection: "row", alignItems: "center", paddingVertical: 14, gap: 14 },
  rowLeading: { width: 28, alignItems: "center" },
  rowLabel: { flex: 1, fontSize: 16 },
  rowValue: { fontSize: 15, maxWidth: 140 },
  smallAvatar: { width: 28, height: 28, borderRadius: 14, alignItems: "center", justifyContent: "center" },
  smallAvatarText: { fontSize: 11, fontWeight: "700" },
  divider: { height: StyleSheet.hairlineWidth, marginTop: spacing.md },
  sheetBackdrop: {
    flex: 1,
    justifyContent: "flex-end",
    alignItems: "center",
    paddingHorizontal: spacing.md,
    backgroundColor: "rgba(0,0,0,0.3)",
  },
  sheet: {
    marginBottom: spacing.xl,
    borderRadius: 28,
    paddingHorizontal: spacing.lg + 4,
    paddingTop: spacing.sm,
    paddingBottom: spacing.xxl,
    width: "100%",
    maxWidth: 560,
  },
  sheetHandle: { alignSelf: "center", width: 44, height: 6, borderRadius: 3, marginBottom: spacing.lg },
  sheetTitle: { fontSize: 22, fontWeight: "500", marginBottom: spacing.md },
  sheetRow: { flexDirection: "row", alignItems: "center", gap: 20, paddingVertical: 20 },
  sheetRowLabel: { flex: 1, fontSize: 19 },
});
