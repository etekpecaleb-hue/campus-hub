import { useId } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import Svg, { Defs, Pattern, Rect } from 'react-native-svg';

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
