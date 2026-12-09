// Design tokens for the Health and Fitness module, with light and dark palettes.
// The app follows the phone's light/dark setting automatically.

import { useMemo } from 'react';
import { useTheme as useAppTheme } from 'react-native-rapi-ui';
import { palettes, type AppColors } from '../../../theme/appTheme';

export interface Palette {
  bg: string;
  surface: string;
  surfaceAlt: string;
  text: string;
  textMuted: string;
  border: string;
  primary: string;
  primaryStrong: string;
  primarySoft: string;
  onPrimary: string;
  // Data colours, used consistently for the same thing on every screen.
  calories: string;
  protein: string;
  carbs: string;
  fat: string;
  sleep: string;
  exercise: string;
  // Status
  low: string;
  moderate: string;
  high: string;
  warning: string;
  warningSoft: string;
  info: string;
  infoSoft: string;
  danger: string;
  dangerSoft: string;
  track: string;
  // Solid card backgrounds that carry white text (kept dark enough for contrast).
  heroPrimary: string;
  heroEasy: string;
  heroSleep: string;
  // Second gradient stop for those cards (still readable with white text).
  heroPrimaryEnd: string;
  heroEasyEnd: string;
  heroSleepEnd: string;
}

// Base colours come from the shared app theme; data and hero colours are Health-only.
const base = (p: AppColors) => ({
  bg: p.background,
  surface: p.surface,
  surfaceAlt: p.surfaceSubtle,
  text: p.text,
  textMuted: p.textSecondary,
  border: p.border,
  primary: p.primary,
  primaryStrong: p.primaryStrong,
  primarySoft: p.primarySoft,
  onPrimary: p.onPrimary,
});

const light: Palette = {
  ...base(palettes.light),
  calories: '#E8890C',
  protein: '#5B5BD6',
  carbs: '#0C8EC7',
  fat: '#D6457F',
  sleep: '#7C5CD6',
  exercise: '#16805C',
  low: '#D2453A',
  moderate: '#D69A0C',
  high: '#16805C',
  warning: '#B4500F',
  warningSoft: '#FDEBDB',
  info: '#2A63A8',
  infoSoft: '#E2EDF9',
  danger: '#C8322A',
  dangerSoft: '#FBE3E1',
  track: '#E2E9E6',
  heroPrimary: '#C83F35',
  heroEasy: '#263449',
  heroSleep: '#6A4BC4',
  heroPrimaryEnd: '#E75246',
  heroEasyEnd: '#3B4B64',
  heroSleepEnd: '#7A55D0',
};

const dark: Palette = {
  ...base(palettes.dark),
  calories: '#F5A524',
  protein: '#8A8AF0',
  carbs: '#38B6EE',
  fat: '#EE6FA2',
  sleep: '#A68BF0',
  exercise: '#52C99A',
  low: '#EE6A5F',
  moderate: '#E9B63A',
  high: '#52C99A',
  warning: '#F2A365',
  warningSoft: '#3A2414',
  info: '#7DB0EE',
  infoSoft: '#16263A',
  danger: '#F07068',
  dangerSoft: '#3A1816',
  track: '#383A40',
  heroPrimary: '#C8493F',
  heroEasy: '#263449',
  heroSleep: '#5B43A8',
  heroPrimaryEnd: '#E75246',
  heroEasyEnd: '#3B4B64',
  heroSleepEnd: '#6A4FBF',
};

export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 };
export const radius = { sm: 8, md: 12, lg: 18, xl: 24, pill: 999 };
export const font = {
  caption: 12,
  small: 13,
  body: 15,
  bodyLg: 17,
  title: 20,
  heading: 26,
  display: 40,
};

export interface Theme {
  dark: boolean;
  c: Palette;
}

export function useTheme(): Theme {
  const { isDarkmode } = useAppTheme();
  const isDark = Boolean(isDarkmode);
  return useMemo(() => ({ dark: isDark, c: isDark ? dark : light }), [isDark]);
}

/**
 * Builds styles from the current theme, rebuilt only when the theme changes.
 * (StyleSheet.create only validates and returns the same object, so plain objects work.)
 */
export function useStyles<T>(factory: (t: Theme) => T): T {
  const t = useTheme();
  // The factory is defined at module level by each screen, so it is stable.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => factory(t), [t]);
}
