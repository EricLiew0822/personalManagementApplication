// Demo data: the last 6 months of income, spending, investments and debts
// Dates are relative to today, so the current month always has data
// Account balance = opening + every transaction, so the numbers always reconcile
import {
  Debt,
  Holding,
  MoneyAccount,
  NetWorthSnapshot,
  RecurringItem,
  TransactionType,
  addMonthsToKey,
  monthKey,
  monthlyDate,
} from "../hooks/moneyShared";
import { firstDueOnOrAfter } from "./recurring";

export type SampleTransaction = {
  key: string;
  type: TransactionType;
  title: string;
  amountSen: number;
  category: string;
  date: string;
  accountId: string;
  toAccountId: string | null;
  holdingId: string | null;
  recurringId: string | null;
  isRecurring: boolean;
  oneOff: boolean;
  units: number | null;
  costChangeSen: number | null;
};

export type SampleData = {
  accounts: Omit<MoneyAccount, "createdAt">[];
  transactions: SampleTransaction[];
  recurring: Omit<RecurringItem, "createdAt">[];
  holdings: Omit<Holding, "createdAt">[];
  debts: Omit<Debt, "createdAt">[];
  snapshots: Omit<NetWorthSnapshot, "createdAt">[];
};

// Fixed ids: loading twice overwrites instead of duplicating
const BANK = "sample-bank";
const EWALLET = "sample-ewallet";
const CASH = "sample-cash";
const SHARE = "sample-share";
const ASB = "sample-asb";

const OPENING: Record<string, number> = { [BANK]: 180000, [EWALLET]: 8000, [CASH]: 15000 };

const SHARE_PRICE_SEN = 980; // 30 shares a month at RM9.80 each
const SHARE_UNITS = 30;

const PTPTN_NOW = 1180000;
const PTPTN_MONTHLY = 15000;

type Row = [day: number, title: string, rm: number, category: string, account: string];

// 6 months of daily spending, oldest first (varied so the charts show change)
const DAILY: Row[][] = [
  [
    [3, "Groceries", 182.4, "Groceries", BANK],
    [5, "Nasi lemak", 8.5, "Food & Drinks", CASH],
    [9, "Grab ride", 22, "Transport", EWALLET],
    [14, "Dinner with friends", 64.9, "Food & Drinks", EWALLET],
    [19, "Cinema", 38, "Entertainment", EWALLET],
    [24, "Petrol", 90, "Transport", BANK],
  ],
  [
    [2, "Groceries", 156.2, "Groceries", BANK],
    [6, "Textbooks", 145, "Education", BANK],
    [11, "Petrol", 85, "Transport", BANK],
    [15, "Family dinner", 118.6, "Food & Drinks", BANK],
    [21, "Clinic", 75, "Health", BANK],
    [27, "Cafe", 26.5, "Food & Drinks", EWALLET],
  ],
  [
    [2, "Groceries", 210.3, "Groceries", BANK],
    [7, "New shoes", 239, "Shopping", BANK],
    [12, "Grab ride", 35, "Transport", EWALLET],
    [16, "Concert ticket", 180, "Entertainment", BANK],
    [22, "Hotpot", 72.8, "Food & Drinks", EWALLET],
    [26, "Petrol", 95, "Transport", BANK],
  ],
  [
    [4, "Groceries", 168.9, "Groceries", BANK],
    [8, "Lunch", 15.5, "Food & Drinks", CASH],
    [13, "Bus ticket", 45, "Transport", EWALLET],
    [18, "Phone cover", 32, "Shopping", EWALLET],
    [23, "Dinner", 58.4, "Food & Drinks", EWALLET],
  ],
  [
    [2, "Groceries", 194.7, "Groceries", BANK],
    [6, "Laptop repair", 420, "Shopping", BANK],
    [10, "Petrol", 100, "Transport", BANK],
    [15, "Birthday dinner", 136, "Food & Drinks", BANK],
    [20, "Online course", 99, "Education", BANK],
    [25, "Cafe", 31.9, "Food & Drinks", EWALLET],
  ],
  [
    [1, "Groceries", 88.6, "Groceries", BANK],
    [1, "Breakfast", 9.5, "Food & Drinks", CASH],
    [2, "Lunch", 18.9, "Food & Drinks", EWALLET],
    [4, "Petrol", 80, "Transport", BANK],
    [8, "Groceries", 120.4, "Groceries", BANK],
    [12, "Dinner", 66, "Food & Drinks", EWALLET],
    [17, "Movie night", 42, "Entertainment", EWALLET],
    [22, "Gift", 110, "Shopping", BANK],
    [26, "Clinic", 60, "Health", BANK],
  ],
];

const sen = (rm: number) => Math.round(rm * 100);

export function buildSampleData(today: string): SampleData {
  const thisMonth = monthKey(today);
  const transactions: SampleTransaction[] = [];

  const add = (
    month: string,
    index: number,
    day: number,
    t: Pick<SampleTransaction, "type" | "title" | "amountSen" | "category" | "accountId"> &
      Partial<SampleTransaction>,
  ) => {
    const [y, m] = month.split("-").map(Number);
    const date = monthlyDate(y, m - 1, day);
    if (date > today) return; // skip anything not yet happened
    transactions.push({
      toAccountId: null,
      holdingId: null,
      recurringId: null,
      isRecurring: false,
      oneOff: false,
      units: null,
      costChangeSen: null,
      ...t,
      key: `sample-${month}-${String(index).padStart(2, "0")}`,
      date,
    });
  };

  DAILY.forEach((rows, i) => {
    const month = addMonthsToKey(thisMonth, i - (DAILY.length - 1));
    let n = 0;
    add(month, n++, 1, { type: "income", title: "Salary", amountSen: sen(2600), category: "Salary", accountId: BANK, recurringId: "sample-salary", isRecurring: true });
    add(month, n++, 1, { type: "expense", title: "Room rent", amountSen: sen(650), category: "Rent", accountId: BANK, recurringId: "sample-rent", isRecurring: true });
    add(month, n++, 1, { type: "transfer", title: "Top up e-wallet", amountSen: sen(200), category: "", accountId: BANK, toAccountId: EWALLET });
    add(month, n++, 5, { type: "expense", title: "Phone bill", amountSen: sen(58), category: "Bills & Utilities", accountId: BANK, recurringId: "sample-phone", isRecurring: true });
    add(month, n++, 7, { type: "expense", title: "PTPTN repayment", amountSen: PTPTN_MONTHLY, category: "Debt Repayment", accountId: BANK, recurringId: "sample-ptptn-bill", isRecurring: true });
    add(month, n++, 10, { type: "investBuy", title: "Buy shares", amountSen: SHARE_UNITS * SHARE_PRICE_SEN, category: "Investment", accountId: BANK, holdingId: SHARE, units: SHARE_UNITS, costChangeSen: SHARE_UNITS * SHARE_PRICE_SEN });
    if (i % 2 === 1) {
      add(month, n++, 18, { type: "income", title: "Part-time tutoring", amountSen: sen(350), category: "Part-time", accountId: EWALLET });
    }
    rows.forEach(([day, title, rm, category, accountId]) => {
      add(month, n++, day, { type: "expense", title, amountSen: sen(rm), category, accountId, oneOff: title === "Laptop repair" });
    });
  });

  // Account balance as of a given day
  const balancesAt = (date: string) => {
    const b: Record<string, number> = { ...OPENING };
    for (const t of transactions) {
      if (t.date > date) continue;
      if (t.type === "income" || t.type === "investSell") b[t.accountId] += t.amountSen;
      else b[t.accountId] -= t.amountSen;
      if (t.type === "transfer" && t.toAccountId) b[t.toAccountId] += t.amountSen;
    }
    return b;
  };
  const unitsAt = (date: string) =>
    transactions.reduce((s, t) => s + (t.holdingId === SHARE && t.date <= date ? t.units ?? 0 : 0), 0);

  const balances = balancesAt(today);
  const shareUnits = unitsAt(today);

  const accounts: SampleData["accounts"] = [
    { key: BANK, name: "Maybank", accountType: "bank", balanceSen: balances[BANK], includeInForecast: true },
    { key: EWALLET, name: "TNG eWallet", accountType: "ewallet", balanceSen: balances[EWALLET], includeInForecast: true },
    { key: CASH, name: "Cash", accountType: "cash", balanceSen: balances[CASH], includeInForecast: true },
  ];

  // Next due date is always after today so the app doesn't keep showing "due" prompts
  const recurring = (
    key: string,
    kind: RecurringItem["kind"],
    title: string,
    rm: number,
    category: string,
    dayOfMonth: number,
  ): SampleData["recurring"][number] => {
    const [y, m] = thisMonth.split("-").map(Number);
    const due = firstDueOnOrAfter("monthly", dayOfMonth, 1, today);
    return {
      key,
      kind,
      title,
      amountSen: sen(rm),
      accountId: BANK,
      category,
      frequency: "monthly",
      dayOfMonth,
      dayOfWeek: 1,
      nextDueDate: due > today ? due : monthlyDate(y, m, dayOfMonth),
      endDate: null,
      source: "user",
      active: true,
      deleted: false,
    };
  };

  const shareMv = (units: number) => Math.round(units * 10.45 * 100);
  const ASB_SEN = 300000;

  const snapshots: SampleData["snapshots"] = [];
  for (let i = DAILY.length - 1; i >= 1; i--) {
    const key = addMonthsToKey(thisMonth, -i);
    const [y, m] = key.split("-").map(Number);
    const end = monthlyDate(y, m - 1, 31);
    const cashSen = Object.values(balancesAt(end)).reduce((s, v) => s + v, 0);
    const investmentsSen = shareMv(unitsAt(end)) + ASB_SEN;
    const debtsSen = PTPTN_NOW + PTPTN_MONTHLY * i;
    snapshots.push({ key, cashSen, investmentsSen, debtsSen, netWorthSen: cashSen + investmentsSen - debtsSen });
  }

  return {
    accounts,
    transactions,
    recurring: [
      recurring("sample-salary", "income", "Salary", 2600, "Salary", 1),
      recurring("sample-rent", "bill", "Room rent", 650, "Rent", 1),
      recurring("sample-phone", "bill", "Phone bill", 58, "Bills & Utilities", 5),
      recurring("sample-ptptn-bill", "bill", "PTPTN repayment", PTPTN_MONTHLY / 100, "Debt Repayment", 7),
    ],
    holdings: [
      {
        key: SHARE, name: "Sample share", assetType: "stock", symbol: "", quantity: shareUnits,
        totalCostSen: shareUnits * SHARE_PRICE_SEN, currentPrice: 10.45, priceSource: "manual",
        priceUpdatedAt: 0, realisedPLSen: 0,
      },
      {
        key: ASB, name: "ASB", assetType: "asb", symbol: "", quantity: ASB_SEN / 100,
        totalCostSen: ASB_SEN, currentPrice: 1, priceSource: "fixed", priceUpdatedAt: 0, realisedPLSen: 0,
      },
    ],
    debts: [
      {
        key: "sample-ptptn", name: "PTPTN", debtType: "ptptn", balanceSen: PTPTN_NOW, annualRate: 1,
        minPaymentType: "fixed", minPaymentSen: PTPTN_MONTHLY, minPaymentPercent: 5, lastPaidAt: 0, active: true,
      },
    ],
    snapshots,
  };
}
