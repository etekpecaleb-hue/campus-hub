import { memo } from 'react';
import { View } from 'react-native';
import Svg, { Circle, Ellipse, Line, Path, Polygon, Polyline, Rect } from 'react-native-svg';

import type { ThemeColor } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

import { ICONS, type IconName, type IconShape } from './icons.generated';

export type { IconName };

type Props = {
  name: IconName;
  size?: number;
  color?: ThemeColor;
  /** Raw color, overrides `color`. */
  tint?: string;
};

const SHAPES: Record<IconShape[0], typeof Path> = {
  path: Path,
  circle: Circle as unknown as typeof Path,
  rect: Rect as unknown as typeof Path,
  line: Line as unknown as typeof Path,
  polyline: Polyline as unknown as typeof Path,
  polygon: Polygon as unknown as typeof Path,
  ellipse: Ellipse as unknown as typeof Path,
};

/**
 * Ionicons drawn as inline SVG from a generated subset (scripts/build-icons.mjs), so icons render
 * with the first paint instead of waiting for a 390 KB font on a slow network.
 */
export const Icon = memo(function Icon({ name, size = 20, color = 'text', tint }: Props) {
  const t = useTheme();
  const icon = ICONS[name];
  const c = tint ?? t[color];
  return (
    // A View is positioned on web; a bare <svg> isn't, so it would paint under absolute
    // backgrounds (gradient pills, photo overlays) that come before it.
    <View style={{ width: size, height: size }}>
      <Svg width={size} height={size} viewBox={icon.viewBox} fill={c} color={c}>
        {(icon.shapes as IconShape[]).map(([tag, props], i) => {
          const Shape = SHAPES[tag];
          return <Shape key={i} {...props} />;
        })}
      </Svg>
    </View>
  );
});
