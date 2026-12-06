import { PhotoCard } from '../components/HealthPhotoCard';
import { photos } from '../hooks/healthPhotos';
import { useState } from 'react';
import { useToast } from '../components/HealthToast';
import { Pulse } from '../components/HealthMotion';
import { Pressable, Text, View } from 'react-native';
import { useCloseScreen } from '../hooks/healthNavigation';
import { Button, CountUp, Field, Icon, Notice, Row, Screen, Segmented, type IconName } from '../components/HealthUI';
import { font, radius, space, useStyles, useTheme, type Theme } from '../hooks/healthTheme';
import { useHealth } from '../hooks/HealthProvider';
import { addDays, timestamp } from '../engines/dates';

/** Hours between two "HH:MM" times, crossing midnight if needed. */
function hoursBetween(bed: string, wake: string): number {
  const parse = (t: string) => {
    const m = /^(\d{1,2}):(\d{2})$/.exec(t.trim());
    if (!m) return NaN;
    const h = Number(m[1]);
    const min = Number(m[2]);
    return h < 24 && min < 60 ? h * 60 + min : NaN;
  };
  const b = parse(bed);
  const w = parse(wake);
  if (Number.isNaN(b) || Number.isNaN(w)) return NaN;
  const diff = (w - b + 24 * 60) % (24 * 60);
  return Math.round((diff / 60) * 10) / 10;
}

const QUALITY: { value: number; label: string; icon: IconName }[] = [
  { value: 1, label: 'Very poor', icon: 'sad-outline' },
  { value: 2, label: 'Poor', icon: 'sad-outline' },
  { value: 3, label: 'OK', icon: 'ellipse-outline' },
  { value: 4, label: 'Good', icon: 'happy-outline' },
  { value: 5, label: 'Great', icon: 'happy-outline' },
];

export default function LogSleep() {
  const { store, today, data } = useHealth();
  const closeScreen = useCloseScreen();
  const toast = useToast();
  const { c } = useTheme();
  const s = useStyles(styles);
  const [night, setNight] = useState<'today' | 'yesterday'>('today');
  const date = night === 'today' ? today : addDays(today, -1);
  const existing = data.sleep.find((x) => x.date === date);

  const [bed, setBed] = useState('23:30');
  const [wake, setWake] = useState('07:00');
  const [quality, setQuality] = useState(existing?.quality ?? 3);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const hours = hoursBetween(bed, wake);
  const target = data.goals.sleepHours;
  const valid = hours > 0 && hours <= 16;

  const save = async () => {
    if (!valid) return setError('Enter bed and wake times as HH:MM, e.g. 23:30 and 07:00.');
    setSaving(true);
    try {
      await store.saveSleep({ id: date, date, hours, quality: Math.round(quality), createdAt: timestamp() });
      toast(hours >= target ? `${hours} h of sleep · target met!` : `${hours} h of sleep saved`, 'moon');
      closeScreen();
    } catch (e) {
      setError((e as Error).message);
      setSaving(false);
    }
  };

  const qColor = (n: number) => (n <= 2 ? c.low : n === 3 ? c.moderate : c.high);

  return (
    <Screen>
      <Segmented
        options={[
          { value: 'today', label: 'Last night' },
          { value: 'yesterday', label: 'Night before' },
        ]}
        value={night}
        onChange={setNight}
      />
      {existing ? <Notice level="info">Already logged {existing.hours} h for this night. Saving will replace it.</Notice> : null}

      <PhotoCard source={photos.sleep} height={220} accessibilityLabel="Night sky full of stars" style={{ alignItems: 'stretch' }}>
        <View style={s.heroInner}>
        <Pulse>
          <Icon name="moon" size={28} color="#fff" />
        </Pulse>
        {valid ? <CountUp value={hours} decimals={1} style={s.heroHours} /> : <Text style={s.heroHours}>–</Text>}
        <Text style={s.heroUnit}>hours of sleep</Text>
        {valid ? (
          <Text style={s.heroNote}>
            {hours >= target ? `Target of ${target} h met` : `${Math.round((target - hours) * 10) / 10} h under your ${target} h target`}
          </Text>
        ) : (
          <Text style={s.heroNote}>Check the times</Text>
        )}
        </View>
      </PhotoCard>

      <Row gap={space.md} style={{ alignItems: 'flex-start' }}>
        <View style={{ flex: 1 }}>
          <Field label="Went to bed" value={bed} onChangeText={setBed} placeholder="23:30" />
        </View>
        <View style={{ flex: 1 }}>
          <Field label="Woke up" value={wake} onChangeText={setWake} placeholder="07:00" />
        </View>
      </Row>
      <Text style={s.hint}>Use 24-hour time, e.g. 23:30 and 07:00.</Text>

      <Text style={s.label}>How well did you sleep?</Text>
      <Row gap={6}>
        {QUALITY.map((q) => {
          const active = q.value === quality;
          const col = qColor(q.value);
          return (
            <Pressable
              key={q.value}
              accessibilityRole="button"
              accessibilityLabel={`Quality ${q.value}: ${q.label}`}
              accessibilityState={{ selected: active }}
              onPress={() => setQuality(q.value)}
              style={[s.quality, active && { borderColor: col, backgroundColor: col + '1F' }]}
            >
              <Icon name={q.icon} size={22} color={col} />
              <Text style={[s.qualityNum, active && { color: col }]}>{q.value}</Text>
              <Text style={s.qualityLabel}>{q.label}</Text>
            </Pressable>
          );
        })}
      </Row>

      {error ? <Notice level="warning">{error}</Notice> : null}
      <Button label={saving ? 'Saving…' : 'Save sleep'} icon="checkmark-circle" onPress={save} disabled={saving} />
    </Screen>
  );
}

const styles = ({ c }: Theme) => ({
  heroInner: { alignItems: 'center' as const, gap: 2, paddingVertical: space.sm },
  heroHours: { color: '#fff', fontSize: 56, fontWeight: '800' as const, letterSpacing: -1 },
  heroUnit: { color: 'rgba(255,255,255,0.9)', fontSize: font.body, fontWeight: '600' as const },
  heroNote: { color: 'rgba(255,255,255,0.85)', fontSize: font.small, marginTop: 6 },
  label: { fontSize: font.small, fontWeight: '600' as const, color: c.textMuted, marginTop: 4 },
  hint: { color: c.textMuted, fontSize: font.caption },
  quality: {
    flex: 1,
    alignItems: 'center' as const,
    gap: 2,
    paddingVertical: 10,
    borderRadius: radius.md,
    borderWidth: 2,
    borderColor: c.border,
    backgroundColor: c.surface,
  },
  qualityNum: { color: c.text, fontWeight: '800' as const, fontSize: font.body },
  qualityLabel: { color: c.textMuted, fontSize: 10, textAlign: 'center' as const },
});
