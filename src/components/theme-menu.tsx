import type { ReactNode } from 'react';
import { StyleSheet, type StyleProp, type ViewStyle } from 'react-native';

import { Icon, type IconName } from '@/components/ui/icon';
import { SelectMenu, type SelectOption } from '@/components/ui/select-menu';
import { Tap } from '@/components/ui/tap';
import { Text } from '@/components/ui/text';
import { useSettings, type ThemePref } from '@/store/settings';
import { useTheme } from '@/theme/use-theme';

const THEME_OPTIONS: SelectOption<ThemePref>[] = [
  { value: 'system', label: 'Match my device', icon: 'contrast-outline', detail: 'Follows your phone or computer' },
  { value: 'light', label: 'Light', icon: 'sunny-outline' },
  { value: 'dark', label: 'Dark', icon: 'moon-outline' },
];

export const THEME_LABEL: Record<ThemePref, string> = { system: 'Match my device', light: 'Light', dark: 'Dark' };
export const THEME_ICON: Record<ThemePref, IconName> = { system: 'contrast-outline', light: 'sunny-outline', dark: 'moon-outline' };

/** Appearance as a dropdown — every choice in one menu instead of tapping through them. */
export function ThemeMenu({ trigger }: { trigger: (open: () => void, pref: ThemePref) => ReactNode }) {
  const themePref = useSettings((s) => s.themePref);
  const setThemePref = useSettings((s) => s.setThemePref);
  return <SelectMenu title="Appearance" value={themePref} options={THEME_OPTIONS} onChange={setThemePref} trigger={(open) => trigger(open, themePref)} />;
}

/**
 * The appearance switch every portal shares: a round icon button for top bars and headers, or a
 * labelled row for the dark sidebars (`variant="sidebar"`). Opens the same Match device / Light /
 * Dark menu as the student app, and the choice is remembered on this device.
 */
export function ThemeButton({ variant = 'icon', style }: { variant?: 'icon' | 'sidebar'; style?: StyleProp<ViewStyle> }) {
  const t = useTheme();
  return (
    <ThemeMenu
      trigger={(open, pref) =>
        variant === 'sidebar' ? (
          <Tap onPress={open} accessibilityRole="button" accessibilityLabel={`Appearance: ${THEME_LABEL[pref]}`} style={[styles.row, style]}>
            <Icon name={THEME_ICON[pref]} size={16} tint="rgba(255,255,255,0.75)" />
            <Text variant="smallStrong" style={{ color: 'rgba(255,255,255,0.75)' }}>
              {THEME_LABEL[pref]}
            </Text>
          </Tap>
        ) : (
          <Tap onPress={open} accessibilityRole="button" accessibilityLabel={`Appearance: ${THEME_LABEL[pref]}`} style={[styles.icon, { backgroundColor: t.surfaceAlt }, style]}>
            <Icon name={THEME_ICON[pref]} size={18} />
          </Tap>
        )
      }
    />
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  icon: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
});
