import { LinearGradient } from 'expo-linear-gradient';
import { Modal, StyleSheet, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon } from '@/components/ui/icon';
import { Octagon } from '@/components/ui/octagon';
import { PulseDot } from '@/components/ui/pulse-dot';
import { Tap } from '@/components/ui/tap';
import { Text } from '@/components/ui/text';
import { acceptCall, declineCall } from '@/lib/calls';
import type { IncomingCall } from '@/store/calls';
import { fonts, inkGlow, palette } from '@/theme/tokens';

/**
 * A live call ringing for you (lib/calls), over everything: who's calling, and Accept or Decline.
 * The microphone (and camera) are asked for only once you accept. Mock mode never shows it.
 */
export function IncomingCallScreen({ incoming }: { incoming: IncomingCall }) {
  const insets = useSafeAreaInsets();
  return (
    <Modal visible animationType="fade" statusBarTranslucent onRequestClose={declineCall}>
      <LinearGradient colors={inkGlow} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[styles.root, { paddingTop: insets.top + 24, paddingBottom: Math.max(insets.bottom, 20) + 8 }]}>
        <Animated.View entering={FadeIn.duration(220)} style={styles.top}>
          <Octagon photo={incoming.photo} initials={incoming.initials} size={148} ring="new" />
          <Text style={styles.name} numberOfLines={1}>
            {incoming.title}
          </Text>
          <View style={styles.inline}>
            <PulseDot color={palette.volt} size={8} />
            <Text variant="bodyStrong" style={{ color: 'rgba(255,255,255,0.85)' }}>
              {incoming.subtitle}
            </Text>
          </View>
          {incoming.masked && (
            <Text variant="small" style={styles.note}>
              In the app only: neither of you sees the other’s number
            </Text>
          )}
        </Animated.View>

        <View style={styles.controls}>
          <Answer label="Decline" color={palette.red} icon="call" down onPress={declineCall} />
          <Answer label="Accept" color={palette.green} icon={incoming.kind === 'video' ? 'videocam' : 'call'} onPress={acceptCall} />
        </View>
      </LinearGradient>
    </Modal>
  );
}

function Answer({ label, color, icon, down, onPress }: { label: string; color: string; icon: 'call' | 'videocam'; down?: boolean; onPress: () => void }) {
  return (
    <View style={styles.control}>
      <Tap onPress={onPress} scaleTo={0.92} accessibilityRole="button" accessibilityLabel={label} style={[styles.button, { backgroundColor: color }]}>
        {/* The decline handset points down. */}
        <View style={down ? styles.hangUp : undefined}>
          <Icon name={icon} size={28} tint="#fff" />
        </View>
      </Tap>
      <Text style={styles.label}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 24 },
  top: { alignItems: 'center', gap: 12, marginTop: 40 },
  name: { color: '#fff', fontFamily: fonts.display, fontSize: 30, lineHeight: 36, textAlign: 'center' },
  inline: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  note: { color: 'rgba(255,255,255,0.55)', textAlign: 'center' },
  controls: { flexDirection: 'row', justifyContent: 'center', gap: 72 },
  control: { alignItems: 'center', gap: 8 },
  button: { width: 68, height: 68, borderRadius: 34, alignItems: 'center', justifyContent: 'center' },
  label: { color: 'rgba(255,255,255,0.8)', fontFamily: fonts.medium, fontSize: 13 },
  hangUp: { transform: [{ rotate: '135deg' }] },
});
