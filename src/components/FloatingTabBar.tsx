import React, { useContext, useEffect, useState } from "react";
import {
  Animated,
  Keyboard,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text as NativeText,
  View,
  type ViewStyle,
} from "react-native";
import { BottomTabBarHeightContext, type BottomTabBarProps } from "@react-navigation/bottom-tabs";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { useAppTheme } from "../theme/appTheme";
import GlassSurface from "./GlassSurface";
import { useDesktopShell } from "./DesktopShell";
import { setNavBarCollapsed, useNavBarCollapseProgress } from "./navBarCollapse";
import {
  AnimatedBadgePulse,
  AnimatedScalePressable,
} from "../screens/TaskManagement/hooks/taskAnimations";

/**
 * Shared floating pill tab bar — mirrors the Task module's mobile bar
 * (TaskMobileFloatingBar in TaskWorkspaceNav.tsx) so every module looks the same.
 *
 * Plug into any bottom-tab navigator:
 *   tabBar={(props) => <FloatingTabBar {...props} backgroundColor={bg} />}
 *
 * Unlike the Task overlay, this bar sits in its own strip (in layout flow),
 * so screens need no extra bottom padding. It respects each screen's
 * `tabBarStyle: { display: "none" }` (used on desktop and for modules with
 * their own bar), `tabBarBadge`, `tabBarIcon`, `tabBarLabel` and
 * `tabBarHideOnKeyboard`.
 */
const ACTIVE_TINT = "#E0524C";
const PILL_HEIGHT = 60;
const STRIP_TOP = 6;
const stripBottom = (insetBottom: number) => Math.max(8, insetBottom - 12);
const FAB_SIZE = 50;
const FAB_GAP = 12; // space between the + and the top of the pill
// Near-solid tint over frosted glass: content behind is only a faint blur
const barTint = (dark: boolean) => (dark ? "rgba(28, 30, 36, 0.88)" : "rgba(255, 255, 255, 0.85)");

/**
 * The bar floats over the screen (so its glass shows content behind it).
 * Scrolling tab screens add this as bottom padding so their last items can
 * scroll clear of the bar. Returns 0 outside a tab navigator, on desktop,
 * and while the keyboard is open (the bar hides then).
 */
/** Pass `{ withFab: true }` on screens of a navigator that shows the + button. */
export function useFloatingTabBarSpace(opts?: { withFab?: boolean }): number {
  const inTabs = useContext(BottomTabBarHeightContext) !== undefined;
  const { isDesktopShell } = useDesktopShell();
  const insets = useSafeAreaInsets();
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  useEffect(() => {
    if (!inTabs || Platform.OS === "web") return;
    const showEvt = Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow";
    const hideEvt = Platform.OS === "ios" ? "keyboardWillHide" : "keyboardDidHide";
    const s = Keyboard.addListener(showEvt, () => setKeyboardOpen(true));
    const h = Keyboard.addListener(hideEvt, () => setKeyboardOpen(false));
    return () => {
      s.remove();
      h.remove();
    };
  }, [inTabs]);
  if (!inTabs || isDesktopShell || keyboardOpen) return 0;
  const fabRoom = opts?.withFab ? FAB_SIZE + FAB_GAP : 0;
  return STRIP_TOP + PILL_HEIGHT + stripBottom(insets.bottom) + 16 + fabRoom;
}

type IconName = React.ComponentProps<typeof Ionicons>["name"];

/** Optional coral "+" above the bar (same as the Task module FAB). */
export type FloatingTabBarFab = {
  accessibilityLabel: string;
  /** Single primary action */
  onPress?: () => void;
  /** Or a quick-action sheet (e.g. Health quick log) */
  actions?: { label: string; icon: IconName; onPress: () => void }[];
  sheetTitle?: string;
  /** Hide on these tab route names */
  hiddenOn?: string[];
};

export default function FloatingTabBar({
  state,
  descriptors,
  navigation,
  backgroundColor: _backgroundColor, // kept for API compatibility; the strip is now transparent
  fab,
}: BottomTabBarProps & { backgroundColor?: string; fab?: FloatingTabBarFab }) {
  const { colors, isDarkmode } = useAppTheme();
  const insets = useSafeAreaInsets();
  const [keyboardVisible, setKeyboardVisible] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  // Safari-style collapse: scroll down → compact capsule, scroll up → full bar
  const { collapsed, progress } = useNavBarCollapseProgress();
  useEffect(() => {
    setNavBarCollapsed(false); // every tab switch starts with the full bar
  }, [state.index]);

  const focusedOptions = descriptors[state.routes[state.index].key].options;
  const hideOnKeyboard = Boolean(focusedOptions.tabBarHideOnKeyboard);

  useEffect(() => {
    if (!hideOnKeyboard) return;
    const showEvt = Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow";
    const hideEvt = Platform.OS === "ios" ? "keyboardWillHide" : "keyboardDidHide";
    const s = Keyboard.addListener(showEvt, () => setKeyboardVisible(true));
    const h = Keyboard.addListener(hideEvt, () => setKeyboardVisible(false));
    return () => {
      s.remove();
      h.remove();
    };
  }, [hideOnKeyboard]);

  const flatStyle = StyleSheet.flatten(focusedOptions.tabBarStyle) as ViewStyle | undefined;
  if (flatStyle?.display === "none" || (hideOnKeyboard && keyboardVisible)) {
    return null;
  }

  // Glass pill border + capsule (same palette as the Task module dock)
  const dockBorder = isDarkmode ? "rgba(255, 255, 255, 0.14)" : "rgba(15, 23, 42, 0.12)";
  const activeCapsuleBg = isDarkmode ? "rgba(255, 255, 255, 0.14)" : "rgba(224, 82, 76, 0.12)";
  const inactiveTint = isDarkmode ? "#A0A6B5" : "#64748B";

  const focusedRoute = state.routes[state.index];
  const focusedLabel =
    typeof focusedOptions.tabBarLabel === "string"
      ? focusedOptions.tabBarLabel
      : focusedOptions.title ?? focusedRoute.name;
  const fullStyle = {
    opacity: progress.interpolate({ inputRange: [0, 0.6], outputRange: [1, 0], extrapolate: "clamp" }),
    transform: [
      { translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [0, 14] }) },
      { scale: progress.interpolate({ inputRange: [0, 1], outputRange: [1, 0.86] }) },
    ],
  };
  const compactStyle = {
    opacity: progress.interpolate({ inputRange: [0.4, 1], outputRange: [0, 1], extrapolate: "clamp" }),
    transform: [{ scale: progress.interpolate({ inputRange: [0, 1], outputRange: [0.8, 1] }) }],
  };
  const fabStyle = {
    opacity: progress.interpolate({ inputRange: [0, 0.5], outputRange: [1, 0], extrapolate: "clamp" }),
    transform: [{ translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [0, 40] }) }],
  };

  return (
    <View
      pointerEvents="box-none"
      style={[styles.strip, { paddingBottom: stripBottom(insets.bottom) }]}
    >
      {fab && !fab.hiddenOn?.includes(state.routes[state.index].name) ? (
        <Animated.View
          pointerEvents={collapsed ? "none" : "box-none"}
          style={[
            styles.fabRow,
            // Exact placement: margins are ignored on absolute views
            { bottom: stripBottom(insets.bottom) + PILL_HEIGHT + FAB_GAP },
            fabStyle,
          ]}
        >
          <AnimatedScalePressable
            scaleTo={0.9}
            accessibilityLabel={fab.accessibilityLabel}
            onPress={() => (fab.actions?.length ? setSheetOpen(true) : fab.onPress?.())}
            style={styles.fabBtn}
          >
            <Ionicons name="add" size={26} color="#FFFFFF" />
          </AnimatedScalePressable>
        </Animated.View>
      ) : null}

      {fab?.actions?.length && sheetOpen ? (
        <Modal transparent statusBarTranslucent visible animationType="slide" onRequestClose={() => setSheetOpen(false)}>
          <View style={styles.sheetRoot}>
            <Pressable style={styles.backdrop} accessibilityLabel="Close" onPress={() => setSheetOpen(false)} />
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
              {fab.sheetTitle ? (
                <NativeText style={[styles.sheetTitle, { color: colors.textSecondary }]}>{fab.sheetTitle}</NativeText>
              ) : null}
              {fab.actions.map((a) => (
                <Pressable
                  key={a.label}
                  accessibilityRole="button"
                  onPress={() => {
                    setSheetOpen(false);
                    a.onPress();
                  }}
                  style={({ pressed }) => [styles.sheetRow, { opacity: pressed ? 0.6 : 1 }]}
                >
                  <View style={[styles.sheetIcon, { backgroundColor: "rgba(224,82,76,0.12)" }]}>
                    <Ionicons name={a.icon} size={20} color={ACTIVE_TINT} />
                  </View>
                  <NativeText style={[styles.sheetLabel, { color: colors.text }]}>{a.label}</NativeText>
                  <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
                </Pressable>
              ))}
            </View>
          </View>
        </Modal>
      ) : null}

      {/* Collapsed: compact capsule with the current tab (tap to expand) */}
      <Animated.View
        pointerEvents={collapsed ? "box-none" : "none"}
        style={[styles.compactWrap, { bottom: stripBottom(insets.bottom) }, compactStyle]}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${focusedLabel}, show navigation`}
          onPress={() => setNavBarCollapsed(false)}
          hitSlop={8}
        >
          <GlassSurface style={[styles.compactPill, { borderColor: dockBorder }]}>
            <View pointerEvents="none" style={[styles.tintLayer, { backgroundColor: barTint(isDarkmode) }]} />
            {focusedOptions.tabBarIcon?.({ focused: true, color: ACTIVE_TINT, size: 16 })}
            <NativeText numberOfLines={1} style={styles.compactLabel}>
              {focusedLabel}
            </NativeText>
          </GlassSurface>
        </Pressable>
      </Animated.View>

      {/* Frosted glass + near-solid tint: the bar content stays the focus */}
      <Animated.View
        pointerEvents={collapsed ? "none" : "box-none"}
        style={[styles.fullWrap, fullStyle]}
      >
      <GlassSurface style={[styles.pill, { borderColor: dockBorder }]}>
        <View pointerEvents="none" style={[styles.tintLayer, { backgroundColor: barTint(isDarkmode) }]} />
        {state.routes.map((route, index) => {
          const { options } = descriptors[route.key];
          const focused = state.index === index;
          const tint = focused ? ACTIVE_TINT : inactiveTint;
          const label =
            typeof options.tabBarLabel === "string"
              ? options.tabBarLabel
              : options.title ?? route.name;
          const rawBadge = options.tabBarBadge;
          const badge =
            typeof rawBadge === "number" ? (rawBadge > 9 ? "9+" : String(rawBadge)) : rawBadge;

          const onPress = () => {
            const event = navigation.emit({
              type: "tabPress",
              target: route.key,
              canPreventDefault: true,
            });
            if (!focused && !event.defaultPrevented) {
              navigation.navigate(route.name, route.params);
            }
          };
          const onLongPress = () => {
            navigation.emit({ type: "tabLongPress", target: route.key });
          };

          return (
            <AnimatedScalePressable
              key={route.key}
              scaleTo={0.93}
              containerStyle={{ flex: 1 }}
              accessibilityRole="tab"
              accessibilityState={{ selected: focused }}
              accessibilityLabel={options.tabBarAccessibilityLabel ?? label}
              onPress={onPress}
              onLongPress={onLongPress}
              style={({ pressed }) => [
                styles.item,
                focused ? { backgroundColor: activeCapsuleBg } : pressed ? { opacity: 0.72 } : null,
              ]}
            >
              <View style={{ position: "relative" }}>
                {options.tabBarIcon?.({ focused, color: tint, size: 20 })}
                {badge !== undefined && badge !== "" && badge !== "0" ? (
                  <AnimatedBadgePulse count={Number(rawBadge) || 1} style={styles.badgeDot}>
                    <NativeText style={styles.badgeText}>{badge}</NativeText>
                  </AnimatedBadgePulse>
                ) : null}
              </View>
              <NativeText
                numberOfLines={1}
                style={[styles.label, { color: tint, fontWeight: focused ? "700" : "500" }]}
              >
                {label}
              </NativeText>
            </AnimatedScalePressable>
          );
        })}
      </GlassSurface>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  // Floats over the screen content (transparent strip, glass pill)
  strip: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: "center",
    paddingTop: STRIP_TOP,
  },
  tintLayer: {
    ...StyleSheet.absoluteFill,
    borderRadius: 30,
  },
  fullWrap: {
    width: "100%",
    alignItems: "center",
  },
  compactWrap: {
    position: "absolute",
    left: 0,
    right: 0,
    alignItems: "center",
  },
  compactPill: {
    height: 36,
    borderRadius: 18,
    borderWidth: 1,
    paddingHorizontal: 16,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.22,
    shadowRadius: 10,
    elevation: 10,
  },
  compactLabel: {
    color: ACTIVE_TINT,
    fontSize: 13,
    fontWeight: "700",
  },
  pill: {
    width: "92%",
    maxWidth: 420,
    height: PILL_HEIGHT,
    borderRadius: 30,
    borderWidth: 1,
    paddingHorizontal: 6,
    paddingVertical: 5,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.18,
    shadowRadius: 16,
  },
  item: {
    flex: 1,
    height: 48,
    borderRadius: 24,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 2,
  },
  label: {
    fontSize: 10.5,
    marginTop: 2,
  },
  badgeDot: {
    position: "absolute",
    top: -4,
    right: -10,
    backgroundColor: "#DC4C3E",
    borderRadius: 8,
    minWidth: 16,
    height: 16,
    paddingHorizontal: 3,
    alignItems: "center",
    justifyContent: "center",
  },
  fabRow: {
    position: "absolute",
    right: 18,
  },
  fabBtn: {
    width: 50,
    height: 50,
    borderRadius: 25,
    backgroundColor: ACTIVE_TINT,
    alignItems: "center",
    justifyContent: "center",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 5 },
    shadowOpacity: 0.32,
    shadowRadius: 12,
    elevation: 12,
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
  sheetTitle: { fontSize: 13, fontWeight: "600", marginBottom: 6, marginLeft: 4 },
  sheetRow: { flexDirection: "row", alignItems: "center", gap: 14, paddingVertical: 12 },
  sheetIcon: { width: 38, height: 38, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  sheetLabel: { flex: 1, fontSize: 16, fontWeight: "600" },
  badgeText: {
    color: "#FFFFFF",
    fontSize: 9.5,
    fontWeight: "700",
  },
});
