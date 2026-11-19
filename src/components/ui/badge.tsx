import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { radius, type Theme } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

import { Icon, type IconName } from './icon';
import { Text } from './text';

/** `trust` is CaChi blue: verified, held safely, private (see tokens). */
export type Tone = 'primary' | 'trust' | 'success' | 'warning' | 'danger' | 'violet' | 'neutral' | 'accent' | 'inverse';

function toneColors(tone: Tone, t: Theme) {
  switch (tone) {
    case 'primary':
      return { bg: t.primarySoft, fg: t.primary };
    case 'trust':
      return { bg: t.trustSoft, fg: t.trust };
    case 'success':
      return { bg: t.successSoft, fg: t.success };
    case 'warning':
      return { bg: t.warningSoft, fg: t.warning };
    case 'danger':
      return { bg: t.dangerSoft, fg: t.danger };
    case 'violet':
      return { bg: t.violetSoft, fg: t.violet };
    case 'neutral':
      return { bg: t.surfaceAlt, fg: t.textMuted };
    case 'accent':
      return { bg: t.accent, fg: t.onAccent };
    case 'inverse':
      return { bg: t.inverse, fg: t.onInverse };
  }
}

type Props = { label: string; tone?: Tone; icon?: IconName; style?: StyleProp<ViewStyle> };

export function Badge({ label, tone = 'neutral', icon, style }: Props) {
  const t = useTheme();
  const c = toneColors(tone, t);
  return (
    <View style={[styles.badge, { backgroundColor: c.bg }, style]}>
      {icon && <Icon name={icon} size={11} tint={c.fg} />}
      <Text variant="caption" style={{ color: c.fg, fontSize: 10 }}>
        {label}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: radius.pill,
    alignSelf: 'flex-start',
  },
});
