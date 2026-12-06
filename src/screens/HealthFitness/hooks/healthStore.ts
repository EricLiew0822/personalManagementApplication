import type { ExerciseLog, FeedbackLog, Goals, HealthData, MealLog, SleepLog, WeightLog } from '../types/healthTypes';

/**
 * Storage for the module. Two implementations share this interface:
 * - LocalStore (device storage) works with no setup, for development and demos.
 * - FirestoreStore keeps each user's records in Firebase, tied to the signed-in account.
 */
export interface HealthStore {
  readonly backend: 'local' | 'firebase';
  /** Calls `onChange` with the full record now and after every change. Returns an unsubscribe function. */
  subscribe(onChange: (data: HealthData) => void, onError?: (e: Error) => void): () => void;
  addExercise(e: ExerciseLog): Promise<void>;
  addMeal(m: MealLog): Promise<void>;
  updateMeal(m: MealLog): Promise<void>;
  /** One sleep entry per night: saving again for the same date replaces it. */
  saveSleep(s: SleepLog): Promise<void>;
  /** One weight entry per day: saving again for the same date replaces it. */
  saveWeight(w: WeightLog): Promise<void>;
  /** One feedback answer per day: saving again for the same date replaces it. */
  saveFeedback(f: FeedbackLog): Promise<void>;
  remove(kind: 'exercises' | 'meals' | 'sleep' | 'weights' | 'feedback', id: string): Promise<void>;
  saveGoals(g: Goals): Promise<void>;
}
