import React from "react";
import {
  Platform,
  StyleSheet,
  View,
  type StyleProp,
  type ViewProps,
  type ViewStyle,
} from "react-native";
import { BlurView } from "expo-blur";
import { GlassView, isLiquidGlassAvailable } from "expo-glass-effect";
import { useAppTheme } from "../theme/appTheme";

/**
 * Shared glass background for navigation bars and nav buttons.
 * Picks the best material per platform:
 * - iOS 26+: Apple Liquid Glass (expo-glass-effect GlassView)
 * - Older iOS: system chrome blur (expo-blur BlurView)
 * - Web: CSS backdrop blur
 * - Android: translucent tinted surface (real blur on Android needs the
 *   whole screen wrapped in a BlurTargetView, so it is not used here)
 *
 * Use it like a View: layout, radius, border and shadow go in `style`;
 * the glass fills the shape behind `children`.
 */
const LIQUID_GLASS = Platform.OS === "ios" && isLiquidGlassAvailable();

export default function GlassSurface({
  style,
  children,
  interactive = false,
  clear = false,
  ...rest
}: ViewProps & {
  style?: StyleProp<ViewStyle>;
  /** iOS 26: glass reacts to touches (use for buttons) */
  interactive?: boolean;
  /** Lighter, more see-through glass so content behind stays visible */
  clear?: boolean;
}) {
  const { isDarkmode } = useAppTheme();
  const flat = (StyleSheet.flatten(style) ?? {}) as ViewStyle;
  const radius = flat.borderRadius ?? 0;
  const layer = [StyleSheet.absoluteFill, { borderRadius: radius, overflow: "hidden" as const }];

  let background: React.ReactNode;
  if (LIQUID_GLASS) {
    background = (
      <GlassView
        style={layer}
        glassEffectStyle={clear ? "clear" : "regular"}
        colorScheme={isDarkmode ? "dark" : "light"}
        isInteractive={interactive}
      />
    );
  } else if (Platform.OS === "ios") {
    background = (
      <BlurView
        style={layer}
        intensity={clear ? 45 : 80}
        tint={
          clear
            ? isDarkmode
              ? "systemUltraThinMaterialDark"
              : "systemUltraThinMaterialLight"
            : isDarkmode
            ? "systemChromeMaterialDark"
            : "systemChromeMaterialLight"
        }
      />
    );
  } else if (Platform.OS === "web") {
    background = (
      <View
        style={[
          layer,
          {
            backgroundColor: isDarkmode
              ? `rgba(30, 32, 38, ${clear ? 0.25 : 0.55})`
              : `rgba(255, 255, 255, ${clear ? 0.25 : 0.55})`,
            backdropFilter: `blur(${clear ? 10 : 20}px) saturate(180%)`,
            WebkitBackdropFilter: `blur(${clear ? 10 : 20}px) saturate(180%)`,
          } as any,
        ]}
      />
    );
  } else {
    // Android: tint the view itself so its elevation shadow renders cleanly
    return (
      <View
        {...rest}
        style={[
          style,
          {
            backgroundColor: isDarkmode
              ? `rgba(30, 32, 38, ${clear ? 0.6 : 0.88})`
              : `rgba(255, 255, 255, ${clear ? 0.6 : 0.88})`,
          },
        ]}
      >
        {children}
      </View>
    );
  }

  return (
    <View {...rest} style={[style, { backgroundColor: "transparent" }]}>
      {background}
      {children}
    </View>
  );
}
