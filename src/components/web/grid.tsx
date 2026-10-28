import { Children, useState, type ReactNode } from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';

type Props = {
  children: ReactNode;
  /** Columns are as many as fit at this minimum width. */
  minItemWidth: number;
  gap?: number;
  maxColumns?: number;
  style?: StyleProp<ViewStyle>;
};

/** Responsive grid: measures its width, then lays children out in equal columns. */
export function Grid({ children, minItemWidth, gap = 20, maxColumns = 6, style }: Props) {
  const [width, setWidth] = useState(0);
  const columns = Math.max(1, Math.min(maxColumns, Math.floor((width + gap) / (minItemWidth + gap))));
  // Floor (minus a pixel, since onLayout may round up) so the last column never wraps to a new row.
  const itemWidth = width > 0 ? Math.floor((width - 1 - gap * (columns - 1)) / columns) : 0;

  return (
    <View
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      style={[{ flexDirection: 'row', flexWrap: 'wrap', gap }, style]}>
      {width > 0 &&
        Children.toArray(children).map((child, i) => (
          <View key={i} style={{ width: itemWidth }}>
            {child}
          </View>
        ))}
    </View>
  );
}
