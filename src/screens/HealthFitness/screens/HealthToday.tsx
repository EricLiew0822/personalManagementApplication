import { PhotoCard } from '../components/HealthPhotoCard';
import { photos, workoutPhotos } from '../hooks/healthPhotos';
import { useState } from 'react';
import { ActivityIndicator, Image, Pressable, Text, View } from 'react-native';
import { thumbnailUrl, videoForPlan } from '../engines/videos';
import { SafeAreaView } from 'react-native-safe-area-context';
import { MiniRing, Ring } from '../components/HealthCharts';
import { FadeIn, PressableScale, Pulse } from '../components/HealthMotion';
import { Badge, Bar, Button, Card, CountUp, Icon, IconBadge, Notice, Row, Screen, type IconName } from '../components/HealthUI';
import { font, radius, space, useStyles, useTheme, type Theme } from '../hooks/healthTheme';
import { useHealth } from '../hooks/HealthProvider';
import ModuleSwitcher from '../../../components/ModuleSwitcher';
import HealthMoreMenu from '../components/HealthMoreMenu';
import { estimateBurn, greeting, longDate, loggingStreak, macroTargets, shortDay } from '../engines/insights';
import { addDays, timestamp } from '../engines/dates';
import type { Feeling } from '../types/healthTypes';
import { useToast } from '../components/HealthToast';
import { useHealthNavigation } from '../hooks/healthNavigation';
import { useAppPreferences } from '../../../provider/AppPreferencesProvider';

const INTENSITY_ICON: Record<string, IconName> = { hard: 'flash', moderate: 'pulse', easy: 'walk', rest: 'moon' };

const FEELINGS: { value: Feeling; label: string; icon: IconName }[] = [
  { value: 'too_hard', label: 'Too hard', icon: 'sad-outline' },
  { value: 'just_right', label: 'Just right', icon: 'happy-outline' },
  { value: 'too_easy', label: 'Too easy', icon: 'rocket-outline' },
];

/** A short, encouraging line that reacts to the user's day. */
function motivation(score: number, streak: number, confirmedMeals: number, trained: boolean): string {
  if (trained) return 'Workout done. Refuel and recover well tonight.';
  if (streak >= 3) return `${streak} days in a row. Keep the streak alive!`;
  if (score >= 75) return 'You are well recovered. A great day to push a little.';
  if (score < 45) return 'Your body needs recovery today. Go easy on yourself.';
  if (confirmedMeals === 0) return 'Start by logging your first meal or last night’s sleep.';
  return 'Small, steady steps add up. You have got this.';
}

export default function TodayScreen() {
  const navigation = useHealthNavigation();
  const { ready, error, data, today, store, recommendation: rec } = useHealth();
  const { kgToDisplay, weightUnit, tr } = useAppPreferences();
  const toast = useToast();
  const { c } = useTheme();
  const s = useStyles(styles);
  const [showWhy, setShowWhy] = useState(false);

  if (!ready) {
    return (
      <Screen scroll={false}>
        {error ? <Notice level="warning">{error}</Notice> : <ActivityIndicator color={c.primary} style={{ marginTop: 80 }} />}
      </Screen>
    );
  }

  const r = rec.readiness;
  const t = rec.nutrition.totals;
  const g = data.goals;
  const levelColor = { low: c.low, moderate: c.moderate, high: c.high }[r.level];
  const todaysExercise = data.exercises.filter((e) => e.date === today);
  const lastNight = data.sleep.find((x) => x.date === today);
  const burned = estimateBurn(todaysExercise);
  const remaining = g.dailyKcal - t.kcal + burned;
  const macros = macroTargets(g);
  const streak = loggingStreak(data, today);
  const minutes = todaysExercise.reduce((a, e) => a + e.durationMin, 0);
  const isRest = rec.workout.intensity === 'rest';
  const workoutBg = isRest ? c.heroSleep : rec.workout.intensity === 'easy' ? c.heroEasy : c.heroPrimary;
  const workoutGradient = [workoutBg, isRest ? c.heroSleepEnd : rec.workout.intensity === 'easy' ? c.heroEasyEnd : c.heroPrimaryEnd] as const;
  const video = videoForPlan(g.goalType, rec.workout.intensity);
  const latestKg = [...data.weights].sort((a, b) => b.date.localeCompare(a.date))[0]?.kg ?? null;
  // Most recent workout in the 3 days before today (the check-in asks about it).
  const lastSession = data.exercises
    .filter((e) => e.date < today && e.date >= addDays(today, -3))
    .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt)[0];
  const todaysFeeling = data.feedback.find((f) => f.date === today)?.feeling;
  const answer = (feeling: Feeling) => {
    store
      .saveFeedback({ id: today, date: today, feeling, createdAt: timestamp() })
      .then(() => toast(feeling === 'too_hard' ? 'Got it · today is a bit easier' : feeling === 'too_easy' ? 'Got it · today steps up if you are recovered' : 'Great · plan stays on track', 'chatbubble-ellipses'))
      .catch((e: Error) => toast(`Could not save: ${e.message}`, 'warning'));
  };

  return (
    <SafeAreaView edges={['top']} style={s.safe}>
      <Screen>
        {error ? <Notice level="warning">{error}</Notice> : null}

        {/* Header */}
        <FadeIn index={0}>
          <PhotoCard source={photos.heroToday} height={200} accessibilityLabel="Runner on a city waterfront path">
            {/* Consistent module switcher chip (replaces the old "‹ Home" back pill) */}
            <ModuleSwitcher
              current="health"
              variant="overlay"
              style={{ position: 'absolute', top: space.md, left: space.md }}
            />
            {/* Consistent "•••" menu (same on every module) */}
            <HealthMoreMenu
              section="HealthToday"
              variant="overlay"
              style={{ position: 'absolute', top: space.md, right: space.md }}
            />
            <View style={s.streak} accessibilityLabel={`${streak} day logging streak`}>
              <Pulse active={streak > 0}>
                <Icon name="flame" size={18} color={streak > 0 ? '#FFB547' : '#fff'} />
              </Pulse>
              <Text style={s.streakText}>{streak} day streak</Text>
            </View>
            <Text style={s.date}>{longDate(today).toUpperCase()}</Text>
            <Text style={s.hello}>{greeting(new Date().getHours())}</Text>
            <Text style={s.motivation}>{motivation(r.score, streak, t.confirmedMeals, todaysExercise.length > 0)}</Text>
          </PhotoCard>
        </FadeIn>

        {/* Readiness hero */}
        <FadeIn index={1}>
          <Card>
            <Row gap={space.lg}>
              <Ring value={r.score} max={100} size={112} stroke={12} color={levelColor} label={`Readiness ${r.score} out of 100`}>
                <CountUp value={r.score} style={[s.ringNumber, { color: levelColor }]} />
                <Text style={s.ringCaption}>READINESS</Text>
              </Ring>
              <View style={{ flex: 1, gap: 8 }}>
                <Badge label={`${r.level.toUpperCase()} READINESS`} color={levelColor} />
                <View style={{ gap: 4 }}>
                  <Row style={{ justifyContent: 'space-between' }}>
                    <Text style={s.metricLabel}>Sleep</Text>
                    <CountUp value={r.sleepScore} style={s.metricValue} />
                  </Row>
                  <Bar value={r.sleepScore} max={100} color={c.sleep} height={6} />
                </View>
                <View style={{ gap: 4 }}>
                  <Row style={{ justifyContent: 'space-between' }}>
                    <Text style={s.metricLabel}>Recovery</Text>
                    <CountUp value={r.loadScore} style={s.metricValue} />
                  </Row>
                  <Bar value={r.loadScore} max={100} color={c.exercise} height={6} />
                </View>
              </View>
            </Row>
            <Pressable accessibilityRole="button" onPress={() => setShowWhy((v) => !v)} style={s.why}>
              <Text style={s.whyText}>{showWhy ? 'Hide details' : 'Why this score?'}</Text>
              <Icon name={showWhy ? 'chevron-back' : 'chevron-forward'} size={14} color={c.primary} />
            </Pressable>
            {showWhy
              ? r.reasons.map((reason, i) => (
                  <FadeIn key={reason} index={i}>
                    <Row gap={6} style={{ alignItems: 'flex-start' }}>
                      <Text style={{ color: c.textMuted }}>•</Text>
                      <Text style={[s.reason, { flex: 1 }]}>{reason}</Text>
                    </Row>
                  </FadeIn>
                ))
              : null}
            {!r.hasSleepData ? (
              <Button label="Log last night's sleep" icon="moon" variant="secondary" small onPress={() => navigation.navigate('HealthLogSleep')} />
            ) : null}
          </Card>
        </FadeIn>

        {/* How did the last workout feel? The answer changes today's plan. */}
        {lastSession ? (
          <FadeIn index={2}>
            <Card title="QUICK CHECK-IN" icon="chatbubble-ellipses">
              <Text style={s.checkQ}>
                How did your {lastSession.type.toLowerCase()} on {lastSession.date === addDays(today, -1) ? 'yesterday' : shortDay(lastSession.date)} feel?
              </Text>
              <Row gap={6}>
                {FEELINGS.map((f) => {
                  const active = todaysFeeling === f.value;
                  const color = f.value === 'too_hard' ? c.low : f.value === 'just_right' ? c.high : c.info;
                  return (
                    <Pressable
                      key={f.value}
                      accessibilityRole="button"
                      accessibilityState={{ selected: active }}
                      accessibilityLabel={`It felt ${f.label}`}
                      onPress={() => answer(f.value)}
                      style={[s.feel, active && { borderColor: color, backgroundColor: color + '22' }]}
                    >
                      <Icon name={f.icon} size={20} color={color} />
                      <Text style={[s.feelText, active && { color }]}>{f.label}</Text>
                    </Pressable>
                  );
                })}
              </Row>
              <Text style={s.checkHint}>
                {!todaysFeeling
                  ? todaysExercise.length
                    ? 'You already trained today. Your answer is saved for the coach and your badges.'
                    : 'Your answer adjusts today\'s workout.'
                  : todaysExercise.length
                    ? 'Thanks! Saved. Tap another answer to change it.'
                    : 'Thanks! Today\'s workout below has been adjusted. Tap another answer to change it.'}
              </Text>
            </Card>
          </FadeIn>
        ) : null}

        {/* Today's workout */}
        <FadeIn index={2}>
          <PressableScale
            accessibilityRole="button"
            accessibilityLabel={`Today's workout: ${rec.workout.title}. ${isRest ? 'Ask coach' : 'Log workout'}`}
            haptic
            scaleTo={0.98}
            onPress={() =>
              isRest
                ? navigation.navigate('HealthFitness', { screen: 'HealthCoach' })
                : navigation.navigate('HealthLogExercise')
            }
            style={s.workoutWrap}
          >
            <PhotoCard source={workoutPhotos[rec.workout.intensity]} height={230} strength="strong">
              <View style={[s.intensityTag, { backgroundColor: workoutGradient[0] }]}>
                <Text style={s.intensityTagText}>{rec.workout.intensity.toUpperCase()}</Text>
              </View>
              <Row style={{ justifyContent: 'space-between' }}>
                <Text style={s.workoutKicker}>TODAY&apos;S WORKOUT</Text>
                <View style={s.workoutIcon}>
                  <Icon name={INTENSITY_ICON[rec.workout.intensity]} size={20} color="#fff" />
                </View>
              </Row>
              <Text style={s.workoutTitle}>{rec.workout.title}</Text>
              <Text style={s.workoutDetail}>{rec.workout.detail}</Text>
              {rec.feedbackNote ? (
                <Row gap={6} style={s.feedbackPill}>
                  <Icon name="chatbubble-ellipses" size={14} color="#fff" />
                  <Text style={s.feedbackText}>{rec.feedbackNote}</Text>
                </Row>
              ) : null}
              <View style={s.weekTrack}>
                <View style={[s.weekFill, { width: `${Math.min(100, (rec.workoutsThisWeek / Math.max(1, g.workoutsPerWeek)) * 100)}%` }]} />
              </View>
              <Row style={{ justifyContent: 'space-between' }}>
                <Text style={s.workoutMeta}>
                  {rec.workoutsThisWeek}/{g.workoutsPerWeek} workouts this week
                </Text>
                <Row gap={4}>
                  <Text style={s.workoutCta}>{isRest ? 'Ask coach' : 'Log workout'}</Text>
                  <Icon name="chevron-forward" size={16} color="#fff" />
                </Row>
              </Row>
            </PhotoCard>
          </PressableScale>
        </FadeIn>

        {/* Guided video that matches today's plan */}
        <FadeIn index={2}>
          <Card
            title={isRest ? 'GUIDED STRETCH' : 'FOLLOW ALONG'}
            icon="play-circle"
            right={<Text style={s.link} onPress={() => navigation.navigate('HealthWorkouts')}>All videos</Text>}
          >
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Play ${video.title}, ${video.minutes} minutes`}
              onPress={() => navigation.navigate('HealthVideo', { id: video.id })}
              style={s.videoRow}
            >
              <View>
                <Image source={{ uri: thumbnailUrl(video) }} style={s.videoThumb} accessibilityIgnoresInvertColors />
                <View style={s.videoPlay}>
                  <Icon name="play" size={18} color="#fff" />
                </View>
              </View>
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={s.videoTitle} numberOfLines={2}>
                  {video.title}
                </Text>
                <Text style={s.videoMeta}>
                  {video.minutes} min · {video.intensity} · {video.channel}
                </Text>
              </View>
              <Icon name="chevron-forward" size={18} color={c.textMuted} />
            </Pressable>
          </Card>
        </FadeIn>

        {/* Calories remaining equation */}
        <FadeIn index={3}>
          <Card
            title="CALORIES"
            icon="flame"
            right={
              <Text
                style={s.link}
                onPress={() => navigation.navigate('HealthFitness', { screen: 'HealthDiary' })}
              >
                Diary
              </Text>
            }
          >
            <Row style={{ justifyContent: 'space-between' }}>
              <Equation value={g.dailyKcal} label="Goal" />
              <Text style={s.op}>−</Text>
              <Equation value={t.kcal} label="Food" />
              <Text style={s.op}>+</Text>
              <Equation value={burned} label="Exercise" />
              <Text style={s.op}>=</Text>
              <Equation value={remaining} label={remaining >= 0 ? 'Remaining' : 'Over'} strong color={remaining >= 0 ? c.primary : c.danger} />
            </Row>
            <Bar value={t.kcal} max={g.dailyKcal + burned} color={c.calories} />
            <Row style={{ justifyContent: 'space-around', marginTop: space.sm }}>
              <MiniRing value={t.proteinG} max={macros.proteinG} color={c.protein} title="Protein" unit="g" />
              <MiniRing value={t.carbsG} max={macros.carbsG} color={c.carbs} title="Carbs" unit="g" />
              <MiniRing value={t.fatG} max={macros.fatG} color={c.fat} title="Fat" unit="g" />
            </Row>
            {t.unconfirmedMeals ? <Text style={s.reason}>{t.unconfirmedMeals} meal(s) waiting to be confirmed are not counted.</Text> : null}
          </Card>
        </FadeIn>

        {/* Plan check */}
        {rec.flags.length ? (
          <FadeIn index={4} style={{ gap: space.sm }}>
            {rec.flags.map((f) => (
              <Notice key={f.message} level={f.level}>
                {f.message}
              </Notice>
            ))}
          </FadeIn>
        ) : null}

        {/* Quick log tiles */}
        <FadeIn index={5}>
          <Row gap={space.sm}>
            <Tile icon="barbell" color={c.exercise} value={minutes ? `${minutes} min` : '—'} label={tr("Exercise")} onPress={() => navigation.navigate('HealthLogExercise')} />
            <Tile
              icon="restaurant"
              color={c.calories}
              value={`${t.confirmedMeals}`}
              label={tr(t.confirmedMeals === 1 ? 'Meal' : 'Meals')}
              onPress={() => navigation.navigate('HealthLogMeal')}
            />
            <Tile icon="moon" color={c.sleep} value={lastNight ? `${lastNight.hours} h` : '—'} label={tr("Sleep")} onPress={() => navigation.navigate('HealthLogSleep')} />
            <Tile icon="scale" color={c.info} value={latestKg !== null ? `${kgToDisplay(latestKg)}` : '—'} label={tr(`Weight ${weightUnit}`)} onPress={() => navigation.navigate('HealthLogWeight')} />
          </Row>
        </FadeIn>
      </Screen>
    </SafeAreaView>
  );
}

function Equation({ value, label, strong, color }: { value: number; label: string; strong?: boolean; color?: string }) {
  const s = useStyles(styles);
  return (
    <View style={{ alignItems: 'center', minWidth: 52 }}>
      <CountUp value={Math.abs(Math.round(value))} style={[s.eqValue, strong && { fontSize: font.title }, color ? { color } : null]} />
      <Text style={s.eqLabel}>{label}</Text>
    </View>
  );
}

function Tile({ icon, color, value, label, onPress }: { icon: IconName; color: string; value: string; label: string; onPress: () => void }) {
  const s = useStyles(styles);
  return (
    <PressableScale accessibilityRole="button" accessibilityLabel={`${label}: ${value}. Add`} onPress={onPress} haptic scaleTo={0.94} outerStyle={{ flex: 1 }} style={s.tile}>
      <Row style={{ justifyContent: 'space-between' }}>
        <IconBadge name={icon} color={color} size={32} />
        <Icon name="add-circle" size={22} color={color} />
      </Row>
      <Text style={s.tileValue}>{value}</Text>
      <Text style={s.tileLabel}>{label}</Text>
    </PressableScale>
  );
}

const styles = ({ c }: Theme) => ({
  safe: { flex: 1, backgroundColor: c.bg },
  // Header text sits on a dark photo overlay, so it is white.
  date: { color: 'rgba(255,255,255,0.85)', fontSize: font.caption, fontWeight: '800' as const, letterSpacing: 1 },
  hello: { color: '#fff', fontSize: 30, fontWeight: '800' as const, letterSpacing: -0.6 },
  motivation: { color: 'rgba(255,255,255,0.95)', fontSize: font.small + 1, fontWeight: '600' as const },
  streak: {
    position: 'absolute' as const,
    top: space.md,
    right: space.md + 44, // leaves room for the "•••" button
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: 5,
    backgroundColor: 'rgba(0,0,0,0.45)',
    borderColor: 'rgba(255,255,255,0.25)',
    borderWidth: 1,
    borderRadius: radius.pill,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  streakText: { color: '#fff', fontWeight: '800' as const, fontSize: font.small },
  intensityTag: { position: 'absolute' as const, top: space.md, left: space.md, borderRadius: radius.pill, paddingHorizontal: 10, paddingVertical: 4 },
  intensityTagText: { color: '#fff', fontWeight: '800' as const, fontSize: 11, letterSpacing: 1 },
  ringNumber: { fontSize: 34, fontWeight: '800' as const, letterSpacing: -1 },
  ringCaption: { fontSize: 9, fontWeight: '800' as const, color: c.textMuted, letterSpacing: 1 },
  metricLabel: { color: c.textMuted, fontSize: font.small },
  metricValue: { color: c.text, fontSize: font.small, fontWeight: '700' as const },
  why: { flexDirection: 'row' as const, alignItems: 'center' as const, gap: 2, alignSelf: 'flex-start' as const },
  whyText: { color: c.primary, fontWeight: '700' as const, fontSize: font.small },
  reason: { color: c.textMuted, fontSize: font.small, lineHeight: 19 },
  workoutWrap: { borderRadius: radius.lg, overflow: 'hidden' as const },
  feedbackPill: { backgroundColor: 'rgba(255,255,255,0.18)', borderRadius: radius.md, paddingHorizontal: 10, paddingVertical: 6, alignItems: 'flex-start' as const },
  feedbackText: { color: '#fff', fontSize: font.small, fontWeight: '600' as const, flex: 1 },
  checkQ: { color: c.text, fontSize: font.body, fontWeight: '700' as const },
  checkHint: { color: c.textMuted, fontSize: font.caption },
  feel: {
    flex: 1,
    alignItems: 'center' as const,
    gap: 4,
    paddingVertical: 10,
    borderRadius: radius.md,
    borderWidth: 2,
    borderColor: c.border,
    backgroundColor: c.surface,
  },
  feelText: { color: c.text, fontSize: font.small, fontWeight: '700' as const },
  videoRow: { flexDirection: 'row' as const, alignItems: 'center' as const, gap: space.md },
  videoThumb: { width: 120, aspectRatio: 16 / 9, borderRadius: radius.md, backgroundColor: c.surfaceAlt },
  videoPlay: {
    position: 'absolute' as const,
    top: '50%' as const,
    left: '50%' as const,
    marginTop: -16,
    marginLeft: -16,
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: 'rgba(0,0,0,0.6)',
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  },
  videoTitle: { color: c.text, fontSize: font.body, fontWeight: '700' as const },
  videoMeta: { color: c.textMuted, fontSize: font.small },
  workoutKicker: { color: 'rgba(255,255,255,0.85)', fontSize: 11, fontWeight: '800' as const, letterSpacing: 1 },
  workoutIcon: { width: 34, height: 34, borderRadius: 17, backgroundColor: 'rgba(255,255,255,0.22)', alignItems: 'center' as const, justifyContent: 'center' as const },
  workoutTitle: { color: '#fff', fontSize: 24, fontWeight: '800' as const, letterSpacing: -0.4 },
  workoutDetail: { color: 'rgba(255,255,255,0.95)', fontSize: font.body, lineHeight: 21 },
  weekTrack: { height: 6, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.25)', overflow: 'hidden' as const, marginTop: 6 },
  weekFill: { height: 6, borderRadius: 3, backgroundColor: '#fff' },
  workoutMeta: { color: 'rgba(255,255,255,0.9)', fontSize: font.small },
  workoutCta: { color: '#fff', fontWeight: '800' as const, fontSize: font.small },
  link: { color: c.primary, fontWeight: '700' as const, fontSize: font.small },
  op: { color: c.textMuted, fontSize: font.bodyLg, fontWeight: '700' as const },
  eqValue: { color: c.text, fontSize: font.bodyLg, fontWeight: '800' as const },
  eqLabel: { color: c.textMuted, fontSize: 11, marginTop: 2 },
  tile: { flex: 1, backgroundColor: c.surface, borderColor: c.border, borderWidth: 1, borderRadius: radius.lg, padding: space.md, gap: 4 },
  tileValue: { color: c.text, fontSize: font.title, fontWeight: '800' as const, marginTop: 6 },
  tileLabel: { color: c.textMuted, fontSize: font.small },
});
