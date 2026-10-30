import { CameraView, useCameraPermissions, useMicrophonePermissions, type CameraType, type FlashMode } from 'expo-camera';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Modal, Platform, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button } from '@/components/ui/button';
import { Icon, type IconName } from '@/components/ui/icon';
import { Tap } from '@/components/ui/tap';
import { toast } from '@/components/ui/toast';
import { Text } from '@/components/ui/text';
import { placeById } from '@/data/campus';
import { events } from '@/data/events';
import { me } from '@/data/user';
import { useSettings } from '@/store/settings';
import { fonts, palette, radius } from '@/theme/tokens';

/** What the camera was opened for — it changes the title, the modes and the last button. */
export type CameraPurpose = 'post' | 'story' | 'chat' | 'scan';
export type Sticker = { id: string; label: string };
export type Capture = { uri: string; kind: 'photo' | 'video'; stickers: Sticker[]; caption: string; pages?: string[] };

const PURPOSE: Record<CameraPurpose, { title: string; done: string; icon: IconName; video: boolean }> = {
  post: { title: 'New post', done: 'Next', icon: 'arrow-forward', video: true },
  story: { title: 'Your story', done: 'Share to story', icon: 'sparkles', video: true },
  chat: { title: 'Send in a chat', done: 'Choose chat', icon: 'paper-plane', video: true },
  scan: { title: 'Scan notes', done: 'Save as PDF', icon: 'document-text', video: false },
};

/** Campus stickers: where you are, what you're studying, what's on. */
function campusStickers(purpose: CameraPurpose): Sticker[] {
  const list = [
    { id: 'place', label: `📍 ${placeById(me.hostelPlaceId).name}` },
    { id: 'course', label: `📚 #${me.nextClass.code.replace(/\s/g, '')}` },
    { id: 'event', label: `🎟️ ${events[0]?.title ?? 'Campus event'}` },
    { id: 'exam', label: '🔥 Exam szn' },
    { id: 'food', label: '🍛 Food run' },
    { id: 'rsu', label: '🎓 RSU' },
  ];
  return purpose === 'story' ? [...list, { id: 'poll', label: '📊 Poll: Yes / No' }] : list;
}

type Shot = { uri: string; kind: 'photo' | 'video' };

/**
 * The campus camera: one full-screen camera for posts, stories, chats and scanning notes.
 * Real camera on phones (expo-camera); on the web it uses the webcam, or the gallery picker when
 * there isn't one. Photos are compressed on the phone before they're used (lower in Data Saver).
 */
export function CampusCamera({ visible, purpose, onClose, onDone }: { visible: boolean; purpose: CameraPurpose; onClose: () => void; onDone: (capture: Capture) => void }) {
  if (!visible) return null;
  return (
    <Modal visible animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <CameraFlow purpose={purpose} onClose={onClose} onDone={onDone} />
    </Modal>
  );
}

function CameraFlow({ purpose, onClose, onDone }: { purpose: CameraPurpose; onClose: () => void; onDone: (capture: Capture) => void }) {
  const insets = useSafeAreaInsets();
  const saver = useSettings((s) => s.dataSaver);
  const [perm, requestPerm] = useCameraPermissions();
  const [mic, requestMic] = useMicrophonePermissions();
  const camera = useRef<CameraView>(null);
  const [facing, setFacing] = useState<CameraType>('back');
  const [flash, setFlash] = useState<FlashMode>('off');
  const [zoomed, setZoomed] = useState(false);
  const [video, setVideo] = useState(false);
  const [recording, setRecording] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [busy, setBusy] = useState(false);
  const [cameraError, setCameraError] = useState(false);
  const [shot, setShot] = useState<Shot>();
  const [pages, setPages] = useState<string[]>([]);
  const [reviewPages, setReviewPages] = useState(false);
  const [stickers, setStickers] = useState<Sticker[]>([]);
  const [caption, setCaption] = useState('');
  const quality = saver ? 0.4 : 0.6;
  const config = PURPOSE[purpose];

  useEffect(() => {
    if (!recording) return;
    const id = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(id);
  }, [recording]);

  const accept = (next: Shot) => {
    if (purpose === 'scan') {
      setPages((p) => [...p, next.uri]);
      toast(`Page ${pages.length + 1} scanned`, '📄');
    } else {
      setShot(next);
    }
  };

  const shoot = async () => {
    if (!camera.current || busy) return;
    setBusy(true);
    try {
      const pic = await camera.current.takePictureAsync({ quality });
      if (pic?.uri) accept({ uri: pic.uri, kind: 'photo' });
    } catch {
      toast('Couldn’t take the photo — try again', '📷');
    } finally {
      setBusy(false);
    }
  };

  const toggleRecording = async () => {
    if (!camera.current) return;
    if (recording) {
      camera.current.stopRecording();
      return;
    }
    if (!mic?.granted) {
      const res = await requestMic();
      if (!res.granted) {
        toast('Allow the microphone to record video', '🎙️');
        return;
      }
    }
    setSeconds(0);
    setRecording(true);
    camera.current
      .recordAsync({ maxDuration: 30 })
      .then((clip) => {
        if (clip?.uri) accept({ uri: clip.uri, kind: 'video' });
      })
      .catch(() => toast('Recording stopped', '🎬'))
      .finally(() => setRecording(false));
  };

  const pickFromGallery = async () => {
    const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: purpose === 'scan' || !config.video ? ['images'] : ['images', 'videos'], quality });
    const asset = res.canceled ? undefined : res.assets[0];
    if (asset) accept({ uri: asset.uri, kind: asset.type === 'video' ? 'video' : 'photo' });
  };

  const finish = () => {
    if (purpose === 'scan') {
      if (!pages.length) return;
      onDone({ uri: pages[0], kind: 'photo', stickers: [], caption, pages });
      return;
    }
    if (!shot) return;
    onDone({ ...shot, stickers, caption: caption.trim() });
  };

  const toggleSticker = (s: Sticker) => setStickers((list) => (list.some((x) => x.id === s.id) ? list.filter((x) => x.id !== s.id) : [...list, s]));

  // Edit: the photo with stickers and a caption, before it's posted or sent.
  if (shot) {
    return (
      <View style={styles.root}>
        {shot.kind === 'photo' ? (
          <Image source={{ uri: shot.uri }} style={StyleSheet.absoluteFill} contentFit="cover" />
        ) : (
          <View style={[StyleSheet.absoluteFill, styles.center, { backgroundColor: '#1B1424' }]}>
            <Icon name="videocam" size={48} tint="rgba(255,255,255,0.8)" />
            <Text variant="bodyStrong" style={{ color: '#fff' }}>
              Video clip ready
            </Text>
          </View>
        )}
        <View style={[styles.stickerStack, { top: insets.top + 70 }]}>
          {stickers.map((s) => (
            <Tap key={s.id} onPress={() => toggleSticker(s)} style={styles.placed} accessibilityLabel={`Remove ${s.label}`}>
              <Text variant="bodyStrong" style={{ color: '#0D0C1D' }}>
                {s.label}
              </Text>
            </Tap>
          ))}
        </View>
        <View style={[styles.topBar, { paddingTop: insets.top + 10 }]}>
          <RoundButton icon="arrow-back" label="Retake" onPress={() => setShot(undefined)} />
          <Text variant="title" style={{ color: '#fff' }}>
            {config.title}
          </Text>
          <RoundButton icon="close" label="Close camera" onPress={onClose} />
        </View>
        <View style={[styles.editPanel, { paddingBottom: Math.max(insets.bottom, 16) + 6 }]}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
            {campusStickers(purpose).map((s) => {
              const on = stickers.some((x) => x.id === s.id);
              return (
                <Tap key={s.id} onPress={() => toggleSticker(s)} style={[styles.stickerChip, on && { backgroundColor: '#fff' }]}>
                  <Text variant="smallStrong" style={{ color: on ? '#0D0C1D' : '#fff' }}>
                    {s.label}
                  </Text>
                </Tap>
              );
            })}
          </ScrollView>
          <View style={styles.captionRow}>
            <TextInput
              value={caption}
              onChangeText={setCaption}
              placeholder={purpose === 'chat' ? 'Add a message…' : 'Add a caption…'}
              placeholderTextColor="rgba(255,255,255,0.55)"
              style={styles.caption}
            />
            <Button title={config.done} icon={config.icon} variant="brand" onPress={finish} />
          </View>
        </View>
      </View>
    );
  }

  // Scanned pages, before they're saved as one PDF.
  if (purpose === 'scan' && reviewPages) {
    return (
      <View style={[styles.root, { backgroundColor: '#0D0C1D', paddingTop: insets.top + 10 }]}>
        <View style={[styles.topBar, { position: 'relative', paddingTop: 0 }]}>
          <RoundButton icon="arrow-back" label="Scan more pages" onPress={() => setReviewPages(false)} />
          <Text variant="title" style={{ color: '#fff' }}>
            {pages.length} page{pages.length === 1 ? '' : 's'}
          </Text>
          <RoundButton icon="close" label="Close camera" onPress={onClose} />
        </View>
        <ScrollView contentContainerStyle={styles.pageGrid}>
          {pages.map((p, i) => (
            <View key={p} style={styles.page}>
              <Image source={{ uri: p }} style={StyleSheet.absoluteFill} contentFit="cover" />
              <View style={styles.pageBadge}>
                <Text variant="caption" style={{ color: '#fff', fontSize: 10 }}>
                  Page {i + 1} · enhanced
                </Text>
              </View>
            </View>
          ))}
        </ScrollView>
        <View style={[styles.captionRow, { paddingHorizontal: 16, paddingBottom: Math.max(insets.bottom, 16) + 6 }]}>
          <TextInput value={caption} onChangeText={setCaption} placeholder="Name it, e.g. CSC 305 handout" placeholderTextColor="rgba(255,255,255,0.55)" style={styles.caption} />
          <Button title={config.done} icon={config.icon} variant="brand" onPress={finish} />
        </View>
      </View>
    );
  }

  const noCamera = cameraError || (perm && !perm.granted && !perm.canAskAgain);
  const needsPermission = !noCamera && (!perm || !perm.granted);

  return (
    <View style={styles.root}>
      {!needsPermission && !noCamera && (
        <CameraView
          ref={camera}
          style={StyleSheet.absoluteFill}
          facing={facing}
          flash={flash}
          zoom={zoomed ? 0.25 : 0}
          mode={video ? 'video' : 'picture'}
          animateShutter={false}
          onMountError={() => setCameraError(true)}
        />
      )}
      {(needsPermission || noCamera) && (
        <View style={[StyleSheet.absoluteFill, styles.center, { padding: 32, gap: 12, backgroundColor: '#0D0C1D' }]}>
          <Icon name="camera" size={44} tint="rgba(255,255,255,0.85)" />
          <Text variant="h3" center style={{ color: '#fff' }}>
            {noCamera ? 'No camera here' : 'Campus Hub needs your camera'}
          </Text>
          <Text center style={{ color: 'rgba(255,255,255,0.7)' }}>
            {noCamera ? 'Pick a photo from your device instead.' : 'To take photos and videos for posts, stories and chats, scan notes, and scan delivery seals.'}
          </Text>
          {needsPermission && <Button title="Allow camera" icon="camera" variant="brand" onPress={requestPerm} />}
          <Button title="Choose from gallery" icon="images" variant="secondary" onPress={pickFromGallery} />
        </View>
      )}

      {purpose === 'scan' && !needsPermission && !noCamera && (
        <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.center]}>
          <View style={styles.docFrame} />
          <Text variant="smallStrong" style={styles.scanHint}>
            Fit the page inside the frame
          </Text>
        </View>
      )}

      <View style={[styles.topBar, { paddingTop: insets.top + 10 }]}>
        <RoundButton icon="close" label="Close camera" onPress={onClose} />
        <Text variant="title" style={{ color: '#fff' }}>
          {recording ? `● ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}` : config.title}
        </Text>
        <RoundButton
          icon={flash === 'on' ? 'flash' : flash === 'auto' ? 'flash-outline' : 'flash-off'}
          label={`Flash ${flash}`}
          onPress={() => setFlash(flash === 'off' ? 'on' : flash === 'on' ? 'auto' : 'off')}
        />
      </View>

      <View style={[styles.bottom, { paddingBottom: Math.max(insets.bottom, 16) + 8 }]}>
        <View style={styles.modes}>
          {config.video && Platform.OS !== 'web' && (
            <>
              <Tap onPress={() => !recording && setVideo(false)}>
                <Text variant="smallStrong" style={[styles.mode, !video && styles.modeOn]}>
                  PHOTO
                </Text>
              </Tap>
              <Tap onPress={() => !recording && setVideo(true)}>
                <Text variant="smallStrong" style={[styles.mode, video && styles.modeOn]}>
                  VIDEO
                </Text>
              </Tap>
            </>
          )}
          <Tap onPress={() => setZoomed(!zoomed)} style={styles.zoom}>
            <Text variant="smallStrong" style={{ color: '#fff', fontSize: 12 }}>
              {zoomed ? '2×' : '1×'}
            </Text>
          </Tap>
        </View>
        <View style={styles.controls}>
          <RoundButton icon="images" label="Choose from gallery" onPress={pickFromGallery} large />
          <Tap
            onPress={video ? toggleRecording : shoot}
            disabled={needsPermission || !!noCamera}
            accessibilityRole="button"
            accessibilityLabel={video ? (recording ? 'Stop recording' : 'Start recording') : 'Take photo'}
            style={styles.shutter}>
            {busy ? (
              <ActivityIndicator color="#fff" />
            ) : (
              <View style={[styles.shutterInner, video && { backgroundColor: palette.red }, recording && styles.recordingInner]} />
            )}
          </Tap>
          {purpose === 'scan' && pages.length > 0 ? (
            <Tap onPress={() => setReviewPages(true)} style={styles.pagesDone} accessibilityLabel={`Review ${pages.length} pages`}>
              <Text style={{ fontFamily: fonts.extrabold, color: '#0D0C1D' }}>{pages.length}</Text>
              <Icon name="checkmark" size={16} tint="#0D0C1D" />
            </Tap>
          ) : (
            <RoundButton icon="camera-reverse" label="Flip camera" onPress={() => setFacing(facing === 'back' ? 'front' : 'back')} large />
          )}
        </View>
      </View>
    </View>
  );
}

function RoundButton({ icon, label, onPress, large }: { icon: IconName; label: string; onPress: () => void; large?: boolean }) {
  return (
    <Tap onPress={onPress} accessibilityRole="button" accessibilityLabel={label} style={[styles.round, large && { width: 52, height: 52, borderRadius: 26 }]}>
      <Icon name={icon} size={large ? 24 : 20} tint="#fff" />
    </Tap>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#000' },
  center: { alignItems: 'center', justifyContent: 'center' },
  topBar: { position: 'absolute', top: 0, left: 0, right: 0, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16 },
  round: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.16)' },
  bottom: { position: 'absolute', left: 0, right: 0, bottom: 0, gap: 16, paddingTop: 12, backgroundColor: 'rgba(0,0,0,0.25)' },
  modes: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 18 },
  mode: { color: 'rgba(255,255,255,0.6)', letterSpacing: 1, fontSize: 12 },
  modeOn: { color: palette.volt },
  zoom: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.16)' },
  controls: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-around', paddingHorizontal: 24 },
  shutter: { width: 78, height: 78, borderRadius: 39, borderWidth: 4, borderColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  shutterInner: { width: 62, height: 62, borderRadius: 31, backgroundColor: '#fff' },
  recordingInner: { width: 30, height: 30, borderRadius: 8 },
  pagesDone: { width: 52, height: 52, borderRadius: 26, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 2, backgroundColor: palette.volt },
  docFrame: { width: '78%', aspectRatio: 0.72, borderRadius: 16, borderWidth: 3, borderColor: palette.volt },
  scanHint: { color: '#fff', marginTop: 14, backgroundColor: 'rgba(0,0,0,0.45)', paddingHorizontal: 12, paddingVertical: 6, borderRadius: radius.pill, overflow: 'hidden' },
  stickerStack: { position: 'absolute', left: 16, gap: 8, alignItems: 'flex-start' },
  placed: { backgroundColor: '#fff', paddingHorizontal: 12, paddingVertical: 7, borderRadius: radius.pill },
  editPanel: { position: 'absolute', left: 0, right: 0, bottom: 0, gap: 12, paddingTop: 14, paddingHorizontal: 16, backgroundColor: 'rgba(0,0,0,0.45)' },
  stickerChip: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: radius.pill, backgroundColor: 'rgba(255,255,255,0.16)' },
  captionRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  caption: { flex: 1, height: 46, borderRadius: radius.pill, paddingHorizontal: 16, color: '#fff', backgroundColor: 'rgba(255,255,255,0.14)', fontFamily: fonts.medium, fontSize: 15, outlineWidth: 0 },
  pageGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, padding: 16 },
  page: { width: '47%', aspectRatio: 0.72, borderRadius: 14, overflow: 'hidden', backgroundColor: '#fff' },
  pageBadge: { position: 'absolute', left: 8, bottom: 8, backgroundColor: 'rgba(0,0,0,0.6)', paddingHorizontal: 8, paddingVertical: 3, borderRadius: radius.pill },
});
