import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';

import { PAYMENT_OPTIONS } from '@/components/pay/payment';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Icon } from '@/components/ui/icon';
import { Sheet, SheetSection } from '@/components/ui/sheet';
import { Tap } from '@/components/ui/tap';
import { Text } from '@/components/ui/text';
import { toast } from '@/components/ui/toast';
import { useNow } from '@/hooks/use-now';
import { zonedDate } from '@/lib/clock';
import { brandOf, luhnValid, usePayments } from '@/store/payments';
import { radius } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

/** "4084084084084081" → "4084 0840 8408 4081" */
const groups = (digits: string) => digits.replace(/(\d{4})(?=\d)/g, '$1 ');

/** How you pay: what checkout starts on, saved cards, and adding one. */
export function PaymentMethodsSheet({ onClose }: { onClose: () => void }) {
  const t = useTheme();
  const cards = usePayments((s) => s.cards);
  const defaultId = usePayments((s) => s.defaultCardId);
  const preferred = usePayments((s) => s.preferred);
  const setPreferred = usePayments((s) => s.setPreferred);
  const setDefaultCard = usePayments((s) => s.setDefaultCard);
  const removeCard = usePayments((s) => s.removeCard);
  const addCard = usePayments((s) => s.addCard);
  const now = useNow(60_000);
  const [adding, setAdding] = useState(false);
  const [number, setNumber] = useState('');
  const [expiry, setExpiry] = useState('');

  const digits = number.replace(/\D/g, '');
  const numberError = digits.length >= 13 && !luhnValid(digits) ? 'That card number doesn’t look right — check it again' : undefined;
  const today = zonedDate(now);
  const [mm, yy] = expiry.split('/').map(Number);
  const expiryValid = /^(0[1-9]|1[0-2])\/\d{2}$/.test(expiry) && (2000 + yy > today.getFullYear() || (2000 + yy === today.getFullYear() && mm >= today.getMonth() + 1));
  const expiryError = expiry.length === 5 && !expiryValid ? 'That card has expired or the date is wrong' : undefined;
  const ready = digits.length >= 13 && !numberError && expiryValid;

  const onExpiry = (v: string) => {
    const d = v.replace(/\D/g, '').slice(0, 4);
    setExpiry(d.length > 2 ? `${d.slice(0, 2)}/${d.slice(2)}` : d);
  };

  const save = () => {
    addCard({ brand: brandOf(digits), last4: digits.slice(-4), expiry });
    toast(`${brandOf(digits)} •••• ${digits.slice(-4)} saved`, '💳');
    setNumber('');
    setExpiry('');
    setAdding(false);
  };

  return (
    <Sheet title="Payment methods" onClose={onClose}>
      <SheetSection title="Checkout starts with">
        <View style={[styles.box, { borderColor: t.border }]}>
          {PAYMENT_OPTIONS.map((p, i) => {
            const on = preferred === p.key;
            return (
              <Tap
                key={p.key}
                scaleTo={0.99}
                onPress={() => setPreferred(p.key)}
                accessibilityRole="radio"
                accessibilityState={{ selected: on }}
                style={[styles.option, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: t.border }]}>
                <Icon name={p.icon} size={20} color={on ? 'primary' : 'textMuted'} />
                <Text variant="bodyStrong" style={{ flex: 1 }}>
                  {p.title}
                </Text>
                <View style={[styles.radio, { borderColor: on ? t.primary : t.border }]}>{on && <View style={[styles.dot, { backgroundColor: t.primary }]} />}</View>
              </Tap>
            );
          })}
        </View>
      </SheetSection>

      <SheetSection title={`Saved cards · ${cards.length}`}>
        {cards.length === 0 && (
          <Text variant="small" color="textMuted">
            No saved cards. Add one, or pay by transfer or USSD at checkout.
          </Text>
        )}
        {cards.map((c) => {
          const isDefault = c.id === defaultId;
          return (
            <View key={c.id} style={[styles.card, { backgroundColor: t.surfaceAlt }]}>
              <View style={[styles.brand, { backgroundColor: t.inverse }]}>
                <Text variant="caption" style={{ color: t.onInverse, fontSize: 9, letterSpacing: 0.3 }}>
                  {c.brand}
                </Text>
              </View>
              <View style={{ flex: 1 }}>
                <Text variant="bodyStrong">•••• {c.last4}</Text>
                <Text variant="small" color="textMuted">
                  Expires {c.expiry}
                </Text>
              </View>
              {isDefault ? (
                <Badge label="Default" tone="success" />
              ) : (
                <Button title="Make default" size="sm" variant="ghost" onPress={() => setDefaultCard(c.id)} />
              )}
              <Tap
                onPress={() => {
                  removeCard(c.id);
                  toast(`${c.brand} •••• ${c.last4} removed`, '🗑️', { label: 'Undo', onPress: () => addCard({ brand: c.brand, last4: c.last4, expiry: c.expiry }) });
                }}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel={`Remove card ending ${c.last4}`}>
                <Icon name="trash-outline" size={18} color="textMuted" />
              </Tap>
            </View>
          );
        })}

        {adding ? (
          <Animated.View entering={FadeIn.duration(180)} style={{ gap: 12 }}>
            <Field
              label="Card number"
              value={groups(digits)}
              onChangeText={(v) => setNumber(v.replace(/\D/g, '').slice(0, 19))}
              placeholder="0000 0000 0000 0000"
              keyboardType="number-pad"
              error={numberError}
              suffix={digits.length >= 4 ? brandOf(digits) : undefined}
            />
            <Field label="Expiry" value={expiry} onChangeText={onExpiry} placeholder="MM/YY" keyboardType="number-pad" maxLength={5} error={expiryError} />
            <View style={[styles.note, { backgroundColor: t.surfaceAlt }]}>
              <Icon name="lock-closed" size={14} color="success" />
              <Text variant="small" color="textMuted" style={{ flex: 1 }}>
                Secured by Paystack. Campus Hub only keeps the last 4 digits; your bank confirms with a code the first time you pay.
              </Text>
            </View>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <Button title="Cancel" variant="secondary" onPress={() => setAdding(false)} style={{ flex: 1 }} />
              <Button title="Save card" icon="card" variant="brand" disabled={!ready} onPress={save} style={{ flex: 1 }} />
            </View>
          </Animated.View>
        ) : (
          <Button title="Add a card" icon="add" variant="secondary" onPress={() => setAdding(true)} />
        )}
      </SheetSection>

      <SheetSection title="Also at checkout">
        <Text variant="small" color="textMuted">
          Bank transfer gives you a one-time account number for each payment, and USSD lets you pay by dialling a code — no data needed. Nothing to save for either.
        </Text>
      </SheetSection>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  box: { borderWidth: StyleSheet.hairlineWidth, borderRadius: radius.lg, overflow: 'hidden' },
  option: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14 },
  radio: { width: 22, height: 22, borderRadius: 11, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  dot: { width: 10, height: 10, borderRadius: 5 },
  card: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: radius.lg },
  brand: { width: 48, height: 32, borderRadius: 6, alignItems: 'center', justifyContent: 'center' },
  note: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, padding: 10, borderRadius: radius.md },
});
