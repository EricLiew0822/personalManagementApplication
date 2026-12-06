// Plain-text weekly summary that the user can share (WhatsApp, Telegram...).
// Pure function so it can be unit tested.

import type { HealthData } from '../types/healthTypes';
import { lastNDays } from './dates';
import { dayTotals } from './nutrition';
import { loggingStreak } from './insights';
import { weightTrend } from './weight';
import { badges } from './achievements';

export function weeklySummary(data: HealthData, today: string): string {
  const g = data.goals;
  const days = lastNDays(today, 7);
  const week = new Set(days);
  const ex = data.exercises.filter((e) => week.has(e.date));
  const minutes = ex.reduce((a, e) => a + e.durationMin, 0);
  const sleep = data.sleep.filter((s) => week.has(s.date));
  const avgSleep = sleep.length ? sleep.reduce((a, s) => a + s.hours, 0) / sleep.length : 0;
  const eaten = days.slice(0, -1).map((d) => dayTotals(data.meals, d)).filter((t) => t.kcal > 0);
  const avgKcal = eaten.length ? eaten.reduce((a, t) => a + t.kcal, 0) / eaten.length : 0;
  const avgProtein = eaten.length ? eaten.reduce((a, t) => a + t.proteinG, 0) / eaten.length : 0;
  const types = [...new Set(ex.map((e) => e.type))];
  const trend = weightTrend(data.weights, today, g, 7);
  const earned = badges(data, today).filter((b) => b.earned);
  const tick = (ok: boolean) => (ok ? '✅' : '▫️');

  const lines = [
    `💪 My health week (${days[0]} to ${today})`,
    '',
    `${tick(ex.length >= g.workoutsPerWeek)} Workouts: ${ex.length} of ${g.workoutsPerWeek} (${minutes} min${types.length ? `: ${types.join(', ')}` : ''})`,
    `${tick(avgSleep >= g.sleepHours - 0.5)} Sleep: ${avgSleep ? `${avgSleep.toFixed(1)} h a night` : 'not logged'} (target ${g.sleepHours} h)`,
    `${tick(avgKcal > 0 && Math.abs(avgKcal - g.dailyKcal) <= g.dailyKcal * 0.1)} Food: ${avgKcal ? `${Math.round(avgKcal)} kcal a day` : 'not logged'} (target ${g.dailyKcal})`,
    `${tick(avgProtein >= g.dailyProteinG * 0.9)} Protein: ${avgProtein ? `${Math.round(avgProtein)} g a day` : 'not logged'} (target ${g.dailyProteinG} g)`,
  ];
  if (trend.latest !== null) {
    lines.push(`⚖️ Weight: ${trend.latest} kg${trend.change ? ` (${trend.change > 0 ? '+' : ''}${trend.change} kg this week)` : ''}`);
  }
  const streak = loggingStreak(data, today);
  if (streak) lines.push(`🔥 ${streak}-day logging streak`);
  if (earned.length) lines.push(`🏅 Badges: ${earned.map((b) => b.title).join(', ')}`);
  lines.push('', 'Tracked with the Health & Fitness module (Group 6).');
  return lines.join('\n');
}
