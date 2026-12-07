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
import { refreshLibrary } from '@/hooks/use-library';
import { media, uploadError, uploadLabel, useUpload, type LocalFile, type MediaAs } from '@/lib/media';
import { useLibrary } from '@/store/library';
import { useSession } from '@/store/session';
import { radius } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

const COURSE = /^([A-Za-z]{3})\s?(\d{3})$/;

/**
 * Sharing notes: name it, tag the course and type, and send it to the class rep or department to
 * check. Used for picked files and for pages scanned with the camera. Live mode: a picked file
 * (`local`) is uploaded to the library's private files and a document goes to the reviewers (a
 * lecturer's goes live at once). `as` is the account it's shared from: the staff portal passes 'staff'.
 */
export function UploadSheet({
  file,
  local,
  pages,
  initialTitle,
  initialCourse,
  as = 'app',
  onClose,
}: {
  file?: { name: string; sizeMB?: number };
  local?: LocalFile;
  pages?: number;
  initialTitle?: string;
  initialCourse?: string;
  as?: MediaAs;
  onClose: () => void;
}) {
  const t = useTheme();
  const addUpload = useLibrary((s) => s.addUpload);
  const appIsStaff = useSession((s) => s.as === 'staff');
  const lecturer = as === 'staff' || appIsStaff;
  // The sample timetable's courses; live data has no class lists yet.
  const suggested = media.live ? [] : myCourses;
  const { upload, progress, uploading } = useUpload();
  const [sending, setSending] = useState(false);
  const [title, setTitle] = useState(initialTitle || (file ? file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ') : 'Scanned notes'));
  // "CSC305_scheduling_notes.pdf" → CSC 305; otherwise your first course.
  const [course, setCourse] = useState(() => {
    if (initialCourse) return initialCourse;
    const found = `${file?.name ?? ''} ${initialTitle ?? ''}`.match(/\b([A-Za-z]{3})[\s_-]?(\d{3})/);
    return found ? `${found[1].toUpperCase()} ${found[2]}` : (suggested[0]?.code ?? '');
  });
  const [type, setType] = useState<DocType>(pages ? 'Handout' : 'Lecture notes');
  const match = course.trim().match(COURSE);
  const courseError = course.trim() && !match ? 'Use the course code, like CSC 305' : undefined;

  /** Live: the file to the library's private files, then the document reviewers check. */
  const send = async (courseCode: string, picked: LocalFile) => {
    const up = await upload('library', picked, { as });
    await media.submitLibraryDoc(
      {
        path: up.path!,
        title: title.trim(),
        courseCode,
        type,
        // CSC 305 → 300L
        level: `${courseCode.match(/\d/)?.[0] ?? '1'}00L`,
        uploaderRole: lecturer ? 'Lecturer' : 'Student',
        sizeBytes: up.bytes ?? picked.size,
      },
      as,
    );
  };

  const submit = async () => {
    if (!match || sending) return;
    const courseCode = `${match[1].toUpperCase()} ${match[2]}`;
    if (media.live) {
      // Live needs the file itself; scanned pages aren't saved as one file yet.
      if (!local) {
        toast('Choose a file to upload first', '📄');
        return;
      }
      setSending(true);
      try {
        await send(courseCode, local);
      } catch (e) {
        toast(uploadError(e), '⚠️');
        return;
      } finally {
        setSending(false);
      }
      // The server decides the status (staff uploads go live at once); Your uploads reloads it.
      addUpload({ title: title.trim(), course: courseCode, type, source: 'file', sizeMB: file?.sizeMB }, lecturer ? 'live' : 'review');
      void refreshLibrary(true);
      toast(lecturer ? `Shared with ${courseCode} — it’s live in the E-Library` : 'Sent for review — your class rep checks it before it goes live', lecturer ? '📚' : '📤');
      onClose();
      return;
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
          title={uploadLabel(progress, media.live && lecturer ? 'Share with the course' : 'Send for review')}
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
        {suggested.length > 0 && (
          <View style={styles.chips}>
            {suggested.map((c) => (
              <Chip key={c.code} label={c.code} selected={match ? `${match[1].toUpperCase()} ${match[2]}` === c.code : false} onPress={() => setCourse(c.code)} />
            ))}
          </View>
        )}
      </View>
      <SheetSection title="What is it?">
        <View style={styles.chips}>
          {DOC_TYPES.map((d) => (
            <Chip key={d} label={d} selected={type === d} onPress={() => setType(d)} />
          ))}
        </View>
      </SheetSection>
      <Text variant="small" color="textMuted">
        {!media.live
          ? 'Only share your own notes or files you’re allowed to share. Your class rep or department checks every upload before it goes live — and you earn credit each time it’s downloaded.'
          : lecturer
            ? 'Only share material you’re allowed to share. Your course material goes live in the E-Library straight away; students can report a file that shouldn’t be there.'
            : 'Only share your own notes or files you’re allowed to share. A lecturer or your class rep checks every upload before it goes live.'}
      </Text>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  file: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderRadius: radius.lg },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
});
