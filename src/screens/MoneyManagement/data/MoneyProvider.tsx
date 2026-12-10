// MoneyProvider: stays mounted after sign-in and listens to all Money data with onSnapshot,
// re-running Engines A / B / C on every change, so low-balance warnings fire even if
// the Forecast screen was never opened (report 2.2.4).
// Also: refreshes investment prices on open, writes the monthly net-worth snapshot,
// saves monthly Dashboard records and reminds about due bills.
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useLatestRef } from "../../../hooks/useLatestRef";
import { onSnapshot } from "firebase/firestore";
import { notifyNow } from "../../../notifications/appNotifications";
import { User } from "firebase/auth";
import { useMoneyUser } from "./moneyHost";
import { useAppPreferences } from "../../../provider/AppPreferencesProvider";
import {
  Debt,
  Holding,
  MoneyAccount,
  MoneySettings,
  MoneyTransaction,
  NetWorthSnapshot,
  RecurringItem,
  RepaymentPlan,
  addMonthsToKey,
  askConfirm,
  defaultSettings,
  formatSen,
  monthKey,
  shortDate,
  toAccount,
  toDebt,
  toHolding,
  toMoneyTransaction,
  toRecurring,
  toSettings,
  todayStr,
} from "./moneyShared";
import {
  PLAN_DOC_ID,
  markRecurringPaid,
  moneyCol,
  saveSettings,
  userDoc,
  writeDashboardRecords,
  writeNetWorthSnapshot,
} from "./moneyData";
import { analyseSpending, SpendingResult } from "../engines/spending";
import { runForecast, ForecastResult } from "../engines/forecast";
import { netWorth } from "../engines/portfolio";
import { refreshPrices, PriceRefreshResult } from "../engines/prices";
import {
  SavedDashboardRecord,
  buildDashboardRecords,
  changedRecords,
  recordSignature,
} from "../engines/dashboardRecord";

type NetWorthResult = ReturnType<typeof netWorth>;

export type MoneyContextValue = {
  ready: boolean;
  uid: string;
  user: User | null;
  displayName: string; // name shown on reports
  today: string;
  accounts: MoneyAccount[];
  transactions: MoneyTransaction[]; // newest first
  recurring: RecurringItem[]; // active only
  allRecurring: RecurringItem[]; // includes deleted / ended items (needed when deleting their transactions)
  holdings: Holding[];
  debts: Debt[]; // active only
  plan: RepaymentPlan | null;
  snapshots: NetWorthSnapshot[]; // oldest first
  settings: MoneySettings;
  spending: SpendingResult;
  forecast: ForecastResult;
  worth: NetWorthResult;
  priceRefreshing: boolean;
  refreshHoldingPrices: (force?: boolean) => Promise<PriceRefreshResult | null>;
  accountName: (id: string | null | undefined) => string;
};

const MoneyContext = createContext<MoneyContextValue | null>(null);

export function useMoney(): MoneyContextValue {
  const value = useContext(MoneyContext);
  if (!value) throw new Error("useMoney must be used inside MoneyProvider");
  return value;
}

const LISTENERS = 9; // 8 collections + users/{uid}

// Shared helper: no permission prompt from a background alert (asked in Settings);
// tapping it opens the Forecast screen.
async function sendLocalNotification(title: string, body: string) {
  await notifyNow({
    channel: "money",
    title,
    body,
    data: { module: "money", screen: "MoneyForecast" },
  });
}

export function MoneyProvider({ children }: { children: React.ReactNode }) {
  const userData = useMoneyUser();
  const { currency, locale } = useAppPreferences();
  const uid = userData?.uid ?? "";

  const [accounts, setAccounts] = useState<MoneyAccount[]>([]);
  const [transactions, setTransactions] = useState<MoneyTransaction[]>([]);
  const [allRecurring, setAllRecurring] = useState<RecurringItem[]>([]);
  const [holdings, setHoldings] = useState<Holding[]>([]);
  const [allDebts, setAllDebts] = useState<Debt[]>([]);
  const [plan, setPlan] = useState<RepaymentPlan | null>(null);
  const [snapshots, setSnapshots] = useState<NetWorthSnapshot[]>([]);
  const [records, setRecords] = useState<SavedDashboardRecord[]>([]);
  const [settings, setSettings] = useState<MoneySettings>(defaultSettings);
  const [profileName, setProfileName] = useState(""); // users/{uid}.displayName
  // Keyed by uid so a user switch never treats the previous user's data as the new user's
  const [loaded, setLoaded] = useState({ uid: "", count: 0 });
  const [priceRefreshing, setPriceRefreshing] = useState(false);

  // Collections whose last snapshot came from the server. Empty offline/error data must not be saved as records
  const fromServer = useRef<Record<string, boolean>>({});

  // ================= Live listeners =================
  useEffect(() => {
    if (!uid) return;
    const loadedNames = new Set<string>();
    fromServer.current = {};
    const markLoaded = (name: string) => {
      if (!loadedNames.has(name)) {
        loadedNames.add(name);
        setLoaded({ uid, count: loadedNames.size });
      }
    };
    const onError = (name: string) => (error: unknown) => {
      console.error(`Money listener ${name} failed:`, error);
      fromServer.current[name] = false;
      markLoaded(name); // don't leave the screen spinning on error
    };

    const unsubs = [
      onSnapshot(
        moneyCol(uid, "accounts"),
        (snap) => {
          const list = snap.docs.map((d) => toAccount(d.id, d.data()));
          list.sort((a, b) => a.createdAt - b.createdAt);
          setAccounts(list);
          fromServer.current.accounts = !snap.metadata.fromCache;
          markLoaded("accounts");
        },
        onError("accounts"),
      ),
      onSnapshot(
        moneyCol(uid, "transactions"),
        (snap) => {
          const list = snap.docs.map((d) => toMoneyTransaction(d.id, d.data()));
          list.sort((a, b) =>
            a.date === b.date ? b.startDate - a.startDate : a.date < b.date ? 1 : -1,
          );
          setTransactions(list);
          fromServer.current.transactions = !snap.metadata.fromCache;
          markLoaded("transactions");
        },
        onError("transactions"),
      ),
      onSnapshot(
        moneyCol(uid, "recurringItems"),
        (snap) => {
          const list = snap.docs.map((d) => toRecurring(d.id, d.data()));
          list.sort((a, b) => (a.nextDueDate < b.nextDueDate ? -1 : 1));
          setAllRecurring(list);
          markLoaded("recurringItems");
        },
        onError("recurringItems"),
      ),
      onSnapshot(
        moneyCol(uid, "holdings"),
        (snap) => {
          const list = snap.docs.map((d) => toHolding(d.id, d.data()));
          list.sort((a, b) => a.createdAt - b.createdAt);
          setHoldings(list);
          fromServer.current.holdings = !snap.metadata.fromCache;
          markLoaded("holdings");
        },
        onError("holdings"),
      ),
      onSnapshot(
        moneyCol(uid, "debts"),
        (snap) => {
          const list = snap.docs.map((d) => toDebt(d.id, d.data()));
          list.sort((a, b) => a.createdAt - b.createdAt);
          setAllDebts(list);
          fromServer.current.debts = !snap.metadata.fromCache;
          markLoaded("debts");
        },
        onError("debts"),
      ),
      onSnapshot(
        moneyCol(uid, "repaymentPlans"),
        (snap) => {
          const docSnap = snap.docs.find((d) => d.id === PLAN_DOC_ID);
          setPlan(docSnap ? (docSnap.data() as RepaymentPlan) : null);
          markLoaded("repaymentPlans");
        },
        onError("repaymentPlans"),
      ),
      onSnapshot(
        moneyCol(uid, "netWorthSnapshots"),
        (snap) => {
          const list = snap.docs.map((d) => ({
            key: d.id,
            netWorthSen: Number(d.data().netWorthSen) || 0,
            cashSen: Number(d.data().cashSen) || 0,
            investmentsSen: Number(d.data().investmentsSen) || 0,
            debtsSen: Number(d.data().debtsSen) || 0,
            createdAt: Number(d.data().createdAt) || 0,
          }));
          list.sort((a, b) => (a.key < b.key ? -1 : 1));
          setSnapshots(list);
          fromServer.current.netWorthSnapshots = !snap.metadata.fromCache;
          markLoaded("netWorthSnapshots");
        },
        onError("netWorthSnapshots"),
      ),
      onSnapshot(
        moneyCol(uid, "dashboardRecords"),
        (snap) => {
          setRecords(snap.docs.map((d) => ({ ...d.data(), month: d.id })));
          fromServer.current.dashboardRecords = !snap.metadata.fromCache;
          markLoaded("dashboardRecords");
        },
        onError("dashboardRecords"),
      ),
      onSnapshot(
        userDoc(uid),
        (snap) => {
          setSettings(toSettings(snap.data()?.moneySettings));
          setProfileName(String(snap.data()?.displayName ?? "").trim());
          markLoaded("settings");
        },
        onError("settings"),
      ),
    ];
    return () => {
      unsubs.forEach((u) => u());
      // Sign-out / user switch: clear the previous user's data
      setAccounts([]);
      setTransactions([]);
      setAllRecurring([]);
      setHoldings([]);
      setAllDebts([]);
      setPlan(null);
      setSnapshots([]);
      setRecords([]);
      setSettings(defaultSettings);
      setProfileName("");
      setLoaded({ uid: "", count: 0 });
    };
  }, [uid]);

  const ready = !!uid && loaded.uid === uid && loaded.count >= LISTENERS;
  const today = todayStr();

  const recurring = useMemo(() => allRecurring.filter((r) => r.active), [allRecurring]);
  const debts = useMemo(() => allDebts.filter((d) => d.active), [allDebts]);

  // ================= Engine A / B / C =================
  const spending = useMemo(
    () => analyseSpending(transactions, settings.dailyEstimateSen, today),
    [transactions, settings.dailyEstimateSen, today],
  );
  const forecast = useMemo(
    () => runForecast(accounts, recurring, settings.safetyLevelSen, spending.adsSen, today),
    [accounts, recurring, settings.safetyLevelSen, spending.adsSen, today],
  );
  const worth = useMemo(() => netWorth(accounts, holdings, debts), [accounts, holdings, debts]);

  // ================= Low-balance warning =================
  // Each warning is sent once (key stored in moneySettings.lastWarningKey)
  useEffect(() => {
    if (!ready || accounts.length === 0) return;
    let key = "";
    let body = "";
    const S = forecast.safetyLevelSen;
    if (forecast.state === "warning" && forecast.breach) {
      key = `warning:${forecast.breach.date}`;
      body = `Your balance may fall below ${formatSen(S)} on ${shortDate(
        forecast.breach.date,
      )}. Keep daily spending under ${formatSen(forecast.safeDailySen)}.`;
    } else if (forecast.state === "shortfall" && forecast.shortfall) {
      key = `shortfall:${forecast.shortfall.date}`;
      body = `Even with no extra spending, your balance may be ${formatSen(
        forecast.shortfall.amountSen,
      )} below ${formatSen(S)} around ${shortDate(forecast.shortfall.date)}.`;
    }
    if (key === settings.lastWarningKey) return;
    saveSettings(uid, { lastWarningKey: key }).catch(() => {});
    if (key) sendLocalNotification("Low balance ahead", body);
  }, [ready, forecast, settings.lastWarningKey, uid, accounts.length]);

  // ================= Monthly net-worth snapshot =================
  // Latest figures, read without re-running the effect on every data change
  const snapshotDataRef = useLatestRef({ records, worth });
  useEffect(() => {
    if (!ready) return;
    const previousMonth = addMonthsToKey(monthKey(today), -1);
    if (settings.lastSnapshotMonth === previousMonth) return;
    const { records, worth } = snapshotDataRef.current;
    const hasData = accounts.length + holdings.length + debts.length > 0;
    if (!hasData) return;
    // First use: only record the month, don't write an inaccurate snapshot
    if (settings.lastSnapshotMonth) {
      // Reuse last month's Dashboard record figures so both stay consistent
      const r = records.find((x) => x.month === previousMonth);
      const closing =
        r?.netWorthSen != null
          ? {
              netWorthSen: r.netWorthSen,
              cashSen: r.cashSen ?? 0,
              investmentsSen: r.investmentsSen ?? 0,
              debtsSen: r.debtsSen ?? 0,
            }
          : worth;
      writeNetWorthSnapshot(uid, previousMonth, closing).catch((e) =>
        console.warn("Snapshot failed:", e),
      );
    }
    saveSettings(uid, { lastSnapshotMonth: previousMonth }).catch(() => {});
    // The .length deps retry once data arrives after `ready`
  }, [ready, today, settings.lastSnapshotMonth, uid, accounts.length, holdings.length, debts.length, snapshotDataRef]);

  // ================= Monthly Dashboard records =================
  // Save after data is quiet for 1.5 s (one action fires several listeners), and only changed months
  const lastWritten = useRef<Record<string, string>>({});
  useEffect(() => {
    if (!ready || (accounts.length === 0 && transactions.length === 0)) return;
    const timer = setTimeout(() => {
      const needed = [
        "accounts",
        "transactions",
        "holdings",
        "debts",
        "netWorthSnapshots",
        "dashboardRecords",
      ];
      if (!needed.every((name) => fromServer.current[name])) return;

      const all = buildDashboardRecords({
        today, transactions, accounts, debts, worth, forecast, snapshots, saved: records,
      });
      // Never write identical content twice in a row (avoids retry loops if Firestore rules reject it)
      const changed = changedRecords(all, records).filter((r) => {
        const id = `${uid}/${r.month}`;
        const signature = recordSignature(r);
        if (lastWritten.current[id] === signature) return false;
        lastWritten.current[id] = signature;
        return true;
      });
      if (changed.length === 0) return;
      writeDashboardRecords(uid, changed, records).catch((e) =>
        console.warn("Dashboard record failed:", e),
      );
    }, 1500);
    return () => clearTimeout(timer);
  }, [ready, uid, today, transactions, accounts, debts, worth, forecast, snapshots, records]);

  // ================= Investment prices =================
  const holdingsRef = useLatestRef(holdings);

  const refreshHoldingPrices = useCallback(
    async (force = false) => {
      if (!uid) return null;
      setPriceRefreshing(true);
      try {
        return await refreshPrices(uid, holdingsRef.current, force);
      } catch (error) {
        console.warn("Price refresh failed:", error);
        return null;
      } finally {
        setPriceRefreshing(false);
      }
    },
    [uid, holdingsRef],
  );

  const pricesRefreshedFor = useRef("");
  useEffect(() => {
    if (!ready || pricesRefreshedFor.current === uid) return;
    pricesRefreshedFor.current = uid;
    // Starts an async fetch; its loading flag is the intended state update
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (holdings.length > 0) refreshHoldingPrices(false);
  }, [ready, uid, holdings.length, refreshHoldingPrices]);

  // ================= Due reminders =================
  // On app open: offer "Mark as paid" for due, unpaid bills / income (max 3 per open)
  const remindedFor = useRef("");
  const reminderDataRef = useLatestRef({ recurring, plan, debts, today });
  useEffect(() => {
    if (!ready || !userData || remindedFor.current === uid) return;
    remindedFor.current = uid;
    const { recurring, plan, debts, today } = reminderDataRef.current;
    const due = recurring.filter((r) => r.nextDueDate && r.nextDueDate <= today).slice(0, 3);
    (async () => {
      for (const item of due) {
        const when = item.nextDueDate === today ? "today" : `since ${shortDate(item.nextDueDate)}`;
        const ok = await askConfirm(
          item.kind === "income" ? "Income due" : "Bill due",
          `${item.title} ${formatSen(item.amountSen)} is due ${when} – mark as ${
            item.kind === "income" ? "received" : "paid"
          }?`,
          item.kind === "income" ? "Mark as received" : "Mark as paid",
        );
        if (!ok) continue;
        try {
          await markRecurringPaid(uid, userData, item, { date: today, plan, debts });
        } catch (error) {
          console.error("Mark as paid failed:", error);
        }
      }
    })();
  }, [ready, uid, userData, reminderDataRef]);

  const accountName = useCallback(
    (id: string | null | undefined) =>
      accounts.find((a) => a.key === id)?.name ?? (id ? "Deleted account" : "-"),
    [accounts],
  );

  const value: MoneyContextValue = {
    ready,
    uid,
    user: userData,
    displayName:
      userData?.displayName?.trim() || profileName || userData?.email || "User",
    today,
    accounts,
    transactions,
    recurring,
    allRecurring,
    holdings,
    debts,
    plan,
    snapshots,
    settings,
    spending,
    forecast,
    worth,
    priceRefreshing,
    refreshHoldingPrices,
    accountName,
  };
  void currency;
  void locale;

  return <MoneyContext.Provider value={value}>{children}</MoneyContext.Provider>;
}
