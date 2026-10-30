import type { ReactNode } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { radius } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

type Props = { children: ReactNode; style?: StyleProp<ViewStyle>; padded?: boolean };

/** Frosted card: a translucent fill that picks up the ambient glow behind the screen. */
export function Card({ children, style, padded = true }: Props) {
  const t = useTheme();
  return (
    <View
      style={[
        styles.card,
        { backgroundColor: t.surface, borderColor: t.glassBorder },
        padded && styles.padded,
        style,
      ]}>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: radius.xl, borderWidth: StyleSheet.hairlineWidth },
  padded: { padding: 16 },
});
