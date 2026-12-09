import React, { useState } from "react";
import {
  Alert,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text as NativeText,
  View,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { signOut } from "firebase/auth";
import { useNavigation } from "@react-navigation/native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useAppTheme } from "../theme/appTheme";
import { useAppPreferences } from "../provider/AppPreferencesProvider";
import { auth } from "../config/firebase";

/**
 * Consistent top-right "•••" menu (same look as the Task module's options sheet).
 * Sheet: section title · section actions · Dark/Light mode (Today/Account only) · optional footer.
 * Footer: "exit" = neutral "Back to Today" (module menus),
 *         "signout" = red "Log out" with confirmation (Account only).
 * Every screen passes its own `items`; the common rows are added here.
 */
type IconName = React.ComponentProps<typeof Ionicons>["name"];

export type MoreMenuItem = {
  label: string;
  icon: IconName;
  onPress: () => void;
};

/** Sign out with a confirmation (same flow as the Account screen). */
export function confirmSignOut(tr: (text: string) => string) {
  const performSignOut = () => {
    void signOut(auth).catch((err) => {
      console.error("Sign out error:", err);
    });
  };
  if (Platform.OS === "web") {
    if (typeof window === "undefined" || window.confirm(tr("Log out of your account?"))) {
      performSignOut();
    }
    return;
  }
  Alert.alert(tr("Log out"), tr("Are you sure you want to log out?"), [
    { text: tr("Cancel"), style: "cancel" },
    { text: tr("Log out"), style: "destructive", onPress: performSignOut },
  ]);
}

export default function ModuleMoreMenu({
  title,
  items,
  variant = "default",
  footer,
  themeToggle = true,
  style,
}: {
  /** Sheet header, usually the current section name */
  title: string;
  items: MoreMenuItem[];
  /** "overlay" = white icon on a dark translucent circle (photo headers) */
  variant?: "default" | "overlay";
  /** "exit" → Back to Today (modules) · "signout" → Log out (Account) · none */
  footer?: "exit" | "signout";
  /** Show the Dark/Light mode row (off in module menus) */
  themeToggle?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const navigation = useNavigation<any>();
  const { colors, isDarkmode, toggleTheme } = useAppTheme();
  const { tr } = useAppPreferences();
  const insets = useSafeAreaInsets();
  const [open, setOpen] = useState(false);
  const overlay = variant === "overlay";

  const run = (fn: () => void) => {
    setOpen(false);
    // Let the sheet close before navigating / showing an alert
    setTimeout(fn, 180);
  };

  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={tr("More options")}
        onPress={() => setOpen(true)}
        hitSlop={6}
        style={({ pressed }) => [
          styles.button,
          overlay
            ? { backgroundColor: "rgba(0,0,0,0.42)", borderColor: "transparent" }
            : {
                backgroundColor: isDarkmode ? "rgba(255,255,255,0.07)" : "rgba(15,23,42,0.05)",
                borderColor: isDarkmode ? "rgba(255,255,255,0.14)" : colors.border,
              },
          { opacity: pressed ? 0.65 : 1 },
          style,
        ]}
      >
        <Ionicons name="ellipsis-horizontal" size={18} color={overlay ? "#FFFFFF" : colors.text} />
      </Pressable>

      {open ? (
        <Modal transparent statusBarTranslucent visible animationType="slide" onRequestClose={() => setOpen(false)}>
          <View style={styles.root}>
            <Pressable accessibilityLabel={tr("Close")} style={styles.backdrop} onPress={() => setOpen(false)} />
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
              <NativeText style={[styles.title, { color: colors.textSecondary }]}>{tr(title)}</NativeText>

              {items.map((item) => (
                <Row key={item.label} icon={item.icon} label={tr(item.label)} onPress={() => run(item.onPress)} />
              ))}
              {themeToggle ? (
                <Row
                  icon={isDarkmode ? "sunny-outline" : "moon-outline"}
                  label={tr(isDarkmode ? "Light mode" : "Dark mode")}
                  onPress={() => {
                    setOpen(false);
                    toggleTheme();
                  }}
                />
              ) : null}

              {footer ? <View style={[styles.divider, { backgroundColor: colors.border }]} /> : null}
              {footer === "exit" ? (
                <Row
                  icon="home-outline"
                  label={tr("Back to Today")}
                  onPress={() => run(() => navigation.navigate("MainTabs", { screen: "Today" }))}
                />
              ) : null}
              {footer === "signout" ? (
                <Row
                  icon="log-out-outline"
                  label={tr("Log out")}
                  danger
                  onPress={() => run(() => confirmSignOut(tr))}
                />
              ) : null}
            </View>
          </View>
        </Modal>
      ) : null}
    </>
  );
}

function Row({
  icon,
  label,
  onPress,
  danger,
}: {
  icon: IconName;
  label: string;
  onPress: () => void;
  danger?: boolean;
}) {
  const { colors } = useAppTheme();
  const tint = danger ? "#F87171" : colors.text;
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [
        styles.row,
        pressed && { backgroundColor: danger ? "rgba(239,68,68,0.12)" : colors.surfaceSubtle },
      ]}
    >
      <Ionicons name={icon} size={18} color={danger ? tint : colors.textSecondary} style={{ marginRight: 12 }} />
      <NativeText style={[styles.rowText, { color: tint }]}>{label}</NativeText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  root: { flex: 1, justifyContent: "flex-end" },
  backdrop: { ...StyleSheet.absoluteFill, backgroundColor: "rgba(0,0,0,0.4)" },
  sheet: {
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    borderWidth: StyleSheet.hairlineWidth,
    paddingTop: 8,
  },
  handle: { alignSelf: "center", width: 36, height: 4, borderRadius: 2, marginBottom: 10 },
  title: { fontSize: 13, fontWeight: "600", marginBottom: 4, marginHorizontal: 18 },
  row: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 18,
    paddingVertical: 14,
    borderRadius: 10,
    marginHorizontal: 4,
  },
  rowText: { fontSize: 15, fontWeight: "600" },
  divider: { height: StyleSheet.hairlineWidth, marginVertical: 6, marginHorizontal: 14 },
});
