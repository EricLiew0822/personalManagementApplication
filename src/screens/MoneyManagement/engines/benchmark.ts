// Performance benchmark (Assignment 2, section 4.2)
// 1,000 transactions, 20 recurring items and 5 debts in memory; times the calculations only
// (no Firestore queries or rendering), 30 runs each, reports median and max
import {
  MoneyAccount,
  MoneyTransaction,
  RecurringItem,
  addDays,
  expenseCategoryNames,
  todayStr,
} from "../hooks/moneyShared";
import { analyseSpending } from "./spending";
import { runForecast } from "./forecast";
import { DebtInput, simulate } from "./debt";

// Seeded RNG (same results every run)
export function seededRandom(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function makeBenchmarkData(today = todayStr(), seed = 42) {
  const rand = seededRandom(seed);
  const accounts: MoneyAccount[] = [
    { key: "a1", name: "Bank", accountType: "bank", balanceSen: 250000, includeInForecast: true, createdAt: 0 },
    { key: "a2", name: "Cash", accountType: "cash", balanceSen: 30000, includeInForecast: true, createdAt: 0 },
  ];
  const transactions = [] as MoneyTransaction[];
  for (let i = 0; i < 1000; i++) {
    const isIncome = rand() < 0.08;
    transactions.push({
      key: `t${i}`,
      type: isIncome ? "income" : "expense",
      title: "Benchmark",
      amountSen: Math.round(500 + rand() * (isIncome ? 50000 : 6000)),
      category: expenseCategoryNames[Math.floor(rand() * expenseCategoryNames.length)],
      note: "",
      date: addDays(today, -Math.floor(rand() * 120)),
      accountId: "a1",
      isRecurring: rand() < 0.1,
      entryMethod: "manual",
      startDate: 0,
      updatedDate: 0,
      Comments: [],
    });
  }
  const recurring: RecurringItem[] = [];
  for (let i = 0; i < 20; i++) {
    const weekly = i % 5 === 0;
    recurring.push({
      key: `r${i}`,
      kind: i % 4 === 0 ? "income" : "bill",
      title: `Item ${i}`,
      amountSen: Math.round(2000 + rand() * 50000),
      accountId: "a1",
      category: "Others",
      frequency: weekly ? "weekly" : "monthly",
      dayOfMonth: 1 + Math.floor(rand() * 31),
      dayOfWeek: Math.floor(rand() * 7),
      nextDueDate: addDays(today, 1 + Math.floor(rand() * 28)),
      endDate: null,
      source: "user",
      active: true,
      deleted: false,
      createdAt: 0,
    });
  }
  const debts: DebtInput[] = [
    { id: "d1", label: "Card", balanceSen: 300000, annualRate: 18, minPaymentType: "percent", minPaymentSen: 5000, minPaymentPercent: 5 },
    { id: "d2", label: "Car", balanceSen: 4000000, annualRate: 4.5, minPaymentType: "fixed", minPaymentSen: 55600, minPaymentPercent: 5 },
    { id: "d3", label: "PTPTN", balanceSen: 2500000, annualRate: 1, minPaymentType: "fixed", minPaymentSen: 18000, minPaymentPercent: 5 },
    { id: "d4", label: "Personal", balanceSen: 800000, annualRate: 8, minPaymentType: "fixed", minPaymentSen: 25000, minPaymentPercent: 5 },
    { id: "d5", label: "Card 2", balanceSen: 150000, annualRate: 15, minPaymentType: "percent", minPaymentSen: 5000, minPaymentPercent: 5 },
  ];
  return { accounts, transactions, recurring, debts, today };
}

export type TimingStats = { median: number; max: number; min: number; runs: number };

function stats(times: number[]): TimingStats {
  const sorted = [...times].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const median =
    sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  return { median, max: sorted[sorted.length - 1], min: sorted[0], runs: sorted.length };
}

const now = () =>
  typeof performance !== "undefined" && performance.now ? performance.now() : Date.now();

export function runBenchmark(runs = 30) {
  const data = makeBenchmarkData();
  const forecastTimes: number[] = [];
  const debtTimes: number[] = [];
  let check = 0; // stops the compiler optimising the work away
  for (let i = 0; i < runs; i++) {
    const t0 = now();
    const spending = analyseSpending(data.transactions, 2500, data.today);
    const f = runForecast(data.accounts, data.recurring, 10000, spending.adsSen, data.today);
    const t1 = now();
    const a = simulate(data.debts, 150000, "avalanche");
    const s = simulate(data.debts, 150000, "snowball");
    const t2 = now();
    check += f.series.length + a.months + s.months;
    forecastTimes.push(t1 - t0);
    debtTimes.push(t2 - t1);
  }
  return {
    forecast: stats(forecastTimes),
    debt: stats(debtTimes),
    check,
    sizes: {
      transactions: data.transactions.length,
      recurring: data.recurring.length,
      debts: data.debts.length,
    },
  };
}
