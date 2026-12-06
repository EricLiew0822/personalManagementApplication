import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  query,
  setDoc,
  where,
  type DocumentData,
  type QueryDocumentSnapshot,
} from 'firebase/firestore';
import { auth, db } from '../../../config/firebase';
import type { HealthStore } from './healthStore';
import {
  DEFAULT_GOALS,
  emptyHealthData,
  type ExerciseLog,
  type FeedbackLog,
  type Feeling,
  type Goals,
  type HealthData,
  type MealLog,
  type SleepLog,
  type WeightLog,
} from '../types/healthTypes';
import { addDays, toDateKey } from '../engines/dates';

/** How far back the app shows records. Progress views use up to 30 days. */
const HISTORY_DAYS = 60;

/**
 * Top-level collections, one per kind of record (matching TaskManagement's
 * CreatedUser ownership model).
 */
export const COLLECTIONS = {
  exercises: 'HealthExercise',
  meals: 'HealthMeal',
  sleep: 'HealthSleep',
  weights: 'HealthWeight',
  feedback: 'HealthFeedback',
  goals: 'HealthGoal',
} as const;

type CreatedUser = { CreatedUserId: string; CreatedUserName: string; CreatedUserPhoto: string | null };

/**
 * Stores records in Cloud Firestore using the host app's shared Firebase Auth & Firestore.
 */
export class FirestoreStore implements HealthStore {
  readonly backend = 'firebase' as const;

  private user(): User {
    const user = auth.currentUser;
    if (!user) throw new Error('Not signed in yet.');
    return user;
  }

  private createdUser(): CreatedUser {
    const u = this.user();
    return {
      CreatedUserId: u.uid,
      CreatedUserName: u.displayName ?? u.email ?? 'User',
      CreatedUserPhoto: u.photoURL ?? null,
    };
  }

  subscribe(onChange: (d: HealthData) => void, onError?: (e: Error) => void): () => void {
    let data: HealthData = emptyHealthData();
    let inner: (() => void)[] = [];
    const stopInner = () => {
      inner.forEach((u) => u());
      inner = [];
    };
    const fail = (e: Error) => onError?.(e);

    const stopAuth = onAuthStateChanged(auth, (user) => {
      stopInner();
      data = emptyHealthData();
      if (!user) {
        onChange({ ...data });
        return;
      }

      const since = addDays(toDateKey(), -HISTORY_DAYS);
      const emit = () => onChange({ ...data });
      const recent = <T extends { date: string; createdAt: number }>(list: T[]) =>
        list.filter((x) => x.date >= since).sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt);
      // Only an equality filter on the owner, so Firestore needs no extra composite index.
      const mine = (name: string) =>
        query(collection(db, name), where('CreatedUser.CreatedUserId', '==', user.uid));

      inner.push(
        onSnapshot(mine(COLLECTIONS.exercises), (snap) => {
          data.exercises = recent(snap.docs.map(toExercise));
          emit();
        }, fail),
        onSnapshot(mine(COLLECTIONS.meals), (snap) => {
          data.meals = recent(snap.docs.map(toMeal));
          emit();
        }, fail),
        onSnapshot(mine(COLLECTIONS.sleep), (snap) => {
          data.sleep = recent(snap.docs.map(toSleep));
          emit();
        }, fail),
        onSnapshot(mine(COLLECTIONS.weights), (snap) => {
          data.weights = recent(snap.docs.map(toWeight));
          emit();
        }, fail),
        onSnapshot(mine(COLLECTIONS.feedback), (snap) => {
          data.feedback = recent(snap.docs.map(toFeedback));
          emit();
        }, fail),
        onSnapshot(doc(db, COLLECTIONS.goals, user.uid), (snap) => {
          const { CreatedUser: _owner, updatedDate: _updated, ...goals } = (snap.data() ?? {}) as DocumentData;
          data.goals = { ...DEFAULT_GOALS, ...(goals as Partial<Goals>) };
          emit();
        }, fail),
      );
    });

    return () => {
      stopAuth();
      stopInner();
    };
  }

  addExercise: HealthStore['addExercise'] = (e) =>
    setDoc(doc(db, COLLECTIONS.exercises, e.id), clean({
      type: e.type,
      durationMin: e.durationMin,
      intensity: e.intensity,
      rpe: e.rpe,
      note: e.note,
      date: e.date,
      createdDate: e.createdAt,
      updatedDate: Date.now(),
      CreatedUser: this.createdUser(),
    }));

  addMeal: HealthStore['addMeal'] = (m) => setDoc(doc(db, COLLECTIONS.meals, m.id), this.mealDoc(m));

  updateMeal: HealthStore['updateMeal'] = (m) => setDoc(doc(db, COLLECTIONS.meals, m.id), this.mealDoc(m));

  // One sleep entry per user per night, so the id is {uid}_{date}.
  saveSleep: HealthStore['saveSleep'] = (s) =>
    setDoc(doc(db, COLLECTIONS.sleep, `${this.user().uid}_${s.date}`), clean({
      hours: s.hours,
      quality: s.quality,
      date: s.date,
      createdDate: s.createdAt,
      updatedDate: Date.now(),
      CreatedUser: this.createdUser(),
    }));

  // One weight per user per day: {uid}_{date}.
  saveWeight: HealthStore['saveWeight'] = (w) =>
    setDoc(doc(db, COLLECTIONS.weights, `${this.user().uid}_${w.date}`), {
      kg: w.kg,
      date: w.date,
      createdDate: w.createdAt,
      updatedDate: Date.now(),
      CreatedUser: this.createdUser(),
    });

  // One "how did it feel" answer per user per day: {uid}_{date}.
  saveFeedback: HealthStore['saveFeedback'] = (f) =>
    setDoc(doc(db, COLLECTIONS.feedback, `${this.user().uid}_${f.date}`), {
      feeling: f.feeling,
      date: f.date,
      createdDate: f.createdAt,
      updatedDate: Date.now(),
      CreatedUser: this.createdUser(),
    });

  remove: HealthStore['remove'] = (kind, id) => deleteDoc(doc(db, COLLECTIONS[kind], id));

  saveGoals: HealthStore['saveGoals'] = async (g) => {
    await setDoc(doc(db, COLLECTIONS.goals, this.user().uid), clean({
      ...g,
      updatedDate: Date.now(),
      CreatedUser: this.createdUser(),
    }));
  };

  private mealDoc(m: MealLog) {
    return clean({
      foodName: m.foodName,
      slot: m.slot,
      servings: m.servings,
      kcal: m.kcal,
      proteinG: m.proteinG,
      carbsG: m.carbsG,
      fatG: m.fatG,
      confirmed: m.confirmed,
      imageURL: m.photoUri,
      date: m.date,
      createdDate: m.createdAt,
      updatedDate: Date.now(),
      CreatedUser: this.createdUser(),
    });
  }
}

// --- Firestore document -> app record -------------------------------------

function toExercise(d: QueryDocumentSnapshot): ExerciseLog {
  const x = d.data();
  return {
    id: d.id,
    date: x.date,
    type: x.type,
    durationMin: x.durationMin,
    intensity: x.intensity,
    rpe: x.rpe,
    note: x.note,
    createdAt: x.createdDate ?? 0,
  };
}

function toMeal(d: QueryDocumentSnapshot): MealLog {
  const x = d.data();
  return {
    id: d.id,
    date: x.date,
    slot: x.slot,
    foodName: x.foodName,
    servings: x.servings,
    kcal: x.kcal,
    proteinG: x.proteinG,
    carbsG: x.carbsG,
    fatG: x.fatG,
    confirmed: x.confirmed,
    photoUri: x.imageURL,
    createdAt: x.createdDate ?? 0,
  };
}

function toSleep(d: QueryDocumentSnapshot): SleepLog {
  const x = d.data();
  return { id: d.id, date: x.date, hours: x.hours, quality: x.quality, createdAt: x.createdDate ?? 0 };
}

function toWeight(d: QueryDocumentSnapshot): WeightLog {
  const x = d.data();
  return { id: d.id, date: x.date, kg: x.kg, createdAt: x.createdDate ?? 0 };
}

function toFeedback(d: QueryDocumentSnapshot): FeedbackLog {
  const x = d.data();
  return { id: d.id, date: x.date, feeling: x.feeling as Feeling, createdAt: x.createdDate ?? 0 };
}

/** Firestore rejects `undefined` field values. */
function clean<T extends object>(o: T): T {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T;
}
