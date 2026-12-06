// Engine D – Debt Repayment Planner (Innovation 3)
// Each month: interest = round(b × r ÷ 1200); add interest → pay each minimum → the rest goes in priority order
// avalanche = highest rate first; snowball = smallest balance first
// Simulates at most 600 months (50 years), so the loop always ends

export type DebtInput = {
  id: string;
  label: string;
  balanceSen: number;
  annualRate: number; // % p.a.
  minPaymentType: "fixed" | "percent";
  minPaymentSen: number; // fixed amount, or the floor for percent
  minPaymentPercent: number;
};

export type Strategy = "avalanche" | "snowball";

export type MonthRow = {
  month: number;
  perDebt: Record<
    string,
    { interestSen: number; paymentSen: number; balanceSen: number }
  >;
  totalPaymentSen: number;
};

export type SimulationResult = {
  strategy: Strategy;
  budgetSen: number;
  canRepay: boolean; // false = balance remains after 600 months
  months: number;
  totalInterestSen: number;
  payoffMonth: Record<string, number>; // debt id → month it is paid off
  order: string[];
  schedule: MonthRow[];
};

export const MAX_MONTHS = 600;

export const monthlyInterest = (balanceSen: number, annualRate: number) =>
  Math.round((balanceSen * annualRate) / 1200);

// Minimum payment: fixed amount, or "x% of balance, but not below the floor" (credit card: max(5%, RM50))
export function minPayment(d: DebtInput, balanceSen: number): number {
  if (d.minPaymentType === "percent") {
    return Math.max(
      Math.round((balanceSen * d.minPaymentPercent) / 100),
      d.minPaymentSen,
    );
  }
  return d.minPaymentSen;
}

// Minimum payment does not cover interest → paying only the minimum never reduces the balance
export function minimumDoesNotReduce(d: DebtInput): boolean {
  if (d.balanceSen <= 0) return false;
  return minPayment(d, d.balanceSen) <= (d.balanceSen * d.annualRate) / 1200;
}

export const totalMinimumSen = (debts: DebtInput[]) =>
  debts
    .filter((d) => d.balanceSen > 0)
    .reduce((s, d) => s + Math.min(minPayment(d, d.balanceSen), d.balanceSen), 0);

export function sortForStrategy(debts: DebtInput[], strategy: Strategy) {
  return [...debts].sort((a, b) =>
    strategy === "avalanche"
      ? b.annualRate - a.annualRate || a.balanceSen - b.balanceSen
      : a.balanceSen - b.balanceSen || b.annualRate - a.annualRate,
  );
}

// One month's allocation (shared by the simulation and "Mark as paid" so both agree)
export function allocateOneMonth(
  debts: DebtInput[],
  balances: Record<string, number>,
  order: string[],
  budgetSen: number,
): {
  perDebt: Record<
    string,
    { interestSen: number; paymentSen: number; balanceSen: number }
  >;
  totalPaymentSen: number;
  totalInterestSen: number;
} {
  const perDebt: Record<
    string,
    { interestSen: number; paymentSen: number; balanceSen: number }
  > = {};
  let pool = budgetSen;
  let totalInterestSen = 0;

  // 1. Add interest
  for (const d of debts) {
    const b = balances[d.id] ?? 0;
    if (b <= 0) continue;
    const i = monthlyInterest(b, d.annualRate);
    perDebt[d.id] = { interestSen: i, paymentSen: 0, balanceSen: b + i };
    totalInterestSen += i;
  }
  // 2. Pay minimums
  for (const d of debts) {
    const row = perDebt[d.id];
    if (!row) continue;
    const p = Math.min(minPayment(d, row.balanceSen), row.balanceSen, Math.max(pool, 0));
    row.balanceSen -= p;
    row.paymentSen += p;
    pool -= p;
  }
  // 3. Remaining money in priority order (a paid-off debt's minimum rolls over to the next)
  for (const id of order) {
    const row = perDebt[id];
    if (!row || row.balanceSen <= 0 || pool <= 0) continue;
    const extra = Math.min(pool, row.balanceSen);
    row.balanceSen -= extra;
    row.paymentSen += extra;
    pool -= extra;
  }

  const totalPaymentSen = Object.values(perDebt).reduce(
    (s, r) => s + r.paymentSen,
    0,
  );
  return { perDebt, totalPaymentSen, totalInterestSen };
}

export function simulate(
  debts: DebtInput[],
  budgetSen: number,
  strategy: Strategy,
): SimulationResult {
  const active = debts.filter((d) => d.balanceSen > 0);
  const order = sortForStrategy(active, strategy).map((d) => d.id);
  const balances: Record<string, number> = {};
  for (const d of active) balances[d.id] = d.balanceSen;

  const payoffMonth: Record<string, number> = {};
  const schedule: MonthRow[] = [];
  let t = 0;
  let totalInterestSen = 0;

  const anyLeft = () => active.some((d) => balances[d.id] > 0);

  while (anyLeft() && t < MAX_MONTHS) {
    t++;
    const month = allocateOneMonth(active, balances, order, budgetSen);
    totalInterestSen += month.totalInterestSen;
    for (const [id, row] of Object.entries(month.perDebt)) {
      balances[id] = row.balanceSen;
      if (row.balanceSen <= 0 && payoffMonth[id] === undefined) {
        payoffMonth[id] = t;
      }
    }
    schedule.push({
      month: t,
      perDebt: month.perDebt,
      totalPaymentSen: month.totalPaymentSen,
    });
  }

  return {
    strategy,
    budgetSen,
    canRepay: !anyLeft(),
    months: t,
    totalInterestSen,
    payoffMonth,
    order,
    schedule,
  };
}

// Payoff month for a single debt when paying only the minimum (shown on the debt list)
// Credit-card minimums are a % of balance and shrink with it, so recompute each month
export function payoffWithMinimum(d: DebtInput): { canRepay: boolean; months: number; totalInterestSen: number } {
  let balance = d.balanceSen;
  let months = 0;
  let totalInterestSen = 0;
  while (balance > 0 && months < MAX_MONTHS) {
    months++;
    const interest = monthlyInterest(balance, d.annualRate);
    totalInterestSen += interest;
    balance += interest;
    const pay = Math.min(minPayment(d, balance), balance);
    if (pay <= 0) break;
    balance -= pay;
  }
  return { canRepay: balance <= 0, months, totalInterestSen };
}
