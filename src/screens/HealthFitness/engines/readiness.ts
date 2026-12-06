// Daily readiness indicator (Assignment 1, Expected Innovation, problem 2).
// Combines last night's logged sleep with recent training load so the coach
// can raise or lower the intensity of the next workout.

import type { ExerciseLog, Goals, Intensity, SleepLog } from '../types/healthTypes';
import { addDays, lastNDays } from './dates';

export type ReadinessLevel = 'low' | 'moderate' | 'high';

export interface Readiness {
  /** 0–100. */
  score: number;
  level: ReadinessLevel;
  sleepScore: number; // 0–100
  loadScore: number; // 0–100, higher = more recovered
  hardSessionsLast3Days: number;
  /** Ratio of the last 3 days' load to the 14-day daily average (1 = normal). */
  loadRatio: number | null;
  recommendedIntensity: Intensity | 'rest';
  reasons: string[];
  /** False when there is not enough data to judge (no sleep logged). */
  hasSleepData: boolean;
}

/** Training load of one session = minutes × RPE (session-RPE method). */
export function sessionLoad(e: Pick<ExerciseLog, 'durationMin' | 'rpe'>): number {
  return Math.max(0, e.durationMin) * Math.min(10, Math.max(1, e.rpe));
}

function clamp(n: number, lo = 0, hi = 100): number {
  return Math.min(hi, Math.max(lo, n));
}

export function computeSleepScore(sleep: SleepLog | undefined, targetHours: number): number {
  if (!sleep) return 60; // neutral when nothing logged
  const durationPart = clamp((sleep.hours / targetHours) * 100);
  const qualityPart = ((sleep.quality - 1) / 4) * 100;
  return Math.round(durationPart * 0.7 + qualityPart * 0.3);
}

export function computeReadiness(
  today: string,
  exercises: ExerciseLog[],
  sleep: SleepLog[],
  goals: Goals,
): Readiness {
  const reasons: string[] = [];

  // Sleep: the night that ended this morning.
  const lastNight = sleep.find((s) => s.date === today);
  const sleepScore = computeSleepScore(lastNight, goals.sleepHours);
  if (!lastNight) {
    reasons.push('No sleep logged for last night, so sleep is treated as average.');
  } else if (lastNight.hours < goals.sleepHours - 1.5) {
    reasons.push(`You slept ${lastNight.hours} h, well under your ${goals.sleepHours} h target.`);
  } else if (lastNight.hours >= goals.sleepHours) {
    reasons.push(`You met your sleep target (${lastNight.hours} h).`);
  }

  // Training load: last 3 days (acute) vs 14-day daily average (chronic).
  const acuteDays = new Set(lastNDays(addDays(today, -1), 3));
  const chronicDays = new Set(lastNDays(addDays(today, -1), 14));
  let acute = 0;
  let chronic = 0;
  let earlier = 0; // load from days 4–14, i.e. the user's "usual" level
  let hard = 0;
  for (const e of exercises) {
    const load = sessionLoad(e);
    if (chronicDays.has(e.date)) chronic += load;
    if (acuteDays.has(e.date)) {
      acute += load;
      if (e.intensity === 'hard' || e.rpe >= 8) hard += 1;
    } else if (chronicDays.has(e.date)) {
      earlier += load;
    }
  }
  const acuteDaily = acute / 3;
  const chronicDaily = chronic / 14;
  // Only compare with the usual level when there is earlier training to compare with;
  // otherwise a new user's first sessions would always look like a sudden jump.
  const loadRatio = earlier > 0 && chronicDaily > 0 ? acuteDaily / chronicDaily : null;

  let loadScore = 100;
  loadScore -= hard * 25; // each recent hard session costs recovery
  if (loadRatio !== null && loadRatio > 1.3) {
    loadScore -= Math.round((loadRatio - 1.3) * 60);
    reasons.push('Your training in the last 3 days is well above your usual level.');
  }
  loadScore = clamp(loadScore);
  if (hard >= 2) reasons.push(`${hard} hard sessions in the last 3 days.`);
  if (hard === 0 && acute === 0) reasons.push('No training in the last 3 days, so you are well rested.');

  const score = Math.round(sleepScore * 0.5 + loadScore * 0.5);
  const level: ReadinessLevel = score >= 70 ? 'high' : score >= 45 ? 'moderate' : 'low';
  let recommendedIntensity: Readiness['recommendedIntensity'] =
    score >= 75 ? 'hard' : score >= 55 ? 'moderate' : score >= 35 ? 'easy' : 'rest';
  // Without last night's sleep the score is a guess, so do not suggest a hard session.
  if (!lastNight && recommendedIntensity === 'hard') {
    recommendedIntensity = 'moderate';
    reasons.push('Log last night\'s sleep to unlock a hard session.');
  }

  return {
    score,
    level,
    sleepScore,
    loadScore,
    hardSessionsLast3Days: hard,
    loadRatio: loadRatio === null ? null : Math.round(loadRatio * 100) / 100,
    recommendedIntensity,
    reasons,
    hasSleepData: Boolean(lastNight),
  };
}
