import { useColorScheme } from '@/hooks/use-color-scheme';
import { useSettings } from '@/store/settings';

import { themes } from './tokens';

export function useScheme(): 'light' | 'dark' {
  const system = useColorScheme();
  const pref = useSettings((s) => s.themePref);
  if (pref !== 'system') return pref;
  return system === 'dark' ? 'dark' : 'light';
}

export function useTheme() {
  return themes[useScheme()];
}
