// Badges that reward healthy habits (not just hard training). Each badge
// reports how close the user is, so locked badges show progress like "3/7".
// Pure functions so they can be unit tested.

import type { HealthData } from '../types/healthTypes';
import { lastNDays } from './dates';
import { dayTotals } from './nutrition';
import { loggingStreak } from './insights';
import { weightTrend } from './weight';

export interface Badge {
  id: string;
  title: string;
  detail: string;
  /** Ionicons name. */
  icon: string;
  current: number;
  target: number;
  earned: boolean;
}

type Def = { id: string; title: string; detail: string; icon: string; target: number; count: (d: HealthData, today: string) => number };

const DEFS: Def[] = [
  { id: 'first_workout', title: 'First step', detail: 'Log your first workout', icon: 'footsteps', target: 1, count: (d) => d.exercises.length },
  { id: 'workouts_10', title: 'Ten strong', detail: 'Log 10 workouts', icon: 'barbell', target: 10, count: (d) => d.exercises.length },
  {
    id: 'week_goal',
    title: 'Weekly goal',
    detail: 'Hit your workouts-per-week goal in the last 7 days',
    icon: 'trophy',
    target: 1,
    count: (d, today) => {
      const week = new Set(lastNDays(today, 7));
      return d.exercises.filter((e) => week.has(e.date)).length >= d.goals.workoutsPerWeek ? 1 : 0;
    },
  },
  { id: 'streak_3', title: 'On a roll', detail: 'Log something 3 days in a row', icon: 'flame', target: 3, count: (d, today) => loggingStreak(d, today) },
  { id: 'streak_7', title: 'Week streak', detail: 'Log something 7 days in a row', icon: 'flame', target: 7, count: (d, today) => loggingStreak(d, today) },
  {
    id: 'sleep_5',
    title: 'Well rested',
    detail: 'Sleep close to your target on 5 of the last 7 nights',
    icon: 'moon',
    target: 5,
    count: (d, today) => {
      const week = new Set(lastNDays(today, 7));
      return d.sleep.filter((s) => week.has(s.date) && s.hours >= d.goals.sleepHours - 0.5).length;
    },
  },
  {
    id: 'protein_5',
    title: 'Protein pro',
    detail: 'Reach your protein goal on 5 of the last 7 days',
    icon: 'nutrition',
    target: 5,
    count: (d, today) => lastNDays(today, 7).filter((day) => dayTotals(d.meals, day).proteinG >= d.goals.dailyProteinG * 0.9).length,
  },
  { id: 'meals_20', title: 'Honest logger', detail: 'Confirm 20 meals', icon: 'checkmark-done', target: 20, count: (d) => d.meals.filter((m) => m.confirmed).length },
  {
    id: 'variety_3',
    title: 'All-rounder',
    detail: 'Do 3 different kinds of activity in the last 14 days',
    icon: 'shuffle',
    target: 3,
    count: (d, today) => {
      const days = new Set(lastNDays(today, 14));
      return new Set(d.exercises.filter((e) => days.has(e.date)).map((e) => e.type)).size;
    },
  },
  { id: 'listener', title: 'Listen to your body', detail: 'Tell the app how 3 workouts felt', icon: 'chatbubble-ellipses', target: 3, count: (d) => d.feedback.length },
  { id: 'first_weight', title: 'On the scale', detail: 'Log your weight', icon: 'scale', target: 1, count: (d) => d.weights.length },
  {
    id: 'weight_1kg',
    title: 'Moving the needle',
    detail: 'Move 1 kg towards your target weight in 30 days',
    icon: 'trending-down',
    target: 1,
    count: (d, today) => {
      const target = d.goals.targetWeightKg;
      if (!target) return 0;
      const t = weightTrend(d.weights, today, d.goals);
      if (t.start === null || t.latest === null) return 0;
      const moved = target < t.start ? t.start - t.latest : t.latest - t.start;
      return Math.max(0, Math.min(1, Math.round(moved * 10) / 10));
    },
  },
];

export function badges(data: HealthData, today: string): Badge[] {
  return DEFS.map(({ count, ...b }) => {
    const current = Math.min(b.target, count(data, today));
    return { ...b, current, earned: current >= b.target };
  });
}
