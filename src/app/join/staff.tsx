import { router } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { JoinPage, Submitted } from '@/components/landing/join-page';
import { Button } from '@/components/ui/button';
import { Chip } from '@/components/ui/chip';
import { Field } from '@/components/ui/field';
import { Icon, type IconName } from '@/components/ui/icon';
import { Text } from '@/components/ui/text';
import { photos } from '@/data/photos';
import { useOps } from '@/store/ops';
import { radius } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

const PERKS: { icon: IconName; title: string; body: string }[] = [
  { icon: 'restaurant', title: 'Lunch to your office', body: 'Every campus kitchen, store and printer — runners bring it sealed to your office or staff room.' },
  { icon: 'megaphone', title: 'Reach your classes', body: 'Post to your course groups with the official mark, so students know it’s really you.' },
  { icon: 'library', title: 'Course material and notes', body: 'Share material to the E-Library at once, and check the notes students upload for your courses.' },
  { icon: 'calendar', title: 'Office hours', body: 'Students ask for a slot; you accept or decline. No more queues at your door.' },
];

const ROLES = ['Lecturer', 'Non-teaching staff', 'Hall staff', 'Library staff'];

/** RSU staff addresses end in rsu.edu.ng. */
const isWorkEmail = (email: string) => /^[^\s@]+@([a-z0-9-]+\.)*rsu\.edu\.ng$/i.test(email.trim());

export default function StaffApplication() {
  const t = useTheme();
  const [name, setName] = useState('');
  const [role, setRole] = useState(ROLES[0]);
  const [staffId, setStaffId] = useState('');
  const [email, setEmail] = useState('');
  const [unit, setUnit] = useState('');
  const [sent, setSent] = useState(false);

  const workEmail = isWorkEmail(email);
  const ready = name.trim().split(/\s+/).length >= 2 && staffId.trim().length >= 4 && workEmail && unit.trim().length > 2;

  const aside = (
    <View style={{ gap: 14 }}>
      {PERKS.map((p) => (
        <View key={p.title} style={styles.row}>
          <View style={[styles.icon, { backgroundColor: t.primarySoft }]}>
            <Icon name={p.icon} size={18} color="primary" />
          </View>
          <View style={{ flex: 1 }}>
            <Text variant="bodyStrong">{p.title}</Text>
            <Text variant="small" color="textMuted">
              {p.body}
            </Text>
          </View>
        </View>
      ))}
      <Button title="Log in to the staff portal" icon="log-in-outline" variant="secondary" onPress={() => router.push({ pathname: '/login', params: { portal: 'staff' } })} />
    </View>
  );

  return (
    <JoinPage
      eyebrow="Lecturers & staff"
      title="Campus Hub for staff"
      subtitle="Order to your office, reach your classes and run office hours — with a verified staff account."
      photo={photos.campusAerial}
      aside={aside}>
      {sent ? (
        <Submitted
          title="Request received"
          body={`Thanks, ${name.trim().split(/\s+/).slice(-1)[0]}. Here’s what happens next:`}
          steps={['We check your staff ID with the university registry', 'You get a text within one working day', 'Log in to the staff portal with this phone number']}
          primary={{ label: 'Go to the staff log-in', onPress: () => router.push({ pathname: '/login', params: { portal: 'staff' } }) }}
          secondary={{ label: 'Back to home', onPress: () => router.push('/welcome') }}
        />
      ) : (
        <>
          <Text variant="h2">Request a staff account</Text>
          <Field label="Full name and title" value={name} onChangeText={setName} placeholder="e.g. Dr. Chinwe Amadi" />
          <View style={{ gap: 8 }}>
            <Text variant="smallStrong">You are</Text>
            <View style={styles.wrap}>
              {ROLES.map((r) => (
                <Chip key={r} label={r} selected={role === r} onPress={() => setRole(r)} />
              ))}
            </View>
          </View>
          <Field label="Staff ID" value={staffId} onChangeText={(v) => setStaffId(v.toUpperCase())} placeholder="e.g. RSU/SS/0412" />
          <Field
            label="University email"
            value={email}
            onChangeText={setEmail}
            placeholder="name@rsu.edu.ng"
            keyboardType="email-address"
            hint="We send a link there to confirm it’s yours."
            error={email.includes('@') && email.trim().length > 6 && !workEmail ? 'Use your @rsu.edu.ng address' : undefined}
          />
          <Field label={role === 'Lecturer' ? 'Department' : 'Department or unit'} value={unit} onChangeText={setUnit} placeholder={role === 'Lecturer' ? 'e.g. Computer Science' : 'e.g. Bursary, Works, Library'} />

          <View style={[styles.note, { backgroundColor: t.surfaceAlt }]}>
            <Icon name="lock-closed" size={18} color="textMuted" />
            <Text variant="small" color="textMuted" style={{ flex: 1 }}>
              Students see your name, title and department — never your phone number. You pay for orders like anyone else; there’s no staff subscription.
            </Text>
          </View>

          <Button
            title="Send request"
            variant="brand"
            size="lg"
            full
            iconRight="arrow-forward"
            disabled={!ready}
            onPress={() => {
              useOps.getState().apply({ kind: 'staff', name: name.trim(), detail: `${role} · ${unit.trim()} · ${email.trim()}` });
              setSent(true);
            }}
          />
          {!ready && (
            <Text variant="small" color="textFaint" center>
              Add your full name, staff ID, your @rsu.edu.ng email and your department.
            </Text>
          )}
        </>
      )}
    </JoinPage>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  icon: { width: 40, height: 40, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  note: { flexDirection: 'row', gap: 10, padding: 12, borderRadius: radius.lg, alignItems: 'flex-start' },
});
