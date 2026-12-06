// Engine C – Portfolio & Net Worth Calculator (Innovation 2)
// MV = quantity × currentPrice (rounded to sen only at the end)
// P/L = MV − totalCost; P/L% = P/L ÷ totalCost × 100 (shows "–" when totalCost = 0)
// Buy more (weighted average cost): totalCost += q × p + fee; quantity += q
// Sell: avgCost = totalCost ÷ quantity; realised = qₛ × (pₛ − avgCost) − fee;
//       totalCost −= qₛ × avgCost; quantity −= qₛ
// Net worth = Σ account balances + Σ MV − Σ debt balances
import {
  AssetType,
  Debt,
  Holding,
  MoneyAccount,
  MoneyTransaction,
  monthKey,
} from "../hooks/moneyShared";

export const marketValueSen = (h: Pick<Holding, "quantity" | "currentPrice">) =>
  Math.round(h.quantity * h.currentPrice * 100);

export function holdingPL(h: Holding) {
  const mv = marketValueSen(h);
  const pl = mv - h.totalCostSen;
  const plPercent = h.totalCostSen > 0 ? (pl / h.totalCostSen) * 100 : null;
  const avgCost = h.quantity > 0 ? h.totalCostSen / 100 / h.quantity : 0; // RM / unit
  return { mvSen: mv, plSen: pl, plPercent, avgCost };
}

// Figures after buying more
export function applyBuy(
  h: Pick<Holding, "quantity" | "totalCostSen">,
  qty: number,
  priceRM: number,
  feeSen: number,
) {
  const costSen = Math.round(qty * priceRM * 100) + feeSen;
  return {
    quantity: roundQty(h.quantity + qty),
    totalCostSen: h.totalCostSen + costSen,
    cashSen: costSen, // taken from the account
  };
}

// Figures after selling; throws when selling more than held
export function applySell(
  h: Pick<Holding, "quantity" | "totalCostSen">,
  qty: number,
  priceRM: number,
  feeSen: number,
) {
  if (qty > h.quantity + 1e-9) {
    throw new Error("You can't sell more units than you hold");
  }
  const avgCostSen = h.quantity > 0 ? h.totalCostSen / h.quantity : 0;
  // Rounding (finding 7): real cash movements (buy cost, sell proceeds) round to sen;
  // average cost is not rounded; realised P/L = proceeds − cost removed, so the three always add up
  const remaining = roundQty(h.quantity - qty);
  const proceedsSen = Math.round(qty * priceRM * 100) - feeSen;
  // Selling everything removes the whole cost, leaving no sen residue
  const costRemovedSen = remaining <= 0 ? h.totalCostSen : Math.round(qty * avgCostSen);
  const realisedSen = proceedsSen - costRemovedSen;
  return {
    quantity: remaining,
    totalCostSen: h.totalCostSen - costRemovedSen,
    cashSen: proceedsSen, // paid into the account
    realisedSen,
  };
}

// Avoids float errors like 0.1 + 0.2 (quantities have at most 8 decimals)
export const roundQty = (q: number) => Math.round(q * 1e8) / 1e8;

export type AllocationSlice = {
  assetType: AssetType;
  mvSen: number;
  percent: number;
};

export function allocation(holdings: Holding[]): AllocationSlice[] {
  // Group by assetType
  const grouped = holdings.reduce<Record<string, number>>((acc, h) => {
    acc[h.assetType] = (acc[h.assetType] ?? 0) + marketValueSen(h);
    return acc;
  }, {});
  const total = Object.values(grouped).reduce((s, v) => s + v, 0);
  if (total <= 0) return [];
  return Object.entries(grouped)
    .filter(([, mv]) => mv > 0)
    .map(([assetType, mvSen]) => ({
      assetType: assetType as AssetType,
      mvSen,
      percent: (mvSen / total) * 100,
    }))
    .sort((a, b) => b.mvSen - a.mvSen);
}

export function portfolioTotals(holdings: Holding[]) {
  let mvSen = 0;
  let costSen = 0;
  let realisedSen = 0;
  for (const h of holdings) {
    mvSen += marketValueSen(h);
    costSen += h.totalCostSen;
    realisedSen += h.realisedPLSen;
  }
  return { mvSen, costSen, plSen: mvSen - costSen, realisedSen };
}

export function netWorth(
  accounts: MoneyAccount[],
  holdings: Holding[],
  debts: Debt[],
) {
  const cashSen = accounts.reduce((s, a) => s + a.balanceSen, 0);
  const investmentsSen = holdings.reduce((s, h) => s + marketValueSen(h), 0);
  const debtsSen = debts
    .filter((d) => d.active)
    .reduce((s, d) => s + Math.max(d.balanceSen, 0), 0);
  return {
    cashSen,
    investmentsSen,
    debtsSen,
    netWorthSen: cashSen + investmentsSen - debtsSen,
  };
}

// Per month: income I, spending E, net investment Inv = buys − sells; saved = I − E − Inv
export function monthlyFlow(transactions: MoneyTransaction[], month: string) {
  let incomeSen = 0;
  let spentSen = 0;
  let investedSen = 0;
  for (const t of transactions) {
    if (monthKey(t.date) !== month) continue;
    if (t.type === "income") incomeSen += t.amountSen;
    else if (t.type === "expense") spentSen += t.amountSen;
    else if (t.type === "investBuy") investedSen += t.amountSen;
    else if (t.type === "investSell") investedSen -= t.amountSen;
  }
  const savedSen = incomeSen - spentSen - investedSen;
  const pct = (v: number) => (incomeSen > 0 ? (v / incomeSen) * 100 : null);
  return {
    month,
    incomeSen,
    spentSen,
    investedSen,
    savedSen,
    spentPct: pct(spentSen),
    investedPct: pct(investedSen),
    savedPct: pct(savedSen),
  };
}
