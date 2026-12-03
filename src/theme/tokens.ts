/**
 * Campus Hub design tokens, built from the campus chapter (theme/chapter.ts).
 *
 * RSU chapter: the shield green is the one central colour (buttons, highlights), the ribbon
 * purple is the secondary tone, navy carries dark panels, the base is white, and gold is the
 * small accent for the striped edges and "live", "new" and premium moments. The old key names
 * (ember, volt, raspberry) are kept so every screen follows the chapter without edits:
 * ember = chapter green, volt = gold, raspberry = purple.
 *
 * CaChi blue (`trust`) is the company's colour and means one thing: Campus Hub vouches for this.
 * Verified accounts and official marks, money held until you confirm, sealed bags, privacy and
 * security notes. It is never used for buttons, highlights or decoration — green does the selling,
 * blue does the reassuring.
 */

import { Platform } from 'react-native';

import { chapter } from './chapter';

const c = chapter.colors;

/**
 * Frosted surfaces on the web and iPhone: cards and lists let the ambient glow through.
 * Android keeps solid surfaces — translucent views with elevation shadows render muddy there,
 * and layered transparency is costly on the budget phones many students carry.
 */
const frosted = Platform.OS !== 'android';

export const palette = {
  ember: c.green,
  emberDeep: c.greenDeep,
  volt: c.gold,
  raspberry: c.purple,
  ink: '#0E1530',
  plum: c.navy,
  paper: '#F7F9F8',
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
  surfaceAlt: '#EEF2F0',
  surfaceSunken: '#E4EAE7',
  border: '#DDE4E1',
  text: palette.ink,
  textMuted: '#5D6672',
  textFaint: '#9AA2AC',
  primary: palette.ember,
  primaryPressed: palette.emberDeep,
  primarySoft: '#E1F2E7',
  onPrimary: '#FFFFFF',
  accent: palette.volt,
  onAccent: palette.ink,
  /** Secondary tone: the crest's ribbon purple. */
  violet: palette.raspberry,
  violetSoft: '#ECE9F8',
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
  overlay: 'rgba(14,21,48,0.5)',
  shadow: 'rgba(14,30,40,0.10)',
  /** Campus map: warm paper ground, white paths, sand buildings; off-campus ground a shade darker. */
  mapLand: '#F3EADC',
  mapOutside: '#E7DECF',
  mapRoad: '#FFFFFF',
  mapRoadEdge: '#E0D3BF',
  mapCovered: '#CFE6D6',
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
  mapZoneFood: '#F6E7B8',
  /**
   * Glass for floating chrome (see `Glass`). `glass` is the see-through fill where the web blurs
   * behind it; `glassThick` is the same material without live blur (Android, older iPhones) or under
   * lots of text. The top edge catches the light.
   */
  glass: 'rgba(255,255,255,0.56)',
  glassThick: 'rgba(255,255,255,0.9)',
  glassBorder: 'rgba(14,21,48,0.07)',
  glassHighlight: 'rgba(255,255,255,0.95)',
};

const dark: typeof light = {
  background: '#0A0F1E',
  surface: frosted ? 'rgba(24,32,54,0.62)' : '#121A2E',
  surfaceSolid: '#121A2E',
  surfaceAlt: '#1A2338',
  surfaceSunken: '#0D1324',
  border: '#26304A',
  text: '#F4F7FA',
  textMuted: '#A3ADBD',
  textFaint: '#6B7588',
  primary: c.greenBright,
  primaryPressed: '#3CC774',
  primarySoft: '#0E2E1C',
  onPrimary: '#FFFFFF',
  accent: palette.volt,
  onAccent: palette.ink,
  violet: c.purpleBright,
  violetSoft: '#221A45',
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
  inverse: '#F4F7FA',
  onInverse: palette.ink,
  overlay: 'rgba(0,0,0,0.6)',
  shadow: 'rgba(0,0,0,0.5)',
  mapLand: '#141B2B',
  mapOutside: '#0F1522',
  mapRoad: '#2A3450',
  mapRoadEdge: '#1F2840',
  mapCovered: '#1F4430',
  mapBuilding: '#2B3550',
  mapBuildingEdge: '#3B4766',
  mapBuildingKnown: '#33405E',
  mapGreen: '#1E2620',
  mapPitch: '#223026',
  mapWater: '#1A2830',
  mapParking: '#1C2438',
  mapZoneAcademic: '#2A3149',
  mapZoneHostel: '#24352A',
  mapZoneOffice: '#2C2850',
  mapZoneFood: '#3E3618',
  glass: 'rgba(20,28,48,0.52)',
  glassThick: 'rgba(20,28,48,0.92)',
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

/** The signature three-stop brand gradient (bright green → crest green → ribbon purple). Gold stays out: gold into green turns olive. */
export const brandGlow = [c.greenBright, c.green, c.purple] as const;
/** Dark brand backdrop (navy → ribbon purple) for hero cards; pair with green glows. */
export const inkGlow = ['#0B1430', c.navy, '#2A1F5E'] as const;
/** The chapter's gold, for the striped edges (pass to `Stripes`). */
export const goldStripe = 'rgba(232,185,35,0.22)';

/** Art-tile gradients from the chapter's colours (names kept from the first theme). */
export const gradients = {
  ember: ['#1FA458', '#056A2D'],
  flame: ['#3FCB78', '#0B7A3A'],
  blaze: ['#16924A', '#2E1F73'],
  magma: ['#0B6B33', '#192F59'],
  raspberry: ['#6B57D6', '#2E1F73'],
  coral: ['#5FCB8A', '#1F8F8A'],
  gold: ['#FFE38A', '#E8A923'],
  peach: ['#E3F5E9', '#9ED9B3'],
  blush: ['#E6E1FA', '#A797EA'],
  dusk: ['#16924A', '#1A1A4A'],
  night: ['#22305A', '#0E1530'],
} as const;

export type GradientName = keyof typeof gradients;

/** Max width for phone-style layouts when running on wide web screens. */
export const MAX_APP_WIDTH = 520;
