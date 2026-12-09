import { TaskItem, TaskStep } from "../types/taskTypes";
import {
  callGeminiContent,
  getGeminiApiKey,
  getGeminiModels,
  hasGeminiApiKey,
} from "../../../config/gemini";

export const DAILY_CAPACITY_MINUTES = 480; // 09:00–17:00 effective working capacity (report r = 480 min)
const WORKDAY_START_MIN = 9 * 60; // 09:00
const WORKDAY_END_MIN = 18 * 60; // 18:00
const DEFAULT_AI_TIMEOUT_MS = 12000;

export type IntelligenceSource = "on-device" | "ai";

export type PriorityInsight = {
  taskKey: string;
  score: number;
  reason: string;
  suggestedMinutes: number;
  source: IntelligenceSource;
};

export type PriorityInsightsResult = {
  map: Record<string, PriorityInsight>;
  source: IntelligenceSource;
  note?: string;
  fingerprint: string;
  generatedAt: number;
};

export type FreeSlotRecommendation = {
  id: string;
  dateStr: string; // DD/MM/YYYY
  dayLabel: string; // e.g., "Today · Thu, 3 Dec"
  startTime: string; // HH:MM
  endTime: string; // HH:MM
  durationMinutes: number;
  dayLoadBeforeMinutes: number;
  dayLoadAfterMinutes: number;
  capacityMinutes: number;
  fitsBeforeDeadline: boolean;
  score: number;
  reason: string;
};

const SHORT_WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const SHORT_MONTHS = [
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

// In-memory cache keyed by lightweight task fingerprint to minimize API calls (cost optimization)
const aiRankCache = new Map<string, PriorityInsightsResult>();

function clamp(val: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, val));
}

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function formatDateDDMMYYYY(d: Date): string {
  return `${pad2(d.getDate())}/${pad2(d.getMonth() + 1)}/${d.getFullYear()}`;
}

function parseDateDDMMYYYY(dateStr?: string): Date | null {
  const trimmed = (dateStr ?? "").trim();
  if (!trimmed) return null;
  const parts = trimmed.split("/");
  if (parts.length !== 3) return null;
  const day = Number(parts[0]);
  const month = Number(parts[1]) - 1;
  const year = Number(parts[2]);
  if (isNaN(day) || isNaN(month) || isNaN(year) || year < 1970) return null;
  const d = new Date(year, month, day, 0, 0, 0, 0);
  if (isNaN(d.getTime())) return null;
  return d;
}

function parseTimeToMinutes(timeStr?: string): number | null {
  const trimmed = (timeStr ?? "").trim();
  if (!trimmed || trimmed === "-") return null;
  const match = trimmed.match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return null;
  const hours = Number(match[1]);
  const mins = Number(match[2]);
  if (isNaN(hours) || isNaN(mins) || hours < 0 || hours > 23 || mins < 0 || mins > 59) {
    return null;
  }
  return hours * 60 + mins;
}

function formatMinutesToHHMM(totalMinutes: number): string {
  const clamped = clamp(Math.round(totalMinutes), 0, 23 * 60 + 59);
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${pad2(h)}:${pad2(m)}`;
}

function resolveDueTimestampMs(task: TaskItem, nowMs: number): number {
  const d = parseDateDDMMYYYY(task.dueDate);
  if (!d) return nowMs + 86400000 * 7;
  const parsedTime =
    parseTimeToMinutes(task.dueTime) ?? parseTimeToMinutes(task.reminderTime);
  const hours = parsedTime !== null ? Math.floor(parsedTime / 60) : 17;
  const mins = parsedTime !== null ? parsedTime % 60 : 0;
  return new Date(
    d.getFullYear(),
    d.getMonth(),
    d.getDate(),
    hours,
    mins,
    0,
    0
  ).getTime();
}

function getExplicitPriorityWeight(priority?: string): number {
  const normalized = (priority ?? "").trim().toLowerCase();
  if (normalized === "urgent") return 1.0;
  if (normalized === "high") return 0.75;
  if (normalized === "medium") return 0.5;
  return 0.25;
}

function getBaselineEffortMinutes(task: TaskItem): number {
  if (typeof task.estimatedMinutes === "number" && task.estimatedMinutes > 0) {
    return task.estimatedMinutes;
  }
  const effort = (task.effort ?? "").trim().toLowerCase();
  if (effort === "small") return 30;
  if (effort === "large") return 120;
  return 60;
}

/**
 * Smart duration estimator (refines static 30/60/120 min tiers using subtasks,
 * lexical complexity cues, and historical category averages — zero API cost).
 */
export function estimateSmartDurationMinutes(
  task: TaskItem,
  allTasks: TaskItem[] = []
): number {
  const baseline = getBaselineEffortMinutes(task);
  const steps = Array.isArray(task.steps)
    ? task.steps.filter((s) => (s.title ?? "").trim().length > 0)
    : [];
  const remainingSteps = steps.filter((s) => !s.completed).length;

  let estimate = baseline;

  // Subtask complexity adjustment
  if (steps.length > 0) {
    const stepDriven = Math.max(30, remainingSteps * 25);
    estimate = Math.round(baseline * 0.5 + stepDriven * 0.5);
  }

  // Lexical complexity cues from title & description
  const text = `${task.taskTitle ?? ""} ${task.taskDescription ?? ""}`.toLowerCase();
  if (/\b(fyp|thesis|architecture|refactor|research|report|exam|presentation|project)\b/.test(text)) {
    estimate = Math.max(estimate, 90);
  } else if (/\b(call|email|reply|pay|book|buy|submit|remind|check)\b/.test(text)) {
    estimate = Math.min(estimate, 30);
  }

  // Blend gently with historical completed/active durations in the same category
  const cat = (task.category ?? "").trim().toLowerCase();
  if (cat && allTasks.length > 0) {
    const sameCat = allTasks.filter(
      (t) =>
        t.key !== task.key &&
        (t.category ?? "").trim().toLowerCase() === cat &&
        typeof t.estimatedMinutes === "number" &&
        t.estimatedMinutes > 0
    );
    if (sameCat.length >= 2) {
      const avg =
        sameCat.reduce((sum, t) => sum + (t.estimatedMinutes ?? 60), 0) /
        sameCat.length;
      estimate = Math.round(estimate * 0.7 + avg * 0.3);
    }
  }

  // Round to nearest 15-minute block within [15, 240]
  return clamp(Math.round(estimate / 15) * 15, 15, 240);
}

/**
 * Report Formula S_i(t): Dynamic Multi-Variable Priority Score
 * S_i(t) = clamp_[0.05,0.99](0.35*e^(-0.03*max(0,slack)) + 0.20*min(1,D_i/480) + 0.20*(1-p_i/100) + 0.25*u_i)
 */
export function computeTaskPriorityScore(
  task: TaskItem,
  nowMs: number = Date.now(),
  overrideDurationMins?: number
): number {
  const dueTs = resolveDueTimestampMs(task, nowMs);
  const estMins =
    overrideDurationMins && overrideDurationMins > 0
      ? overrideDurationMins
      : getBaselineEffortMinutes(task);

  const slackHours = Math.max(0, (dueTs - nowMs - estMins * 60000) / 3600000);
  const urgencyTerm = Math.exp(-0.03 * slackHours);
  const durationRatio = Math.min(1, estMins / DAILY_CAPACITY_MINUTES);
  const progressRatio = clamp((task.progressPercent ?? 0) / 100, 0, 1);
  const workloadTerm = 1 - progressRatio;
  const priorityWeight = getExplicitPriorityWeight(task.priority);

  const raw =
    0.35 * urgencyTerm +
    0.2 * durationRatio +
    0.2 * workloadTerm +
    0.25 * priorityWeight;

  return clamp(Number(raw.toFixed(2)), 0.05, 0.99);
}

export function getPriorityScoreMeta(score: number): {
  label: string;
  bg: string;
  text: string;
  accent: string;
} {
  if (score >= 0.75) {
    return {
      label: "Critical",
      bg: "rgba(220, 76, 62, 0.16)",
      text: "#DC4C3E",
      accent: "#DC4C3E",
    };
  }
  if (score >= 0.55) {
    return {
      label: "High",
      bg: "rgba(240, 136, 62, 0.18)",
      text: "#D97706",
      accent: "#F0883E",
    };
  }
  if (score >= 0.35) {
    return {
      label: "Normal",
      bg: "rgba(49, 120, 198, 0.15)",
      text: "#3178C6",
      accent: "#3178C6",
    };
  }
  return {
    label: "Low",
    bg: "rgba(100, 116, 139, 0.16)",
    text: "#64748B",
    accent: "#64748B",
  };
}

function buildOnDeviceReason(
  task: TaskItem,
  nowMs: number,
  suggestedMinutes: number
): string {
  const parts: string[] = [];
  const d = parseDateDDMMYYYY(task.dueDate);
  if (d) {
    const dueTs = resolveDueTimestampMs(task, nowMs);
    const diffHours = Math.round((dueTs - nowMs) / 3600000);
    if (diffHours < 0) {
      const daysLate = Math.max(1, Math.ceil(Math.abs(diffHours) / 24));
      parts.push(`Overdue ${daysLate}d`);
    } else if (diffHours <= 24) {
      parts.push(diffHours <= 2 ? "Due within 2h" : `Due in ${diffHours}h`);
    } else {
      const daysLeft = Math.ceil(diffHours / 24);
      parts.push(`Due in ${daysLeft}d`);
    }
  } else {
    parts.push("No due date");
  }

  if (task.priority) {
    parts.push(`${task.priority} priority`);
  }

  const pct = clamp(task.progressPercent ?? 0, 0, 100);
  if (pct > 0 && pct < 100) {
    parts.push(`${pct}% done`);
  } else if (pct === 0) {
    parts.push(`~${suggestedMinutes}m est.`);
  }

  return parts.join(" · ");
}

export function buildTaskFingerprint(tasks: TaskItem[]): string {
  return tasks
    .map(
      (t) =>
        `${t.key}:${t.status ?? ""}:${t.priority ?? ""}:${t.dueDate ?? ""}:${
          t.dueTime ?? ""
        }:${t.estimatedMinutes ?? 0}:${t.progressPercent ?? 0}:${
          t.updatedDate ?? 0
        }`
    )
    .sort()
    .join("|");
}

export function buildOnDevicePriorityInsights(
  tasks: TaskItem[],
  nowMs: number = Date.now(),
  note?: string
): PriorityInsightsResult {
  const map: Record<string, PriorityInsight> = {};
  for (const task of tasks) {
    const suggestedMinutes = estimateSmartDurationMinutes(task, tasks);
    const score = computeTaskPriorityScore(task, nowMs, suggestedMinutes);
    map[task.key] = {
      taskKey: task.key,
      score,
      reason: buildOnDeviceReason(task, nowMs, suggestedMinutes),
      suggestedMinutes,
      source: "on-device",
    };
  }
  return {
    map,
    source: "on-device",
    note,
    fingerprint: buildTaskFingerprint(tasks),
    generatedAt: nowMs,
  };
}

export function getEffectivePriorityScore(
  task: TaskItem,
  priorityScoreMap?: Record<string, PriorityInsight>,
  nowMs?: number
): number {
  const cached = priorityScoreMap?.[task.key];
  if (cached && typeof cached.score === "number") {
    return cached.score;
  }
  return computeTaskPriorityScore(task, nowMs);
}

export function compareTasksByPriorityScore(
  a: TaskItem,
  b: TaskItem,
  priorityScoreMap?: Record<string, PriorityInsight>,
  nowMs: number = Date.now()
): number {
  const aDone = a.status === "Completed" ? 1 : 0;
  const bDone = b.status === "Completed" ? 1 : 0;
  if (aDone !== bDone) return aDone - bDone;

  const scoreA = getEffectivePriorityScore(a, priorityScoreMap, nowMs);
  const scoreB = getEffectivePriorityScore(b, priorityScoreMap, nowMs);
  if (scoreB !== scoreA) return scoreB - scoreA;

  const dueDiff =
    resolveDueTimestampMs(a, nowMs) - resolveDueTimestampMs(b, nowMs);
  if (dueDiff !== 0) return dueDiff;

  return (a.taskTitle ?? "").localeCompare(b.taskTitle ?? "");
}

function getConfiguredGeminiKey(): string {
  return getGeminiApiKey();
}

export function hasConfiguredGeminiKey(): boolean {
  return hasGeminiApiKey();
}

function extractJsonObject(rawText: string): any {
  const cleaned = rawText
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();
  return JSON.parse(cleaned);
}

/**
 * Shared Gemini REST JSON caller delegating to src/config/gemini.ts
 * with automatic failover across lightweight Flash-Lite models.
 */
async function callGeminiJsonWithFallback(params: {
  apiKey: string;
  parts: Record<string, unknown>[];
  generationConfig: Record<string, unknown>;
  timeoutMs?: number;
}): Promise<{ parsed: any; model: string; elapsedSec: string }> {
  const result = await callGeminiContent({
    contents: [{ role: "user", parts: params.parts }],
    generationConfig: params.generationConfig,
    timeoutMs: params.timeoutMs ?? DEFAULT_AI_TIMEOUT_MS,
    apiKeyOverride: params.apiKey,
    modelsOverride: getGeminiModels(),
  });
  const parsed = extractJsonObject(result.text);
  return { parsed, model: result.model, elapsedSec: result.elapsedSec };
}

/**
 * Hybrid AI Priority Ranking (Gemini REST API with automatic zero-cost on-device fallback).
 * Strictly user-triggered & cached by task fingerprint to minimize API usage.
 */
export async function rankTasksWithAI(
  tasks: TaskItem[],
  options?: {
    forceRefresh?: boolean;
    timeoutMs?: number;
    apiKeyOverride?: string;
  }
): Promise<PriorityInsightsResult> {
  const nowMs = Date.now();
  const fingerprint = buildTaskFingerprint(tasks);
  if (!options?.forceRefresh) {
    const cached = aiRankCache.get(fingerprint);
    if (
      cached &&
      cached.source === "ai" &&
      nowMs - cached.generatedAt < 5 * 60 * 1000
    ) {
      return cached;
    }
  }

  const baseline = buildOnDevicePriorityInsights(tasks, nowMs);
  const pendingTasks = tasks.filter((t) => t.status !== "Completed");
  if (pendingTasks.length === 0) {
    return baseline;
  }

  const apiKey = (options?.apiKeyOverride ?? "").trim() || getConfiguredGeminiKey();
  if (!apiKey) {
    return {
      ...baseline,
      note: "Running zero-cost on-device S_i(t) engine (add EXPO_PUBLIC_GEMINI_API_KEY in .env to enable Gemini AI re-ranking).",
    };
  }

  // Pre-sort by on-device S_i(t) and cap at top 15 tasks with ultra-compact keys to minimize latency & token cost
  const topPendingTasks = [...pendingTasks]
    .sort(
      (a, b) =>
        (baseline.map[b.key]?.score ?? 0) - (baseline.map[a.key]?.score ?? 0)
    )
    .slice(0, 15);

  const compactTasks = topPendingTasks.map((t) => {
    const row: Record<string, string | number> = {
      k: t.key,
      t: (t.taskTitle ?? "Untitled").slice(0, 60),
      p: t.priority || "Low",
      m: baseline.map[t.key]?.suggestedMinutes ?? getBaselineEffortMinutes(t),
      b: baseline.map[t.key]?.score ?? 0.5,
    };
    if (t.dueDate) row.d = t.dueDate;
    if (t.dueTime) row.tm = t.dueTime;
    if ((t.progressPercent ?? 0) > 0) row.pct = t.progressPercent ?? 0;
    const remSteps = Array.isArray(t.steps)
      ? t.steps.filter((s) => !s.completed).length
      : 0;
    if (remSteps > 0) row.st = remSteps;
    if (t.category) row.c = t.category.slice(0, 24);
    return row;
  });

  const todayStr = formatDateDDMMYYYY(new Date(nowMs));
  const prompt = `Today ${todayStr}. Rank pending tasks by urgency & impact. Return JSON {"r":[{"k":id,"s":0.05-0.99,"m":15-240(step15),"why":<=45ch}]}. Tasks:${JSON.stringify(
    compactTasks
  )}`;

  const generationConfig: Record<string, unknown> = {
    temperature: 0.1,
    maxOutputTokens: Math.min(1024, Math.max(192, compactTasks.length * 56)),
    responseMimeType: "application/json",
    responseSchema: {
      type: "OBJECT",
      properties: {
        r: {
          type: "ARRAY",
          items: {
            type: "OBJECT",
            properties: {
              k: { type: "STRING" },
              s: { type: "NUMBER" },
              m: { type: "INTEGER" },
              why: { type: "STRING" },
            },
            required: ["k", "s", "m", "why"],
          },
        },
      },
      required: ["r"],
    },
  };

  try {
    const { parsed, model, elapsedSec } = await callGeminiJsonWithFallback({
      apiKey,
      parts: [{ text: prompt }],
      generationConfig,
      timeoutMs: options?.timeoutMs ?? DEFAULT_AI_TIMEOUT_MS,
    });
    const rankings = Array.isArray(parsed?.r)
      ? parsed.r
      : Array.isArray(parsed?.rankings)
      ? parsed.rankings
      : Array.isArray(parsed)
      ? parsed
      : [];
    if (rankings.length === 0) {
      throw new Error("Missing rankings array");
    }

    const mergedMap: Record<string, PriorityInsight> = { ...baseline.map };
    let appliedCount = 0;

    for (const item of rankings) {
      const taskKey = item?.k ?? item?.key;
      if (!item || typeof taskKey !== "string" || !mergedMap[taskKey]) {
        continue;
      }
      const rawScore = Number(item.s ?? item.score);
      const rawMins = Number(item.m ?? item.suggestedMinutes);
      const rawReason = item.why ?? item.reason;
      const base = mergedMap[taskKey];
      mergedMap[taskKey] = {
        taskKey,
        score: isNaN(rawScore)
          ? base.score
          : clamp(Number(rawScore.toFixed(2)), 0.05, 0.99),
        suggestedMinutes: isNaN(rawMins)
          ? base.suggestedMinutes
          : clamp(Math.round(rawMins / 15) * 15, 15, 240),
        reason:
          typeof rawReason === "string" && rawReason.trim().length > 0
            ? rawReason.trim().slice(0, 80)
            : base.reason,
        source: "ai",
      };
      appliedCount += 1;
    }

    if (appliedCount === 0) {
      throw new Error("No matching task keys returned");
    }

    const aiResult: PriorityInsightsResult = {
      map: mergedMap,
      source: "ai",
      note: `Ranked ${appliedCount} pending ${
        appliedCount === 1 ? "task" : "tasks"
      } with Gemini (${model}) in ${elapsedSec}s.`,
      fingerprint,
      generatedAt: nowMs,
    };
    aiRankCache.set(fingerprint, aiResult);
    return aiResult;
  } catch (err) {
    const reasonText =
      err instanceof Error && err.name === "AbortError"
        ? "Gemini timed out"
        : err instanceof Error && err.message
        ? `Gemini unavailable (${err.message})`
        : "Gemini unavailable";
    // Do not cache transient error fallbacks so tapping AI Re-Rank again retries immediately
    return {
      ...baseline,
      note: `${reasonText} — seamlessly fell back to on-device S_i(t) engine.`,
    };
  }
}

type Interval = { start: number; end: number };

function mergeIntervals(intervals: Interval[]): Interval[] {
  if (intervals.length === 0) return [];
  const sorted = [...intervals].sort((a, b) => a.start - b.start);
  const merged: Interval[] = [{ ...sorted[0] }];
  for (let i = 1; i < sorted.length; i++) {
    const last = merged[merged.length - 1];
    if (sorted[i].start <= last.end) {
      last.end = Math.max(last.end, sorted[i].end);
    } else {
      merged.push({ ...sorted[i] });
    }
  }
  return merged;
}

function formatDayLabel(dateObj: Date, offsetDays: number): string {
  const base = `${SHORT_WEEKDAYS[dateObj.getDay()]}, ${dateObj.getDate()} ${
    SHORT_MONTHS[dateObj.getMonth()]
  }`;
  if (offsetDays === 0) return `Today · ${base}`;
  if (offsetDays === 1) return `Tomorrow · ${base}`;
  return base;
}

/**
 * Non-Overlapping Free-Slot Scheduler:
 * Scans the next `horizonDays` (default 7) within 09:00–18:00, merges busy intervals
 * from existing active tasks, and recommends the top 3 collision-free slots.
 */
export function findRecommendedFreeSlots(
  targetTask: TaskItem,
  allTasks: TaskItem[],
  options?: {
    horizonDays?: number;
    maxSuggestions?: number;
    durationOverrideMinutes?: number;
    nowMs?: number;
  }
): FreeSlotRecommendation[] {
  const nowMs = options?.nowMs ?? Date.now();
  const nowDate = new Date(nowMs);
  const horizonDays = options?.horizonDays ?? 7;
  const maxSuggestions = options?.maxSuggestions ?? 3;
  const durationMinutes =
    options?.durationOverrideMinutes && options.durationOverrideMinutes > 0
      ? options.durationOverrideMinutes
      : estimateSmartDurationMinutes(targetTask, allTasks);

  const targetDueDate = parseDateDDMMYYYY(targetTask.dueDate);
  const targetDueDayMs = targetDueDate ? targetDueDate.getTime() : null;
  const priorityScore = computeTaskPriorityScore(
    targetTask,
    nowMs,
    durationMinutes
  );

  // Build busy intervals & daily load map from other non-completed tasks
  const busyByDate = new Map<string, Interval[]>();
  const loadByDate = new Map<string, number>();

  for (const t of allTasks) {
    if (t.key === targetTask.key || t.status === "Completed") continue;
    const d = parseDateDDMMYYYY(t.dueDate);
    if (!d) continue;
    const key = formatDateDDMMYYYY(d);
    const dur = getBaselineEffortMinutes(t);
    loadByDate.set(key, (loadByDate.get(key) ?? 0) + dur);

    const startMin = parseTimeToMinutes(t.startTime);
    const dueMin =
      parseTimeToMinutes(t.dueTime) ?? parseTimeToMinutes(t.reminderTime);

    let interval: Interval | null = null;
    if (startMin !== null && dueMin !== null && dueMin > startMin) {
      interval = {
        start: clamp(startMin, WORKDAY_START_MIN, WORKDAY_END_MIN),
        end: clamp(dueMin, WORKDAY_START_MIN, WORKDAY_END_MIN),
      };
    } else if (startMin !== null) {
      interval = {
        start: clamp(startMin, WORKDAY_START_MIN, WORKDAY_END_MIN),
        end: clamp(startMin + dur, WORKDAY_START_MIN, WORKDAY_END_MIN),
      };
    } else if (dueMin !== null) {
      interval = {
        start: clamp(dueMin - dur, WORKDAY_START_MIN, WORKDAY_END_MIN),
        end: clamp(dueMin, WORKDAY_START_MIN, WORKDAY_END_MIN),
      };
    }

    if (interval && interval.end > interval.start) {
      const list = busyByDate.get(key) ?? [];
      list.push(interval);
      busyByDate.set(key, list);
    }
  }

  const candidates: FreeSlotRecommendation[] = [];
  const currentMinutesToday =
    nowDate.getHours() * 60 + nowDate.getMinutes();
  const nextQuarterToday = Math.ceil((currentMinutesToday + 15) / 15) * 15;

  for (let offset = 0; offset < horizonDays; offset++) {
    const dayObj = new Date(
      nowDate.getFullYear(),
      nowDate.getMonth(),
      nowDate.getDate() + offset,
      0,
      0,
      0,
      0
    );
    const dateStr = formatDateDDMMYYYY(dayObj);
    const dayStartMin =
      offset === 0
        ? Math.max(WORKDAY_START_MIN, nextQuarterToday)
        : WORKDAY_START_MIN;
    if (dayStartMin + durationMinutes > WORKDAY_END_MIN) continue;

    const mergedBusy = mergeIntervals(busyByDate.get(dateStr) ?? []);
    const dayLoadBefore = loadByDate.get(dateStr) ?? 0;
    const fitsBeforeDeadline =
      targetDueDayMs === null || dayObj.getTime() <= targetDueDayMs;

    // Scan gaps between busy intervals to find the first clean block on this day
    let cursor = dayStartMin;
    let foundOnDay = 0;

    const tryPushGap = (gapStart: number, gapEnd: number) => {
      const alignedStart = Math.ceil(gapStart / 15) * 15;
      if (alignedStart + durationMinutes > gapEnd) return;
      if (foundOnDay >= 2) return;

      const slotEnd = alignedStart + durationMinutes;
      const dayLoadAfter = dayLoadBefore + durationMinutes;
      const capacityRatio = Math.min(1.5, dayLoadAfter / DAILY_CAPACITY_MINUTES);

      // Score higher for: fitting before deadline, lower day load, earlier day when priority is high
      const deadlineBonus = fitsBeforeDeadline ? 35 : 0;
      const urgencyBonus =
        priorityScore >= 0.65 ? Math.max(0, 24 - offset * 5) : Math.max(0, 14 - offset * 2);
      const balanceBonus = Math.max(0, Math.round((1 - capacityRatio) * 30));
      const morningBonus = alignedStart <= 11 * 60 ? 6 : 2;
      const slotScore = deadlineBonus + urgencyBonus + balanceBonus + morningBonus;

      const reasonParts: string[] = [];
      if (fitsBeforeDeadline && targetDueDayMs !== null) {
        reasonParts.push("Before deadline");
      } else if (offset === 0) {
        reasonParts.push("Earliest open today");
      }
      if (dayLoadBefore === 0) {
        reasonParts.push("Open day");
      } else if (dayLoadAfter <= DAILY_CAPACITY_MINUTES) {
        const freeLeftHrs = ((DAILY_CAPACITY_MINUTES - dayLoadAfter) / 60).toFixed(1);
        reasonParts.push(`${freeLeftHrs}h capacity left`);
      } else {
        reasonParts.push("Heavy day");
      }

      candidates.push({
        id: `${dateStr}-${alignedStart}-${slotEnd}`,
        dateStr,
        dayLabel: formatDayLabel(dayObj, offset),
        startTime: formatMinutesToHHMM(alignedStart),
        endTime: formatMinutesToHHMM(slotEnd),
        durationMinutes,
        dayLoadBeforeMinutes: dayLoadBefore,
        dayLoadAfterMinutes: dayLoadAfter,
        capacityMinutes: DAILY_CAPACITY_MINUTES,
        fitsBeforeDeadline,
        score: slotScore,
        reason: reasonParts.join(" · "),
      });
      foundOnDay += 1;
    };

    for (const busy of mergedBusy) {
      if (busy.end <= cursor) continue;
      if (busy.start > cursor) {
        tryPushGap(cursor, Math.min(busy.start, WORKDAY_END_MIN));
      }
      cursor = Math.max(cursor, busy.end);
      if (cursor >= WORKDAY_END_MIN) break;
    }

    if (cursor < WORKDAY_END_MIN) {
      tryPushGap(cursor, WORKDAY_END_MIN);
    }
  }

  candidates.sort((a, b) => b.score - a.score);

  // Prefer distinct days when possible so user sees meaningful scheduling choices
  const picked: FreeSlotRecommendation[] = [];
  const usedDays = new Set<string>();
  for (const c of candidates) {
    if (picked.length >= maxSuggestions) break;
    if (!usedDays.has(c.dateStr)) {
      picked.push(c);
      usedDays.add(c.dateStr);
    }
  }
  for (const c of candidates) {
    if (picked.length >= maxSuggestions) break;
    if (!picked.some((p) => p.id === c.id)) {
      picked.push(c);
    }
  }

  return picked;
}

// ============================================================================
// Pillar 2: Conversational AI NLP Task Capture & Automated Subtask Decomposition
// (Gemini 3.5 Flash-Lite with strict JSON schema + deterministic offline fallback)
// ============================================================================

export type ParsedNLPCompositeTask = {
  taskTitle: string;
  taskDescription: string;
  priority: string; // "Urgent" | "High" | "Medium" | "Low"
  effort: string; // "Small" | "Medium" | "Large"
  estimatedMinutes: number;
  category: string;
  taskStartDate: string; // DD/MM/YYYY or ""
  startTime: string; // HH:MM or ""
  dueDate: string; // DD/MM/YYYY or ""
  dueTime: string; // HH:MM or ""
  reminderTime: string; // HH:MM or ""
  recurrence: "None" | "Daily" | "Weekdays" | "Weekly" | "Monthly" | "Yearly";
  recurrenceDays: number[]; // 0=Sun..6=Sat
  steps: TaskStep[];
  source: IntelligenceSource;
  note?: string;
};

export type SubtaskDecompositionResult = {
  steps: TaskStep[];
  source: IntelligenceSource;
  note?: string;
};

const VALID_PRIORITIES = ["Urgent", "High", "Medium", "Low"] as const;
const VALID_EFFORTS = ["Small", "Medium", "Large"] as const;
const VALID_RECURRENCES = [
  "None",
  "Daily",
  "Weekdays",
  "Weekly",
  "Monthly",
  "Yearly",
] as const;

const WEEKDAY_NAME_MAP: Record<string, number> = {
  sun: 0,
  sunday: 0,
  mon: 1,
  monday: 1,
  tue: 2,
  tues: 2,
  tuesday: 2,
  wed: 3,
  wednesday: 3,
  thu: 4,
  thur: 4,
  thurs: 4,
  thursday: 4,
  fri: 5,
  friday: 5,
  sat: 6,
  saturday: 6,
};

const MONTH_NAME_MAP: Record<string, number> = {
  jan: 0,
  january: 0,
  feb: 1,
  february: 1,
  mar: 2,
  march: 2,
  apr: 3,
  april: 3,
  may: 4,
  jun: 5,
  june: 5,
  jul: 6,
  july: 6,
  aug: 7,
  august: 7,
  sep: 8,
  sept: 8,
  september: 8,
  oct: 9,
  october: 9,
  nov: 10,
  november: 10,
  dec: 11,
  december: 11,
};

function makeTaskStep(title: string, idx: number): TaskStep {
  return {
    id: `step_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
    title: title.trim().slice(0, 120),
    completed: false,
  };
}

function mapMinutesToEffort(mins: number): "Small" | "Medium" | "Large" {
  if (mins <= 35) return "Small";
  if (mins >= 90) return "Large";
  return "Medium";
}

function normalizePriorityLabel(raw?: string): string {
  const lower = (raw ?? "").trim().toLowerCase();
  if (lower === "urgent" || lower === "p1" || lower === "critical") return "Urgent";
  if (lower === "high" || lower === "p2") return "High";
  if (lower === "medium" || lower === "med" || lower === "p3") return "Medium";
  if (lower === "low" || lower === "p4") return "Low";
  return "Medium";
}

function normalizeEffortLabel(raw?: string, fallbackMins = 60): string {
  const lower = (raw ?? "").trim().toLowerCase();
  if (lower === "small" || lower === "s") return "Small";
  if (lower === "medium" || lower === "med" || lower === "m") return "Medium";
  if (lower === "large" || lower === "l") return "Large";
  return mapMinutesToEffort(fallbackMins);
}

function normalizeRecurrenceLabel(
  raw?: string
): "None" | "Daily" | "Weekdays" | "Weekly" | "Monthly" | "Yearly" {
  const lower = (raw ?? "").trim().toLowerCase();
  if (lower === "daily") return "Daily";
  if (lower === "weekdays" || lower === "weekday") return "Weekdays";
  if (lower === "weekly") return "Weekly";
  if (lower === "monthly") return "Monthly";
  if (lower === "yearly" || lower === "annually") return "Yearly";
  return "None";
}

function nextDateForWeekday(base: Date, targetDow: number, forceNextWeek = false): Date {
  const result = new Date(
    base.getFullYear(),
    base.getMonth(),
    base.getDate(),
    0,
    0,
    0,
    0
  );
  let delta = (targetDow - result.getDay() + 7) % 7;
  if (delta === 0) delta = 7;
  if (forceNextWeek && delta < 7) delta += 7;
  result.setDate(result.getDate() + delta);
  return result;
}

/**
 * Deterministic On-Device Subtask Generator (zero API cost offline fallback).
 * Extracts explicit step lists from prompt or falls back to domain-aware checklists.
 */
export function buildOnDeviceSubtasks(
  title: string,
  description = "",
  existingSteps: TaskStep[] = []
): TaskStep[] {
  const combinedRaw = `${title} ${description}`.trim();
  const lower = combinedRaw.toLowerCase();
  const existingTitles = new Set(
    existingSteps.map((s) => (s.title ?? "").trim().toLowerCase()).filter(Boolean)
  );

  // 1. Try explicit clauses: "with steps X, Y, and Z" / "including X, Y and Z" / "break into X, Y"
  const explicitMatch = combinedRaw.match(
    /\b(?:with steps?|steps?:|including|break(?:ing)?\s+(?:it\s+)?into|subtasks?:)\s+(.+)$/i
  );
  const extracted: string[] = [];
  if (explicitMatch && explicitMatch[1]) {
    const cleaned = explicitMatch[1]
      .replace(/[.!?]+$/, "")
      .split(/\s*(?:,|;|\band\b|\bthen\b)\s*/i)
      .map((s) => s.trim())
      .filter((s) => s.length >= 2 && s.length <= 80);
    cleaned.forEach((s) => {
      const cap = s.charAt(0).toUpperCase() + s.slice(1);
      if (!existingTitles.has(cap.toLowerCase())) {
        extracted.push(cap);
      }
    });
  }

  if (extracted.length >= 2) {
    return extracted.slice(0, 6).map((stepTitle, idx) => makeTaskStep(stepTitle, idx));
  }

  // 2. Domain-aware deterministic checklist templates
  let template: string[];
  if (/\b(exam|quiz|test|study|revise|revision|lecture|course|chapter)\b/.test(lower)) {
    template = [
      "Review lecture notes and key concepts",
      "Summarize core formulas and definitions",
      "Practice past questions or sample problems",
      "Self-test weak topics before deadline",
    ];
  } else if (/\b(report|essay|fyp|thesis|paper|assignment|documentation|proposal)\b/.test(lower)) {
    template = [
      "Outline sections and gather references",
      "Draft core content and diagrams",
      "Review against rubric and requirements",
      "Proofread formatting and submit",
    ];
  } else if (/\b(presentation|slides|pitch|demo|talk|seminar)\b/.test(lower)) {
    template = [
      "Define key talking points and story arc",
      "Design clean slides and visuals",
      "Prepare live demo or backup screenshots",
      "Rehearse timing and Q&A",
    ];
  } else if (/\b(code|coding|build|develop|implement|feature|bug|fix|refactor|app|api)\b/.test(lower)) {
    template = [
      "Clarify requirements and edge cases",
      "Implement core logic and UI integration",
      "Test edge cases and fix issues",
      "Verify build and commit clean changes",
    ];
  } else if (/\b(meeting|sync|call|interview|agenda|standup)\b/.test(lower)) {
    template = [
      "Prepare agenda and discussion items",
      "Gather status updates and blockers",
      "Capture decisions and follow-up actions",
    ];
  } else if (/\b(pay|bill|budget|tax|finance|bank|invoice)\b/.test(lower)) {
    template = [
      "Verify statement amount and due date",
      "Complete payment or transfer",
      "Save receipt and update budget record",
    ];
  } else {
    template = [
      "Define expected outcome and materials",
      "Complete main execution step",
      "Review quality and mark complete",
    ];
  }

  return template
    .filter((t) => !existingTitles.has(t.toLowerCase()))
    .slice(0, 5)
    .map((stepTitle, idx) => makeTaskStep(stepTitle, idx));
}

/**
 * Deterministic On-Device NLP Task Parser (zero-cost offline baseline & fallback).
 */
export function parseNaturalLanguageTaskOnDevice(
  rawPrompt: string,
  nowMs: number = Date.now(),
  note?: string
): ParsedNLPCompositeTask {
  const prompt = rawPrompt.trim();
  const lower = prompt.toLowerCase();
  const nowDate = new Date(nowMs);

  let workingTitle = prompt;

  // 1. Priority detection
  let priority = "Medium";
  if (/\b(p1|urgent|asap|critical|emergency)\b/i.test(lower)) {
    priority = "Urgent";
  } else if (/\b(p2|high(?:\s+priority)?|important|exam|deadline|final|fyp)\b/i.test(lower)) {
    priority = "High";
  } else if (/\b(p4|low(?:\s+priority)?|whenever|someday)\b/i.test(lower)) {
    priority = "Low";
  } else if (/\b(p3|medium(?:\s+priority)?)\b/i.test(lower)) {
    priority = "Medium";
  }

  // 2. Duration / Effort detection
  let estimatedMinutes = 60;
  const durHoursMatch = lower.match(/\b(\d+(?:\.\d+)?)\s*(?:hr|hrs|hour|hours|h)\b/);
  const durMinsMatch = lower.match(/\b(\d{2,3})\s*(?:min|mins|minute|minutes|m)\b/);
  if (durHoursMatch) {
    estimatedMinutes = clamp(
      Math.round((Number(durHoursMatch[1]) * 60) / 15) * 15,
      15,
      240
    );
  } else if (durMinsMatch) {
    estimatedMinutes = clamp(
      Math.round(Number(durMinsMatch[1]) / 15) * 15,
      15,
      240
    );
  } else if (/\b(project|fyp|report|research|refactor|build|presentation|exam)\b/.test(lower)) {
    estimatedMinutes = 120;
  } else if (/\b(call|email|pay|book|buy|reply|check|submit)\b/.test(lower)) {
    estimatedMinutes = 30;
  }
  const effort = mapMinutesToEffort(estimatedMinutes);

  // 3. Category detection
  let category = "";
  if (/\b(bill|pay|bank|budget|tax|insurance|finance|money|invoice)\b/.test(lower)) {
    category = "Finance";
  } else if (/\b(dentist|doctor|gym|workout|health|medicine|run|exercise)\b/.test(lower)) {
    category = "Health";
  } else if (/\b(assignment|study|exam|lecture|fyp|quiz|class|course|report|thesis)\b/.test(lower)) {
    category = "Study";
  } else if (/\b(closet|clean|home|house|kitchen|laundry|room|grocer)\b/.test(lower)) {
    category = "Home";
  } else if (/\b(meeting|client|code|coding|sprint|deploy|office|team|work|presentation)\b/.test(lower)) {
    category = "Work";
  } else {
    category = "Personal";
  }

  // 4. Recurrence detection
  let recurrence: ParsedNLPCompositeTask["recurrence"] = "None";
  const recurrenceDaysSet = new Set<number>();

  if (/\b(every\s+day|daily)\b/i.test(lower)) {
    recurrence = "Daily";
  } else if (/\b(every\s+weekday|weekdays)\b/i.test(lower)) {
    recurrence = "Weekdays";
  } else if (/\b(every\s+month|monthly)\b/i.test(lower)) {
    recurrence = "Monthly";
  } else if (/\b(every\s+year|yearly|annually)\b/i.test(lower)) {
    recurrence = "Yearly";
  } else if (/\bevery\b/i.test(lower) || /\bweekly\b/i.test(lower)) {
    const everyClause = lower.match(/\bevery\s+([^.,;]+)/i)?.[1] ?? lower;
    for (const [name, dow] of Object.entries(WEEKDAY_NAME_MAP)) {
      if (new RegExp(`\\b${name}s?\\b`, "i").test(everyClause)) {
        recurrenceDaysSet.add(dow);
      }
    }
    if (recurrenceDaysSet.size > 0 || /\b(every\s+week|weekly)\b/i.test(lower)) {
      recurrence = "Weekly";
    }
  }
  const recurrenceDays = Array.from(recurrenceDaysSet).sort((a, b) => a - b);

  // 5. Due Date detection
  let dueDateObj: Date | null = null;
  const numericDateMatch = prompt.match(/\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/);
  const dayMonthMatch = lower.match(
    /\b(\d{1,2})\s+(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\b/
  );
  const monthDayMatch = lower.match(
    /\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+(\d{1,2})\b/
  );
  const inDaysMatch = lower.match(/\bin\s+(\d{1,2})\s+days?\b/);

  if (numericDateMatch) {
    const d = Number(numericDateMatch[1]);
    const m = Number(numericDateMatch[2]) - 1;
    let y = numericDateMatch[3] ? Number(numericDateMatch[3]) : nowDate.getFullYear();
    if (y < 100) y += 2000;
    const candidate = new Date(y, m, d, 0, 0, 0, 0);
    if (!isNaN(candidate.getTime())) dueDateObj = candidate;
  } else if (dayMonthMatch) {
    const d = Number(dayMonthMatch[1]);
    const m = MONTH_NAME_MAP[dayMonthMatch[2]];
    if (m !== undefined) {
      const candidate = new Date(nowDate.getFullYear(), m, d, 0, 0, 0, 0);
      if (candidate.getTime() < new Date(nowDate.getFullYear(), nowDate.getMonth(), nowDate.getDate()).getTime()) {
        candidate.setFullYear(candidate.getFullYear() + 1);
      }
      dueDateObj = candidate;
    }
  } else if (monthDayMatch) {
    const m = MONTH_NAME_MAP[monthDayMatch[1]];
    const d = Number(monthDayMatch[2]);
    if (m !== undefined) {
      const candidate = new Date(nowDate.getFullYear(), m, d, 0, 0, 0, 0);
      if (candidate.getTime() < new Date(nowDate.getFullYear(), nowDate.getMonth(), nowDate.getDate()).getTime()) {
        candidate.setFullYear(candidate.getFullYear() + 1);
      }
      dueDateObj = candidate;
    }
  } else if (inDaysMatch) {
    const delta = Number(inDaysMatch[1]);
    dueDateObj = new Date(
      nowDate.getFullYear(),
      nowDate.getMonth(),
      nowDate.getDate() + delta,
      0,
      0,
      0,
      0
    );
  } else if (/\btoday\b/i.test(lower)) {
    dueDateObj = new Date(nowDate.getFullYear(), nowDate.getMonth(), nowDate.getDate());
  } else if (/\btomorrow\b/i.test(lower)) {
    dueDateObj = new Date(nowDate.getFullYear(), nowDate.getMonth(), nowDate.getDate() + 1);
  } else if (/\bweekend\b/i.test(lower)) {
    dueDateObj = nextDateForWeekday(nowDate, 6, false);
  } else if (/\bnext\s+week\b/i.test(lower)) {
    dueDateObj = nextDateForWeekday(nowDate, 1, false);
  } else {
    for (const [name, dow] of Object.entries(WEEKDAY_NAME_MAP)) {
      const nextMatch = new RegExp(`\\bnext\\s+${name}\\b`, "i").test(lower);
      const plainMatch = new RegExp(`\\b(?:on|by|this|every)?\\s*${name}s?\\b`, "i").test(lower);
      if (nextMatch || plainMatch) {
        dueDateObj = nextDateForWeekday(nowDate, dow, nextMatch);
        break;
      }
    }
  }
  const dueDate = dueDateObj ? formatDateDDMMYYYY(dueDateObj) : formatDateDDMMYYYY(nowDate);

  // 6. Time detection
  let dueTime = "";
  const ampmMatch = lower.match(/\b(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/);
  const hhmm24Match = lower.match(/\b(?:at\s+)?([01]?\d|2[0-3]):([0-5]\d)\b/);
  if (ampmMatch) {
    let h = Number(ampmMatch[1]);
    const m = ampmMatch[2] ? Number(ampmMatch[2]) : 0;
    const mer = ampmMatch[3];
    if (mer === "pm" && h < 12) h += 12;
    if (mer === "am" && h === 12) h = 0;
    dueTime = `${pad2(h)}:${pad2(m)}`;
  } else if (hhmm24Match) {
    dueTime = `${pad2(Number(hhmm24Match[1]))}:${hhmm24Match[2]}`;
  } else if (/\bmorning\b/i.test(lower)) {
    dueTime = "09:00";
  } else if (/\bafternoon\b/i.test(lower)) {
    dueTime = "14:00";
  } else if (/\bevening\b/i.test(lower)) {
    dueTime = "19:00";
  } else if (/\bnight\b/i.test(lower)) {
    dueTime = "21:00";
  }

  // 7. Clean concise title by stripping explicit metadata tokens & trailing step clauses
  workingTitle = workingTitle
    .replace(/\b(?:with steps?|steps?:|including|break(?:ing)?\s+(?:it\s+)?into|subtasks?:)\s+.+$/i, "")
    .replace(/\b(?:p[1-4]|(?:urgent|high|medium|low)\s+priority)\b/gi, "")
    .replace(/\b(?:every\s+(?:day|weekday|week|month|year|(?:mon|tue|tues|wed|thu|thur|thurs|fri|sat|sun)[a-z]*(?:\s*(?:,|&|and)\s*(?:mon|tue|tues|wed|thu|thur|thurs|fri|sat|sun)[a-z]*)*))\b/gi, "")
    .replace(/\b(?:by|on|at|for)?\s*(?:today|tomorrow|next\s+week|weekend|morning|afternoon|evening|night)\b/gi, "")
    .replace(/\b(?:at\s+)?\d{1,2}(?::\d{2})?\s*(?:am|pm)\b/gi, "")
    .replace(/\b(?:at\s+)?(?:[01]?\d|2[0-3]):[0-5]\d\b/g, "")
    .replace(/\b(?:by|on|next|this)\s+(?:mon|tue|tues|wed|thu|thur|thurs|fri|sat|sun)[a-z]*\b/gi, "")
    .replace(/\s{2,}/g, " ")
    .replace(/^[\s,:-]+|[\s,:-]+$/g, "");

  const taskTitle =
    workingTitle.length >= 2
      ? workingTitle.charAt(0).toUpperCase() + workingTitle.slice(1)
      : prompt.slice(0, 80);

  const steps = buildOnDeviceSubtasks(prompt);

  return {
    taskTitle: taskTitle.slice(0, 100),
    taskDescription: prompt !== taskTitle ? prompt : "",
    priority,
    effort,
    estimatedMinutes,
    category,
    taskStartDate: dueDate,
    startTime: "",
    dueDate,
    dueTime,
    reminderTime: dueTime || "09:00",
    recurrence,
    recurrenceDays,
    steps,
    source: "on-device",
    note,
  };
}

function formatDateISO(d: Date): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

function parseISODate(isoStr?: string): Date | null {
  const trimmed = (isoStr ?? "").trim();
  const match = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  const day = Number(match[3]);
  const d = new Date(year, month, day, 0, 0, 0, 0);
  if (
    isNaN(d.getTime()) ||
    d.getFullYear() !== year ||
    d.getMonth() !== month ||
    d.getDate() !== day
  ) {
    return null;
  }
  return d;
}

function buildUpcomingReferenceCalendar(nowDate: Date): string {
  const entries: string[] = [];
  for (let offset = 0; offset <= 7; offset++) {
    const d = new Date(
      nowDate.getFullYear(),
      nowDate.getMonth(),
      nowDate.getDate() + offset,
      0,
      0,
      0,
      0
    );
    const dow = d.getDay();
    const dowName = SHORT_WEEKDAYS[dow];
    const tags: string[] = [];
    if (offset === 0) tags.push(`Today, ${dowName}`);
    else if (offset === 1) tags.push(`Tomorrow, ${dowName}`);
    else if (offset === 7) tags.push(`Next ${dowName}`);
    else tags.push(dowName);
    if ((dow === 6 || dow === 0) && offset <= 6) {
      tags.push("this weekend");
    }
    entries.push(`${tags.join(" / ")}=${formatDateISO(d)}`);
  }
  return entries.join("; ");
}

/**
 * Conversational AI NLP Task Capture & Subtask Decomposition (Gemini 3.5 Flash-Lite)
 * Automatically falls back to deterministic on-device parsing offline or on timeout.
 */
export async function parseNaturalLanguageTaskWithAI(
  rawPrompt: string,
  options?: {
    timeoutMs?: number;
    apiKeyOverride?: string;
    availableCategories?: string[];
  }
): Promise<ParsedNLPCompositeTask> {
  const prompt = rawPrompt.trim();
  const nowMs = Date.now();
  const baseline = parseNaturalLanguageTaskOnDevice(prompt, nowMs);
  if (!prompt) return baseline;

  const apiKey = (options?.apiKeyOverride ?? "").trim() || getConfiguredGeminiKey();
  if (!apiKey) {
    return {
      ...baseline,
      note: "Parsed locally with zero-cost on-device NLP (add EXPO_PUBLIC_GEMINI_API_KEY in .env for Gemini AI decomposition).",
    };
  }

  const nowDate = new Date(nowMs);
  const todayStartMs = new Date(
    nowDate.getFullYear(),
    nowDate.getMonth(),
    nowDate.getDate(),
    0,
    0,
    0,
    0
  ).getTime();
  const referenceCalendar = buildUpcomingReferenceCalendar(nowDate);
  const categoriesHint =
    options?.availableCategories && options.availableCategories.length > 0
      ? options.availableCategories.slice(0, 10).join(", ")
      : "Personal, Study, Work, Finance, Health, Home, Errands";

  const aiPrompt = [
    `Reference calendar (strict ISO YYYY-MM-DD): ${referenceCalendar}.`,
    `Parse this user task request into structured fields and 3-5 concise actionable subtasks.`,
    `Allowed priorities: Urgent, High, Medium, Low. Allowed efforts: Small, Medium, Large. Allowed categories: ${categoriesHint}.`,
    `Allowed recurrence: None, Daily, Weekdays, Weekly, Monthly, Yearly (recurrenceDays: 0=Sun..6=Sat for Weekly).`,
    `dueDateISO MUST be strict ISO YYYY-MM-DD (copy directly from the reference calendar for relative days like "today", "tomorrow", "this weekend", or weekday names; default to today if unspecified).`,
    `dueTime must be 24h HH:MM (or "" if unspecified), mins must be 15-240 step 15.`,
    `User prompt: ${JSON.stringify(prompt)}`,
  ].join("\n");

  const generationConfig: Record<string, unknown> = {
    temperature: 0.15,
    maxOutputTokens: 512,
    responseMimeType: "application/json",
    responseSchema: {
      type: "OBJECT",
      properties: {
        title: { type: "STRING" },
        desc: { type: "STRING" },
        priority: { type: "STRING" },
        effort: { type: "STRING" },
        mins: { type: "INTEGER" },
        category: { type: "STRING" },
        dueDateISO: { type: "STRING" },
        dueTime: { type: "STRING" },
        recurrence: { type: "STRING" },
        recurrenceDays: {
          type: "ARRAY",
          items: { type: "INTEGER" },
        },
        steps: {
          type: "ARRAY",
          items: { type: "STRING" },
        },
      },
      required: [
        "title",
        "priority",
        "effort",
        "mins",
        "category",
        "dueDateISO",
        "steps",
      ],
    },
  };

  try {
    const { parsed, model, elapsedSec } = await callGeminiJsonWithFallback({
      apiKey,
      parts: [{ text: aiPrompt }],
      generationConfig,
      timeoutMs: options?.timeoutMs ?? DEFAULT_AI_TIMEOUT_MS,
    });
    const title =
      typeof parsed?.title === "string" && parsed.title.trim().length > 0
        ? parsed.title.trim().slice(0, 100)
        : baseline.taskTitle;
    const desc =
      typeof parsed?.desc === "string" ? parsed.desc.trim().slice(0, 300) : "";

    const rawMins = Number(parsed?.mins);
    const estimatedMinutes = isNaN(rawMins)
      ? baseline.estimatedMinutes
      : clamp(Math.round(rawMins / 15) * 15, 15, 240);

    const priority = VALID_PRIORITIES.includes(parsed?.priority)
      ? parsed.priority
      : normalizePriorityLabel(parsed?.priority || baseline.priority);

    const effort = VALID_EFFORTS.includes(parsed?.effort)
      ? parsed.effort
      : normalizeEffortLabel(parsed?.effort, estimatedMinutes);

    const category =
      typeof parsed?.category === "string" && parsed.category.trim().length > 0
        ? parsed.category.trim().slice(0, 32)
        : baseline.category;

    const parsedDueObj =
      parseISODate(parsed?.dueDateISO) ?? parseISODate(parsed?.dueDate);
    const mentionsPastExplicitly =
      /\byesterday\b/i.test(prompt) || /\b20\d{2}\b/.test(prompt);
    const isStalePastDate =
      parsedDueObj !== null &&
      parsedDueObj.getTime() < todayStartMs &&
      !mentionsPastExplicitly;
    const dueDate =
      parsedDueObj && !isStalePastDate
        ? formatDateDDMMYYYY(parsedDueObj)
        : baseline.dueDate;

    const parsedDueMins = parseTimeToMinutes(parsed?.dueTime);
    const dueTime =
      parsedDueMins !== null
        ? formatMinutesToHHMM(parsedDueMins)
        : baseline.dueTime;

    const recurrence = VALID_RECURRENCES.includes(parsed?.recurrence)
      ? parsed.recurrence
      : normalizeRecurrenceLabel(parsed?.recurrence || baseline.recurrence);

    const recurrenceDays = Array.isArray(parsed?.recurrenceDays)
      ? Array.from(
          new Set<number>(
            parsed.recurrenceDays
              .map((n: any) => Number(n))
              .filter((n: number) => Number.isInteger(n) && n >= 0 && n <= 6)
          )
        ).sort((a, b) => a - b)
      : baseline.recurrenceDays;

    const rawSteps: string[] = Array.isArray(parsed?.steps)
      ? parsed.steps
          .filter((s: any): s is string => typeof s === "string" && s.trim().length > 0)
          .slice(0, 6)
      : [];
    const steps: TaskStep[] =
      rawSteps.length > 0
        ? rawSteps.map((s, idx) => makeTaskStep(s, idx))
        : baseline.steps;

    return {
      taskTitle: title,
      taskDescription: desc,
      priority,
      effort,
      estimatedMinutes,
      category,
      taskStartDate: dueDate,
      startTime: "",
      dueDate,
      dueTime,
      reminderTime: dueTime || "09:00",
      recurrence,
      recurrenceDays: recurrence === "Weekly" ? recurrenceDays : [],
      steps,
      source: "ai",
      note: `Parsed & decomposed into ${steps.length} subtasks with Gemini (${model}) in ${elapsedSec}s.`,
    };
  } catch (err) {
    const reasonText =
      err instanceof Error && err.name === "AbortError"
        ? "Gemini timed out"
        : err instanceof Error && err.message
        ? `Gemini unavailable (${err.message})`
        : "Gemini unavailable";
    return {
      ...baseline,
      note: `${reasonText} — seamlessly fell back to on-device NLP parser.`,
    };
  }
}

/**
 * Generates 3-6 concise actionable subtasks for a given task title & description.
 * Uses Gemini 3.5 Flash-Lite with minimal thinking and automatic on-device fallback.
 */
export async function decomposeSubtasksWithAI(
  title: string,
  description = "",
  existingSteps: TaskStep[] = [],
  options?: {
    timeoutMs?: number;
    apiKeyOverride?: string;
  }
): Promise<SubtaskDecompositionResult> {
  const trimmedTitle = title.trim();
  const fallbackSteps = buildOnDeviceSubtasks(
    trimmedTitle,
    description,
    existingSteps
  );

  if (!trimmedTitle) {
    return {
      steps: [],
      source: "on-device",
      note: "Enter a task title first to generate subtasks.",
    };
  }

  const apiKey = (options?.apiKeyOverride ?? "").trim() || getConfiguredGeminiKey();
  if (!apiKey) {
    return {
      steps: fallbackSteps,
      source: "on-device",
      note: "Generated on-device subtasks (add EXPO_PUBLIC_GEMINI_API_KEY in .env for Gemini AI decomposition).",
    };
  }

  const existingList = existingSteps
    .map((s) => (s.title ?? "").trim())
    .filter(Boolean);

  const aiPrompt = [
    `Break this task into 3-5 concise, actionable subtasks (<=60 chars each, no numbering prefix).`,
    `Task title: ${JSON.stringify(trimmedTitle)}`,
    description.trim() ? `Description: ${JSON.stringify(description.trim().slice(0, 240))}` : "",
    existingList.length > 0
      ? `Avoid duplicating existing steps: ${JSON.stringify(existingList.slice(0, 8))}`
      : "",
  ]
    .filter(Boolean)
    .join("\n");

  const generationConfig: Record<string, unknown> = {
    temperature: 0.2,
    maxOutputTokens: 256,
    responseMimeType: "application/json",
    responseSchema: {
      type: "OBJECT",
      properties: {
        steps: {
          type: "ARRAY",
          items: { type: "STRING" },
        },
      },
      required: ["steps"],
    },
  };

  try {
    const { parsed, model, elapsedSec } = await callGeminiJsonWithFallback({
      apiKey,
      parts: [{ text: aiPrompt }],
      generationConfig,
      timeoutMs: options?.timeoutMs ?? DEFAULT_AI_TIMEOUT_MS,
    });
    const existingSet = new Set(existingList.map((s) => s.toLowerCase()));
    const rawSteps: string[] = Array.isArray(parsed?.steps)
      ? parsed.steps
          .filter(
            (s: any): s is string =>
              typeof s === "string" &&
              s.trim().length > 0 &&
              !existingSet.has(s.trim().toLowerCase())
          )
          .slice(0, 6)
      : [];

    if (rawSteps.length === 0) {
      throw new Error("No new steps returned");
    }

    return {
      steps: rawSteps.map((s, idx) => makeTaskStep(s, idx)),
      source: "ai",
      note: `Generated ${rawSteps.length} subtasks with Gemini (${model}) in ${elapsedSec}s.`,
    };
  } catch (err) {
    const reasonText =
      err instanceof Error && err.name === "AbortError"
        ? "Gemini timed out"
        : err instanceof Error && err.message
        ? `Gemini unavailable (${err.message})`
        : "Gemini unavailable";
    return {
      steps: fallbackSteps,
      source: "on-device",
      note: `${reasonText} — generated on-device subtasks.`,
    };
  }
}

export type VoiceTaskParseResult = {
  transcript: string;
  parsedTask: ParsedNLPCompositeTask | null;
  error?: string;
};

/**
 * Single-hop Multimodal Voice-to-Task Capture via Gemini 3.5 Flash-Lite:
 * Accepts base64 audio (e.g., audio/mp4 from expo-audio or audio/webm from MediaRecorder),
 * returns both the spoken transcript and the validated Task + steps[] payload in one call.
 */
export async function parseVoiceTaskWithAI(
  audioBase64: string,
  mimeType: string = "audio/mp4",
  options?: {
    timeoutMs?: number;
    apiKeyOverride?: string;
    availableCategories?: string[];
  }
): Promise<VoiceTaskParseResult> {
  const cleanedBase64 = (audioBase64 ?? "").trim();
  if (!cleanedBase64) {
    return {
      transcript: "",
      parsedTask: null,
      error: "No audio captured. Please try speaking again.",
    };
  }

  const apiKey =
    (options?.apiKeyOverride ?? "").trim() || getConfiguredGeminiKey();
  if (!apiKey) {
    return {
      transcript: "",
      parsedTask: null,
      error:
        "Voice transcription on mobile requires EXPO_PUBLIC_GEMINI_API_KEY in .env (or use keyboard dictation).",
    };
  }

  const nowMs = Date.now();
  const nowDate = new Date(nowMs);
  const todayStartMs = new Date(
    nowDate.getFullYear(),
    nowDate.getMonth(),
    nowDate.getDate(),
    0,
    0,
    0,
    0
  ).getTime();
  const referenceCalendar = buildUpcomingReferenceCalendar(nowDate);
  const categoriesHint =
    options?.availableCategories && options.availableCategories.length > 0
      ? options.availableCategories.slice(0, 10).join(", ")
      : "Personal, Study, Work, Finance, Health, Home, Errands";

  const aiPrompt = [
    `Reference calendar (strict ISO YYYY-MM-DD): ${referenceCalendar}.`,
    `Listen to the attached voice recording. First transcribe what the user said verbatim into "transcript" (or "" if silent/unintelligible).`,
    `Then parse the spoken task request into structured fields and 3-5 concise actionable subtasks.`,
    `Allowed priorities: Urgent, High, Medium, Low. Allowed efforts: Small, Medium, Large. Allowed categories: ${categoriesHint}.`,
    `Allowed recurrence: None, Daily, Weekdays, Weekly, Monthly, Yearly (recurrenceDays: 0=Sun..6=Sat for Weekly).`,
    `dueDateISO MUST be strict ISO YYYY-MM-DD (copy directly from the reference calendar for relative days like "today", "tomorrow", "this weekend", or weekday names; default to today if unspecified).`,
    `dueTime must be 24h HH:MM (or "" if unspecified), mins must be 15-240 step 15.`,
  ].join("\n");

  const generationConfig: Record<string, unknown> = {
    temperature: 0.15,
    maxOutputTokens: 600,
    responseMimeType: "application/json",
    responseSchema: {
      type: "OBJECT",
      properties: {
        transcript: { type: "STRING" },
        title: { type: "STRING" },
        desc: { type: "STRING" },
        priority: { type: "STRING" },
        effort: { type: "STRING" },
        mins: { type: "INTEGER" },
        category: { type: "STRING" },
        dueDateISO: { type: "STRING" },
        dueTime: { type: "STRING" },
        recurrence: { type: "STRING" },
        recurrenceDays: {
          type: "ARRAY",
          items: { type: "INTEGER" },
        },
        steps: {
          type: "ARRAY",
          items: { type: "STRING" },
        },
      },
      required: [
        "transcript",
        "title",
        "priority",
        "effort",
        "mins",
        "category",
        "dueDateISO",
        "steps",
      ],
    },
  };

  try {
    const { parsed, model, elapsedSec } = await callGeminiJsonWithFallback({
      apiKey,
      parts: [
        {
          inlineData: {
            mimeType,
            data: cleanedBase64,
          },
        },
        { text: aiPrompt },
      ],
      generationConfig,
      timeoutMs: options?.timeoutMs ?? 18000,
    });
    const transcript =
      typeof parsed?.transcript === "string" ? parsed.transcript.trim() : "";

    if (!transcript && (!parsed?.title || !String(parsed.title).trim())) {
      return {
        transcript: "",
        parsedTask: null,
        error: "Couldn't hear a clear task. Please speak closer to the mic and try again.",
      };
    }

    const baseline = parseNaturalLanguageTaskOnDevice(
      transcript || String(parsed?.title || ""),
      nowMs
    );

    const title =
      typeof parsed?.title === "string" && parsed.title.trim().length > 0
        ? parsed.title.trim().slice(0, 100)
        : baseline.taskTitle;
    const desc =
      typeof parsed?.desc === "string" ? parsed.desc.trim().slice(0, 300) : "";

    const rawMins = Number(parsed?.mins);
    const estimatedMinutes = isNaN(rawMins)
      ? baseline.estimatedMinutes
      : clamp(Math.round(rawMins / 15) * 15, 15, 240);

    const priority = VALID_PRIORITIES.includes(parsed?.priority)
      ? parsed.priority
      : normalizePriorityLabel(parsed?.priority || baseline.priority);

    const effort = VALID_EFFORTS.includes(parsed?.effort)
      ? parsed.effort
      : normalizeEffortLabel(parsed?.effort, estimatedMinutes);

    const category =
      typeof parsed?.category === "string" && parsed.category.trim().length > 0
        ? parsed.category.trim().slice(0, 32)
        : baseline.category;

    const parsedDueObj =
      parseISODate(parsed?.dueDateISO) ?? parseISODate(parsed?.dueDate);
    const mentionsPastExplicitly =
      /\byesterday\b/i.test(transcript) || /\b20\d{2}\b/.test(transcript);
    const isStalePastDate =
      parsedDueObj !== null &&
      parsedDueObj.getTime() < todayStartMs &&
      !mentionsPastExplicitly;
    const dueDate =
      parsedDueObj && !isStalePastDate
        ? formatDateDDMMYYYY(parsedDueObj)
        : baseline.dueDate;

    const parsedDueMins = parseTimeToMinutes(parsed?.dueTime);
    const dueTime =
      parsedDueMins !== null
        ? formatMinutesToHHMM(parsedDueMins)
        : baseline.dueTime;

    const recurrence = VALID_RECURRENCES.includes(parsed?.recurrence)
      ? parsed.recurrence
      : normalizeRecurrenceLabel(parsed?.recurrence || baseline.recurrence);

    const recurrenceDays = Array.isArray(parsed?.recurrenceDays)
      ? Array.from(
          new Set<number>(
            parsed.recurrenceDays
              .map((n: any) => Number(n))
              .filter((n: number) => Number.isInteger(n) && n >= 0 && n <= 6)
          )
        ).sort((a, b) => a - b)
      : baseline.recurrenceDays;

    const rawSteps: string[] = Array.isArray(parsed?.steps)
      ? parsed.steps
          .filter(
            (s: any): s is string =>
              typeof s === "string" && s.trim().length > 0
          )
          .slice(0, 6)
      : [];
    const steps: TaskStep[] =
      rawSteps.length > 0
        ? rawSteps.map((s, idx) => makeTaskStep(s, idx))
        : baseline.steps;

    return {
      transcript: transcript || title,
      parsedTask: {
        taskTitle: title,
        taskDescription: desc,
        priority,
        effort,
        estimatedMinutes,
        category,
        taskStartDate: dueDate,
        startTime: "",
        dueDate,
        dueTime,
        reminderTime: dueTime || "09:00",
        recurrence,
        recurrenceDays: recurrence === "Weekly" ? recurrenceDays : [],
        steps,
        source: "ai",
        note: `Voice transcribed & broken into ${steps.length} subtasks with Gemini (${model}) in ${elapsedSec}s.`,
      },
    };
  } catch (err) {
    const reasonText =
      err instanceof Error && err.name === "AbortError"
        ? "Voice parsing timed out"
        : err instanceof Error && err.message
        ? `Voice parsing failed (${err.message})`
        : "Voice parsing unavailable";
    return {
      transcript: "",
      parsedTask: null,
      error: `${reasonText}. You can still type or use keyboard dictation.`,
    };
  }
}

// ============================================================================
// Pillar 3A: AI Inbox Urgency Filtering & Alert Fatigue Suppression
// ============================================================================

export type InboxAlertInput = {
  id: string;
  kind: "overdue" | "comments" | "recent";
  title: string;
  subtitle: string;
  timestamp: number;
  task: TaskItem;
};

export type InboxUrgencyTier = "Critical" | "Important" | "Low Noise";

export type InboxUrgencyInsight = {
  alertId: string;
  urgencyScore: number; // 0.05..0.99
  tier: InboxUrgencyTier;
  suppressByDefault: boolean;
  reason: string;
  source: IntelligenceSource;
};

export type InboxUrgencyResult = {
  map: Record<string, InboxUrgencyInsight>;
  source: IntelligenceSource;
  note?: string;
  fingerprint: string;
  generatedAt: number;
};

const aiInboxUrgencyCache = new Map<string, InboxUrgencyResult>();

export function buildInboxAlertsFingerprint(alerts: InboxAlertInput[]): string {
  return alerts
    .map((a) => `${a.id}:${a.kind}:${a.timestamp}:${a.task.status ?? ""}:${a.task.priority ?? ""}`)
    .sort()
    .join("|");
}

export function getInboxTierStyle(tier: InboxUrgencyTier): {
  bg: string;
  text: string;
  border: string;
} {
  if (tier === "Critical") {
    return {
      bg: "rgba(220, 76, 62, 0.16)",
      text: "#DC4C3E",
      border: "rgba(220, 76, 62, 0.35)",
    };
  }
  if (tier === "Important") {
    return {
      bg: "rgba(69, 115, 210, 0.16)",
      text: "#4573D2",
      border: "rgba(69, 115, 210, 0.35)",
    };
  }
  return {
    bg: "rgba(100, 116, 139, 0.15)",
    text: "#64748B",
    border: "rgba(100, 116, 139, 0.3)",
  };
}

function tierFromUrgencyScore(score: number): InboxUrgencyTier {
  if (score >= 0.72) return "Critical";
  if (score >= 0.42) return "Important";
  return "Low Noise";
}

/**
 * Deterministic On-Device Inbox Urgency Scorer (combines task S_i(t),
 * alert kind weight, @mention boost, and recency to suppress routine noise).
 */
export function scoreInboxAlertsOnDevice(
  alerts: InboxAlertInput[],
  nowMs: number = Date.now(),
  note?: string
): InboxUrgencyResult {
  const map: Record<string, InboxUrgencyInsight> = {};

  for (const alert of alerts) {
    const taskScore = computeTaskPriorityScore(alert.task, nowMs);
    const isCompleted = alert.task.status === "Completed";
    const hasMention = /@[a-zA-Z0-9._-]+/.test(`${alert.title} ${alert.subtitle}`);
    const ageHours =
      alert.timestamp > 0
        ? Math.max(0, (nowMs - alert.timestamp) / 3600000)
        : 48;
    const recencyBoost = Math.exp(-0.02 * ageHours); // 0..1

    let raw = 0.25;
    let reason = "Routine workspace activity";

    if (alert.kind === "overdue") {
      raw = 0.58 + 0.38 * taskScore;
      reason = `Overdue obligation · S(t) ${taskScore.toFixed(2)}`;
    } else if (alert.kind === "comments") {
      raw =
        (hasMention ? 0.54 : 0.38) +
        0.28 * taskScore +
        0.16 * recencyBoost;
      reason = hasMention
        ? "Direct @mention discussion"
        : "Active teammate comment";
    } else {
      // "recent" update
      if (isCompleted) {
        raw = 0.18 + 0.12 * recencyBoost;
        reason = "Completed status log (low urgency)";
      } else {
        raw = 0.2 + 0.32 * taskScore + 0.12 * recencyBoost;
        reason =
          raw >= 0.42
            ? `Active task update · S(t) ${taskScore.toFixed(2)}`
            : "Routine status update";
      }
    }

    const urgencyScore = clamp(Number(raw.toFixed(2)), 0.05, 0.99);
    const tier = tierFromUrgencyScore(urgencyScore);
    const suppressByDefault = tier === "Low Noise" && alert.kind === "recent";

    map[alert.id] = {
      alertId: alert.id,
      urgencyScore,
      tier,
      suppressByDefault,
      reason,
      source: "on-device",
    };
  }

  return {
    map,
    source: "on-device",
    note,
    fingerprint: buildInboxAlertsFingerprint(alerts),
    generatedAt: nowMs,
  };
}

/**
 * User-triggered & cached Gemini AI Inbox Urgency Filter.
 * Prioritizes critical alerts and identifies low-noise updates to suppress alert fatigue.
 */
export async function rankInboxUrgencyWithAI(
  alerts: InboxAlertInput[],
  options?: {
    forceRefresh?: boolean;
    timeoutMs?: number;
    apiKeyOverride?: string;
  }
): Promise<InboxUrgencyResult> {
  const nowMs = Date.now();
  const fingerprint = buildInboxAlertsFingerprint(alerts);
  if (!options?.forceRefresh) {
    const cached = aiInboxUrgencyCache.get(fingerprint);
    if (
      cached &&
      cached.source === "ai" &&
      nowMs - cached.generatedAt < 5 * 60 * 1000
    ) {
      return cached;
    }
  }

  const baseline = scoreInboxAlertsOnDevice(alerts, nowMs);
  if (alerts.length === 0) return baseline;

  const apiKey =
    (options?.apiKeyOverride ?? "").trim() || getConfiguredGeminiKey();
  if (!apiKey) {
    return {
      ...baseline,
      note: "Scored locally with on-device urgency engine (add EXPO_PUBLIC_GEMINI_API_KEY in .env for Gemini AI filtering).",
    };
  }

  const topAlerts = [...alerts]
    .sort(
      (a, b) =>
        (baseline.map[b.id]?.urgencyScore ?? 0) -
        (baseline.map[a.id]?.urgencyScore ?? 0)
    )
    .slice(0, 20);

  const compactAlerts = topAlerts.map((a) => ({
    id: a.id,
    kind: a.kind,
    title: a.title.slice(0, 64),
    sub: a.subtitle.slice(0, 72),
    prio: a.task.priority || "Low",
    st: a.task.status || "To Do",
    base: baseline.map[a.id]?.urgencyScore ?? 0.5,
  }));

  const aiPrompt = [
    `Classify these task Inbox alerts to reduce notification fatigue.`,
    `Never suppress overdue obligations (kind="overdue"). Suppress routine completed/minor status logs (suppress=true).`,
    `Return JSON {"a":[{"id":string,"u":0.05-0.99,"sup":boolean,"why":<=48ch}]}.`,
    `Alerts:${JSON.stringify(compactAlerts)}`,
  ].join("\n");

  const generationConfig: Record<string, unknown> = {
    temperature: 0.1,
    maxOutputTokens: Math.min(1024, Math.max(220, compactAlerts.length * 52)),
    responseMimeType: "application/json",
    responseSchema: {
      type: "OBJECT",
      properties: {
        a: {
          type: "ARRAY",
          items: {
            type: "OBJECT",
            properties: {
              id: { type: "STRING" },
              u: { type: "NUMBER" },
              sup: { type: "BOOLEAN" },
              why: { type: "STRING" },
            },
            required: ["id", "u", "sup", "why"],
          },
        },
      },
      required: ["a"],
    },
  };

  try {
    const { parsed, model, elapsedSec } = await callGeminiJsonWithFallback({
      apiKey,
      parts: [{ text: aiPrompt }],
      generationConfig,
      timeoutMs: options?.timeoutMs ?? DEFAULT_AI_TIMEOUT_MS,
    });
    const list = Array.isArray(parsed?.a) ? parsed.a : [];
    if (list.length === 0) throw new Error("Missing alert rankings");

    const alertKindById = new Map(alerts.map((a) => [a.id, a.kind]));
    const mergedMap: Record<string, InboxUrgencyInsight> = { ...baseline.map };
    let applied = 0;

    for (const item of list) {
      const id = item?.id;
      if (!id || typeof id !== "string" || !mergedMap[id]) continue;
      const base = mergedMap[id];
      const rawU = Number(item.u);
      const urgencyScore = isNaN(rawU)
        ? base.urgencyScore
        : clamp(Number(rawU.toFixed(2)), 0.05, 0.99);
      const isOverdue = alertKindById.get(id) === "overdue";
      const tier = isOverdue && urgencyScore < 0.72
        ? "Critical"
        : tierFromUrgencyScore(urgencyScore);
      const suppressByDefault = isOverdue ? false : Boolean(item.sup);
      mergedMap[id] = {
        alertId: id,
        urgencyScore,
        tier,
        suppressByDefault,
        reason:
          typeof item.why === "string" && item.why.trim().length > 0
            ? item.why.trim().slice(0, 72)
            : base.reason,
        source: "ai",
      };
      applied += 1;
    }

    if (applied === 0) throw new Error("No matching alert IDs");

    const aiResult: InboxUrgencyResult = {
      map: mergedMap,
      source: "ai",
      note: `Filtered ${applied} ${applied === 1 ? "alert" : "alerts"} with Gemini (${model}) in ${elapsedSec}s.`,
      fingerprint,
      generatedAt: nowMs,
    };
    aiInboxUrgencyCache.set(fingerprint, aiResult);
    return aiResult;
  } catch (err) {
    const reasonText =
      err instanceof Error && err.name === "AbortError"
        ? "Gemini timed out"
        : err instanceof Error && err.message
        ? `Gemini unavailable (${err.message})`
        : "Gemini unavailable";
    return {
      ...baseline,
      note: `${reasonText} — using on-device urgency scoring.`,
    };
  }
}

// ============================================================================
// Pillar 3B: Dashboard Bottleneck Forecasting Engine
// ============================================================================

export type BottleneckSeverity = "high" | "medium" | "low";
export type BottleneckCategory =
  | "Overdue Backlog"
  | "Deadline Cluster"
  | "Stalled WIP"
  | "Workload Skew";

export type DashboardBottleneckItem = {
  id: string;
  severity: BottleneckSeverity;
  category: BottleneckCategory;
  title: string;
  detail: string;
  recommendation: string;
  affectedTaskKeys: string[];
};

export type DashboardForecastResult = {
  overallRisk: "Healthy" | "Watch" | "At Risk";
  summary: string;
  bottlenecks: DashboardBottleneckItem[];
  source: IntelligenceSource;
  note?: string;
  fingerprint: string;
  generatedAt: number;
};

const aiDashboardForecastCache = new Map<string, DashboardForecastResult>();

/**
 * Deterministic On-Device Bottleneck Analyzer:
 * Detects overdue backlogs, 7-day capacity/deadline clusters, stalled WIP,
 * and assignee workload skew in O(n) with clickable affectedTaskKeys[].
 */
export function analyzeDashboardBottlenecksOnDevice(
  tasks: TaskItem[],
  nowMs: number = Date.now(),
  note?: string
): DashboardForecastResult {
  const nowDate = new Date(nowMs);
  const todayStartMs = new Date(
    nowDate.getFullYear(),
    nowDate.getMonth(),
    nowDate.getDate(),
    0,
    0,
    0,
    0
  ).getTime();
  const next7EndMs = todayStartMs + 7 * 86400000;

  const activeTasks = tasks.filter((t) => t.status !== "Completed");
  const bottlenecks: DashboardBottleneckItem[] = [];

  // 1. Overdue & Critical Backlog
  const overdueTasks = activeTasks.filter((t) => {
    const d = parseDateDDMMYYYY(t.dueDate);
    return d !== null && d.getTime() < todayStartMs;
  });
  if (overdueTasks.length > 0) {
    const highUrgencyOverdue = overdueTasks.filter(
      (t) => computeTaskPriorityScore(t, nowMs) >= 0.72
    );
    bottlenecks.push({
      id: "bn-overdue",
      severity:
        overdueTasks.length >= 3 || highUrgencyOverdue.length >= 1
          ? "high"
          : "medium",
      category: "Overdue Backlog",
      title: `${overdueTasks.length} overdue ${
        overdueTasks.length === 1 ? "task" : "tasks"
      } slipping past deadline`,
      detail:
        highUrgencyOverdue.length > 0
          ? `${highUrgencyOverdue.length} marked critical priority (S(t) ≥ 0.72).`
          : "Unresolved past-due items are accumulating carry-over drag.",
      recommendation:
        "Use List → Overdue Reschedule or Smart Plan to re-slot overdue tasks into open windows.",
      affectedTaskKeys: overdueTasks.map((t) => t.key),
    });
  }

  // 2. 7-Day Capacity Overload & Deadline Clusters
  const byDay = new Map<string, { mins: number; tasks: TaskItem[] }>();
  for (const t of activeTasks) {
    const d = parseDateDDMMYYYY(t.dueDate);
    if (!d) continue;
    const ms = d.getTime();
    if (ms < todayStartMs || ms > next7EndMs) continue;
    const dStr = formatDateDDMMYYYY(d);
    const mins = estimateSmartDurationMinutes(t, tasks);
    const entry = byDay.get(dStr) ?? { mins: 0, tasks: [] };
    entry.mins += mins;
    entry.tasks.push(t);
    byDay.set(dStr, entry);
  }

  const peakDays = Array.from(byDay.entries())
    .filter(
      ([, info]) =>
        info.mins > DAILY_CAPACITY_MINUTES * 0.75 || info.tasks.length >= 3
    )
    .sort((a, b) => b[1].mins - a[1].mins);

  if (peakDays.length > 0) {
    const [peakDate, peakInfo] = peakDays[0];
    const hrs = (peakInfo.mins / 60).toFixed(1);
    const overloaded = peakInfo.mins > DAILY_CAPACITY_MINUTES;
    bottlenecks.push({
      id: `bn-cluster-${peakDate}`,
      severity: overloaded ? "high" : "medium",
      category: "Deadline Cluster",
      title: `Workload spike on ${peakDate} (${peakInfo.tasks.length} tasks · ${hrs}h)`,
      detail: overloaded
        ? `Exceeds daily 8.0h capacity by ${((peakInfo.mins - DAILY_CAPACITY_MINUTES) / 60).toFixed(1)}h.`
        : `Concentrated cluster approaching daily capacity (${hrs}h / 8.0h).`,
      recommendation:
        "Move 1–2 medium/low tasks to adjacent lighter days using Smart Plan free slots.",
      affectedTaskKeys: peakInfo.tasks.map((t) => t.key),
    });
  }

  // 3. Stalled Work-In-Progress (WIP)
  const stalledWip = activeTasks.filter((t) => {
    if (t.status !== "In Progress") return false;
    const pct = t.progressPercent ?? 0;
    const lastTouch = t.updatedDate || t.startDate || 0;
    const staleDays =
      lastTouch > 0 ? (nowMs - lastTouch) / 86400000 : 0;
    return pct <= 30 || staleDays >= 4;
  });

  if (stalledWip.length > 0) {
    bottlenecks.push({
      id: "bn-stalled-wip",
      severity: stalledWip.length >= 3 ? "high" : "medium",
      category: "Stalled WIP",
      title: `${stalledWip.length} in-progress ${
        stalledWip.length === 1 ? "task" : "tasks"
      } showing low momentum`,
      detail:
        "Tasks started with ≤30% progress or untouched for 4+ days risk hidden delays.",
      recommendation:
        "Break stalled items into smaller subtasks using AI Break Down to unblock progress.",
      affectedTaskKeys: stalledWip.map((t) => t.key),
    });
  }

  // 4. Assignee Workload Skew (when 2+ assignees exist)
  const byAssignee = new Map<string, TaskItem[]>();
  for (const t of activeTasks) {
    const name = (t.CreatedUser?.CreatedUserName ?? "").trim();
    if (!name) continue;
    const list = byAssignee.get(name) ?? [];
    list.push(t);
    byAssignee.set(name, list);
  }
  if (byAssignee.size >= 2 && activeTasks.length >= 4) {
    const sortedAssignees = Array.from(byAssignee.entries()).sort(
      (a, b) => b[1].length - a[1].length
    );
    const [topName, topList] = sortedAssignees[0];
    const share = topList.length / activeTasks.length;
    if (share >= 0.65) {
      bottlenecks.push({
        id: "bn-skew",
        severity: share >= 0.8 ? "medium" : "low",
        category: "Workload Skew",
        title: `${topName} holds ${Math.round(share * 100)}% of active tasks`,
        detail: `${topList.length} of ${activeTasks.length} incomplete tasks are concentrated on one person.`,
        recommendation:
          "Reassign non-critical tasks to balance team throughput before upcoming deadlines.",
        affectedTaskKeys: topList.map((t) => t.key),
      });
    }
  }

  const highCount = bottlenecks.filter((b) => b.severity === "high").length;
  const medCount = bottlenecks.filter((b) => b.severity === "medium").length;
  const overallRisk: DashboardForecastResult["overallRisk"] =
    highCount >= 1 ? "At Risk" : medCount >= 1 ? "Watch" : "Healthy";

  let summary = "";
  if (activeTasks.length === 0) {
    summary = "All tasks are completed — no delivery bottlenecks detected.";
  } else if (overallRisk === "Healthy") {
    summary = `Schedule looks balanced across ${activeTasks.length} active ${
      activeTasks.length === 1 ? "task" : "tasks"
    } with no immediate overload or overdue risks.`;
  } else if (overallRisk === "At Risk") {
    summary = `Detected ${highCount} high-severity ${
      highCount === 1 ? "bottleneck" : "bottlenecks"
    } across ${activeTasks.length} active tasks. Prioritize overdue recovery and capacity rebalancing.`;
  } else {
    summary = `Detected ${bottlenecks.length} moderate schedule ${
      bottlenecks.length === 1 ? "risk" : "risks"
    }. Proactive rescheduling this week will keep deliverables on track.`;
  }

  return {
    overallRisk,
    summary,
    bottlenecks,
    source: "on-device",
    note,
    fingerprint: buildTaskFingerprint(tasks),
    generatedAt: nowMs,
  };
}

/**
 * User-triggered & cached Gemini AI Bottleneck Forecaster for Dashboard View.
 * Sends compact telemetry + top risk tasks to Gemini 3.5 Flash-Lite with instant fallback.
 */
export async function forecastDashboardBottlenecksWithAI(
  tasks: TaskItem[],
  options?: {
    forceRefresh?: boolean;
    timeoutMs?: number;
    apiKeyOverride?: string;
  }
): Promise<DashboardForecastResult> {
  const nowMs = Date.now();
  const fingerprint = buildTaskFingerprint(tasks);
  if (!options?.forceRefresh) {
    const cached = aiDashboardForecastCache.get(fingerprint);
    if (
      cached &&
      cached.source === "ai" &&
      nowMs - cached.generatedAt < 5 * 60 * 1000
    ) {
      return cached;
    }
  }

  const baseline = analyzeDashboardBottlenecksOnDevice(tasks, nowMs);
  const activeTasks = tasks.filter((t) => t.status !== "Completed");
  if (activeTasks.length === 0) return baseline;

  const apiKey =
    (options?.apiKeyOverride ?? "").trim() || getConfiguredGeminiKey();
  if (!apiKey) {
    return {
      ...baseline,
      note: "Forecast computed on-device (add EXPO_PUBLIC_GEMINI_API_KEY in .env for Gemini AI bottleneck insights).",
    };
  }

  const todayISO = formatDateISO(new Date(nowMs));
  const topRiskTasks = [...activeTasks]
    .sort((a, b) => computeTaskPriorityScore(b, nowMs) - computeTaskPriorityScore(a, nowMs))
    .slice(0, 12)
    .map((t) => ({
      k: t.key,
      t: (t.taskTitle ?? "Untitled").slice(0, 50),
      st: t.status || "To Do",
      p: t.priority || "Low",
      d: t.dueDate || "",
      m: estimateSmartDurationMinutes(t, tasks),
      pct: t.progressPercent ?? 0,
      s: computeTaskPriorityScore(t, nowMs),
    }));

  const telemetry = {
    todayISO,
    totalTasks: tasks.length,
    activeCount: activeTasks.length,
    completedCount: tasks.length - activeTasks.length,
    detectedRisks: baseline.bottlenecks.map((b) => ({
      cat: b.category,
      sev: b.severity,
      title: b.title,
      keys: b.affectedTaskKeys.slice(0, 8),
    })),
    topRiskTasks,
  };

  const aiPrompt = [
    `You are a project delivery forecaster. Analyze this task telemetry and forecast concrete bottlenecks over the next 7 days.`,
    `Return JSON {"risk":"Healthy"|"Watch"|"At Risk","summary":<=140ch,"items":[{"sev":"high"|"medium"|"low","cat":"Overdue Backlog"|"Deadline Cluster"|"Stalled WIP"|"Workload Skew","title":<=60ch,"detail":<=95ch,"rec":<=95ch,"keys":[taskKeys]}]}.`,
    `Only reference task keys present in topRiskTasks or detectedRisks. Keep items concise (1-3 items).`,
    `Telemetry:${JSON.stringify(telemetry)}`,
  ].join("\n");

  const generationConfig: Record<string, unknown> = {
    temperature: 0.2,
    maxOutputTokens: 560,
    responseMimeType: "application/json",
    responseSchema: {
      type: "OBJECT",
      properties: {
        risk: { type: "STRING" },
        summary: { type: "STRING" },
        items: {
          type: "ARRAY",
          items: {
            type: "OBJECT",
            properties: {
              sev: { type: "STRING" },
              cat: { type: "STRING" },
              title: { type: "STRING" },
              detail: { type: "STRING" },
              rec: { type: "STRING" },
              keys: {
                type: "ARRAY",
                items: { type: "STRING" },
              },
            },
            required: ["sev", "cat", "title", "detail", "rec", "keys"],
          },
        },
      },
      required: ["risk", "summary", "items"],
    },
  };

  try {
    const { parsed, model, elapsedSec } = await callGeminiJsonWithFallback({
      apiKey,
      parts: [{ text: aiPrompt }],
      generationConfig,
      timeoutMs: options?.timeoutMs ?? DEFAULT_AI_TIMEOUT_MS,
    });
    const validKeySet = new Set(tasks.map((t) => t.key));

    const overallRisk: DashboardForecastResult["overallRisk"] =
      parsed?.risk === "Healthy" ||
      parsed?.risk === "Watch" ||
      parsed?.risk === "At Risk"
        ? parsed.risk
        : baseline.overallRisk;

    const summary =
      typeof parsed?.summary === "string" && parsed.summary.trim().length > 0
        ? parsed.summary.trim().slice(0, 180)
        : baseline.summary;

    const validCats: BottleneckCategory[] = [
      "Overdue Backlog",
      "Deadline Cluster",
      "Stalled WIP",
      "Workload Skew",
    ];
    const validSevs: BottleneckSeverity[] = ["high", "medium", "low"];

    const rawItems = Array.isArray(parsed?.items) ? parsed.items : [];
    const aiBottlenecks: DashboardBottleneckItem[] = rawItems
      .slice(0, 4)
      .map((it: any, idx: number): DashboardBottleneckItem | null => {
        if (!it || typeof it.title !== "string" || !it.title.trim()) return null;
        const sev: BottleneckSeverity = validSevs.includes(it.sev)
          ? it.sev
          : "medium";
        const cat: BottleneckCategory = validCats.includes(it.cat)
          ? it.cat
          : "Deadline Cluster";
        const keys: string[] = Array.isArray(it.keys)
          ? Array.from(
              new Set<string>(
                it.keys.filter(
                  (k: any): k is string =>
                    typeof k === "string" && validKeySet.has(k)
                )
              )
            )
          : [];
        return {
          id: `ai-bn-${idx}-${Date.now()}`,
          severity: sev,
          category: cat,
          title: it.title.trim().slice(0, 80),
          detail:
            typeof it.detail === "string" ? it.detail.trim().slice(0, 140) : "",
          recommendation:
            typeof it.rec === "string" ? it.rec.trim().slice(0, 140) : "",
          affectedTaskKeys: keys,
        };
      })
      .filter((x: DashboardBottleneckItem | null): x is DashboardBottleneckItem => x !== null);

    const aiResult: DashboardForecastResult = {
      overallRisk,
      summary,
      bottlenecks:
        aiBottlenecks.length > 0 ? aiBottlenecks : baseline.bottlenecks,
      source: "ai",
      note: `Forecasted with Gemini (${model}) in ${elapsedSec}s.`,
      fingerprint,
      generatedAt: nowMs,
    };
    aiDashboardForecastCache.set(fingerprint, aiResult);
    return aiResult;
  } catch (err) {
    const reasonText =
      err instanceof Error && err.name === "AbortError"
        ? "Gemini timed out"
        : err instanceof Error && err.message
        ? `Gemini unavailable (${err.message})`
        : "Gemini unavailable";
    return {
      ...baseline,
      note: `${reasonText} — showing on-device bottleneck analysis.`,
    };
  }
}
