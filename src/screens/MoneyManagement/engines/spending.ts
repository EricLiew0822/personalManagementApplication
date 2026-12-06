// Engine A – Spending Analyser
// Average daily variable spending (ADS)
//   D = 0           → ADS = E (the user's own daily estimate)
//   D ≥ 14          → ADS = V ÷ D
//   0 < D < 14      → ADS = w × (V ÷ D) + (1 − w) × E, w = D ÷ 14
// V = non-recurring expenses over the last 30 days (recurring bills are already deducted by Engine B on their
// due dates); transfer / investBuy / investSell are not spending
// Large one-off expenses (e.g. a RM1,500 laptop) are excluded too, else the forecast is too pessimistic (finding 1);
// backtesting gave the lowest P5 error this way, without dropping normal high-spend days like a trimmed mean
import { MoneyTransaction, addDays, diffDays } from "../hooks/moneyShared";

export const ADS_WINDOW_DAYS = 30;
export const COLD_START_DAYS = 14;

export type SpendingResult = {
  adsSen: number; // rounded to sen
  variableTotalSen: number; // V
  oneOffExcludedSen: number; // one-off spending excluded in these 30 days
  historyDays: number; // D
  weight: number; // w (0–1)
  method: "estimate" | "blended" | "actual";
  topCategories: { category: string; amountSen: number }[];
};

export function analyseSpending(
  transactions: MoneyTransaction[],
  dailyEstimateSen: number,
  today: string,
): SpendingResult {
  // D: days from the first record to today (max 30)
  let firstDate: string | null = null;
  for (const t of transactions) {
    if (t.date && t.date <= today && (!firstDate || t.date < firstDate)) {
      firstDate = t.date;
    }
  }
  const historyDays = firstDate
    ? Math.min(ADS_WINDOW_DAYS, diffDays(firstDate, today) + 1)
    : 0;

  const windowStart = addDays(today, -(ADS_WINDOW_DAYS - 1));
  const byCategory = new Map<string, number>();
  let variableTotalSen = 0;
  let oneOffExcludedSen = 0;
  for (const t of transactions) {
    if (t.type !== "expense" || t.isRecurring) continue;
    if (t.date < windowStart || t.date > today) continue;
    if (t.oneOff) {
      oneOffExcludedSen += t.amountSen;
      continue;
    }
    variableTotalSen += t.amountSen;
    const cat = t.category || "Others";
    byCategory.set(cat, (byCategory.get(cat) ?? 0) + t.amountSen);
  }

  let adsSen: number;
  let weight: number;
  let method: SpendingResult["method"];
  if (historyDays === 0) {
    // No records: use the estimate (also avoids dividing by 0)
    adsSen = dailyEstimateSen;
    weight = 0;
    method = "estimate";
  } else if (historyDays >= COLD_START_DAYS) {
    adsSen = variableTotalSen / historyDays;
    weight = 1;
    method = "actual";
  } else {
    weight = historyDays / COLD_START_DAYS;
    adsSen =
      weight * (variableTotalSen / historyDays) + (1 - weight) * dailyEstimateSen;
    method = "blended";
  }

  const topCategories = [...byCategory.entries()]
    .map(([category, amountSen]) => ({ category, amountSen }))
    .sort((a, b) => b.amountSen - a.amountSen)
    .slice(0, 3);

  return {
    adsSen: Math.round(adsSen),
    variableTotalSen,
    oneOffExcludedSen,
    historyDays,
    weight,
    method,
    topCategories,
  };
}

// Unusually large expenses (≥ RM200 and ≥ 5× ADS) are suggested as one-off; the user can untick it
export const ONE_OFF_MIN_SEN = 20000;
export const ONE_OFF_ADS_MULTIPLE = 5;
export function shouldSuggestOneOff(amountSen: number | null, adsSen: number): boolean {
  if (amountSen === null || amountSen <= 0) return false;
  return amountSen >= Math.max(ONE_OFF_MIN_SEN, ONE_OFF_ADS_MULTIPLE * adsSen);
}
