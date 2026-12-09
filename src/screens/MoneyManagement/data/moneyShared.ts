// Shared Money module code: types, categories, money/date formatting, confirm dialogs
// All amounts are stored as integer sen (RM12.50 = 1250) and converted to RM only for display
import { Alert, Platform } from "react-native";
import { DocumentData } from "firebase/firestore";

// ======================= Types =======================

export type TransactionType =
  | "income"
  | "expense"
  | "transfer"
  | "investBuy"
  | "investSell";

export type AccountType = "cash" | "bank" | "ewallet";

export type MoneyAccount = {
  key: string;
  name: string;
  accountType: AccountType;
  balanceSen: number;
  includeInForecast: boolean;
  createdAt: number;
};

// A comment, stored in the transaction doc's Comments array
export type MoneyComment = {
  userId: string;
  userName: string;
  comment: string;
  createdAt: number;
};

export type MoneyTransaction = {
  key: string;
  type: TransactionType;
  title: string;
  amountSen: number;
  category: string;
  note: string;
  date: string; // "YYYY-MM-DD" (transaction date)
  accountId: string;
  toAccountId?: string | null; // transfer destination account
  holdingId?: string | null; // investBuy / investSell
  recurringId?: string | null; // set when created by "Mark as paid" on a recurring item
  paidDueDate?: string | null; // which due date was paid (used to roll the due date back on delete)
  isRecurring: boolean; // true = excluded from ADS
  debtAllocation?: Record<string, number> | null; // debt-plan payment split per debt (sen)
  debtInterest?: Record<string, number> | null; // that month's interest per debt (used to restore balances on delete)
  realisedPLSen?: number | null; // realised P/L for investSell
  units?: number | null; // units for investBuy / investSell
  costChangeSen?: number | null; // holding cost change (used to revert on delete)
  entryMethod: "manual" | "receipt";
  oneOff?: boolean; // large one-off expense (e.g. a laptop): excluded from ADS
  startDate: number; // creation time
  updatedDate: number;
  Comments: MoneyComment[];
  CreatedUser?: {
    CreatedUserId: string;
    CreatedUserName?: string | null;
    CreatedUserPhoto?: string | null;
  };
};

export type RecurringKind = "income" | "bill";
export type Frequency = "monthly" | "weekly" | "once";

export type RecurringItem = {
  key: string;
  kind: RecurringKind;
  title: string;
  amountSen: number;
  accountId: string;
  category: string;
  frequency: Frequency;
  dayOfMonth: number; // 1–31 (monthly)
  dayOfWeek: number; // 0=Sun … 6=Sat (weekly)
  nextDueDate: string; // "YYYY-MM-DD"
  endDate: string | null;
  source: "user" | "debtPlan";
  active: boolean; // false = deleted by the user, or past its end date
  deleted: boolean; // true = deleted by the user (must not be reopened when deleting old payments)
  createdAt: number;
};

export type AssetType = "stock" | "unitTrust" | "asb" | "gold" | "crypto";
export type PriceSource = "api" | "manual" | "fixed";

export type Holding = {
  key: string;
  name: string;
  assetType: AssetType;
  symbol: string; // e.g. 1155.KLSE, bitcoin
  quantity: number; // may be fractional (unit trust, crypto, gold grams)
  totalCostSen: number; // includes fees
  currentPrice: number; // RM / unit, unrounded (unit trusts have 4 decimals)
  priceSource: PriceSource;
  priceUpdatedAt: number; // ms; 0 = never updated
  realisedPLSen: number; // cumulative realised P/L
  createdAt: number;
};

export type DebtType = "creditCard" | "carLoan" | "ptptn" | "personal" | "other";

export type Debt = {
  key: string;
  name: string;
  debtType: DebtType;
  balanceSen: number;
  annualRate: number; // % p.a.
  minPaymentType: "fixed" | "percent";
  minPaymentSen: number; // fixed: monthly amount; percent: floor amount
  minPaymentPercent: number; // used for percent, e.g. 5
  lastPaidAt: number;
  active: boolean;
  createdAt: number;
};

export type RepaymentPlan = {
  strategy: "avalanche" | "snowball";
  monthlyBudgetSen: number;
  order: string[]; // repayment order of debt ids
  months: number;
  totalInterestSen: number;
  debtFreeDate: string;
  accountId: string;
  dayOfMonth: number;
  createdAt: number;
};

export type NetWorthSnapshot = {
  key: string; // "YYYY-MM"
  netWorthSen: number;
  cashSen: number;
  investmentsSen: number;
  debtsSen: number;
  createdAt: number;
};

export type MoneySettings = {
  safetyLevelSen: number;
  dailyEstimateSen: number;
  currency: "MYR";
  lastSnapshotMonth: string;
  aiConsent: boolean;
  aiUsage: { date: string; count: number };
  lastWarningKey: string;
};

export const defaultSettings: MoneySettings = {
  safetyLevelSen: 10000, // RM100
  dailyEstimateSen: 2500, // RM25
  currency: "MYR",
  lastSnapshotMonth: "",
  aiConsent: false,
  aiUsage: { date: "", count: 0 },
  lastWarningKey: "",
};

// ======================= Firestore → types =======================

const num = (v: unknown, fallback = 0) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
};
const str = (v: unknown, fallback = "") =>
  typeof v === "string" ? v : fallback;

export function toAccount(id: string, d: DocumentData): MoneyAccount {
  return {
    key: id,
    name: str(d.name, "Account"),
    accountType: (["cash", "bank", "ewallet"].includes(d.accountType)
      ? d.accountType
      : "cash") as AccountType,
    balanceSen: Math.round(num(d.balanceSen)),
    includeInForecast: d.includeInForecast !== false,
    createdAt: num(d.createdAt),
  };
}

export function toMoneyTransaction(
  id: string,
  d: DocumentData,
): MoneyTransaction {
  const types: TransactionType[] = [
    "income",
    "expense",
    "transfer",
    "investBuy",
    "investSell",
  ];
  return {
    key: id,
    type: types.includes(d.type) ? d.type : "expense",
    title: str(d.title),
    amountSen: Math.round(num(d.amountSen)),
    category: str(d.category),
    note: str(d.note),
    date: str(d.date) || dateFromMs(num(d.startDate, Date.now())),
    accountId: str(d.accountId),
    toAccountId: d.toAccountId ?? null,
    holdingId: d.holdingId ?? null,
    recurringId: d.recurringId ?? null,
    paidDueDate: d.paidDueDate ?? null,
    isRecurring: d.isRecurring === true,
    debtAllocation: d.debtAllocation ?? null,
    debtInterest: d.debtInterest ?? null,
    realisedPLSen: d.realisedPLSen ?? null,
    units: d.units ?? null,
    costChangeSen: d.costChangeSen ?? null,
    entryMethod: d.entryMethod === "receipt" ? "receipt" : "manual",
    oneOff: d.oneOff === true,
    startDate: num(d.startDate),
    updatedDate: num(d.updatedDate),
    Comments: toMoneyComments(d.Comments),
    CreatedUser: d.CreatedUser ?? undefined,
  };
}

// Convert the Firestore Comments array to MoneyComment[], sorted by time
export function toMoneyComments(value: unknown): MoneyComment[] {
  if (!Array.isArray(value)) return [];

  return value
    .filter((item) => item && typeof item === "object")
    .map((item) => ({
      userId: String(item.userId ?? ""),
      userName: String(item.userName ?? ""),
      comment: String(item.comment ?? ""),
      createdAt: Number(item.createdAt) || 0,
    }))
    .sort((a, b) => a.createdAt - b.createdAt);
}

export function toRecurring(id: string, d: DocumentData): RecurringItem {
  return {
    key: id,
    kind: d.kind === "income" ? "income" : "bill",
    title: str(d.title),
    amountSen: Math.round(num(d.amountSen)),
    accountId: str(d.accountId),
    category: str(d.category),
    frequency: (["monthly", "weekly", "once"].includes(d.frequency)
      ? d.frequency
      : "monthly") as Frequency,
    dayOfMonth: num(d.dayOfMonth, 1),
    dayOfWeek: num(d.dayOfWeek, 1),
    nextDueDate: str(d.nextDueDate),
    endDate: d.endDate ? String(d.endDate) : null,
    source: d.source === "debtPlan" ? "debtPlan" : "user",
    active: d.active !== false,
    deleted: d.deleted === true,
    createdAt: num(d.createdAt),
  };
}

export function toHolding(id: string, d: DocumentData): Holding {
  return {
    key: id,
    name: str(d.name),
    assetType: (["stock", "unitTrust", "asb", "gold", "crypto"].includes(
      d.assetType,
    )
      ? d.assetType
      : "stock") as AssetType,
    symbol: str(d.symbol),
    quantity: num(d.quantity),
    totalCostSen: Math.round(num(d.totalCostSen)),
    currentPrice: num(d.currentPrice),
    priceSource: (["api", "manual", "fixed"].includes(d.priceSource)
      ? d.priceSource
      : "manual") as PriceSource,
    priceUpdatedAt: num(d.priceUpdatedAt),
    realisedPLSen: Math.round(num(d.realisedPLSen)),
    createdAt: num(d.createdAt),
  };
}

export function toDebt(id: string, d: DocumentData): Debt {
  return {
    key: id,
    name: str(d.name),
    debtType: (["creditCard", "carLoan", "ptptn", "personal", "other"].includes(
      d.debtType,
    )
      ? d.debtType
      : "other") as DebtType,
    balanceSen: Math.round(num(d.balanceSen)),
    annualRate: num(d.annualRate),
    minPaymentType: d.minPaymentType === "percent" ? "percent" : "fixed",
    minPaymentSen: Math.round(num(d.minPaymentSen)),
    minPaymentPercent: num(d.minPaymentPercent, 5),
    lastPaidAt: num(d.lastPaidAt),
    active: d.active !== false,
    createdAt: num(d.createdAt),
  };
}

export function toSettings(d: DocumentData | undefined): MoneySettings {
  const s = d ?? {};
  return {
    safetyLevelSen: Math.round(num(s.safetyLevelSen, defaultSettings.safetyLevelSen)),
    dailyEstimateSen: Math.round(
      num(s.dailyEstimateSen, defaultSettings.dailyEstimateSen),
    ),
    currency: "MYR",
    lastSnapshotMonth: str(s.lastSnapshotMonth),
    aiConsent: s.aiConsent === true,
    aiUsage: {
      date: str(s.aiUsage?.date),
      count: num(s.aiUsage?.count),
    },
    lastWarningKey: str(s.lastWarningKey),
  };
}

// ======================= Money =======================

let activeCurrencySymbol = "RM";
let activeCurrencyLocale = "en-MY";

export function setActiveCurrencyDisplay(symbol: string, locale: string): void {
  activeCurrencySymbol = symbol.trim() || "RM";
  activeCurrencyLocale = locale.trim() || "en-MY";
}

export function getActiveCurrencyDisplay(): { symbol: string; locale: string } {
  return {
    symbol: activeCurrencySymbol,
    locale: activeCurrencyLocale,
  };
}

// User input "12.5" → 1250 sen; null if invalid
export function parseSen(input: string): number | null {
  const cleaned = input.replace(/,/g, "").trim();
  if (!/^-?\d+(\.\d{0,2})?$/.test(cleaned)) return null;
  return Math.round(Number(cleaned) * 100);
}

// 1250 → "12.50" (for TextInput)
export const senToInput = (sen: number) => (sen / 100).toFixed(2);

// 1250 → "RM 12.50"; -8500 → "-RM 85.00" (follows active display currency & locale)
export function formatSen(sen: number): string {
  const abs = Math.abs(Math.round(sen)) / 100;
  const text = abs.toLocaleString(activeCurrencyLocale, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return `${sen < 0 ? "-" : ""}${activeCurrencySymbol} ${text}`;
}

// Legacy formatter (takes RM)
export const formatRM = (value: number) => formatSen(Math.round(value * 100));

// Prices may have 4 decimals (unit trusts)
export function formatPrice(price: number): string {
  const decimals = price !== 0 && Math.abs(price) < 10 ? 4 : 2;
  return `${activeCurrencySymbol} ${price.toLocaleString(activeCurrencyLocale, {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}`;
}

export const formatPercent = (value: number) =>
  `${value >= 0 ? "" : "-"}${Math.abs(value).toFixed(2)}%`;

// ======================= Dates (local "YYYY-MM-DD" throughout) =======================

const pad = (n: number) => String(n).padStart(2, "0");

export function toDateStr(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export const dateFromMs = (ms: number) => toDateStr(new Date(ms));

export const todayStr = () => toDateStr(new Date());

export function parseDate(s: string): Date {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

export function isValidDateStr(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = parseDate(s);
  return toDateStr(d) === s;
}

export function addDays(s: string, n: number): string {
  const d = parseDate(s);
  d.setDate(d.getDate() + n);
  return toDateStr(d);
}

// b − a in days
export function diffDays(a: string, b: string): number {
  const ms = parseDate(b).getTime() - parseDate(a).getTime();
  return Math.round(ms / 86400000);
}

export const daysInMonth = (year: number, month0: number) =>
  new Date(year, month0 + 1, 0).getDate();

// Month-end clamp: a 31st item lands on the 30th in April and the 28th/29th in February
export function monthlyDate(year: number, month0: number, dayOfMonth: number) {
  // month0 may be outside 0–11; Date normalises it
  const first = new Date(year, month0, 1);
  const y = first.getFullYear();
  const m = first.getMonth();
  const day = Math.min(dayOfMonth, daysInMonth(y, m));
  return toDateStr(new Date(y, m, day));
}

export const monthKey = (s: string) => s.slice(0, 7); // "YYYY-MM"

export function addMonthsToKey(key: string, n: number): string {
  const [y, m] = key.split("-").map(Number);
  const d = new Date(y, m - 1 + n, 1);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
}

const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];
export const MONTH_NAMES = MONTHS;

// "2026-12-18" → "18 Dec"
export function shortDate(s: string): string {
  const d = parseDate(s);
  return `${d.getDate()} ${MONTHS[d.getMonth()]}`;
}

// "2026-12-18" → "18 Dec 2026"
export function longDate(s: string): string {
  const d = parseDate(s);
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}

// "2027-05" → "May 2027"
export function monthLabel(key: string): string {
  const [y, m] = key.split("-").map(Number);
  return `${MONTHS[(m || 1) - 1]} ${y}`;
}

export const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

// ======================= Categories and options =======================

export const expenseCategories = [
  { label: "Food & Drinks", value: "Food & Drinks" },
  { label: "Groceries", value: "Groceries" },
  { label: "Transport", value: "Transport" },
  { label: "Shopping", value: "Shopping" },
  { label: "Bills & Utilities", value: "Bills & Utilities" },
  { label: "Rent", value: "Rent" },
  { label: "Entertainment", value: "Entertainment" },
  { label: "Education", value: "Education" },
  { label: "Health", value: "Health" },
  { label: "Debt Repayment", value: "Debt Repayment" },
  { label: "Others", value: "Others" },
];

export const incomeCategories = [
  { label: "Salary", value: "Salary" },
  { label: "Part-time", value: "Part-time" },
  { label: "Allowance", value: "Allowance" },
  { label: "PTPTN", value: "PTPTN" },
  { label: "Gift", value: "Gift" },
  { label: "Investment", value: "Investment" },
  { label: "Others", value: "Others" },
];

export const expenseCategoryNames = expenseCategories.map((c) => c.value);

export const accountTypeOptions = [
  { label: "Cash", value: "cash" },
  { label: "Bank", value: "bank" },
  { label: "E-wallet", value: "ewallet" },
];

export const accountTypeIcon: Record<AccountType, string> = {
  cash: "cash-outline",
  bank: "business-outline",
  ewallet: "phone-portrait-outline",
};

export const assetTypeOptions = [
  { label: "Bursa share", value: "stock" },
  { label: "Unit trust", value: "unitTrust" },
  { label: "ASB", value: "asb" },
  { label: "Gold (grams)", value: "gold" },
  { label: "Cryptocurrency", value: "crypto" },
];

export const assetTypeLabel: Record<AssetType, string> = {
  stock: "Shares",
  unitTrust: "Unit trusts",
  asb: "ASB",
  gold: "Gold",
  crypto: "Crypto",
};

export const assetTypeColor: Record<AssetType, string> = {
  stock: "#3366FF",
  unitTrust: "#8E44AD",
  asb: "#16A085",
  gold: "#F1C40F",
  crypto: "#E67E22",
};

export const debtTypeOptions = [
  { label: "Credit card", value: "creditCard" },
  { label: "Car loan", value: "carLoan" },
  { label: "PTPTN", value: "ptptn" },
  { label: "Personal loan", value: "personal" },
  { label: "Other", value: "other" },
];

export const debtTypeLabel: Record<DebtType, string> = {
  creditCard: "Credit card",
  carLoan: "Car loan",
  ptptn: "PTPTN",
  personal: "Personal loan",
  other: "Other debt",
};

// Defaults per debt type (users can change them to match their statement)
// Credit card: BNM max 18% p.a., minimum 5% or RM50 (whichever is higher)
// PTPTN: ujrah 1% p.a.; car loans signed after June 2026 use reducing balance
export const debtDefaults: Record<
  DebtType,
  {
    annualRate: number;
    minPaymentType: "fixed" | "percent";
    minPaymentSen: number;
    minPaymentPercent: number;
  }
> = {
  creditCard: {
    annualRate: 18,
    minPaymentType: "percent",
    minPaymentSen: 5000,
    minPaymentPercent: 5,
  },
  carLoan: {
    annualRate: 4.5,
    minPaymentType: "fixed",
    minPaymentSen: 0,
    minPaymentPercent: 5,
  },
  ptptn: {
    annualRate: 1,
    minPaymentType: "fixed",
    minPaymentSen: 0,
    minPaymentPercent: 5,
  },
  personal: {
    annualRate: 8,
    minPaymentType: "fixed",
    minPaymentSen: 0,
    minPaymentPercent: 5,
  },
  other: {
    annualRate: 0,
    minPaymentType: "fixed",
    minPaymentSen: 0,
    minPaymentPercent: 5,
  },
};

export const transactionTypeLabel: Record<TransactionType, string> = {
  income: "Income",
  expense: "Expense",
  transfer: "Transfer",
  investBuy: "Invest (buy)",
  investSell: "Invest (sell)",
};

// ======================= Dialogs =======================

// Confirm before deleting. Native uses Alert; web Alert has no buttons, so window.confirm is used
export function confirmAction(
  title: string,
  message: string,
  onConfirm: () => void,
  confirmText = "Delete",
) {
  if (Platform.OS === "web") {
    if (window.confirm(`${title}\n\n${message}`)) onConfirm();
    return;
  }

  Alert.alert(title, message, [
    { text: "Cancel", style: "cancel" },
    {
      text: confirmText,
      style: confirmText === "Delete" ? "destructive" : "default",
      onPress: onConfirm,
    },
  ]);
}

// Promise-returning version (e.g. AI consent)
export function askConfirm(
  title: string,
  message: string,
  confirmText = "OK",
): Promise<boolean> {
  return new Promise((resolve) => {
    if (Platform.OS === "web") {
      resolve(window.confirm(`${title}\n\n${message}`));
      return;
    }
    Alert.alert(
      title,
      message,
      [
        { text: "Cancel", style: "cancel", onPress: () => resolve(false) },
        { text: confirmText, onPress: () => resolve(true) },
      ],
      { cancelable: true, onDismiss: () => resolve(false) },
    );
  });
}

export function showMessage(title: string, message?: string) {
  if (Platform.OS === "web") {
    window.alert(message ? `${title}\n\n${message}` : title);
    return;
  }
  Alert.alert(title, message);
}

export const errorText = (error: unknown) =>
  error instanceof Error ? error.message : "Unknown error";
