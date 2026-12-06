import AsyncStorage from '@react-native-async-storage/async-storage';
import type { HealthStore } from './healthStore';
import { DEFAULT_GOALS, emptyHealthData as empty, type HealthData } from '../types/healthTypes';

const KEY = 'health-fitness:data:v1';

/** Keeps the record on the device with AsyncStorage. No account or network needed. */
export class LocalStore implements HealthStore {
  readonly backend = 'local' as const;
  private data: HealthData = empty();
  private loaded: Promise<void>;
  private listeners = new Set<(d: HealthData) => void>();

  constructor() {
    this.loaded = AsyncStorage.getItem(KEY)
      .then((raw) => {
        if (raw) {
          const parsed = JSON.parse(raw) as Partial<HealthData>;
          this.data = { ...empty(), ...parsed, goals: { ...DEFAULT_GOALS, ...parsed.goals } };
        }
      })
      .catch(() => {
        this.data = empty();
      });
  }

  subscribe(onChange: (d: HealthData) => void): () => void {
    this.listeners.add(onChange);
    this.loaded.then(() => onChange(this.data));
    return () => this.listeners.delete(onChange);
  }

  private async commit(update: (d: HealthData) => HealthData) {
    await this.loaded;
    this.data = update(this.data);
    await AsyncStorage.setItem(KEY, JSON.stringify(this.data));
    this.listeners.forEach((l) => l(this.data));
  }

  addExercise: HealthStore['addExercise'] = (e) =>
    this.commit((d) => ({ ...d, exercises: [e, ...d.exercises] }));

  addMeal: HealthStore['addMeal'] = (m) => this.commit((d) => ({ ...d, meals: [m, ...d.meals] }));

  updateMeal: HealthStore['updateMeal'] = (m) =>
    this.commit((d) => ({ ...d, meals: d.meals.map((x) => (x.id === m.id ? m : x)) }));

  saveSleep: HealthStore['saveSleep'] = (s) =>
    this.commit((d) => ({ ...d, sleep: [s, ...d.sleep.filter((x) => x.date !== s.date)] }));

  saveWeight: HealthStore['saveWeight'] = (w) =>
    this.commit((d) => ({ ...d, weights: [w, ...d.weights.filter((x) => x.date !== w.date)] }));

  saveFeedback: HealthStore['saveFeedback'] = (f) =>
    this.commit((d) => ({ ...d, feedback: [f, ...d.feedback.filter((x) => x.date !== f.date)] }));

  remove: HealthStore['remove'] = (kind, id) =>
    this.commit((d) => ({ ...d, [kind]: (d[kind] as { id: string }[]).filter((x) => x.id !== id) }));

  saveGoals: HealthStore['saveGoals'] = (g) => this.commit((d) => ({ ...d, goals: g }));
}
