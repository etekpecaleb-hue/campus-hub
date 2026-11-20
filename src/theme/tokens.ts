/**
 * Campus Hub design tokens.
 *
 * One central colour: Ember. Every gradient lives in Ember's warm family
 * (gold → ember → crimson → wine), set on a deep ink / warm paper base.
 * Volt lime is the single small accent, reserved for "live", "new" and premium moments.
 *
 * CaChi blue (`trust`) is the company's colour and means one thing: Campus Hub vouches for this.
 * Verified accounts and official marks, money held until you confirm, sealed bags, privacy and
 * security notes. It is never used for buttons, highlights or decoration — Ember does the selling,
 * blue does the reassuring.
 */

import { Platform } from 'react-native';

/**
 * Frosted surfaces on the web and iPhone: cards and lists let the ambient glow through.
 * Android keeps solid surfaces — translucent views with elevation shadows render muddy there,
 * and layered transparency is costly on the budget phones many students carry.
 */
const frosted = Platform.OS !== 'android';

export const palette = {
  ember: '#FF5A1F',
  emberDeep: '#E2430A',
  volt: '#C8F542',
  raspberry: '#E0245E',
  ink: '#0D0C1D',
  plum: '#2A1430',
  paper: '#F6F4EF',
  white: '#FFFFFF',
  green: '#12B76A',
  amber: '#F5A524',
  red: '#F04438',
  sky: '#2E90FA',
  /** CaChi Cloud's brand blue (the mark's colour). */
  cachi: '#075BE8',
};

const light = {
  background: palette.paper,
  surface: frosted ? 'rgba(255,255,255,0.74)' : '#FFFFFF',
  /** Always opaque — for menus and popovers that sit on top of other content. */
  surfaceSolid: '#FFFFFF',
  surfaceAlt: '#F1ECE4',
  surfaceSunken: '#EAE3D8',
  border: '#E6DFD3',
  text: palette.ink,
  textMuted: '#6E6672',
  textFaint: '#A49BA3',
  primary: palette.ember,
  primaryPressed: palette.emberDeep,
  primarySoft: '#FFE9DF',
  onPrimary: '#FFFFFF',
  accent: palette.volt,
  onAccent: palette.ink,
  /** Secondary warm tone (crimson) — used where the old design used violet. */
  violet: palette.raspberry,
  violetSoft: '#FDE7EE',
  /** Same blue as `trust`, so the app has one blue. Prefer `trust` for anything verified or safe. */
  info: palette.cachi,
  /** CaChi blue: verified, held safely, sealed, private. Not for actions. */
  trust: palette.cachi,
  /** CaChi Ice, from the brand guide. */
  trustSoft: '#EFF5FF',
  success: palette.green,
  successSoft: '#DDF6EA',
  warning: palette.amber,
  warningSoft: '#FEF0D7',
  danger: palette.red,
  dangerSoft: '#FDE3E1',
  inverse: palette.ink,
  onInverse: '#FFFFFF',
  overlay: 'rgba(13,12,29,0.5)',
  shadow: 'rgba(60,25,10,0.10)',
  /** Campus map: warm paper ground, white paths, sand buildings; off-campus ground a shade darker. */
  mapLand: '#F3EADC',
  mapOutside: '#E7DECF',
  mapRoad: '#FFFFFF',
  mapRoadEdge: '#E0D3BF',
  mapCovered: '#F6C9AE',
  mapBuilding: '#E2D6C4',
  mapBuildingEdge: '#CDBBA2',
  mapBuildingKnown: '#DDC6A8',
  mapGreen: '#E1E5C6',
  mapPitch: '#D3DFB2',
  mapWater: '#CFE1E6',
  mapParking: '#EAE3D8',
  /** Zones on the simple drawn map: faculties, halls, offices, food. */
  mapZoneAcademic: '#D8DEEF',
  mapZoneHostel: '#D5E6CE',
  mapZoneOffice: '#E6DAEE',
  mapZoneFood: '#F7D6BF',
  /**
   * Glass for floating chrome (see `Glass`). `glass` is the see-through fill where the web blurs
   * behind it; `glassThick` is the same material without live blur (Android, older iPhones) or under
   * lots of text. The top edge catches the light.
   */
  glass: 'rgba(255,255,255,0.56)',
  glassThick: 'rgba(255,255,255,0.9)',
  glassBorder: 'rgba(13,12,29,0.07)',
  glassHighlight: 'rgba(255,255,255,0.95)',
};

const dark: typeof light = {
  background: '#0C0A12',
  surface: frosted ? 'rgba(34,27,42,0.62)' : '#17131D',
  surfaceSolid: '#17131D',
  surfaceAlt: '#211B28',
  surfaceSunken: '#110D16',
  border: '#2C2433',
  text: '#FBF5F2',
  textMuted: '#AFA2AB',
  textFaint: '#76697A',
  primary: '#FF6A33',
  primaryPressed: '#FF8152',
  primarySoft: '#3A1A10',
  onPrimary: '#FFFFFF',
  accent: palette.volt,
  onAccent: palette.ink,
  violet: '#FF4D7E',
  violetSoft: '#3A1424',
  info: '#4D8DFF',
  /** Lighter CaChi blue so small text stays readable on the dark base. */
  trust: '#4D8DFF',
  /** CaChi Navy, from the brand guide. */
  trustSoft: '#061A43',
  success: '#32D583',
  successSoft: '#0F2E21',
  warning: '#FDB022',
  warningSoft: '#33260C',
  danger: '#F97066',
  dangerSoft: '#3A1513',
  inverse: '#FBF5F2',
  onInverse: palette.ink,
  overlay: 'rgba(0,0,0,0.6)',
  shadow: 'rgba(0,0,0,0.5)',
  mapLand: '#1D1620',
  mapOutside: '#151017',
  mapRoad: '#30273A',
  mapRoadEdge: '#251D2B',
  mapCovered: '#4E2A22',
  mapBuilding: '#352B3D',
  mapBuildingEdge: '#463A50',
  mapBuildingKnown: '#3F3040',
  mapGreen: '#1E2620',
  mapPitch: '#223026',
  mapWater: '#1A2830',
  mapParking: '#241D29',
  mapZoneAcademic: '#2A3149',
  mapZoneHostel: '#24352A',
  mapZoneOffice: '#35293F',
  mapZoneFood: '#46291F',
  glass: 'rgba(30,24,37,0.52)',
  glassThick: 'rgba(30,24,37,0.92)',
  glassBorder: 'rgba(255,255,255,0.07)',
  glassHighlight: 'rgba(255,255,255,0.16)',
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

/** The signature three-stop brand gradient (gold → ember → crimson). */
export const brandGlow = ['#FFB547', '#FF5A1F', '#E0245E'] as const;
/** Dark brand backdrop (ink → plum) for hero cards; pair with ember glows. */
export const inkGlow = ['#120E1F', '#2A1430', '#5A1A2E'] as const;

/** Art-tile gradients — all from Ember's warm family so the whole app reads as one brand. */
export const gradients = {
  ember: ['#FF8A3D', '#FF4A1C'],
  flame: ['#FFC24A', '#FF6A1F'],
  blaze: ['#FF6A2B', '#E62E2E'],
  magma: ['#E8461F', '#7A1630'],
  raspberry: ['#FF5C7A', '#C2185B'],
  coral: ['#FFA07A', '#FF5A5F'],
  gold: ['#FFD86B', '#FFA21F'],
  peach: ['#FFE0C7', '#FFA477'],
  blush: ['#FFC9C2', '#FF7A7A'],
  dusk: ['#FF6A3D', '#3A1238'],
  night: ['#3A2440', '#0D0C1D'],
} as const;

export type GradientName = keyof typeof gradients;

/** Max width for phone-style layouts when running on wide web screens. */
export const MAX_APP_WIDTH = 520;
