import { useState } from 'react';
import { Text, View } from 'react-native';
import { Button, Card, Field, Icon, IconBadge, Notice, Row, Screen, Stepper, num, type IconName } from '../components/HealthUI';
import { font, radius, space, useStyles, useTheme, type Theme } from '../hooks/healthTheme';
import { useHealth } from '../hooks/HealthProvider';
import { macroTargets } from '../engines/insights';
import { GOAL_PRESETS, type GoalType, type Goals } from '../types/healthTypes';
import { remindersSupported, scheduleDailyReminder } from '../hooks/healthReminders';
import { demoTools, useFirebase } from '../hooks/healthConfig';
import { buildDemoWeek, isDemo } from '../engines/demo';
import { newId } from '../engines/dates';
import { useToast } from '../components/HealthToast';
import { PressableScale } from '../components/HealthMotion';
import { PhotoCard } from '../components/HealthPhotoCard';
import { goalPhotos } from '../hooks/healthPhotos';
import { useAppPreferences } from '../../../provider/AppPreferencesProvider';

const GOAL_OPTIONS: { value: GoalType; label: string; detail: string; icon: IconName }[] = [
  { value: 'lose_weight', label: 'Lose weight', detail: 'Cardio and intervals', icon: 'trending-down' },
  { value: 'build_muscle', label: 'Build muscle', detail: 'Strength training', icon: 'barbell' },
  { value: 'improve_fitness', label: 'Improve fitness', detail: 'Runs, rides, HIIT', icon: 'heart' },
  { value: 'stay_healthy', label: 'Stay healthy', detail: 'Walks and light strength', icon: 'leaf' },
];

type Message = { level: 'info' | 'warning'; text: string } | null;

export default function GoalsScreen() {
  const { data } = useHealth();
  const { units } = useAppPreferences();
  // The message lives here so it survives the form reloading after a save.
  const [message, setMessage] = useState<Message>(null);
  // Keyed by the saved goals + unit system: when they load or change, the form starts again from them.
  return <GoalsForm key={`${JSON.stringify(data.goals)}-${units}`} message={message} setMessage={setMessage} />;
}

function GoalsForm({ message, setMessage }: { message: Message; setMessage: (m: Message) => void }) {
  const { data, store } = useHealth();
  const { units, weightUnit, kgToDisplay, displayToKg, formatWeight, tr } = useAppPreferences();
  const toast = useToast();
  const { c } = useTheme();
  const s = useStyles(styles);
  const [goalType, setGoalType] = useState<GoalType>(data.goals.goalType);
  const [kcal, setKcal] = useState(String(data.goals.dailyKcal));
  const [protein, setProtein] = useState(String(data.goals.dailyProteinG));
  const [sleep, setSleep] = useState(data.goals.sleepHours);
  const [workouts, setWorkouts] = useState(data.goals.workoutsPerWeek);
  const [reminder, setReminder] = useState(data.goals.reminderTime);
  const [targetWeight, setTargetWeight] = useState(
    data.goals.targetWeightKg ? String(kgToDisplay(data.goals.targetWeightKg)) : ''
  );
  const latestKg = [...data.weights].sort((a, b) => b.date.localeCompare(a.date))[0]?.kg;
  const latestDisplay = latestKg ? kgToDisplay(latestKg) : undefined;
  const savedTargetDisplay = data.goals.targetWeightKg ? kgToDisplay(data.goals.targetWeightKg) : 0;

  const preview = macroTargets({ dailyKcal: num(kcal) || 0, dailyProteinG: num(protein) || 0 });
  const unsaved =
    goalType !== data.goals.goalType ||
    num(kcal) !== data.goals.dailyKcal ||
    num(protein) !== data.goals.dailyProteinG ||
    sleep !== data.goals.sleepHours ||
    workouts !== data.goals.workoutsPerWeek ||
    (num(targetWeight) || 0) !== savedTargetDisplay;

  // Picking a main goal fills in suggested targets; they can still be edited.
  const pickGoal = (type: GoalType) => {
    const p = GOAL_PRESETS[type];
    setGoalType(type);
    setKcal(String(p.dailyKcal));
    setProtein(String(p.dailyProteinG));
    setWorkouts(p.workoutsPerWeek);
    setSleep(p.sleepHours);
    setMessage(null);
  };

  const save = async () => {
    const g: Goals = {
      goalType,
      dailyKcal: Math.round(num(kcal)),
      dailyProteinG: Math.round(num(protein)),
      sleepHours: sleep,
      workoutsPerWeek: Math.round(workouts),
      reminderTime: reminder.trim(),
      targetWeightKg: targetWeight.trim() ? displayToKg(num(targetWeight)) : 0,
    };
    if (g.targetWeightKg && !(g.targetWeightKg >= 30 && g.targetWeightKg <= 250)) {
      return setMessage({
        level: 'warning',
        text: units === 'imperial'
          ? 'Target weight should be between 66 and 551 lb, or left empty.'
          : 'Target weight should be between 30 and 250 kg, or left empty.',
      });
    }
    if (!(g.dailyKcal >= 1000 && g.dailyKcal <= 5000)) return setMessage({ level: 'warning', text: 'Daily calories should be between 1000 and 5000.' });
    if (!(g.dailyProteinG >= 20 && g.dailyProteinG <= 300)) return setMessage({ level: 'warning', text: 'Daily protein should be between 20 and 300 g.' });
    if (!(g.sleepHours >= 5 && g.sleepHours <= 12)) return setMessage({ level: 'warning', text: 'Sleep target should be between 5 and 12 hours.' });
    if (!(g.workoutsPerWeek >= 0 && g.workoutsPerWeek <= 14)) return setMessage({ level: 'warning', text: 'Workouts per week should be between 0 and 14.' });
    try {
      let reminderText = '';
      if (g.reminderTime !== data.goals.reminderTime) reminderText = ' ' + (await scheduleDailyReminder(g.reminderTime));
      await store.saveGoals(g);
      toast('Goals saved', 'flag');
      setMessage(reminderText ? { level: 'info', text: reminderText.trim() } : null);
    } catch (e) {
      setMessage({ level: 'warning', text: (e as Error).message });
    }
  };

  return (
    <Screen>
      <Text style={s.section}>{tr("Main goal")}</Text>
      <View style={s.goalGrid}>
        {GOAL_OPTIONS.map((o) => {
          const active = o.value === goalType;
          return (
            <PressableScale
              key={o.value}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              accessibilityHint="Fills in suggested targets for this goal"
              onPress={() => pickGoal(o.value)}
              haptic
              outerStyle={s.goalOuter}
              style={[s.goal, active && { borderColor: c.primary }]}
            >
              <PhotoCard source={goalPhotos[o.value]} height={130} style={{ borderRadius: radius.lg - 3 }}>
                <View style={[s.goalIcon, active && { backgroundColor: c.heroPrimary }]}>
                  <Icon name={active ? 'checkmark' : o.icon} size={16} color="#fff" />
                </View>
                <Text style={s.goalLabel}>{tr(o.label)}</Text>
                <Text style={s.goalDetail}>{o.detail}</Text>
              </PhotoCard>
            </PressableScale>
          );
        })}
      </View>
      <Row gap={6} style={{ alignItems: 'flex-start' }}>
        <Icon name="sparkles" size={14} color={c.primary} />
        <Text style={[s.muted, { flex: 1 }]}>
          Suggested for {GOAL_OPTIONS.find((o) => o.value === goalType)?.label.toLowerCase()}: {GOAL_PRESETS[goalType].why} You can change any number below.
        </Text>
      </Row>

      <Text style={s.section}>{tr("Nutrition")}</Text>
      <Card>
        <Row gap={space.md} style={{ alignItems: 'flex-start' }}>
          <View style={{ flex: 1 }}>
            <Field label="Calories per day" suffix="kcal" keyboardType="numeric" value={kcal} onChangeText={setKcal} />
          </View>
          <View style={{ flex: 1 }}>
            <Field label="Protein per day" suffix="g" keyboardType="numeric" value={protein} onChangeText={setProtein} />
          </View>
        </Row>
        <Row gap={6} style={{ flexWrap: 'wrap' }}>
          <Text style={s.muted}>{tr("Suggested split:")}</Text>
          <MacroPill label={tr("Protein")} value={preview.proteinG} color={c.protein} />
          <MacroPill label={tr("Carbs")} value={preview.carbsG} color={c.carbs} />
          <MacroPill label={tr("Fat")} value={preview.fatG} color={c.fat} />
        </Row>
      </Card>

      <Text style={s.section}>{tr("Training and recovery")}</Text>
      <Card>
        <Stepper label="Workouts per week" value={workouts} onChange={setWorkouts} step={1} min={0} max={14} unit="workouts" />
        <Stepper label="Sleep per night" value={sleep} onChange={setSleep} step={0.5} min={5} max={12} unit="hours" />
      </Card>

      <Text style={s.section}>{tr("Body weight")}</Text>
      <Card>
        <Row gap={space.md} style={{ alignItems: 'flex-start' }}>
          <View style={{ flex: 1 }}>
            <Field label="Target weight (optional)" suffix={weightUnit} keyboardType="decimal-pad" placeholder={latestDisplay ? String(latestDisplay) : units === 'imperial' ? 'e.g. 143' : 'e.g. 65'} value={targetWeight} onChangeText={setTargetWeight} />
          </View>
          <View style={{ flex: 1, gap: 4, paddingTop: 22 }}>
            <Text style={s.muted}>Latest: {latestKg ? formatWeight(latestKg) : 'not logged yet'}</Text>
            {latestDisplay && num(targetWeight) > 0 ? (
              <Text style={s.muted}>
                {Math.abs(Math.round((latestDisplay - num(targetWeight)) * 10) / 10)} {weightUnit} to {latestDisplay > num(targetWeight) ? 'lose' : 'gain'}
              </Text>
            ) : null}
          </View>
        </Row>
        <Text style={s.muted}>
          A safe pace is about {units === 'imperial' ? '0.5–2 lb' : '0.25–1 kg'} a week. The Progress tab shows your trend against this target.
        </Text>
      </Card>

      <Text style={s.section}>{tr("Reminder")}</Text>
      <Card>
        <Row>
          <IconBadge name="notifications-outline" color={c.info} size={34} />
          <View style={{ flex: 1 }}>
            <Field label="Daily reminder time (HH:MM, empty for none)" placeholder="18:00" value={reminder} onChangeText={setReminder} />
          </View>
        </Row>
        {!remindersSupported ? <Text style={s.muted}>Reminders only work on a phone.</Text> : null}
      </Card>

      {message ? <Notice level={message.level}>{message.text}</Notice> : null}
      {unsaved ? <Text style={[s.muted, { textAlign: 'center' }]}>Targets changed. Tap Save goals to keep them.</Text> : null}
      <Button label="Save goals" icon="checkmark-circle" onPress={save} />
      <Row gap={6} style={{ justifyContent: 'center' }}>
        <Icon name={useFirebase ? 'cloud-outline' : 'information-circle'} size={14} color={c.textMuted} />
        <Text style={s.muted}>Data is stored {useFirebase ? 'in Firebase for your account' : 'on this device only (Firebase not configured)'}.</Text>
      </Row>

      {demoTools ? <DemoTools /> : null}
    </Screen>
  );
}

/** Presentation helper: fill or clear a week of sample logs. Hidden for real users. */
function DemoTools() {
  const { data, store, today } = useHealth();
  const toast = useToast();
  const { c } = useTheme();
  const s = useStyles(styles);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const demoCount = [...data.exercises, ...data.meals, ...data.sleep, ...data.weights].filter(isDemo).length;

  const run = async (work: () => Promise<string>) => {
    setBusy(true);
    setNote('');
    try {
      toast(await work(), 'sparkles');
    } catch (e) {
      setNote((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const load = () =>
    run(async () => {
      const week = buildDemoWeek(today, data.goals, data, newId());
      await Promise.all([
        ...week.exercises.map((e) => store.addExercise(e)),
        ...week.meals.map((m) => store.addMeal(m)),
        ...week.sleep.map((x) => store.saveSleep(x)),
        ...week.weights.map((w) => store.saveWeight(w)),
      ]);
      const n = week.exercises.length + week.meals.length + week.sleep.length + week.weights.length;
      return n ? `Demo week loaded · ${n} entries` : 'Every day already has entries';
    });

  const clear = () =>
    run(async () => {
      await Promise.all([
        ...data.exercises.filter(isDemo).map((e) => store.remove('exercises', e.id)),
        ...data.meals.filter(isDemo).map((m) => store.remove('meals', m.id)),
        ...data.sleep.filter(isDemo).map((x) => store.remove('sleep', x.id)),
        ...data.weights.filter(isDemo).map((w) => store.remove('weights', w.id)),
      ]);
      return 'Demo data removed';
    });

  return (
    <Card style={{ borderStyle: 'dashed', borderColor: c.border }}>
      <Row>
        <IconBadge name="sparkles" color={c.primary} size={34} />
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={s.demoTitle}>Demo data</Text>
          <Text style={s.muted}>
            Fills the past 6 days with sample meals, workouts and sleep that meet your saved goals. Days you logged yourself are not touched. Only shown in demo mode.
          </Text>
        </View>
      </Row>
      <Button label={busy ? 'Working…' : 'Load demo week'} icon="calendar" variant="secondary" onPress={load} disabled={busy} />
      {demoCount ? <Button label={`Remove demo data (${demoCount})`} icon="trash-outline" variant="ghost" onPress={clear} disabled={busy} small /> : null}
      {note ? <Notice level="warning">{note}</Notice> : null}
    </Card>
  );
}

function MacroPill({ label, value, color }: { label: string; value: number; color: string }) {
  const s = useStyles(styles);
  return (
    <View style={[s.pill, { backgroundColor: color + '1F' }]}>
      <Text style={{ color, fontWeight: '700', fontSize: font.caption }}>
        {label} {value} g
      </Text>
    </View>
  );
}

const styles = ({ c }: Theme) => ({
  section: { color: c.text, fontSize: font.bodyLg, fontWeight: '800' as const, marginTop: 4 },
  goalGrid: { flexDirection: 'row' as const, flexWrap: 'wrap' as const, gap: space.sm },
  goalOuter: { width: '48%' as const, flexGrow: 1 },
  // Selected card gets a thick green border; the photo fills the card.
  goal: { flex: 1, borderRadius: radius.lg, borderWidth: 3, borderColor: 'transparent' },
  goalIcon: {
    position: 'absolute' as const,
    top: space.sm,
    right: space.sm,
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: 'rgba(0,0,0,0.45)',
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  },
  goalLabel: { color: '#fff', fontWeight: '800' as const, fontSize: font.body },
  goalDetail: { color: 'rgba(255,255,255,0.9)', fontSize: font.small },
  muted: { color: c.textMuted, fontSize: font.small },
  demoTitle: { color: c.text, fontSize: font.body, fontWeight: '800' as const },
  pill: { borderRadius: radius.pill, paddingHorizontal: 8, paddingVertical: 3 },
});
