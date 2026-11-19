import { router } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import { JoinPage, Submitted } from '@/components/landing/join-page';
import { Avatar } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Chip } from '@/components/ui/chip';
import { Field } from '@/components/ui/field';
import { Icon, type IconName } from '@/components/ui/icon';
import { Segmented } from '@/components/ui/segmented';
import { Text } from '@/components/ui/text';
import { Toggle } from '@/components/ui/toggle';
import { photos } from '@/data/photos';
import { me } from '@/data/user';
import { naira } from '@/lib/format';
import { isValidNgPhone } from '@/lib/phone';
import { AVG_DELIVERY_FEE, RUNNER_NO_SHOW_FEE, RUNNER_SHARE, runnerPay } from '@/lib/pricing';
import { useOnboarding } from '@/store/onboarding';
import { useOps } from '@/store/ops';
import { useProfile } from '@/store/profile';
import { radius } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

type Transport = 'foot' | 'bicycle' | 'bike';

const ZONES = ['Amina Hall', 'Kuti Hall', 'Bello Hall', 'Faculty of Science', 'Food Court', 'Library', 'Sports Complex'];
const SHIFTS = ['Mornings · 7–10', 'Lunch rush · 12–3', 'Evenings · 5–9', 'Late · 9–11'];
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

const HOW_PAY: { icon: IconName; title: string; body: string }[] = [
  { icon: 'cash', title: 'The student pays the delivery fee upfront', body: 'It sits in Campus Hub’s escrow with the food money — nobody pays you in cash.' },
  { icon: 'scan', title: 'You scan the seal at pickup', body: 'Every bag is closed with a numbered seal. Scanning it logs the bag to you — never take one with a broken seal.' },
  {
    icon: 'flash',
    title: 'The student scans it — you’re paid',
    body: `Your ${Math.round(RUNNER_SHARE * 100)}% of the fee lands in your wallet the second they confirm the seal is intact, and the vendor is paid too. Withdraw any time.`,
  },
];

export default function RunnerApplication() {
  const t = useTheme();
  const savedPhone = useOnboarding((s) => s.phone);
  const [zones, setZones] = useState<string[]>(['Amina Hall', 'Food Court']);
  const [shifts, setShifts] = useState<string[]>(['Lunch rush · 12–3', 'Evenings · 5–9']);
  const [days, setDays] = useState<string[]>(['Mon', 'Wed', 'Fri']);
  const [transport, setTransport] = useState<Transport>('foot');
  const [phone, setPhone] = useState(savedPhone);
  const [codeRule, setCodeRule] = useState(false);
  const [care, setCare] = useState(false);
  const [sent, setSent] = useState(false);

  const toggle = (list: string[], set: (v: string[]) => void, v: string) => set(list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
  const ready = zones.length > 0 && shifts.length > 0 && days.length > 0 && isValidNgPhone(phone) && codeRule && care;

  const aside = (
    <View style={{ gap: 14 }}>
      <View style={[styles.earn, { backgroundColor: t.successSoft }]}>
        <Text variant="caption" style={{ color: t.success }}>
          What you earn
        </Text>
        <Text variant="h2" style={{ color: t.success }}>
          {naira(runnerPay(AVG_DELIVERY_FEE))} a drop, on average
        </Text>
        <Text variant="small" style={{ color: t.success }}>
          {Math.round(RUNNER_SHARE * 100)}% of every delivery fee ({naira(300)}–{naira(500)}), rising to 88% at Gold and 90% as a Campus Legend. 100% of tips, and{' '}
          {naira(RUNNER_NO_SHOW_FEE)} if a student doesn’t show after 10 minutes.
        </Text>
      </View>
      <Text variant="h3">How you get paid</Text>
      {HOW_PAY.map((h, i) => (
        <View key={h.title} style={styles.row}>
          <View style={[styles.num, { backgroundColor: t.primarySoft }]}>
            <Icon name={h.icon} size={18} color="primary" />
          </View>
          <View style={{ flex: 1 }}>
            <Text variant="bodyStrong">
              {i + 1}. {h.title}
            </Text>
            <Text variant="small" color="textMuted">
              {h.body}
            </Text>
          </View>
        </View>
      ))}
      <View style={[styles.note, { backgroundColor: t.surfaceAlt }]}>
        <Icon name="information-circle" size={18} color="textMuted" />
        <Text variant="small" color="textMuted" style={{ flex: 1 }}>
          Vendors never pay runners. Campus Hub keeps {Math.round((1 - RUNNER_SHARE) * 100)}% of the fee for payment processing, insurance and support.
        </Text>
      </View>
    </View>
  );

  return (
    <JoinPage
      eyebrow="Campus Runners"
      title="Earn between lectures"
      subtitle="Deliver from campus vendors to hostels and faculties, on your own hours. Verified students only."
      photo={photos.campusAerial}
      aside={aside}>
      {sent ? (
        <Submitted
          title="You’re on the list!"
          body="Thanks for applying. Here’s what happens next:"
          steps={['We’ll text you within 48 hours to confirm', '30-minute training at Student Affairs — Thursday, 4 PM', 'Collect your Campus Runner bag, add your bank account and go live']}
          primary={{ label: 'Back to Campus Hub', onPress: () => router.replace('/') }}
          secondary={{ label: 'How Campus Hub works', onPress: () => router.push('/welcome') }}
        />
      ) : (
        <>
          <Text variant="h2">Apply to run</Text>

          <View style={[styles.account, { backgroundColor: t.surfaceAlt }]}>
            <Avatar initials={me.initials} photo={photos.tobi} size={40} />
            <View style={{ flex: 1 }}>
              <Text variant="bodyStrong">
                {me.firstName} {me.lastName}
              </Text>
              <Text variant="small" color="textMuted">
                {me.department} · {me.level}
              </Text>
            </View>
            <Badge label="Verified student" tone="success" icon="shield-checkmark" />
          </View>

          <Group label="Where you’ll run" hint="Pick the hostels and spots you can reach quickly">
            {ZONES.map((z) => (
              <Chip key={z} label={z} icon="location-outline" selected={zones.includes(z)} onPress={() => toggle(zones, setZones, z)} />
            ))}
          </Group>

          <Group label="When you’re free">
            {SHIFTS.map((s) => (
              <Chip key={s} label={s} selected={shifts.includes(s)} onPress={() => toggle(shifts, setShifts, s)} />
            ))}
          </Group>
          <Group label="Days">
            {DAYS.map((d) => (
              <Chip key={d} label={d} selected={days.includes(d)} onPress={() => toggle(days, setDays, d)} />
            ))}
          </Group>

          <View style={{ gap: 8 }}>
            <Text variant="smallStrong">How you’ll move</Text>
            <Segmented<Transport>
              value={transport}
              onChange={setTransport}
              options={[
                { key: 'foot', label: 'On foot', icon: 'walk' },
                { key: 'bicycle', label: 'Bicycle', icon: 'bicycle' },
                { key: 'bike', label: 'Motorbike', icon: 'speedometer' },
              ]}
            />
          </View>

          <Field
            label="Phone for dispatch"
            value={phone}
            onChangeText={setPhone}
            placeholder="0803 123 4567"
            keyboardType="phone-pad"
            hint="New jobs come as a push and an SMS, so you don’t miss one on a bad network."
          />

          <View style={{ gap: 12 }}>
            <Agree value={codeRule} onChange={setCodeRule}>
              I’ll scan the seal at pickup and only hand over a bag whose seal is intact.
            </Agree>
            <Agree value={care} onChange={setCare}>
              I’ll keep bags upright and never open one. I understand a broken seal pauses my account.
            </Agree>
          </View>

          <View style={[styles.note, { backgroundColor: t.surfaceAlt }]}>
            <Icon name="card" size={18} color="textMuted" />
            <Text variant="small" color="textMuted" style={{ flex: 1 }}>
              You’ll add your bank account after approval. We only pay into an account in your own name — the same name as your student ID.
            </Text>
          </View>

          <Button
            title="Send application"
            variant="brand"
            size="lg"
            full
            iconRight="arrow-forward"
            disabled={!ready}
            onPress={() => {
              const { firstName, lastName } = useProfile.getState();
              useOps.getState().apply({
                kind: 'runner',
                name: `${firstName} ${lastName}`,
                detail: `${me.department} · ${me.level} · ${transport === 'foot' ? 'on foot' : transport === 'bicycle' ? 'bicycle' : 'motorbike'} · ${zones.join(', ')}`,
              });
              setSent(true);
            }}
          />
          {!ready && (
            <Text variant="small" color="textFaint" center>
              Pick at least one zone, time and day, add your number and agree to both promises.
            </Text>
          )}
        </>
      )}
    </JoinPage>
  );
}

function Group({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <View style={{ gap: 8 }}>
      <View>
        <Text variant="smallStrong">{label}</Text>
        {hint && (
          <Text variant="small" color="textMuted">
            {hint}
          </Text>
        )}
      </View>
      <View style={styles.wrap}>{children}</View>
    </View>
  );
}

function Agree({ value, onChange, children }: { value: boolean; onChange: (v: boolean) => void; children: ReactNode }) {
  return (
    <View style={styles.row}>
      <Text style={{ flex: 1 }}>{children}</Text>
      <Toggle value={value} onValueChange={onChange} />
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  earn: { padding: 18, gap: 6, borderRadius: radius.xl },
  num: { width: 40, height: 40, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  note: { flexDirection: 'row', gap: 10, padding: 12, borderRadius: radius.lg, alignItems: 'flex-start' },
  account: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: radius.lg },
});
