import React, {
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  Dimensions,
  Keyboard,
  Platform,
  ScaledSize,
  ScrollView,
  useWindowDimensions,
} from "react-native";
import {
  SafeAreaInsetsContext,
  type EdgeInsets,
} from "react-native-safe-area-context";

export const MOBILE_BREAKPOINT = 768;
export const DESKTOP_BREAKPOINT = 1024;

const ZERO_INSETS: EdgeInsets = { top: 0, right: 0, bottom: 0, left: 0 };

export type ResponsiveLayoutInfo = {
  width: number;
  height: number;
  isMobile: boolean;
  isTablet: boolean;
  isDesktop: boolean;
  isTouchDevice: boolean;
  insets: EdgeInsets;
  /** Safe bottom offset for the floating pill navigation bar on mobile */
  floatingBarBottomOffset: number;
  /** Bottom scroll padding needed to clear the floating pill navigation bar */
  mobileNavClearance: number;
  /** Bottom scroll padding needed when the thumb control bar + FAB sit above the pill bar */
  mobileWithControlsClearance: number;
};

export function useResponsiveLayout(): ResponsiveLayoutInfo {
  const { width, height } = useWindowDimensions();
  const contextInsets = useContext(SafeAreaInsetsContext);

  return useMemo(() => {
    const insets = contextInsets ?? ZERO_INSETS;
    const isMobile = width < MOBILE_BREAKPOINT;
    const isDesktop = width >= DESKTOP_BREAKPOINT;
    const isTablet = !isMobile && !isDesktop;
    const isTouchDevice = Platform.OS !== "web" || isMobile;

    const floatingBarBottomOffset = Math.max(8, insets.bottom - 12);
    const mobileNavClearance = isMobile ? 84 + insets.bottom : 24;
    const mobileWithControlsClearance = isMobile ? 148 + insets.bottom : 24;

    return {
      width,
      height,
      isMobile,
      isTablet,
      isDesktop,
      isTouchDevice,
      insets,
      floatingBarBottomOffset,
      mobileNavClearance,
      mobileWithControlsClearance,
    };
  }, [contextInsets, height, width]);
}

/**
 * Tracks the active soft keyboard overlap height on iOS and Android.
 * On iOS, syncs with keyboardWillShow/keyboardWillHide.
 * On Android, subtracts any OS-driven window resize so adjustResize does not double-pad.
 * Always returns 0 on web.
 */
export function useMobileKeyboardInset(): number {
  const [keyboardInset, setKeyboardInset] = useState<number>(0);
  const restWindowHeightRef = useRef<number>(Dimensions.get("window").height);
  const isKeyboardOpenRef = useRef<boolean>(false);

  useEffect(() => {
    if (Platform.OS === "web") return;

    const dimSub = Dimensions.addEventListener(
      "change",
      ({ window }: { window: ScaledSize }) => {
        if (!isKeyboardOpenRef.current) {
          restWindowHeightRef.current = window.height;
        }
      }
    );

    const showEvent =
      Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow";
    const hideEvent =
      Platform.OS === "ios" ? "keyboardWillHide" : "keyboardDidHide";

    const showSub = Keyboard.addListener(showEvent, (e) => {
      isKeyboardOpenRef.current = true;
      const rawHeight = Math.max(0, Math.round(e.endCoordinates?.height ?? 0));
      if (Platform.OS === "ios") {
        setKeyboardInset(rawHeight);
        return;
      }
      const currentWindowHeight = Dimensions.get("window").height;
      const alreadyResized = Math.max(
        0,
        Math.round(restWindowHeightRef.current - currentWindowHeight)
      );
      setKeyboardInset(Math.max(0, rawHeight - alreadyResized));
    });

    const hideSub = Keyboard.addListener(hideEvent, () => {
      isKeyboardOpenRef.current = false;
      setKeyboardInset(0);
      restWindowHeightRef.current = Dimensions.get("window").height;
    });

    return () => {
      dimSub.remove();
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  return keyboardInset;
}

/**
 * Keeps the bottom comment composer and latest messages scrolled into view above
 * the mobile soft keyboard while the comment input is focused.
 */
export function useCommentKeyboardScroll(enabled: boolean) {
  const scrollViewRef =
    useRef<React.ComponentRef<typeof ScrollView> | null>(null);
  const commentFocusedRef = useRef<boolean>(false);
  const scrollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const scrollCommentIntoView = useCallback(
    (delayMs = 80) => {
      if (!enabled) return;
      if (scrollTimerRef.current) {
        clearTimeout(scrollTimerRef.current);
        scrollTimerRef.current = null;
      }
      if (delayMs <= 0) {
        scrollViewRef.current?.scrollToEnd({ animated: true });
        return;
      }
      scrollTimerRef.current = setTimeout(() => {
        scrollTimerRef.current = null;
        scrollViewRef.current?.scrollToEnd({ animated: true });
      }, delayMs);
    },
    [enabled]
  );

  useEffect(() => {
    if (!enabled || Platform.OS === "web") return;

    const didShowSub = Keyboard.addListener("keyboardDidShow", () => {
      if (commentFocusedRef.current) {
        scrollCommentIntoView(40);
      }
    });
    const willShowSub =
      Platform.OS === "ios"
        ? Keyboard.addListener("keyboardWillShow", () => {
            if (commentFocusedRef.current) {
              scrollCommentIntoView(80);
            }
          })
        : null;

    return () => {
      didShowSub.remove();
      willShowSub?.remove();
    };
  }, [enabled, scrollCommentIntoView]);

  useEffect(() => {
    return () => {
      if (scrollTimerRef.current) {
        clearTimeout(scrollTimerRef.current);
        scrollTimerRef.current = null;
      }
    };
  }, []);

  const handleCommentFocus = useCallback(() => {
    commentFocusedRef.current = true;
    scrollCommentIntoView(120);
  }, [scrollCommentIntoView]);

  const handleCommentBlur = useCallback(() => {
    commentFocusedRef.current = false;
  }, []);

  const handleScrollLayout = useCallback(() => {
    if (commentFocusedRef.current) {
      scrollCommentIntoView(20);
    }
  }, [scrollCommentIntoView]);

  const handleScrollContentSizeChange = useCallback(() => {
    if (commentFocusedRef.current) {
      scrollCommentIntoView(20);
    }
  }, [scrollCommentIntoView]);

  return {
    scrollViewRef,
    scrollCommentIntoView,
    handleCommentFocus,
    handleCommentBlur,
    handleScrollLayout,
    handleScrollContentSizeChange,
  };
}

export type TaskPopVariant = "calendarBar" | "calendarFooter" | "boardCard";

/**
 * Shared hover/press elevation style helper for Calendar (Asana-style crisp lift & outline)
 * and Board cards (Spring Pop & Lift).
 */
export function getTaskPopLiftStyle(
  isActive: boolean,
  variant: TaskPopVariant,
  isDarkmode: boolean
): any {
  const isCalendarBar = variant === "calendarBar";
  const isBoardCard = variant === "boardCard";

  if (Platform.OS === "web") {
    const baseTransition = {
      cursor: "pointer",
      transitionProperty: "transform, box-shadow, filter, opacity",
      transitionDuration: isBoardCard ? "180ms" : "150ms",
      transitionTimingFunction: isBoardCard
        ? "cubic-bezier(0.22, 1.4, 0.36, 1)"
        : "ease",
      willChange: "transform",
    };

    if (!isActive) {
      return {
        ...baseTransition,
        transform: isBoardCard
          ? [{ translateY: 0 }, { scale: 1 }]
          : [{ translateY: 0 }],
      };
    }

    if (isCalendarBar) {
      return {
        ...baseTransition,
        transform: [{ translateY: -1 }],
        boxShadow: isDarkmode
          ? "0 4px 12px rgba(0, 0, 0, 0.38), 0 0 0 1.5px rgba(255, 255, 255, 0.62)"
          : "0 4px 10px rgba(15, 23, 42, 0.16), 0 0 0 1.5px rgba(30, 31, 33, 0.32)",
        filter: "brightness(1.06)",
      };
    }

    if (variant === "calendarFooter") {
      return {
        ...baseTransition,
        transform: [{ translateY: -1 }],
        boxShadow: isDarkmode
          ? "0 4px 12px rgba(0, 0, 0, 0.34), 0 0 0 1px rgba(96, 165, 250, 0.45)"
          : "0 4px 10px rgba(15, 23, 42, 0.1), 0 0 0 1px rgba(231, 82, 70, 0.35)",
      };
    }

    return {
      ...baseTransition,
      transform: [{ translateY: -2 }, { scale: 1.028 }],
      boxShadow: isDarkmode
        ? "0 8px 20px rgba(0, 0, 0, 0.42), 0 0 0 1px rgba(96, 165, 250, 0.45)"
        : "0 8px 18px rgba(15, 23, 42, 0.14), 0 0 0 1px rgba(231, 82, 70, 0.35)",
      filter: "brightness(1.04)",
    };
  }

  // Native iOS & Android touch elevation
  if (!isActive) {
    return null;
  }

  return {
    transform: isBoardCard
      ? [{ translateY: -2 }, { scale: 1.028 }]
      : isCalendarBar
      ? [{ translateY: -1 }, { scale: 1.02 }]
      : [{ translateY: -1 }],
    shadowColor: "#000000",
    shadowOffset: { width: 0, height: isBoardCard ? 6 : 4 },
    shadowOpacity: isDarkmode ? 0.36 : 0.16,
    shadowRadius: isBoardCard ? 10 : 6,
    elevation: isBoardCard ? 8 : 5,
  };
}
