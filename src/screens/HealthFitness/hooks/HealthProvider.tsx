import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { HealthStore } from './healthStore';
import { LocalStore } from './healthLocalStore';
import { FirestoreStore } from './healthFirestore';
import { useFirebase } from './healthConfig';
import { emptyHealthData, type HealthData } from '../types/healthTypes';
import { buildRecommendation, type DailyRecommendation } from '../engines/recommend';
import { toDateKey } from '../engines/dates';

interface HealthContextValue {
  store: HealthStore;
  data: HealthData;
  ready: boolean;
  error: string | null;
  today: string;
  recommendation: DailyRecommendation;
}

const HealthContext = createContext<HealthContextValue | null>(null);

let sharedStore: HealthStore | null = null;
function getStore(): HealthStore {
  sharedStore ??= useFirebase ? new FirestoreStore() : new LocalStore();
  return sharedStore;
}

export function HealthProvider({ children }: { children: ReactNode }) {
  const store = getStore();
  const [data, setData] = useState<HealthData>(emptyHealthData);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => new Date());

  useEffect(
    () =>
      store.subscribe(
        (d) => {
          setData(d);
          setReady(true);
          setError(null);
        },
        (e) => setError(e.message),
      ),
    [store],
  );

  // Refresh the clock every 5 minutes so "today" and the plan check stay current.
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 5 * 60 * 1000);
    return () => clearInterval(t);
  }, []);

  const today = toDateKey(now);
  const recommendation = useMemo(() => buildRecommendation(data, today, now.getHours()), [data, today, now]);

  const value = useMemo(
    () => ({ store, data, ready, error, today, recommendation }),
    [store, data, ready, error, today, recommendation],
  );
  return <HealthContext.Provider value={value}>{children}</HealthContext.Provider>;
}

export function useHealth(): HealthContextValue {
  const ctx = useContext(HealthContext);
  if (!ctx) throw new Error('useHealth must be used inside <HealthProvider>.');
  return ctx;
}
