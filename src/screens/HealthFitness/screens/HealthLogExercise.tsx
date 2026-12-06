import { useState } from 'react';
import { useRoute, type RouteProp } from '@react-navigation/native';
import { Image, Pressable, ScrollView, Text, View } from 'react-native';
import { thumbnailUrl, videosForActivity } from '../engines/videos';
import { useCloseScreen, useHealthNavigation } from '../hooks/healthNavigation';
import type { HealthParamList } from '../types/healthNavigation';
import { Button, Card, Chip, CountUp, Field, Icon, Notice, Row, Screen, Stepper, type IconName } from '../components/HealthUI';
import { font, radius, space, useStyles, useTheme, type Theme } from '../hooks/healthTheme';
import { useHealth } from '../hooks/HealthProvider';
import { useToast } from '../components/HealthToast';
import { PressableScale } from '../components/HealthMotion';
import { newId } from '../engines/dates';
import { estimateBurn } from '../engines/insights';
import type { Intensity } from '../types/healthTypes';

const TYPES: { name: string; icon: IconName }[] = [
  { name: 'Running', icon: 'speedometer' },
  { name: 'Walking', icon: 'walk' },
  { name: 'Cycling', icon: 'bicycle' },
  { name: 'Weights', icon: 'barbell' },
  { name: 'Swimming', icon: 'water' },
  { name: 'HIIT', icon: 'flash' },
  { name: 'Yoga', icon: 'body' },
  { name: 'Sport', icon: 'football' },
];

const RPE_TEXT: Record<number, string> = {
  1: 'Very easy, like a gentle stroll',
  2: 'Easy, could do this all day',
  3: 'Light, breathing easily',
  4: 'Moderate, still easy to talk',
  5: 'Steady, comfortable but working',
  6: 'Somewhat hard, short sentences only',
  7: 'Hard, a real effort',
  8: 'Very hard, few words at a time',
  9: 'Extremely hard, nearly all-out',
  10: 'Maximal effort',
};

export default function LogExercise() {
  const navigation = useHealthNavigation();
  const closeScreen = useCloseScreen();
  const route = useRoute<RouteProp<HealthParamList, 'HealthLogExercise'>>();
  const { store, today } = useHealth();
  const toast = useToast();
  const { c } = useTheme();
  const s = useStyles(styles);
  // A video can open this form pre-filled (type, minutes, intensity, note).
  const p = route.params ?? {};
  const startIntensity: Intensity = p.intensity === 'easy' || p.intensity === 'hard' ? p.intensity : 'moderate';
  const [type, setType] = useState(TYPES.some((t) => t.name === p.type) ? p.type! : 'Running');
  const [duration, setDuration] = useState(Number(p.duration) > 0 ? Math.round(Number(p.duration)) : 30);
  const [intensity, setIntensity] = useState<Intensity>(startIntensity);
  const [rpe, setRpe] = useState(startIntensity === 'easy' ? 3 : startIntensity === 'hard' ? 8 : 6);
  const [note, setNote] = useState(p.note ?? '');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const rpeColor = (n: number) => (n <= 3 ? c.high : n <= 6 ? c.moderate : c.low);
  const burn = estimateBurn([{ durationMin: duration, intensity }]);

  const save = async () => {
    if (!(duration > 0 && duration <= 600)) return setError('Enter a duration between 1 and 600 minutes.');
    if (!(rpe >= 1 && rpe <= 10)) return setError('Effort (RPE) must be from 1 to 10.');
    setSaving(true);
    try {
      await store.addExercise({
        id: newId(),
        date: today,
        type,
        durationMin: Math.round(duration),
        intensity,
        rpe: Math.round(rpe),
        note: note.trim() || undefined,
        createdAt: Date.now(),
      });
      toast(`${type} saved · about ${burn} kcal burned`, 'flame');
      closeScreen();
    } catch (e) {
      setError((e as Error).message);
      setSaving(false);
    }
  };

  const intensities: { value: Intensity; label: string; icon: IconName; color: string }[] = [
    { value: 'easy', label: 'Easy', icon: 'walk', color: c.carbs },
    { value: 'moderate', label: 'Moderate', icon: 'pulse', color: c.moderate },
    { value: 'hard', label: 'Hard', icon: 'flash', color: c.low },
  ];

  const guides = videosForActivity(type);

  return (
    <Screen>
      <Text style={s.label}>Activity</Text>
      <View style={s.grid}>
        {TYPES.map((t) => {
          const active = t.name === type;
          return (
            <PressableScale
              key={t.name}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              onPress={() => setType(t.name)}
              haptic
              scaleTo={0.9}
              outerStyle={s.activityOuter}
              style={[s.activity, active && s.activityActive]}
            >
              <Icon name={t.icon} size={24} color={active ? c.onPrimary : c.primary} />
              <Text style={[s.activityText, active && { color: c.onPrimary }]}>{t.name}</Text>
            </PressableScale>
          );
        })}
      </View>

      {/* Video guides for the chosen activity */}
      {guides.length ? (
        <View style={{ gap: 6 }}>
          <Row gap={6}>
            <Icon name="play-circle" size={16} color={c.primary} />
            <Text style={s.label}>Video guides for {type.toLowerCase()}</Text>
          </Row>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.sm }}>
            {guides.map((v) => (
              <Pressable
                key={v.id}
                accessibilityRole="button"
                accessibilityLabel={`Watch ${v.title}, ${v.minutes} minutes`}
                onPress={() => navigation.navigate('HealthVideo', { id: v.id })}
                style={s.guide}
              >
                <View>
                  <Image source={{ uri: thumbnailUrl(v) }} style={s.guideThumb} accessibilityIgnoresInvertColors />
                  <View style={s.guidePlay}>
                    <Icon name="play" size={14} color="#fff" />
                  </View>
                </View>
                <Text style={s.guideTitle} numberOfLines={2}>
                  {v.title}
                </Text>
                <Text style={s.guideMeta} numberOfLines={1}>
                  {v.minutes} min · {v.kind ? 'technique guide' : v.intensity}
                </Text>
              </Pressable>
            ))}
          </ScrollView>
        </View>
      ) : null}

      <Stepper label="Duration" value={duration} onChange={setDuration} step={5} min={5} max={300} unit="min" />
      <Row gap={6} style={{ flexWrap: 'wrap' }}>
        {[15, 30, 45, 60, 90].map((m) => (
          <Chip key={m} label={`${m} min`} selected={duration === m} onPress={() => setDuration(m)} />
        ))}
      </Row>

      <Text style={s.label}>Intensity</Text>
      <Row gap={space.sm}>
        {intensities.map((i) => {
          const active = i.value === intensity;
          return (
            <Pressable
              key={i.value}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              onPress={() => setIntensity(i.value)}
              style={[s.intensity, active && { borderColor: i.color, backgroundColor: i.color + '1F' }]}
            >
              <Icon name={i.icon} size={22} color={i.color} />
              <Text style={[s.intensityText, active && { color: c.text, fontWeight: '800' }]}>{i.label}</Text>
            </Pressable>
          );
        })}
      </Row>

      <Card title="HOW HARD DID IT FEEL?" icon="pulse">
        <View style={s.rpeRow}>
          {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => {
            const active = n === rpe;
            return (
              <Pressable
                key={n}
                accessibilityRole="button"
                accessibilityLabel={`Effort ${n}: ${RPE_TEXT[n]}`}
                accessibilityState={{ selected: active }}
                onPress={() => setRpe(n)}
                style={[s.rpe, { borderColor: rpeColor(n) }, active && { backgroundColor: rpeColor(n) }]}
              >
                <Text style={[s.rpeText, active && { color: '#fff' }]}>{n}</Text>
              </Pressable>
            );
          })}
        </View>
        <Text style={[s.rpeDesc, { color: rpeColor(rpe) }]}>
          {rpe}/10 · {RPE_TEXT[rpe]}
        </Text>
        <Text style={s.hint}>Your effort rating helps the coach judge how recovered you are tomorrow.</Text>
      </Card>

      <Field label="Notes (optional)" placeholder="e.g. legs still sore from Monday" value={note} onChangeText={setNote} multiline />

      <View style={s.burn}>
        <Icon name="flame" size={18} color={c.calories} />
        <Text style={s.burnText}>
          About <CountUp value={burn} style={{ fontWeight: '800', color: c.text }} /> kcal burned (rough estimate)
        </Text>
      </View>

      {error ? <Notice level="warning">{error}</Notice> : null}
      <Button label={saving ? 'Saving…' : 'Save workout'} icon="checkmark-circle" onPress={save} disabled={saving} />
    </Screen>
  );
}

const styles = ({ c }: Theme) => ({
  label: { fontSize: font.small, fontWeight: '600' as const, color: c.textMuted, marginTop: 4 },
  grid: { flexDirection: 'row' as const, flexWrap: 'wrap' as const, gap: 8 },
  guide: { width: 150, gap: 3 },
  guideThumb: { width: 150, aspectRatio: 16 / 9, borderRadius: radius.md, backgroundColor: c.surfaceAlt },
  guidePlay: {
    position: 'absolute' as const,
    left: 6,
    bottom: 6,
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: 'rgba(0,0,0,0.6)',
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  },
  guideTitle: { color: c.text, fontSize: font.caption, fontWeight: '700' as const },
  guideMeta: { color: c.textMuted, fontSize: 10 },
  activityOuter: { width: '23%' as const, flexGrow: 1 },
  activity: {
    alignItems: 'center' as const,
    gap: 4,
    paddingVertical: 12,
    borderRadius: radius.md,
    backgroundColor: c.surface,
    borderWidth: 1,
    borderColor: c.border,
  },
  activityActive: { backgroundColor: c.primary, borderColor: c.primary },
  activityText: { fontSize: font.caption, fontWeight: '700' as const, color: c.text },
  intensity: {
    flex: 1,
    alignItems: 'center' as const,
    gap: 4,
    paddingVertical: 12,
    borderRadius: radius.md,
    borderWidth: 2,
    borderColor: c.border,
    backgroundColor: c.surface,
  },
  intensityText: { fontSize: font.small, color: c.textMuted, fontWeight: '600' as const },
  rpeRow: { flexDirection: 'row' as const, gap: 4 },
  rpe: { flex: 1, aspectRatio: 1, maxHeight: 40, borderRadius: radius.sm, borderWidth: 1.5, alignItems: 'center' as const, justifyContent: 'center' as const },
  rpeText: { fontWeight: '800' as const, color: c.text, fontSize: font.small },
  rpeDesc: { fontWeight: '700' as const, fontSize: font.body },
  hint: { color: c.textMuted, fontSize: font.small },
  burn: { flexDirection: 'row' as const, alignItems: 'center' as const, gap: 6, backgroundColor: c.surfaceAlt, padding: space.md, borderRadius: radius.md },
  burnText: { color: c.textMuted, fontSize: font.small + 1, flex: 1 },
});
