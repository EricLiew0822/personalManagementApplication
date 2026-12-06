// Numbers-and-dates-only summaries sent to the AI, plus the rule templates used when AI is unavailable
// Kept here (not in screens) so the evaluation script's test summaries match what the app really sends
import { Debt, debtTypeLabel, monthlyDate, parseDate } from "../hooks/moneyShared";
import { ForecastResult } from "./forecast";
import { SpendingResult } from "./spending";
import { SimulationResult, Strategy } from "./debt";
import { AdviceSummary, debtPlanTemplate, forecastTemplate } from "./ai";

export const toRM = (sen: number) => Math.round(sen) / 100;

// ======================= Cash-flow forecast =======================

export function scheduledTotals(f: ForecastResult) {
  let inSen = 0;
  let outSen = 0;
  for (const d of f.series) {
    inSen += d.inSen;
    outSen += d.outSen;
  }
  return { inSen, outSen };
}

export function buildForecastSummary(
  f: ForecastResult,
  spending: Pick<SpendingResult, "topCategories">,
): AdviceSummary {
  const totals = scheduledTotals(f);
  return {
    // State the scenario first so the AI doesn't treat average spending as a spending limit
    status:
      f.state === "onTrack"
        ? "stays above the safety level"
        : f.state === "warning"
          ? "falls below the safety level"
          : "below the safety level even with no extra spending",
    balanceToday: toRM(f.startBalanceSen),
    usualDailySpending: toRM(f.adsSen),
    safetyLevel: toRM(f.safetyLevelSen),
    // No "safe" daily amount exists during a shortfall, so omit it
    ...(f.state !== "shortfall" ? { safeDailySpending: toRM(Math.max(f.safeDailySen, 0)) } : {}),
    firstBelowSafety: f.breach?.date ?? null,
    balanceOnFirstBelowSafety: f.breach ? toRM(f.breach.balanceSen) : null,
    lowestBalance: f.lowest ? toRM(f.lowest.balanceSen) : null,
    lowestDate: f.lowest?.date ?? null,
    shortfallEvenWithNoSpending: f.shortfall ? toRM(f.shortfall.amountSen) : null,
    shortfallDate: f.shortfall?.date ?? null,
    scheduledIncomeNext30Days: toRM(totals.inSen),
    scheduledBillsNext30Days: toRM(totals.outSen),
    topSpendingCategories: spending.topCategories.map((t) => ({
      category: t.category,
      last30Days: toRM(t.amountSen),
    })),
  };
}

export function buildForecastTemplate(f: ForecastResult): string {
  return forecastTemplate({
    state: f.state,
    safetyLevel: toRM(f.safetyLevelSen),
    safeDaily: toRM(Math.max(f.safeDailySen, 0)),
    firstBelowSafety: f.breach?.date ?? null,
    lowest: f.lowest ? toRM(f.lowest.balanceSen) : 0,
    lowestDate: f.lowest?.date ?? null,
    shortfall: f.shortfall ? toRM(f.shortfall.amountSen) : null,
    shortfallDate: f.shortfall?.date ?? null,
  });
}

// ======================= Debt repayment plan =======================

// Month 1 is paid on firstDue; month t is t−1 months after firstDue
export function planMonthDate(firstDue: string, month: number, dayOfMonth: number) {
  const d = parseDate(firstDue);
  return monthlyDate(d.getFullYear(), d.getMonth() + month - 1, dayOfMonth);
}

export type DebtPlanSummaryInput = {
  chosen: SimulationResult;
  other: SimulationResult;
  whatIf: SimulationResult | null;
  extraSen: number;
  strategy: Strategy;
  debts: Pick<Debt, "key" | "debtType" | "annualRate" | "balanceSen">[];
  firstDue: string;
  dayOfMonth: number;
};

const strategyName = (s: Strategy) =>
  s === "avalanche" ? "highest interest first" : "smallest balance first";

export function buildDebtPlanSummary(input: DebtPlanSummaryInput): AdviceSummary {
  const { chosen, other, whatIf, extraSen, strategy, debts, firstDue, dayOfMonth } = input;
  return {
    strategy: strategyName(strategy),
    monthlyBudget: toRM(chosen.budgetSen),
    months: chosen.months,
    debtFreeDate: planMonthDate(firstDue, chosen.months, dayOfMonth),
    totalInterest: toRM(chosen.totalInterestSen),
    otherStrategy: strategyName(strategy === "avalanche" ? "snowball" : "avalanche"),
    otherStrategyMonths: other.months,
    otherStrategyTotalInterest: toRM(other.totalInterestSen),
    interestSavedVersusOther: toRM(other.totalInterestSen - chosen.totalInterestSen),
    monthsSavedVersusOther: other.months - chosen.months,
    payoffOrder: chosen.order.map((id) => {
      const d = debts.find((x) => x.key === id);
      return {
        debt: d ? debtTypeLabel[d.debtType] : "Debt",
        annualRatePercent: d?.annualRate ?? 0,
        balance: toRM(d?.balanceSen ?? 0),
        paidOffInMonth: chosen.payoffMonth[id] ?? null,
      };
    }),
    ...(whatIf && whatIf.canRepay
      ? {
          whatIfExtraPerMonth: toRM(extraSen),
          whatIfMonths: whatIf.months,
          whatIfMonthsSaved: chosen.months - whatIf.months,
          whatIfInterestSaved: toRM(chosen.totalInterestSen - whatIf.totalInterestSen),
        }
      : {}),
  };
}

export function buildDebtPlanTemplate(input: DebtPlanSummaryInput): string {
  const { chosen, other, strategy, debts, firstDue, dayOfMonth } = input;
  const first = debts.find((d) => d.key === chosen.order[0]);
  return debtPlanTemplate({
    strategy: strategy === "avalanche" ? "highest-interest-first" : "smallest-balance-first",
    monthlyBudget: toRM(chosen.budgetSen),
    months: chosen.months,
    debtFreeDate: planMonthDate(firstDue, chosen.months, dayOfMonth),
    totalInterest: toRM(chosen.totalInterestSen),
    otherStrategy: strategy === "avalanche" ? "smallest-balance-first" : "highest-interest-first",
    otherTotalInterest: toRM(other.totalInterestSen),
    interestSaved: toRM(other.totalInterestSen - chosen.totalInterestSen),
    firstDebtType: first ? debtTypeLabel[first.debtType] : "Debt",
  });
}
