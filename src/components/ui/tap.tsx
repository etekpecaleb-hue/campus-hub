import * as Haptics from 'expo-haptics';
import type { ReactNode } from 'react';
import { Platform, Pressable, type PressableProps, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

const SPRING = { damping: 16, stiffness: 420, mass: 0.6 };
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

/** Pressable with a springy press-down — the basic "feel" of every tappable thing. */
export function Tap({
  style,
  children,
  scaleTo = 0.96,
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
        scale.value = withSpring(scaleTo, SPRING);
        onPressIn?.(e);
      }}
      onPressOut={(e) => {
        scale.value = withSpring(1, SPRING);
        onPressOut?.(e);
      }}
      onPress={(e) => {
        if (haptic && !isWeb) Haptics.selectionAsync();
        onPress?.(e);
      }}
      onHoverIn={(e) => {
        if (hoverLift) lift.value = withSpring(1, SPRING);
        onHoverIn?.(e);
      }}
      onHoverOut={(e) => {
        if (hoverLift) lift.value = withSpring(0, SPRING);
        onHoverOut?.(e);
      }}
      style={[isWeb && onPress && !rest.disabled ? { cursor: 'pointer' } : null, style, animated]}>
      {children}
    </AnimatedPressable>
  );
}
