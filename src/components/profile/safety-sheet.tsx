import { router } from 'expo-router';
import { Linking, StyleSheet, View } from 'react-native';

import { Avatar } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Chip } from '@/components/ui/chip';
import { Icon, type IconName } from '@/components/ui/icon';
import { Sheet, SheetSection } from '@/components/ui/sheet';
import { Tap } from '@/components/ui/tap';
import { Text } from '@/components/ui/text';
import { toast } from '@/components/ui/toast';
import { people } from '@/data/chat';
import { useChats } from '@/store/chats';
import { radius } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

const TIPS: { icon: IconName; text: string }[] = [
  { icon: 'card-outline', text: 'Pay inside Campus Hub. If a seller asks you to pay outside the app, refunds can’t cover you.' },
  { icon: 'people-outline', text: 'Meet sellers somewhere busy — the library, the Student Union, your hostel lobby — and bring a friend.' },
  { icon: 'shield-checkmark-outline', text: 'Only confirm a delivery when the bag’s seal is unbroken. A broken seal means a full refund.' },
  { icon: 'key-outline', text: 'Never share your sign-in code or PIN. Campus Hub staff will never ask for them.' },
  { icon: 'school-outline', text: '“Expo” — leaked exam papers — is always a scam, and against school rules. Report it.' },
];

const PROBLEMS = ['An order', 'A payment', 'Someone’s behaviour', 'A scam', 'A bug in the app', 'Something else'];

/** Safety & help from the profile: talk to support, report a problem, blocked people, tips, emergencies. */
export function SafetySheet({ onClose }: { onClose: () => void }) {
  const t = useTheme();
  const blocked = useChats((s) => s.blocked);
  const toggleBlock = useChats((s) => s.toggleBlock);
  const openSupport = useChats((s) => s.openSupport);
  const blockedIds = Object.keys(blocked).filter((id) => blocked[id]);

  const talk = (about?: string) => {
    onClose();
    router.push(`/chat/${openSupport(about)}`);
  };

  return (
    <Sheet title="Safety & help" onClose={onClose}>
      <SheetSection title="Get help">
        <Tap scaleTo={0.99} onPress={() => talk()} accessibilityRole="button" style={[styles.card, { backgroundColor: t.primarySoft }]}>
          <View style={[styles.icon, { backgroundColor: t.primary }]}>
            <Icon name="chatbubbles" size={20} tint="#fff" />
          </View>
          <View style={{ flex: 1 }}>
            <Text variant="bodyStrong">Chat with support</Text>
            <Text variant="small" color="textMuted">
              A real person · usually replies in 2 minutes, 7am–11pm
            </Text>
          </View>
          <Icon name="chevron-forward" size={16} color="textMuted" />
        </Tap>
      </SheetSection>

      <SheetSection title="Report a problem with…">
        <View style={styles.chips}>
          {PROBLEMS.map((p) => (
            <Chip key={p} label={p} onPress={() => talk(p.toLowerCase())} />
          ))}
        </View>
      </SheetSection>

      <SheetSection title={`Blocked · ${blockedIds.length}`}>
        {blockedIds.length === 0 ? (
          <Text variant="small" color="textMuted">
            You haven’t blocked anyone. Block someone from their chat — they can’t message or call you.
          </Text>
        ) : (
          blockedIds.map((id) => {
            const p = people[id];
            return (
              <View key={id} style={styles.row}>
                <Avatar photo={p?.avatar} initials={p?.initials ?? '?'} size={38} gradient="flame" />
                <Text variant="bodyStrong" style={{ flex: 1 }} numberOfLines={1}>
                  {p?.name ?? 'Someone'}
                </Text>
                <Button
                  title="Unblock"
                  size="sm"
                  variant="secondary"
                  onPress={() => {
                    toggleBlock(id);
                    toast(`${p?.name ?? 'They'} can message you again`, '✅');
                  }}
                />
              </View>
            );
          })
        )}
      </SheetSection>

      <SheetSection title="Staying safe">
        {TIPS.map((tip) => (
          <View key={tip.text} style={styles.tip}>
            <Icon name={tip.icon} size={18} color="primary" />
            <Text variant="small" style={{ flex: 1, lineHeight: 19 }}>
              {tip.text}
            </Text>
          </View>
        ))}
      </SheetSection>

      <SheetSection title="Privacy & terms">
        <View style={styles.chips}>
          <Chip label="Privacy" icon="lock-closed-outline" onPress={() => { onClose(); router.push('/privacy'); }} />
          <Chip label="Terms of use" icon="document-text-outline" onPress={() => { onClose(); router.push('/terms'); }} />
        </View>
      </SheetSection>

      <SheetSection title="Emergency">
        <View style={[styles.card, { backgroundColor: t.dangerSoft }]}>
          <Icon name="warning" size={20} color="danger" />
          <Text variant="small" style={{ flex: 1 }}>
            If you or someone else is in danger, call Nigeria’s emergency number, 112.
          </Text>
          <Button title="Call 112" icon="call" size="sm" variant="primary" onPress={() => Linking.openURL('tel:112')} />
        </View>
      </SheetSection>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  card: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: radius.lg },
  icon: { width: 40, height: 40, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  tip: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
});
