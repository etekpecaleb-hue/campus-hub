import { CameraView, useCameraPermissions, type CameraType } from 'expo-camera';
import { LinearGradient } from 'expo-linear-gradient';
import { useVideoPlayer, VideoView } from 'expo-video';
import { useEffect, useState, useSyncExternalStore, type ReactNode } from 'react';
import { Modal, PanResponder, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import Animated, { Easing, FadeIn, FadeOut, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { IncomingCallScreen } from '@/components/call/incoming-call';
import { LiveVideo } from '@/components/call/live-video';
import { chatTitle } from '@/components/chat/chat-list';
import { Icon, type IconName } from '@/components/ui/icon';
import { Octagon } from '@/components/ui/octagon';
import { Photo } from '@/components/ui/photo';
import { PulseDot } from '@/components/ui/pulse-dot';
import { Tap } from '@/components/ui/tap';
import { Text } from '@/components/ui/text';
import { toast } from '@/components/ui/toast';
import { feedFor, mutedOnJoin } from '@/data/call-feeds';
import { groupMembers, people } from '@/data/chat';
import { useLayout } from '@/hooks/use-layout';
import { isLive } from '@/lib/backend/config';
import { createMockSession, liveSession, MAX_TILES, statusLine, type CallPerson, type CallPhase } from '@/lib/calls';
import '@/lib/web-video';
import { useCall, type Call, type CallKind } from '@/store/calls';
import { useChats, type Chat } from '@/store/chats';
import { useProfile } from '@/store/profile';
import { useSettings } from '@/store/settings';
import { fonts, inkGlow, palette, radius } from '@/theme/tokens';

type Phase = CallPhase;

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
    personId: chat.personId,
    members: members?.length ? members : undefined,
    chatId: chat.id,
    willAnswer: chat.kind !== 'dm' || !!chat.online,
    // Live mode: a real call, for chats the server has (sample chats keep the prototype's call).
    ...(isLive && chat.serverId ? { live: { side: 'app' as const, chat: chat.serverId } } : {}),
  };
}

/** Shows the current call full screen. Mounted once, at the app root. */
export function CallHost() {
  const call = useCall((s) => s.call);
  const incoming = useCall((s) => s.incoming);
  if (!call && incoming) return <IncomingCallScreen incoming={incoming} />;
  if (!call) return null;
  return (
    <Modal visible animationType="fade" statusBarTranslucent onRequestClose={() => useCall.getState().end()}>
      <CallScreen call={call} />
    </Modal>
  );
}

const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

type CallProps = {
  call: Call;
  phase: Phase;
  status: string;
  muted: boolean;
  onMute: () => void;
  speaker: boolean;
  onSpeaker: () => void;
  camera: boolean;
  /** Your camera is on and allowed, so your picture shows. */
  cameraLive: boolean;
  onCamera: () => void;
  facing: CameraType;
  onFlip: () => void;
  /** Group calls: how many of the people rung have joined so far. */
  joined: number;
  /** A live call (lib/calls) rather than the prototype's. */
  live: boolean;
  group: boolean;
  /** Everyone rung besides you, and who of them is in the call. */
  members: string[];
  inCall: string[];
  /** The other person in a one-to-one call. */
  remoteId: string;
  who: (id: string) => Who;
  /** Live calls: their camera track (or yours, for 'me'). */
  videoOf: (id: string) => unknown;
  mutedOf: (id: string) => boolean;
  onVideo: () => void;
  onEnd: () => void;
  onRetry: () => void;
};

/** How a person shows in the call: name, photo, initials, and (live calls) where they are. */
type Who = { name: string; first: string; photo?: string; initials: string; state?: string };

const sampleWho = (id: string): Who => {
  const person = people[id];
  return { name: person?.name ?? 'Guest', first: person?.name.split(' ')[0] ?? 'Guest', photo: person?.avatar, initials: person?.initials ?? '?' };
};

const liveWho = (p: CallPerson | undefined): Who => {
  const name = p?.name ?? 'Someone';
  const state = !p ? undefined : p.here ? undefined : p.declined ? 'Declined' : p.left ? 'Left the call' : p.rang ? 'Ringing…' : 'Calling…';
  return { name, first: name, photo: p?.photo, initials: name.slice(0, 1).toUpperCase(), state };
};

function CallScreen({ call }: { call: Call }) {
  const end = useCall((s) => s.end);
  const start = useCall((s) => s.start);
  const logCall = useChats((s) => s.logCall);
  const saver = useSettings((s) => s.dataSaver);
  const live = isLive && !!call.live;
  const [muted, setMuted] = useState(false);
  const [speaker, setSpeaker] = useState(call.kind === 'video');
  // Data Saver starts video calls with your camera off.
  const [cameraChoice, setCamera] = useState(call.kind === 'video' && !saver);
  const [facing, setFacing] = useState<CameraType>('front');
  const [perm, requestPerm] = useCameraPermissions();
  // Calling → ringing → they pick up (or don't): the prototype's timeline in mock mode, the real call in live mode.
  const [session] = useState(() => (live ? liveSession(call, { speaker, camera: cameraChoice, facing }) : createMockSession(call)));
  const s = useSyncExternalStore(session.subscribe, session.getState, session.getState);
  const { phase, seconds, joined } = s;
  // A weak network turns video off until you turn it back on.
  const camera = cameraChoice && !s.audioOnly;
  const group = live ? call.members !== undefined || s.people.length > 1 : !!call.members?.length;
  const members = live ? s.people.map((p) => p.id) : (call.members ?? []);
  const inCall = live ? s.people.filter((p) => p.here).map((p) => p.id) : members.slice(0, joined);

  useEffect(() => () => session.dispose(), [session]);

  // A live call the others ended closes by itself.
  useEffect(() => {
    if (live && phase === 'ended') end();
  }, [live, phase, end]);

  // A video call that starts with the camera on asks for it once (the phone or the browser asks).
  useEffect(() => {
    if (call.kind !== 'video' || !camera || !perm || perm.granted || !perm.canAskAgain) return;
    requestPerm().then((p) => {
      if (!p.granted) {
        setCamera(false);
        session.setCamera(false);
      }
    });
  }, [call.kind, camera, perm, requestPerm, session]);

  useEffect(() => {
    if (s.audioOnly) toast('Weak signal — switched to sound only', '📶');
  }, [s.audioOnly]);

  const kind = call.kind === 'video' ? 'Video' : 'Voice';
  const onEnd = () => {
    // Live calls are logged by the server (with the real duration, or as missed).
    if (live) session.hangUp();
    else if (call.chatId) logCall(call.chatId, phase === 'connected' ? `${call.kind === 'video' ? '📹' : '📞'} ${kind} call · ${clock(seconds)}` : `📞 ${kind} call — no answer`);
    end();
  };
  const onCamera = async () => {
    if (!camera && !perm?.granted && !(await requestPerm()).granted) {
      toast('Allow the camera to turn your video on', '📷');
      return;
    }
    setCamera(!camera);
    session.setCamera(!camera);
  };

  const status = statusLine(s, { group, ringingCount: members.length, masked: call.masked, live, clock });

  const byId = new Map(s.people.map((p) => [p.id, p]));
  const props: CallProps = {
    call,
    phase,
    status,
    muted,
    onMute: () => {
      setMuted(!muted);
      session.setMuted(!muted);
    },
    speaker,
    onSpeaker: () => {
      setSpeaker(!speaker);
      session.setSpeaker(!speaker);
    },
    camera,
    cameraLive: camera && !!perm?.granted,
    onCamera,
    facing,
    onFlip: () => {
      const next = facing === 'front' ? 'back' : 'front';
      setFacing(next);
      session.setFacing(next);
    },
    joined,
    live,
    group,
    members,
    inCall,
    remoteId: live ? (s.people[0]?.id ?? 'guest') : (call.personId ?? 'guest'),
    who: live ? (id) => liveWho(byId.get(id)) : sampleWho,
    videoOf: (id) => (id === 'me' ? s.media?.local : s.media?.peers.get(id)?.video),
    mutedOf: (id) => (live ? (s.media?.peers.get(id)?.micOff ?? false) : mutedOnJoin.has(id)),
    // From a voice call to video, like WhatsApp: same call, camera on.
    onVideo: () => {
      start({ ...call, kind: 'video' });
      if (!camera) onCamera();
    },
    onEnd,
    onRetry: () => session.retry(),
  };
  return call.kind === 'video' ? <VideoCall {...props} /> : <VoiceCall {...props} />;
}

// ── Voice ───────────────────────────────────────────────────────────────────

function VoiceCall(p: CallProps) {
  const insets = useSafeAreaInsets();
  const group = p.group;
  return (
    <LinearGradient colors={inkGlow} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[styles.voice, { paddingTop: insets.top + 24, paddingBottom: Math.max(insets.bottom, 20) + 8 }]}>
      <View style={styles.voiceTop}>
        <Octagon photo={p.call.photo} initials={p.call.initials} size={group ? 110 : 148} ring={p.phase === 'connected' || p.phase === 'no-answer' ? 'none' : 'new'} />
        <Text style={styles.voiceName} numberOfLines={1}>
          {p.call.title}
        </Text>
        <View style={styles.inline}>
          {p.phase !== 'connected' && p.phase !== 'no-answer' && <PulseDot color={palette.volt} size={8} />}
          <Text variant="bodyStrong" style={{ color: 'rgba(255,255,255,0.85)' }}>
            {p.status}
          </Text>
        </View>
        {p.phase === 'connected' && (
          <Text variant="small" style={{ color: 'rgba(255,255,255,0.55)' }}>
            Voice uses about 0.5 MB a minute — fine on 3G
          </Text>
        )}
      </View>

      {group && (
        <View style={styles.voiceMembers}>
          {p.members.slice(0, 6).map((id) => {
            const person = p.who(id);
            const inCall = p.phase === 'connected' && p.inCall.includes(id);
            return (
              <Animated.View key={id} entering={FadeIn.duration(220)} style={[styles.voiceMember, !inCall && { opacity: 0.45 }]}>
                <Octagon photo={person.photo} initials={person.initials} size={58} />
                <Text variant="small" numberOfLines={1} style={{ color: '#fff', fontSize: 12 }}>
                  {p.live || people[id] ? person.first : 'Member'}
                </Text>
              </Animated.View>
            );
          })}
        </View>
      )}

      {p.phase === 'no-answer' ? (
        <View style={styles.voiceControls}>
          <RoundControl icon="refresh" label="Call again" onPress={p.onRetry} labelled />
          <RoundControl icon="close" label="Close" danger onPress={p.onEnd} labelled />
        </View>
      ) : (
        <View style={styles.voiceControls}>
          <RoundControl icon={p.muted ? 'mic-off' : 'mic'} label={p.muted ? 'Unmute' : 'Mute'} on={p.muted} onPress={p.onMute} labelled />
          <RoundControl icon={p.speaker ? 'volume-high' : 'volume-medium-outline'} label="Speaker" on={p.speaker} onPress={p.onSpeaker} labelled />
          {/* Live voice calls stay voice (their room pass carries sound only). */}
          {!p.call.masked && !p.live && <RoundControl icon="videocam-outline" label="Video" onPress={p.onVideo} labelled />}
          <RoundControl icon="call" label="End" danger onPress={p.onEnd} labelled />
        </View>
      )}
    </LinearGradient>
  );
}

// ── Video ───────────────────────────────────────────────────────────────────

/**
 * A video call like WhatsApp's on phones and Zoom's on a computer. One to one: their video fills the
 * screen and yours sits in a window you can drag to any corner (tap it to swap). Groups: everyone in
 * a grid, or the person talking large with the rest in a strip. On phones the controls fade after a
 * few seconds; tap the video to bring them back.
 */
function VideoCall(p: CallProps) {
  const insets = useSafeAreaInsets();
  const { isDesktop } = useLayout();
  const { width, height } = useWindowDimensions();
  const saver = useSettings((s) => s.dataSaver);
  const myPhoto = useProfile((s) => s.photo);
  const [swapped, setSwapped] = useState(false);
  const [chrome, setChrome] = useState(true);
  const [poke, setPoke] = useState(0);
  const [view, setView] = useState<'gallery' | 'speaker'>('gallery');
  const [panel, setPanel] = useState(false);
  const [turn, setTurn] = useState(0);
  const connected = p.phase === 'connected';
  const members = p.members;
  const group = p.group;
  const inCall = p.inCall;
  const talkers = inCall.filter((id) => !p.mutedOf(id));
  const active = talkers.length ? talkers[turn % talkers.length] : undefined;
  // Phones hide the controls in one-to-one calls after a few seconds; groups keep them.
  const autoHide = !isDesktop && connected && !group && !panel;
  const showChrome = !autoHide || chrome;

  useEffect(() => {
    if (!autoHide || !chrome) return;
    const timer = setTimeout(() => setChrome(false), 4000);
    return () => clearTimeout(timer);
  }, [autoHide, chrome, poke]);

  // The highlight follows whoever is talking.
  useEffect(() => {
    if (!connected || talkers.length < 2) return;
    const timer = setInterval(() => setTurn((n) => n + 1), 3500);
    return () => clearInterval(timer);
  }, [connected, talkers.length]);

  const nudge = () => setPoke((n) => n + 1);
  const press = (fn: () => void) => () => {
    fn();
    nudge();
  };

  // The stage: between the top bar and the toolbar on desktop (minus the people panel); on phones,
  // the whole screen for one to one, and the space between the chrome for groups.
  const sideW = isDesktop && panel ? 320 : 0;
  const stage = isDesktop
    ? { top: 64, left: 16, w: width - 32 - sideW, h: height - 64 - 100 }
    : group
      ? { top: insets.top + 60, left: 8, w: width - 16, h: height - insets.top - 60 - insets.bottom - 112 }
      : { top: 0, left: 0, w: width, h: height };

  const nameOf = (id: string) => (id === 'me' ? 'You' : p.who(id).first);
  const tile = (id: string, w: number, h: number, big = false) => (
    <Tile
      key={id}
      id={id}
      name={nameOf(id)}
      who={p.who(id)}
      width={w}
      height={h}
      active={group && connected && id === active}
      muted={id === 'me' ? p.muted : p.mutedOf(id)}
      cameraLive={p.cameraLive}
      facing={p.facing}
      live={p.live}
      video={p.live ? p.videoOf(id) : undefined}
      big={big}
    />
  );

  let content: ReactNode;
  if (!connected) {
    // Calling: your own camera behind their name, like WhatsApp; their photo if your camera is off.
    content = (
      <View style={StyleSheet.absoluteFill}>
        {p.cameraLive && p.live ? (
          <LiveVideo track={p.videoOf('me')} mirror={p.facing === 'front'} />
        ) : p.cameraLive ? (
          <CameraView style={StyleSheet.absoluteFill} facing={p.facing} />
        ) : p.call.photo ? (
          <Photo id={p.call.photo} requestWidth={Math.round(width / 2)} requestHeight={Math.round(height / 2)} style={StyleSheet.absoluteFill} fallbackGradient="dusk" />
        ) : null}
        <LinearGradient colors={['rgba(13,12,29,0.82)', 'rgba(13,12,29,0.55)', 'rgba(13,12,29,0.9)']} style={StyleSheet.absoluteFill} />
        <View style={[styles.ringing, { paddingTop: insets.top + (isDesktop ? 90 : 70) }]}>
          <Octagon photo={p.call.photo} initials={p.call.initials} size={isDesktop ? 132 : 112} ring={p.phase === 'no-answer' ? 'none' : 'new'} />
          <Text style={styles.ringName} numberOfLines={1}>
            {p.call.title}
          </Text>
          <View style={styles.inline}>
            {p.phase !== 'no-answer' && <PulseDot color={palette.volt} size={8} />}
            <Text style={styles.ringStatus}>
              {p.status}
              {p.phase !== 'no-answer' ? ' · video' : ''}
            </Text>
          </View>
        </View>
      </View>
    );
  } else if (!group) {
    const remote = p.remoteId;
    const pipW = isDesktop ? 240 : 104;
    const pipH = isDesktop ? 135 : 152;
    content = (
      <View style={[styles.stage, { top: stage.top, left: stage.left, width: stage.w, height: stage.h }, isDesktop && styles.stageDesk]}>
        {tile(swapped ? 'me' : remote, stage.w, stage.h, true)}
        <Pip
          width={pipW}
          height={pipH}
          area={{ w: stage.w, h: stage.h, top: isDesktop ? 12 : insets.top + 64, bottom: isDesktop ? 12 : insets.bottom + 116 }}
          onTap={() => setSwapped((s) => !s)}>
          {tile(swapped ? remote : 'me', pipW, pipH)}
        </Pip>
      </View>
    );
  } else if (view === 'gallery') {
    const ids = ['me', ...inCall];
    const cols = ids.length <= 1 ? 1 : isDesktop ? (ids.length <= 4 ? 2 : 3) : 2;
    const rows = Math.ceil(ids.length / cols);
    const gap = 8;
    const w = Math.floor((stage.w - gap * (cols - 1)) / cols);
    const h = Math.floor((stage.h - gap * (rows - 1)) / rows);
    content = (
      <View style={[styles.stage, styles.grid, { top: stage.top, left: stage.left, width: stage.w, height: stage.h, gap }]}>
        {ids.map((id) => tile(id, w, h))}
      </View>
    );
  } else {
    // Speaker view: whoever is talking, large; everyone else in a strip below.
    const main = active ?? inCall[0] ?? 'me';
    const strip = ['me', ...inCall].filter((id) => id !== main);
    const stripH = isDesktop ? 120 : 104;
    const stripW = Math.round(stripH * (isDesktop ? 16 / 9 : 3 / 4));
    content = (
      <View style={[styles.stage, { top: stage.top, left: stage.left, width: stage.w, height: stage.h, gap: 8 }]}>
        {tile(main, stage.w, stage.h - stripH - 8, true)}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }} style={{ height: stripH, flexGrow: 0 }}>
          {strip.map((id) => tile(id, stripW, stripH))}
        </ScrollView>
      </View>
    );
  }

  const buttons: { icon: IconName; label: string; on?: boolean; danger?: boolean; onPress: () => void; phoneOnly?: boolean }[] = [
    { icon: 'camera-reverse-outline', label: 'Flip', onPress: p.onFlip, phoneOnly: true },
    { icon: p.camera ? 'videocam' : 'videocam-off', label: p.camera ? 'Stop video' : 'Start video', on: !p.camera, onPress: p.onCamera },
    { icon: p.muted ? 'mic-off' : 'mic', label: p.muted ? 'Unmute' : 'Mute', on: p.muted, onPress: p.onMute },
    group
      ? { icon: 'people', label: 'People', on: panel, onPress: () => setPanel(!panel) }
      : { icon: p.speaker ? 'volume-high' : 'volume-medium-outline', label: 'Speaker', on: p.speaker, onPress: p.onSpeaker, phoneOnly: true },
    { icon: 'call', label: 'End', danger: true, onPress: p.onEnd },
  ];
  const shown = buttons.filter((b) => !(isDesktop && b.phoneOnly));

  return (
    <View style={styles.video}>
      {/* A tap on the video shows or hides the controls (phones, one to one). */}
      <Pressable
        style={StyleSheet.absoluteFill}
        disabled={!autoHide}
        onPress={() => {
          setChrome((c) => !c);
          nudge();
        }}
        accessibilityLabel={showChrome ? 'Hide call controls' : 'Show call controls'}>
        {content}
      </Pressable>

      {/* Top: who, how long, and the view switch for groups. */}
      {showChrome && (
        <Animated.View
          entering={FadeIn.duration(180)}
          exiting={FadeOut.duration(180)}
          style={[styles.topBar, isDesktop ? styles.topBarDesk : { paddingTop: insets.top + 8 }]}
          pointerEvents="box-none">
          {!isDesktop && connected && <LinearGradient pointerEvents="none" colors={['rgba(0,0,0,0.55)', 'transparent']} style={StyleSheet.absoluteFill} />}
          {connected && (
            <View style={{ flex: 1 }} pointerEvents="none">
              <Text style={styles.barName} numberOfLines={1}>
                {p.call.title}
              </Text>
              <Text style={styles.barStatus}>
                {p.status}
                {saver ? ' · Data Saver' : isDesktop ? ' · HD' : ''}
              </Text>
            </View>
          )}
          {group && connected && (
            <View style={styles.viewSwitch}>
              {(['gallery', 'speaker'] as const).map((v) => (
                <Tap
                  key={v}
                  onPress={press(() => setView(v))}
                  accessibilityRole="button"
                  aria-selected={view === v}
                  style={[styles.viewBtn, view === v && styles.viewOn]}>
                  <Icon name={v === 'gallery' ? 'grid-outline' : 'person-outline'} size={15} tint={view === v ? '#0D0C1D' : '#fff'} />
                  {isDesktop && <Text style={[styles.viewText, view === v && { color: '#0D0C1D' }]}>{v === 'gallery' ? 'Gallery' : 'Speaker'}</Text>}
                </Tap>
              ))}
            </View>
          )}
        </Animated.View>
      )}

      {panel && group && (
        <Animated.View entering={FadeIn.duration(200)} style={isDesktop ? styles.panelDesk : [styles.panelPhone, { bottom: insets.bottom + 112 }]}>
          <View style={styles.panelHead}>
            <Text style={styles.panelTitle}>People · {members.length + 1}</Text>
            <Tap onPress={() => setPanel(false)} hitSlop={8} accessibilityRole="button" accessibilityLabel="Close people">
              <Icon name="close" size={20} tint="#fff" />
            </Tap>
          </View>
          <ScrollView contentContainerStyle={{ gap: 4 }}>
            {['me', ...members].map((id, i) => {
              const here = id === 'me' || p.inCall.includes(id);
              const muted = id === 'me' ? p.muted : p.mutedOf(id);
              const camOn = id === 'me' ? p.cameraLive : p.live ? !!p.videoOf(id) : !!feedFor(id);
              const asked = i - 1 >= MAX_TILES;
              const person = p.who(id);
              return (
                <View key={id} style={styles.person}>
                  <Octagon photo={id === 'me' ? myPhoto : person.photo} initials={id === 'me' ? 'Me' : person.initials} size={34} />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.personName}>{id === 'me' ? 'You' : person.name}</Text>
                    <Text style={styles.personState}>
                      {here ? (muted ? 'Muted' : 'In the call') : p.live ? (person.state ?? 'Ringing…') : asked && p.joined >= MAX_TILES ? 'Didn’t pick up' : 'Ringing…'}
                    </Text>
                  </View>
                  {here && <Icon name={muted ? 'mic-off' : 'mic'} size={16} tint={muted ? palette.red : '#fff'} />}
                  {here && <Icon name={camOn ? 'videocam' : 'videocam-off'} size={16} tint={camOn ? '#fff' : 'rgba(255,255,255,0.45)'} />}
                </View>
              );
            })}
          </ScrollView>
        </Animated.View>
      )}

      {/* Controls: round buttons in a glass bar on phones; a labelled toolbar on desktop, like Zoom. */}
      {showChrome && (
        <Animated.View
          entering={FadeIn.duration(180)}
          exiting={FadeOut.duration(180)}
          style={isDesktop ? styles.toolbar : [styles.controlBar, { bottom: insets.bottom + 20 }]}
          pointerEvents="box-none">
          {p.phase === 'no-answer' ? (
            <>
              <RoundControl icon="refresh" label="Call again" onPress={p.onRetry} labelled={isDesktop} />
              <RoundControl icon="close" label="Close" danger onPress={p.onEnd} labelled={isDesktop} />
            </>
          ) : (
            shown.map((b) => <RoundControl key={b.label} icon={b.icon} label={b.label} on={b.on} danger={b.danger} onPress={press(b.onPress)} labelled={isDesktop} small={!isDesktop} />)
          )}
        </Animated.View>
      )}
    </View>
  );
}

/** One person in a video call: their camera, or their picture while it's off, with name and mic. */
function Tile({
  id,
  name,
  who,
  width,
  height,
  active,
  muted,
  cameraLive,
  facing,
  live,
  video,
  big,
}: {
  id: string;
  name: string;
  who: Who;
  width: number;
  height: number;
  active: boolean;
  muted: boolean;
  cameraLive: boolean;
  facing: CameraType;
  /** Live calls show real cameras (`video`); mock calls the stand-in feeds. */
  live: boolean;
  video?: unknown;
  big?: boolean;
}) {
  const myPhoto = useProfile((s) => s.photo);
  const self = id === 'me';
  const feed = self || live ? undefined : feedFor(id);
  const avatar = Math.max(44, Math.min(140, Math.min(width, height) * 0.36));
  return (
    <View style={[styles.tile, { width, height }, big && styles.tileBig, active && styles.tileActive]}>
      {live && video ? (
        <LiveVideo track={video} mirror={self && facing === 'front'} />
      ) : self && cameraLive && !live ? (
        <CameraView style={StyleSheet.absoluteFill} facing={facing} />
      ) : feed ? (
        <Feed uri={feed} />
      ) : (
        <View style={[StyleSheet.absoluteFill, styles.camOff]}>
          <LinearGradient colors={['#2A2440', '#0D0C1D']} style={StyleSheet.absoluteFill} />
          <Octagon photo={self ? myPhoto : who.photo} initials={self ? 'Me' : who.initials} size={avatar} />
        </View>
      )}
      <View style={styles.tileLabel} pointerEvents="none">
        {muted && <Icon name="mic-off" size={12} tint={palette.red} />}
        <Text style={styles.tileName} numberOfLines={1}>
          {name}
        </Text>
      </View>
    </View>
  );
}

/** Someone's camera in a mock call: a looping stand-in clip (live calls show the real one). */
function Feed({ uri }: { uri: string }) {
  const player = useVideoPlayer(uri, (p) => {
    p.loop = true;
    p.muted = true;
  });
  // Started once the view has mounted: on the web, play() before that finds no <video> and does nothing.
  useEffect(() => {
    player.play();
  }, [player]);
  return <VideoView player={player} style={styles.feed} contentFit="cover" nativeControls={false} playsInline />;
}

/** Your own picture in a one-to-one call: drag it to any corner; a tap swaps it with theirs. */
function Pip({ width, height, area, onTap, children }: { width: number; height: number; area: { w: number; h: number; top: number; bottom: number }; onTap: () => void; children: ReactNode }) {
  const margin = 12;
  const x = useSharedValue(area.w - width - margin);
  const y = useSharedValue(area.top);
  const box = useSharedValue({ ...area, width, height });
  const from = useSharedValue({ x: 0, y: 0 });
  useEffect(() => {
    box.set({ w: area.w, h: area.h, top: area.top, bottom: area.bottom, width, height });
  }, [area.w, area.h, area.top, area.bottom, width, height, box]);
  // Only shared values and the tap callback from the first render inside: the responder stays valid.
  const [drag] = useState(() =>
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onPanResponderGrant: () => from.set({ x: x.get(), y: y.get() }),
      onPanResponderMove: (_, g) => {
        x.set(from.get().x + g.dx);
        y.set(from.get().y + g.dy);
      },
      onPanResponderRelease: (_, g) => {
        if (Math.abs(g.dx) < 6 && Math.abs(g.dy) < 6) onTap();
        // Snap to the nearest corner.
        const b = box.get();
        const left = x.get() + b.width / 2 < b.w / 2;
        const top = y.get() + b.height / 2 < b.h / 2;
        const ease = { duration: 220, easing: Easing.out(Easing.quad) };
        x.set(withTiming(left ? margin : b.w - b.width - margin, ease));
        y.set(withTiming(top ? b.top : b.h - b.height - b.bottom, ease));
      },
    }),
  );
  const place = useAnimatedStyle(() => ({ transform: [{ translateX: x.value }, { translateY: y.value }] }));
  return (
    <Animated.View style={[styles.pip, { width, height }, place]} {...drag.panHandlers} accessibilityRole="button" accessibilityLabel="Your video — drag to move, tap to swap">
      {children}
    </Animated.View>
  );
}

function RoundControl({
  icon,
  label,
  onPress,
  on,
  danger,
  labelled,
  small,
}: {
  icon: IconName;
  label: string;
  onPress: () => void;
  on?: boolean;
  danger?: boolean;
  labelled?: boolean;
  small?: boolean;
}) {
  const size = small ? 50 : labelled ? 56 : 62;
  return (
    <View style={styles.control}>
      <Tap
        onPress={onPress}
        scaleTo={0.92}
        accessibilityRole="button"
        accessibilityLabel={label}
        style={[styles.controlBtn, { width: danger && small ? 62 : size, height: size, borderRadius: size / 2, backgroundColor: danger ? palette.red : on ? '#fff' : 'rgba(255,255,255,0.16)' }]}>
        {/* The hang-up handset points down. */}
        <View style={danger && icon === 'call' ? styles.hangUp : undefined}>
          <Icon name={icon} size={small ? 22 : 24} tint={danger ? '#fff' : on ? '#0D0C1D' : '#fff'} />
        </View>
      </Tap>
      {labelled && <Text style={styles.controlLabel}>{label}</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  inline: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  // Voice
  voice: { flex: 1, alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 24 },
  voiceTop: { alignItems: 'center', gap: 12, marginTop: 40 },
  voiceName: { color: '#fff', fontFamily: fonts.display, fontSize: 30, lineHeight: 36, textAlign: 'center' },
  voiceMembers: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 18, maxWidth: 340 },
  voiceMember: { alignItems: 'center', gap: 6, width: 72 },
  voiceControls: { flexDirection: 'row', justifyContent: 'center', gap: 18 },
  // Video
  video: { flex: 1, backgroundColor: '#0B0A12' },
  ringing: { alignItems: 'center', gap: 12, paddingHorizontal: 24 },
  ringName: { color: '#fff', fontFamily: fonts.display, fontSize: 28, lineHeight: 34, textAlign: 'center' },
  ringStatus: { color: 'rgba(255,255,255,0.85)', fontFamily: fonts.semibold, fontSize: 15 },
  stage: { position: 'absolute' },
  stageDesk: { borderRadius: radius.xl, overflow: 'hidden' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', alignContent: 'center', justifyContent: 'center' },
  tile: { borderRadius: radius.lg, overflow: 'hidden', backgroundColor: '#15131F', borderWidth: 2, borderColor: 'transparent' },
  tileBig: { borderRadius: 0, borderWidth: 0 },
  tileActive: { borderColor: palette.ember },
  camOff: { alignItems: 'center', justifyContent: 'center' },
  // A web <video> keeps its own size unless it's given one.
  feed: { position: 'absolute', top: 0, left: 0, width: '100%', height: '100%' },
  tileLabel: { position: 'absolute', left: 8, bottom: 8, flexDirection: 'row', alignItems: 'center', gap: 5, maxWidth: '80%', paddingHorizontal: 8, paddingVertical: 3, borderRadius: radius.pill, backgroundColor: 'rgba(0,0,0,0.45)' },
  tileName: { color: '#fff', fontFamily: fonts.semibold, fontSize: 12 },
  pip: { position: 'absolute', left: 0, top: 0, borderRadius: radius.lg, overflow: 'hidden', borderWidth: 1.5, borderColor: 'rgba(255,255,255,0.35)', backgroundColor: '#000' },
  topBar: { position: 'absolute', top: 0, left: 0, right: 0, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, paddingBottom: 16 },
  topBarDesk: { height: 64, paddingBottom: 0 },
  barName: { color: '#fff', fontFamily: fonts.bold, fontSize: 17 },
  barStatus: { color: 'rgba(255,255,255,0.75)', fontFamily: fonts.medium, fontSize: 13 },
  viewSwitch: { flexDirection: 'row', gap: 4, padding: 3, borderRadius: radius.pill, backgroundColor: 'rgba(255,255,255,0.14)' },
  viewBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingVertical: 6, borderRadius: radius.pill },
  viewOn: { backgroundColor: '#fff' },
  viewText: { color: '#fff', fontFamily: fonts.semibold, fontSize: 12 },
  controlBar: {
    position: 'absolute',
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: radius.pill,
    backgroundColor: 'rgba(20,18,30,0.72)',
  },
  toolbar: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 100, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 22, backgroundColor: 'rgba(0,0,0,0.35)' },
  control: { alignItems: 'center', gap: 6 },
  controlBtn: { alignItems: 'center', justifyContent: 'center' },
  controlLabel: { color: 'rgba(255,255,255,0.8)', fontFamily: fonts.medium, fontSize: 12 },
  hangUp: { transform: [{ rotate: '135deg' }] },
  panelDesk: { position: 'absolute', top: 64, right: 16, bottom: 100, width: 304, borderRadius: radius.xl, padding: 14, gap: 10, backgroundColor: 'rgba(28,26,40,0.96)' },
  panelPhone: { position: 'absolute', left: 8, right: 8, maxHeight: '55%', borderRadius: radius.xl, padding: 14, gap: 10, backgroundColor: 'rgba(28,26,40,0.97)' },
  panelHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  panelTitle: { color: '#fff', fontFamily: fonts.bold, fontSize: 16 },
  person: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 6 },
  personName: { color: '#fff', fontFamily: fonts.semibold, fontSize: 14 },
  personState: { color: 'rgba(255,255,255,0.6)', fontFamily: fonts.medium, fontSize: 12 },
});
