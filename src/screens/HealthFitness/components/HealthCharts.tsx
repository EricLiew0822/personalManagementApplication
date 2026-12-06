import { useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Line, Polyline } from 'react-native-svg';
import { font, radius, useTheme } from '../hooks/healthTheme';
import { useTween } from './HealthMotion';

/**
 * Line chart for values that never start at zero (body weight). Days with no
 * value are skipped and the line joins the logged days. Point at or tap a day
 * to see its value.
 */
export function LineChart({
  labels,
  titles,
  values,
  target,
  color,
  unit,
}: {
  labels: string[];
  titles?: string[];
  values: (number | null)[];
  target?: number;
  color: string;
  unit: string;
}) {
  const { c } = useTheme();
  const [width, setWidth] = useState(0);
  const [sel, setSel] = useState<number | null>(null);
  const logged = values.filter((v): v is number => v !== null);
  if (!logged.length) {
    return (
      <View style={[styles.empty, { backgroundColor: c.surfaceAlt }]}>
        <Text style={{ color: c.textMuted, fontSize: font.small }}>No weight logged yet. Tap the Weight tile on Today to add it.</Text>
      </View>
    );
  }
  const height = 130;
  const pad = 10;
  const all = target ? [...logged, target] : logged;
  const lo = Math.min(...all) - 0.5;
  const hi = Math.max(...all) + 0.5;
  const n = values.length;
  const x = (i: number) => pad + (n <= 1 ? 0 : (i / (n - 1)) * (width - pad * 2));
  const y = (v: number) => pad + (1 - (v - lo) / (hi - lo)) * (height - pad * 2);
  const pts = values.map((v, i) => (v === null ? null : { i, v })).filter((p): p is { i: number; v: number } => p !== null);
  const step = Math.max(1, Math.ceil(labels.length / 7));
  const fmt = (v: number) => v.toFixed(1);

  return (
    <View>
      <View style={[styles.readout, { backgroundColor: sel !== null ? color + '1F' : c.surfaceAlt }]} accessibilityLiveRegion="polite">
        {sel !== null ? (
          <>
            <Text style={[styles.readoutDay, { color: c.textMuted }]}>{titles?.[sel] ?? labels[sel]}</Text>
            <Text style={[styles.readoutValue, { color: c.text }]}>
              {values[sel] !== null ? `${fmt(values[sel])} ${unit}` : 'Not logged'}
              {target && values[sel] !== null ? (
                <Text style={{ color: c.textMuted, fontWeight: '600' }}>{`  ·  ${fmt(Math.abs(values[sel] - target))} ${unit} ${values[sel] > target ? 'above' : 'below'} target`}</Text>
              ) : null}
            </Text>
          </>
        ) : (
          <Text style={[styles.readoutHint, { color: c.textMuted }]}>Point at or tap a day to see your weight.</Text>
        )}
      </View>
      <View style={{ height }} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
        {width > 0 ? (
          <Svg width={width} height={height}>
            {target ? <Line x1={0} x2={width} y1={y(target)} y2={y(target)} stroke={c.textMuted} strokeDasharray="4 4" strokeWidth={1} /> : null}
            {pts.length > 1 ? (
              <Polyline points={pts.map((p) => `${x(p.i)},${y(p.v)}`).join(' ')} fill="none" stroke={color} strokeWidth={3} strokeLinejoin="round" strokeLinecap="round" />
            ) : null}
            {pts.map((p) => (
              <Circle key={p.i} cx={x(p.i)} cy={y(p.v)} r={sel === p.i ? 6 : 4} fill={sel === p.i ? color : c.surface} stroke={color} strokeWidth={2} />
            ))}
          </Svg>
        ) : null}
        {target ? (
          <Text pointerEvents="none" style={[styles.targetLabel, { top: y(target) - 9, color: c.textMuted, backgroundColor: c.surface }]}>
            target {target} {unit}
          </Text>
        ) : null}
        {/* Invisible columns that react to the pointer. */}
        <View style={[StyleSheet.absoluteFill, { flexDirection: 'row' }]}>
          {values.map((v, i) => (
            <Pressable
              key={labels[i] + i}
              style={{ flex: 1 }}
              accessibilityRole="button"
              accessibilityLabel={`${titles?.[i] ?? labels[i]}: ${v !== null ? `${fmt(v)} ${unit}` : 'not logged'}`}
              onHoverIn={() => setSel(i)}
              onHoverOut={() => setSel((a) => (a === i ? null : a))}
              onPress={() => setSel((a) => (a === i ? null : i))}
            />
          ))}
        </View>
      </View>
      <View style={styles.labels}>
        {labels.map((l, i) => (
          <Text key={l + i} style={[styles.label, { color: sel === i ? c.text : c.textMuted, fontWeight: sel === i ? '800' : '400' }]}>
            {i % step === 0 || sel === i ? l : ''}
          </Text>
        ))}
      </View>
    </View>
  );
}

/** Circular progress ring. `value / max` sets how much of the ring is filled. */
export function Ring({
  value,
  max,
  size = 72,
  stroke = 8,
  color,
  children,
  label,
}: {
  value: number;
  max: number;
  size?: number;
  stroke?: number;
  color: string;
  children?: ReactNode;
  label?: string;
}) {
  const { c } = useTheme();
  const r = (size - stroke) / 2;
  const circumference = 2 * Math.PI * r;
  // The ring sweeps from empty to its value when it appears and when the value changes.
  const pct = useTween(max > 0 ? Math.min(1, Math.max(0, value / max)) : 0, 1100);
  return (
    <View style={{ width: size, height: size }} accessibilityLabel={label} accessible={Boolean(label)}>
      <Svg width={size} height={size}>
        <Circle cx={size / 2} cy={size / 2} r={r} stroke={c.track} strokeWidth={stroke} fill="none" />
        <Circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          stroke={color}
          strokeWidth={stroke}
          fill="none"
          strokeLinecap="round"
          strokeDasharray={`${circumference} ${circumference}`}
          strokeDashoffset={circumference * (1 - pct)}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
        />
      </Svg>
      <View style={[StyleSheet.absoluteFill, styles.center]}>{children}</View>
    </View>
  );
}

/** Small ring with a value inside and a caption underneath (macros, activity). */
export function MiniRing({
  value,
  max,
  color,
  title,
  unit,
}: {
  value: number;
  max: number;
  color: string;
  title: string;
  unit: string;
}) {
  const { c } = useTheme();
  const shown = useTween(value, 1100);
  return (
    <View style={styles.mini}>
      <Ring value={value} max={max} size={64} stroke={7} color={color} label={`${title}: ${value} of ${max} ${unit}`}>
        <Text style={{ color: c.text, fontWeight: '700', fontSize: font.small }}>{Math.round(shown)}</Text>
      </Ring>
      <Text style={{ color: c.text, fontSize: font.small, fontWeight: '600', marginTop: 6 }}>{title}</Text>
      <Text style={{ color: c.textMuted, fontSize: font.caption }}>
        of {Math.round(max)} {unit}
      </Text>
    </View>
  );
}

/** Vertical bar chart drawn with Views, with an optional dashed target line. */
export function BarChart({
  labels,
  values,
  target,
  color,
  unit,
  highlightLast = true,
  titles,
  details,
}: {
  labels: string[];
  values: number[];
  target?: number;
  color: string;
  unit: string;
  highlightLast?: boolean;
  /** Full name of each bar's day, e.g. "Thursday, 26 November", shown when it is selected. */
  titles?: string[];
  /** Extra line for each bar, e.g. what was done or eaten that day. */
  details?: string[];
}) {
  const { c } = useTheme();
  // Point at (mouse) or tap (phone) a bar to see that day's numbers.
  const [sel, setSel] = useState<number | null>(null);
  // Bars grow up from the baseline; the key restarts the animation when the range changes.
  const grow = useTween(1, 800, 150);
  if (values.every((v) => v === 0)) {
    return (
      <View style={[styles.empty, { backgroundColor: c.surfaceAlt }]}>
        <Text style={{ color: c.textMuted, fontSize: font.small }}>No data yet. Log entries and your chart appears here.</Text>
      </View>
    );
  }
  const max = Math.max(target ?? 0, ...values, 1) * 1.15;
  const height = 130;
  const step = Math.max(1, Math.ceil(labels.length / 7));
  const many = labels.length > 10;
  const fmt = (v: number) => (Number.isInteger(v) ? v.toLocaleString() : v.toFixed(1));
  const nothing = unit === 'h' ? 'No sleep logged' : unit === 'kcal' ? 'No confirmed meals' : 'No exercise logged';
  const diff = (v: number) => {
    if (!target || !v) return '';
    const d = Math.round((v - target) * 10) / 10;
    return d === 0 ? '  ·  on target' : `  ·  ${d > 0 ? '+' : '−'}${fmt(Math.abs(d))} vs target`;
  };
  return (
    <View>
      <View style={[styles.readout, { backgroundColor: sel !== null ? color + '1F' : c.surfaceAlt }]} accessibilityLiveRegion="polite">
        {sel !== null ? (
          <>
            <Text style={[styles.readoutDay, { color: c.textMuted }]} numberOfLines={1}>
              {titles?.[sel] ?? labels[sel]}
            </Text>
            <Text style={[styles.readoutValue, { color: c.text }]} numberOfLines={1}>
              {values[sel] ? `${fmt(values[sel])} ${unit}` : nothing}
              <Text style={{ color: c.textMuted, fontWeight: '600' }}>{diff(values[sel])}</Text>
            </Text>
            {details?.[sel] ? (
              <Text style={[styles.readoutDay, { color: c.textMuted, fontWeight: '400' }]} numberOfLines={2}>
                {details[sel]}
              </Text>
            ) : null}
          </>
        ) : (
          <Text style={[styles.readoutHint, { color: c.textMuted }]}>Point at or tap a bar to see that day.</Text>
        )}
      </View>
      <View style={[styles.chart, { height }]}>
        {target ? (
          <View pointerEvents="none" style={[styles.target, { bottom: (target / max) * height, borderColor: c.textMuted }]}>
            <Text style={[styles.targetLabel, { color: c.textMuted, backgroundColor: c.surface }]}>
              {target} {unit}
            </Text>
          </View>
        ) : null}
        {values.map((v, i) => {
          const isLast = highlightLast && i === values.length - 1;
          const opacity = sel === i ? 1 : sel !== null ? 0.3 : isLast ? 1 : 0.55;
          return (
            <Pressable
              key={labels[i]}
              style={styles.col}
              accessibilityRole="button"
              accessibilityLabel={`${titles?.[i] ?? labels[i]}: ${v ? `${fmt(v)} ${unit}` : nothing}`}
              onHoverIn={() => setSel(i)}
              onHoverOut={() => setSel((a) => (a === i ? null : a))}
              onPress={() => setSel((a) => (a === i ? null : i))}
            >
              <View
                style={{
                  height: Math.max(v > 0 ? 4 : 0, (v / max) * height * grow),
                  backgroundColor: color,
                  opacity,
                  borderRadius: many ? 3 : radius.sm,
                }}
              />
            </Pressable>
          );
        })}
      </View>
      <View style={styles.labels}>
        {labels.map((l, i) => (
          <Text key={l} style={[styles.label, { color: sel === i ? c.text : c.textMuted, fontWeight: sel === i ? '800' : '400' }]}>
            {i % step === 0 || sel === i ? l : ''}
          </Text>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  center: { alignItems: 'center', justifyContent: 'center' },
  empty: { height: 80, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16 },
  mini: { alignItems: 'center', flex: 1 },
  chart: { flexDirection: 'row', alignItems: 'flex-end', gap: 4, position: 'relative' },
  // Full-height columns so the whole column (not just the bar) reacts to the pointer.
  col: { flex: 1, height: '100%', justifyContent: 'flex-end' },
  // Fixed height so the bars don't move when the readout changes.
  readout: { height: 70, borderRadius: radius.md, paddingHorizontal: 10, paddingVertical: 6, marginBottom: 10, justifyContent: 'center' },
  readoutDay: { fontSize: font.caption, fontWeight: '700' },
  readoutValue: { fontSize: font.body, fontWeight: '800' },
  readoutHint: { fontSize: font.caption, textAlign: 'center' },
  target: { position: 'absolute', left: 0, right: 0, height: 0, borderTopWidth: 1, borderStyle: 'dashed', zIndex: 1 },
  targetLabel: { position: 'absolute', right: 0, top: -9, fontSize: 10, paddingHorizontal: 4 },
  labels: { flexDirection: 'row', gap: 4, marginTop: 6 },
  label: { flex: 1, fontSize: 10, textAlign: 'center' },
});
