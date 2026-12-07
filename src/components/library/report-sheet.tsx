import { useState } from 'react';
import { View } from 'react-native';

import { Button } from '@/components/ui/button';
import { Chip } from '@/components/ui/chip';
import { Field } from '@/components/ui/field';
import { Sheet, SheetSection } from '@/components/ui/sheet';
import { Text } from '@/components/ui/text';
import { toast } from '@/components/ui/toast';
import { library, libraryMessage, type ReportReason } from '@/lib/library';

const REASONS: { key: ReportReason; label: string }[] = [
  { key: 'copyright', label: 'Copyright: shared without permission' },
  { key: 'wrong_course', label: 'Wrong course or type' },
  { key: 'spam', label: 'Spam or advertising' },
  { key: 'offensive', label: 'Offensive or abusive' },
  { key: 'other', label: 'Something else' },
];

/**
 * Live: report a library document (report_library_doc). Lecturers and the library team see open
 * reports in their review queue and can take the document down; the reporter stays anonymous.
 */
export function ReportSheet({ docId, onClose }: { docId: string; onClose: () => void }) {
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [detail, setDetail] = useState('');
  const [sending, setSending] = useState(false);

  const submit = async () => {
    if (!reason || sending) return;
    setSending(true);
    try {
      await library.report(docId, reason, detail.trim());
      toast('Thanks — the library team will take a look', '🚩');
      onClose();
    } catch (e) {
      toast(libraryMessage(e), '⚠️');
    } finally {
      setSending(false);
    }
  };

  return (
    <Sheet
      title="Report this file"
      onClose={onClose}
      footer={<Button title="Send report" icon="flag-outline" variant="primary" full disabled={!reason || sending} loading={sending} onPress={submit} />}>
      <SheetSection title="What’s wrong?">
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {REASONS.map((r) => (
            <Chip key={r.key} label={r.label} selected={reason === r.key} onPress={() => setReason(r.key)} />
          ))}
        </View>
      </SheetSection>
      <Field label="Anything else? (optional)" value={detail} onChangeText={setDetail} placeholder="e.g. This is my handout, uploaded without asking" maxLength={500} multiline />
      <Text variant="small" color="textMuted">
        Your name isn’t shown to the uploader. A lecturer or the library team checks every report.
      </Text>
    </Sheet>
  );
}
