import { createContext, useContext } from 'react';

import { useColorScheme } from '@/hooks/use-color-scheme';
import { useSettings } from '@/store/settings';

import { brandGlow, themes } from './tokens';

type Glow = readonly [string, string, ...string[]];

/**
 * Swaps the token set (and the highlight gradient) for everything inside it. Campus screens never
 * set it (they follow the chapter); the CaChi HQ console wraps itself in the company's own set
 * (theme/company.ts).
 */
export const ThemeScope = createContext<{ themes: typeof themes; glow: Glow } | null>(null);

export function useScheme(): 'light' | 'dark' {
  const system = useColorScheme();
  const pref = useSettings((s) => s.themePref);
  if (pref !== 'system') return pref;
  return system === 'dark' ? 'dark' : 'light';
}

export function useTheme() {
  const scoped = useContext(ThemeScope);
  return (scoped?.themes ?? themes)[useScheme()];
}

/** The highlight gradient: the chapter's `brandGlow`, or the company's inside CaChi HQ. */
export function useGlow(): Glow {
  return useContext(ThemeScope)?.glow ?? brandGlow;
}
