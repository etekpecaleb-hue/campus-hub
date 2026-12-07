import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { nativeLiveKit } from '@/lib/calls/native';

/**
 * Someone's camera in a live call (a LiveKit video track), on phones. The native view comes from
 * @livekit/react-native, which only a development or store build has; without it, nothing shows
 * (the call screen keeps the person's photo behind).
 */
export function LiveVideo({ track, mirror, style }: { track: unknown; mirror?: boolean; style?: StyleProp<ViewStyle> }) {
  const lk = nativeLiveKit();
  if (!lk || !track) return <View style={[StyleSheet.absoluteFill, style]} />;
  const { VideoView } = lk;
  return <VideoView videoTrack={track as never} objectFit="cover" mirror={mirror} style={StyleSheet.flatten([StyleSheet.absoluteFill, style]) ?? undefined} />;
}
