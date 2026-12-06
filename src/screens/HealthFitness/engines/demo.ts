// Demo data for presentations: fills the past week with realistic logs that
// meet the user's current goals, so every chart and goal check has something
// to show straight away. Pure functions, so the result can be unit tested.

import { addDays } from './dates';
import { FOODS } from './foods';
import type { ExerciseLog, GoalType, Goals, HealthData, Intensity, MealLog, MealSlot, SleepLog, WeightLog } from '../types/healthTypes';

/**
 * Demo records get a tiny createdAt (real ones use Date.now()), so they can be
 * found and removed later whatever id the storage gave them.
 */
const DEMO_MAX_CREATED_AT = 100_000;
export const isDemo = (r: { createdAt: number }) => r.createdAt < DEMO_MAX_CREATED_AT;

type Item = [slot: MealSlot, food: string, servings: number];

// Three everyday menus that rotate through the week (about 1,850–2,000 kcal at 1x).
const MENUS: Item[][] = [
  [
    ['breakfast', 'Oats with milk', 1], ['breakfast', 'Egg (boiled)', 2],
    ['lunch', 'Chicken rice (roasted)', 1],
    ['dinner', 'White rice (cooked)', 1], ['dinner', 'Steamed fish', 1], ['dinner', 'Home-cooked stir-fried vegetables', 1],
    ['snack', 'Greek yoghurt (plain)', 1], ['snack', 'Banana', 1],
  ],
  [
    ['breakfast', 'Wholemeal bread', 1], ['breakfast', 'Egg (boiled)', 2], ['breakfast', 'Kopi O kosong', 1],
    ['lunch', 'Nasi lemak (with egg, sambal, anchovies)', 1],
    ['dinner', 'Brown rice (cooked)', 1], ['dinner', 'Chicken breast (grilled)', 1], ['dinner', 'Home-cooked stir-fried vegetables', 1],
    ['snack', 'Apple', 1], ['snack', 'Teh tarik', 1],
  ],
  [
    ['breakfast', 'Roti canai', 1], ['breakfast', 'Teh tarik', 1],
    ['lunch', 'Mee goreng mamak', 1],
    ['dinner', 'White rice (cooked)', 1], ['dinner', 'Tofu (pan-fried)', 1], ['dinner', 'Tempeh', 1], ['dinner', 'Home-cooked stir-fried vegetables', 1],
    ['snack', 'Banana', 1],
  ],
];

const SHAKE = FOODS.find((f) => f.name.startsWith('Whey protein shake'))!;

// Workouts that suit each main goal, in the order they are done through the week.
const PLANS: Record<GoalType, [type: string, minutes: number, intensity: Intensity, rpe: number][]> = {
  lose_weight: [['Running', 35, 'moderate', 6], ['HIIT', 25, 'hard', 8], ['Walking', 45, 'easy', 3], ['Cycling', 40, 'moderate', 6], ['Running', 30, 'easy', 4], ['Swimming', 30, 'moderate', 5]],
  build_muscle: [['Weights', 60, 'hard', 8], ['Running', 25, 'easy', 4], ['Weights', 55, 'moderate', 7], ['Yoga', 30, 'easy', 2], ['Weights', 60, 'hard', 8], ['Walking', 40, 'easy', 3]],
  improve_fitness: [['Running', 40, 'moderate', 6], ['Cycling', 45, 'moderate', 5], ['HIIT', 25, 'hard', 8], ['Swimming', 30, 'easy', 4], ['Running', 30, 'easy', 4], ['Sport', 60, 'moderate', 6]],
  stay_healthy: [['Walking', 40, 'easy', 3], ['Yoga', 30, 'easy', 2], ['Cycling', 35, 'moderate', 5], ['Walking', 45, 'easy', 3], ['Swimming', 30, 'easy', 4], ['Weights', 30, 'moderate', 5]],
};

const KCAL_WOBBLE = [1.0, 0.97, 1.03, 0.98, 1.02, 0.99]; // days 6..1 ago, keeps it realistic
const SLEEP_WOBBLE = [0, -0.5, 0.5, 0, -0.5, 0.5, 0]; // days 6..0 ago, averages to the goal
const SLEEP_QUALITY = [4, 3, 5, 4, 3, 4, 4];

const round1 = (n: number) => Math.round(n * 10) / 10;

/** One day's confirmed meals that land close to the calorie goal and reach the protein goal. */
function dayMeals(date: string, dayIndex: number, kcalTarget: number, proteinTarget: number, seq: { n: number; salt: string }): MealLog[] {
  const menu = MENUS[dayIndex % MENUS.length].map(([slot, name, servings]) => ({ slot, food: FOODS.find((f) => f.name === name)!, servings }));
  const baseKcal = menu.reduce((a, m) => a + m.food.kcal * m.servings, 0);
  const baseProtein = menu.reduce((a, m) => a + m.food.proteinG * m.servings, 0);

  // Scale the menu to the calorie goal; add protein shakes if protein would still fall short.
  let shakes = 0;
  let scale = kcalTarget / baseKcal;
  while (baseProtein * scale + shakes * SHAKE.proteinG < proteinTarget && shakes < 4) {
    shakes++;
    scale = (kcalTarget - shakes * SHAKE.kcal) / baseKcal;
  }

  const items = menu.map((m) => ({ ...m, servings: Math.max(0.5, round1(m.servings * scale)) }));
  if (shakes) items.push({ slot: 'snack', food: SHAKE, servings: shakes });

  return items.map((m) => ({
    id: `demo-${seq.salt}${date}-meal${seq.n}`,
    date,
    slot: m.slot,
    foodName: m.food.name,
    servings: m.servings,
    kcal: Math.round(m.food.kcal * m.servings),
    proteinG: round1(m.food.proteinG * m.servings),
    carbsG: round1(m.food.carbsG * m.servings),
    fatG: round1(m.food.fatG * m.servings),
    confirmed: true,
    createdAt: ++seq.n,
  }));
}

/**
 * A week of demo logs ending today, matched to `goals`. Days that already have
 * real entries of a kind are left alone, so nothing the user logged is replaced.
 * Meals stop at yesterday (today's are left for the live demo).
 *
 * `salt` makes the ids unique for each load. Firestore collections are shared
 * by all users, so fixed ids like "demo-2026-11-26-ex0" would clash with another
 * user's demo documents (and the security rules would rightly refuse the write).
 */
export function buildDemoWeek(
  today: string,
  goals: Goals,
  existing: Pick<HealthData, 'exercises' | 'meals' | 'sleep'> & Partial<Pick<HealthData, 'weights'>>,
  salt = '',
) {
  const seq = { n: 0, salt: salt ? `${salt}-` : '' };
  const has = (list: { date: string }[], d: string) => list.some((x) => x.date === d);
  const exercises: ExerciseLog[] = [];
  const meals: MealLog[] = [];
  const sleep: SleepLog[] = [];
  const weights: WeightLog[] = [];

  // Spread the weekly workout target over the past six days (two a day if needed).
  const plan = PLANS[goals.goalType];
  const target = Math.min(goals.workoutsPerWeek, 12);
  const days = [6, 5, 4, 3, 2, 1].map((ago) => addDays(today, -ago));
  const freeDays = days.filter((d) => !has(existing.exercises, d));
  // Leave yesterday as a rest day when there is room, so today's readiness stays healthy.
  const pool = target < freeDays.length ? freeDays.slice(0, -1) : freeDays;
  for (let i = 0; i < target && pool.length; i++) {
    const date = target <= pool.length ? pool[Math.floor((i * pool.length) / target)] : pool[i % pool.length];
    const [type, durationMin, intensity, rpe] = plan[i % plan.length];
    exercises.push({ id: `demo-${seq.salt}${date}-ex${i}`, date, type, durationMin, intensity, rpe, createdAt: ++seq.n });
  }

  // Days with no meals get a full day; days with only a little logged are topped up.
  days.forEach((date, i) => {
    const logged = existing.meals.filter((m) => m.date === date && m.confirmed);
    const kcalLeft = goals.dailyKcal * KCAL_WOBBLE[i] - logged.reduce((a, m) => a + m.kcal, 0);
    const proteinLeft = Math.max(0, goals.dailyProteinG - logged.reduce((a, m) => a + m.proteinG, 0));
    if (kcalLeft < goals.dailyKcal * 0.5) return;
    meals.push(...dayMeals(date, i, kcalLeft, proteinLeft, seq));
  });

  [...days, today].forEach((date, i) => {
    if (has(existing.sleep, date)) return;
    const hours = Math.min(12, Math.max(5, goals.sleepHours + SLEEP_WOBBLE[i]));
    sleep.push({ id: date, date, hours, quality: SLEEP_QUALITY[i], createdAt: ++seq.n });
  });

  // A gentle weight trend that matches the goal, ending at the latest real weight if there is one.
  const realWeights = existing.weights ?? [];
  const newestReal = [...realWeights].sort((a, b) => b.date.localeCompare(a.date))[0]?.kg;
  const endKg = newestReal ?? (goals.targetWeightKg ? goals.targetWeightKg + (goals.goalType === 'build_muscle' ? -3 : 3) : 70);
  const perDay = goals.goalType === 'lose_weight' ? -0.1 : goals.goalType === 'build_muscle' ? 0.05 : 0;
  const WOBBLE = [0.2, -0.1, 0.1, 0, -0.2, 0.1, 0];
  [...days, today].forEach((date, i) => {
    if (has(realWeights, date)) return;
    const daysBeforeToday = 6 - i;
    const kg = Math.round((endKg - perDay * daysBeforeToday + WOBBLE[i]) * 10) / 10;
    weights.push({ id: date, date, kg, createdAt: ++seq.n });
  });

  return { exercises, meals, sleep, weights };
}
