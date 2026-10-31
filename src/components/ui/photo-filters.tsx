import { LinearGradient } from 'expo-linear-gradient';
import { useId } from 'react';
import { StyleSheet, View, type ViewStyle } from 'react-native';
import Svg, { Defs, RadialGradient, Rect, Stop } from 'react-native-svg';

type Blend = NonNullable<ViewStyle['mixBlendMode']>;

/** One colour (or gradient) blended over the photo. */
type Layer = { blend: Blend; opacity: number } & ({ color: string } | { gradient: readonly [string, string, ...string[]] });

export type FilterId = 'none' | 'golden' | 'vivid' | 'creek' | 'harmattan' | 'classic' | 'noir' | 'throwback' | 'ember' | 'midnight' | 'blush';

export type PhotoFilter = { id: FilterId; name: string; note: string; layers: Layer[]; vignette?: number };

/**
 * Snapchat-style looks, made of colour layers blended over the photo. The same recipe renders on
 * phones and the web, in the camera and anywhere the photo shows up later — so nothing has to be
 * re-encoded on a cheap phone. ("saturation" with grey drains colour; with pure red it adds colour.)
 */
export const PHOTO_FILTERS: PhotoFilter[] = [
  { id: 'none', name: 'Normal', note: 'No filter', layers: [] },
  {
    id: 'golden',
    name: 'Golden hour',
    note: 'Warm, like 6pm by the lake',
    layers: [
      { gradient: ['#FFB547', '#FF5A1F'], blend: 'soft-light', opacity: 0.55 },
      { color: '#FFB547', blend: 'multiply', opacity: 0.12 },
    ],
  },
  {
    id: 'vivid',
    name: 'Vivid',
    note: 'Punchy colour',
    layers: [
      { color: '#FF0000', blend: 'saturation', opacity: 0.25 },
      { color: '#FF7A45', blend: 'soft-light', opacity: 0.15 },
    ],
  },
  {
    id: 'creek',
    name: 'Creek',
    note: 'Cool and calm',
    layers: [
      { color: '#1E88E5', blend: 'soft-light', opacity: 0.45 },
      { color: '#00BFA5', blend: 'soft-light', opacity: 0.15 },
    ],
  },
  {
    id: 'harmattan',
    name: 'Harmattan',
    note: 'Dusty, hazy December',
    layers: [
      { color: '#808080', blend: 'saturation', opacity: 0.35 },
      { color: '#D9B98C', blend: 'color', opacity: 0.25 },
      { color: '#F3E6CF', blend: 'screen', opacity: 0.25 },
    ],
  },
  { id: 'classic', name: 'Classic', note: 'Black and white', layers: [{ color: '#808080', blend: 'saturation', opacity: 1 }] },
  {
    id: 'noir',
    name: 'Noir',
    note: 'Moody black and white',
    layers: [
      { color: '#808080', blend: 'saturation', opacity: 1 },
      { color: '#000000', blend: 'soft-light', opacity: 0.3 },
    ],
    vignette: 0.5,
  },
  {
    id: 'throwback',
    name: 'Throwback',
    note: 'Old photo-album sepia',
    layers: [
      { color: '#808080', blend: 'saturation', opacity: 0.55 },
      { color: '#7A4E1D', blend: 'color', opacity: 0.35 },
      { color: '#FFF1D0', blend: 'screen', opacity: 0.18 },
    ],
    vignette: 0.35,
  },
  { id: 'ember', name: 'Ember', note: 'Campus Hub glow', layers: [{ gradient: ['#FFB547', '#FF5A1F', '#E0245E'], blend: 'soft-light', opacity: 0.65 }] },
  {
    id: 'midnight',
    name: 'Midnight',
    note: 'Party-night purple',
    layers: [
      { color: '#2B1055', blend: 'color', opacity: 0.25 },
      { gradient: ['#7F00FF', '#E0245E'], blend: 'soft-light', opacity: 0.4 },
      { color: '#000000', blend: 'soft-light', opacity: 0.2 },
    ],
    vignette: 0.3,
  },
  {
    id: 'blush',
    name: 'Blush',
    note: 'Soft and pink',
    layers: [
      { color: '#FFC2D1', blend: 'screen', opacity: 0.2 },
      { color: '#FF8FAB', blend: 'soft-light', opacity: 0.35 },
    ],
  },
];

const byId = Object.fromEntries(PHOTO_FILTERS.map((f) => [f.id, f])) as Record<FilterId, PhotoFilter>;

export const filterById = (id: FilterId) => byId[id] ?? byId.none;

/**
 * The look's layers, filling their parent. Put them right after the photo inside a container with
 * `isolation: 'isolate'` (Photo does this) so they blend with the photo and nothing behind it.
 */
export function FilterLayers({ id }: { id?: FilterId }) {
  const filter = id ? filterById(id) : undefined;
  if (!filter || filter.id === 'none') return null;
  return (
    <>
      {filter.layers.map((l, i) =>
        'color' in l ? (
          <View key={i} pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: l.color, mixBlendMode: l.blend, opacity: l.opacity }]} />
        ) : (
          <LinearGradient
            key={i}
            pointerEvents="none"
            colors={l.gradient}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={[StyleSheet.absoluteFill, { mixBlendMode: l.blend, opacity: l.opacity }]}
          />
        ),
      )}
      {filter.vignette ? <Vignette strength={filter.vignette} /> : null}
    </>
  );
}

/** Darker edges, like an old lens. */
function Vignette({ strength }: { strength: number }) {
  const id = `v${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <Svg width="100%" height="100%">
        <Defs>
          <RadialGradient id={id} cx="50%" cy="50%" r="72%">
            <Stop offset="0.55" stopColor="#000" stopOpacity={0} />
            <Stop offset="1" stopColor="#000" stopOpacity={strength} />
          </RadialGradient>
        </Defs>
        <Rect width="100%" height="100%" fill={`url(#${id})`} />
      </Svg>
    </View>
  );
}
