import { useMemo } from "react";
import { useTheme as useRapiTheme } from "react-native-rapi-ui";

export const brand = {
  primary: "#E75246",
  primaryStrong: "#C83F35",
  primaryPressed: "#B7372F",
  deepSlate: "#263449",
} as const;

const light = {
  background: "#F7F7F8",
  surface: "#FFFFFF",
  surfaceSubtle: "#F1F2F4",
  surfaceRaised: "#FFFFFF",
  text: "#202124",
  textSecondary: "#656970",
  textMuted: "#858A92",
  border: "#E2E4E8",
  borderStrong: "#CDD0D5",
  primary: brand.primary,
  primaryStrong: brand.primaryStrong,
  primaryPressed: brand.primaryPressed,
  primarySoft: "#FCEAE8",
  onPrimary: "#FFFFFF",
  secondary: brand.deepSlate,
  secondarySoft: "#E9EDF3",
  success: "#16805C",
  successSoft: "#E5F4EE",
  warning: "#A66500",
  warningSoft: "#FFF1D6",
  danger: "#A8241A",
  dangerSoft: "#FBE8E6",
  info: "#3568A8",
} as const;

const dark = {
  background: "#171719",
  surface: "#202124",
  surfaceSubtle: "#292A2E",
  surfaceRaised: "#303136",
  text: "#F7F7F8",
  textSecondary: "#BABDC3",
  textMuted: "#92969E",
  border: "#383A40",
  borderStrong: "#4A4D54",
  primary: "#FF756A",
  primaryStrong: brand.primary,
  primaryPressed: "#CF443A",
  primarySoft: "#402522",
  onPrimary: "#FFFFFF",
  secondary: "#A9BBD5",
  secondarySoft: "#293344",
  success: "#52C99A",
  successSoft: "#173B31",
  warning: "#F2B84B",
  warningSoft: "#3D301B",
  danger: "#FF6B61",
  dangerSoft: "#472421",
  info: "#77A7E5",
} as const;

export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  xxl: 32,
  xxxl: 40,
} as const;

export const radii = {
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  pill: 999,
} as const;

export type AppColors = {
  [K in keyof typeof light]: string;
};

// Light and dark palettes, for module themes that build on the shared colours.
export const palettes: { light: AppColors; dark: AppColors } = { light, dark };

export function useAppTheme() {
  const { isDarkmode, setTheme } = useRapiTheme();
  const darkMode = Boolean(isDarkmode);
  return useMemo(
    () => ({
      colors: (darkMode ? dark : light) as AppColors,
      isDarkmode: darkMode,
      setTheme,
      toggleTheme: () => setTheme(darkMode ? "light" : "dark"),
    }),
    [darkMode, setTheme],
  );
}
