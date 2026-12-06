import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { BookCover } from '@/components/library/book-cover';
import { Icon } from '@/components/ui/icon';
import { Tap } from '@/components/ui/tap';
import { Text } from '@/components/ui/text';
import type { LibraryDoc } from '@/data/library';
import { compact } from '@/lib/format';
import { useLibrary } from '@/store/library';
import { useTheme } from '@/theme/use-theme';

export function BookTile({ doc, width = 140 }: { doc: LibraryDoc; width?: number }) {
  const t = useTheme();
  const offline = useLibrary((s) => s.downloaded[doc.id]);
  return (
    <Tap hoverLift scaleTo={0.97} onPress={() => router.push(`/library/${doc.id}`)} style={{ width, gap: 8 }} accessibilityLabel={doc.title}>
      <View>
        <BookCover doc={doc} width={width} />
        {offline && (
          <View style={[styles.offline, { backgroundColor: t.surface }]}>
            <Icon name="cloud-done" size={12} color="success" />
          </View>
        )}
      </View>
      <Text variant="smallStrong" numberOfLines={2}>
        {doc.title}
      </Text>
      <View style={styles.meta}>
        {/* Live documents have no ratings yet (0): show downloads alone. */}
        {doc.rating > 0 && <Icon name="star" size={11} tint={t.warning} />}
        <Text variant="small" color="textMuted" style={{ fontSize: 12 }}>
          {doc.rating > 0 ? `${doc.rating} · ` : ''}
          {compact(doc.downloads)} downloads
        </Text>
      </View>
    </Tap>
  );
}

const styles = StyleSheet.create({
  offline: { position: 'absolute', top: 8, right: 8, width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  meta: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: -4 },
});
