import * as Haptics from 'expo-haptics';
import type { ReactNode } from 'react';
import { Platform, Pressable, type PressableProps, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

/** Short eased timings, no springs: a press should feel solid, never bouncy. */
const PRESS = { duration: 110, easing: Easing.out(Easing.quad) };
const RELEASE = { duration: 160, easing: Easing.out(Easing.quad) };
const isWeb = Platform.OS === 'web';

type Props = Omit<PressableProps, 'style' | 'children'> & {
  style?: StyleProp<ViewStyle>;
  children?: ReactNode;
  /** How far the element shrinks while pressed. */
  scaleTo?: number;
  haptic?: boolean;
  /** Raise the element slightly on mouse hover (web). */
  hoverLift?: boolean;
};

/** Pressable with a gentle press-down — the basic "feel" of every tappable thing. */
export function Tap({
  style,
  children,
  scaleTo = 0.98,
  haptic = false,
  hoverLift = false,
  onPressIn,
  onPressOut,
  onPress,
  onHoverIn,
  onHoverOut,
  ...rest
}: Props) {
  const scale = useSharedValue(1);
  const lift = useSharedValue(0);
  const animated = useAnimatedStyle(() => ({
    transform: [{ translateY: lift.value * -4 }, { scale: scale.value }],
  }));

  return (
    <AnimatedPressable
      {...rest}
      onPressIn={(e) => {
        scale.set(withTiming(scaleTo, PRESS));
        onPressIn?.(e);
      }}
      onPressOut={(e) => {
        scale.set(withTiming(1, RELEASE));
        onPressOut?.(e);
      }}
      onPress={(e) => {
        if (haptic && !isWeb) Haptics.selectionAsync();
        onPress?.(e);
      }}
      onHoverIn={(e) => {
        if (hoverLift) lift.set(withTiming(1, RELEASE));
        onHoverIn?.(e);
      }}
      onHoverOut={(e) => {
        if (hoverLift) lift.set(withTiming(0, RELEASE));
        onHoverOut?.(e);
      }}
      style={[isWeb && onPress && !rest.disabled ? { cursor: 'pointer' } : null, style, animated]}>
      {children}
    </AnimatedPressable>
  );
}
