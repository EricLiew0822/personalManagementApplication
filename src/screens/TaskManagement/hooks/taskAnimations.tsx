import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  AccessibilityInfo,
  Animated,
  Easing,
  NativeScrollEvent,
  NativeSyntheticEvent,
  Platform,
  Pressable,
  PressableProps,
  ScrollView,
  StyleProp,
  Text as NativeText,
  View,
  ViewStyle,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";

const USE_NATIVE_DRIVER = Platform.OS !== "web";

export function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);

  useEffect(() => {
    let mounted = true;
    void AccessibilityInfo.isReduceMotionEnabled()
      .then((enabled) => {
        if (mounted) setReduced(Boolean(enabled));
      })
      .catch(() => {});

    const sub = AccessibilityInfo.addEventListener?.(
      "reduceMotionChanged",
      (enabled) => {
        if (mounted) setReduced(Boolean(enabled));
      }
    );

    return () => {
      mounted = false;
      sub?.remove?.();
    };
  }, []);

  return reduced;
}

export type AnimatedSectionTransitionProps = {
  transitionKey: string;
  slideDirection?: 1 | -1;
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
};

export function AnimatedSectionTransition({
  transitionKey,
  slideDirection = 1,
  children,
  style,
}: AnimatedSectionTransitionProps) {
  const reducedMotion = useReducedMotion();
  const [opacity] = useState(() => new Animated.Value(1));
  // Sideways slide (follows tab/view order), matching the app's tab transitions
  const [translateX] = useState(() => new Animated.Value(0));
  const [scale] = useState(() => new Animated.Value(1));

  useEffect(() => {
    if (reducedMotion) {
      opacity.setValue(1);
      translateX.setValue(0);
      scale.setValue(1);
      return;
    }

    opacity.setValue(0);
    translateX.setValue(slideDirection * 32);
    scale.setValue(0.985);

    const anim = Animated.parallel([
      Animated.timing(opacity, {
        toValue: 1,
        duration: 210,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: USE_NATIVE_DRIVER,
      }),
      Animated.timing(translateX, {
        toValue: 0,
        duration: 230,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: USE_NATIVE_DRIVER,
      }),
      Animated.timing(scale, {
        toValue: 1,
        duration: 220,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: USE_NATIVE_DRIVER,
      }),
    ]);

    anim.start();
    return () => anim.stop();
  }, [opacity, reducedMotion, scale, slideDirection, transitionKey, translateX]);

  return (
    <Animated.View
      style={[
        { flex: 1, opacity, transform: [{ translateX }, { scale }] },
        style,
      ]}
    >
      {children}
    </Animated.View>
  );
}

export type AnimatedRightPaneContainerProps = {
  paneKey: string;
  isMobile: boolean;
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
};

export function AnimatedRightPaneContainer({
  paneKey,
  isMobile,
  children,
  style,
}: AnimatedRightPaneContainerProps) {
  const reducedMotion = useReducedMotion();
  const [opacity] = useState(() => new Animated.Value(1));
  const [slide] = useState(() => new Animated.Value(0));

  useEffect(() => {
    if (reducedMotion) {
      opacity.setValue(1);
      slide.setValue(0);
      return;
    }

    opacity.setValue(0);
    slide.setValue(isMobile ? 36 : 32);

    const anim = Animated.parallel([
      Animated.timing(opacity, {
        toValue: 1,
        duration: 180,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: USE_NATIVE_DRIVER,
      }),
      Animated.spring(slide, {
        toValue: 0,
        tension: 90,
        friction: 13,
        useNativeDriver: USE_NATIVE_DRIVER,
      }),
    ]);

    anim.start();
    return () => anim.stop();
  }, [isMobile, opacity, paneKey, reducedMotion, slide]);

  return (
    <Animated.View
      style={[
        style,
        {
          opacity,
          transform: [
            isMobile ? { translateY: slide } : { translateX: slide },
          ],
        },
      ]}
    >
      {children}
    </Animated.View>
  );
}

export type AnimatedStaggerItemProps = {
  index: number;
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
};

export function AnimatedStaggerItem({
  index,
  children,
  style,
}: AnimatedStaggerItemProps) {
  const reducedMotion = useReducedMotion();
  const [opacity] = useState(() => new Animated.Value(0));
  const [translateY] = useState(() => new Animated.Value(8));

  useEffect(() => {
    if (reducedMotion) {
      opacity.setValue(1);
      translateY.setValue(0);
      return;
    }

    const delay = Math.min(index, 6) * 35;
    const anim = Animated.parallel([
      Animated.timing(opacity, {
        toValue: 1,
        duration: 210,
        delay,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: USE_NATIVE_DRIVER,
      }),
      Animated.timing(translateY, {
        toValue: 0,
        duration: 230,
        delay,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: USE_NATIVE_DRIVER,
      }),
    ]);

    anim.start();
    return () => anim.stop();
  }, [index, opacity, reducedMotion, translateY]);

  return (
    <Animated.View
      style={[
        style,
        {
          opacity,
          transform: [{ translateY }],
        },
      ]}
    >
      {children}
    </Animated.View>
  );
}

export type AnimatedSidebarContainerProps = {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  open?: boolean;
  animateWidth?: boolean;
  sidebarWidth?: number;
};

export function AnimatedSidebarContainer({
  children,
  style,
  open = true,
  animateWidth = false,
  sidebarWidth = 232,
}: AnimatedSidebarContainerProps) {
  const reducedMotion = useReducedMotion();
  const [progress] = useState(() =>
    new Animated.Value(animateWidth ? (open ? 1 : 0) : 0)
  );

  useEffect(() => {
    const target = animateWidth ? (open ? 1 : 0) : 1;
    if (reducedMotion) {
      progress.setValue(target);
      return;
    }

    const anim = Animated.timing(progress, {
      toValue: target,
      duration: target === 1 ? 220 : 185,
      easing:
        target === 1 ? Easing.out(Easing.cubic) : Easing.inOut(Easing.cubic),
      useNativeDriver: animateWidth ? false : USE_NATIVE_DRIVER,
    });

    anim.start();
    return () => anim.stop();
  }, [animateWidth, open, progress, reducedMotion]);

  const translateX = progress.interpolate({
    inputRange: [0, 1],
    outputRange: [-24, 0],
  });

  if (animateWidth) {
    const animatedWidth = progress.interpolate({
      inputRange: [0, 1],
      outputRange: [0, sidebarWidth],
    });
    return (
      <Animated.View
        pointerEvents={open ? "auto" : "none"}
        style={{
          width: animatedWidth,
          height: "100%",
          overflow: "hidden",
        }}
      >
        <Animated.View
          style={[
            style,
            {
              width: sidebarWidth,
              opacity: progress,
              transform: [{ translateX }],
            },
          ]}
        >
          {children}
        </Animated.View>
      </Animated.View>
    );
  }

  return (
    <Animated.View
      style={[
        style,
        {
          opacity: progress,
          transform: [{ translateX }],
        },
      ]}
    >
      {children}
    </Animated.View>
  );
}

export type AnimatedScalePressableProps = Omit<PressableProps, "style"> & {
  scaleTo?: number;
  containerStyle?: StyleProp<ViewStyle>;
  style?: PressableProps["style"];
};

export function AnimatedScalePressable({
  scaleTo = 0.94,
  containerStyle,
  style,
  onPressIn,
  onPressOut,
  children,
  ...rest
}: AnimatedScalePressableProps) {
  const reducedMotion = useReducedMotion();
  const [scale] = useState(() => new Animated.Value(1));

  const handlePressIn: PressableProps["onPressIn"] = (event) => {
    if (!reducedMotion) {
      Animated.spring(scale, {
        toValue: scaleTo,
        tension: 220,
        friction: 14,
        useNativeDriver: USE_NATIVE_DRIVER,
      }).start();
    }
    onPressIn?.(event);
  };

  const handlePressOut: PressableProps["onPressOut"] = (event) => {
    if (!reducedMotion) {
      Animated.spring(scale, {
        toValue: 1,
        tension: 180,
        friction: 12,
        useNativeDriver: USE_NATIVE_DRIVER,
      }).start();
    }
    onPressOut?.(event);
  };

  return (
    <Animated.View style={[containerStyle, { transform: [{ scale }] }]}>
      <Pressable
        {...rest}
        style={style}
        onPressIn={handlePressIn}
        onPressOut={handlePressOut}
      >
        {children}
      </Pressable>
    </Animated.View>
  );
}

export type AnimatedBadgePulseProps = {
  count: number;
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
};

export function AnimatedBadgePulse({
  count,
  children,
  style,
}: AnimatedBadgePulseProps) {
  const reducedMotion = useReducedMotion();
  const [scale] = useState(() => new Animated.Value(1));
  const prevCountRef = useRef(count);

  useEffect(() => {
    const prev = prevCountRef.current;
    prevCountRef.current = count;
    if (reducedMotion || count <= 0 || count === prev) return;

    scale.setValue(0.75);
    const anim = Animated.sequence([
      Animated.spring(scale, {
        toValue: 1.16,
        tension: 240,
        friction: 10,
        useNativeDriver: USE_NATIVE_DRIVER,
      }),
      Animated.spring(scale, {
        toValue: 1,
        tension: 180,
        friction: 12,
        useNativeDriver: USE_NATIVE_DRIVER,
      }),
    ]);
    anim.start();
    return () => anim.stop();
  }, [count, reducedMotion, scale]);

  return (
    <Animated.View style={[style, { transform: [{ scale }] }]}>
      {children}
    </Animated.View>
  );
}

const SCROLLER_PILL_HEIGHT = 44;

export type MobileViewScrollerOption = {
  key: string;
  label: string;
  icon: React.ComponentProps<typeof Ionicons>["name"];
};

export type MobileViewScrollerPillProps = {
  options: readonly MobileViewScrollerOption[];
  activeKey: string;
  onSelectKey: (key: string) => void;
  onOpenSheet: () => void;
  dockBg: string;
  dockBorder: string;
  fieldText: string;
  mutedText: string;
  style?: StyleProp<ViewStyle>;
};

export function MobileViewScrollerPill({
  options,
  activeKey,
  onSelectKey,
  onOpenSheet,
  dockBg,
  dockBorder,
  fieldText,
  mutedText,
  style,
}: MobileViewScrollerPillProps) {
  const reducedMotion = useReducedMotion();
  const activeIndex = Math.max(
    0,
    options.findIndex((o) => o.key === activeKey)
  );

  const scrollRef = useRef<any>(null);
  const [scrollY] = useState(
    () => new Animated.Value(activeIndex * SCROLLER_PILL_HEIGHT)
  );
  const [pillScale] = useState(() => new Animated.Value(1));
  const [isScrolling, setIsScrolling] = useState(false);
  const isProgrammaticRef = useRef(false);
  const programmaticTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null
  );
  const webSettleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastCommittedKeyRef = useRef(activeKey);

  useEffect(() => {
    lastCommittedKeyRef.current = activeKey;
    const targetY = activeIndex * SCROLLER_PILL_HEIGHT;
    isProgrammaticRef.current = true;
    scrollRef.current?.scrollTo?.({
      y: targetY,
      animated: !reducedMotion,
    });
    if (reducedMotion) {
      scrollY.setValue(targetY);
    }
    if (programmaticTimerRef.current) {
      clearTimeout(programmaticTimerRef.current);
    }
    programmaticTimerRef.current = setTimeout(() => {
      isProgrammaticRef.current = false;
    }, 260);
  }, [activeIndex, activeKey, reducedMotion, scrollY]);

  useEffect(() => {
    return () => {
      if (programmaticTimerRef.current) {
        clearTimeout(programmaticTimerRef.current);
      }
      if (webSettleTimerRef.current) {
        clearTimeout(webSettleTimerRef.current);
      }
    };
  }, []);

  const animatePillScale = useCallback(
    (toValue: number) => {
      if (reducedMotion) return;
      Animated.spring(pillScale, {
        toValue,
        tension: 210,
        friction: 14,
        useNativeDriver: USE_NATIVE_DRIVER,
      }).start();
    },
    [pillScale, reducedMotion]
  );

  const commitOffset = useCallback(
    (offsetY: number) => {
      if (options.length === 0) return;
      const idx = Math.max(
        0,
        Math.min(options.length - 1, Math.round(offsetY / SCROLLER_PILL_HEIGHT))
      );
      const targetOption = options[idx];
      if (!targetOption) return;

      const snappedY = idx * SCROLLER_PILL_HEIGHT;
      if (Math.abs(offsetY - snappedY) > 1) {
        scrollRef.current?.scrollTo?.({
          y: snappedY,
          animated: !reducedMotion,
        });
      }

      if (targetOption.key !== lastCommittedKeyRef.current) {
        lastCommittedKeyRef.current = targetOption.key;
        onSelectKey(targetOption.key);
      }
    },
    [onSelectKey, options, reducedMotion]
  );

  const handleScroll = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      const offsetY = event.nativeEvent.contentOffset.y;
      scrollY.setValue(offsetY);

      if (isProgrammaticRef.current) return;

      if (Platform.OS === "web") {
        setIsScrolling(true);
        animatePillScale(1.03);
        if (webSettleTimerRef.current) {
          clearTimeout(webSettleTimerRef.current);
        }
        webSettleTimerRef.current = setTimeout(() => {
          setIsScrolling(false);
          animatePillScale(1);
          commitOffset(offsetY);
        }, 140);
      }
    },
    [animatePillScale, commitOffset, scrollY]
  );

  const handleScrollBeginDrag = useCallback(() => {
    isProgrammaticRef.current = false;
    setIsScrolling(true);
    animatePillScale(1.04);
  }, [animatePillScale]);

  const handleScrollEnd = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      const offsetY = event.nativeEvent.contentOffset.y;
      setIsScrolling(false);
      animatePillScale(1);
      if (!isProgrammaticRef.current) {
        commitOffset(offsetY);
      }
    },
    [animatePillScale, commitOffset]
  );

  return (
    <Animated.View
      style={[
        style,
        {
          height: SCROLLER_PILL_HEIGHT,
          backgroundColor: dockBg,
          borderColor: isScrolling ? "#E75246" : dockBorder,
          overflow: "hidden",
          paddingHorizontal: 0,
          transform: [{ scale: pillScale }],
        },
      ]}
    >
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          height: SCROLLER_PILL_HEIGHT,
          paddingLeft: 14,
          paddingRight: 12,
        }}
      >
        {/* Scrollable Vertical Drum of Views */}
        <ScrollView
          ref={scrollRef}
          horizontal={false}
          showsVerticalScrollIndicator={false}
          nestedScrollEnabled
          snapToInterval={SCROLLER_PILL_HEIGHT}
          snapToAlignment="start"
          decelerationRate="fast"
          scrollEventThrottle={16}
          contentOffset={{ x: 0, y: activeIndex * SCROLLER_PILL_HEIGHT }}
          onScrollBeginDrag={handleScrollBeginDrag}
          onScroll={handleScroll}
          onScrollEndDrag={handleScrollEnd}
          onMomentumScrollEnd={handleScrollEnd}
          style={{
            height: SCROLLER_PILL_HEIGHT,
            minWidth: 100,
          }}
        >
          {options.map((opt, idx) => {
            const centerOffset = idx * SCROLLER_PILL_HEIGHT;
            const inputRange = [
              centerOffset - SCROLLER_PILL_HEIGHT,
              centerOffset,
              centerOffset + SCROLLER_PILL_HEIGHT,
            ];
            const itemOpacity = scrollY.interpolate({
              inputRange,
              outputRange: [0.3, 1, 0.3],
              extrapolate: "clamp",
            });
            const itemScale = scrollY.interpolate({
              inputRange,
              outputRange: [0.88, 1, 0.88],
              extrapolate: "clamp",
            });

            return (
              <Pressable
                key={opt.key}
                accessibilityLabel={`Switch task view (${opt.label})`}
                onPress={onOpenSheet}
                style={{
                  height: SCROLLER_PILL_HEIGHT,
                  flexDirection: "row",
                  alignItems: "center",
                  justifyContent: "center",
                  paddingRight: 6,
                }}
              >
                <Animated.View
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 6,
                    opacity: itemOpacity,
                    transform: [{ scale: itemScale }],
                  }}
                >
                  <Ionicons
                    name={opt.icon}
                    size={14}
                    color={isScrolling ? "#E75246" : mutedText}
                  />
                  <NativeText
                    numberOfLines={1}
                    style={{
                      color: fieldText,
                      fontSize: 14.5,
                      fontWeight: "600",
                    }}
                  >
                    {opt.label}
                  </NativeText>
                </Animated.View>
              </Pressable>
            );
          })}
        </ScrollView>

        {/* Right Scroll Indicator Dots + Tap-to-Open Sheet Trigger */}
        <Pressable
          accessibilityLabel="Open view selector menu"
          onPress={onOpenSheet}
          hitSlop={6}
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: 5,
            paddingLeft: 4,
            height: SCROLLER_PILL_HEIGHT,
          }}
        >
          <View style={{ alignItems: "center", justifyContent: "center", gap: 2.5 }}>
            {options.map((opt, idx) => {
              const isCurrent = idx === activeIndex;
              return (
                <View
                  key={`dot-${opt.key}`}
                  style={{
                    width: isCurrent ? 4 : 3,
                    height: isCurrent ? 7 : 3,
                    borderRadius: 2,
                    backgroundColor: isCurrent ? "#E75246" : mutedText,
                    opacity: isCurrent ? 1 : 0.4,
                  }}
                />
              );
            })}
          </View>
          <Ionicons
            name="swap-vertical-outline"
            size={15}
            color={isScrolling ? "#E75246" : mutedText}
          />
        </Pressable>
      </View>
    </Animated.View>
  );
}

