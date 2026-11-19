import { router } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import { JoinPage, Submitted } from '@/components/landing/join-page';
import { Button } from '@/components/ui/button';
import { Chip } from '@/components/ui/chip';
import { Field } from '@/components/ui/field';
import { Icon, type IconName } from '@/components/ui/icon';
import { Text } from '@/components/ui/text';
import { Toggle } from '@/components/ui/toggle';
import { COMMISSION_RATE } from '@/data/business';
import { places } from '@/data/campus';
import { photos } from '@/data/photos';
import { categories, type CategoryId } from '@/data/vendors';
import { isValidNgPhone } from '@/lib/phone';
import { useOps } from '@/store/ops';
import { radius } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

const PERKS: { icon: IconName; title: string; body: string }[] = [
  { icon: 'receipt', title: `${Math.round(COMMISSION_RATE * 100)}% per completed order — nothing else`, body: 'No sign-up fee, no monthly fee. If you don’t sell, you don’t pay.' },
  { icon: 'shield-checkmark', title: 'Paid when the student confirms', body: 'The money is already held when you start cooking — no fake transfer alerts, no “I’ll pay later”.' },
  { icon: 'bicycle', title: 'Runners are on us', body: 'Campus Runners are paid by Campus Hub from the delivery fee. You just hand over the sealed bag.' },
  { icon: 'stats-chart', title: 'Your own dashboard', body: 'Live orders, menu and sold-out switches, opening hours per day, ads and daily payouts.' },
];

/** Where stalls are: the food court and hostel shops first, then the gate, the pitches and the faculties. */
const SPOTS = [...(['food', 'hostel', 'gate', 'sports', 'academic'] as const).flatMap((k) => places.filter((p) => p.kind === k).map((p) => p.name)), 'Off campus · I deliver'];

export default function VendorApplication() {
  const t = useTheme();
  const [business, setBusiness] = useState('');
  const [sells, setSells] = useState<CategoryId[]>(['food']);
  const [where, setWhere] = useState('Food Court');
  const [owner, setOwner] = useState('');
  const [phone, setPhone] = useState('');
  const [cac, setCac] = useState('');
  const [student, setStudent] = useState(false);
  const [pickup, setPickup] = useState(true);
  const [delivery, setDelivery] = useState(true);
  const [sent, setSent] = useState(false);

  const ready = business.trim().length > 2 && owner.trim().split(/\s+/).length >= 2 && isValidNgPhone(phone) && sells.length > 0 && (pickup || delivery);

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
      <Button title="Preview the vendor dashboard" icon="eye-outline" variant="secondary" onPress={() => router.push('/business')} />
    </View>
  );

  return (
    <JoinPage
      eyebrow="Vendors"
      title="Sell to the whole campus"
      subtitle="Food spots, printers, laundries, salons, gadget and book stores — get orders from thousands of verified students."
      photo={photos.suya}
      aside={aside}>
      {sent ? (
        <Submitted
          title="Application received"
          body={`Thanks, ${owner.trim().split(/\s+/)[0]}. Here’s what happens next:`}
          steps={[
            'We call you within 48 hours',
            'A quick visit to verify your stall and photograph your menu',
            'Add your payout account, set your hours and go live',
          ]}
          primary={{ label: 'Preview your dashboard', onPress: () => router.push('/business') }}
          secondary={{ label: 'Back to home', onPress: () => router.push('/welcome') }}
        />
      ) : (
        <>
          <Text variant="h2">Apply as a vendor</Text>
          <Field label="Business name" value={business} onChangeText={setBusiness} placeholder="e.g. Mama T Snacks" />

          <Group label="What you sell">
            {categories.map((c) => (
              <Chip
                key={c.id}
                label={c.label}
                emoji={c.emoji}
                selected={sells.includes(c.id)}
                onPress={() => setSells((s) => (s.includes(c.id) ? s.filter((x) => x !== c.id) : [...s, c.id]))}
              />
            ))}
          </Group>

          <Group label="Where students find you">
            {SPOTS.map((s) => (
              <Chip key={s} label={s} icon="location-outline" selected={where === s} onPress={() => setWhere(s)} />
            ))}
          </Group>

          <View style={{ gap: 12 }}>
            <Text variant="smallStrong">How students get their orders</Text>
            <Switch value={pickup} onChange={setPickup} title="Pickup at my stall" detail="Students show a code at your counter" />
            <Switch value={delivery} onChange={setDelivery} title="Delivery by Campus Runners" detail="Runners are paid by Campus Hub — not by you" />
          </View>

          <Field label="Your full name" value={owner} onChangeText={setOwner} placeholder="As on your ID" />
          <Field
            label="Phone"
            value={phone}
            onChangeText={setPhone}
            placeholder="0803 123 4567"
            keyboardType="phone-pad"
            hint="Orders also ring here as an SMS when your data is off."
          />
          <Switch value={student} onChange={setStudent} title="I’m a student running this business" detail="We’ll link it to your verified student account" />
          <Field label="CAC registration number (optional)" value={cac} onChangeText={(v) => setCac(v.toUpperCase())} placeholder="e.g. BN 1234567" hint="Not required to start — informal businesses are welcome." />

          <View style={[styles.note, { backgroundColor: t.surfaceAlt }]}>
            <Icon name="card" size={18} color="textMuted" />
            <Text variant="small" color="textMuted" style={{ flex: 1 }}>
              You’ll add your payout account after the verification visit. Payouts only go to an account in the business or owner’s name.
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
              useOps.getState().apply({
                kind: 'vendor',
                name: business.trim(),
                detail: `${sells.map((id) => categories.find((c) => c.id === id)?.label ?? id).join(', ')} · ${where} · ${[pickup && 'pickup', delivery && 'delivery'].filter(Boolean).join(' and ')}`,
              });
              setSent(true);
            }}
          />
          {!ready && (
            <Text variant="small" color="textFaint" center>
              Add your business name, what you sell, your full name and a valid phone number.
            </Text>
          )}
        </>
      )}
    </JoinPage>
  );
}

function Group({ label, children }: { label: string; children: ReactNode }) {
  return (
    <View style={{ gap: 8 }}>
      <Text variant="smallStrong">{label}</Text>
      <View style={styles.wrap}>{children}</View>
    </View>
  );
}

function Switch({ value, onChange, title, detail }: { value: boolean; onChange: (v: boolean) => void; title: string; detail: string }) {
  return (
    <View style={styles.row}>
      <View style={{ flex: 1 }}>
        <Text variant="bodyStrong">{title}</Text>
        <Text variant="small" color="textMuted">
          {detail}
        </Text>
      </View>
      <Toggle value={value} onValueChange={onChange} />
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  icon: { width: 40, height: 40, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  note: { flexDirection: 'row', gap: 10, padding: 12, borderRadius: radius.lg, alignItems: 'flex-start' },
});
