// Talks directly to the Gemini API using the shared src/config/gemini.ts client.
// With no Gemini API key configured in .env, a rule-based reply keeps the app usable offline.

import {
  callGeminiContent,
  hasGeminiApiKey,
  type GeminiContent,
} from "../../../config/gemini";
import type { CoachMessage, HealthData } from "../types/healthTypes";
import type { DailyRecommendation } from "../engines/recommend";
import { offlineReply } from "../engines/offlineCoach";

export const coachIsOnline = hasGeminiApiKey();

const HEALTH_COACH_SYSTEM_PROMPT = [
  "You are a supportive, concise personal health & fitness coach inside a mobile app.",
  "Ground every reply strictly in the user's logged data provided below.",
  "Keep replies short (2-4 clear sentences or brief bullet points), practical, and encouraging.",
  "Never diagnose medical conditions or prescribe medication; advise consulting a clinician for medical concerns.",
].join(" ");

export async function askCoach(
  context: string,
  history: CoachMessage[],
  rec: DailyRecommendation,
  data: HealthData,
  today: string
): Promise<string> {
  const latestUserText = history[history.length - 1]?.text ?? "";
  if (!hasGeminiApiKey()) {
    return offlineReply(latestUserText, rec, data, today);
  }

  const recentTurns: GeminiContent[] = history
    .slice(-12)
    .filter((m) => (m.text ?? "").trim().length > 0)
    .map((m) => ({
      role: m.role === "assistant" ? "model" : "user",
      parts: [{ text: m.text.trim() }],
    }));

  // Gemini requires conversation contents to begin with a "user" turn
  while (recentTurns.length > 0 && recentTurns[0].role !== "user") {
    recentTurns.shift();
  }

  if (recentTurns.length === 0) {
    recentTurns.push({
      role: "user",
      parts: [{ text: latestUserText || "Give me a quick summary for today." }],
    });
  }

  const systemInstruction = `${HEALTH_COACH_SYSTEM_PROMPT}\n\nToday: ${today}\nUser logged health summary:\n${context}`;

  try {
    const result = await callGeminiContent({
      contents: recentTurns,
      systemInstruction,
      generationConfig: {
        temperature: 0.45,
        maxOutputTokens: 360,
      },
      timeoutMs: 25_000,
    });
    return result.text;
  } catch (error) {
    console.warn("Health Coach Gemini API error:", error);
    throw new Error(
      error instanceof Error
        ? error.message
        : "Couldn't reach Gemini API. Please check your connection and try again."
    );
  }
}
