/**
 * CaChi Cloud's own identity, for the company's tools (CaChi HQ) rather than a campus chapter.
 *
 * Colours come from the brand guide (assets/brand/cachi-cloud/BRAND.md): CaChi blue for the mark,
 * buttons and links, deep blue for pressed states, navy for dark panels and portal sidebars, ice for
 * light panels. Inside the HQ console `CompanyTheme` swaps the chapter green for CaChi blue, so every
 * design-system component (Button, Chip, Toggle, KpiTile…) follows without edits. The student app
 * never uses this: there, blue only means "Campus Hub vouches for this".
 */

import { palette, themes, type Theme } from './tokens';

export const cachi = {
  blue: palette.cachi,
  deep: '#003CB9',
  ink: '#0A1733',
  navy: '#061A43',
  ice: '#EFF5FF',
  /** Lighter blue so small text stays readable on dark surfaces (same as the dark `trust`). */
  bright: '#4D8DFF',
} as const;

/** Sidebar and band backdrop: navy into a deep CaChi blue. */
export const cachiNight = ['#040F2B', cachi.navy, '#0B2A7A'] as const;
/** The company's highlight gradient (selected nav, highlighted bars). */
export const cachiGlow = ['#3B82FF', cachi.blue, cachi.deep] as const;

const light: Theme = {
  ...themes.light,
  primary: cachi.blue,
  primaryPressed: cachi.deep,
  primarySoft: cachi.ice,
  onPrimary: '#FFFFFF',
  violet: cachi.deep,
  violetSoft: '#E3ECFF',
};

const dark: Theme = {
  ...themes.dark,
  primary: cachi.bright,
  primaryPressed: '#6FA3FF',
  primarySoft: '#0B2457',
  onPrimary: '#FFFFFF',
  violet: '#8FB4FF',
  violetSoft: '#13244D',
};

export const companyThemes = { light, dark };

/** Pass to `ThemeScope` (theme/use-theme) to dress a screen in the company's identity. */
export const COMPANY_SCOPE = { themes: companyThemes, glow: cachiGlow };
