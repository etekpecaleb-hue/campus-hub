/**
 * Campus Hub design tokens.
 *
 * Brand: warm "paper" surfaces, an Ember orange primary (appetite + energy),
 * a Volt lime accent for premium/success moments, and Violet for social.
 */

export const palette = {
  ember: '#FF5A1F',
  emberDeep: '#E2430A',
  volt: '#C8F542',
  violet: '#6C4CF5',
  ink: '#0D0C1D',
  paper: '#F6F4EF',
  white: '#FFFFFF',
  green: '#12B76A',
  amber: '#F5A524',
  red: '#F04438',
  sky: '#2E90FA',
} as const;

const light = {
  background: palette.paper,
  surface: '#FFFFFF',
  surfaceAlt: '#EFECE4',
  surfaceSunken: '#E9E5DB',
  border: '#E4E0D6',
  text: palette.ink,
  textMuted: '#6B6878',
  textFaint: '#9C99A8',
  primary: palette.ember,
  primaryPressed: palette.emberDeep,
  primarySoft: '#FFE7DC',
  onPrimary: '#FFFFFF',
  accent: palette.volt,
  onAccent: palette.ink,
  violet: palette.violet,
  violetSoft: '#ECE8FF',
  success: palette.green,
  successSoft: '#DDF6EA',
  warning: palette.amber,
  warningSoft: '#FEF0D7',
  danger: palette.red,
  dangerSoft: '#FDE3E1',
  inverse: palette.ink,
  onInverse: '#FFFFFF',
  overlay: 'rgba(13,12,29,0.45)',
  shadow: 'rgba(13,12,29,0.10)',
  mapLand: '#EAF1DF',
  mapRoad: '#FFFFFF',
  mapBuilding: '#D9D3C4',
  mapWater: '#BFE0F2',
};

const dark: typeof light = {
  background: '#0B0A12',
  surface: '#16141F',
  surfaceAlt: '#1F1C2B',
  surfaceSunken: '#100E18',
  border: '#2A2738',
  text: '#F5F3FF',
  textMuted: '#A19DB3',
  textFaint: '#6E6A80',
  primary: '#FF6A33',
  primaryPressed: '#FF8152',
  primarySoft: '#3A1D12',
  onPrimary: '#FFFFFF',
  accent: palette.volt,
  onAccent: palette.ink,
  violet: '#8B72FF',
  violetSoft: '#241D45',
  success: '#32D583',
  successSoft: '#0F2E21',
  warning: '#FDB022',
  warningSoft: '#33260C',
  danger: '#F97066',
  dangerSoft: '#3A1513',
  inverse: '#F5F3FF',
  onInverse: palette.ink,
  overlay: 'rgba(0,0,0,0.6)',
  shadow: 'rgba(0,0,0,0.5)',
  mapLand: '#18221A',
  mapRoad: '#2A2738',
  mapBuilding: '#2B2836',
  mapWater: '#16303F',
};

export const themes = { light, dark };
export type Theme = typeof light;
export type ThemeColor = keyof Theme;

export const space = {
  xxs: 2,
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
  xxxl: 32,
  huge: 48,
} as const;

export const radius = {
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 28,
  pill: 999,
} as const;

export const fonts = {
  display: 'BricolageGrotesque_800ExtraBold',
  displayBold: 'BricolageGrotesque_700Bold',
  regular: 'PlusJakartaSans_400Regular',
  medium: 'PlusJakartaSans_500Medium',
  semibold: 'PlusJakartaSans_600SemiBold',
  bold: 'PlusJakartaSans_700Bold',
  extrabold: 'PlusJakartaSans_800ExtraBold',
} as const;

/** Gradient pairs used for vendor/category art tiles (works in both themes). */
export const gradients = {
  ember: ['#FF8A4C', '#FF4D1A'],
  sunset: ['#FFB547', '#FF6A3D'],
  berry: ['#FF6FA3', '#C2338A'],
  grape: ['#9B7BFF', '#5B3BE8'],
  ocean: ['#5CC8FF', '#2E6BF0'],
  mint: ['#5EE3B0', '#12A27A'],
  lime: ['#D9FF6B', '#8FD12E'],
  cocoa: ['#C98B5E', '#7A4A2C'],
  night: ['#3A3567', '#16142B'],
  rose: ['#FFC2C2', '#FF7A8A'],
} as const;

export type GradientName = keyof typeof gradients;

/** Max width for phone-style layouts when running on wide web screens. */
export const MAX_APP_WIDTH = 520;
