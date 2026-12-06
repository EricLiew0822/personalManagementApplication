// Pop-up confirmation that slides down from the top after the user saves something,
// e.g. "Meal added · 900 kcal". Shown above every screen and closes by itself.

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Animated, Easing, Platform, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon, type IconName } from './HealthUI';
import { font, radius, useTheme } from '../hooks/healthTheme';
import { success, useReducedMotion } from './HealthMotion';

interface ToastMessage {
  id: number;
  text: string;
  icon: IconName;
}

const ToastContext = createContext<(text: string, icon?: IconName) => void>(() => undefined);

export function useToast() {
  return useContext(ToastContext);
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const nextId = useRef(1);
  const show = useCallback((text: string, icon: IconName = 'checkmark-circle') => {
    success();
    setToast({ id: nextId.current++, text, icon });
  }, []);
  const value = useMemo(() => show, [show]);
  const hide = useCallback(() => setToast(null), []);
  return (
    <ToastContext.Provider value={value}>
      {children}
      {toast ? <ToastView key={toast.id} toast={toast} onDone={hide} /> : null}
    </ToastContext.Provider>
  );
}

function ToastView({ toast, onDone }: { toast: ToastMessage; onDone: () => void }) {
  const { c, dark } = useTheme();
  const insets = useSafeAreaInsets();
  const reduced = useReducedMotion();
  const [y] = useState(() => new Animated.Value(-120));
  const native = Platform.OS !== 'web';

  useEffect(() => {
    // With reduced motion the toast appears and disappears instantly.
    const show = reduced
      ? Animated.timing(y, { toValue: 0, duration: 0, useNativeDriver: native })
      : Animated.spring(y, { toValue: 0, speed: 14, bounciness: 8, useNativeDriver: native });
    const hide = reduced
      ? Animated.timing(y, { toValue: -120, duration: 0, useNativeDriver: native })
      : Animated.timing(y, { toValue: -120, duration: 250, easing: Easing.in(Easing.cubic), useNativeDriver: native });
    const seq = Animated.sequence([show, Animated.delay(2200), hide]);
    seq.start(({ finished }) => finished && onDone());
    return () => seq.stop();
  }, [y, onDone, reduced, native]);

  return (
    <Animated.View
      pointerEvents="none"
      accessibilityLiveRegion="polite"
      accessibilityRole="alert"
      style={{
        position: 'absolute',
        top: insets.top + 8,
        left: 16,
        right: 16,
        alignItems: 'center',
        transform: [{ translateY: y }],
        zIndex: 1000,
      }}
    >
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: 10,
          backgroundColor: dark ? c.surfaceAlt : c.text,
          borderRadius: radius.pill,
          paddingVertical: 12,
          paddingHorizontal: 18,
          maxWidth: 420,
          shadowColor: '#000',
          shadowOpacity: 0.2,
          shadowRadius: 12,
          shadowOffset: { width: 0, height: 4 },
          elevation: 6,
        }}
      >
        <Icon name={toast.icon} size={20} color={c.primary} />
        <Text style={{ color: dark ? c.text : c.bg, fontWeight: '700', fontSize: font.body }}>{toast.text}</Text>
      </View>
    </Animated.View>
  );
}
