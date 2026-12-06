// Diary calendar, same pattern as Task → Upcoming:
//   "Dec 2026 ▾"  [ ‹ | Today | › ]
//   M T W T F S S week row (dot = something logged), swipe left/right for weeks,
//   handle bar (tap or drag down) opens the month grid.
// Future days are greyed out: the Diary is a record of what already happened.
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  LayoutAnimation,
  Platform,
  Pressable,
  Text,
  View,
  type GestureResponderEvent,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { addDays, toDateKey } from '../engines/dates';
import { font, radius, space, useStyles, useTheme, type Theme } from '../hooks/healthTheme';
import { useAppPreferences } from '../../../provider/AppPreferencesProvider';

function parseKey(key: string): Date {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d);
}

/** Monday of the week that contains `key`. */
function mondayOf(key: string): string {
  const offset = (parseKey(key).getDay() + 6) % 7;
  return addDays(key, -offset);
}

function monthStart(key: string): string {
  return `${key.slice(0, 7)}-01`;
}

function addMonths(monthKey: string, n: number): string {
  const d = parseKey(monthKey);
  return toDateKey(new Date(d.getFullYear(), d.getMonth() + n, 1));
}

/** Monday-start weeks covering the whole month. */
function monthWeeks(monthKey: string): string[][] {
  const first = mondayOf(monthKey);
  const month = monthKey.slice(0, 7);
  const weeks: string[][] = [];
  let start = first;
  while (weeks.length === 0 || start.slice(0, 7) === month) {
    weeks.push(Array.from({ length: 7 }, (_, i) => addDays(start, i)));
    start = addDays(start, 7);
  }
  return weeks;
}

export default function HealthCalendarStrip({
  value,
  today,
  onChange,
  hasData,
}: {
  value: string;
  today: string;
  onChange: (key: string) => void;
  hasData: (key: string) => boolean;
}) {
  const { c } = useTheme();
  const s = useStyles(styles);
  const { locale, tr } = useAppPreferences();
  const [weekStart, setWeekStart] = useState(() => mondayOf(value));
  const [monthKey, setMonthKey] = useState(() => monthStart(value));
  const [expanded, setExpanded] = useState(false);
  const reduceMotion = useRef(false);

  useEffect(() => {
    if (Platform.OS === 'web') return;
    void AccessibilityInfo.isReduceMotionEnabled().then((v) => {
      reduceMotion.current = v;
    });
  }, []);

  const animate = () => {
    if (!reduceMotion.current) LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
  };

  const week = useMemo(() => Array.from({ length: 7 }, (_, i) => addDays(weekStart, i)), [weekStart]);
  const weeks = useMemo(() => monthWeeks(monthKey), [monthKey]);

  // Header label: shown month (month view) or the month most of the week is in
  const labelKey = expanded ? monthKey : addDays(weekStart, 3);
  const monthLabel = parseKey(labelKey).toLocaleDateString(locale, { month: 'short', year: 'numeric' });
  const weekdayLetters = week.map((k) => parseKey(k).toLocaleDateString(locale, { weekday: 'narrow' }));

  // › is off once the next week / month starts after today
  const nextStart = expanded ? addMonths(monthKey, 1) : addDays(weekStart, 7);
  const canGoNext = nextStart <= today;

  const step = (dir: -1 | 1) => {
    if (dir === 1 && !canGoNext) return;
    animate();
    if (expanded) setMonthKey((m) => addMonths(m, dir));
    else setWeekStart((w) => addDays(w, dir * 7));
  };

  const goToday = () => {
    animate();
    setWeekStart(mondayOf(today));
    setMonthKey(monthStart(today));
    onChange(today);
  };

  const setOpen = (open: boolean) => {
    if (open === expanded) return;
    animate();
    if (open) setMonthKey(monthStart(addDays(weekStart, 3)));
    setExpanded(open);
  };

  const select = (key: string) => {
    if (key > today) return;
    onChange(key);
    setWeekStart(mondayOf(key));
    if (expanded) {
      animate();
      setExpanded(false);
    }
  };

  // Swipes, same approach as the Task calendar (touch start / end):
  // left/right on the dates = next/previous week (or month),
  // down/up on the strip or handle = open/close the month.
  const touch = useRef<{ x: number; y: number } | null>(null);
  const onTouchStart = (e: GestureResponderEvent) => {
    touch.current = { x: e.nativeEvent.pageX, y: e.nativeEvent.pageY };
  };
  const onTouchEnd = (e: GestureResponderEvent) => {
    const start = touch.current;
    touch.current = null;
    if (!start) return;
    const dx = e.nativeEvent.pageX - start.x;
    const dy = e.nativeEvent.pageY - start.y;
    if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy) * 1.5) step(dx < 0 ? 1 : -1);
    else if (Math.abs(dy) > 30 && Math.abs(dy) > Math.abs(dx) * 1.5) setOpen(dy > 0);
  };

  const renderDay = (key: string, outside = false) => {
    const selected = key === value;
    const isToday = key === today;
    const future = key > today;
    const dot = !future && hasData(key);
    return (
      <Pressable
        key={key}
        accessibilityRole="button"
        accessibilityState={{ selected, disabled: future }}
        accessibilityLabel={parseKey(key).toLocaleDateString(locale, { weekday: 'long', day: 'numeric', month: 'long' })}
        disabled={future}
        onPress={() => select(key)}
        style={s.cell}
      >
        <View style={[s.num, selected && { backgroundColor: c.primary }]}>
          <Text
            style={[
              s.numText,
              {
                color: selected ? c.onPrimary : isToday ? c.primary : c.text,
                fontWeight: selected || isToday ? '700' : '500',
                opacity: future ? 0.3 : outside ? 0.45 : 1,
              },
            ]}
          >
            {Number(key.slice(8))}
          </Text>
        </View>
        <View style={[s.dot, { backgroundColor: dot ? c.primary : 'transparent' }]} />
      </Pressable>
    );
  };

  return (
    <View style={s.wrap}>
      {/* Header: month (tap = month view) + ‹ Today › */}
      <View style={s.header}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={tr(expanded ? 'Show week' : 'Show month')}
          onPress={() => setOpen(!expanded)}
          style={s.monthBtn}
          hitSlop={6}
        >
          <Text style={s.monthText}>{monthLabel}</Text>
          <Ionicons name={expanded ? 'chevron-up' : 'chevron-down'} size={16} color={c.textMuted} />
        </Pressable>
        <View style={s.segment}>
          <Pressable accessibilityRole="button" accessibilityLabel={tr('Previous')} onPress={() => step(-1)} style={[s.segIcon, s.segDivider]}>
            <Ionicons name="chevron-back" size={14} color={c.textMuted} />
          </Pressable>
          <Pressable accessibilityRole="button" onPress={goToday} style={[s.segToday, s.segDivider]}>
            <Text style={s.segText}>{tr('Today')}</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={tr('Next')}
            accessibilityState={{ disabled: !canGoNext }}
            disabled={!canGoNext}
            onPress={() => step(1)}
            style={s.segIcon}
          >
            <Ionicons name="chevron-forward" size={14} color={c.textMuted} style={{ opacity: canGoNext ? 1 : 0.3 }} />
          </Pressable>
        </View>
      </View>

      <View onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}>
        {/* Weekday letters */}
        <View style={s.row}>
          {weekdayLetters.map((l, i) => (
            <Text key={i} style={s.weekday}>
              {l}
            </Text>
          ))}
        </View>
        {expanded
          ? weeks.map((w) => (
              <View key={w[0]} style={s.row}>
                {w.map((k) => renderDay(k, k.slice(0, 7) !== monthKey.slice(0, 7)))}
              </View>
            ))
          : <View style={s.row}>{week.map((k) => renderDay(k))}</View>}
      </View>

      {/* Handle: tap or drag down for the month, up for the week */}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={tr(expanded ? 'Show week' : 'Show month')}
        onPress={() => setOpen(!expanded)}
        onTouchStart={onTouchStart}
        onTouchEnd={onTouchEnd}
        style={s.handleArea}
      >
        <View style={s.handle} />
      </Pressable>
    </View>
  );
}

const styles = ({ c }: Theme) => ({
  wrap: { gap: 2 },
  header: { flexDirection: 'row' as const, alignItems: 'center' as const, justifyContent: 'space-between' as const, marginBottom: space.sm },
  monthBtn: { flexDirection: 'row' as const, alignItems: 'center' as const, gap: 6 },
  monthText: { color: c.text, fontSize: font.bodyLg, fontWeight: '700' as const },
  segment: {
    flexDirection: 'row' as const,
    borderWidth: 1,
    borderColor: c.border,
    borderRadius: radius.sm,
    backgroundColor: c.surface,
    overflow: 'hidden' as const,
  },
  segIcon: { width: 34, height: 32, alignItems: 'center' as const, justifyContent: 'center' as const },
  segToday: { paddingHorizontal: 14, height: 32, alignItems: 'center' as const, justifyContent: 'center' as const },
  segDivider: { borderRightWidth: 1, borderRightColor: c.border },
  segText: { color: c.text, fontSize: font.caption, fontWeight: '600' as const },
  row: { flexDirection: 'row' as const },
  weekday: { flex: 1, textAlign: 'center' as const, color: c.textMuted, fontSize: font.caption, fontWeight: '600' as const, paddingVertical: 4 },
  cell: { flex: 1, alignItems: 'center' as const, paddingVertical: 2 },
  num: { width: 36, height: 36, borderRadius: 18, alignItems: 'center' as const, justifyContent: 'center' as const },
  numText: { fontSize: font.bodyLg },
  dot: { width: 5, height: 5, borderRadius: 3, marginTop: 2 },
  handleArea: { alignItems: 'center' as const, paddingVertical: 8 },
  handle: { width: 36, height: 4, borderRadius: 2, backgroundColor: c.border },
});
