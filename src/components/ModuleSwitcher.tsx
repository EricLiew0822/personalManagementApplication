import React, { useState } from "react";
import {
  Modal,
  Pressable,
  StyleSheet,
  Text as NativeText,
  View,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useNavigation } from "@react-navigation/native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useAppTheme } from "../theme/appTheme";
import { useAppPreferences } from "../provider/AppPreferencesProvider";
import { useDesktopShell } from "./DesktopShell";
import GlassSurface from "./GlassSurface";

/**
 * Consistent "where am I / switch module" control.
 * Shown top-left on every module's main screens (mobile only — the desktop
 * shell already has its own sidebar). Tapping opens a sheet to jump to
 * Today, Tasks, Money, Health or Account.
 */
export type ModuleKey = "today" | "tasks" | "money" | "health" | "account";
type IconName = React.ComponentProps<typeof Ionicons>["name"];

const MODULES: { key: ModuleKey; label: string; icon: IconName; tab: string }[] = [
  { key: "today", label: "Today", icon: "grid-outline", tab: "Today" },
  { key: "tasks", label: "Tasks", icon: "checkbox-outline", tab: "Tasks" },
  { key: "money", label: "Money", icon: "wallet-outline", tab: "Money" },
  { key: "health", label: "Health", icon: "heart-outline", tab: "Health" },
  // MainTabs route key for Account is still "Profile"
  { key: "account", label: "Account", icon: "person-circle-outline", tab: "Profile" },
];

const ACTIVE = "#E0524C";

export default function ModuleSwitcher({
  current,
  variant = "default",
  style,
}: {
  current: ModuleKey;
  /** "overlay" = white icon on a dark translucent square (for photo headers) */
  variant?: "default" | "overlay";
  style?: StyleProp<ViewStyle>;
}) {
  const navigation = useNavigation<any>();
  const { colors, isDarkmode } = useAppTheme();
  const { tr } = useAppPreferences();
  const { isDesktopShell } = useDesktopShell();
  const insets = useSafeAreaInsets();
  const [open, setOpen] = useState(false);

  if (isDesktopShell) return null;

  const active = MODULES.find((m) => m.key === current) ?? MODULES[0];
  const overlay = variant === "overlay";
  // Compact module icon button (app-icon style): coral tint + module icon + tiny ▾ badge
  const btnBg = overlay
    ? "rgba(0,0,0,0.42)"
    : isDarkmode
    ? "rgba(255,117,106,0.16)"
    : "rgba(224,82,76,0.12)";
  const iconColor = overlay ? "#FFFFFF" : ACTIVE;

  const go = (tab: string) => {
    setOpen(false);
    navigation.navigate("MainTabs", { screen: tab });
  };

  return (
    <>
      {/* Glass button; the coral/dark tint sits on top of the glass */}
      <GlassSurface interactive style={[styles.iconBtn, style]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${tr(active.label)}, ${tr("Switch module")}`}
        onPress={() => setOpen(true)}
        hitSlop={6}
        style={({ pressed }) => [
          styles.iconFill,
          { backgroundColor: btnBg, opacity: pressed ? 0.7 : 1 },
        ]}
      >
        <Ionicons name={active.icon} size={18} color={iconColor} />
        <View
          style={[
            styles.caretBadge,
            {
              backgroundColor: overlay ? "rgba(0,0,0,0.6)" : colors.surface,
              borderColor: overlay ? "transparent" : colors.border,
            },
          ]}
        >
          <Ionicons name="chevron-down" size={9} color={overlay ? "#FFFFFF" : colors.textSecondary} />
        </View>
      </Pressable>
      </GlassSurface>

      {open ? (
        <Modal transparent statusBarTranslucent visible animationType="slide" onRequestClose={() => setOpen(false)}>
          <View style={styles.sheetRoot}>
            <Pressable
              accessibilityLabel={tr("Close")}
              style={styles.backdrop}
              onPress={() => setOpen(false)}
            />
            <View
              style={[
                styles.sheet,
                {
                  backgroundColor: colors.surface,
                  borderColor: colors.border,
                  paddingBottom: Math.max(20, insets.bottom + 12),
                },
              ]}
            >
              <View style={[styles.handle, { backgroundColor: colors.borderStrong }]} />
              <NativeText style={[styles.sheetTitle, { color: colors.textSecondary }]}>
                {tr("Switch to")}
              </NativeText>
              <View style={styles.grid}>
                {MODULES.map((m) => {
                  const isActive = m.key === current;
                  return (
                    <Pressable
                      key={m.key}
                      accessibilityRole="button"
                      accessibilityState={{ selected: isActive }}
                      onPress={() => go(m.tab)}
                      style={({ pressed }) => [styles.cell, { opacity: pressed ? 0.6 : 1 }]}
                    >
                      <View
                        style={[
                          styles.cellIcon,
                          {
                            backgroundColor: isActive
                              ? "rgba(224,82,76,0.14)"
                              : colors.surfaceSubtle,
                          },
                        ]}
                      >
                        <Ionicons
                          name={m.icon}
                          size={22}
                          color={isActive ? ACTIVE : colors.textSecondary}
                        />
                      </View>
                      <NativeText
                        numberOfLines={1}
                        style={[
                          styles.cellLabel,
                          { color: isActive ? ACTIVE : colors.text, fontWeight: isActive ? "700" : "500" },
                        ]}
                      >
                        {tr(m.label)}
                      </NativeText>
                    </Pressable>
                  );
                })}
              </View>
            </View>
          </View>
        </Modal>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  iconBtn: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
    alignSelf: "flex-start",
  },
  iconFill: {
    ...StyleSheet.absoluteFill,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  caretBadge: {
    position: "absolute",
    right: -3,
    bottom: -3,
    width: 14,
    height: 14,
    borderRadius: 7,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
  },
  sheetRoot: { flex: 1, justifyContent: "flex-end" },
  backdrop: { ...StyleSheet.absoluteFill, backgroundColor: "rgba(0,0,0,0.4)" },
  sheet: {
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 16,
    paddingTop: 8,
  },
  handle: { alignSelf: "center", width: 36, height: 4, borderRadius: 2, marginBottom: 12 },
  sheetTitle: { fontSize: 13, fontWeight: "600", marginBottom: 12, marginLeft: 4 },
  grid: { flexDirection: "row", justifyContent: "space-between" },
  cell: { flex: 1, alignItems: "center", gap: 6, paddingVertical: 4 },
  cellIcon: { width: 48, height: 48, borderRadius: 14, alignItems: "center", justifyContent: "center" },
  cellLabel: { fontSize: 12 },
});
