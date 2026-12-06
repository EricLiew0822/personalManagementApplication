// Daily nutrition totals and the workout-vs-meal plan check
// (Assignment 1, Expected Innovation, problems 1 and 3).

import type { ExerciseLog, Goals, Intensity, MealLog } from '../types/healthTypes';

export interface DayTotals {
  kcal: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  confirmedMeals: number;
  unconfirmedMeals: number;
}

/** Totals for one day. Only meals the user confirmed are counted. */
export function dayTotals(meals: MealLog[], date: string): DayTotals {
  const t: DayTotals = { kcal: 0, proteinG: 0, carbsG: 0, fatG: 0, confirmedMeals: 0, unconfirmedMeals: 0 };
  for (const m of meals) {
    if (m.date !== date) continue;
    if (!m.confirmed) {
      t.unconfirmedMeals += 1;
      continue;
    }
    t.confirmedMeals += 1;
    t.kcal += m.kcal;
    t.proteinG += m.proteinG;
    t.carbsG += m.carbsG;
    t.fatG += m.fatG;
  }
  t.kcal = Math.round(t.kcal);
  t.proteinG = Math.round(t.proteinG);
  t.carbsG = Math.round(t.carbsG);
  t.fatG = Math.round(t.fatG);
  return t;
}

export type PlanFlagLevel = 'info' | 'warning';

export interface PlanFlag {
  level: PlanFlagLevel;
  message: string;
}

/**
 * Checks the planned workout against what the user has eaten so far today.
 * `hourOfDay` lets the check expect less food early in the day.
 */
export function checkPlan(
  plannedIntensity: Intensity | 'rest',
  totals: DayTotals,
  goals: Goals,
  hourOfDay: number,
  todaysExercises: ExerciseLog[] = [],
): PlanFlag[] {
  const flags: PlanFlag[] = [];
  // Share of the day's food a user would normally have eaten by this hour (07:00–21:00).
  const expectedShare = Math.min(1, Math.max(0, (hourOfDay - 7) / 14));
  const expectedKcal = goals.dailyKcal * expectedShare;

  if (totals.unconfirmedMeals > 0) {
    flags.push({
      level: 'info',
      message: `${totals.unconfirmedMeals} meal(s) not confirmed yet. Confirm them so the coach can use them.`,
    });
  }

  const lowIntake = expectedKcal > 400 && totals.kcal < expectedKcal * 0.6;
  if (plannedIntensity === 'hard' && lowIntake) {
    flags.push({
      level: 'warning',
      message: `Hard session planned but you have eaten ${totals.kcal} kcal so far (about ${Math.round(expectedKcal)} expected by now). Eat a carb-rich meal 1–2 hours before training, or switch to a moderate session.`,
    });
  } else if (plannedIntensity === 'moderate' && lowIntake && totals.kcal < expectedKcal * 0.4) {
    flags.push({
      level: 'warning',
      message: `Your intake is low for today (${totals.kcal} kcal). Have a snack before your workout.`,
    });
  }

  const trainedHardToday = todaysExercises.some((e) => e.intensity === 'hard' || e.rpe >= 8);
  if (trainedHardToday && hourOfDay >= 18 && totals.proteinG < goals.dailyProteinG * 0.6) {
    flags.push({
      level: 'warning',
      message: `You trained hard today but protein is ${totals.proteinG} g of ${goals.dailyProteinG} g. Add a protein-rich dinner to help recovery.`,
    });
  }

  if (goals.goalType === 'lose_weight' && totals.kcal > goals.dailyKcal * 1.15) {
    flags.push({
      level: 'info',
      message: `You are ${totals.kcal - goals.dailyKcal} kcal over today's target.`,
    });
  }

  return flags;
}
