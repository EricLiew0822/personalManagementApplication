import { useState } from 'react';
import { Platform, Share, Text, View } from 'react-native';
import { badges } from '../engines/achievements';
import { weeklySummary } from '../engines/summary';
import { BarChart, LineChart, Ring } from '../components/HealthCharts';
import { weightSummary, weightTrend } from '../engines/weight';
import { Button, Card, CountUp, Icon, IconBadge, Row, Screen, Segmented, type IconName } from '../components/HealthUI';
import { FadeIn } from '../components/HealthMotion';
import { useHealthNavigation } from '../hooks/healthNavigation';
import { font, radius, space, useStyles, useTheme, type Theme } from '../hooks/healthTheme';
import { useHealth } from '../hooks/HealthProvider';
import { lastNDays, shortLabel } from '../engines/dates';
import { loggingStreak, longDate, shortDay } from '../engines/insights';
import { dayTotals } from '../engines/nutrition';
import { useAppPreferences } from '../../../provider/AppPreferencesProvider';

function average(values: number[]): number {
  const logged = values.filter((v) => v > 0);
  return logged.length ? logged.reduce((a, b) => a + b, 0) / logged.length : 0;
}

export default function ProgressScreen() {
  const navigation = useHealthNavigation();
  const { data, today } = useHealth();
  const { kgToDisplay, weightUnit } = useAppPreferences();
  const { c } = useTheme();
  const s = useStyles(styles);
  const [range, setRange] = useState<'7' | '30'>('7');
  const days = lastNDays(today, Number(range));
  const labels = range === '7' ? days.map(shortDay) : days.map(shortLabel);
  const g = data.goals;

  const minutes = days.map((d) => data.exercises.filter((e) => e.date === d).reduce((a, e) => a + e.durationMin, 0));
  const sessions = days.reduce((n, d) => n + data.exercises.filter((e) => e.date === d).length, 0);
  const kcal = days.map((d) => dayTotals(data.meals, d).kcal);
  const protein = days.map((d) => dayTotals(data.meals, d).proteinG);
  const sleep = days.map((d) => data.sleep.find((x) => x.date === d)?.hours ?? 0);

  const trend30 = weightTrend(data.weights, today, g, 30);
  const allBadges = badges(data, today);
  const earnedCount = allBadges.filter((b) => b.earned).length;
  const summary = weeklySummary(data, today);
  const [shareNote, setShareNote] = useState('');
  const share = async () => {
    setShareNote('');
    try {
      if (Platform.OS === 'web') {
        const nav = globalThis.navigator as Navigator | undefined;
        if (nav?.share) await nav.share({ text: summary });
        else if (nav?.clipboard) {
          await nav.clipboard.writeText(summary);
          setShareNote('Copied. Paste it into WhatsApp or any chat.');
        } else setShareNote('Select the text above and copy it.');
      } else {
        await Share.share({ message: summary });
      }
    } catch {
      setShareNote('Sharing was cancelled.');
    }
  };

  // Shown when the user points at or taps a bar.
  const titles = days.map((d) => (d === today ? `Today · ${longDate(d)}` : longDate(d)));
  const exerciseDetails = days.map((d) =>
    data.exercises
      .filter((e) => e.date === d)
      .map((e) => `${e.type} ${e.durationMin} min (${e.intensity})`)
      .join(' · '),
  );
  const mealDetails = days.map((d) => {
    const t = dayTotals(data.meals, d);
    if (!t.confirmedMeals) return t.unconfirmedMeals ? `${t.unconfirmedMeals} meal(s) still to confirm` : '';
    const extra = t.unconfirmedMeals ? ` · ${t.unconfirmedMeals} to confirm` : '';
    return `Protein ${Math.round(t.proteinG)} g · Carbs ${Math.round(t.carbsG)} g · Fat ${Math.round(t.fatG)} g · ${t.confirmedMeals} item(s)${extra}`;
  });
  const sleepDetails = days.map((d) => {
    const x = data.sleep.find((s) => s.date === d);
    return x ? `Quality ${x.quality}/5` : '';
  });

  const workoutTarget = Math.round(g.workoutsPerWeek * (Number(range) / 7));
  // Today is not over yet, so its partial intake is left out of the food averages.
  const avgKcal = average(kcal.slice(0, -1));
  const avgProtein = average(protein.slice(0, -1));
  const avgSleep = average(sleep);
  const totalMin = minutes.reduce((a, b) => a + b, 0);

  const checks: { ok: boolean; icon: IconName; color: string; title: string; detail: string }[] = [
    { ok: sessions >= workoutTarget, icon: 'barbell', color: c.exercise, title: 'Workouts', detail: `${sessions} of ${workoutTarget} planned` },
    { ok: avgSleep >= g.sleepHours - 0.5, icon: 'moon', color: c.sleep, title: 'Sleep', detail: `${avgSleep ? avgSleep.toFixed(1) : '–'} h avg · target ${g.sleepHours} h` },
    {
      ok: avgKcal > 0 && Math.abs(avgKcal - g.dailyKcal) <= g.dailyKcal * 0.1,
      icon: 'flame',
      color: c.calories,
      title: 'Calories',
      detail: `${avgKcal ? Math.round(avgKcal) : '–'} kcal avg before today · target ${g.dailyKcal}`,
    },
    { ok: avgProtein >= g.dailyProteinG * 0.9, icon: 'nutrition', color: c.protein, title: 'Protein', detail: `${avgProtein ? Math.round(avgProtein) : '–'} g avg · target ${g.dailyProteinG} g` },
  ];
  const met = checks.filter((x) => x.ok).length;
  const verdict = met >= 3 ? 'On track' : met === 2 ? 'Partly on track' : 'Needs attention';
  const verdictColor = met >= 3 ? c.high : met === 2 ? c.moderate : c.low;
  const streak = loggingStreak(data, today);

  return (
    <Screen>
      <Segmented
        options={[
          { value: '7', label: 'Last 7 days' },
          { value: '30', label: 'Last 30 days' },
        ]}
        value={range}
        onChange={setRange}
      />

      {/* Goal score */}
      <Card>
        <Row gap={space.lg}>
          <Ring value={met} max={4} size={96} stroke={10} color={verdictColor} label={`${met} of 4 goals met`}>
            <Text style={[s.score, { color: verdictColor }]}>
              <CountUp value={met} style={[s.score, { color: verdictColor }]} />/4
            </Text>
            <Text style={s.scoreCaption}>GOALS</Text>
          </Ring>
          <View style={{ flex: 1, gap: 4 }}>
            <Text style={[s.verdict, { color: verdictColor }]}>{verdict}</Text>
            <Text style={s.muted}>Based on your {range === '7' ? 'last week' : 'last 30 days'} of logs.</Text>
            <Row gap={4}>
              <Icon name="flame" size={16} color={c.calories} />
              <Text style={s.muted}>
                <Text style={{ color: c.text, fontWeight: '800' }}>{streak}</Text> day logging streak
              </Text>
            </Row>
          </View>
        </Row>
        {checks.map((x, i) => (
          <FadeIn key={`${range}-${x.title}`} index={i + 1}>
          <Row gap={10} style={s.check}>
            <IconBadge name={x.icon} color={x.color} size={30} />
            <View style={{ flex: 1 }}>
              <Text style={s.checkTitle}>{x.title}</Text>
              <Text style={s.muted}>{x.detail}</Text>
            </View>
            <Icon name={x.ok ? 'checkmark-circle' : 'ellipse-outline'} size={22} color={x.ok ? c.high : c.textMuted} />
          </Row>
          </FadeIn>
        ))}
      </Card>

      {/* Stat tiles */}
      <Row gap={space.sm}>
        <Stat value={`${totalMin}`} unit="min" label="Active" color={c.exercise} />
        <Stat value={avgSleep ? avgSleep.toFixed(1) : '–'} unit="h" label="Avg sleep" color={c.sleep} />
        <Stat value={avgKcal ? `${Math.round(avgKcal)}` : '–'} unit="kcal" label="Avg intake" color={c.calories} />
      </Row>

      <FadeIn index={2}>
        <Card title="EXERCISE · MINUTES PER DAY" icon="barbell">
          <BarChart key={`ex-${range}`} labels={labels} values={minutes} color={c.exercise} unit="min" titles={titles} details={exerciseDetails} />
        </Card>
      </FadeIn>
      <FadeIn index={3}>
        <Card title="CALORIES · CONFIRMED MEALS" icon="flame">
          <BarChart key={`kcal-${range}`} labels={labels} values={kcal} target={g.dailyKcal} color={c.calories} unit="kcal" titles={titles} details={mealDetails} />
        </Card>
      </FadeIn>
      <FadeIn index={4}>
        <Card title="SLEEP · HOURS PER NIGHT" icon="moon">
          <BarChart key={`sleep-${range}`} labels={labels} values={sleep} target={g.sleepHours} color={c.sleep} unit="h" titles={titles} details={sleepDetails} />
        </Card>
      </FadeIn>
      <FadeIn index={5}>
        <Card
          title={`WEIGHT · ${weightUnit.toUpperCase()}`}
          icon="scale"
          right={<Text style={s.link} onPress={() => navigation.navigate('HealthLogWeight')}>Add</Text>}
        >
          <Text style={s.muted}>{weightSummary(trend30, g.goalType)}</Text>
          <LineChart
            key={`w-${range}-${weightUnit}`}
            labels={labels}
            titles={titles}
            values={(range === '7' ? trend30.points.slice(-7) : trend30.points).map((v) =>
              v !== null ? kgToDisplay(v) : null
            )}
            target={g.targetWeightKg ? kgToDisplay(g.targetWeightKg) : undefined}
            color={c.info}
            unit={weightUnit}
          />
        </Card>
      </FadeIn>

      {/* Badges */}
      <FadeIn index={6}>
        <Card title={`BADGES · ${earnedCount} OF ${allBadges.length}`} icon="ribbon">
          <View style={s.badgeGrid}>
            {allBadges.map((b) => (
              <View
                key={b.id}
                style={[s.badge, b.earned && { borderColor: c.primary, backgroundColor: c.primary + '14' }]}
                accessible
                accessibilityLabel={`${b.title}: ${b.detail}. ${b.earned ? 'Earned' : `${b.current} of ${b.target}`}`}
              >
                <View style={[s.badgeIcon, { backgroundColor: b.earned ? c.primary : c.surfaceAlt }]}>
                  <Icon name={(b.earned ? b.icon : 'lock-closed') as IconName} size={20} color={b.earned ? c.onPrimary : c.textMuted} />
                </View>
                <Text style={[s.badgeTitle, !b.earned && { color: c.textMuted }]} numberOfLines={2}>
                  {b.title}
                </Text>
                <Text style={s.badgeDetail} numberOfLines={3}>
                  {b.earned ? b.detail : `${b.current}/${b.target} · ${b.detail}`}
                </Text>
              </View>
            ))}
          </View>
        </Card>
      </FadeIn>

      {/* Weekly summary to share */}
      <FadeIn index={7}>
        <Card title="SHARE YOUR WEEK" icon="share-social">
          <Text style={s.summary}>{summary}</Text>
          <Button label="Share my week" icon="share-social" onPress={share} />
          {shareNote ? <Text style={s.muted}>{shareNote}</Text> : null}
        </Card>
      </FadeIn>
    </Screen>
  );
}

function Stat({ value, unit, label, color }: { value: string; unit: string; label: string; color: string }) {
  const s = useStyles(styles);
  return (
    <View style={s.stat}>
      <Row gap={3} style={{ alignItems: 'baseline' }}>
        {Number.isFinite(Number(value)) ? (
        <CountUp value={Number(value)} decimals={value.includes('.') ? 1 : 0} style={[s.statValue, { color }]} />
      ) : (
        <Text style={[s.statValue, { color }]}>{value}</Text>
      )}
        <Text style={s.statUnit}>{unit}</Text>
      </Row>
      <Text style={s.muted}>{label}</Text>
    </View>
  );
}

const styles = ({ c }: Theme) => ({
  score: { fontSize: 26, fontWeight: '800' as const },
  scoreCaption: { fontSize: 9, fontWeight: '800' as const, color: c.textMuted, letterSpacing: 1 },
  verdict: { fontSize: font.title, fontWeight: '800' as const },
  muted: { color: c.textMuted, fontSize: font.small },
  link: { color: c.primary, fontWeight: '700' as const, fontSize: font.small },
  badgeGrid: { flexDirection: 'row' as const, flexWrap: 'wrap' as const, gap: space.sm },
  badge: {
    width: '31%' as const,
    flexGrow: 1,
    alignItems: 'center' as const,
    gap: 4,
    padding: space.sm,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: c.border,
  },
  badgeIcon: { width: 40, height: 40, borderRadius: 20, alignItems: 'center' as const, justifyContent: 'center' as const },
  badgeTitle: { color: c.text, fontSize: font.small, fontWeight: '800' as const, textAlign: 'center' as const },
  badgeDetail: { color: c.textMuted, fontSize: 10, textAlign: 'center' as const },
  summary: { color: c.text, fontSize: font.small, lineHeight: 20, backgroundColor: c.surfaceAlt, borderRadius: radius.md, padding: space.md },
  check: { paddingTop: 10, borderTopWidth: 1, borderTopColor: c.border },
  checkTitle: { color: c.text, fontWeight: '700' as const, fontSize: font.body },
  stat: { flex: 1, backgroundColor: c.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: c.border, padding: space.md },
  statValue: { fontSize: font.title, fontWeight: '800' as const },
  statUnit: { color: c.textMuted, fontSize: font.caption },
});
