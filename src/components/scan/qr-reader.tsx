import { CameraView, useCameraPermissions } from 'expo-camera';
import { useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { Text } from '@/components/ui/text';

/** The same code held in front of the camera reads once, not every frame. */
const REPEAT_MS = 2500;

/**
 * The phone camera reading QR codes (expo-camera: native scanners on phones, BarcodeDetector on the
 * web). Each new code goes to `onRead`; a code still in view is ignored for a moment. Without a camera
 * or permission it says so, and the sheet around it offers typing the code instead.
 */
export function QrReader({ size, onRead }: { size: number; onRead: (text: string) => void }) {
  const [permission, requestPermission] = useCameraPermissions();
  const [failed, setFailed] = useState(false);
  const last = useRef<{ text: string; at: number } | null>(null);

  if (!permission) return <ActivityIndicator color="#fff" />;
  if (!permission.granted || failed) {
    return (
      <View style={[styles.blocked, { width: size - 40 }]}>
        <Icon name="camera-outline" size={28} tint="#fff" />
        <Text variant="small" center style={{ color: 'rgba(255,255,255,0.85)' }}>
          {failed ? 'The camera didn’t start. Type the code on the ticket instead.' : 'Campus Hub needs the camera to read ticket QR codes.'}
        </Text>
        {!failed && permission.canAskAgain && <Button title="Allow the camera" icon="camera" size="sm" variant="secondary" onPress={requestPermission} />}
      </View>
    );
  }
  return (
    <CameraView
      style={{ width: size, height: size }}
      facing="back"
      barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
      onMountError={() => setFailed(true)}
      onBarcodeScanned={({ data }) => {
        const now = Date.now();
        if (!data || (last.current?.text === data && now - last.current.at < REPEAT_MS)) return;
        last.current = { text: data, at: now };
        onRead(data);
      }}
    />
  );
}

const styles = StyleSheet.create({
  blocked: { alignItems: 'center', gap: 10 },
});
