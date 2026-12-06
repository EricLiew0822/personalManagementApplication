// Builds the daily recommendation from one combined record of exercise,
// diet and sleep. The rule-based plan works offline; the AI coach receives
// the same summary so its advice stays grounded in the user's confirmed data.

import type { Feeling, Goals, HealthData, Intensity } from '../types/healthTypes';
import { computeReadiness, type Readiness } from './readiness';
import { checkPlan, dayTotals, type DayTotals, type PlanFlag } from './nutrition';
import { addDays, lastNDays } from './dates';

export interface WorkoutSuggestion {
  intensity: Intensity | 'rest';
  title: string;
  detail: string;
}

export interface DailyRecommendation {
  date: string;
  readiness: Readiness;
  workout: WorkoutSuggestion;
  nutrition: { totals: DayTotals; remainingKcal: number; remainingProteinG: number; tip: string };
  flags: PlanFlag[];
  workoutsThisWeek: number;
  /** Set when the user's "how did it feel" answer changed today's plan. */
  feedbackNote: string | null;
}

const DOWN: Record<Intensity | 'rest', Intensity | 'rest'> = { hard: 'moderate', moderate: 'easy', easy: 'easy', rest: 'rest' };
const UP: Record<Intensity | 'rest', Intensity | 'rest'> = { hard: 'hard', moderate: 'hard', easy: 'moderate', rest: 'rest' };

/**
 * Applies the user's answer to "How did your last workout feel?" (asked the
 * next day) to the planned intensity. Too hard → one level easier. Too easy →
 * one level harder, but never when readiness is low.
 */
export function applyFeedback(
  intensity: Intensity | 'rest',
  feeling: Feeling | undefined,
  readinessLevel: Readiness['level'],
): { intensity: Intensity | 'rest'; note: string | null } {
  if (!feeling || intensity === 'rest') return { intensity, note: null };
  if (feeling === 'too_hard') {
    const next = DOWN[intensity];
    return {
      intensity: next,
      note: next !== intensity ? `Easier today because you said your last workout felt too hard.` : 'You said your last workout felt too hard, so today stays easy.',
    };
  }
  if (feeling === 'too_easy') {
    if (readinessLevel === 'low') return { intensity, note: 'You said your last workout felt easy, but your readiness is low, so today is not harder.' };
    const next = UP[intensity];
    return { intensity: next, note: next !== intensity ? 'A little harder today because you said your last workout felt too easy.' : null };
  }
  return { intensity, note: 'You said your last workout felt just right, so the plan stays on track.' };
}

const WORKOUTS: Record<Goals['goalType'], Record<Intensity, string>> = {
  lose_weight: {
    hard: '30 min interval run or cycle (6 × 2 min hard, 2 min easy) + 15 min circuit',
    moderate: '40 min brisk walk or steady cycle + 10 min core',
    easy: '30 min walk + 10 min stretching',
  },
  build_muscle: {
    hard: 'Full-body strength: 4 × 6–8 squats, bench press, rows, overhead press',
    moderate: 'Upper/lower split: 3 × 10 at a moderate weight, stop 2–3 reps before failure',
    easy: 'Light technique session: 2 × 12 with an empty bar or bodyweight + mobility',
  },
  improve_fitness: {
    hard: '35 min tempo run or HIIT (8 × 1 min hard, 1 min easy)',
    moderate: '30–40 min steady jog, swim or cycle at a conversational pace',
    easy: '25 min easy walk or yoga',
  },
  stay_healthy: {
    hard: '30 min sport or brisk hill walk',
    moderate: '30 min walk + 15 min bodyweight strength',
    easy: '20 min walk + stretching',
  },
};

function workoutFor(goals: Goals, intensity: Intensity | 'rest', r: Readiness): WorkoutSuggestion {
  if (intensity === 'rest') {
    return {
      intensity,
      title: 'Rest and recover',
      detail: 'Your readiness is low. Take a rest day: a gentle 15 min walk and stretching at most. Aim for an early night.',
    };
  }
  const label = intensity === 'hard' ? 'Hard' : intensity === 'moderate' ? 'Moderate' : 'Easy';
  return {
    intensity,
    title: `${label} session`,
    detail: `${WORKOUTS[goals.goalType][intensity]}. Readiness ${r.score}/100.`,
  };
}

export function buildRecommendation(data: HealthData, today: string, hourOfDay: number): DailyRecommendation {
  const { goals } = data;
  const readiness = computeReadiness(today, data.exercises, data.sleep, goals);

  // Respect weekly frequency: if the week's target is already met, step down.
  const week = new Set(lastNDays(today, 7));
  const workoutsThisWeek = data.exercises.filter((e) => week.has(e.date)).length;
  let intensity = readiness.recommendedIntensity;
  if (workoutsThisWeek >= goals.workoutsPerWeek && intensity !== 'rest') {
    intensity = intensity === 'hard' ? 'moderate' : 'easy';
  }

  // The user's own feedback about their last workout nudges today's plan.
  const feeling = (data.feedback ?? []).find((f) => f.date === today)?.feeling;
  const adjusted = applyFeedback(intensity, feeling, readiness.level);
  intensity = adjusted.intensity;

  // Already trained today? Suggest recovery instead of a second session.
  const todays = data.exercises.filter((e) => e.date === today);
  const workout: WorkoutSuggestion = todays.length
    ? { intensity: 'rest', title: 'Done for today', detail: `You logged ${todays.length} session(s) today. Focus on food, water and sleep.` }
    : workoutFor(goals, intensity, readiness);

  const totals = dayTotals(data.meals, today);
  const remainingKcal = Math.max(0, goals.dailyKcal - totals.kcal);
  const remainingProteinG = Math.max(0, goals.dailyProteinG - totals.proteinG);
  let tip = `${remainingKcal} kcal and ${remainingProteinG} g protein left for today.`;
  if (workout.intensity === 'hard') tip += ' Include rice, noodles, bread or fruit before training.';
  if (remainingProteinG > 30) tip += ' Add eggs, chicken, fish, tofu or tempeh to your next meal.';

  const flags = checkPlan(workout.intensity, totals, goals, hourOfDay, todays);

  return {
    date: today,
    readiness,
    workout,
    nutrition: { totals, remainingKcal, remainingProteinG, tip },
    flags,
    workoutsThisWeek,
    feedbackNote: todays.length ? null : adjusted.note,
  };
}

/** Compact plain-text summary of the user's record, sent to the AI coach. */
export function buildCoachContext(data: HealthData, rec: DailyRecommendation): string {
  const g = data.goals;
  const lines: string[] = [];
  lines.push(`Today: ${rec.date}`);
  lines.push(
    `Goals: ${g.goalType.replace('_', ' ')}, ${g.dailyKcal} kcal/day, ${g.dailyProteinG} g protein/day, ${g.sleepHours} h sleep, ${g.workoutsPerWeek} workouts/week`,
  );
  lines.push(
    `Readiness: ${rec.readiness.score}/100 (${rec.readiness.level}); sleep score ${rec.readiness.sleepScore}, recovery-from-load score ${rec.readiness.loadScore}; hard sessions in last 3 days: ${rec.readiness.hardSessionsLast3Days}`,
  );
  if (rec.readiness.reasons.length) lines.push(`Readiness notes: ${rec.readiness.reasons.join(' ')}`);
  lines.push(`Planned workout from rules: ${rec.workout.title} - ${rec.workout.detail}`);
  if (rec.feedbackNote) lines.push(`User feedback today: ${rec.feedbackNote}`);
  const weights = [...(data.weights ?? [])].sort((a, b) => a.date.localeCompare(b.date)).slice(-8);
  if (weights.length) {
    lines.push(
      `Body weight (latest last): ${weights.map((w) => `${w.date} ${w.kg} kg`).join(', ')}${g.targetWeightKg ? `; target ${g.targetWeightKg} kg` : ''}`,
    );
  } else if (g.targetWeightKg) {
    lines.push(`Target weight ${g.targetWeightKg} kg (no weight logged yet)`);
  }
  const t = rec.nutrition.totals;
  lines.push(`Confirmed intake today: ${t.kcal} kcal, ${t.proteinG} g protein, ${t.carbsG} g carbs, ${t.fatG} g fat (${t.confirmedMeals} confirmed meals; ${t.unconfirmedMeals} unconfirmed, not counted)`);
  if (rec.flags.length) lines.push(`Plan check flags: ${rec.flags.map((f) => f.message).join(' | ')}`);

  lines.push('Last 7 days:');
  for (const d of lastNDays(addDays(rec.date, -1), 7)) {
    const ex = data.exercises.filter((e) => e.date === d);
    const sl = data.sleep.find((s) => s.date === d);
    const dt = dayTotals(data.meals, d);
    const exText = ex.length ? ex.map((e) => `${e.type} ${e.durationMin} min ${e.intensity} RPE ${e.rpe}`).join(', ') : 'no workout';
    lines.push(`- ${d}: ${exText}; sleep ${sl ? `${sl.hours} h q${sl.quality}/5` : 'not logged'}; intake ${dt.confirmedMeals ? `${dt.kcal} kcal ${dt.proteinG} g protein` : 'not logged'}`);
  }
  return lines.join('\n');
}
