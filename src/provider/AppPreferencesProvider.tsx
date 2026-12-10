import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { useColorScheme } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useTheme as useRapiTheme } from "react-native-rapi-ui";
import {
  type AppLanguageCode,
  translateNode,
  translateText,
} from "../i18n/translations";
import { setActiveCurrencyDisplay } from "../screens/MoneyManagement/data/moneyShared";

export type { AppLanguageCode };

const STORAGE_KEY = "@pma/app-preferences-v1";
const KG_TO_LB = 2.2046226218;

export type AppCurrencyCode = "MYR" | "USD" | "SGD" | "EUR" | "GBP";
export type AppUnitSystem = "metric" | "imperial";
/** "system" follows the phone's light/dark setting (Automatic). */
export type AppThemeMode = "system" | "light" | "dark";

export interface LanguageOption {
  code: AppLanguageCode;
  label: string;
  nativeLabel: string;
  locale: string;
}

export interface CurrencyOption {
  code: AppCurrencyCode;
  name: string;
  symbol: string;
}

export interface UnitOption {
  code: AppUnitSystem;
  label: string;
  detail: string;
  weightUnit: "kg" | "lb";
}

export const LANGUAGE_OPTIONS: LanguageOption[] = [
  {
    code: "en-MY",
    label: "English (Malaysia)",
    nativeLabel: "English (MY)",
    locale: "en-MY",
  },
  {
    code: "zh-CN",
    label: "Chinese",
    nativeLabel: "中文",
    locale: "zh-CN",
  },
  {
    code: "ms-MY",
    label: "Bahasa Melayu",
    nativeLabel: "Bahasa Melayu",
    locale: "ms-MY",
  },
];

export const CURRENCY_OPTIONS: CurrencyOption[] = [
  { code: "MYR", name: "Malaysian Ringgit", symbol: "RM" },
  { code: "USD", name: "US Dollar", symbol: "$" },
  { code: "SGD", name: "Singapore Dollar", symbol: "S$" },
  { code: "EUR", name: "Euro", symbol: "€" },
  { code: "GBP", name: "British Pound", symbol: "£" },
];

export const UNIT_OPTIONS: UnitOption[] = [
  {
    code: "metric",
    label: "Metric",
    detail: "Kilograms (kg)",
    weightUnit: "kg",
  },
  {
    code: "imperial",
    label: "Imperial",
    detail: "Pounds (lb)",
    weightUnit: "lb",
  },
];

const TRANSLATIONS = {
  en: {
    back: "Back",
    profile: "Profile",
    eyebrowPreferences: "Preferences",
    settingsTitle: "Settings",
    settingsSubtitle: "Choose how your personal workspace looks and behaves.",
    sectionAppearance: "Appearance",
    darkMode: "Dark mode",
    darkModeOn: "Dark appearance is active",
    darkModeOff: "Light appearance is active",
    sectionNotifications: "Notifications",
    taskReminders: "Task reminders",
    healthReminders: "Health reminders",
    sectionRegional: "Regional preferences",
    language: "Language",
    currency: "Currency",
    units: "Units",
    goodMorning: "Good morning",
    goodAfternoon: "Good afternoon",
    goodEvening: "Good evening",
    homeSubtitle:
      "Your priorities, finances, and wellbeing—organized in one calm place.",
    close: "Close",
    save: "Save",
    cancel: "Cancel",
    saving: "Saving...",
    resetDefaults: "Reset regional defaults",
  },
  ms: {
    back: "Kembali",
    profile: "Profil",
    eyebrowPreferences: "Keutamaan",
    settingsTitle: "Tetapan",
    settingsSubtitle:
      "Pilih rupa dan kelakuan ruang kerja peribadi anda.",
    sectionAppearance: "Penampilan",
    darkMode: "Mod gelap",
    darkModeOn: "Penampilan gelap sedang aktif",
    darkModeOff: "Penampilan cerah sedang aktif",
    sectionNotifications: "Pemberitahuan",
    taskReminders: "Peringatan tugasan",
    healthReminders: "Peringatan kesihatan",
    sectionRegional: "Keutamaan serantau",
    language: "Bahasa",
    currency: "Mata wang",
    units: "Unit",
    goodMorning: "Selamat pagi",
    goodAfternoon: "Selamat tengah hari",
    goodEvening: "Selamat petang",
    homeSubtitle:
      "Keutamaan, kewangan, dan kesihatan anda—tersusun di satu tempat.",
    close: "Tutup",
    save: "Simpan",
    cancel: "Batal",
    saving: "Menyimpan...",
    resetDefaults: "Tetap semula lalai serantau",
  },
  zh: {
    back: "返回",
    profile: "个人资料",
    eyebrowPreferences: "偏好设置",
    settingsTitle: "设置",
    settingsSubtitle: "自定义个人工作空间的外观与使用方式。",
    sectionAppearance: "外观",
    darkMode: "深色模式",
    darkModeOn: "深色外观已启用",
    darkModeOff: "浅色外观已启用",
    sectionNotifications: "通知提醒",
    taskReminders: "任务提醒",
    healthReminders: "健康提醒",
    sectionRegional: "区域偏好",
    language: "语言",
    currency: "货币",
    units: "单位",
    goodMorning: "早上好",
    goodAfternoon: "下午好",
    goodEvening: "晚上好",
    homeSubtitle: "将您的待办事项、财务状况和健康计划整合在一处。",
    close: "关闭",
    save: "保存",
    cancel: "取消",
    saving: "保存中...",
    resetDefaults: "恢复默认区域设置",
  },
} as const;

export type TranslationKey = keyof typeof TRANSLATIONS.en;

function resolveTranslationBucket(
  language: AppLanguageCode
): keyof typeof TRANSLATIONS {
  if (language === "ms-MY") return "ms";
  if (language === "zh-CN") return "zh";
  return "en";
}

function normalizeLanguage(value: unknown): AppLanguageCode {
  if (value === "zh-CN" || value === "ms-MY" || value === "en-MY") {
    return value;
  }
  return "en-MY";
}

function isValidCurrency(value: unknown): value is AppCurrencyCode {
  return CURRENCY_OPTIONS.some((opt) => opt.code === value);
}

function isValidUnits(value: unknown): value is AppUnitSystem {
  return value === "metric" || value === "imperial";
}

interface StoredPreferences {
  theme?: AppThemeMode;
  language?: string;
  currency?: AppCurrencyCode;
  units?: AppUnitSystem;
}

export interface AppPreferencesContextValue {
  hydrated: boolean;
  language: AppLanguageCode;
  languageOption: LanguageOption;
  locale: string;
  currency: AppCurrencyCode;
  currencyOption: CurrencyOption;
  units: AppUnitSystem;
  unitOption: UnitOption;
  weightUnit: "kg" | "lb";
  themeMode: AppThemeMode;
  setThemeMode: (mode: AppThemeMode) => void;
  setLanguage: (code: AppLanguageCode) => void;
  setCurrency: (code: AppCurrencyCode) => void;
  setUnits: (code: AppUnitSystem) => void;
  resetRegionalDefaults: () => void;
  kgToDisplay: (kg: number) => number;
  displayToKg: (displayValue: number) => number;
  formatWeight: (kg: number) => string;
  formatCurrencyAmount: (sen: number) => string;
  t: (key: TranslationKey) => string;
  tr: (text: string) => string;
  trNode: (node: React.ReactNode) => React.ReactNode;
}

const DEFAULT_LANGUAGE: AppLanguageCode = "en-MY";
const DEFAULT_CURRENCY: AppCurrencyCode = "MYR";
const DEFAULT_UNITS: AppUnitSystem = "metric";

const AppPreferencesContext = createContext<AppPreferencesContextValue>({
  hydrated: false,
  language: DEFAULT_LANGUAGE,
  languageOption: LANGUAGE_OPTIONS[0],
  locale: LANGUAGE_OPTIONS[0].locale,
  currency: DEFAULT_CURRENCY,
  currencyOption: CURRENCY_OPTIONS[0],
  units: DEFAULT_UNITS,
  unitOption: UNIT_OPTIONS[0],
  weightUnit: "kg",
  themeMode: "light",
  setThemeMode: () => {},
  setLanguage: () => {},
  setCurrency: () => {},
  setUnits: () => {},
  resetRegionalDefaults: () => {},
  kgToDisplay: (kg) => Math.round(kg * 10) / 10,
  displayToKg: (val) => Math.round(val * 10) / 10,
  formatWeight: (kg) => `${Math.round(kg * 10) / 10} kg`,
  formatCurrencyAmount: (sen) => `RM ${(sen / 100).toFixed(2)}`,
  t: (key) => TRANSLATIONS.en[key],
  tr: (text) => text,
  trNode: (node) => node,
});

export function AppPreferencesProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const { isDarkmode, setTheme } = useRapiTheme();
  const [hydrated, setHydrated] = useState(false);
  const [language, setLanguageState] =
    useState<AppLanguageCode>(DEFAULT_LANGUAGE);
  const [currency, setCurrencyState] =
    useState<AppCurrencyCode>(DEFAULT_CURRENCY);
  const [units, setUnitsState] = useState<AppUnitSystem>(DEFAULT_UNITS);
  const [themeMode, setThemeModeState] = useState<AppThemeMode>("light");
  const systemDark = useColorScheme() === "dark";

  const languageOption = useMemo(
    () =>
      LANGUAGE_OPTIONS.find((opt) => opt.code === language) ??
      LANGUAGE_OPTIONS[0],
    [language]
  );

  const currencyOption = useMemo(
    () =>
      CURRENCY_OPTIONS.find((opt) => opt.code === currency) ??
      CURRENCY_OPTIONS[0],
    [currency]
  );

  const unitOption = useMemo(
    () => UNIT_OPTIONS.find((opt) => opt.code === units) ?? UNIT_OPTIONS[0],
    [units]
  );

  // Hydrate persisted preferences (including light/dark theme) once on startup
  useEffect(() => {
    let active = true;
    void AsyncStorage.getItem(STORAGE_KEY)
      .then((raw) => {
        if (!active) return;
        if (raw) {
          try {
            const parsed = JSON.parse(raw) as StoredPreferences;
            const nextLang = normalizeLanguage(parsed.language);
            const nextCurrency = isValidCurrency(parsed.currency)
              ? parsed.currency
              : DEFAULT_CURRENCY;
            const nextUnits = isValidUnits(parsed.units)
              ? parsed.units
              : DEFAULT_UNITS;

            const nextCurrencyOpt =
              CURRENCY_OPTIONS.find((opt) => opt.code === nextCurrency) ??
              CURRENCY_OPTIONS[0];
            const nextLangOpt =
              LANGUAGE_OPTIONS.find((opt) => opt.code === nextLang) ??
              LANGUAGE_OPTIONS[0];
            setActiveCurrencyDisplay(
              nextCurrencyOpt.symbol,
              nextLangOpt.locale
            );

            setLanguageState(nextLang);
            setCurrencyState(nextCurrency);
            setUnitsState(nextUnits);

            if (parsed.theme === "dark" || parsed.theme === "light") {
              setTheme(parsed.theme);
              setThemeModeState(parsed.theme);
            } else if (parsed.theme === "system") {
              setThemeModeState("system");
            }
          } catch {
            // Ignore malformed storage payload and fall back to defaults
          }
        }
      })
      .catch(() => {})
      .finally(() => {
        if (active) setHydrated(true);
      });

    return () => {
      active = false;
    };
  }, [setTheme]);

  // Automatic: follow the phone's light/dark setting while in "system" mode
  useEffect(() => {
    if (themeMode === "system") setTheme(systemDark ? "dark" : "light");
  }, [setTheme, systemDark, themeMode]);

  // A manual light/dark switch elsewhere (e.g. Settings toggle) leaves Automatic
  useEffect(() => {
    if (themeMode === "system" && Boolean(isDarkmode) !== systemDark) {
      // Syncing from an external store (rapi-ui's theme), which is what effects are for
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setThemeModeState(isDarkmode ? "dark" : "light");
    }
    // Only react to theme changes, not to entering "system" mode
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isDarkmode]);

  const setThemeMode = useCallback(
    (mode: AppThemeMode) => {
      setThemeModeState(mode);
      if (mode !== "system") setTheme(mode);
    },
    [setTheme]
  );

  // Sync currency symbol & number locale into MoneyManagement formatter
  useEffect(() => {
    setActiveCurrencyDisplay(currencyOption.symbol, languageOption.locale);
  }, [currencyOption.symbol, languageOption.locale]);

  // Persist changes whenever preferences or theme change after hydration
  useEffect(() => {
    if (!hydrated) return;
    const payload: StoredPreferences = {
      theme: themeMode === "system" ? "system" : isDarkmode ? "dark" : "light",
      language,
      currency,
      units,
    };
    void AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(payload)).catch(
      () => {}
    );
  }, [currency, hydrated, isDarkmode, language, themeMode, units]);

  const setLanguage = useCallback((code: AppLanguageCode) => {
    const next = normalizeLanguage(code);
    setLanguageState(next);
  }, []);

  const setCurrency = useCallback(
    (code: AppCurrencyCode) => {
      const opt =
        CURRENCY_OPTIONS.find((item) => item.code === code) ??
        CURRENCY_OPTIONS[0];
      setActiveCurrencyDisplay(opt.symbol, languageOption.locale);
      setCurrencyState(opt.code);
    },
    [languageOption.locale]
  );

  const setUnits = useCallback((code: AppUnitSystem) => {
    setUnitsState(code);
  }, []);

  const resetRegionalDefaults = useCallback(() => {
    setActiveCurrencyDisplay(
      CURRENCY_OPTIONS[0].symbol,
      LANGUAGE_OPTIONS[0].locale
    );
    setLanguageState(DEFAULT_LANGUAGE);
    setCurrencyState(DEFAULT_CURRENCY);
    setUnitsState(DEFAULT_UNITS);
  }, []);

  const kgToDisplay = useCallback(
    (kg: number) => {
      const converted = units === "imperial" ? kg * KG_TO_LB : kg;
      return Math.round(converted * 10) / 10;
    },
    [units]
  );

  const displayToKg = useCallback(
    (displayValue: number) => {
      const converted =
        units === "imperial" ? displayValue / KG_TO_LB : displayValue;
      return Math.round(converted * 10) / 10;
    },
    [units]
  );

  const formatWeight = useCallback(
    (kg: number) => {
      const val = kgToDisplay(kg);
      return `${val} ${unitOption.weightUnit}`;
    },
    [kgToDisplay, unitOption.weightUnit]
  );

  const formatCurrencyAmount = useCallback(
    (sen: number) => {
      const abs = Math.abs(Math.round(sen)) / 100;
      const text = abs.toLocaleString(languageOption.locale, {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      });
      return `${sen < 0 ? "-" : ""}${currencyOption.symbol} ${text}`;
    },
    [currencyOption.symbol, languageOption.locale]
  );

  const t = useCallback(
    (key: TranslationKey) => {
      const bucket = resolveTranslationBucket(language);
      return TRANSLATIONS[bucket][key] ?? TRANSLATIONS.en[key];
    },
    [language]
  );

  const tr = useCallback(
    (text: string) => translateText(text, language),
    [language]
  );

  const trNode = useCallback(
    (node: React.ReactNode) => translateNode(node, language),
    [language]
  );

  const value = useMemo<AppPreferencesContextValue>(
    () => ({
      hydrated,
      language,
      languageOption,
      locale: languageOption.locale,
      currency,
      currencyOption,
      units,
      unitOption,
      weightUnit: unitOption.weightUnit,
      themeMode,
      setThemeMode,
      setLanguage,
      setCurrency,
      setUnits,
      resetRegionalDefaults,
      kgToDisplay,
      displayToKg,
      formatWeight,
      formatCurrencyAmount,
      t,
      tr,
      trNode,
    }),
    [
      hydrated,
      language,
      languageOption,
      currency,
      currencyOption,
      units,
      unitOption,
      themeMode,
      setThemeMode,
      setLanguage,
      setCurrency,
      setUnits,
      resetRegionalDefaults,
      kgToDisplay,
      displayToKg,
      formatWeight,
      formatCurrencyAmount,
      t,
      tr,
      trNode,
    ]
  );

  return (
    <AppPreferencesContext.Provider value={value}>
      {children}
    </AppPreferencesContext.Provider>
  );
}

export function useAppPreferences(): AppPreferencesContextValue {
  return useContext(AppPreferencesContext);
}
