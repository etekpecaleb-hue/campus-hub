import type { ReactNode } from 'react';

import type { IconName } from '@/components/ui/icon';
import { SelectMenu, type SelectOption } from '@/components/ui/select-menu';
import { useSettings, type ThemePref } from '@/store/settings';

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
