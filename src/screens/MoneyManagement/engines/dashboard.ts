// Dashboard: turns one month of data into the numbers shared by the screen and the PDF
// MoneyDashboard.tsx and dashboardReport.ts both use the same DashboardData, so the numbers always match
import {
  MoneyTransaction,
  addMonthsToKey,
  monthKey,
  monthLabel,
} from "../hooks/moneyShared";
import { monthlyFlow, netWorth } from "./portfolio";

export const TREND_MONTHS = 6;

export type MonthFlow = ReturnType<typeof monthlyFlow>;

export type CategoryTotal = {
  name: string;
  sen: number;
  percent: number; // % of this month's total spending
  count: number; // number of transactions
};

export type DashboardData = {
  month: string; // "YYYY-MM"
  monthText: string; // "Dec 2026"
  isCurrentMonth: boolean;
  today: string;
  flow: MonthFlow;
  previous: MonthFlow;
  spentChangePct: number | null; // vs last month; null when last month had no spending
  categories: CategoryTotal[]; // largest first
  trend: MonthFlow[]; // last 6 months, oldest first
  topExpenses: MoneyTransaction[]; // 5 largest
  transactionCount: number;
  worth: ReturnType<typeof netWorth>; // today's net worth, independent of the selected month
};

// Spending per category this month
export function spendingByCategory(
  transactions: MoneyTransaction[],
  month: string,
): CategoryTotal[] {
  const groups = new Map<string, { sen: number; count: number }>();
  let total = 0;
  for (const t of transactions) {
    if (t.type !== "expense" || monthKey(t.date) !== month) continue;
    const name = t.category.trim() || "Uncategorised";
    const group = groups.get(name) ?? { sen: 0, count: 0 };
    group.sen += t.amountSen;
    group.count += 1;
    groups.set(name, group);
    total += t.amountSen;
  }
  return [...groups.entries()]
    .map(([name, g]) => ({
      name,
      sen: g.sen,
      count: g.count,
      percent: total > 0 ? (g.sen / total) * 100 : 0,
    }))
    .sort((a, b) => b.sen - a.sen || a.name.localeCompare(b.name));
}

export function buildDashboard(input: {
  month: string;
  today: string;
  transactions: MoneyTransaction[];
  worth: ReturnType<typeof netWorth>;
}): DashboardData {
  const { month, today, transactions } = input;

  const flow = monthlyFlow(transactions, month);
  const previous = monthlyFlow(transactions, addMonthsToKey(month, -1));

  const trend: MonthFlow[] = [];
  for (let i = TREND_MONTHS - 1; i >= 0; i--) {
    trend.push(monthlyFlow(transactions, addMonthsToKey(month, -i)));
  }

  const inMonth = transactions.filter((t) => monthKey(t.date) === month);

  return {
    month,
    monthText: monthLabel(month),
    isCurrentMonth: month === monthKey(today),
    today,
    flow,
    previous,
    spentChangePct:
      previous.spentSen > 0
        ? ((flow.spentSen - previous.spentSen) / previous.spentSen) * 100
        : null,
    categories: spendingByCategory(transactions, month),
    trend,
    topExpenses: inMonth
      .filter((t) => t.type === "expense")
      .sort((a, b) => b.amountSen - a.amountSen || (a.date < b.date ? 1 : -1))
      .slice(0, 5),
    transactionCount: inMonth.length,
    worth: input.worth,
  };
}

// Chart y-axis max: a round number (1, 2, 2.5, 5 × 10ⁿ) in RM
export function niceMax(valueRM: number): number {
  if (valueRM <= 0) return 100;
  const base = 10 ** Math.floor(Math.log10(valueRM));
  for (const step of [1, 2, 2.5, 5, 10]) {
    if (valueRM <= step * base) return step * base;
  }
  return 10 * base;
}

// 1250 → "1,250"; when the max is 10,000+ the whole axis uses K (12500 → "12.5K")
export function axisText(valueRM: number, maxRM: number): string {
  if (maxRM >= 10000 && valueRM > 0) return `${+(valueRM / 1000).toFixed(1)}K`;
  return `${+valueRM.toFixed(2)}`.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}
