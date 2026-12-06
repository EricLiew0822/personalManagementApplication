// Body-weight trend: what changed, how fast, and how far to the target.
// Pure functions so they can be unit tested.

import type { Goals, WeightLog } from '../types/healthTypes';
import { addDays, lastNDays } from './dates';

export interface WeightTrend {
  /** Most recent weight, or null if none logged. */
  latest: number | null;
  /** First weight inside the window. */
  start: number | null;
  /** latest − start (negative = lost weight). */
  change: number;
  /** Average change per week over the window. */
  perWeek: number;
  /** One value per day of the window (oldest first); null = not logged that day. */
  points: (number | null)[];
  days: string[];
  /** kg left to the target (positive = still to lose, negative = still to gain), or null with no target. */
  toTarget: number | null;
}

const round1 = (n: number) => Math.round(n * 10) / 10;

export function weightTrend(weights: WeightLog[], today: string, goals: Pick<Goals, 'targetWeightKg'>, windowDays = 30): WeightTrend {
  const days = lastNDays(today, windowDays);
  const byDay = new Map(weights.map((w) => [w.date, w.kg]));
  const points = days.map((d) => byDay.get(d) ?? null);
  const logged = days.map((d, i) => ({ d, kg: points[i] })).filter((x): x is { d: string; kg: number } => x.kg !== null);

  // Latest overall (may be older than the window).
  const newest = [...weights].sort((a, b) => b.date.localeCompare(a.date))[0];
  const latest = newest ? newest.kg : null;
  const start = logged.length ? logged[0].kg : latest;
  const change = latest !== null && start !== null ? round1(latest - start) : 0;

  let perWeek = 0;
  if (logged.length >= 2) {
    const first = logged[0];
    const last = logged[logged.length - 1];
    const spanDays = Math.max(1, daysBetween(first.d, last.d));
    perWeek = round1(((last.kg - first.kg) / spanDays) * 7);
  }
  const target = goals.targetWeightKg && goals.targetWeightKg > 0 ? goals.targetWeightKg : null;
  const toTarget = target !== null && latest !== null ? round1(latest - target) : null;
  return { latest, start, change, perWeek, points, days, toTarget };
}

function daysBetween(a: string, b: string): number {
  let n = 0;
  let d = a;
  while (d < b && n < 400) {
    d = addDays(d, 1);
    n++;
  }
  return n;
}

/** One-line, plain-language summary used on Progress and by the coaches. */
export function weightSummary(t: WeightTrend, goalType: Goals['goalType']): string {
  if (t.latest === null) return 'No weight logged yet. Log it once or twice a week, at the same time of day.';
  const parts = [`Latest ${t.latest} kg.`];
  if (t.start !== null && t.change !== 0) parts.push(`${t.change > 0 ? 'Up' : 'Down'} ${Math.abs(t.change)} kg in the last 30 days (${t.perWeek > 0 ? '+' : ''}${t.perWeek} kg a week).`);
  else if (t.start !== null) parts.push('No change in the last 30 days.');
  if (t.toTarget !== null) {
    if (Math.abs(t.toTarget) < 0.3) parts.push('You are at your target weight!');
    else parts.push(`${Math.abs(t.toTarget)} kg to ${t.toTarget > 0 ? 'lose' : 'gain'} to reach your target.`);
  }
  // A safe pace is roughly 0.25–1 kg a week.
  if (goalType === 'lose_weight' && t.perWeek < -1) parts.push('That is faster than 1 kg a week; eat a little more so you keep muscle.');
  if (goalType === 'build_muscle' && t.perWeek > 0.5) parts.push('That is more than 0.5 kg a week; much of it may be fat, so trim calories slightly.');
  return parts.join(' ');
}
