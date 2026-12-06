// Shared data model for the Health and Fitness module.
// Every record belongs to one user and is stored per day (YYYY-MM-DD).

export type Intensity = 'easy' | 'moderate' | 'hard';

export interface ExerciseLog {
  id: string;
  date: string; // YYYY-MM-DD
  type: string; // e.g. "Running", "Weights"
  durationMin: number;
  intensity: Intensity;
  /** Rating of perceived exertion, 1 (very easy) – 10 (maximal). */
  rpe: number;
  note?: string;
  createdAt: number;
}

export type MealSlot = 'breakfast' | 'lunch' | 'dinner' | 'snack';

export interface MealLog {
  id: string;
  date: string;
  slot: MealSlot;
  foodName: string;
  /** Number of servings the user confirmed (e.g. 1.5). */
  servings: number;
  /** Values for the confirmed portion, not per serving. */
  kcal: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  /** True once the user has checked the food and portion. Only confirmed meals feed the coach. */
  confirmed: boolean;
  /**
   * Optional photo the user added for their own food: a small JPEG thumbnail
   * (about 256 px, roughly 20 KB) stored as a data URI, so it shows on every device.
   */
  photoUri?: string;
  createdAt: number;
}

export interface SleepLog {
  id: string;
  /** The date the user woke up. */
  date: string;
  hours: number;
  /** Self-rated quality, 1 (very poor) – 5 (very good). */
  quality: number;
  createdAt: number;
}

export interface WeightLog {
  id: string;
  date: string;
  /** Body weight in kilograms (one entry per day). */
  kg: number;
  createdAt: number;
}

/** How the last workout felt, asked the next day. It nudges today's plan up or down. */
export type Feeling = 'too_hard' | 'just_right' | 'too_easy';

export interface FeedbackLog {
  id: string;
  /** The day the user answered (the plan for this day is adjusted). */
  date: string;
  feeling: Feeling;
  createdAt: number;
}

export type GoalType = 'lose_weight' | 'build_muscle' | 'improve_fitness' | 'stay_healthy';

export interface Goals {
  goalType: GoalType;
  dailyKcal: number;
  dailyProteinG: number;
  sleepHours: number;
  workoutsPerWeek: number;
  /** Local time for the daily reminder, "HH:MM". Empty = no reminder. */
  reminderTime: string;
  /** Optional target body weight in kg (0 = not set). */
  targetWeightKg?: number;
}

export const DEFAULT_GOALS: Goals = {
  goalType: 'improve_fitness',
  dailyKcal: 2200,
  dailyProteinG: 100,
  sleepHours: 8,
  workoutsPerWeek: 4,
  reminderTime: '',
};

/**
 * Suggested daily targets for each main goal (adult, moderately active).
 * Picking a goal fills these in; the user can still change them before saving.
 * - Lose weight: about 400 kcal below maintenance, higher protein to keep muscle.
 * - Build muscle: about 300 kcal above maintenance, about 1.8 g protein per kg.
 * - Improve fitness: maintenance, same as the defaults.
 * - Stay healthy: maintenance, moderate protein, 3 sessions a week.
 */
export const GOAL_PRESETS: Record<GoalType, Pick<Goals, 'dailyKcal' | 'dailyProteinG' | 'workoutsPerWeek' | 'sleepHours'> & { why: string }> = {
  lose_weight: { dailyKcal: 1800, dailyProteinG: 110, workoutsPerWeek: 5, sleepHours: 8, why: 'A small calorie deficit, extra protein to keep muscle, and 5 sessions a week.' },
  build_muscle: { dailyKcal: 2500, dailyProteinG: 130, workoutsPerWeek: 4, sleepHours: 8, why: 'A small calorie surplus, high protein and 4 strength sessions a week.' },
  improve_fitness: { dailyKcal: 2200, dailyProteinG: 100, workoutsPerWeek: 4, sleepHours: 8, why: 'Eat to maintain your weight and train 4 times a week.' },
  stay_healthy: { dailyKcal: 2000, dailyProteinG: 75, workoutsPerWeek: 3, sleepHours: 8, why: 'Balanced eating and 3 easy-to-moderate sessions a week.' },
};

export interface HealthData {
  exercises: ExerciseLog[];
  meals: MealLog[];
  sleep: SleepLog[];
  weights: WeightLog[];
  feedback: FeedbackLog[];
  goals: Goals;
}

export function emptyHealthData(): HealthData {
  return { exercises: [], meals: [], sleep: [], weights: [], feedback: [], goals: { ...DEFAULT_GOALS } };
}

export interface CoachMessage {
  role: 'user' | 'assistant';
  text: string;
  at: number;
}
