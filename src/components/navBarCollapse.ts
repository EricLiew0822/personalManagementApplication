import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import {
  AccessibilityInfo,
  Animated,
  Platform,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from "react-native";

/**
 * Safari-style collapsing bottom bar.
 * One shared collapsed/expanded state for every floating bar
 * (FloatingTabBar + the Task module bar). Screens report scrolling with
 * `useCollapseOnScroll()`; bars read it with `useNavBarCollapseProgress()`.
 */
let collapsed = false;
const listeners = new Set<() => void>();

export function setNavBarCollapsed(next: boolean) {
  if (collapsed === next) return;
  collapsed = next;
  listeners.forEach((l) => l());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useNavBarCollapsed(): boolean {
  return useSyncExternalStore(subscribe, () => collapsed, () => false);
}

const TOP_ZONE = 40; // always expanded near the top
const THRESHOLD = 12; // px of travel before changing state

/** Returns an onScroll handler (use with scrollEventThrottle={16}). */
export function useCollapseOnScroll() {
  const anchor = useRef(0);
  return useCallback((event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const y = event.nativeEvent.contentOffset.y;
    if (y <= TOP_ZONE) {
      anchor.current = y;
      setNavBarCollapsed(false);
      return;
    }
    if (collapsed) {
      if (y > anchor.current) anchor.current = y; // track the furthest point down
      else if (anchor.current - y > THRESHOLD) {
        anchor.current = y;
        setNavBarCollapsed(false);
      }
    } else {
      if (y < anchor.current) anchor.current = y; // track the furthest point up
      else if (y - anchor.current > THRESHOLD) {
        anchor.current = y;
        setNavBarCollapsed(true);
      }
    }
  }, []);
}

/** 0 = expanded, 1 = collapsed; animated (instant when Reduce Motion is on). */
export function useNavBarCollapseProgress() {
  const isCollapsed = useNavBarCollapsed();
  const [progress] = useState(() => new Animated.Value(isCollapsed ? 1 : 0));
  const [reduceMotion, setReduceMotion] = useState(false);

  useEffect(() => {
    if (Platform.OS === "web") return;
    let mounted = true;
    void AccessibilityInfo.isReduceMotionEnabled().then((v) => {
      if (mounted) setReduceMotion(v);
    });
    const sub = AccessibilityInfo.addEventListener("reduceMotionChanged", setReduceMotion);
    return () => {
      mounted = false;
      sub.remove();
    };
  }, []);

  useEffect(() => {
    const to = isCollapsed ? 1 : 0;
    if (reduceMotion) {
      progress.setValue(to);
      return;
    }
    // Height is animated too, so the JS driver is used for every property.
    Animated.spring(progress, {
      toValue: to,
      tension: 160,
      friction: 20,
      useNativeDriver: false,
    }).start();
  }, [isCollapsed, progress, reduceMotion]);

  return { collapsed: isCollapsed, progress };
}
