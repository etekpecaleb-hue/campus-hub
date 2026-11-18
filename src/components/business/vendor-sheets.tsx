import { router } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Icon, type IconName } from '@/components/ui/icon';
import { Sheet, SheetSection } from '@/components/ui/sheet';
import { Tap } from '@/components/ui/tap';
import { Text } from '@/components/ui/text';
import { toast } from '@/components/ui/toast';
import { payouts, reviews } from '@/data/business';
import { naira } from '@/lib/format';
import { useBusiness, type StaffRole } from '@/store/business';
import { radius } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

type Item = { icon: IconName; title: string; detail: string; onPress?: () => void };

/** The vendor's bell: new orders first, then the latest reviews and payout. */
export function VendorNotificationsSheet({ onClose }: { onClose: () => void }) {
  const t = useTheme();
  const orders = useBusiness((s) => s.orders);
  const go = (path: '/business/orders' | '/business/payouts') => {
    onClose();
    router.push(path);
  };
  const fresh = orders.filter((o) => o.status === 'new');
  const items: Item[] = [
    ...fresh.map((o) => ({
      icon: 'receipt' as IconName,
      title: `New order ${o.code}`,
      detail: `${o.customer.name} · ${o.lines.reduce((n, l) => n + l.qty, 0)} items · ${naira(o.total)}`,
      onPress: () => go('/business/orders'),
    })),
    ...reviews.slice(0, 2).map((r) => ({ icon: 'star' as IconName, title: `${'★'.repeat(r.stars)} from ${r.name}`, detail: `“${r.text}” · ${r.when}` })),
    ...payouts.slice(0, 1).map((p) => ({ icon: 'wallet' as IconName, title: `Payout ${p.status.toLowerCase()} · ${p.date}`, detail: `${p.orders} orders · ${naira(p.gross)} in sales`, onPress: () => go('/business/payouts') })),
  ];
  return (
    <Sheet title="Notifications" onClose={onClose}>
      {fresh.length === 0 && (
        <Text variant="small" color="textMuted">
          No new orders right now — they appear here and ping your phone the moment they come in.
        </Text>
      )}
      {items.map((i) => (
        <Tap key={`${i.title}-${i.detail}`} scaleTo={0.99} disabled={!i.onPress} onPress={i.onPress} style={styles.row}>
          <View style={[styles.icon, { backgroundColor: t.primarySoft }]}>
            <Icon name={i.icon} size={18} color="primary" />
          </View>
          <View style={{ flex: 1 }}>
            <Text variant="bodyStrong">{i.title}</Text>
            <Text variant="small" color="textMuted" numberOfLines={2}>
              {i.detail}
            </Text>
          </View>
          {i.onPress && <Icon name="chevron-forward" size={16} color="textFaint" />}
        </Tap>
      ))}
    </Sheet>
  );
}

const ROLES: { role: StaffRole; detail: string }[] = [
  { role: 'Cashier', detail: 'Accepts orders and hands bags to runners. No menu or money.' },
  { role: 'Kitchen', detail: 'Sees orders to prepare, and updates the menu and stock.' },
  { role: 'Manager', detail: 'Everything except payouts and your bank account.' },
];

/** Invite someone to help run the store. They join with a code sent by SMS and only see what their role allows. */
export function InviteStaffSheet({ onClose }: { onClose: () => void }) {
  const t = useTheme();
  const inviteStaff = useBusiness((s) => s.inviteStaff);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [role, setRole] = useState<StaffRole>('Cashier');
  const digits = phone.replace(/\D/g, '').replace(/^0/, '');
  const phoneOk = /^[789][01]\d{8}$/.test(digits);
  const phoneError = digits.length >= 10 && !phoneOk ? 'Enter a Nigerian mobile number, like 803 123 4567' : undefined;

  const send = () => {
    inviteStaff({ name: name.trim(), phone: `+234${digits}`, role });
    toast(`Invited ${name.trim()} — they’ll get a join code by SMS`, '👥');
    onClose();
  };

  return (
    <Sheet title="Add staff" onClose={onClose} footer={<Button title="Send invite" icon="paper-plane" variant="brand" full disabled={!name.trim() || !phoneOk} onPress={send} />}>
      <Field label="Name" value={name} onChangeText={setName} placeholder="e.g. Kunle" maxLength={40} />
      <Field label="Phone number" value={phone} onChangeText={setPhone} prefix="+234" placeholder="803 123 4567" keyboardType="phone-pad" maxLength={13} error={phoneError} />
      <SheetSection title="Role">
        {ROLES.map((r) => {
          const on = role === r.role;
          return (
            <Tap key={r.role} scaleTo={0.99} onPress={() => setRole(r.role)} accessibilityRole="radio" accessibilityState={{ selected: on }} style={[styles.role, { borderColor: on ? t.primary : t.border }]}>
              <View style={{ flex: 1 }}>
                <Text variant="bodyStrong">{r.role}</Text>
                <Text variant="small" color="textMuted">
                  {r.detail}
                </Text>
              </View>
              <Icon name={on ? 'radio-button-on' : 'radio-button-off'} size={22} color={on ? 'primary' : 'textMuted'} />
            </Tap>
          );
        })}
      </SheetSection>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 6 },
  icon: { width: 38, height: 38, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  role: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: radius.lg, borderWidth: 1 },
});
