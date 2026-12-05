import { ActivityIndicator, StyleSheet, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';

import { Card } from '@/components/ui/card';
import { Icon, type IconName } from '@/components/ui/icon';
import { Divider } from '@/components/ui/layout';
import { Tap } from '@/components/ui/tap';
import { Text } from '@/components/ui/text';
import { naira } from '@/lib/format';
import type { PayStep } from '@/lib/payments';
import type { PaymentMethod } from '@/store/orders';
import { usePayments } from '@/store/payments';
import { radius } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

export const PAYMENT_OPTIONS: { key: PaymentMethod; title: string; detail: string; icon: IconName }[] = [
  { key: 'card', title: 'Debit card', detail: 'Verve •••• 4821', icon: 'card-outline' },
  { key: 'transfer', title: 'Bank transfer', detail: 'Pay into a one-time account number', icon: 'swap-horizontal-outline' },
  { key: 'ussd', title: 'USSD', detail: 'Dial a code — works without internet', icon: 'keypad-outline' },
];

export const paymentTitle = (key: PaymentMethod) => PAYMENT_OPTIONS.find((p) => p.key === key)?.title ?? 'Card';

/** Card / transfer / USSD radio list used by every checkout (orders, tickets, dues). */
export function PaymentPicker({ value, onChange }: { value: PaymentMethod; onChange: (key: PaymentMethod) => void }) {
  const t = useTheme();
  // The card row shows your default saved card (Profile → Payment methods).
  const cards = usePayments((s) => s.cards);
  const defaultId = usePayments((s) => s.defaultCardId);
  const card = cards.find((c) => c.id === defaultId);
  return (
    <Card padded={false}>
      {PAYMENT_OPTIONS.map((p, i) => {
        const selected = p.key === value;
        return (
          <View key={p.key}>
            {i > 0 && <Divider style={{ marginLeft: 64 }} />}
            <Tap onPress={() => onChange(p.key)} scaleTo={0.99} style={styles.payRow} accessibilityRole="radio" aria-checked={selected}>
              <View style={[styles.payIcon, { backgroundColor: selected ? t.primarySoft : t.surfaceAlt }]}>
                <Icon name={p.icon} size={20} color={selected ? 'primary' : 'textMuted'} />
              </View>
              <View style={{ flex: 1 }}>
                <Text variant="bodyStrong">{p.title}</Text>
                <Text variant="small" color="textMuted">
                  {p.key === 'card' ? (card ? `${card.brand} •••• ${card.last4}` : 'Enter your card details') : p.detail}
                </Text>
              </View>
              <View style={[styles.radio, { borderColor: selected ? t.primary : t.border }]}>
                {selected && <Animated.View entering={FadeIn.duration(220)} style={[styles.radioDot, { backgroundColor: t.primary }]} />}
              </View>
            </Tap>
          </View>
        );
      })}
    </Card>
  );
}

/** `authorizing` only happens with real payments: the Paystack window is open over the app. */
export type PayStage = 'idle' | 'processing' | 'authorizing' | 'success';

/** The overlay stage for a step reported by `payments.pay` (lib/payments). */
export const stageFor = (step: PayStep): PayStage => (step === 'authorizing' ? 'authorizing' : 'processing');

/** Full-screen "Confirming payment…" → big tick overlay. Renders nothing while idle. */
export function PaymentOverlay({ stage, amount, method, done }: { stage: PayStage; amount: number; method: PaymentMethod; done: string }) {
  const t = useTheme();
  if (stage === 'idle') return null;
  return (
    <Animated.View entering={FadeIn.duration(150)} style={[styles.overlay, { backgroundColor: t.overlay }]}>
      <Animated.View entering={FadeIn.duration(220)} style={[styles.payCard, { backgroundColor: t.surface }]}>
        {stage === 'processing' ? (
          <>
            <ActivityIndicator size="large" color={t.trust} />
            <Text variant="h3">Confirming payment…</Text>
            <Text variant="small" color="textMuted" center>
              {naira(amount)} · {paymentTitle(method)}
            </Text>
          </>
        ) : stage === 'authorizing' ? (
          <>
            <View style={[styles.lock, { backgroundColor: t.trustSoft }]}>
              <Icon name="lock-closed" size={26} color="trust" />
            </View>
            <Text variant="h3" center>
              Finish paying with Paystack
            </Text>
            <Text variant="small" color="textMuted" center>
              {naira(amount)} · {paymentTitle(method)}. Your money is held by Campus Hub until your order is complete.
            </Text>
          </>
        ) : (
          <>
            <Animated.View entering={FadeIn.duration(220)} style={[styles.check, { backgroundColor: t.success }]}>
              <Icon name="checkmark" size={44} tint="#fff" />
            </Animated.View>
            <Text variant="h2">{amount > 0 ? `Paid ${naira(amount)}` : 'You’re in!'}</Text>
            <Text variant="small" color="textMuted" center>
              {done}
            </Text>
          </>
        )}
      </Animated.View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  payRow: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14 },
  payIcon: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  radio: { width: 22, height: 22, borderRadius: 11, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  radioDot: { width: 11, height: 11, borderRadius: 6 },
  overlay: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center', padding: 32, zIndex: 50 },
  payCard: { width: '100%', maxWidth: 320, borderRadius: radius.xxl, padding: 28, alignItems: 'center', gap: 12 },
  check: { width: 84, height: 84, borderRadius: 42, alignItems: 'center', justifyContent: 'center' },
  lock: { width: 56, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center' },
});
