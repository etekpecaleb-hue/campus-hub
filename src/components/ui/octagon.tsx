import { useId } from 'react';
import { View } from 'react-native';
import Svg, { Circle, ClipPath, Defs, Image as SvgImage, LinearGradient, Path, Stop, Text as SvgText } from 'react-native-svg';

import { usePhotoSource } from '@/lib/media';
import { useSettings } from '@/store/settings';
import { fonts, gradients } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

/** Corners of the brand octagon (flat top, bottom and sides, like the C3 mark) around (c, c). */
function octagon(c: number, r: number) {
  return Array.from({ length: 8 }, (_, k) => {
    const a = ((22.5 + 45 * k) * Math.PI) / 180;
    return [c + r * Math.cos(a), c + r * Math.sin(a)] as const;
  });
}

/** A polygon with softened corners, as an SVG path. */
function roundedPath(points: readonly (readonly [number, number])[], radius: number) {
  const n = points.length;
  let d = '';
  for (let i = 0; i < n; i++) {
    const [px, py] = points[(i - 1 + n) % n];
    const [x, y] = points[i];
    const [nx, ny] = points[(i + 1) % n];
    const t1 = Math.min(radius / Math.hypot(x - px, y - py), 0.5);
    const t2 = Math.min(radius / Math.hypot(nx - x, ny - y), 0.5);
    const ax = x + (px - x) * t1;
    const ay = y + (py - y) * t1;
    const bx = x + (nx - x) * t2;
    const by = y + (ny - y) * t2;
    d += `${i === 0 ? 'M' : 'L'}${ax.toFixed(2)} ${ay.toFixed(2)}Q${x.toFixed(2)} ${y.toFixed(2)} ${bx.toFixed(2)} ${by.toFixed(2)}`;
  }
  return `${d}Z`;
}

type Props = {
  /** A photo id (see photos.ts), a full URI or a media ref. */
  photo?: string;
  initials?: string;
  size: number;
  /**
   * The orbit around it, drawn like the CaChi Cloud mark's: an open ring with its satellite in the
   * gap. Brand colours while there's something new, grey once seen, none for a plain picture.
   */
  ring?: 'new' | 'seen' | 'none';
};

/** The octagon from the C3 mark holding a photo — Campus Hub's own shape for stories, not a circle. */
export function Octagon({ photo, initials = '?', size, ring = 'none' }: Props) {
  const t = useTheme();
  const saver = useSettings((s) => s.dataSaver);
  // Unique per picture: SVG ids are shared by the whole page on the web.
  const id = useId().replace(/[^a-zA-Z0-9]/g, '');
  const c = size / 2;
  const stroke = ring === 'none' ? 0 : Math.max(2, size * 0.055);
  const orbitR = c - stroke * 1.1;
  const octR = ring === 'none' ? c : orbitR - stroke / 2 - size * 0.055;
  const shape = roundedPath(octagon(c, octR), octR * 0.2);
  const px = Math.round(octR * 2 * 2);
  // A full URI as it is, a sample photo sized for the screen, an uploaded one through the CDN (lib/media).
  const { uri } = usePhotoSource(photo, { width: px, height: px, faces: true, saver });
  const at = (deg: number, r: number) => [c + r * Math.cos((deg * Math.PI) / 180), c + r * Math.sin((deg * Math.PI) / 180)];
  // As in the mark: the ring runs clockwise from just above the right round to the top right, and
  // the satellite sits in the gap.
  const [x1, y1] = at(-3, orbitR);
  const [x2, y2] = at(-58, orbitR);
  const [sx, sy] = at(-42, orbitR);
  const flame = gradients.flame;
  return (
    <View style={{ width: size, height: size }}>
      <Svg width={size} height={size}>
        <Defs>
          <ClipPath id={`clip${id}`}>
            <Path d={shape} />
          </ClipPath>
          <LinearGradient id={`ring${id}`} x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0" stopColor={flame[0]} />
            <Stop offset="1" stopColor={flame[1]} />
          </LinearGradient>
          <LinearGradient id={`fill${id}`} x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0" stopColor={gradients.ember[0]} />
            <Stop offset="1" stopColor={gradients.ember[1]} />
          </LinearGradient>
        </Defs>
        {ring !== 'none' && (
          <>
            <Path
              d={`M${x1.toFixed(2)} ${y1.toFixed(2)}A${orbitR} ${orbitR} 0 1 1 ${x2.toFixed(2)} ${y2.toFixed(2)}`}
              stroke={ring === 'new' ? `url(#ring${id})` : t.border}
              strokeWidth={stroke}
              strokeLinecap="round"
              fill="none"
            />
            {ring === 'new' && <Circle cx={sx} cy={sy} r={stroke * 0.95} fill={flame[1]} />}
          </>
        )}
        <Path d={shape} fill={`url(#fill${id})`} />
        {uri ? (
          <SvgImage href={uri} x={c - octR} y={c - octR} width={octR * 2} height={octR * 2} preserveAspectRatio="xMidYMid slice" clipPath={`url(#clip${id})`} />
        ) : (
          <SvgText x={c} y={c + octR * 0.2} fontSize={octR * 0.6} fontFamily={fonts.bold} fill="#fff" textAnchor="middle">
            {initials}
          </SvgText>
        )}
      </Svg>
    </View>
  );
}
