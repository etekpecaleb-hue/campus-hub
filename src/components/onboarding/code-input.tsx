import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, TextInput, View, type TextInputInstance } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';

import { Text } from '@/components/ui/text';
import { fonts, radius } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

type Props = { value: string; onChange: (v: string) => void; length?: number; error?: boolean; disabled?: boolean };

/** One-time-code boxes backed by a single invisible input, so paste and SMS autofill both work. */
export function CodeInput({ value, onChange, length = 6, error, disabled }: Props) {
  const t = useTheme();
  const ref = useRef<TextInputInstance>(null);
  const [focused, setFocused] = useState(false);
  const active = Math.min(value.length, length - 1);

  // `autoFocus` is lost when the screen mounts mid-transition (always on web), so focus once it has settled.
  useEffect(() => {
    const id = setTimeout(() => ref.current?.focus(), 350);
    return () => clearTimeout(id);
  }, []);

  return (
    <Pressable onPress={() => ref.current?.focus()} style={styles.row} accessibilityLabel="Verification code">
      {Array.from({ length }, (_, i) => {
        const char = value[i];
        const current = focused && !disabled && i === active;
        return (
          <View
            key={i}
            style={[
              styles.box,
              {
                backgroundColor: char ? t.surface : t.surfaceAlt,
                borderColor: error ? t.danger : current ? t.primary : char ? t.text : 'transparent',
              },
            ]}>
            {char ? <Text style={{ fontFamily: fonts.display, fontSize: 26, color: error ? t.danger : t.text }}>{char}</Text> : current && <Caret />}
          </View>
        );
      })}
      <TextInput
        ref={ref}
        value={value}
        onChangeText={(v) => onChange(v.replace(/\D/g, '').slice(0, length))}
        keyboardType="number-pad"
        textContentType="oneTimeCode"
        autoComplete="sms-otp"
        editable={!disabled}
        maxLength={length}
        caretHidden
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        style={styles.hidden}
      />
    </Pressable>
  );
}

function Caret() {
  const t = useTheme();
  const opacity = useSharedValue(1);
  useEffect(() => {
    opacity.value = withRepeat(withTiming(0, { duration: 520 }), -1, true);
  }, [opacity]);
  const blink = useAnimatedStyle(() => ({ opacity: opacity.value }));
  return <Animated.View style={[styles.caret, { backgroundColor: t.primary }, blink]} />;
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: 8 },
  box: { flex: 1, maxWidth: 58, height: 64, borderRadius: radius.lg, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  caret: { width: 2, height: 26, borderRadius: 1 },
  hidden: { ...StyleSheet.absoluteFill, opacity: 0 },
});
