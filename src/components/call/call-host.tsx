import { CameraView, useCameraPermissions } from 'expo-camera';
import { LinearGradient } from 'expo-linear-gradient';
import { useEffect, useState } from 'react';
import { Modal, Platform, StyleSheet, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Avatar } from '@/components/ui/avatar';
import { Icon, type IconName } from '@/components/ui/icon';
import { PulseDot } from '@/components/ui/pulse-dot';
import { Tap } from '@/components/ui/tap';
import { Text } from '@/components/ui/text';
import { chatTitle } from '@/components/chat/chat-list';
import { groupMembers, people } from '@/data/chat';
import { useCall, type Call, type CallKind } from '@/store/calls';
import { useChats, type Chat } from '@/store/chats';
import { useSettings } from '@/store/settings';
import { fonts, inkGlow, palette } from '@/theme/tokens';

type Phase = 'calling' | 'ringing' | 'connected' | 'no-answer';

/** A call to a chat: the person in a DM (they pick up if online), or everyone in a group. */
export function callFor(chat: Chat, kind: CallKind): Call {
  const person = chat.personId ? people[chat.personId] : undefined;
  const listed = useChats.getState().members[chat.id] ?? groupMembers[chat.id] ?? [];
  const members = chat.kind === 'dm' ? undefined : listed.map((m) => m.personId).filter((id) => id !== 'me');
  return {
    kind,
    title: chatTitle(chat),
    photo: chat.photo ?? person?.avatar,
    initials: person?.initials ?? chat.emoji ?? '👥',
    members: members?.length ? members : undefined,
    chatId: chat.id,
    willAnswer: chat.kind !== 'dm' || !!chat.online,
  };
}

/** Shows the current call full screen. Mounted once, at the app root. */
export function CallHost() {
  const call = useCall((s) => s.call);
  if (!call) return null;
  return (
    <Modal visible animationType="fade" statusBarTranslucent onRequestClose={() => useCall.getState().end()}>
      <CallScreen call={call} />
    </Modal>
  );
}

const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

function CallScreen({ call }: { call: Call }) {
  const insets = useSafeAreaInsets();
  const end = useCall((s) => s.end);
  const logCall = useChats((s) => s.logCall);
  const saver = useSettings((s) => s.dataSaver);
  const [attempt, setAttempt] = useState(0);
  const [phase, setPhase] = useState<Phase>('calling');
  const [seconds, setSeconds] = useState(0);
  const [muted, setMuted] = useState(false);
  const [speaker, setSpeaker] = useState(call.kind === 'video');
  // Data Saver starts video calls with your camera off.
  const [camera, setCamera] = useState(call.kind === 'video' && !saver);
  const [perm, requestPerm] = useCameraPermissions();
  const group = !!call.members?.length;

  // Calling → ringing → they pick up (or don't).
  useEffect(() => {
    const ring = setTimeout(() => setPhase('ringing'), 1200);
    const outcome = setTimeout(() => setPhase(call.willAnswer ? 'connected' : 'no-answer'), call.willAnswer ? 4200 : 9000);
    return () => {
      clearTimeout(ring);
      clearTimeout(outcome);
    };
  }, [call.willAnswer, attempt]);

  useEffect(() => {
    if (phase !== 'connected') return;
    const tick = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(tick);
  }, [phase]);

  const kind = call.kind === 'video' ? 'Video' : 'Voice';
  const hangUp = () => {
    if (call.chatId) logCall(call.chatId, phase === 'connected' ? `${call.kind === 'video' ? '📹' : '📞'} ${kind} call · ${clock(seconds)}` : `📞 ${kind} call — no answer`);
    end();
  };
  const toggleCamera = async () => {
    if (!camera && !perm?.granted && !(await requestPerm()).granted) return;
    setCamera(!camera);
  };

  const status =
    phase === 'connected'
      ? group
        ? `${clock(seconds)} · ${Math.min(3, call.members!.length)} joined`
        : clock(seconds)
      : phase === 'no-answer'
        ? 'No answer'
        : phase === 'ringing'
          ? group
            ? `Ringing ${call.members!.length} people…`
            : 'Ringing…'
          : call.masked
            ? 'Calling through a masked number…'
            : 'Calling…';

  return (
    <LinearGradient colors={inkGlow} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[styles.root, { paddingTop: insets.top + 24, paddingBottom: Math.max(insets.bottom, 20) + 8 }]}>
      <View style={styles.top}>
        <Avatar photo={call.photo} initials={call.initials} size={group ? 96 : 132} gradient="flame" />
        <Text style={styles.name} numberOfLines={1}>
          {call.title}
        </Text>
        <View style={styles.status}>
          {phase !== 'connected' && phase !== 'no-answer' && <PulseDot color={palette.volt} size={8} />}
          <Text variant="bodyStrong" style={{ color: 'rgba(255,255,255,0.85)' }}>
            {status}
          </Text>
        </View>
        {phase === 'connected' && (
          <Text variant="small" style={{ color: 'rgba(255,255,255,0.55)' }}>
            {call.kind === 'video' && camera ? 'Video uses about 5 MB a minute' : 'Voice uses about 0.5 MB a minute — fine on 3G'}
          </Text>
        )}
      </View>

      {group && (
        <View style={styles.members}>
          {call.members!.slice(0, 6).map((id, i) => {
            const p = people[id];
            const joined = phase === 'connected' && i < 3;
            return (
              <Animated.View key={id} entering={FadeIn.duration(220)} style={[styles.member, !joined && { opacity: 0.45 }]}>
                <Avatar photo={p?.avatar} initials={p?.initials ?? '?'} size={54} gradient="flame" />
                <Text variant="small" numberOfLines={1} style={{ color: '#fff', fontSize: 12 }}>
                  {p?.name.split(' ')[0] ?? 'Member'}
                </Text>
              </Animated.View>
            );
          })}
        </View>
      )}

      {call.kind === 'video' && camera && perm?.granted && Platform.OS !== 'web' && (
        <View style={[styles.self, { top: insets.top + 16 }]}>
          <CameraView style={StyleSheet.absoluteFill} facing="front" />
        </View>
      )}

      {phase === 'no-answer' ? (
        <View style={styles.controls}>
          <Control icon="refresh" label="Call again" onPress={() => {
            setPhase('calling');
            setAttempt((a) => a + 1);
          }} />
          <Control icon="close" label="Close" danger onPress={hangUp} />
        </View>
      ) : (
        <View style={styles.controls}>
          <Control icon={muted ? 'mic-off' : 'mic'} label={muted ? 'Unmute' : 'Mute'} on={muted} onPress={() => setMuted(!muted)} />
          <Control icon={speaker ? 'volume-high' : 'volume-medium-outline'} label="Speaker" on={speaker} onPress={() => setSpeaker(!speaker)} />
          <Control icon={camera ? 'videocam' : 'videocam-off-outline'} label={camera ? 'Camera on' : 'Camera off'} on={camera} onPress={toggleCamera} />
          <Control icon="call" label="End" danger onPress={hangUp} />
        </View>
      )}
    </LinearGradient>
  );
}

function Control({ icon, label, onPress, on, danger }: { icon: IconName; label: string; onPress: () => void; on?: boolean; danger?: boolean }) {
  return (
    <View style={styles.control}>
      <Tap
        onPress={onPress}
        scaleTo={0.92}
        accessibilityRole="button"
        accessibilityLabel={label}
        style={[styles.controlBtn, { backgroundColor: danger ? palette.red : on ? '#fff' : 'rgba(255,255,255,0.16)' }]}>
        <Icon name={icon} size={26} tint={danger ? '#fff' : on ? '#0D0C1D' : '#fff'} />
      </Tap>
      <Text variant="small" style={{ color: 'rgba(255,255,255,0.75)', fontSize: 12 }}>
        {label}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 24 },
  top: { alignItems: 'center', gap: 12, marginTop: 40 },
  name: { color: '#fff', fontFamily: fonts.display, fontSize: 30, lineHeight: 36, textAlign: 'center' },
  status: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  members: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 18, maxWidth: 320 },
  member: { alignItems: 'center', gap: 6, width: 72 },
  self: { position: 'absolute', right: 16, width: 110, height: 150, borderRadius: 18, overflow: 'hidden', backgroundColor: '#000' },
  controls: { flexDirection: 'row', justifyContent: 'center', gap: 22 },
  control: { alignItems: 'center', gap: 8 },
  controlBtn: { width: 64, height: 64, borderRadius: 32, alignItems: 'center', justifyContent: 'center' },
});
