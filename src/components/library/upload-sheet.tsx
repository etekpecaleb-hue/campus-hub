import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Button } from '@/components/ui/button';
import { Chip } from '@/components/ui/chip';
import { Field } from '@/components/ui/field';
import { Icon } from '@/components/ui/icon';
import { Sheet, SheetSection } from '@/components/ui/sheet';
import { Text } from '@/components/ui/text';
import { toast } from '@/components/ui/toast';
import { DOC_TYPES, myCourses, type DocType } from '@/data/library';
import { media, uploadError, uploadLabel, useUpload, type LocalFile } from '@/lib/media';
import { useLibrary } from '@/store/library';
import { useSession } from '@/store/session';
import { radius } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

const COURSE = /^([A-Za-z]{3})\s?(\d{3})$/;

/**
 * Sharing notes: name it, tag the course and type, and send it to the class rep or department to
 * check. Used for picked files and for pages scanned with the camera. Live mode: a picked file
 * (`local`) is uploaded to the library's private files and a document goes to the reviewers.
 */
export function UploadSheet({
  file,
  local,
  pages,
  initialTitle,
  onClose,
}: {
  file?: { name: string; sizeMB?: number };
  local?: LocalFile;
  pages?: number;
  initialTitle?: string;
  onClose: () => void;
}) {
  const t = useTheme();
  const addUpload = useLibrary((s) => s.addUpload);
  const lecturer = useSession((s) => s.as === 'staff');
  const { upload, progress, uploading } = useUpload();
  const [sending, setSending] = useState(false);
  const [title, setTitle] = useState(initialTitle || (file ? file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ') : 'Scanned notes'));
  // "CSC305_scheduling_notes.pdf" → CSC 305; otherwise your first course.
  const [course, setCourse] = useState(() => {
    const found = `${file?.name ?? ''} ${initialTitle ?? ''}`.match(/\b([A-Za-z]{3})[\s_-]?(\d{3})/);
    return found ? `${found[1].toUpperCase()} ${found[2]}` : (myCourses[0]?.code ?? '');
  });
  const [type, setType] = useState<DocType>(pages ? 'Handout' : 'Lecture notes');
  const match = course.trim().match(COURSE);
  const courseError = course.trim() && !match ? 'Use the course code, like CSC 305' : undefined;

  /** Live: the file to the library's private files, then the document reviewers check. */
  const send = async (courseCode: string, picked: LocalFile) => {
    const up = await upload('library', picked);
    await media.submitLibraryDoc({
      path: up.path!,
      title: title.trim(),
      courseCode,
      type,
      // CSC 305 → 300L
      level: `${courseCode.match(/\d/)?.[0] ?? '1'}00L`,
      uploaderRole: lecturer ? 'Lecturer' : 'Student',
      sizeBytes: up.bytes ?? picked.size,
    });
  };

  const submit = async () => {
    if (!match || sending) return;
    const courseCode = `${match[1].toUpperCase()} ${match[2]}`;
    if (media.live && local) {
      setSending(true);
      try {
        await send(courseCode, local);
      } catch (e) {
        toast(uploadError(e), '⚠️');
        return;
      } finally {
        setSending(false);
      }
    }
    addUpload({ title: title.trim(), course: courseCode, type, source: pages ? 'scan' : 'file', pages, sizeMB: file?.sizeMB });
    toast('Sent for review — your class rep checks it before it goes live', '📤');
    onClose();
  };

  return (
    <Sheet
      title={pages ? `Share ${pages} scanned page${pages === 1 ? '' : 's'}` : 'Upload a document'}
      onClose={onClose}
      footer={
        <Button
          title={uploadLabel(progress, 'Send for review')}
          icon="cloud-upload"
          variant="brand"
          full
          disabled={!match || !title.trim() || sending}
          loading={sending && !uploading}
          onPress={submit}
        />
      }>
      {file && (
        <View style={[styles.file, { backgroundColor: t.surfaceAlt }]}>
          <Icon name="document-attach-outline" size={22} color="primary" />
          <Text variant="bodyStrong" numberOfLines={1} style={{ flex: 1 }}>
            {file.name}
          </Text>
          {file.sizeMB !== undefined && (
            <Text variant="small" color="textMuted">
              {file.sizeMB.toFixed(1)} MB
            </Text>
          )}
        </View>
      )}
      <View style={{ gap: 12 }}>
        <Field label="Title" value={title} onChangeText={setTitle} placeholder="e.g. CSC 305 — Scheduling notes" maxLength={80} />
        <Field label="Course code" value={course} onChangeText={setCourse} placeholder="e.g. CSC 305" maxLength={8} error={courseError} />
        <View style={styles.chips}>
          {myCourses.map((c) => (
            <Chip key={c.code} label={c.code} selected={match ? `${match[1].toUpperCase()} ${match[2]}` === c.code : false} onPress={() => setCourse(c.code)} />
          ))}
        </View>
      </View>
      <SheetSection title="What is it?">
        <View style={styles.chips}>
          {DOC_TYPES.map((d) => (
            <Chip key={d} label={d} selected={type === d} onPress={() => setType(d)} />
          ))}
        </View>
      </SheetSection>
      <Text variant="small" color="textMuted">
        Only share your own notes or files you’re allowed to share. Your class rep or department checks every upload before it goes live — and you earn credit each time it’s downloaded.
      </Text>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  file: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderRadius: radius.lg },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
});
