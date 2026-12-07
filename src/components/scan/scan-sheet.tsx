import { LinearGradient } from 'expo-linear-gradient';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, Modal, StyleSheet, View } from 'react-native';
import Animated, { FadeIn, SlideInDown, useAnimatedStyle, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { QrCode } from '@/components/events/qr-code';
import { QrReader } from '@/components/scan/qr-reader';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Glass } from '@/components/ui/glass';
import { CircleButton } from '@/components/ui/layout';
import { Tap } from '@/components/ui/tap';
import { Text } from '@/components/ui/text';
import { useLayout } from '@/hooks/use-layout';
import { fonts, palette, radius } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

const VIEW = 230;

type Props = {
  title: string;
  hint: string;
  /** The seal number on this order — what a real scan of the sticker would read. */
  expected: string;
  onScanned: () => void;
  onClose: () => void;
  /**
   * Door mode (event tickets): the camera reads any QR and hands its text over, the sheet stays open
   * for the next one, and the typed fallback sends what was typed. Seal scans leave it out.
   */
  onRead?: (text: string) => void;
  typedLabel?: string;
  typedPlaceholder?: string;
  /** Door mode: shown under the viewfinder, e.g. the last scan's result. */
  children?: ReactNode;
};

/**
 * Seal scanner. Prototype: the camera is simulated; the native build reads the QR on the seal sticker
 * with the phone camera (expo-camera). Typing the printed seal number is the fallback either way.
 * It opens in a Modal so it covers the whole screen wherever it's mounted (cards, lists).
 */
export function ScanSheet({ title, hint, expected, onScanned, onClose, onRead, typedLabel, typedPlaceholder, children }: Props) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { isDesktop } = useLayout();
  const [reading, setReading] = useState(false);
  const [typing, setTyping] = useState(false);
  const [typed, setTyped] = useState('');
  const [error, setError] = useState<string>();
  const line = useSharedValue(0);
  // Latest callback, so a parent re-render mid-scan doesn't restart the timer.
  const done = useRef(onScanned);
  useEffect(() => {
    done.current = onScanned;
  });

  useEffect(() => {
    line.set(withRepeat(withTiming(1, { duration: 1400 }), -1, true));
  }, [line]);
  useEffect(() => {
    if (!reading) return;
    const id = setTimeout(() => done.current(), 700);
    return () => clearTimeout(id);
  }, [reading]);
  const lineStyle = useAnimatedStyle(() => ({ transform: [{ translateY: line.value * (VIEW - 40) }] }));

  const submitTyped = () => {
    if (onRead) {
      if (typed.trim().length >= 4) onRead(typed.trim());
      setTyped('');
      return;
    }
    if (typed.trim().toUpperCase().replace(/\s/g, '') !== expected) {
      setError('That number doesn’t match the seal on this order. Check the sticker again.');
      return;
    }
    setReading(true);
  };

  return (
    <Modal transparent visible animationType="none" onRequestClose={onClose}>
      <Animated.View entering={FadeIn.duration(150)} style={[styles.scrim, { backgroundColor: t.overlay }, isDesktop && { justifyContent: 'center', alignItems: 'center' }]}>
        <Tap style={StyleSheet.absoluteFill} onPress={onClose} scaleTo={1} accessibilityLabel="Close" />
        <Animated.View
          entering={SlideInDown.duration(220)}
          style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, 16) + 4 }, isDesktop && styles.sheetDesk]}>
          <Glass variant="sheet" bare style={StyleSheet.absoluteFill} />
          <View style={styles.between}>
            <Text variant="h2" style={{ flex: 1 }}>
              {title}
            </Text>
            <CircleButton icon="close" label="Close" onPress={onClose} />
          </View>
          <Text color="textMuted">{hint}</Text>

          <View style={styles.viewfinder}>
            <LinearGradient colors={['#1B1424', '#0D0C1D']} style={StyleSheet.absoluteFill} />
            {onRead && <QrReader size={VIEW} onRead={onRead} />}
            <View style={[{ opacity: 0.85 }, onRead && { display: 'none' }]}>
              <View style={styles.sticker}>
                <QrCode value={expected} size={110} />
                <Text style={{ fontFamily: fonts.extrabold, fontSize: 11, letterSpacing: 1, color: '#0D0C1D' }}>SEAL {expected}</Text>
              </View>
            </View>
            {(['tl', 'tr', 'bl', 'br'] as const).map((c) => (
              <View key={c} style={[styles.corner, cornerStyle[c]]} />
            ))}
            {!reading && !onRead && <Animated.View style={[styles.scanLine, lineStyle]} />}
            {reading && (
              <View style={[StyleSheet.absoluteFill, styles.reading]}>
                <ActivityIndicator color="#fff" />
                <Text variant="smallStrong" style={{ color: '#fff' }}>
                  Reading seal…
                </Text>
              </View>
            )}
          </View>
          {children}

          {typing ? (
            <View style={{ gap: 10 }}>
              <Field
                label={typedLabel ?? 'Seal number'}
                value={typed}
                onChangeText={(v) => {
                  setTyped(v.toUpperCase());
                  setError(undefined);
                }}
                placeholder={typedPlaceholder ?? 'ABC-123'}
                autoFocus
                maxLength={onRead ? 24 : 7}
                error={error}
                onSubmitEditing={submitTyped}
              />
              <Button
                title={onRead ? 'Check this code' : 'Confirm seal number'}
                variant="brand"
                full
                disabled={onRead ? typed.trim().length < 4 : typed.length < 7 || reading}
                onPress={submitTyped}
              />
            </View>
          ) : onRead ? null : (
            <View style={{ gap: 10 }}>
              <Button title="Simulate scanning the seal" icon="scan" variant="brand" size="lg" full loading={reading} onPress={() => setReading(true)} />
              <Text variant="small" color="textFaint" center>
                Prototype: no camera here — the app reads the QR on the sticker.
              </Text>
            </View>
          )}
          <Tap onPress={() => setTyping((v) => !v)} style={{ alignSelf: 'center' }}>
            <Text variant="smallStrong" color="primary">
              {typing ? 'Use the camera instead' : onRead ? 'Camera not working? Type the ticket code' : 'Camera not working? Type the seal number'}
            </Text>
          </Tap>
        </Animated.View>
      </Animated.View>
    </Modal>
  );
}

const B = 26;
const cornerStyle = StyleSheet.create({
  tl: { top: 14, left: 14, borderTopWidth: 4, borderLeftWidth: 4, borderTopLeftRadius: 10 },
  tr: { top: 14, right: 14, borderTopWidth: 4, borderRightWidth: 4, borderTopRightRadius: 10 },
  bl: { bottom: 14, left: 14, borderBottomWidth: 4, borderLeftWidth: 4, borderBottomLeftRadius: 10 },
  br: { bottom: 14, right: 14, borderBottomWidth: 4, borderRightWidth: 4, borderBottomRightRadius: 10 },
});

const styles = StyleSheet.create({
  scrim: { ...StyleSheet.absoluteFill, justifyContent: 'flex-end', zIndex: 60 },
  sheet: { borderTopLeftRadius: radius.xxl, borderTopRightRadius: radius.xxl, padding: 20, gap: 14, overflow: 'hidden' },
  sheetDesk: { width: 440, borderRadius: radius.xxl },
  between: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  viewfinder: { width: VIEW, height: VIEW, alignSelf: 'center', borderRadius: radius.xl, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  sticker: { backgroundColor: '#fff', padding: 8, borderRadius: 10, alignItems: 'center', gap: 4, transform: [{ rotate: '-4deg' }] },
  corner: { position: 'absolute', width: B, height: B, borderColor: palette.volt },
  scanLine: { position: 'absolute', top: 20, left: 24, right: 24, height: 3, borderRadius: 2, backgroundColor: palette.volt, shadowColor: palette.volt, shadowOpacity: 0.8, shadowRadius: 8 },
  reading: { backgroundColor: 'rgba(13,12,29,0.6)', alignItems: 'center', justifyContent: 'center', gap: 8 },
});
