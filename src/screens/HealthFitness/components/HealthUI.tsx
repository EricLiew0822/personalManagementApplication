import { Ionicons } from '@expo/vector-icons';
import type { ComponentProps, ReactNode } from 'react';
import {
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
  type StyleProp,
  type TextInputProps,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import { font, radius, space, useStyles, useTheme, type Theme } from '../hooks/healthTheme';
import { PressableScale, useTween } from './HealthMotion';
import { useAppPreferences } from '../../../provider/AppPreferencesProvider';
import { useFloatingTabBarSpace } from '../../../components/FloatingTabBar';
import { useCollapseOnScroll } from '../../../components/navBarCollapse';

export type IconName = ComponentProps<typeof Ionicons>['name'];

export function Icon({ name, size = 20, color }: { name: IconName; size?: number; color?: string }) {
  const { c } = useTheme();
  return <Ionicons name={name} size={size} color={color ?? c.text} />;
}

export function Screen({ children, scroll = true }: { children: ReactNode; scroll?: boolean }) {
  const s = useStyles(styles);
  // Room for the floating glass tab bar (0 outside tab screens)
  const tabBarSpace = useFloatingTabBarSpace({ withFab: true });
  const onBarScroll = useCollapseOnScroll();
  if (!scroll) return <View style={[s.screen, s.pad]}>{children}</View>;
  return (
    <ScrollView
      style={s.screen}
      contentContainerStyle={[s.pad, tabBarSpace ? { paddingBottom: tabBarSpace } : null]}
      keyboardShouldPersistTaps="handled"
      onScroll={onBarScroll}
      scrollEventThrottle={16}
    >
      {children}
    </ScrollView>
  );
}

export function Card({
  title,
  icon,
  right,
  children,
  style,
  onPress,
}: {
  title?: string;
  icon?: IconName;
  right?: ReactNode;
  children?: ReactNode;
  style?: StyleProp<ViewStyle>;
  onPress?: () => void;
}) {
  const s = useStyles(styles);
  const { c } = useTheme();
  const { tr } = useAppPreferences();
  const header =
    title || right ? (
      <View style={s.cardHeader}>
        {icon ? <Icon name={icon} size={16} color={c.textMuted} /> : null}
        {title ? <Text style={s.cardTitle}>{tr(title)}</Text> : null}
        <View style={{ flex: 1 }} />
        {right}
      </View>
    ) : null;
  if (onPress) {
    return (
      <PressableScale accessibilityRole="button" onPress={onPress} scaleTo={0.98} style={[s.card, style]}>
        {header}
        {children}
      </PressableScale>
    );
  }
  return (
    <View style={[s.card, style]}>
      {header}
      {children}
    </View>
  );
}

export function Title({ children, style }: { children: ReactNode; style?: StyleProp<TextStyle> }) {
  const s = useStyles(styles);
  const { trNode } = useAppPreferences();
  return <Text style={[s.title, style]}>{trNode(children)}</Text>;
}

export function Heading({ children, style }: { children: ReactNode; style?: StyleProp<TextStyle> }) {
  const s = useStyles(styles);
  const { trNode } = useAppPreferences();
  return <Text style={[s.heading, style]}>{trNode(children)}</Text>;
}

export function Body({ children, muted, style }: { children: ReactNode; muted?: boolean; style?: StyleProp<TextStyle> }) {
  const s = useStyles(styles);
  const { trNode } = useAppPreferences();
  return <Text style={[s.body, muted && s.muted, style]}>{trNode(children)}</Text>;
}

export function Caption({ children, style }: { children: ReactNode; style?: StyleProp<TextStyle> }) {
  const s = useStyles(styles);
  const { trNode } = useAppPreferences();
  return <Text style={[s.caption, style]}>{trNode(children)}</Text>;
}

export function Button({
  label,
  onPress,
  variant = 'primary',
  disabled,
  icon,
  small,
}: {
  label: string;
  onPress: () => void;
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  disabled?: boolean;
  icon?: IconName;
  small?: boolean;
}) {
  const s = useStyles(styles);
  const { c } = useTheme();
  const { tr } = useAppPreferences();
  const fg = variant === 'primary' ? c.onPrimary : variant === 'danger' ? '#fff' : c.primary;
  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityState={{ disabled: Boolean(disabled) }}
      onPress={onPress}
      disabled={disabled}
      haptic
      style={[
        s.button,
        small && s.buttonSmall,
        variant === 'secondary' && { backgroundColor: c.primarySoft },
        variant === 'ghost' && { backgroundColor: 'transparent' },
        variant === 'danger' && { backgroundColor: c.danger },
        disabled && { opacity: 0.6 },
      ]}
    >
      {icon ? <Icon name={icon} size={small ? 16 : 18} color={fg} /> : null}
      <Text style={[s.buttonText, small && { fontSize: font.small }, { color: fg }]}>{tr(label)}</Text>
    </PressableScale>
  );
}

export function IconButton({
  icon,
  label,
  onPress,
  color,
  size = 20,
}: {
  icon: IconName;
  label: string;
  onPress: () => void;
  color?: string;
  size?: number;
}) {
  const s = useStyles(styles);
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} hitSlop={8} style={({ pressed }) => [s.iconButton, pressed && s.pressed]}>
      <Icon name={icon} size={size} color={color} />
    </Pressable>
  );
}

/** Round coloured icon used to mark a type of record (meal, workout, sleep). */
export function IconBadge({ name, color, size = 36 }: { name: IconName; color: string; size?: number }) {
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        backgroundColor: color + '22',
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <Ionicons name={name} size={size * 0.5} color={color} />
    </View>
  );
}

export function Field({ label, suffix, ...props }: TextInputProps & { label: string; suffix?: string }) {
  const s = useStyles(styles);
  const { c } = useTheme();
  const { tr } = useAppPreferences();
  return (
    <View style={s.field}>
      <Text style={s.label}>{tr(label)}</Text>
      <View style={s.inputWrap}>
        <TextInput accessibilityLabel={label} placeholderTextColor={c.textMuted} style={s.input} {...props} />
        {suffix ? <Text style={s.suffix}>{suffix}</Text> : null}
      </View>
    </View>
  );
}

export function SearchField(props: TextInputProps & { label: string }) {
  const s = useStyles(styles);
  const { c } = useTheme();
  return (
    <View style={[s.inputWrap, s.search]}>
      <Icon name="search" size={18} color={c.textMuted} />
      <TextInput accessibilityLabel={props.label} placeholderTextColor={c.textMuted} style={s.input} {...props} />
    </View>
  );
}

export function Segmented<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label?: string;
  options: { value: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
}) {
  const s = useStyles(styles);
  const { tr } = useAppPreferences();
  return (
    <View style={s.field}>
      {label ? <Text style={s.label}>{tr(label)}</Text> : null}
      <View style={s.segmented}>
        {options.map((o) => {
          const active = o.value === value;
          return (
            <Pressable
              key={o.value}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              onPress={() => onChange(o.value)}
              style={[s.segment, active && s.segmentActive]}
            >
              <Text style={[s.segmentText, active && s.segmentTextActive]}>{tr(o.label)}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

export function Chip({
  label,
  selected,
  onPress,
  color,
  icon,
}: {
  label: string;
  selected?: boolean;
  onPress?: () => void;
  color?: string;
  icon?: IconName;
}) {
  const s = useStyles(styles);
  const { c } = useTheme();
  const { tr } = useAppPreferences();
  const accent = color ?? c.primary;
  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityState={{ selected: Boolean(selected) }}
      onPress={onPress}
      disabled={!onPress}
      haptic
      scaleTo={0.92}
      style={[s.chip, selected && { backgroundColor: accent, borderColor: accent }]}
    >
      {icon ? <Icon name={icon} size={14} color={selected ? '#fff' : accent} /> : null}
      <Text style={[s.chipText, selected && { color: '#fff', fontWeight: '700' }]}>{tr(label)}</Text>
    </PressableScale>
  );
}

/** Small coloured label, e.g. "HARD" or "To confirm". */
export function Badge({ label, color }: { label: string; color: string }) {
  const { tr } = useAppPreferences();
  return (
    <View style={{ alignSelf: 'flex-start', backgroundColor: color + '22', borderRadius: radius.pill, paddingHorizontal: 8, paddingVertical: 2 }}>
      <Text style={{ color, fontSize: 11, fontWeight: '800', letterSpacing: 0.4 }}>{tr(label)}</Text>
    </View>
  );
}

/** − value + control for numbers like servings or minutes. */
export function Stepper({
  label,
  value,
  onChange,
  step,
  min,
  max,
  unit,
  format = (n) => String(n),
}: {
  label: string;
  value: number;
  onChange: (n: number) => void;
  step: number;
  min: number;
  max: number;
  unit?: string;
  format?: (n: number) => string;
}) {
  const s = useStyles(styles);
  const { c } = useTheme();
  const { tr } = useAppPreferences();
  const set = (n: number) => onChange(Math.min(max, Math.max(min, Math.round(n * 100) / 100)));
  return (
    <View style={s.field}>
      <Text style={s.label}>{tr(label)}</Text>
      <View style={s.stepper}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Decrease ${label}`}
          onPress={() => set(value - step)}
          disabled={value <= min}
          style={[s.stepButton, value <= min && { opacity: 0.4 }]}
        >
          <Icon name="remove" size={22} color={c.primary} />
        </Pressable>
        <View style={s.stepValue} accessibilityLabel={`${label}: ${format(value)} ${unit ?? ''}`}>
          <Text style={s.stepNumber}>{format(value)}</Text>
          {unit ? <Text style={s.stepUnit}>{unit}</Text> : null}
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Increase ${label}`}
          onPress={() => set(value + step)}
          disabled={value >= max}
          style={[s.stepButton, value >= max && { opacity: 0.4 }]}
        >
          <Icon name="add" size={22} color={c.primary} />
        </Pressable>
      </View>
    </View>
  );
}

export function Bar({ value, max, color, height = 8 }: { value: number; max: number; color?: string; height?: number }) {
  const { c } = useTheme();
  const pct = useTween(max > 0 ? Math.min(100, Math.max(0, (value / max) * 100)) : 0, 1000);
  return (
    <View style={{ height, borderRadius: height / 2, backgroundColor: c.track, overflow: 'hidden' }}>
      <View style={{ height, width: `${pct}%`, borderRadius: height / 2, backgroundColor: color ?? c.primary }} />
    </View>
  );
}

export function Notice({ level, children }: { level: 'info' | 'warning'; children: ReactNode }) {
  const { c } = useTheme();
  const { trNode } = useAppPreferences();
  const warn = level === 'warning';
  const fg = warn ? c.warning : c.info;
  return (
    <View style={{ flexDirection: 'row', gap: 8, borderRadius: radius.md, padding: 12, backgroundColor: warn ? c.warningSoft : c.infoSoft }}>
      <Ionicons name={warn ? 'alert-circle' : 'information-circle'} size={18} color={fg} style={{ marginTop: 1 }} />
      <Text style={{ flex: 1, color: fg, fontSize: font.small + 1, lineHeight: 20 }}>{trNode(children)}</Text>
    </View>
  );
}

export function SectionHeader({ title, right }: { title: string; right?: ReactNode }) {
  const s = useStyles(styles);
  const { tr } = useAppPreferences();
  return (
    <View style={s.sectionHeader}>
      <Text style={s.sectionTitle}>{tr(title)}</Text>
      {right}
    </View>
  );
}

export function EmptyState({ icon, title, text }: { icon: IconName; title: string; text: string }) {
  const { c } = useTheme();
  return (
    <View style={{ alignItems: 'center', paddingVertical: space.xl, gap: 6 }}>
      <Icon name={icon} size={36} color={c.textMuted} />
      <Text style={{ color: c.text, fontWeight: '700', fontSize: font.body }}>{title}</Text>
      <Text style={{ color: c.textMuted, fontSize: font.small, textAlign: 'center', maxWidth: 280 }}>{text}</Text>
    </View>
  );
}

export function Row({ children, gap = space.sm, style }: { children: ReactNode; gap?: number; style?: StyleProp<ViewStyle> }) {
  return <View style={[{ flexDirection: 'row', alignItems: 'center', gap }, style]}>{children}</View>;
}

/** A number that counts up (or down) to its value. */
export function CountUp({ value, decimals = 0, style }: { value: number; decimals?: number; style?: StyleProp<TextStyle> }) {
  const shown = useTween(value, 900);
  const factor = 10 ** decimals;
  return (
    <Text style={style} accessibilityLabel={value.toFixed(decimals)}>
      {(Math.round(shown * factor) / factor).toFixed(decimals)}
    </Text>
  );
}

/** Parses a number from a text field; returns NaN for empty or invalid input. */
export function num(text: string): number {
  if (!text.trim()) return NaN;
  return Number(text.replace(',', '.'));
}

const styles = ({ c }: Theme) => ({
  screen: { flex: 1, backgroundColor: c.bg },
  pad: {
    width: '100%' as const,
    maxWidth: 1120,
    alignSelf: 'center' as const,
    padding: space.lg,
    gap: space.md,
    paddingBottom: space.xxl * 2,
  },
  card: {
    backgroundColor: c.surface,
    borderRadius: radius.lg,
    padding: space.lg,
    gap: space.sm + 2,
    borderWidth: 1,
    borderColor: c.border,
  },
  pressed: { opacity: 0.75 },
  cardHeader: { flexDirection: 'row' as const, alignItems: 'center' as const, gap: 6 },
  cardTitle: { fontSize: font.small, fontWeight: '700' as const, color: c.textMuted, letterSpacing: 0.3 },
  title: { fontSize: font.heading, fontWeight: '800' as const, color: c.text, letterSpacing: -0.4 },
  heading: { fontSize: font.title, fontWeight: '700' as const, color: c.text },
  body: { fontSize: font.body, color: c.text, lineHeight: 21 },
  muted: { color: c.textMuted },
  caption: { fontSize: font.caption, color: c.textMuted },
  button: {
    flexDirection: 'row' as const,
    gap: 8,
    backgroundColor: c.primaryStrong,
    borderRadius: radius.md,
    paddingVertical: 13,
    paddingHorizontal: space.lg,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  },
  buttonSmall: { paddingVertical: 8, paddingHorizontal: space.md },
  buttonText: { fontWeight: '700' as const, fontSize: font.body },
  iconButton: { padding: 6, borderRadius: radius.pill },
  field: { gap: 6 },
  label: { fontSize: font.small, fontWeight: '600' as const, color: c.textMuted },
  inputWrap: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    borderWidth: 1,
    borderColor: c.border,
    borderRadius: radius.md,
    backgroundColor: c.surface,
    paddingHorizontal: space.md,
  },
  search: { gap: 8, backgroundColor: c.surfaceAlt, borderColor: c.surfaceAlt },
  input: { flex: 1, paddingVertical: 11, fontSize: 16, color: c.text },
  suffix: { color: c.textMuted, fontSize: font.small, marginLeft: 6 },
  segmented: { flexDirection: 'row' as const, backgroundColor: c.surfaceAlt, borderRadius: radius.md, padding: 3, gap: 3 },
  segment: { flex: 1, paddingVertical: 9, borderRadius: radius.sm + 1, alignItems: 'center' as const },
  segmentActive: { backgroundColor: c.surface, shadowColor: '#000', shadowOpacity: 0.08, shadowRadius: 4, shadowOffset: { width: 0, height: 1 }, elevation: 1 },
  segmentText: { color: c.textMuted, fontSize: font.small + 1, fontWeight: '600' as const },
  segmentTextActive: { color: c.text, fontWeight: '700' as const },
  chip: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: 5,
    paddingVertical: 7,
    paddingHorizontal: 12,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: c.border,
    backgroundColor: c.surface,
  },
  chipText: { color: c.text, fontSize: font.small + 1 },
  stepper: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    backgroundColor: c.surfaceAlt,
    borderRadius: radius.md,
    padding: 4,
  },
  stepButton: { width: 48, height: 44, borderRadius: radius.sm + 2, backgroundColor: c.surface, alignItems: 'center' as const, justifyContent: 'center' as const },
  stepValue: { flex: 1, flexDirection: 'row' as const, alignItems: 'baseline' as const, justifyContent: 'center' as const, gap: 4 },
  stepNumber: { fontSize: 22, fontWeight: '800' as const, color: c.text },
  stepUnit: { fontSize: font.small, color: c.textMuted },
  sectionHeader: { flexDirection: 'row' as const, alignItems: 'center' as const, justifyContent: 'space-between' as const, marginTop: space.sm },
  sectionTitle: { fontSize: font.bodyLg, fontWeight: '800' as const, color: c.text },
});
