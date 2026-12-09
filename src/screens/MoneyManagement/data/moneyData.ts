// Money Firestore reads and writes
// All data lives under users/{uid}:
//   users/{uid}.moneySettings (map)
//   users/{uid}/accounts, transactions, recurringItems, holdings, debts,
//              repaymentPlans, netWorthSnapshots, dashboardRecords (sub-collections)
// Balance-changing actions use a batched write: transaction + account balance (increment) + other docs succeed or fail together.
// Not runTransaction: transactions fail offline, while batched writes queue until online.
import { User } from "firebase/auth";
import {
  collection,
  doc,
  getDocsFromServer,
  increment,
  limit,
  query,
  setDoc,
  updateDoc,
  writeBatch,
  WriteBatch,
  deleteDoc,
  DocumentReference,
} from "firebase/firestore";
import { db } from "./moneyHost";
import {
  Debt,
  Holding,
  MoneySettings,
  MoneyTransaction,
  RecurringItem,
  RepaymentPlan,
  TransactionType,
} from "./moneyShared";
import { nextOccurrence } from "../engines/recurring";
import { allocateOneMonth, DebtInput } from "../engines/debt";
import { applyBuy, applySell } from "../engines/portfolio";
import { buildSampleData } from "../engines/sampleData";
import { DashboardRecord, SavedDashboardRecord } from "../engines/dashboardRecord";

export const MONEY_COLLECTIONS = [
  "accounts",
  "transactions",
  "recurringItems",
  "holdings",
  "debts",
  "repaymentPlans",
  "netWorthSnapshots",
  "dashboardRecords",
] as const;
export type MoneyCollection = (typeof MONEY_COLLECTIONS)[number];

export const userDoc = (uid: string) => doc(db, "users", uid);
export const moneyCol = (uid: string, name: MoneyCollection) =>
  collection(db, "users", uid, name);
export const moneyDoc = (uid: string, name: MoneyCollection, id: string) =>
  doc(db, "users", uid, name, id);
export const newMoneyDoc = (uid: string, name: MoneyCollection) =>
  doc(moneyCol(uid, name));

// Fixed doc ids: one active repayment plan per user, plus its recurring bill
export const PLAN_DOC_ID = "current";
export const PLAN_BILL_ID = "debtPlan";

// Wait up to 4 s for the server; offline, the batch stays queued and the UI already shows local data
export async function commitBatch(batch: WriteBatch): Promise<"saved" | "queued"> {
  const commit = batch.commit().then(() => "saved" as const);
  const timeout = new Promise<"queued">((resolve) =>
    setTimeout(() => resolve("queued"), 4000),
  );
  return Promise.race([commit, timeout]);
}

const accountRef = (uid: string, id: string) => moneyDoc(uid, "accounts", id);

// Effect of a transaction type on account balances (Table 2.1); sign = 1 applies, -1 reverts
function applyBalanceEffect(
  batch: WriteBatch,
  uid: string,
  t: {
    type: TransactionType;
    amountSen: number;
    accountId: string;
    toAccountId?: string | null;
  },
  sign: 1 | -1,
) {
  const a = t.amountSen * sign;
  if (!t.accountId) return;
  switch (t.type) {
    case "income":
    case "investSell":
      batch.update(accountRef(uid, t.accountId), { balanceSen: increment(a) });
      break;
    case "expense":
    case "investBuy":
      batch.update(accountRef(uid, t.accountId), { balanceSen: increment(-a) });
      break;
    case "transfer":
      batch.update(accountRef(uid, t.accountId), { balanceSen: increment(-a) });
      if (t.toAccountId) {
        batch.update(accountRef(uid, t.toAccountId), {
          balanceSen: increment(a),
        });
      }
      break;
  }
}

const createdUser = (user: User) => ({
  CreatedUserId: user.uid,
  CreatedUserName: user.displayName ?? "",
  CreatedUserPhoto: user.photoURL ?? "",
});

export type NewTransactionInput = {
  type: TransactionType;
  title: string;
  amountSen: number;
  category: string;
  note: string;
  date: string;
  accountId: string;
  toAccountId?: string | null;
  entryMethod?: "manual" | "receipt";
  oneOff?: boolean;
};

function transactionData(user: User, input: NewTransactionInput, extra: object = {}) {
  const now = Date.now();
  return {
    type: input.type,
    title: input.title,
    amountSen: input.amountSen,
    category: input.category,
    note: input.note,
    date: input.date,
    accountId: input.accountId,
    toAccountId: input.toAccountId ?? null,
    holdingId: null,
    recurringId: null,
    paidDueDate: null,
    isRecurring: false,
    debtAllocation: null,
    debtInterest: null,
    realisedPLSen: null,
    units: null,
    costChangeSen: null,
    entryMethod: input.entryMethod ?? "manual",
    oneOff: input.type === "expense" && input.oneOff === true,
    startDate: now,
    updatedDate: now,
    Comments: [],
    CreatedUser: createdUser(user),
    ...extra,
  };
}

// ======================= Settings =======================

export function saveSettings(uid: string, partial: Partial<MoneySettings>) {
  // merge: true only merges the given moneySettings fields; the rest of users/{uid} is untouched
  return setDoc(userDoc(uid), { moneySettings: partial }, { merge: true });
}

// ======================= Accounts =======================

export async function saveAccount(
  uid: string,
  id: string | null,
  data: {
    name: string;
    accountType: string;
    balanceSen: number;
    includeInForecast: boolean;
  },
) {
  if (id) {
    await updateDoc(accountRef(uid, id), data);
  } else {
    await setDoc(newMoneyDoc(uid, "accounts"), { ...data, createdAt: Date.now() });
  }
}

export const deleteAccount = (uid: string, id: string) =>
  deleteDoc(accountRef(uid, id));

// ======================= Transactions =======================

export async function addTransaction(
  uid: string,
  user: User,
  input: NewTransactionInput,
) {
  const batch = writeBatch(db);
  const ref = newMoneyDoc(uid, "transactions");
  batch.set(ref, transactionData(user, input));
  applyBalanceEffect(batch, uid, input, 1);
  const status = await commitBatch(batch);
  return { id: ref.id, status };
}

// Edit: revert the old balance effect, then apply the new one (same batch)
export async function updateTransaction(
  uid: string,
  old: MoneyTransaction,
  changes: {
    type: TransactionType;
    title: string;
    amountSen: number;
    category: string;
    note: string;
    date: string;
    accountId: string;
    toAccountId?: string | null;
    oneOff?: boolean;
  },
) {
  const batch = writeBatch(db);
  applyBalanceEffect(batch, uid, old, -1);
  applyBalanceEffect(batch, uid, changes, 1);
  batch.update(moneyDoc(uid, "transactions", old.key), {
    ...changes,
    toAccountId: changes.toAccountId ?? null,
    oneOff: changes.type === "expense" && changes.oneOff === true,
    updatedDate: Date.now(),
  });
  return commitBatch(batch);
}

// Delete: revert balances; debt-plan payments restore debt balances; investment transactions restore the holding;
// "Mark as paid" transactions roll the recurring due date back (only if nothing was paid after it)
// recurringItem / holdingExists come from the screen (Provider data); missing ones are skipped
export async function deleteTransaction(
  uid: string,
  t: MoneyTransaction,
  options: { recurringItem?: RecurringItem | null; holdingExists?: boolean } = {},
) {
  const { recurringItem, holdingExists = false } = options;
  const batch = writeBatch(db);
  applyBalanceEffect(batch, uid, t, -1);

  // Don't reactivate recurring items the user deleted (items that ended on their end date may reopen)
  if (recurringItem && !recurringItem.deleted && t.paidDueDate) {
    const after = nextOccurrence(recurringItem, t.paidDueDate) ?? t.paidDueDate;
    if (recurringItem.nextDueDate === after) {
      batch.update(moneyDoc(uid, "recurringItems", recurringItem.key), {
        nextDueDate: t.paidDueDate,
        active: true,
      });
    }
  }

  if (t.debtAllocation) {
    for (const [debtId, paid] of Object.entries(t.debtAllocation)) {
      const interest = t.debtInterest?.[debtId] ?? 0;
      batch.update(moneyDoc(uid, "debts", debtId), {
        balanceSen: increment(paid - interest),
      });
    }
  }
  // If the holding was deleted, only revert the account (updating a missing doc fails the whole batch)
  if (t.holdingId && t.units && holdingExists) {
    const ref = moneyDoc(uid, "holdings", t.holdingId);
    if (t.type === "investBuy") {
      batch.update(ref, {
        quantity: increment(-t.units),
        totalCostSen: increment(-(t.costChangeSen ?? 0)),
      });
    } else if (t.type === "investSell") {
      batch.update(ref, {
        quantity: increment(t.units),
        totalCostSen: increment(t.costChangeSen ?? 0),
        realisedPLSen: increment(-(t.realisedPLSen ?? 0)),
      });
    }
  }
  batch.delete(moneyDoc(uid, "transactions", t.key));
  return commitBatch(batch);
}

// ======================= Demo data =======================

// Only loads into a completely empty account so it never mixes with real data
// (asks the server, not the local cache, so offline doesn't look empty)
export async function loadSampleData(uid: string, user: User, today: string) {
  for (const name of MONEY_COLLECTIONS) {
    if (name === "dashboardRecords") continue; // derived data, not user data
    const snap = await getDocsFromServer(query(moneyCol(uid, name), limit(1)));
    if (!snap.empty) {
      throw new Error("This account already has money data. Sample data was not added.");
    }
  }

  const sample = buildSampleData(today);
  const now = Date.now();
  const batch = writeBatch(db);

  sample.accounts.forEach(({ key, ...data }, i) =>
    batch.set(moneyDoc(uid, "accounts", key), { ...data, createdAt: now + i }),
  );
  sample.transactions.forEach(({ key, ...t }, i) =>
    batch.set(
      moneyDoc(uid, "transactions", key),
      transactionData(user, { ...t, note: "Sample data" }, { ...t, startDate: now + i, updatedDate: now + i }),
    ),
  );
  sample.recurring.forEach(({ key, ...data }) =>
    batch.set(moneyDoc(uid, "recurringItems", key), { ...data, createdAt: now }),
  );
  sample.holdings.forEach(({ key, ...data }, i) =>
    batch.set(moneyDoc(uid, "holdings", key), { ...data, priceUpdatedAt: now, createdAt: now + i }),
  );
  sample.debts.forEach(({ key, ...data }) =>
    batch.set(moneyDoc(uid, "debts", key), { ...data, createdAt: now }),
  );
  sample.snapshots.forEach(({ key, ...data }) =>
    batch.set(moneyDoc(uid, "netWorthSnapshots", key), { ...data, createdAt: now }),
  );
  return commitBatch(batch);
}

// ======================= Recurring income / bills =======================

export type RecurringInput = Omit<
  RecurringItem,
  "key" | "createdAt" | "active" | "deleted"
>;

export async function saveRecurring(
  uid: string,
  id: string | null,
  data: RecurringInput,
) {
  if (id) {
    await updateDoc(moneyDoc(uid, "recurringItems", id), { ...data });
  } else {
    await setDoc(newMoneyDoc(uid, "recurringItems"), {
      ...data,
      active: true,
      deleted: false,
      createdAt: Date.now(),
    });
  }
}

// Soft delete: active = false (plus deleted = true) so past transactions can still find it
export const deactivateRecurring = (uid: string, id: string) =>
  updateDoc(moneyDoc(uid, "recurringItems", id), { active: false, deleted: true });

export const toDebtInput = (d: Debt): DebtInput => ({
  id: d.key,
  label: d.name,
  balanceSen: d.balanceSen,
  annualRate: d.annualRate,
  minPaymentType: d.minPaymentType,
  minPaymentSen: d.minPaymentSen,
  minPaymentPercent: d.minPaymentPercent,
});

// "Mark as paid": create the transaction (isRecurring = true) + account balance + next due date in one batch.
// For a debt-plan bill, split the payment across debts by the plan's rules and reduce their balances
export async function markRecurringPaid(
  uid: string,
  user: User,
  item: RecurringItem,
  options: {
    date: string;
    amountSen?: number;
    accountId?: string;
    plan?: RepaymentPlan | null;
    debts?: Debt[];
  },
) {
  const batch = writeBatch(db);
  const amountSenInput = options.amountSen ?? item.amountSen;
  const accountId = options.accountId || item.accountId;
  let amountSen = amountSenInput;
  let debtAllocation: Record<string, number> | null = null;
  let debtInterest: Record<string, number> | null = null;

  if (item.source === "debtPlan" && options.debts && options.debts.length > 0) {
    const debts = options.debts.filter((d) => d.active && d.balanceSen > 0);
    const inputs = debts.map(toDebtInput);
    const balances: Record<string, number> = {};
    for (const d of debts) balances[d.key] = d.balanceSen;
    const order =
      options.plan?.order.filter((id) => balances[id] !== undefined) ??
      inputs.map((d) => d.id);
    // Debts added after the plan go last
    for (const d of inputs) if (!order.includes(d.id)) order.push(d.id);

    const month = allocateOneMonth(inputs, balances, order, amountSenInput);
    debtAllocation = {};
    debtInterest = {};
    for (const [id, row] of Object.entries(month.perDebt)) {
      debtAllocation[id] = row.paymentSen;
      debtInterest[id] = row.interestSen;
      batch.update(moneyDoc(uid, "debts", id), {
        balanceSen: row.balanceSen,
        lastPaidAt: Date.now(),
      });
    }
    // Near payoff, the actual payment may be below budget
    amountSen = month.totalPaymentSen;
  }

  const ref = newMoneyDoc(uid, "transactions");
  const type: TransactionType = item.kind === "income" ? "income" : "expense";
  batch.set(
    ref,
    transactionData(
      user,
      {
        type,
        title: item.title,
        amountSen,
        category: item.category || (item.kind === "income" ? "Others" : "Bills & Utilities"),
        note: `Paid from schedule (due ${item.nextDueDate})`,
        date: options.date,
        accountId,
      },
      {
        recurringId: item.key,
        paidDueDate: item.nextDueDate,
        isRecurring: true,
        debtAllocation,
        debtInterest,
      },
    ),
  );
  applyBalanceEffect(batch, uid, { type, amountSen, accountId }, 1);

  // Update the next due date in the same batch so a bill is never "paid" with a stale due date
  const next = nextOccurrence(item, item.nextDueDate);
  const ended = !next || (item.endDate !== null && next > item.endDate);
  batch.update(moneyDoc(uid, "recurringItems", item.key), {
    nextDueDate: next ?? item.nextDueDate,
    active: !ended,
  });

  return commitBatch(batch);
}

// ======================= Investments =======================

export type HoldingInput = {
  name: string;
  assetType: Holding["assetType"];
  symbol: string;
  currentPrice: number;
  priceSource: Holding["priceSource"];
};

// Add a holding; with an account selected, also create an investBuy transaction and debit the account
export async function addHolding(
  uid: string,
  user: User,
  input: HoldingInput,
  purchase: {
    quantity: number;
    priceRM: number;
    feeSen: number;
    date: string;
    accountId: string | null;
  },
) {
  const batch = writeBatch(db);
  const holdingRef = newMoneyDoc(uid, "holdings");
  const buy = applyBuy({ quantity: 0, totalCostSen: 0 }, purchase.quantity, purchase.priceRM, purchase.feeSen);
  batch.set(holdingRef, {
    ...input,
    quantity: buy.quantity,
    totalCostSen: buy.totalCostSen,
    // API source: 0 forces a price fetch on the next refresh
    priceUpdatedAt: input.priceSource === "api" ? 0 : Date.now(),
    realisedPLSen: 0,
    createdAt: Date.now(),
  });
  if (purchase.accountId) {
    addInvestTransaction(batch, uid, user, holdingRef, {
      type: "investBuy",
      name: input.name,
      amountSen: buy.cashSen,
      units: purchase.quantity,
      costChangeSen: buy.totalCostSen,
      date: purchase.date,
      accountId: purchase.accountId,
    });
  }
  const status = await commitBatch(batch);
  return { id: holdingRef.id, status };
}

function addInvestTransaction(
  batch: WriteBatch,
  uid: string,
  user: User,
  holdingRef: DocumentReference,
  t: {
    type: "investBuy" | "investSell";
    name: string;
    amountSen: number;
    units: number;
    costChangeSen: number;
    realisedSen?: number;
    date: string;
    accountId: string;
  },
) {
  const ref = newMoneyDoc(uid, "transactions");
  batch.set(
    ref,
    transactionData(
      user,
      {
        type: t.type,
        title: `${t.type === "investBuy" ? "Buy" : "Sell"} ${t.name}`,
        amountSen: t.amountSen,
        category: "Investment",
        note: `${t.units} unit(s)`,
        date: t.date,
        accountId: t.accountId,
      },
      {
        holdingId: holdingRef.id,
        units: t.units,
        costChangeSen: t.costChangeSen,
        realisedPLSen: t.realisedSen ?? null,
      },
    ),
  );
  applyBalanceEffect(
    batch,
    uid,
    { type: t.type, amountSen: t.amountSen, accountId: t.accountId },
    1,
  );
}

export async function buyMore(
  uid: string,
  user: User,
  h: Holding,
  qty: number,
  priceRM: number,
  feeSen: number,
  date: string,
  accountId: string | null,
) {
  const batch = writeBatch(db);
  const ref = moneyDoc(uid, "holdings", h.key);
  const result = applyBuy(h, qty, priceRM, feeSen);
  batch.update(ref, {
    quantity: result.quantity,
    totalCostSen: result.totalCostSen,
  });
  if (accountId) {
    addInvestTransaction(batch, uid, user, ref, {
      type: "investBuy",
      name: h.name,
      amountSen: result.cashSen,
      units: qty,
      costChangeSen: result.cashSen,
      date,
      accountId,
    });
  }
  return commitBatch(batch);
}

export async function sellUnits(
  uid: string,
  user: User,
  h: Holding,
  qty: number,
  priceRM: number,
  feeSen: number,
  date: string,
  accountId: string | null,
) {
  const result = applySell(h, qty, priceRM, feeSen); // throws when overselling
  const batch = writeBatch(db);
  const ref = moneyDoc(uid, "holdings", h.key);
  batch.update(ref, {
    quantity: result.quantity,
    totalCostSen: result.totalCostSen,
    realisedPLSen: increment(result.realisedSen),
  });
  if (accountId) {
    addInvestTransaction(batch, uid, user, ref, {
      type: "investSell",
      name: h.name,
      amountSen: result.cashSen,
      units: qty,
      costChangeSen: h.totalCostSen - result.totalCostSen,
      realisedSen: result.realisedSen,
      date,
      accountId,
    });
  }
  const status = await commitBatch(batch);
  return { status, realisedSen: result.realisedSen };
}

// Price change (manual or API): only currentPrice / priceSource / priceUpdatedAt, no transaction
export const updateHoldingPrice = (
  uid: string,
  id: string,
  price: number,
  source: Holding["priceSource"],
) =>
  updateDoc(moneyDoc(uid, "holdings", id), {
    currentPrice: price,
    priceSource: source,
    priceUpdatedAt: Date.now(),
  });

export const updateHoldingInfo = (
  uid: string,
  id: string,
  data: Partial<Pick<Holding, "name" | "symbol" | "priceSource" | "priceUpdatedAt">>,
) => updateDoc(moneyDoc(uid, "holdings", id), data);

export const deleteHolding = (uid: string, id: string) =>
  deleteDoc(moneyDoc(uid, "holdings", id));

// ======================= Debts =======================

export type DebtInputData = Omit<Debt, "key" | "createdAt" | "lastPaidAt" | "active">;

export async function saveDebt(uid: string, id: string | null, data: DebtInputData) {
  if (id) {
    await updateDoc(moneyDoc(uid, "debts", id), { ...data });
  } else {
    await setDoc(newMoneyDoc(uid, "debts"), {
      ...data,
      active: true,
      lastPaidAt: 0,
      createdAt: Date.now(),
    });
  }
}

// Banks may compute interest slightly differently; users can set the balance from their statement
export const correctDebtBalance = (uid: string, id: string, balanceSen: number) =>
  updateDoc(moneyDoc(uid, "debts", id), { balanceSen });

export const deleteDebt = (uid: string, id: string) =>
  updateDoc(moneyDoc(uid, "debts", id), { active: false });

// Apply a repayment plan: save the plan + create/update a monthly bill (source = debtPlan, ends at payoff)
// The bill then appears in the cash-flow forecast (Innovation 3 → Innovation 1)
export async function applyRepaymentPlan(
  uid: string,
  plan: RepaymentPlan,
  firstDueDate: string,
) {
  const batch = writeBatch(db);
  batch.set(moneyDoc(uid, "repaymentPlans", PLAN_DOC_ID), plan);
  batch.set(moneyDoc(uid, "recurringItems", PLAN_BILL_ID), {
    kind: "bill",
    title: `Debt repayment plan (${plan.strategy})`,
    amountSen: plan.monthlyBudgetSen,
    accountId: plan.accountId,
    category: "Debt Repayment",
    frequency: "monthly",
    dayOfMonth: plan.dayOfMonth,
    dayOfWeek: 0,
    nextDueDate: firstDueDate,
    endDate: plan.debtFreeDate,
    source: "debtPlan",
    active: true,
    deleted: false,
    createdAt: Date.now(),
  });
  return commitBatch(batch);
}

export async function cancelRepaymentPlan(uid: string) {
  const batch = writeBatch(db);
  batch.delete(moneyDoc(uid, "repaymentPlans", PLAN_DOC_ID));
  batch.set(
    moneyDoc(uid, "recurringItems", PLAN_BILL_ID),
    { active: false, deleted: true },
    { merge: true },
  );
  return commitBatch(batch);
}

// ======================= Monthly Dashboard records =======================

export function writeDashboardRecords(
  uid: string,
  records: DashboardRecord[],
  saved: SavedDashboardRecord[],
) {
  const now = Date.now();
  const batch = writeBatch(db);
  records.forEach((record) =>
    batch.set(moneyDoc(uid, "dashboardRecords", record.month), {
      ...record,
      createdAt: saved.find((s) => s.month === record.month)?.createdAt ?? now,
      updatedAt: now,
    }),
  );
  return batch.commit();
}

// ======================= Net-worth snapshots =======================

export const writeNetWorthSnapshot = (
  uid: string,
  month: string,
  data: { netWorthSen: number; cashSen: number; investmentsSen: number; debtsSen: number },
) =>
  setDoc(moneyDoc(uid, "netWorthSnapshots", month), {
    ...data,
    createdAt: Date.now(),
  });
