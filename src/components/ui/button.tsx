import { LinearGradient } from 'expo-linear-gradient';
import { ActivityIndicator, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { radius, type Theme } from '@/theme/tokens';
import { useGlow, useTheme } from '@/theme/use-theme';

import { Icon, type IconName } from './icon';
import { Tap } from './tap';
import { Text } from './text';

/** `brand` is the signature gradient — use it for the one hero action on a screen. */
type Variant = 'brand' | 'primary' | 'secondary' | 'ghost' | 'accent' | 'inverse';
type Size = 'sm' | 'md' | 'lg';

type Props = {
  title: string;
  onPress?: () => void;
  variant?: Variant;
  size?: Size;
  icon?: IconName;
  iconRight?: IconName;
  loading?: boolean;
  disabled?: boolean;
  full?: boolean;
  /** Optional right-aligned text, e.g. a price on a checkout button. */
  trailing?: string;
  style?: StyleProp<ViewStyle>;
};

function colorsFor(variant: Variant, t: Theme) {
  switch (variant) {
    case 'brand':
      return { bg: t.primary, fg: '#FFFFFF', border: 'transparent' };
    case 'primary':
      return { bg: t.primary, fg: t.onPrimary, border: t.primary };
    case 'secondary':
      return { bg: t.surface, fg: t.text, border: t.border };
    case 'ghost':
      return { bg: 'transparent', fg: t.text, border: 'transparent' };
    case 'accent':
      return { bg: t.accent, fg: t.onAccent, border: t.accent };
    case 'inverse':
      return { bg: t.inverse, fg: t.onInverse, border: t.inverse };
  }
}

const HEIGHT: Record<Size, number> = { sm: 36, md: 46, lg: 56 };

export function Button({
  title,
  onPress,
  variant = 'primary',
  size = 'md',
  icon,
  iconRight,
  loading,
  disabled,
  full,
  trailing,
  style,
}: Props) {
  const t = useTheme();
  const glow = useGlow();
  const c = colorsFor(variant, t);
  const textVariant = size === 'sm' ? 'smallStrong' : 'title';
  const iconSize = size === 'sm' ? 16 : 20;

  return (
    <Tap
      haptic
      onPress={onPress}
      disabled={disabled || loading}
      accessibilityRole="button"
      accessibilityLabel={title}
      style={[
        styles.base,
        {
          height: HEIGHT[size],
          paddingHorizontal: size === 'sm' ? 14 : 20,
          backgroundColor: c.bg,
          borderColor: c.border,
          opacity: disabled ? 0.45 : 1,
          alignSelf: full ? 'stretch' : 'flex-start',
        },
        variant === 'brand' && [styles.glow, { shadowColor: t.primary }],
        style,
      ]}>
      {variant === 'brand' && (
        <LinearGradient colors={glow} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[StyleSheet.absoluteFill, { borderRadius: radius.pill }]} />
      )}
      {loading ? (
        <ActivityIndicator color={c.fg} />
      ) : (
        <>
          <View style={styles.row}>
            {icon && <Icon name={icon} size={iconSize} tint={c.fg} />}
            <Text variant={textVariant} style={{ color: c.fg }}>
              {title}
            </Text>
            {iconRight && <Icon name={iconRight} size={iconSize} tint={c.fg} />}
          </View>
          {trailing && (
            <Text variant={textVariant} style={{ color: c.fg }}>
              {trailing}
            </Text>
          )}
        </>
      )}
    </Tap>
  );
}

const styles = StyleSheet.create({
  base: {
    borderRadius: radius.pill,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
    overflow: 'hidden',
  },
  glow: { shadowOpacity: 0.35, shadowRadius: 14, shadowOffset: { width: 0, height: 6 }, elevation: 6, overflow: 'visible' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, flexShrink: 1 },
});
