import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import { Segmented, type SegmentOption } from '@/components/ui/segmented';
import { Sheet, SheetSection } from '@/components/ui/sheet';
import { Text } from '@/components/ui/text';
import { Toggle } from '@/components/ui/toggle';
import { usePrivacy, type Audience, type RequestsFrom } from '@/store/privacy';

const AUDIENCE: SegmentOption<Audience>[] = [
  { key: 'everyone', label: 'Everyone' },
  { key: 'contacts', label: 'My contacts' },
  { key: 'nobody', label: 'Nobody' },
];

const REQUESTS: SegmentOption<RequestsFrom>[] = [
  { key: 'everyone', label: 'Everyone' },
  { key: 'verified', label: 'Verified' },
  { key: 'nobody', label: 'Nobody' },
];

const REQUESTS_NOTE: Record<RequestsFrom, string> = {
  everyone: 'People who aren’t in your contacts land in Message requests.',
  verified: 'Only verified students and businesses can send you a request. Unverified accounts can’t reach you.',
  nobody: 'Only your contacts can start a chat with you.',
};

function Setting({ label, note, children }: { label: string; note?: string; children: ReactNode }) {
  return (
    <View style={styles.setting}>
      <Text variant="bodyStrong">{label}</Text>
      {children}
      {!!note && (
        <Text variant="small" color="textMuted">
          {note}
        </Text>
      )}
    </View>
  );
}

/**
 * WhatsApp-style privacy: who sees your last seen, online status and photo, blue ticks, and who can
 * message you or add you to groups. What you hide, you don't see of other people's either.
 */
export function PrivacySheet({ onClose }: { onClose: () => void }) {
  const p = usePrivacy();
  return (
    <Sheet title="Privacy" onClose={onClose}>
      <SheetSection title="Who can see me">
        <Setting label="Last seen" note={p.lastSeen === 'nobody' ? 'You won’t see other people’s last seen either.' : undefined}>
          <Segmented<Audience> value={p.lastSeen} onChange={(lastSeen) => p.set({ lastSeen })} options={AUDIENCE} />
        </Setting>
        <Setting label="Online" note="When you have Campus Hub open.">
          <Segmented<'everyone' | 'same'>
            value={p.online}
            onChange={(online) => p.set({ online })}
            options={[
              { key: 'everyone', label: 'Everyone' },
              { key: 'same', label: 'Same as last seen' },
            ]}
          />
        </Setting>
        <Setting label="Profile photo">
          <Segmented<Audience> value={p.profilePhoto} onChange={(profilePhoto) => p.set({ profilePhoto })} options={AUDIENCE} />
        </Setting>
      </SheetSection>
      <SheetSection title="Messages">
        <View style={styles.toggle}>
          <View style={{ flex: 1, gap: 2 }}>
            <Text variant="bodyStrong">Read receipts</Text>
            <Text variant="small" color="textMuted">
              Off: nobody sees blue ticks from you, and you don’t see theirs. Groups always show them.
            </Text>
          </View>
          <Toggle value={p.readReceipts} onValueChange={(readReceipts) => p.set({ readReceipts })} />
        </View>
        <Setting label="Who can message me" note={`${REQUESTS_NOTE[p.requests]} Campus Hub Support, class reps and hall admins can always reach you.`}>
          <Segmented<RequestsFrom> value={p.requests} onChange={(requests) => p.set({ requests })} options={REQUESTS} />
        </Setting>
        <Setting label="Who can add me to groups" note={p.addToGroups === 'contacts' ? 'Everyone else sends you an invite to accept.' : undefined}>
          <Segmented<'everyone' | 'contacts'>
            value={p.addToGroups}
            onChange={(addToGroups) => p.set({ addToGroups })}
            options={[
              { key: 'everyone', label: 'Everyone' },
              { key: 'contacts', label: 'My contacts' },
            ]}
          />
        </Setting>
      </SheetSection>
      <Text variant="small" color="textMuted">
        Your phone number is never shown to runners, vendors or other students. Blocked people are in Safety & help.
      </Text>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  setting: { gap: 8 },
  toggle: { flexDirection: 'row', alignItems: 'center', gap: 12 },
});
