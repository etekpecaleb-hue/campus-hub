import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { radius } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

import { AmbientGlow, Glass } from './glass';
import { Icon, type IconName } from './icon';
import { Tap } from './tap';
import { Text } from './text';

export function Screen({ children, style, noTopInset }: { children?: ReactNode; style?: StyleProp<ViewStyle>; noTopInset?: boolean }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.screen, { backgroundColor: t.background, paddingTop: noTopInset ? 0 : insets.top }, style]}>
      <AmbientGlow />
      {children}
    </View>
  );
}

export function CircleButton({
  icon,
  onPress,
  label,
  variant = 'surface',
  dot,
}: {
  icon: IconName;
  onPress?: () => void;
  label: string;
  variant?: 'surface' | 'glass';
  dot?: boolean;
}) {
  const t = useTheme();
  return (
    <Tap
      haptic
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={[styles.circle, variant === 'glass' && { backgroundColor: 'rgba(255,255,255,0.9)' }]}>
      {variant === 'surface' && <Glass style={[StyleSheet.absoluteFill, { borderRadius: radius.pill }]} />}
      <Icon name={icon} size={20} tint={variant === 'glass' ? '#0D0C1D' : t.text} />
      {dot && <View style={[styles.dot, { backgroundColor: t.primary, borderColor: t.surface }]} />}
    </Tap>
  );
}

export function Header({ title, subtitle, right, onBack }: { title?: string; subtitle?: string; right?: ReactNode; onBack?: () => void }) {
  return (
    <View style={styles.header}>
      <CircleButton
        icon="chevron-back"
        label="Go back"
        onPress={onBack ?? (() => (router.canGoBack() ? router.back() : router.replace('/')))}
      />
      <View style={{ flex: 1 }}>
        {title && (
          <Text variant="h3" numberOfLines={1}>
            {title}
          </Text>
        )}
        {subtitle && (
          <Text variant="small" color="textMuted" numberOfLines={1}>
            {subtitle}
          </Text>
        )}
      </View>
      {right}
    </View>
  );
}

export function SectionHeader({ title, action, onAction, style }: { title: string; action?: string; onAction?: () => void; style?: StyleProp<ViewStyle> }) {
  return (
    <View style={[styles.section, style]}>
      <Text variant="h2">{title}</Text>
      {action && (
        <Tap onPress={onAction} hitSlop={8}>
          <Text variant="smallStrong" color="primary">
            {action}
          </Text>
        </Tap>
      )}
    </View>
  );
}

export function Divider({ style }: { style?: StyleProp<ViewStyle> }) {
  const t = useTheme();
  return <View style={[{ height: StyleSheet.hairlineWidth, backgroundColor: t.border }, style]} />;
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  circle: {
    width: 42,
    height: 42,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dot: {
    position: 'absolute',
    top: 9,
    right: 10,
    width: 9,
    height: 9,
    borderRadius: 5,
    borderWidth: 2,
  },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 10 },
  section: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', paddingHorizontal: 20 },
});
