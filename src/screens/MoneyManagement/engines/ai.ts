// Engine E – AI Assistant (Innovations 1 and 3)
// Calls Gemini directly from the app via Firebase AI Logic (free tier), no own server.
// Three features:
//   (1) Receipt scan → JSON {merchant, totalAmount, date, category}; only pre-fills the form, the user confirms before saving
//   (2) Category suggestion: local keywords first, Gemini only as fallback (saves quota)
//   (3) Plain-language advice: sends a numbers-and-dates summary only; every amount/date in the reply must appear in it,
//       otherwise the rule template is shown (unchecked AI text is never displayed)
// Max 20 AI requests per user per day (moneySettings.aiUsage)
import { Platform } from "react-native";
import * as SecureStore from "expo-secure-store";
import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import { callGeminiContent } from "../../../config/gemini";
import { GEMINI_MODELS, getMoneyGeminiApiKey } from "../hooks/moneyApiKeys";
import {
  MoneySettings,
  expenseCategoryNames,
  isValidDateStr,
  parseDate,
  shortDate,
  longDate,
  todayStr,
  MONTH_NAMES,
} from "../hooks/moneyShared";
import { saveSettings } from "../hooks/moneyData";

export const AI_DAILY_LIMIT = 20;
export const MAX_RECEIPT_RM = 10000;
export const AI_LABEL = "AI-generated, not financial advice";

// ======================= Shared =======================

type InlineImagePart = {
  type?: "inlineData";
  inlineData: { mimeType: string; data: string };
};
type GenerateRequest = string | (string | InlineImagePart)[];

function toGeminiParts(request: GenerateRequest) {
  const items = Array.isArray(request) ? request : [request];
  return items.map((item) =>
    typeof item === "string" ? { text: item } : { inlineData: item.inlineData }
  );
}

async function generateWithFallback(json: boolean, request: GenerateRequest) {
  const apiKey = getMoneyGeminiApiKey();
  if (!apiKey) {
    throw new Error(
      "Missing EXPO_PUBLIC_GEMINI_API_KEY in .env for Money Management AI."
    );
  }
  const result = await callGeminiContent({
    contents: [{ role: "user", parts: toGeminiParts(request) }],
    generationConfig: json ? { responseMimeType: "application/json" } : {},
    apiKeyOverride: apiKey,
    modelsOverride: GEMINI_MODELS,
  });
  return {
    response: {
      text: () => result.text,
    },
  };
}

export function aiRequestsLeft(settings: MoneySettings): number {
  const used = settings.aiUsage.date === todayStr() ? settings.aiUsage.count : 0;
  return Math.max(0, AI_DAILY_LIMIT - used);
}

// If quota remains, increment the count and return true; otherwise send nothing and leave the count unchanged
async function useQuota(uid: string, settings: MoneySettings): Promise<boolean> {
  const today = todayStr();
  const used = settings.aiUsage.date === today ? settings.aiUsage.count : 0;
  if (used >= AI_DAILY_LIMIT) return false;
  // Update the local settings object first so rapid taps on one screen count correctly
  settings.aiUsage = { date: today, count: used + 1 };
  saveSettings(uid, { aiUsage: settings.aiUsage }).catch(() => {});
  return true;
}

function stripFences(text: string): string {
  return text
    .trim()
    .replace(/^```(?:json)?/i, "")
    .replace(/```$/, "")
    .trim();
}

// ======================= (1) Receipt scan =======================

export type ReceiptDraft = {
  merchant: string;
  amountSen: number;
  date: string;
  dateAdjusted: boolean; // invalid or future AI date → set to today and ask the user to check
  category: string;
  categoryAdjusted: boolean;
};

// Resize to 1024 px on the long side, then base64 (the photo itself is not stored)
export async function prepareReceiptImage(uri: string): Promise<string> {
  const original = await ImageManipulator.manipulate(uri).renderAsync();
  const longer = Math.max(original.width, original.height);
  let context = ImageManipulator.manipulate(uri);
  if (longer > 1024) {
    context =
      original.width >= original.height
        ? context.resize({ width: 1024 })
        : context.resize({ height: 1024 });
  }
  const image = await context.renderAsync();
  const result = await image.saveAsync({
    format: SaveFormat.JPEG,
    compress: 0.7,
    base64: true,
  });
  if (!result.base64) throw new Error("Couldn't read the photo.");
  return result.base64;
}

// Malaysian receipts list many amounts (Subtotal, SST, Rounding, Total, Cash, Change),
// so the AI lists every labelled amount and the code picks the "Total / Jumlah" one
export function pickReceiptTotal(parsed: any): number | null {
  const amounts: { label: string; amount: number }[] = Array.isArray(parsed?.amounts)
    ? parsed.amounts
        .map((a: any) => ({ label: String(a?.label ?? ""), amount: Number(a?.amount) }))
        .filter((a: { amount: number }) => Number.isFinite(a.amount))
    : [];
  const totals = amounts.filter(
    (a) =>
      /\b(total|jumlah)\b/i.test(a.label) &&
      !/(sub|item|qty|quantity|saving|discount|diskaun|tax|sst|gst)/i.test(a.label),
  );
  if (totals.length > 0) {
    // With "Grand Total" / "Total Due" it is usually the last one
    return totals[totals.length - 1].amount;
  }
  const total = Number(parsed?.totalAmount);
  return Number.isFinite(total) ? total : null;
}

// Validate the AI JSON; return null if invalid
export function validateReceipt(parsed: any, today = todayStr()): ReceiptDraft | null {
  if (!parsed || typeof parsed !== "object") return null;
  const total = pickReceiptTotal(parsed);
  if (total === null || !(total > 0) || total > MAX_RECEIPT_RM) return null;

  let date = typeof parsed.date === "string" ? parsed.date.trim() : "";
  let dateAdjusted = false;
  if (!isValidDateStr(date) || date > today) {
    date = today;
    dateAdjusted = true;
  }

  let category = typeof parsed.category === "string" ? parsed.category : "";
  let categoryAdjusted = false;
  if (!expenseCategoryNames.includes(category)) {
    category = "Others";
    categoryAdjusted = true;
  }

  return {
    merchant: String(parsed.merchant ?? "").trim().slice(0, 60) || "Receipt",
    amountSen: Math.round(total * 100),
    date,
    dateAdjusted,
    category,
    categoryAdjusted,
  };
}

export type ScanResult =
  | { ok: true; draft: ReceiptDraft }
  | { ok: false; reason: string };

export async function scanReceipt(
  uid: string,
  settings: MoneySettings,
  base64Jpeg: string,
): Promise<ScanResult> {
  if (!(await useQuota(uid, settings))) {
    return { ok: false, reason: "Daily AI limit reached. Please enter the receipt manually." };
  }
  const prompt = `You read Malaysian shop receipts. Reply with JSON only, in this shape:
{"merchant": string, "date": "YYYY-MM-DD" or null, "amounts": [{"label": string, "amount": number}], "totalAmount": number, "category": string}
- "amounts": every labelled amount printed on the receipt (e.g. Subtotal, SST, Rounding Adj, Total, Cash, Change), amounts in RM as numbers.
- "totalAmount": the final amount payable (the TOTAL / JUMLAH line), not the cash paid and not the change.
- "category": exactly one of ${JSON.stringify(expenseCategoryNames)}.
If the image is not a readable receipt, reply {"error": "unreadable"}.`;
  try {
    const result = await generateWithFallback(true, [
      prompt,
      { type: "inlineData", inlineData: { mimeType: "image/jpeg", data: base64Jpeg } },
    ]);
    const text = stripFences(result.response.text());
    const parsed = JSON.parse(text);
    const draft = validateReceipt(parsed);
    if (!draft) return { ok: false, reason: "Couldn't read receipt. Please enter it manually." };
    return { ok: true, draft };
  } catch (error) {
    console.error("Receipt scan failed:", error);
    return { ok: false, reason: "Couldn't read receipt. Please enter it manually." };
  }
}

// ======================= (2) Category suggestion =======================

const KEYWORDS: [RegExp, string][] = [
  [/\b(nasi|mamak|roti|teh|kopi|kopitiam|mcd|mcdonald|kfc|grabfood|foodpanda|shopeefood|lunch|dinner|breakfast|makan|cafe|coffee|starbucks|zus|tealive|boba|restoran|restaurant|food|mee|bak kut teh|pizza|burger)\b/i, "Food & Drinks"],
  [/\b(lotus|tesco|aeon|jaya grocer|mydin|giant|99 speedmart|speedmart|family ?mart|7-?eleven|kk mart|grocer|groceries|village grocer|econsave|nsk)\b/i, "Groceries"],
  [/\b(grab|grabcar|petrol|shell|petronas|caltex|bhp|touch ?n ?go|tng|toll|parking|lrt|mrt|ktm|rapidkl|bus|taxi|car wash|service car)\b/i, "Transport"],
  [/\b(shopee|lazada|zalora|uniqlo|h&m|watsons|guardian|mr ?diy|ikea|shopping|clothes|shirt|shoes)\b/i, "Shopping"],
  [/\b(tnb|electric|electricity|water|syabas|air selangor|unifi|maxis|celcom|digi|umobile|u mobile|yes|internet|wifi|phone bill|postpaid|prepaid|reload|astro|netflix|spotify|subscription)\b/i, "Bills & Utilities"],
  [/\b(rent|sewa|room|hostel|rental)\b/i, "Rent"],
  [/\b(movie|cinema|gsc|tgv|mbo|game|steam|concert|karaoke|bowling|holiday|trip)\b/i, "Entertainment"],
  [/\b(book|books|popular|mph|tuition|course|exam|printing|stationery|fees|utar|class|udemy)\b/i, "Education"],
  [/\b(clinic|klinik|hospital|pharmacy|farmasi|caring|doctor|medicine|ubat|dental|gym)\b/i, "Health"],
  [/\b(ptptn|loan|credit card|instalment|ansuran)\b/i, "Debt Repayment"],
];

export function keywordCategory(text: string): string | null {
  for (const [regex, category] of KEYWORDS) {
    if (regex.test(text)) return category;
  }
  return null;
}

export async function suggestCategory(
  uid: string,
  settings: MoneySettings,
  text: string,
): Promise<{ category: string; source: "keyword" | "ai" } | null> {
  const trimmed = text.trim();
  if (!trimmed) return null;
  const local = keywordCategory(trimmed);
  if (local) return { category: local, source: "keyword" };

  if (!(await useQuota(uid, settings))) return null;
  try {
    const result = await generateWithFallback(
      true,
      `Classify this Malaysian personal expense note into exactly one category from ${JSON.stringify(
        expenseCategoryNames,
      )}. Reply JSON only: {"category": string}. Note: ${JSON.stringify(trimmed.slice(0, 120))}`,
    );
    const parsed = JSON.parse(stripFences(result.response.text()));
    const category = String(parsed?.category ?? "");
    return {
      category: expenseCategoryNames.includes(category) ? category : "Others",
      source: "ai",
    };
  } catch (error) {
    console.error("Category suggestion failed:", error);
    return null;
  }
}

// ======================= (3) Plain-language advice =======================

// The summary holds only numbers (RM, 2 dp) and dates (YYYY-MM-DD): no names, notes or account numbers
export type AdviceSummary = Record<string, unknown>;

export type AdviceResult = {
  text: string;
  source: "ai" | "template";
  reason?: string; // why the template was used
};

const MONTH_RE = MONTH_NAMES.join("|");

// Collect every number and date in the summary
// numbers: absolute values; negatives: values that are negative (a negative in the reply must be negative in the summary)
function collectAllowed(
  summary: unknown,
  numbers: Set<string>,
  dates: Set<string>,
  negatives: Set<string>,
) {
  if (typeof summary === "number" && Number.isFinite(summary)) {
    numbers.add(Math.abs(summary).toFixed(2));
    if (summary < 0) negatives.add(Math.abs(summary).toFixed(2));
    return;
  }
  if (typeof summary === "string") {
    if (isValidDateStr(summary)) {
      const d = parseDate(summary);
      dates.add(`${d.getDate()}-${d.getMonth() + 1}`);
    }
    return;
  }
  if (Array.isArray(summary)) {
    for (const v of summary) collectAllowed(v, numbers, dates, negatives);
    return;
  }
  if (summary && typeof summary === "object") {
    for (const v of Object.values(summary)) collectAllowed(v, numbers, dates, negatives);
  }
}

const BLOCKED = [
  /\b\d{4}\.KL(SE)?\b/i, // Bursa stock code
  /\bASB\b|\bASNB\b|amanah saham/i,
  /public mutual|tabung haji|principal|kenanga|stashaway|wahed|versa|kdi|rakuten/i,
  /bitcoin|ethereum|\bBTC\b|\bETH\b|dogecoin|solana/i,
  /maybank|cimb|rhb|hong leong|ambank|bank islam|bsn/i,
];

export function validateAdvice(
  reply: string,
  summary: AdviceSummary,
): { valid: boolean; problem?: string } {
  if (!reply.trim()) return { valid: false, problem: "empty reply" };
  const numbers = new Set<string>();
  const dates = new Set<string>();
  const negatives = new Set<string>();
  collectAllowed(summary, numbers, dates, negatives);

  // Amounts: RM 12.34, RM1,234, -RM85, RM -85.00 (negative only when the sign touches RM;
  // "- RM23.83" is a list bullet, not a negative)
  const amountRe = /(?:[-−](?=RM))?RM\s?[-−]?\s?[0-9][0-9,]*(\.[0-9]{1,2})?/gi;
  for (const match of reply.match(amountRe) ?? []) {
    const negative = /[-−]/.test(match);
    const value = Number(match.replace(/RM|,|\s|-|−/gi, ""));
    const key = Number.isFinite(value) ? value.toFixed(2) : "";
    if (!key || !numbers.has(key)) {
      return { valid: false, problem: `amount ${match} is not in the summary` };
    }
    // e.g. safety level is +RM100 but the AI wrote RM-100.00 → reject
    if (negative && !negatives.has(key)) {
      return { valid: false, problem: `amount ${match} has the wrong sign` };
    }
  }

  // Dates: "18 Dec" / "Dec 18" / "2026-12-18"
  const dayMonth = new RegExp(`\\b(\\d{1,2})\\s(${MONTH_RE})[a-z]*\\b`, "gi");
  const monthDay = new RegExp(`\\b(${MONTH_RE})[a-z]*\\s(\\d{1,2})\\b(?!\\d)`, "gi");
  const monthIndex = (m: string) =>
    MONTH_NAMES.findIndex((n) => n.toLowerCase() === m.slice(0, 3).toLowerCase()) + 1;
  const found: string[] = [];
  for (const m of reply.matchAll(dayMonth)) found.push(`${Number(m[1])}-${monthIndex(m[2])}`);
  for (const m of reply.matchAll(monthDay)) {
    // "May 2027" (month + year) is not a date; skip
    if (Number(m[2]) <= 31) found.push(`${Number(m[2])}-${monthIndex(m[1])}`);
  }
  for (const m of reply.matchAll(/\b(\d{4})-(\d{2})-(\d{2})\b/g)) {
    found.push(`${Number(m[3])}-${Number(m[2])}`);
  }
  for (const key of found) {
    if (!dates.has(key)) return { valid: false, problem: `date ${key} is not in the summary` };
  }

  for (const re of BLOCKED) {
    if (re.test(reply)) return { valid: false, problem: "mentions a financial product" };
  }
  return { valid: true };
}

// Simple djb2 hash used as the cache key
function hashText(text: string): string {
  let h = 5381;
  for (let i = 0; i < text.length; i++) h = ((h << 5) + h + text.charCodeAt(i)) | 0;
  return (h >>> 0).toString(16);
}

const memoryCache = new Map<string, string>();

async function readCache(key: string): Promise<string | null> {
  if (memoryCache.has(key)) return memoryCache.get(key)!;
  if (Platform.OS === "web") return null;
  try {
    const value = await SecureStore.getItemAsync(key);
    if (value) memoryCache.set(key, value);
    return value;
  } catch {
    return null;
  }
}

async function writeCache(key: string, value: string) {
  memoryCache.set(key, value);
  if (Platform.OS === "web") return;
  try {
    await SecureStore.setItemAsync(key, value.slice(0, 1800));
  } catch {
    // Cache failures are fine
  }
}

const ADVICE_RULES = `Rules:
- Use ONLY the numbers and dates in the JSON. Do not calculate or invent any other number.
- Write money as "RM" followed by the number exactly as given with 2 decimals (e.g. RM23.83).
- Keep the sign: write a minus sign only for numbers that are negative in the JSON (e.g. -RM85.00). The safety level is never negative.
- Each number means only what its JSON field name says; do not use a number for a different purpose.
- Write in plain everyday words. Never copy JSON field names or codes (such as annualRatePercent or totalInterest) into the text.
- Write dates as day and short month (e.g. 18 Dec).
- Do not name any bank, fund, stock, cryptocurrency or other investment product.
- Plain text, no markdown headings, at most 90 words.`;

export async function explainWithAI(
  uid: string,
  settings: MoneySettings,
  kind: "forecast" | "debtPlan",
  summary: AdviceSummary,
  template: string,
): Promise<AdviceResult> {
  const summaryText = JSON.stringify(summary);
  const cacheKey = `moneyAdvice_${kind}_${hashText(summaryText)}`;
  const cached = await readCache(cacheKey);
  if (cached) return { text: cached, source: "ai" };

  if (!(await useQuota(uid, settings))) {
    return { text: template, source: "template", reason: "Daily AI limit reached" };
  }

  const task =
    kind === "forecast"
      ? "You help a Malaysian university student understand their 30-day cash-flow forecast. Write one sentence that summarises the forecast (use the \"status\" field), then exactly three short practical tips, each on its own line starting with '- '. \"usualDailySpending\" is what the student normally spends per day; it is NOT a limit. Only \"safeDailySpending\" is a safe daily limit; if it is missing, do not suggest any daily spending limit."
      : "You explain a debt repayment plan to a Malaysian university student. Write one sentence explaining which debt is paid first and why, one sentence on the debt-free date and the interest saved compared with the other strategy, then two short practical tips, each on its own line starting with '- '.";

  try {
    const result = await generateWithFallback(
      false,
      `${task}\n${ADVICE_RULES}\nJSON:\n${summaryText}`,
    );
    const reply = result.response.text().trim();
    const check = validateAdvice(reply, summary);
    if (!check.valid) {
      console.warn("AI advice rejected:", check.problem);
      return { text: template, source: "template", reason: "AI reply failed the number check" };
    }
    await writeCache(cacheKey, reply);
    return { text: reply, source: "ai" };
  } catch (error) {
    console.error("AI advice failed:", error);
    return { text: template, source: "template", reason: "AI is not available right now" };
  }
}

// ======================= Rule templates (when AI is unavailable) =======================

const rm = (v: number) => `RM${Math.abs(v).toFixed(2)}`;
const signedRm = (v: number) => `${v < 0 ? "-" : ""}RM${Math.abs(v).toFixed(2)}`;

export function forecastTemplate(s: {
  state: "warning" | "shortfall" | "onTrack";
  safetyLevel: number;
  safeDaily: number;
  firstBelowSafety: string | null;
  lowest: number;
  lowestDate: string | null;
  shortfall: number | null;
  shortfallDate: string | null;
}): string {
  if (s.state === "warning" && s.firstBelowSafety && s.lowestDate) {
    return `Your balance is expected to fall below ${rm(s.safetyLevel)} on ${shortDate(
      s.firstBelowSafety,
    )} and reach ${signedRm(s.lowest)} on ${shortDate(s.lowestDate)}. Keep daily spending under ${rm(
      s.safeDaily,
    )} to stay above ${rm(s.safetyLevel)}.
- Record every small cash purchase so the forecast stays accurate.
- Delay purchases you do not need until after your next income.
- Check whether any bill or subscription can be paid later or cancelled.`;
  }
  if (s.state === "shortfall" && s.shortfall !== null && s.shortfallDate) {
    return `Even if you spend nothing extra, your balance would be ${rm(
      s.shortfall,
    )} below your safety level of ${rm(s.safetyLevel)} around ${shortDate(s.shortfallDate)}.
- Look for a bill that can be moved to after your next income.
- Consider extra income, such as part-time work, before that date.
- Lower the safety level only if you are sure you can manage with less.`;
  }
  return `Your balance stays above ${rm(s.safetyLevel)} for the next 30 days. You can spend up to ${rm(
    s.safeDaily,
  )} a day and still stay above it.
- Keep recording your spending so the forecast stays accurate.
- Move some of the spare money into savings early in the month.
- Review your recurring bills once a month.`;
}

export function debtPlanTemplate(s: {
  strategy: string;
  monthlyBudget: number;
  months: number;
  debtFreeDate: string;
  totalInterest: number;
  otherStrategy: string;
  otherTotalInterest: number;
  interestSaved: number;
  firstDebtType: string;
}): string {
  const compare =
    s.interestSaved > 0
      ? `This saves ${rm(s.interestSaved)} in interest compared with the ${s.otherStrategy} method.`
      : s.interestSaved < 0
        ? `The ${s.otherStrategy} method would cost ${rm(-s.interestSaved)} less in interest, but clears small debts sooner with this method.`
        : `Both methods cost the same interest for these debts.`;
  return `With ${rm(s.monthlyBudget)} a month using the ${s.strategy} method, the ${s.firstDebtType.toLowerCase()} is paid first and you will be debt-free in ${s.months} months (${longDate(
    s.debtFreeDate,
  )}), paying ${rm(s.totalInterest)} in interest. ${compare}
- Pay on time every month so the plan stays on schedule.
- Put any extra money towards the first debt in the order.`;
}
