import { StyleSheet, View } from 'react-native';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { Text } from '@/components/ui/text';
import { toast } from '@/components/ui/toast';
import { useReviewQueue } from '@/hooks/use-library';
import type { ReportReason, ReviewItem } from '@/lib/library';
import { useTheme } from '@/theme/use-theme';

const REASON: Record<ReportReason, string> = {
  copyright: 'copyright',
  wrong_course: 'wrong course',
  spam: 'spam',
  offensive: 'offensive',
  other: 'other',
};

/**
 * Live: the staff portal's "Notes to check" (library_queue): uploads waiting for review, and live
 * documents students reported. The prototype shows sample reviews from store/staff instead.
 */
export function ReviewList() {
  const t = useTheme();
  const { items, decided, review, takeDown } = useReviewQueue(true);

  if (!items) {
    return (
      <Text variant="small" color="textMuted">
        Loading…
      </Text>
    );
  }
  if (!items.length) {
    return (
      <Text variant="small" color="textMuted">
        Nothing to check right now.
      </Text>
    );
  }
  return (
    <>
      {items.map((r) => (
        <Row key={r.id} item={r} outcome={decided[r.id]} border={t.border} review={review} takeDown={takeDown} />
      ))}
    </>
  );
}

function Row({
  item: r,
  outcome,
  border,
  review,
  takeDown,
}: {
  item: ReviewItem;
  outcome: 'live' | 'declined' | 'removed' | undefined;
  border: string;
  review: (id: string, approve: boolean) => Promise<boolean>;
  takeDown: (id: string, reason: string) => Promise<boolean>;
}) {
  const t = useTheme();
  const reported = r.status === 'live' && r.openReports > 0;
  const reasons = [...new Set(r.reportReasons)].map((x) => REASON[x]).join(', ');
  return (
    <View style={[styles.row, { borderTopColor: border }]}>
      <View style={[styles.icon, { backgroundColor: reported ? t.surfaceAlt : t.primarySoft }]}>
        <Icon name={reported ? 'flag-outline' : 'document-text'} size={18} color={reported ? 'textMuted' : 'primary'} />
      </View>
      <View style={{ flex: 1, gap: 1 }}>
        <Text variant="bodyStrong">{r.title}</Text>
        <Text variant="small" color="textMuted">
          {r.course} · {r.uploaderName ?? 'A student'}
          {r.pages ? ` · ${r.pages} pages` : ''}
        </Text>
        {reported && (
          <Text variant="small" color="warning">
            Reported {r.openReports === 1 ? 'once' : `${r.openReports} times`}: {reasons}
          </Text>
        )}
        {outcome ? (
          <Badge
            label={outcome === 'live' ? 'Live in the E-Library' : outcome === 'removed' ? 'Taken down' : 'Sent back'}
            tone={outcome === 'live' ? 'success' : 'neutral'}
            style={{ alignSelf: 'flex-start', marginTop: 6 }}
          />
        ) : reported ? (
          <View style={styles.wrap}>
            <Button
              title="Take down"
              icon="close-circle-outline"
              size="sm"
              variant="secondary"
              onPress={async () => {
                if (await takeDown(r.id, `Reported (${reasons}) and checked by a lecturer`)) toast('Taken down — the uploader is told why', '🚫');
              }}
            />
          </View>
        ) : (
          <View style={styles.wrap}>
            <Button
              title="Approve"
              icon="checkmark"
              size="sm"
              variant="brand"
              onPress={async () => {
                if (await review(r.id, true)) toast('Live in the E-Library — the uploader is told', '📚');
              }}
            />
            <Button
              title="Decline"
              size="sm"
              variant="secondary"
              onPress={async () => {
                if (await review(r.id, false)) toast('Sent back — the uploader is told it needs another look', '📝');
              }}
            />
          </View>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: 12, paddingTop: 12, borderTopWidth: StyleSheet.hairlineWidth },
  icon: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 6 },
});
