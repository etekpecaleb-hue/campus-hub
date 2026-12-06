import { ScrollView, StyleSheet, View } from 'react-native';

import { Chip } from '@/components/ui/chip';
import { Field } from '@/components/ui/field';
import { Stepper } from '@/components/ui/stepper';
import { Text } from '@/components/ui/text';
import { campus } from '@/data/campus';
import { campusDayKey, campusInstant, campusWhen, timeLabel, type CampusDay, type TierInput } from '@/lib/tickets';

/** Start times organisers pick from: every half hour, 7 AM to 11:30 PM (campus time). */
export const TIMES = Array.from({ length: 34 }, (_, i) => 7 * 60 + i * 30);

export type When = { day: string; minutes: number };

export const whenToIso = (w: When, days: CampusDay[]) => {
  const day = days.find((d) => d.key === w.day);
  return day ? new Date(campusInstant(day.midnight, w.minutes, campus.utcOffsetMin)).toISOString() : null;
};

export const whenFromIso = (iso: string): When => {
  const ms = Date.parse(iso);
  return { day: campusDayKey(ms, campus.utcOffsetMin), minutes: campusWhen(ms, campus.utcOffsetMin).minutes };
};

/** A campus day and a half-hour, as two rows of chips (no fiddly date fields on phones). */
export function WhenPicker({ label, value, days, onChange }: { label: string; value: When; days: CampusDay[]; onChange: (w: When) => void }) {
  return (
    <View style={{ gap: 8 }}>
      <Text variant="smallStrong" color="textMuted">
        {label}
      </Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
        {days.map((d) => (
          <Chip key={d.key} label={d.label} selected={value.day === d.key} onPress={() => onChange({ ...value, day: d.key })} />
        ))}
      </ScrollView>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
        {TIMES.map((m) => (
          <Chip key={m} label={timeLabel(m)} selected={value.minutes === m} onPress={() => onChange({ ...value, minutes: m })} />
        ))}
      </ScrollView>
    </View>
  );
}

/** A ticket type while it's being written: amounts as typed, sale times as picks. */
export type TierDraft = {
  key: string;
  id?: string;
  name: string;
  price: string;
  seats: string;
  perks: string;
  maxPerOrder: number;
  opens: When | null;
  closes: When | null;
};

export const blankTier = (key: string, name = 'Regular'): TierDraft => ({ key, name, price: '', seats: '', perks: '', maxPerOrder: 4, opens: null, closes: null });

const digits = (v: string) => v.replace(/[^\d]/g, '');

/** Problems the server would refuse anyway, said before sending. Null when it looks right. */
export function tierProblem(t: TierDraft, capacity: number): string | null {
  const price = Number(digits(t.price) || '0');
  if (!t.name.trim()) return 'Name each ticket type.';
  if (price > 0 && price < 100) return 'Tickets are free or at least ₦100.';
  if (t.seats && (Number(digits(t.seats)) < 1 || Number(digits(t.seats)) > capacity)) return 'A ticket type can’t have more seats than the event.';
  return null;
}

export function tierInput(t: TierDraft, days: CampusDay[]): TierInput {
  return {
    ...(t.id ? { id: t.id } : {}),
    name: t.name.trim(),
    price_kobo: Number(digits(t.price) || '0') * 100,
    perks: t.perks.trim(),
    quantity: t.seats ? Number(digits(t.seats)) : null,
    sales_start: t.opens ? whenToIso(t.opens, days) : null,
    sales_end: t.closes ? whenToIso(t.closes, days) : null,
    max_per_order: t.maxPerOrder,
  };
}

/** One ticket type's fields: name, price, seats, perks, per-order limit and when sales open and close. */
export function TierFields({ value, onChange, days, defaultWhen }: { value: TierDraft; onChange: (t: TierDraft) => void; days: CampusDay[]; defaultWhen: When }) {
  const set = (patch: Partial<TierDraft>) => onChange({ ...value, ...patch });
  return (
    <View style={{ gap: 12 }}>
      <Field label="Ticket name" value={value.name} onChangeText={(name) => set({ name })} placeholder="e.g. Regular, VIP, Early bird" maxLength={40} />
      <View style={styles.pair}>
        <View style={{ flex: 1 }}>
          <Field label="Price (₦)" value={value.price} onChangeText={(price) => set({ price: digits(price) })} placeholder="0 = free" keyboardType="number-pad" maxLength={7} />
        </View>
        <View style={{ flex: 1 }}>
          <Field label="Seats (optional)" value={value.seats} onChangeText={(seats) => set({ seats: digits(seats) })} placeholder="Shares the event’s" keyboardType="number-pad" maxLength={5} />
        </View>
      </View>
      <Field label="What it includes (optional)" value={value.perks} onChangeText={(perks) => set({ perks })} placeholder="e.g. Front rows and a drink" maxLength={120} />
      <View style={styles.between}>
        <Text variant="small" color="textMuted" style={{ flex: 1 }}>
          Most per order
        </Text>
        <Stepper
          size="sm"
          removable={false}
          value={value.maxPerOrder}
          onIncrement={() => set({ maxPerOrder: Math.min(10, value.maxPerOrder + 1) })}
          onDecrement={() => set({ maxPerOrder: Math.max(1, value.maxPerOrder - 1) })}
        />
      </View>
      <View style={{ gap: 8 }}>
        <View style={styles.chips}>
          <Chip label="Sales open now" selected={!value.opens} onPress={() => set({ opens: null })} />
          <Chip label="Open sales later" selected={!!value.opens} onPress={() => set({ opens: value.opens ?? { day: days[0].key, minutes: 12 * 60 } })} />
        </View>
        {value.opens && <WhenPicker label="Sales open" value={value.opens} days={days} onChange={(opens) => set({ opens })} />}
        <View style={styles.chips}>
          <Chip label="Sell until it ends" selected={!value.closes} onPress={() => set({ closes: null })} />
          <Chip label="Stop sales earlier" selected={!!value.closes} onPress={() => set({ closes: value.closes ?? defaultWhen })} />
        </View>
        {value.closes && <WhenPicker label="Sales close" value={value.closes} days={days} onChange={(closes) => set({ closes })} />}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  chips: { flexDirection: 'row', gap: 8, flexWrap: 'nowrap' },
  pair: { flexDirection: 'row', gap: 12 },
  between: { flexDirection: 'row', alignItems: 'center', gap: 12 },
});
