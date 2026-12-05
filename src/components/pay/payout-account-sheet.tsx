import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';

import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Icon } from '@/components/ui/icon';
import { Divider } from '@/components/ui/layout';
import { Sheet, SheetSection } from '@/components/ui/sheet';
import { Tap } from '@/components/ui/tap';
import { Text } from '@/components/ui/text';
import { toast } from '@/components/ui/toast';
import { messageOf } from '@/lib/payments';
import { listBanks, resolveAccount, savePayoutAccount, type Bank, type PayoutParty, type SavedAccount } from '@/lib/payments/payouts';
import { radius } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

/**
 * Live payments: add or change where a store's or runner's money goes. Pick the bank, type the
 * account number, Paystack confirms the name on the account, save. Campus Hub keeps only the last
 * 4 digits and Paystack's recipient code.
 */
export function PayoutAccountSheet({ party, onClose, onSaved }: { party: PayoutParty; onClose: () => void; onSaved?: (account: SavedAccount) => void }) {
  const t = useTheme();
  const [banks, setBanks] = useState<Bank[] | null>(null);
  const [loadError, setLoadError] = useState('');
  const [query, setQuery] = useState('');
  const [bank, setBank] = useState<Bank | null>(null);
  const [digits, setDigits] = useState('');
  // The confirmed name, for the bank and number it was confirmed for (typing on makes it stale).
  const [confirmed, setConfirmed] = useState<{ key: string; name: string } | null>(null);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let live = true;
    listBanks(party).then(
      (list) => live && setBanks(list),
      (e) => live && setLoadError(messageOf(e)),
    );
    return () => {
      live = false;
    };
  }, []);

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (banks ?? []).filter((b) => !q || b.name.toLowerCase().includes(q)).slice(0, 6);
  }, [banks, query]);

  const key = bank ? `${bank.code}:${digits}` : '';
  const name = confirmed && confirmed.key === key ? confirmed.name : null;

  const check = async (b: Bank | null, number: string) => {
    setError('');
    if (!b || number.length !== 10) return;
    setChecking(true);
    try {
      setConfirmed({ key: `${b.code}:${number}`, name: await resolveAccount(party, b.code, number) });
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setChecking(false);
    }
  };

  const save = async () => {
    if (!bank || !name) return;
    setSaving(true);
    try {
      const account = await savePayoutAccount(party, bank.code, digits);
      toast(`Payouts now go to ${account.bankName} •••• ${account.last4}`, '🏦');
      onSaved?.(account);
      onClose();
    } catch (e) {
      setError(messageOf(e));
      setSaving(false);
    }
  };

  return (
    <Sheet
      title="Payout account"
      onClose={onClose}
      footer={<Button title="Save account" icon="lock-closed" full disabled={!name || checking} loading={saving} onPress={save} />}>
      <SheetSection title="Bank">
        {bank ? (
          <View style={[styles.row, styles.box, { borderColor: t.border, backgroundColor: t.surface }]}>
            <Icon name="business" size={18} color="primary" />
            <Text variant="bodyStrong" style={{ flex: 1 }}>
              {bank.name}
            </Text>
            <Tap
              onPress={() => {
                setBank(null);
                setError('');
              }}
              hitSlop={8}
              accessibilityRole="button">
              <Text variant="smallStrong" color="primary">
                Change
              </Text>
            </Tap>
          </View>
        ) : (
          <View style={{ gap: 8 }}>
            <Field label="Find your bank" value={query} onChangeText={setQuery} placeholder="e.g. GTBank, Opay, Access" />
            {!banks && !loadError && <ActivityIndicator color={t.primary} style={{ paddingVertical: 12 }} />}
            {!!loadError && (
              <Text variant="small" color="danger">
                {loadError}
              </Text>
            )}
            {banks && (
              <View style={[styles.list, { borderColor: t.border, backgroundColor: t.surfaceSolid }]}>
                {matches.length === 0 ? (
                  <Text variant="small" color="textMuted" style={{ padding: 14 }}>
                    No bank matches “{query}”.
                  </Text>
                ) : (
                  matches.map((b, i) => (
                    <View key={b.code}>
                      {i > 0 && <Divider />}
                      <Tap
                        onPress={() => {
                          setBank(b);
                          check(b, digits);
                        }}
                        scaleTo={0.99}
                        style={styles.bankRow}
                        accessibilityRole="button">
                        <Text variant="body">{b.name}</Text>
                      </Tap>
                    </View>
                  ))
                )}
              </View>
            )}
          </View>
        )}
      </SheetSection>

      <SheetSection title="Account number">
        <Field
          label="10-digit account number (NUBAN)"
          value={digits}
          keyboardType="number-pad"
          maxLength={10}
          placeholder="0123456789"
          error={error || undefined}
          onChangeText={(v) => {
            const next = v.replace(/\D/g, '').slice(0, 10);
            setDigits(next);
            check(bank, next);
          }}
        />
        {checking && (
          <View style={styles.row}>
            <ActivityIndicator size="small" color={t.trust} />
            <Text variant="small" color="textMuted">
              Checking the name with your bank…
            </Text>
          </View>
        )}
        {name && !checking && (
          <Animated.View entering={FadeIn.duration(220)} style={[styles.row, styles.box, { backgroundColor: t.trustSoft, borderColor: 'transparent' }]}>
            <Icon name="shield-checkmark" size={18} color="trust" />
            <View style={{ flex: 1 }}>
              <Text variant="bodyStrong">{name}</Text>
              <Text variant="small" color="textMuted">
                Name confirmed by Paystack
              </Text>
            </View>
          </Animated.View>
        )}
      </SheetSection>

      <View style={[styles.row, { alignItems: 'flex-start' }]}>
        <Icon name="lock-closed" size={16} color="trust" />
        <Text variant="small" color="textMuted" style={{ flex: 1 }}>
          Campus Hub keeps only the last 4 digits; Paystack holds the rest. To protect your money, a changed account starts receiving payouts 24 hours later.
        </Text>
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  box: { borderWidth: 1, borderRadius: radius.lg, paddingHorizontal: 14, paddingVertical: 12 },
  list: { borderWidth: 1, borderRadius: radius.lg, overflow: 'hidden' },
  bankRow: { paddingHorizontal: 14, paddingVertical: 12 },
});
