import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import { OnboardingFrame } from '@/components/onboarding/frame';
import { Avatar } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Chip } from '@/components/ui/chip';
import { Field } from '@/components/ui/field';
import { Icon } from '@/components/ui/icon';
import { Segmented } from '@/components/ui/segmented';
import { Stripes } from '@/components/ui/stripes';
import { Tap } from '@/components/ui/tap';
import { Text } from '@/components/ui/text';
import { toast } from '@/components/ui/toast';
import { photos } from '@/data/photos';
import { useLayout } from '@/hooks/use-layout';
import { DEPARTMENTS, HOSTELS, initialsOf, LEVELS, useOnboarding } from '@/store/onboarding';
import { brandGlow, fonts, radius } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

export default function ProfileStep() {
  const t = useTheme();
  const { isDesktop } = useLayout();
  const { firstName, lastName, department, level, hostel, photoPicked, verified, set } = useOnboarding();
  const ready = firstName.trim().length > 1 && lastName.trim().length > 1;

  return (
    <OnboardingFrame
      step={4}
      title="Make it yours"
      subtitle="This is how classmates will see you around campus."
      footer={<Button title="Continue" variant="brand" size="lg" full iconRight="arrow-forward" disabled={!ready} onPress={() => router.push('/onboarding/interests')} />}>
      <LinearGradient colors={brandGlow} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.preview}>
        <Stripes />
        <Tap
          onPress={() => {
            set({ photoPicked: !photoPicked });
            if (!photoPicked) toast('Photo added (prototype)', '📸');
          }}
          accessibilityLabel={photoPicked ? 'Remove photo' : 'Add a photo'}
          style={styles.avatarWrap}>
          <View style={[styles.avatarRing, { borderColor: 'rgba(255,255,255,0.9)' }]}>
            <Avatar initials={initialsOf(firstName, lastName)} size={72} gradient="night" photo={photoPicked ? photos.tobi : undefined} />
          </View>
          <View style={[styles.camera, { backgroundColor: t.inverse }]}>
            <Icon name={photoPicked ? 'sync' : 'camera'} size={14} tint={t.onInverse} />
          </View>
        </Tap>
        <View style={{ flex: 1, gap: 4 }}>
          <Text style={{ fontFamily: fonts.display, fontSize: 22, lineHeight: 26, color: '#fff' }} numberOfLines={1}>
            {`${firstName} ${lastName}`.trim() || 'Your name'}
          </Text>
          <Text variant="small" style={{ color: 'rgba(255,255,255,0.9)' }} numberOfLines={1}>
            {department} · {level} · {hostel}
          </Text>
          <View style={{ flexDirection: 'row', marginTop: 4 }}>
            <Badge label={verified ? 'Verified student' : 'Verification pending'} tone={verified ? 'inverse' : 'neutral'} icon={verified ? 'checkmark-circle' : 'time-outline'} />
          </View>
        </View>
      </LinearGradient>
      {!photoPicked && (
        <Text variant="small" color="textMuted" style={{ marginTop: -6 }}>
          Tap the circle to add a photo — profiles with photos get 3× more replies in the market.
        </Text>
      )}

      <View style={[styles.names, isDesktop && { flexDirection: 'row' }]}>
        <View style={{ flex: 1 }}>
          <Field label="First name" value={firstName} onChangeText={(v) => set({ firstName: v })} placeholder="Tobi" />
        </View>
        <View style={{ flex: 1 }}>
          <Field label="Last name" value={lastName} onChangeText={(v) => set({ lastName: v })} placeholder="Adeyemi" />
        </View>
      </View>

      <Group label="Department">
        <View style={styles.wrap}>
          {DEPARTMENTS.map((d) => (
            <Chip key={d} label={d} selected={department === d} onPress={() => set({ department: d })} />
          ))}
        </View>
      </Group>

      <Group label="Level">
        <Segmented value={level} onChange={(l) => set({ level: l })} options={LEVELS.map((l) => ({ key: l, label: l }))} />
      </Group>

      <Group label="Where you stay">
        <View style={styles.wrap}>
          {HOSTELS.map((h) => (
            <Chip key={h} label={h} icon={h === 'Off campus' ? 'home-outline' : 'bed-outline'} selected={hostel === h} onPress={() => set({ hostel: h })} />
          ))}
        </View>
        <Text variant="small" color="textMuted">
          Used for delivery drop spots and your hostel community. Room numbers stay private.
        </Text>
      </Group>
    </OnboardingFrame>
  );
}

function Group({ label, children }: { label: string; children: ReactNode }) {
  return (
    <View style={{ gap: 8 }}>
      <Text variant="smallStrong">{label}</Text>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  preview: { flexDirection: 'row', alignItems: 'center', gap: 16, padding: 18, borderRadius: radius.xxl, overflow: 'hidden' },
  avatarWrap: { width: 80, height: 80 },
  avatarRing: { borderWidth: 3, borderRadius: 40, padding: 1 },
  camera: { position: 'absolute', right: -2, bottom: -2, width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: '#fff' },
  names: { gap: 14 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
});
