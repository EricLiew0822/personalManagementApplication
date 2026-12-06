import { LinearGradient } from 'expo-linear-gradient';
import type { ReactNode } from 'react';
import { ImageBackground, View, type ImageSourcePropType, type StyleProp, type ViewStyle } from 'react-native';
import { radius, space } from '../hooks/healthTheme';

/**
 * A card with a photo background and a dark gradient over it, so white text on top
 * stays readable on any photo (darkest at the bottom, where the text sits).
 */
export function PhotoCard({
  source,
  children,
  height,
  style,
  strength = 'normal',
  accessibilityLabel,
}: {
  source: ImageSourcePropType;
  children: ReactNode;
  height?: number;
  style?: StyleProp<ViewStyle>;
  /** 'strong' darkens more, for cards with a lot of text. */
  strength?: 'normal' | 'strong';
  accessibilityLabel?: string;
}) {
  const colors =
    strength === 'strong'
      ? (['rgba(0,0,0,0.35)', 'rgba(0,0,0,0.65)', 'rgba(0,0,0,0.88)'] as const)
      : (['rgba(0,0,0,0.10)', 'rgba(0,0,0,0.45)', 'rgba(0,0,0,0.82)'] as const);
  return (
    <ImageBackground
      source={source}
      resizeMode="cover"
      accessibilityLabel={accessibilityLabel}
      style={[{ minHeight: height, borderRadius: radius.lg, overflow: 'hidden' }, style]}
      imageStyle={{ borderRadius: radius.lg }}
    >
      <LinearGradient colors={colors} locations={[0, 0.45, 1]} style={{ flex: 1, borderRadius: radius.lg }}>
        <View style={{ flex: 1, padding: space.lg, gap: 6, justifyContent: 'flex-end' }}>{children}</View>
      </LinearGradient>
    </ImageBackground>
  );
}
