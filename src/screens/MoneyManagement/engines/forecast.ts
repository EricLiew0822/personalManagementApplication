// Engine B – Cash-Flow Forecast Engine (Innovation 1)
// B(d) = B(d−1) + In(d) − Out(d) − ADS, d = 1 … N
// safe daily spending = min over d of (B₀ + recurring net up to day d − S) ÷ d
import { MoneyAccount, RecurringItem, addDays } from "../hooks/moneyShared";
import { occurrencesBetween } from "./recurring";

export const FORECAST_DAYS = 30;

export type ForecastEvent = {
  recurringId: string;
  title: string;
  kind: "income" | "bill";
  amountSen: number;
  overdue: boolean;
};

export type ForecastDay = {
  day: number; // 1 … N
  date: string;
  inSen: number;
  outSen: number;
  balanceSen: number; // B(d)
  events: ForecastEvent[];
};

export type ForecastState = "warning" | "shortfall" | "onTrack";

export type ForecastResult = {
  startBalanceSen: number; // B₀
  adsSen: number;
  safetyLevelSen: number;
  series: ForecastDay[];
  lowest: { date: string; balanceSen: number } | null;
  breach: { date: string; balanceSen: number } | null; // first day below S
  safeDailySen: number; // may be negative
  state: ForecastState;
  // state = shortfall: how far below S (and on which day) even with zero spending
  shortfall: { date: string; amountSen: number } | null;
  overdueCount: number;
};

export function runForecast(
  accounts: MoneyAccount[],
  recurringItems: RecurringItem[],
  safetyLevelSen: number,
  adsSen: number,
  today: string,
  days = FORECAST_DAYS,
): ForecastResult {
  const startBalanceSen = accounts
    .filter((a) => a.includeInForecast)
    .reduce((sum, a) => sum + a.balanceSen, 0);

  // Map: date → that day's recurring items (O(1) lookup)
  const events = new Map<string, ForecastEvent[]>();
  const add = (date: string, e: ForecastEvent) => {
    const list = events.get(date);
    if (list) list.push(e);
    else events.set(date, [e]);
  };

  const firstDay = addDays(today, 1);
  const lastDay = addDays(today, days);
  let overdueCount = 0;

  for (const item of recurringItems) {
    if (!item.active || !item.nextDueDate) continue;
    const base = {
      recurringId: item.key,
      title: item.title,
      kind: item.kind,
      amountSen: item.amountSen,
    };
    // Overdue items not yet marked paid go on day one so they aren't forgotten
    // (items due today are also unpaid, so they go on day one too, just not labelled overdue)
    if (item.nextDueDate <= today) {
      const overdue = item.nextDueDate < today;
      add(firstDay, { ...base, overdue });
      if (overdue) overdueCount++;
    }
    for (const date of occurrencesBetween(item, firstDay, lastDay)) {
      add(date, { ...base, overdue: false });
    }
  }

  const series: ForecastDay[] = [];
  let balance = startBalanceSen;
  let netScheduled = 0;
  let safe = Number.POSITIVE_INFINITY;
  let worstHeadroom = Number.POSITIVE_INFINITY; // min(B₀ + net − S)
  let worstHeadroomDate = firstDay;
  let lowest: ForecastResult["lowest"] = null;
  let breach: ForecastResult["breach"] = null;

  for (let d = 1; d <= days; d++) {
    const date = addDays(today, d);
    const dayEvents = events.get(date) ?? [];
    let inSen = 0;
    let outSen = 0;
    for (const e of dayEvents) {
      if (e.kind === "income") inSen += e.amountSen;
      else outSen += e.amountSen;
    }

    balance = balance + inSen - outSen - adsSen;
    netScheduled += inSen - outSen;

    const headroom = startBalanceSen + netScheduled - safetyLevelSen;
    safe = Math.min(safe, headroom / d);
    if (headroom < worstHeadroom) {
      worstHeadroom = headroom;
      worstHeadroomDate = date;
    }

    if (!lowest || balance < lowest.balanceSen) {
      lowest = { date, balanceSen: balance };
    }
    if (!breach && balance < safetyLevelSen) {
      breach = { date, balanceSen: balance };
    }

    series.push({ day: d, date, inSen, outSen, balanceSen: balance, events: dayEvents });
  }

  const safeDailySen = Math.floor(safe); // round down so it is truly "safe"
  let state: ForecastState = "onTrack";
  let shortfall: ForecastResult["shortfall"] = null;
  if (safeDailySen < 0) {
    state = "shortfall";
    shortfall = { date: worstHeadroomDate, amountSen: -worstHeadroom };
  } else if (breach) {
    state = "warning";
  }

  return {
    startBalanceSen,
    adsSen,
    safetyLevelSen,
    series,
    lowest,
    breach,
    safeDailySen,
    state,
    shortfall,
    overdueCount,
  };
}
