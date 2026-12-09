import { useMemo } from "react";
import { useAppTheme } from "../../../theme/appTheme";
import type { TaskThemeColors } from "../types/taskTypes";

// Task screen colours, taken from the shared app theme so Tasks matches the other modules.
export function useTaskThemeColors(): TaskThemeColors {
  const { colors, isDarkmode } = useAppTheme();
  return useMemo(
    () => ({
      isDarkmode,
      pageBackground: colors.background,
      cardSurface: colors.surface,
      subtleSurface: colors.surfaceSubtle,
      borderColor: colors.border,
      fieldText: colors.text,
      mutedText: colors.textSecondary,
    }),
    [colors, isDarkmode]
  );
}
