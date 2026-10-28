import { StyleSheet, Text as RNText, type TextProps } from 'react-native';

import { fonts, type ThemeColor } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

export type TextVariant =
  | 'display'
  | 'h1'
  | 'h2'
  | 'h3'
  | 'title'
  | 'body'
  | 'bodyStrong'
  | 'small'
  | 'smallStrong'
  | 'caption'
  | 'price';

type Props = TextProps & {
  variant?: TextVariant;
  color?: ThemeColor;
  center?: boolean;
};

export function Text({ variant = 'body', color = 'text', center, style, ...rest }: Props) {
  const t = useTheme();
  return (
    <RNText
      style={[styles[variant], { color: t[color] }, center && styles.center, style]}
      {...rest}
    />
  );
}

const styles = StyleSheet.create({
  display: { fontFamily: fonts.display, fontSize: 34, lineHeight: 38, letterSpacing: -0.8 },
  h1: { fontFamily: fonts.display, fontSize: 28, lineHeight: 32, letterSpacing: -0.6 },
  h2: { fontFamily: fonts.displayBold, fontSize: 22, lineHeight: 27, letterSpacing: -0.3 },
  h3: { fontFamily: fonts.bold, fontSize: 18, lineHeight: 24, letterSpacing: -0.2 },
  title: { fontFamily: fonts.bold, fontSize: 16, lineHeight: 22 },
  body: { fontFamily: fonts.medium, fontSize: 15, lineHeight: 22 },
  bodyStrong: { fontFamily: fonts.semibold, fontSize: 15, lineHeight: 22 },
  small: { fontFamily: fonts.medium, fontSize: 13, lineHeight: 18 },
  smallStrong: { fontFamily: fonts.bold, fontSize: 13, lineHeight: 18 },
  caption: {
    fontFamily: fonts.bold,
    fontSize: 11,
    lineHeight: 14,
    letterSpacing: 0.6,
    textTransform: 'uppercase',
  },
  price: { fontFamily: fonts.extrabold, fontSize: 15, lineHeight: 20, fontVariant: ['tabular-nums'] },
  center: { textAlign: 'center' },
});
