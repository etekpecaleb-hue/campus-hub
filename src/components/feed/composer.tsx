import { router, type Href } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, TextInput, View } from 'react-native';

import { Avatar } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Icon, type IconName } from '@/components/ui/icon';
import { Tap } from '@/components/ui/tap';
import { toast } from '@/components/ui/toast';
import { Text } from '@/components/ui/text';
import { photos } from '@/data/photos';
import { me } from '@/data/user';
import { fonts, radius } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

const QUICK: { icon: IconName; label: string; hint?: string; href?: Href }[] = [
  { icon: 'image', label: 'Photo', hint: 'Photos are compressed on your phone before upload' },
  { icon: 'stats-chart', label: 'Poll', hint: 'Polls land with the full composer' },
  { icon: 'calendar', label: 'Event', href: '/events' },
  { icon: 'pricetag', label: 'Sell', href: '/sell' },
];

export function Composer({ onPost }: { onPost: (text: string) => void }) {
  const t = useTheme();
  const [text, setText] = useState('');

  const post = () => {
    const value = text.trim();
    if (!value) return;
    onPost(value);
    setText('');
  };

  return (
    <View style={[styles.card, { backgroundColor: t.surface, borderColor: t.border }]}>
      <View style={styles.row}>
        <Avatar photo={photos.tobi} initials={me.initials} size={44} />
        <TextInput
          value={text}
          onChangeText={setText}
          multiline
          placeholder={`What’s happening on campus, ${me.firstName}?`}
          placeholderTextColor={t.textFaint}
          style={[styles.input, { color: t.text }]}
        />
      </View>
      <View style={styles.row}>
        {QUICK.map((q) => (
          <Tap
            key={q.label}
            onPress={() => (q.href ? router.push(q.href) : toast(q.hint ?? q.label, '✨'))}
            style={[styles.quick, { backgroundColor: t.primarySoft }]}
            accessibilityLabel={q.label}>
            <Icon name={q.icon} size={16} color="primary" />
            <Text variant="smallStrong" color="primary" style={{ fontSize: 12 }}>
              {q.label}
            </Text>
          </Tap>
        ))}
        <View style={{ flex: 1 }} />
        <Button title="Post" variant="brand" size="sm" disabled={!text.trim()} onPress={post} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: radius.xxl, borderWidth: StyleSheet.hairlineWidth, padding: 16, gap: 12 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  input: { flex: 1, minHeight: 44, fontFamily: fonts.medium, fontSize: 16, paddingTop: 11, outlineWidth: 0 },
  quick: { flexDirection: 'row', alignItems: 'center', gap: 5, height: 32, paddingHorizontal: 10, borderRadius: radius.pill },
});
