import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { BookCover } from '@/components/library/book-cover';
import { Icon } from '@/components/ui/icon';
import { Sheet } from '@/components/ui/sheet';
import { Tap } from '@/components/ui/tap';
import { Text } from '@/components/ui/text';
import { toast } from '@/components/ui/toast';
import { docs } from '@/data/library';
import { useLibrary } from '@/store/library';
import { radius } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

/** Everything saved on this phone for reading without data: progress, space used, remove (with Undo). */
export function DownloadsSheet({ onClose }: { onClose: () => void }) {
  const t = useTheme();
  const downloaded = useLibrary((s) => s.downloaded);
  const progress = useLibrary((s) => s.progress);
  const remove = useLibrary((s) => s.remove);
  const restore = useLibrary((s) => s.restore);
  const offline = docs.filter((d) => downloaded[d.id]);
  const total = offline.reduce((n, d) => n + d.sizeMB, 0);

  return (
    <Sheet title="Your downloads" onClose={onClose}>
      <Text variant="small" color="textMuted">
        {offline.length
          ? `${offline.length} file${offline.length === 1 ? '' : 's'} · ${total.toFixed(1)} MB on this phone. They open with no data — handy in a lecture hall with no signal.`
          : 'Nothing downloaded yet. Tap Download on any document to read it without data.'}
      </Text>
      {offline.map((d) => {
        const read = progress[d.id] ?? 0;
        return (
          <View key={d.id} style={styles.row}>
            <Tap
              scaleTo={0.99}
              onPress={() => {
                onClose();
                router.push(`/library/${d.id}`);
              }}
              accessibilityRole="button"
              accessibilityLabel={`Open ${d.title}`}
              style={styles.open}>
              <BookCover doc={d} width={44} />
              <View style={{ flex: 1, gap: 4 }}>
                <Text variant="bodyStrong" numberOfLines={1}>
                  {d.title}
                </Text>
                <Text variant="small" color="textMuted">
                  {d.course} · {d.sizeMB} MB · {Math.round(read * 100)}% read
                </Text>
                <View style={[styles.track, { backgroundColor: t.surfaceAlt }]}>
                  <View style={[styles.fill, { width: `${Math.round(read * 100)}%`, backgroundColor: t.primary }]} />
                </View>
              </View>
            </Tap>
            <Tap
              onPress={() => {
                remove(d.id);
                toast(`Removed “${d.title}” from this phone`, '🗑️', { label: 'Undo', onPress: () => restore(d.id) });
              }}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel={`Remove ${d.title} from this phone`}>
              <Icon name="trash-outline" size={18} color="textMuted" />
            </Tap>
          </View>
        );
      })}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  open: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12 },
  track: { height: 4, borderRadius: radius.pill, overflow: 'hidden' },
  fill: { height: '100%', borderRadius: radius.pill },
});
