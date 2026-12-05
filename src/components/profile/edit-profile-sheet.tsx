import * as ImagePicker from 'expo-image-picker';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Avatar } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Chip } from '@/components/ui/chip';
import { Field } from '@/components/ui/field';
import { Sheet, SheetSection } from '@/components/ui/sheet';
import { Text } from '@/components/ui/text';
import { toast } from '@/components/ui/toast';
import { places } from '@/data/campus';
import { me } from '@/data/user';
import { fromPicker, media, uploadError, uploadLabel, useUpload, type LocalFile } from '@/lib/media';
import { initialsOf, useProfile } from '@/store/profile';
import { useSettings } from '@/store/settings';

const INTERESTS = ['Tech', 'Football', 'Afrobeats', 'Gaming', 'Fashion', 'Photography', 'Dance', 'Business', 'Books', 'Movies', 'Fitness', 'Faith', 'Art'];
const MAX_INTERESTS = 6;
const HOSTELS = places.filter((p) => p.kind === 'hostel');

/** Change your photo, name, bio, hostel and interests. Department and level stay as verified. */
export function EditProfileSheet({ onClose }: { onClose: () => void }) {
  const profile = useProfile();
  const saver = useSettings((s) => s.dataSaver);
  const [firstName, setFirstName] = useState(profile.firstName);
  const [lastName, setLastName] = useState(profile.lastName);
  const [bio, setBio] = useState(profile.bio);
  const [photo, setPhoto] = useState(profile.photo);
  const [hostel, setHostel] = useState(profile.hostelPlaceId);
  const [room, setRoom] = useState(profile.room);
  const [interests, setInterests] = useState(profile.interests);
  // Live: the picked photo, uploaded when you save.
  const [picked, setPicked] = useState<LocalFile>();
  const { upload, progress, uploading } = useUpload();
  const [saving, setSaving] = useState(false);
  const nameError = !firstName.trim() || !lastName.trim() ? 'Add your first and last name' : undefined;

  const pickPhoto = async () => {
    const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsEditing: true, aspect: [1, 1], quality: saver ? 0.4 : 0.6 });
    if (!res.canceled && res.assets[0]) {
      setPhoto(res.assets[0].uri);
      if (media.live) setPicked(fromPicker(res.assets[0]));
    }
  };

  /** Live: upload a new photo and point your profile at it (the old one is removed). */
  const savePhoto = async (): Promise<string | undefined> => {
    const ref = picked && photo === picked.uri ? (await upload('avatar', picked)).ref : photo;
    await media.setAvatar(ref ?? null);
    if (profile.photo && profile.photo !== ref) void media.remove(profile.photo);
    return ref;
  };

  const toggleInterest = (i: string) => {
    if (interests.includes(i)) setInterests(interests.filter((x) => x !== i));
    else if (interests.length < MAX_INTERESTS) setInterests([...interests, i]);
    else toast(`Pick up to ${MAX_INTERESTS} — remove one first`, '🏷️');
  };

  const save = async () => {
    let saved = photo;
    if (media.live && photo !== profile.photo) {
      setSaving(true);
      try {
        saved = await savePhoto();
      } catch (e) {
        toast(uploadError(e), '⚠️');
        return;
      } finally {
        setSaving(false);
      }
    }
    profile.save({ firstName: firstName.trim(), lastName: lastName.trim(), bio: bio.trim(), photo: saved, hostelPlaceId: hostel, room: room.trim(), interests });
    toast('Profile updated', '✨');
    onClose();
  };

  return (
    <Sheet title="Edit profile" onClose={onClose} footer={<Button title={uploadLabel(progress, 'Save')} icon="checkmark" variant="brand" full disabled={!!nameError || saving} loading={saving && !uploading} onPress={save} />}>
      <View style={styles.photoRow}>
        <Avatar photo={photo} initials={initialsOf(firstName, lastName)} size={84} ring />
        <View style={{ flex: 1, gap: 8 }}>
          <Button title="Change photo" icon="image-outline" size="sm" variant="secondary" onPress={pickPhoto} />
          {photo && <Button title="Remove photo" icon="trash-outline" size="sm" variant="ghost" onPress={() => setPhoto(undefined)} />}
        </View>
      </View>

      <View style={{ gap: 14 }}>
        <View style={styles.names}>
          <View style={{ flex: 1 }}>
            <Field label="First name" value={firstName} onChangeText={setFirstName} maxLength={30} />
          </View>
          <View style={{ flex: 1 }}>
            <Field label="Last name" value={lastName} onChangeText={setLastName} maxLength={30} />
          </View>
        </View>
        {nameError && (
          <Text variant="small" color="danger">
            {nameError}
          </Text>
        )}
        <Field label="Bio" value={bio} onChangeText={setBio} placeholder="What should people know about you?" multiline maxLength={150} hint={`${bio.length}/150`} />
      </View>

      <SheetSection title="Where you stay">
        <View style={styles.chips}>
          {HOSTELS.map((h) => (
            <Chip key={h.id} label={h.name} emoji={h.emoji} selected={hostel === h.id} onPress={() => setHostel(h.id)} />
          ))}
        </View>
        <Field label="Room" value={room} onChangeText={setRoom} placeholder="e.g. Block C, Room 214" maxLength={40} hint="Runners use this to find you — only people delivering to you see it" />
      </SheetSection>

      <SheetSection title={`Interests · ${interests.length}/${MAX_INTERESTS}`}>
        <View style={styles.chips}>
          {INTERESTS.map((i) => (
            <Chip key={i} label={`#${i}`} selected={interests.includes(i)} onPress={() => toggleInterest(i)} />
          ))}
        </View>
      </SheetSection>

      <SheetSection title="From your student record">
        <Text variant="small" color="textMuted">
          {me.department} · {me.level} · {me.faculty}. These come from your verified student ID — your faculty office can correct them.
        </Text>
      </SheetSection>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  photoRow: { flexDirection: 'row', alignItems: 'center', gap: 16 },
  names: { flexDirection: 'row', gap: 10 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
});
