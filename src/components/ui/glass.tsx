import { GlassView, isGlassEffectAPIAvailable, isLiquidGlassAvailable } from 'expo-glass-effect';
import { useId } from 'react';
import { Platform, StyleSheet, View, type ViewProps, type ViewStyle } from 'react-native';
import Svg, { Defs, RadialGradient, Rect, Stop } from 'react-native-svg';

import { palette } from '@/theme/tokens';
import { useScheme, useTheme } from '@/theme/use-theme';

/** iOS 26+ draws real Liquid Glass. Checked once; a missing native module just means "no". */
const LIQUID = (() => {
  if (Platform.OS !== 'ios') return false;
  try {
    return isLiquidGlassAvailable() && isGlassEffectAPIAvailable();
  } catch {
    return false;
  }
})();

/** Browsers blur whatever scrolls behind the glass. RN's types don't know backdropFilter; react-native-web does. */
export const WEB_BLUR = { backdropFilter: 'blur(22px) saturate(170%)' } as unknown as ViewStyle;
const INK = { fill: 'rgba(16,13,26,0.74)', thick: 'rgba(16,13,26,0.94)', border: 'rgba(255,255,255,0.1)', top: 'rgba(255,255,255,0.2)' };

type GlassProps = ViewProps & {
  /**
   * `chrome`: floating bars and buttons. `sheet`: big panels full of text (a little more opaque).
   * `ink`: dark glass in both themes, for toasts over any screen.
   */
  variant?: 'chrome' | 'sheet' | 'ink';
  /** No edge line — for a glass layer filling a rounded parent that clips it. */
  bare?: boolean;
};

/**
 * The glass material. Liquid Glass on iOS 26+, a blurred frosted panel on the web, and a frosted tint
 * without live blur on Android and older iPhones — blur is expensive on the budget phones most
 * students carry. Use it for things that float above content (bars, buttons, sheets, toasts);
 * cards and lists use the frosted `surface` colour instead, which needs no blur.
 */
export function Glass({ variant = 'chrome', bare, style, children, ...rest }: GlassProps) {
  const t = useTheme();
  const scheme = useScheme();

  if (LIQUID) {
    return (
      <GlassView glassEffectStyle="regular" colorScheme={variant === 'ink' ? 'dark' : scheme} style={style} {...rest}>
        {children}
      </GlassView>
    );
  }

  const web = Platform.OS === 'web';
  const ink = variant === 'ink';
  const fill = ink ? (web ? INK.fill : INK.thick) : web && variant === 'chrome' ? t.glass : t.glassThick;
  return (
    <View
      style={[
        { backgroundColor: fill },
        !bare && [styles.edge, { borderColor: ink ? INK.border : t.glassBorder, borderTopColor: ink ? INK.top : t.glassHighlight }],
        web && WEB_BLUR,
        style,
      ]}
      {...rest}>
      {children}
    </View>
  );
}

/** Where each soft glow sits (fractions of the screen) and how strong it is per theme. Gold turns muddy on dark, so it fades there. */
const GLOWS = [
  { color: palette.ember, cx: '8%', cy: '0%', r: '75%', light: 0.22, dark: 0.26 },
  { color: palette.raspberry, cx: '100%', cy: '38%', r: '55%', light: 0.14, dark: 0.2 },
  { color: '#FFB547', cx: '25%', cy: '100%', r: '65%', light: 0.18, dark: 0.07 },
] as const;

/**
 * Warm ambient light behind a screen, so glass and frosted cards have colour to catch.
 * Static SVG gradients: no blur, no animation, nothing to re-render.
 */
export function AmbientGlow() {
  const scheme = useScheme();
  const id = useId().replace(/[^a-zA-Z0-9]/g, '');
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <Svg width="100%" height="100%">
        <Defs>
          {GLOWS.map((g, i) => (
            <RadialGradient key={i} id={`${id}g${i}`} cx={g.cx} cy={g.cy} r={g.r}>
              <Stop offset="0" stopColor={g.color} stopOpacity={g[scheme]} />
              <Stop offset="1" stopColor={g.color} stopOpacity={0} />
            </RadialGradient>
          ))}
        </Defs>
        {GLOWS.map((_, i) => (
          <Rect key={i} x="0" y="0" width="100%" height="100%" fill={`url(#${id}g${i})`} />
        ))}
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({
  edge: { borderWidth: StyleSheet.hairlineWidth },
});
