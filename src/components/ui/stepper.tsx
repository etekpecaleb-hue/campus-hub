import { StyleSheet, View } from 'react-native';
import Animated, { ZoomIn } from 'react-native-reanimated';

import { fonts, radius } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

import { Icon } from './icon';
import { Tap } from './tap';

type Props = {
  value: number;
  onIncrement: () => void;
  onDecrement: () => void;
  size?: 'sm' | 'md';
  /** Cart lines show a bin at 1 (decrementing removes them); quantity pickers keep a minus. */
  removable?: boolean;
  /** Lowest value for non-removable steppers; minus is disabled there. */
  min?: number;
};

export function Stepper({ value, onIncrement, onDecrement, size = 'md', removable = true, min = 1 }: Props) {
  const t = useTheme();
  const h = size === 'sm' ? 32 : 38;
  const atMin = !removable && value <= min;
  return (
    <View style={[styles.wrap, { height: h, backgroundColor: t.inverse }]}>
      <Tap haptic onPress={onDecrement} disabled={atMin} style={[styles.btn, { width: h, opacity: atMin ? 0.4 : 1 }]} accessibilityLabel="Decrease quantity">
        <Icon name={removable && value === 1 ? 'trash-outline' : 'remove'} size={16} tint={t.onInverse} />
      </Tap>
      <Animated.Text
        key={value}
        entering={ZoomIn.springify().damping(14)}
        style={[styles.value, { color: t.onInverse }]}>
        {value}
      </Animated.Text>
      <Tap haptic onPress={onIncrement} style={[styles.btn, { width: h }]} accessibilityLabel="Increase quantity">
        <Icon name="add" size={18} tint={t.onInverse} />
      </Tap>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flexDirection: 'row', alignItems: 'center', borderRadius: radius.pill },
  btn: { height: '100%', alignItems: 'center', justifyContent: 'center' },
  value: { fontFamily: fonts.extrabold, fontSize: 15, minWidth: 18, textAlign: 'center' },
});
