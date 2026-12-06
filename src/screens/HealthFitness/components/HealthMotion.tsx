// Motion kit: small, reusable animations that make the app feel alive.
// Everything here respects the phone's "Reduce motion" accessibility setting:
// when it is on, values jump straight to their final state.

import * as Haptics from 'expo-haptics';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { AccessibilityInfo, Animated, Easing, Platform, Pressable, type PressableProps, type StyleProp, type ViewStyle } from 'react-native';

/** True when the user asked the system to reduce motion. */
export function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    let alive = true;
    AccessibilityInfo.isReduceMotionEnabled()
      .then((v) => alive && setReduced(v))
      .catch(() => undefined);
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduced);
    return () => {
      alive = false;
      sub.remove();
    };
  }, []);
  return reduced;
}

const easeOutCubic = (t: number) => 1 - Math.pow(1 - t, 3);

/**
 * Smoothly animates a number towards `target` (e.g. ring fill or a count-up).
 * Re-animates from the current value whenever the target changes.
 */
export function useTween(target: number, duration = 900, delay = 0): number {
  const reduced = useReducedMotion();
  const [value, setValue] = useState(0);
  // Where the current animation is; only read and written inside effects and frames.
  const current = useRef(0);

  useEffect(() => {
    if (reduced) return;
    const from = current.current;
    let frame = 0;
    let start = 0;
    const timer = setTimeout(() => {
      const step = (now: number) => {
        if (!start) start = now;
        const t = Math.min(1, (now - start) / duration);
        const next = from + (target - from) * easeOutCubic(t);
        current.current = next;
        setValue(next);
        if (t < 1) frame = requestAnimationFrame(step);
      };
      frame = requestAnimationFrame(step);
    }, delay);
    return () => {
      clearTimeout(timer);
      cancelAnimationFrame(frame);
    };
  }, [target, duration, delay, reduced]);

  // With reduced motion, show the final value straight away.
  return reduced ? target : value;
}

/** An Animated.Value created once per component (without reading refs during render). */
function useAnimated(initial: number): Animated.Value {
  const [v] = useState(() => new Animated.Value(initial));
  return v;
}

/** Fades and slides its children in when the screen opens. Use `index` to stagger a list. */
export function FadeIn({ children, index = 0, style }: { children: ReactNode; index?: number; style?: StyleProp<ViewStyle> }) {
  const reduced = useReducedMotion();
  const progress = useAnimated(0);
  useEffect(() => {
    if (reduced) {
      progress.setValue(1);
      return;
    }
    Animated.timing(progress, {
      toValue: 1,
      duration: 420,
      delay: index * 70,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: Platform.OS !== 'web',
    }).start();
  }, [progress, index, reduced]);
  return (
    <Animated.View
      style={[
        style,
        {
          opacity: progress,
          transform: [{ translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [16, 0] }) }],
        },
      ]}
    >
      {children}
    </Animated.View>
  );
}

/** A Pressable that shrinks slightly while pressed, for a tactile feel. */
export function PressableScale({
  children,
  style,
  outerStyle,
  scaleTo = 0.96,
  haptic = false,
  onPress,
  ...props
}: Omit<PressableProps, 'style' | 'children'> & {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  /** Layout for the outer touch area, e.g. { flex: 1 } inside a row. */
  outerStyle?: StyleProp<ViewStyle>;
  scaleTo?: number;
  haptic?: boolean;
}) {
  const scale = useAnimated(1);
  const animate = (to: number) =>
    Animated.spring(scale, { toValue: to, speed: 40, bounciness: 6, useNativeDriver: Platform.OS !== 'web' }).start();
  return (
    <Pressable
      {...props}
      style={outerStyle}
      onPressIn={(e) => {
        animate(scaleTo);
        props.onPressIn?.(e);
      }}
      onPressOut={(e) => {
        animate(1);
        props.onPressOut?.(e);
      }}
      onPress={(e) => {
        if (haptic) tap();
        onPress?.(e);
      }}
    >
      <Animated.View style={[style, { transform: [{ scale }] }]}>{children}</Animated.View>
    </Pressable>
  );
}

/** Gentle repeating pulse, e.g. for an active streak flame. */
export function Pulse({ children, active = true }: { children: ReactNode; active?: boolean }) {
  const reduced = useReducedMotion();
  const scale = useAnimated(1);
  useEffect(() => {
    if (!active || reduced) {
      scale.setValue(1);
      return;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(scale, { toValue: 1.18, duration: 700, easing: Easing.inOut(Easing.quad), useNativeDriver: Platform.OS !== 'web' }),
        Animated.timing(scale, { toValue: 1, duration: 700, easing: Easing.inOut(Easing.quad), useNativeDriver: Platform.OS !== 'web' }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [active, reduced, scale]);
  return <Animated.View style={{ transform: [{ scale }] }}>{children}</Animated.View>;
}

/** Three dots bouncing in turn, for "coach is typing". */
export function TypingDots({ color }: { color: string }) {
  const reduced = useReducedMotion();
  const [dots] = useState(() => [0, 1, 2].map(() => new Animated.Value(0)));
  useEffect(() => {
    if (reduced) return;
    const loops = dots.map((d, i) =>
      Animated.loop(
        Animated.sequence([
          Animated.delay(i * 150),
          Animated.timing(d, { toValue: 1, duration: 300, useNativeDriver: Platform.OS !== 'web' }),
          Animated.timing(d, { toValue: 0, duration: 300, useNativeDriver: Platform.OS !== 'web' }),
          Animated.delay((2 - i) * 150),
        ]),
      ),
    );
    loops.forEach((l) => l.start());
    return () => loops.forEach((l) => l.stop());
  }, [dots, reduced]);
  return (
    <Animated.View style={{ flexDirection: 'row', gap: 5, paddingVertical: 4 }} accessibilityLabel="Coach is typing">
      {dots.map((d, i) => (
        <Animated.View
          key={i}
          style={{
            width: 8,
            height: 8,
            borderRadius: 4,
            backgroundColor: color,
            opacity: d.interpolate({ inputRange: [0, 1], outputRange: [0.35, 1] }),
            transform: [{ translateY: d.interpolate({ inputRange: [0, 1], outputRange: [0, -5] }) }],
          }}
        />
      ))}
    </Animated.View>
  );
}

// Haptic feedback (phones only; the web preview simply skips it).
export function tap() {
  if (Platform.OS !== 'web') Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
}
export function success() {
  if (Platform.OS !== 'web') Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
}
