// Money Management price API keys (Gemini AI uses the shared client in src/config/gemini.ts)
// EODHD (Bursa stock closes, free 20 calls/day): https://eodhd.com/register
// API Ninjas (gold price USD/oz): https://api-ninjas.com/register
// CoinGecko Demo (crypto, free 10,000 calls/month): https://www.coingecko.com/en/api/pricing
// Frankfurter (USD→MYR rate) needs no key
export const EODHD_API_KEY = process.env.EXPO_PUBLIC_EODHD_API_KEY ?? "";
export const API_NINJAS_KEY = process.env.EXPO_PUBLIC_API_NINJAS_KEY ?? "";
export const COINGECKO_DEMO_KEY = "";
