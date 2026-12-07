import { CameraView, useCameraPermissions } from 'expo-camera';
import { useState } from 'react';
import { ActivityIndicator, Modal, StyleSheet, View } from 'react-native';
import Animated, { FadeIn, SlideInDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Glass } from '@/components/ui/glass';
import { Icon } from '@/components/ui/icon';
import { CircleButton } from '@/components/ui/layout';
import { Tap } from '@/components/ui/tap';
import { Text } from '@/components/ui/text';
import { useLayout } from '@/hooks/use-layout';
import { sealFromScan } from '@/lib/seals';
import { palette, radius } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

const VIEW = 230;

type Props = {
  title: string;
  hint: string;
  /** What the camera (or the person typing) read, already cleaned up by `sealFromScan`. */
  onScanned: (seal: string) => void;
  onClose: () => void;
  /** The parent is checking the scan with the server. */
  busy?: boolean;
  /** Why the last scan didn't work, from the parent. Scanning again clears it. */
  error?: string;
  onRetry?: () => void;
};

/**
 * Live seal scanner: the camera reads the QR on the seal sticker (expo-camera, on phones and the
 * web); typing the printed number is the fallback. What the seal must say is never checked here:
 * the parent sends the scan to the server, which compares it. The prototype's ScanSheet stays as it
 * is for mock mode. A Modal, so it covers the whole screen wherever it's mounted.
 */
export function LiveScanSheet({ title, hint, onScanned, onClose, busy, error, onRetry }: Props) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { isDesktop } = useLayout();
  const [permission, requestPermission] = useCameraPermissions();
  const [typing, setTyping] = useState(false);
  const [typed, setTyped] = useState('');
  // One read per scan: the camera reports the same QR many times a second.
  const [held, setHeld] = useState(false);

  const send = (raw: string) => {
    const seal = sealFromScan(raw);
    if (!seal) return;
    setHeld(true);
    onScanned(seal);
  };
  const again = () => {
    setHeld(false);
    onRetry?.();
  };

  const canScan = !!permission?.granted && !typing;
  const paused = held || !!busy || !!error;

  return (
    <Modal transparent visible animationType="none" onRequestClose={onClose}>
      <Animated.View entering={FadeIn.duration(150)} style={[styles.scrim, { backgroundColor: t.overlay }, isDesktop && { justifyContent: 'center', alignItems: 'center' }]}>
        <Tap style={StyleSheet.absoluteFill} onPress={onClose} scaleTo={1} accessibilityLabel="Close" />
        <Animated.View entering={SlideInDown.duration(220)} style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, 16) + 4 }, isDesktop && styles.sheetDesk]}>
          <Glass variant="sheet" bare style={StyleSheet.absoluteFill} />
          <View style={styles.between}>
            <Text variant="h2" style={{ flex: 1 }}>
              {title}
            </Text>
            <CircleButton icon="close" label="Close" onPress={onClose} />
          </View>
          <Text color="textMuted">{hint}</Text>

          {!typing && (
            <View style={[styles.viewfinder, { backgroundColor: palette.ink }]}>
              {canScan ? (
                <CameraView
                  style={StyleSheet.absoluteFill}
                  facing="back"
                  barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
                  onBarcodeScanned={paused ? undefined : ({ data }) => send(data)}
                />
              ) : (
                <View style={styles.ask}>
                  <Icon name="camera-outline" size={28} tint="#fff" />
                  <Text variant="small" center style={{ color: 'rgba(255,255,255,0.85)' }}>
                    {permission && !permission.granted && !permission.canAskAgain
                      ? 'Camera access is off for Campus Hub. Turn it on in your settings, or type the seal number.'
                      : 'Campus Hub needs your camera to read the QR on the seal.'}
                  </Text>
                  {(!permission || permission.canAskAgain) && <Button title="Allow camera" size="sm" variant="inverse" onPress={() => void requestPermission()} />}
                </View>
              )}
              {(['tl', 'tr', 'bl', 'br'] as const).map((c) => (
                <View key={c} pointerEvents="none" style={[styles.corner, cornerStyle[c]]} />
              ))}
              {busy && (
                <View style={[StyleSheet.absoluteFill, styles.reading]}>
                  <ActivityIndicator color="#fff" />
                  <Text variant="smallStrong" style={{ color: '#fff' }}>
                    Checking the seal…
                  </Text>
                </View>
              )}
            </View>
          )}

          {typing && (
            <Field
              label="Seal number"
              value={typed}
              onChangeText={(v) => {
                setTyped(v.toUpperCase());
                if (error) again();
              }}
              placeholder="ABC-123"
              autoFocus
              maxLength={24}
              onSubmitEditing={() => send(typed)}
            />
          )}

          {error ? (
            <View style={[styles.note, { backgroundColor: t.dangerSoft }]}>
              <Icon name="alert-circle" size={18} color="danger" />
              <Text variant="small" style={{ flex: 1, color: t.danger }}>
                {error}
              </Text>
            </View>
          ) : null}

          {typing ? (
            <Button title="Check this seal" variant="brand" full loading={busy} disabled={sealFromScan(typed).length < 4 || !!busy} onPress={() => send(typed)} />
          ) : error || (held && !busy) ? (
            <Button title="Scan again" icon="scan" variant="brand" full onPress={again} />
          ) : null}
          <Tap
            onPress={() => {
              setTyping((v) => !v);
              again();
            }}
            style={{ alignSelf: 'center' }}>
            <Text variant="smallStrong" color="primary">
              {typing ? 'Use the camera instead' : 'Camera not working? Type the seal number'}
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
  ask: { alignItems: 'center', gap: 10, padding: 20 },
  corner: { position: 'absolute', width: B, height: B, borderColor: palette.volt },
  reading: { backgroundColor: 'rgba(13,12,29,0.6)', alignItems: 'center', justifyContent: 'center', gap: 8 },
  note: { flexDirection: 'row', gap: 10, padding: 12, borderRadius: radius.lg, alignItems: 'flex-start' },
});
