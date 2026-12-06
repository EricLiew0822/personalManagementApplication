// Price update service (part of Engine C)
// Scheduled Firebase jobs need Cloud Functions (paid Blaze plan), so the app fetches prices on open / pull-to-refresh:
//   Crypto: CoinGecko /simple/price, one request for all, vs_currencies = myr (at most every 15 min)
//   Bursa stocks: EODHD close price (free 20 calls/day, so each stock at most once a day)
//         (Tested 2026-12-02: free tier returns .KLSE closes, but EODHD sends no CORS header, so only the mobile app can fetch; web is blocked)
//   Gold: API Ninjas (USD / troy oz) × Frankfurter USD→MYR ÷ 31.1035 = RM / gram
//         (free /v1/goldprice is the latest COMEX futures close, usually within 1% of spot; /v1/goldspot is paid)
// On failure or rate limit: keep the old price; the screen shows the last update time
import { writeBatch } from "firebase/firestore";
import { db } from "../hooks/moneyHost";
import {
  API_NINJAS_KEY,
  COINGECKO_DEMO_KEY,
  EODHD_API_KEY,
} from "../hooks/moneyApiKeys";
import { Holding, dateFromMs, todayStr } from "../hooks/moneyShared";
import { commitBatch, moneyDoc } from "../hooks/moneyData";

export const TROY_OUNCE_GRAMS = 31.1035;
const CRYPTO_REFRESH_MS = 15 * 60 * 1000;
export const UNIT_TRUST_STALE_DAYS = 7;

async function fetchJson(url: string, headers: Record<string, string> = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);
  try {
    const res = await fetch(url, { headers, signal: controller.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

// Whether this holding needs a fresh price now
export function needsRefresh(h: Holding, force: boolean, now = Date.now()): boolean {
  if (h.priceSource !== "api") return false;
  // All gold shares one gold price; no symbol needed
  if (h.assetType !== "gold" && !h.symbol.trim()) return false;
  if (h.assetType === "crypto") {
    return force || now - h.priceUpdatedAt > CRYPTO_REFRESH_MS;
  }
  // Stocks and gold use daily closes, so once a day is enough (also respects EODHD's 20/day limit)
  return h.priceUpdatedAt === 0 || dateFromMs(h.priceUpdatedAt) !== todayStr();
}

export async function fetchCryptoPrices(ids: string[]): Promise<Record<string, number>> {
  if (ids.length === 0) return {};
  const unique = [...new Set(ids.map((s) => s.trim().toLowerCase()))];
  const url = `https://api.coingecko.com/api/v3/simple/price?ids=${encodeURIComponent(
    unique.join(","),
  )}&vs_currencies=myr`;
  const headers: Record<string, string> = COINGECKO_DEMO_KEY
    ? { "x-cg-demo-api-key": COINGECKO_DEMO_KEY }
    : {};
  const json = await fetchJson(url, headers);
  const result: Record<string, number> = {};
  for (const id of unique) {
    const price = Number(json?.[id]?.myr);
    if (Number.isFinite(price) && price > 0) result[id] = price;
  }
  return result;
}

export async function fetchBursaPrice(symbol: string): Promise<number> {
  if (!EODHD_API_KEY) throw new Error("No EODHD API key");
  const url = `https://eodhd.com/api/eod/${encodeURIComponent(
    symbol.trim().toUpperCase(),
  )}?api_token=${EODHD_API_KEY}&fmt=json&filter=last_close`;
  const json = await fetchJson(url);
  const price = Number(typeof json === "object" && json !== null ? json.close : json);
  if (!Number.isFinite(price) || price <= 0) throw new Error("No price");
  return price;
}

export async function fetchGoldPricePerGram(): Promise<number> {
  if (!API_NINJAS_KEY) throw new Error("No API Ninjas key");
  const [gold, fx] = await Promise.all([
    fetchJson("https://api.api-ninjas.com/v1/goldprice", {
      "X-Api-Key": API_NINJAS_KEY,
    }),
    fetchJson("https://api.frankfurter.dev/v1/latest?base=USD&symbols=MYR"),
  ]);
  const usdPerOz = Number(gold?.price);
  const usdToMyr = Number(fx?.rates?.MYR);
  if (!(usdPerOz > 0) || !(usdToMyr > 0)) throw new Error("No gold price");
  return (usdPerOz * usdToMyr) / TROY_OUNCE_GRAMS;
}

export type PriceRefreshResult = {
  updated: number;
  failed: string[]; // holding names
  checked: number;
};

export async function refreshPrices(
  uid: string,
  holdings: Holding[],
  force = false,
): Promise<PriceRefreshResult> {
  const due = holdings.filter((h) => needsRefresh(h, force));
  const newPrices: Record<string, number> = {};
  const failed: string[] = [];

  // Crypto: one request
  const cryptos = due.filter((h) => h.assetType === "crypto");
  if (cryptos.length > 0) {
    try {
      const prices = await fetchCryptoPrices(cryptos.map((h) => h.symbol));
      for (const h of cryptos) {
        const p = prices[h.symbol.trim().toLowerCase()];
        if (p) newPrices[h.key] = p;
        else failed.push(h.name);
      }
    } catch {
      failed.push(...cryptos.map((h) => h.name));
    }
  }

  // Stocks: one request each
  for (const h of due.filter((x) => x.assetType === "stock")) {
    try {
      newPrices[h.key] = await fetchBursaPrice(h.symbol);
    } catch {
      failed.push(h.name);
    }
  }

  // Gold: one price for all gold holdings
  const golds = due.filter((h) => h.assetType === "gold");
  if (golds.length > 0) {
    try {
      const perGram = await fetchGoldPricePerGram();
      for (const h of golds) newPrices[h.key] = perGram;
    } catch {
      failed.push(...golds.map((h) => h.name));
    }
  }

  const ids = Object.keys(newPrices);
  if (ids.length > 0) {
    // Write all new prices at once (batched write)
    const batch = writeBatch(db);
    const now = Date.now();
    for (const id of ids) {
      batch.update(moneyDoc(uid, "holdings", id), {
        currentPrice: newPrices[id],
        priceSource: "api",
        priceUpdatedAt: now,
      });
    }
    await commitBatch(batch);
  }

  return { updated: ids.length, failed, checked: due.length };
}

// Unit trusts have no free price source: remind after 7 days without an update
export function isPriceStale(h: Holding, now = Date.now()): boolean {
  if (h.priceSource !== "manual") return false;
  return now - h.priceUpdatedAt > UNIT_TRUST_STALE_DAYS * 86400000;
}
