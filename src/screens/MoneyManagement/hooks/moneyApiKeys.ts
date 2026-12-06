import {
  getGeminiApiKey,
  getGeminiModels,
  getPrimaryGeminiModel,
} from "../../../config/gemini";

// Money Management API keys
// EODHD (Bursa stock closes, free 20 calls/day): https://eodhd.com/register
// API Ninjas (gold price USD/oz): https://api-ninjas.com/register
// CoinGecko Demo (crypto, free 10,000 calls/month): https://www.coingecko.com/en/api/pricing
// Frankfurter (USD→MYR rate) needs no key
export const EODHD_API_KEY = process.env.EXPO_PUBLIC_EODHD_API_KEY ?? "";
export const API_NINJAS_KEY = process.env.EXPO_PUBLIC_API_NINJAS_KEY ?? "";
export const COINGECKO_DEMO_KEY = "";

// Disabled: Money Management AI uses the shared Gemini client (src/config/gemini.ts) with EXPO_PUBLIC_GEMINI_API_KEY.
export const APP_CHECK_DEBUG_TOKEN = "";

export function getMoneyGeminiApiKey(): string {
  return getGeminiApiKey();
}

export const GEMINI_MODELS: string[] = getGeminiModels();

export const GEMINI_MODEL = getPrimaryGeminiModel(); // Displayed on Money Settings screen
