import { useId } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import Svg, { Defs, Pattern, Rect } from 'react-native-svg';

import { chapter } from '@/theme/chapter';

type Props = {
  /** Stripe colour — keep it translucent so the gradient underneath shows through. */
  color?: string;
  /** Distance between stripe starts. */
  spacing?: number;
  thickness?: number;
  angle?: number;
  style?: StyleProp<ViewStyle>;
};

/** Diagonal stripe texture laid over gradients — the brand's "not plain" signature. */
export function Stripes({ color = 'rgba(255,255,255,0.09)', spacing = 16, thickness = 7, angle = -35, style }: Props) {
  const id = `stripes-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, style]}>
      <Svg width="100%" height="100%">
        <Defs>
          <Pattern id={id} patternUnits="userSpaceOnUse" width={spacing} height={spacing} patternTransform={`rotate(${angle})`}>
            <Rect x={0} y={0} width={thickness} height={spacing} fill={color} />
          </Pattern>
        </Defs>
        <Rect x={0} y={0} width="100%" height="100%" fill={`url(#${id})`} />
      </Svg>
    </View>
  );
}

/**
 * The chapter's gold striped edge: a thin band of diagonal gold stripes along one side of a brand
 * panel, like the gold trim on the university's colours. Sits inside a parent with `overflow: 'hidden'`.
 */
export function GoldEdge({ side = 'bottom', size = 10 }: { side?: 'top' | 'bottom' | 'left' | 'right'; size?: number }) {
  const horizontal = side === 'top' || side === 'bottom';
  const place: ViewStyle = horizontal ? { left: 0, right: 0, height: size, [side]: 0 } : { top: 0, bottom: 0, width: size, [side]: 0 };
  return (
    <View pointerEvents="none" style={[{ position: 'absolute', overflow: 'hidden', backgroundColor: 'rgba(232,185,35,0.25)' }, place]}>
      <Stripes color={chapter.colors.gold} spacing={12} thickness={6} angle={-45} />
    </View>
  );
}
