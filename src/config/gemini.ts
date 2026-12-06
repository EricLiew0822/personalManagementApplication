// Shared Gemini Developer REST API client for all modules
// (TaskManagement, MoneyManagement, HealthFitness)

function stripWrappingQuotes(value?: string): string {
  return (value ?? "").trim().replace(/^["']|["']$/g, "").trim();
}

export const DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite";

const FALLBACK_GEMINI_MODELS = [
  "gemini-3.5-flash-lite",
  "gemini-3.6-flash",
  "gemini-2.5-flash-lite",
  "gemini-2.5-flash",
] as const;

const RETRYABLE_HTTP_STATUSES = new Set([404, 429, 500, 503, 504]);

// Static process.env access is required for Expo/Metro Babel inlining on iOS & Android
export function getGeminiApiKey(): string {
  return stripWrappingQuotes(process.env.EXPO_PUBLIC_GEMINI_API_KEY);
}

export function hasGeminiApiKey(): boolean {
  return getGeminiApiKey().length > 0;
}

export function getPrimaryGeminiModel(): string {
  return (
    stripWrappingQuotes(process.env.EXPO_PUBLIC_GEMINI_MODEL) ||
    DEFAULT_GEMINI_MODEL
  );
}

export function getGeminiModels(): string[] {
  const primary = getPrimaryGeminiModel();
  return Array.from(new Set<string>([primary, ...FALLBACK_GEMINI_MODELS]));
}

export type GeminiPart =
  | { text: string }
  | { inlineData: { mimeType: string; data: string } }
  | Record<string, unknown>;

export type GeminiContent = {
  role: "user" | "model";
  parts: GeminiPart[];
};

export type CallGeminiParams = {
  contents: GeminiContent[];
  systemInstruction?: string;
  generationConfig?: Record<string, unknown>;
  timeoutMs?: number;
  apiKeyOverride?: string;
  modelsOverride?: string[];
};

export type CallGeminiResult = {
  text: string;
  model: string;
  elapsedSec: string;
};

/**
 * Unified Gemini REST API caller with automatic failover across lightweight
 * Flash/Flash-Lite models on transient HTTP 404/429/500/503/504 errors or timeouts.
 * Makes only 1 API call when the primary model succeeds.
 */
export async function callGeminiContent(
  params: CallGeminiParams
): Promise<CallGeminiResult> {
  const apiKey = (params.apiKeyOverride ?? "").trim() || getGeminiApiKey();
  if (!apiKey) {
    throw new Error(
      "Missing EXPO_PUBLIC_GEMINI_API_KEY in .env for Gemini API."
    );
  }

  const candidates =
    params.modelsOverride && params.modelsOverride.length > 0
      ? params.modelsOverride
      : getGeminiModels();

  const totalBudgetMs = params.timeoutMs ?? 25_000;
  const startedAtMs = Date.now();
  let lastError: unknown = new Error("Gemini API unavailable");

  for (let i = 0; i < candidates.length; i++) {
    const model = candidates[i];
    const remainingMs = totalBudgetMs - (Date.now() - startedAtMs);
    if (remainingMs <= 800 && i > 0) break;

    const attemptTimeoutMs = Math.max(
      4000,
      i === 0
        ? Math.min(remainingMs, Math.round(totalBudgetMs * 0.65))
        : remainingMs
    );

    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      model
    )}:generateContent?key=${encodeURIComponent(apiKey)}`;

    const genConfig: Record<string, unknown> = {
      ...(params.generationConfig ?? {}),
    };
    if (/gemini-3/i.test(model)) {
      genConfig.thinkingConfig = { thinkingLevel: "MINIMAL" };
    } else {
      delete genConfig.thinkingConfig;
    }

    const requestBody: Record<string, unknown> = {
      contents: params.contents,
      generationConfig: genConfig,
    };
    if (params.systemInstruction && params.systemInstruction.trim()) {
      requestBody.systemInstruction = {
        parts: [{ text: params.systemInstruction.trim() }],
      };
    }

    const controller =
      typeof AbortController !== "undefined" ? new AbortController() : null;
    const timeoutId = setTimeout(() => controller?.abort(), attemptTimeoutMs);

    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller?.signal,
        body: JSON.stringify(requestBody),
      });
      clearTimeout(timeoutId);

      if (!response.ok) {
        const errText = await response.text().catch(() => "");
        const err = new Error(
          `Gemini API [${response.status}]: ${errText.slice(0, 180)}`
        ) as Error & { status?: number };
        err.status = response.status;
        lastError = err;

        if (
          RETRYABLE_HTTP_STATUSES.has(response.status) &&
          i < candidates.length - 1
        ) {
          continue;
        }
        throw err;
      }

      const data = (await response.json()) as {
        candidates?: { content?: { parts?: { text?: string }[] } }[];
      };
      const text = (data.candidates?.[0]?.content?.parts ?? [])
        .map((p) => p.text ?? "")
        .join("")
        .trim();

      if (!text) {
        lastError = new Error("Empty Gemini response");
        if (i < candidates.length - 1) continue;
        throw lastError;
      }

      const elapsedSec = ((Date.now() - startedAtMs) / 1000).toFixed(1);
      return { text, model, elapsedSec };
    } catch (error) {
      clearTimeout(timeoutId);
      const isAbort =
        error instanceof Error &&
        (error.name === "AbortError" ||
          error.message.toLowerCase().includes("abort"));
      if (isAbort) {
        lastError = new Error(
          `Gemini timed out after ${Math.round(attemptTimeoutMs / 1000)}s`
        );
        if (i < candidates.length - 1) continue;
        throw lastError;
      }
      const status = (error as { status?: number })?.status;
      if (
        status &&
        RETRYABLE_HTTP_STATUSES.has(status) &&
        i < candidates.length - 1
      ) {
        lastError = error;
        continue;
      }
      throw error;
    }
  }

  throw lastError;
}
