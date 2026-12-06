import { useMemo } from "react";
import { Easing, useWindowDimensions } from "react-native";
import {
  SceneStyleInterpolators,
  TransitionSpecs,
  type BottomTabNavigationOptions,
} from "@react-navigation/bottom-tabs";
import { useDesktopShell } from "../components/DesktopShell";
import { useReducedMotion } from "../screens/TaskManagement/hooks/taskAnimations";

type TabTransitionOptions = Pick<
  BottomTabNavigationOptions,
  "sceneStyleInterpolator" | "transitionSpec"
>;

/**
 * Shared "swipe" transition for bottom-tab navigators (Main, Money, Health).
 * Spread into a navigator's screenOptions: `{ ...tabTransition, ... }`.
 *
 * - Phone: the new screen slides in from the side of the tab you tapped
 *   (tab to the right → slides in from the right) while the old one slides out.
 * - Desktop shell (sidebar navigation) and "Reduce motion": a soft cross-fade.
 */
export function useTabTransitionOptions(): TabTransitionOptions {
  const { width } = useWindowDimensions();
  const { isDesktopShell } = useDesktopShell();
  const reducedMotion = useReducedMotion();
  const fadeOnly = isDesktopShell || reducedMotion;

  return useMemo<TabTransitionOptions>(() => {
    if (fadeOnly) {
      return {
        sceneStyleInterpolator: SceneStyleInterpolators.forFade,
        transitionSpec: TransitionSpecs.FadeSpec,
      };
    }
    return {
      // progress: -1 = tab left of the active one, 0 = active, 1 = tab to the right
      sceneStyleInterpolator: ({ current }) => ({
        sceneStyle: {
          opacity: current.progress.interpolate({
            inputRange: [-1, -0.6, 0, 0.6, 1],
            outputRange: [0, 0.85, 1, 0.85, 0],
          }),
          transform: [
            {
              translateX: current.progress.interpolate({
                inputRange: [-1, 0, 1],
                outputRange: [-width, 0, width],
              }),
            },
          ],
        },
      }),
      transitionSpec: {
        animation: "timing",
        config: { duration: 260, easing: Easing.out(Easing.cubic) },
      },
    };
  }, [fadeOnly, width]);
}
