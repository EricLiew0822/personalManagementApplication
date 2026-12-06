// Monthly Dashboard records: users/{uid}/dashboardRecords/{YYYY-MM}
// Dashboard numbers are derived from transactions; storing them keeps a history for past months
//   inProgress (this month): updated whenever data changes
//   closed (past months): net worth, accounts, debts and forecast frozen at the month's last state;
//                        income/spending only change when that month's transactions are added, edited or deleted
// The 6-month trend needs no extra storage: each record is one pair of bars
import {
  Debt,
  MoneyAccount,
  MoneyTransaction,
  NetWorthSnapshot,
  monthKey,
} from "../hooks/moneyShared";
import { buildDashboard } from "./dashboard";
import { ForecastResult } from "./forecast";
import { netWorth } from "./portfolio";

// Month-end status. Cannot be rebuilt from transactions, so older months may be null
type DashboardStatus = {
  asOf: string | null; // date these figures are from
  cashSen: number | null;
  investmentsSen: number | null;
  debtsSen: number | null;
  netWorthSen: number | null;
  accounts: { id: string; name: string; accountType: string; balanceSen: number }[] | null;
  debts: { id: string; name: string; debtType: string; annualRate: number; balanceSen: number }[] | null;
  forecast: {
    state: string;
    safeDailySen: number;
    safetyLevelSen: number;
    lowestDate: string | null;
    lowestBalanceSen: number | null;
  } | null;
};

export type DashboardRecord = DashboardStatus & {
  month: string; // "YYYY-MM", also the document id
  status: "inProgress" | "closed";
  incomeSen: number;
  spentSen: number;
  investedSen: number;
  savedSen: number; // income − spent − invested
  spentPct: number | null; // % of income
  investedPct: number | null;
  savedPct: number | null;
  spentChangePct: number | null; // vs last month
  transactionCount: number;
  categories: { name: string; amountSen: number; percent: number; count: number }[];
  topExpenses: { transactionId: string; title: string; category: string; date: string; amountSen: number }[];
};

export type SavedDashboardRecord = Partial<DashboardRecord> & {
  month: string;
  createdAt?: number;
  updatedAt?: number;
};

// Percentages keep at most 2 decimals
const round2 = (v: number | null) => (v === null ? null : Math.round(v * 100) / 100 || 0);

// Same content gives the same string, regardless of Firestore key order
export function recordSignature(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(recordSignature).join(",")}]`;
  if (value !== null && typeof value === "object") {
    return `{${Object.entries(value)
      .filter(([k]) => k !== "createdAt" && k !== "updatedAt")
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([k, v]) => `${k}:${recordSignature(v)}`)
      .join(",")}}`;
  }
  return JSON.stringify(value ?? null);
}

export function buildDashboardRecords(input: {
  today: string;
  transactions: MoneyTransaction[];
  accounts: MoneyAccount[];
  debts: Debt[];
  worth: ReturnType<typeof netWorth>;
  forecast: ForecastResult;
  snapshots: NetWorthSnapshot[];
  saved: SavedDashboardRecord[];
}): DashboardRecord[] {
  const { today, transactions, accounts, debts, worth, forecast } = input;
  const thisMonth = monthKey(today);

  // Months with transactions + months already recorded + this month (no future months)
  const months = new Set<string>([
    thisMonth,
    ...transactions.map((t) => monthKey(t.date)),
    ...input.saved.map((r) => r.month),
  ]);

  return [...months]
    .filter((m) => /^\d{4}-\d{2}$/.test(m) && m <= thisMonth)
    .sort()
    .map((month) => {
      const d = buildDashboard({ month, today, transactions, worth });

      let status: DashboardStatus;
      if (month === thisMonth) {
        status = {
          asOf: today,
          cashSen: worth.cashSen,
          investmentsSen: worth.investmentsSen,
          debtsSen: worth.debtsSen,
          netWorthSen: worth.netWorthSen,
          accounts: accounts.map((a) => ({
            id: a.key,
            name: a.name,
            accountType: a.accountType,
            balanceSen: a.balanceSen,
          })),
          debts: debts.map((x) => ({
            id: x.key,
            name: x.name,
            debtType: x.debtType,
            annualRate: x.annualRate,
            balanceSen: x.balanceSen,
          })),
          forecast: {
            state: forecast.state,
            safeDailySen: forecast.safeDailySen,
            safetyLevelSen: forecast.safetyLevelSen,
            lowestDate: forecast.lowest?.date ?? null,
            lowestBalanceSen: forecast.lowest?.balanceSen ?? null,
          },
        };
      } else {
        // Past months: keep the existing record; otherwise fall back to the net-worth snapshot
        const old = input.saved.find((r) => r.month === month);
        const snap = input.snapshots.find((s) => s.key === month);
        const keep = old?.netWorthSen != null ? old : snap;
        status = {
          asOf: old?.asOf ?? null,
          cashSen: keep?.cashSen ?? null,
          investmentsSen: keep?.investmentsSen ?? null,
          debtsSen: keep?.debtsSen ?? null,
          netWorthSen: keep?.netWorthSen ?? null,
          accounts: old?.accounts ?? null,
          debts: old?.debts ?? null,
          forecast: old?.forecast ?? null,
        };
      }

      return {
        month,
        status: month === thisMonth ? "inProgress" : "closed",
        incomeSen: d.flow.incomeSen,
        spentSen: d.flow.spentSen,
        investedSen: d.flow.investedSen,
        savedSen: d.flow.savedSen,
        spentPct: round2(d.flow.spentPct),
        investedPct: round2(d.flow.investedPct),
        savedPct: round2(d.flow.savedPct),
        spentChangePct: round2(d.spentChangePct),
        transactionCount: d.transactionCount,
        categories: d.categories.map((x) => ({
          name: x.name,
          amountSen: x.sen,
          percent: round2(x.percent) ?? 0,
          count: x.count,
        })),
        topExpenses: d.topExpenses.map((t) => ({
          transactionId: t.key,
          title: t.title,
          category: t.category,
          date: t.date,
          amountSen: t.amountSen,
        })),
        ...status,
      };
    });
}

// Only the records that differ from Firestore (unchanged months are not rewritten)
export function changedRecords(
  records: DashboardRecord[],
  saved: SavedDashboardRecord[],
): DashboardRecord[] {
  return records.filter((r) => {
    const old = saved.find((s) => s.month === r.month);
    return !old || recordSignature(old) !== recordSignature(r);
  });
}
