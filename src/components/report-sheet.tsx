import { View } from 'react-native';

import { ActionSheet, type SheetAction } from '@/components/ui/action-sheet';
import { Text } from '@/components/ui/text';

const REASONS: Omit<SheetAction, 'onPress'>[] = [
  { icon: 'cash-outline', label: 'Scam or fraud', detail: 'Fake sellers, “pay first” tricks, fake jobs' },
  { icon: 'school-outline', label: 'Exam malpractice', detail: 'Leaked papers or “expo” for sale' },
  { icon: 'sad-outline', label: 'Bullying or harassment' },
  { icon: 'warning-outline', label: 'Violence or threats' },
  { icon: 'eye-off-outline', label: 'Nudity or sexual content' },
  { icon: 'person-outline', label: 'Pretending to be someone else' },
  { icon: 'megaphone-outline', label: 'False information' },
  { icon: 'ellipsis-horizontal', label: 'Something else' },
];

/**
 * "Why are you reporting this?" — the same reasons for posts, people and groups. Reports are
 * anonymous; `onReport` gets the chosen reason.
 */
export function ReportSheet({ visible, onClose, who, onReport }: { visible: boolean; onClose: () => void; who: string; onReport: (reason: string) => void }) {
  return (
    <ActionSheet
      visible={visible}
      onClose={onClose}
      header={
        <View style={{ gap: 2, paddingBottom: 4 }}>
          <Text variant="h3">Why are you reporting this?</Text>
          <Text variant="small" color="textMuted">
            Reports are anonymous — {who} won’t know it was you.
          </Text>
        </View>
      }
      actions={REASONS.map((r) => ({ ...r, onPress: () => onReport(r.label) }))}
    />
  );
}
