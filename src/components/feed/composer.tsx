import { router, type Href } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, TextInput, View } from 'react-native';

import { CampusCamera, type Capture } from '@/components/camera/campus-camera';
import { Avatar } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Icon, type IconName } from '@/components/ui/icon';
import { Photo } from '@/components/ui/photo';
import { Tap } from '@/components/ui/tap';
import { toast } from '@/components/ui/toast';
import { Text } from '@/components/ui/text';
import { isLive } from '@/lib/backend';
import { media, uploadError, uploadLabel, useUpload } from '@/lib/media';
import { initialsOf, useProfile } from '@/store/profile';
import { useSettings } from '@/store/settings';
import { fonts, radius } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

const QUICK: { icon: IconName; label: string; hint?: string; href?: Href }[] = [
  { icon: 'camera', label: 'Photo' },
  { icon: 'stats-chart', label: 'Poll', hint: 'Polls land with the full composer' },
  { icon: 'calendar', label: 'Event', href: '/events' },
  { icon: 'pricetag', label: 'Sell', href: '/sell' },
];

/** `onPost` may answer `false` (or a promise of it) when the post didn't go through: the text stays. */
export function Composer({ onPost }: { onPost: (text: string, photo?: Capture) => void | boolean | Promise<boolean | void> }) {
  const t = useTheme();
  const [text, setText] = useState('');
  const myPhoto = useProfile((s) => s.photo);
  const firstName = useProfile((s) => s.firstName);
  const initials = useProfile((s) => initialsOf(s.firstName, s.lastName));
  const [camera, setCamera] = useState(false);
  const [photo, setPhoto] = useState<Capture>();
  const saver = useSettings((s) => s.dataSaver);
  const { upload, progress, uploading } = useUpload();
  const [sending, setSending] = useState(false);

  const post = async () => {
    const value = text.trim();
    if (!value && !photo) return;
    // Live: a video post is a published Trends clip, so videos go up through Trends.
    if (isLive && photo?.kind === 'video') {
      toast('Share videos on Trends — they reach the feed from there', '🎬');
      return;
    }
    let attached = photo;
    // Live: the photo goes to the campus's private post photos first; the post keeps its media ref.
    if (media.live && photo?.kind === 'photo') {
      try {
        attached = { ...photo, uri: (await upload('post', { uri: photo.uri }, { saver })).ref };
      } catch (e) {
        toast(uploadError(e), '⚠️');
        return;
      }
    }
    let ok = onPost(value, attached);
    if (ok instanceof Promise) {
      setSending(true);
      ok = await ok.finally(() => setSending(false));
    }
    if (ok === false) return;
    setText('');
    setPhoto(undefined);
  };

  return (
    <View style={[styles.card, { backgroundColor: t.surface, borderColor: t.border }]}>
      <View style={styles.row}>
        <Avatar photo={myPhoto} initials={initials} size={44} />
        <TextInput
          value={text}
          onChangeText={setText}
          multiline
          placeholder={`What’s happening on campus, ${firstName}?`}
          placeholderTextColor={t.textFaint}
          style={[styles.input, { color: t.text }]}
        />
      </View>
      <View style={styles.row}>
        {QUICK.map((q) => (
          <Tap
            key={q.label}
            onPress={() => (q.label === 'Photo' ? setCamera(true) : q.href ? router.push(q.href) : toast(q.hint ?? q.label, '✨'))}
            style={[styles.quick, { backgroundColor: t.primarySoft }]}
            accessibilityLabel={q.label}>
            <Icon name={q.icon} size={16} color="primary" />
            <Text variant="smallStrong" color="primary" style={{ fontSize: 12 }}>
              {q.label}
            </Text>
          </Tap>
        ))}
        <View style={{ flex: 1 }} />
        <Button title={uploadLabel(progress, 'Post')} variant="brand" size="sm" disabled={(!text.trim() && !photo) || uploading || sending} onPress={post} />
      </View>
      {photo && (
        <View style={styles.attached}>
          <Photo id={photo.uri} requestWidth={120} requestHeight={120} width={64} height={64} radius={14} fallbackGradient="ember" />
          <Text variant="small" color="textMuted" style={{ flex: 1 }}>
            {photo.kind === 'video' ? 'Video' : 'Photo'} attached{photo.stickers.length ? ` · ${photo.stickers.map((s) => s.label).join('  ')}` : ''}
          </Text>
          <Tap onPress={() => setPhoto(undefined)} accessibilityLabel="Remove photo" hitSlop={8}>
            <Icon name="close-circle" size={20} color="textFaint" />
          </Tap>
        </View>
      )}
      <CampusCamera
        visible={camera}
        purpose="post"
        onClose={() => setCamera(false)}
        onDone={(capture) => {
          setCamera(false);
          setPhoto(capture);
          if (capture.caption && !text.trim()) setText(capture.caption);
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: radius.xxl, borderWidth: StyleSheet.hairlineWidth, padding: 16, gap: 12 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  input: { flex: 1, minHeight: 44, fontFamily: fonts.medium, fontSize: 16, paddingTop: 11, outlineWidth: 0 },
  quick: { flexDirection: 'row', alignItems: 'center', gap: 5, height: 32, paddingHorizontal: 10, borderRadius: radius.pill },
  attached: { flexDirection: 'row', alignItems: 'center', gap: 12 },
});
