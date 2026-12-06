import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { StyleSheet, Text as RNText, View } from 'react-native';
import Animated, { FadeIn, FadeInUp } from 'react-native-reanimated';

import { OnboardingFrame } from '@/components/onboarding/frame';
import { Avatar } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { Photo } from '@/components/ui/photo';
import { Stripes } from '@/components/ui/stripes';
import { Tap } from '@/components/ui/tap';
import { Text } from '@/components/ui/text';
import { toast } from '@/components/ui/toast';
import { campus } from '@/data/campus';
import { communities, communityById, people, phoneContacts } from '@/data/chat';
import { photos } from '@/data/photos';
import { auth, isLive } from '@/lib/backend';
import { compact } from '@/lib/format';
import { useChats } from '@/store/chats';
import { initialsOf, useOnboarding } from '@/store/onboarding';
import { useSession } from '@/store/session';
import { brandGlow, fonts, radius } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

const DEPT_CODE: Record<string, string> = {
  'Computer Science': 'CSC',
  Mathematics: 'MTH',
  Physics: 'PHY',
  'Mass Communication': 'MAC',
  Economics: 'ECO',
  'Mechanical Engineering': 'MEE',
  'Fine Arts': 'FAA',
  Law: 'LAW',
};
const FACULTY: Record<string, string> = {
  'Computer Science': 'Faculty of Science',
  Mathematics: 'Faculty of Science',
  Physics: 'Faculty of Science',
  'Mass Communication': 'Faculty of Arts',
  'Fine Arts': 'Faculty of Arts',
  Economics: 'Faculty of Social Sciences',
  'Mechanical Engineering': 'Faculty of Engineering',
  Law: 'Faculty of Law',
};
/** Which interest communities to suggest for each interest. */
const FOR_INTEREST: Record<string, string> = {
  Tech: 'tech-society',
  Entrepreneurship: 'tech-society',
  Gaming: 'tech-society',
  Football: 'cvu-football',
  Fitness: 'cvu-football',
  Photography: 'photo-club',
  'Art & design': 'photo-club',
  Dance: 'dance-crew',
  Afrobeats: 'dance-crew',
};

type Space = { key: string; name: string; detail: string; emoji: string; photo?: string };

/** The spaces a verified profile joins automatically: faculty, class, hostel (and the departmental association). */
function autoSpaces(department: string, level: string, hostel: string): Space[] {
  const faculty = FACULTY[department] ?? 'Your faculty';
  const science = communityById('faculty-science');
  const hall = communityById('amina-hall');
  const nacoss = communityById('nacoss');
  const spaces: Space[] = [
    faculty === science?.name
      ? { key: science.id, name: science.name, detail: `Official · ${compact(science.members)} members`, emoji: science.emoji, photo: science.photo }
      : { key: 'faculty', name: faculty, detail: 'Official · announcements & departments', emoji: '🏛️' },
    { key: 'class', name: `${DEPT_CODE[department] ?? 'Dept'} ${level} Class`, detail: 'Your coursemates · timetable & past questions', emoji: '📘' },
    hostel === hall?.name
      ? { key: hall.id, name: hall.name, detail: `Official · ${compact(hall.members)} residents`, emoji: hall.emoji, photo: hall.photo }
      : { key: 'hostel', name: hostel === 'Off campus' ? 'Off-campus Students' : hostel, detail: 'Hostel notices, market & games', emoji: '🏠' },
  ];
  if (department === 'Computer Science' && nacoss) {
    spaces.push({ key: nacoss.id, name: nacoss.name, detail: 'Departmental association · events & dues', emoji: nacoss.emoji, photo: nacoss.photo });
  }
  return spaces;
}

export default function ReadyStep() {
  const t = useTheme();
  const { firstName, lastName, department, level, hostel, verified, photoPicked, interests } = useOnboarding();
  const contactsAllowed = useChats((s) => s.contactsAllowed);
  const allowContacts = useChats((s) => s.allowContacts);
  const joinCommunity = useChats((s) => s.joinCommunity);

  const auto = autoSpaces(department, level, hostel);
  const suggested = [...new Set(interests.map((i) => FOR_INTEREST[i]).filter(Boolean))]
    .map((id) => communities.find((c) => c.id === id))
    .filter((c) => c !== undefined);
  const [picked, setPicked] = useState<string[]>([]);
  const toggle = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  const friends = phoneContacts.filter((c) => c.personId).map((c) => people[c.personId!]);

  const [entering, setEntering] = useState(false);
  const enter = async () => {
    if (entering) return;
    let access = null;
    if (isLive) {
      // Match the student against the university's records: verified now, or queued for the ICTC.
      const { method, matric, email, idCardPath } = useOnboarding.getState();
      setEntering(true);
      const result = await auth.submitStudentClaim({
        method,
        matric: method === 'matric' ? matric : undefined,
        email: method === 'email' ? `${email}@${campus.studentEmailDomain}` : undefined,
        firstName,
        lastName,
        level,
        department,
        idCardPath: method === 'matric' ? idCardPath : undefined,
      });
      setEntering(false);
      if (!result.ok) {
        toast(result.message, '⚠️');
        return;
      }
      access = result.access;
    }
    picked.forEach(joinCommunity);
    useSession.getState().signIn('student', access);
    router.replace('/');
    toast(`Welcome to ${campus.short}, ${firstName}!`, '🎉');
  };

  return (
    <OnboardingFrame
      back={false}
      title={`You’re in, ${firstName || 'friend'}!`}
      subtitle="Your campus is already set up around you."
      footer={<Button title="Enter Campus Hub" variant="brand" size="lg" full iconRight="arrow-forward" loading={entering} onPress={enter} />}>
      <Animated.View entering={FadeIn.duration(220)}>
        <LinearGradient colors={brandGlow} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.hero}>
          <Stripes />
          <RNText style={styles.confetti}>🎉</RNText>
          <View style={styles.heroRing}>
            <Avatar initials={initialsOf(firstName, lastName)} size={64} gradient="night" photo={photoPicked ? photos.tobi : undefined} />
          </View>
          <View style={{ flex: 1, gap: 4 }}>
            <Text style={{ fontFamily: fonts.display, fontSize: 21, lineHeight: 25, color: '#fff' }} numberOfLines={1}>
              {firstName} {lastName}
            </Text>
            <Text variant="small" style={{ color: 'rgba(255,255,255,0.92)' }}>
              {department} · {level}
            </Text>
            <View style={{ flexDirection: 'row', marginTop: 4 }}>
              <Badge label={verified ? 'Verified student' : 'ID under review'} tone={verified ? 'trust' : 'neutral'} icon={verified ? 'checkmark-circle' : 'time-outline'} />
            </View>
          </View>
        </LinearGradient>
      </Animated.View>

      <Section title="Already joined for you" note="From your verified profile — no searching for the class group link.">
        {auto.map((s, i) => (
          <Animated.View key={s.key} entering={FadeInUp.delay(120 + i * 70).duration(320)}>
            <SpaceRow space={s} right={<Badge label="Joined" tone="success" icon="checkmark" style={{ alignSelf: 'center' }} />} />
          </Animated.View>
        ))}
      </Section>

      {suggested.length > 0 && (
        <Section
          title="Picked from your interests"
          action={picked.length < suggested.length ? { label: 'Join all', onPress: () => setPicked(suggested.map((c) => c.id)) } : undefined}>
          {suggested.map((c) => {
            const on = picked.includes(c.id);
            return (
              <SpaceRow
                key={c.id}
                space={{ key: c.id, name: c.name, detail: `${c.kind} · ${compact(c.members)} members`, emoji: c.emoji, photo: c.photo }}
                right={
                  <Tap onPress={() => toggle(c.id)} style={[styles.join, on ? { backgroundColor: t.inverse } : { backgroundColor: t.primary }]}>
                    {on && <Icon name="checkmark" size={14} tint={t.onInverse} />}
                    <Text variant="smallStrong" style={{ color: on ? t.onInverse : '#fff' }}>
                      {on ? 'Joined' : 'Join'}
                    </Text>
                  </Tap>
                }
              />
            );
          })}
        </Section>
      )}

      <Section title="Your friends">
        <View style={[styles.contacts, { backgroundColor: t.surface, borderColor: t.border }]}>
          {contactsAllowed ? (
            <>
              <View style={styles.stack}>
                {friends.slice(0, 5).map((p, i) => (
                  <View key={p.id} style={[styles.stacked, { marginLeft: i === 0 ? 0 : -12, borderColor: t.surface }]}>
                    <Avatar initials={p.initials} photo={p.avatar} size={36} />
                  </View>
                ))}
              </View>
              <View style={{ flex: 1 }}>
                <Text variant="bodyStrong">{friends.length} friends are already here</Text>
                <Text variant="small" color="textMuted" numberOfLines={1}>
                  {friends
                    .slice(0, 3)
                    .map((p) => p.name.split(' ')[0])
                    .join(', ')}{' '}
                  and {friends.length - 3} more — find them in Chats
                </Text>
              </View>
            </>
          ) : (
            <>
              <View style={[styles.contactsIcon, { backgroundColor: t.primarySoft }]}>
                <Icon name="people" size={20} color="primary" />
              </View>
              <View style={{ flex: 1, gap: 2 }}>
                <Text variant="bodyStrong">See who’s already here</Text>
                <Text variant="small" color="textMuted">
                  We only match numbers — your address book is never uploaded or shown to anyone.
                </Text>
              </View>
              <Button title="Allow" size="sm" variant="inverse" onPress={allowContacts} />
            </>
          )}
        </View>
      </Section>
    </OnboardingFrame>
  );
}

function Section({ title, note, action, children }: { title: string; note?: string; action?: { label: string; onPress: () => void }; children: ReactNode }) {
  return (
    <View style={{ gap: 10 }}>
      <View style={styles.sectionHead}>
        <Text variant="h3" style={{ flex: 1 }}>
          {title}
        </Text>
        {action && (
          <Text variant="smallStrong" color="primary" onPress={action.onPress}>
            {action.label}
          </Text>
        )}
      </View>
      {note && (
        <Text variant="small" color="textMuted" style={{ marginTop: -6 }}>
          {note}
        </Text>
      )}
      <View style={{ gap: 8 }}>{children}</View>
    </View>
  );
}

function SpaceRow({ space, right }: { space: Space; right: ReactNode }) {
  const t = useTheme();
  return (
    <View style={[styles.space, { backgroundColor: t.surface, borderColor: t.border }]}>
      {space.photo ? (
        <Photo id={space.photo} requestWidth={88} requestHeight={88} width={44} height={44} radius={14} fallbackEmoji={space.emoji} />
      ) : (
        <View style={[styles.emojiTile, { backgroundColor: t.surfaceAlt }]}>
          <RNText style={{ fontSize: 20 }}>{space.emoji}</RNText>
        </View>
      )}
      <View style={{ flex: 1 }}>
        <Text variant="bodyStrong" numberOfLines={1}>
          {space.name}
        </Text>
        <Text variant="small" color="textMuted" numberOfLines={1}>
          {space.detail}
        </Text>
      </View>
      {right}
    </View>
  );
}

const styles = StyleSheet.create({
  hero: { flexDirection: 'row', alignItems: 'center', gap: 16, padding: 18, borderRadius: radius.xxl, overflow: 'hidden' },
  heroRing: { borderWidth: 3, borderColor: 'rgba(255,255,255,0.9)', borderRadius: 40, padding: 1 },
  confetti: { position: 'absolute', right: 14, top: 10, fontSize: 30, transform: [{ rotate: '12deg' }] },
  sectionHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  space: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 10, paddingRight: 12, borderRadius: radius.xl, borderWidth: 1 },
  emojiTile: { width: 44, height: 44, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  join: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 14, height: 32, borderRadius: radius.pill },
  contacts: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: radius.xl, borderWidth: 1 },
  contactsIcon: { width: 42, height: 42, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  stack: { flexDirection: 'row' },
  stacked: { borderWidth: 2, borderRadius: 20 },
});
