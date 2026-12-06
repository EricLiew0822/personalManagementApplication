// Small calculations used by the dashboard: calories burned, macro targets,
// logging streak and the greeting.

import type { ExerciseLog, Goals, HealthData, Intensity } from '../types/healthTypes';
import { addDays } from './dates';

/** Rough kcal burned per minute by intensity, for an average adult. */
const KCAL_PER_MIN: Record<Intensity, number> = { easy: 4, moderate: 7, hard: 10 };

/** Estimated calories burned by the given workouts. A rough guide only. */
export function estimateBurn(exercises: Pick<ExerciseLog, 'durationMin' | 'intensity'>[]): number {
  return Math.round(exercises.reduce((sum, e) => sum + Math.max(0, e.durationMin) * KCAL_PER_MIN[e.intensity], 0));
}

export interface MacroTargets {
  proteinG: number;
  carbsG: number;
  fatG: number;
}

/**
 * Daily macro targets. Protein comes from the user's goal; fat is 30% of the
 * calorie target; carbohydrates fill the rest (4 kcal/g protein and carbs, 9 kcal/g fat).
 */
export function macroTargets(goals: Pick<Goals, 'dailyKcal' | 'dailyProteinG'>): MacroTargets {
  const fatG = Math.round((goals.dailyKcal * 0.3) / 9);
  const carbsKcal = Math.max(0, goals.dailyKcal - goals.dailyProteinG * 4 - fatG * 9);
  return { proteinG: goals.dailyProteinG, carbsG: Math.round(carbsKcal / 4), fatG };
}

/** Days in a row, up to today, with at least one log. If today has none yet, the streak runs to yesterday. */
export function loggingStreak(data: Pick<HealthData, 'exercises' | 'meals' | 'sleep'>, today: string): number {
  const days = new Set<string>();
  data.exercises.forEach((e) => days.add(e.date));
  data.meals.forEach((m) => days.add(m.date));
  data.sleep.forEach((s) => days.add(s.date));
  let day = days.has(today) ? today : addDays(today, -1);
  let streak = 0;
  while (days.has(day)) {
    streak += 1;
    day = addDays(day, -1);
  }
  return streak;
}

export function greeting(hour: number): string {
  if (hour < 12) return 'Good morning';
  if (hour < 18) return 'Good afternoon';
  return 'Good evening';
}

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "Monday, 23 Nov" from YYYY-MM-DD. */
export function longDate(dateKey: string): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  return `${DAYS[date.getDay()]}, ${d} ${MONTHS[m - 1]}`;
}

/** "Mon" from YYYY-MM-DD. */
export function shortDay(dateKey: string): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  return DAYS[new Date(y, m - 1, d).getDay()].slice(0, 3);
}
