import * as Clipboard from 'expo-clipboard';
import { useState } from 'react';
import { Platform, Share, StyleSheet, View } from 'react-native';

import { ChatPickerModal } from '@/components/chat/chat-picker';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { Sheet } from '@/components/ui/sheet';
import { Text } from '@/components/ui/text';
import { toast } from '@/components/ui/toast';
import { firstName, personName } from '@/data/chat';
import type { Portal } from '@/lib/backend';
import { isUuid } from '@/lib/catalogue';
import { ticketClaimLink } from '@/lib/share';
import { tickets, ticketsMessage } from '@/lib/tickets';
import { useChats } from '@/store/chats';
import { useEvents, type Ticket } from '@/store/events';
import { usePasses } from '@/store/passes';
import { radius } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

/**
 * Live mode: passing a ticket on. Straight to a friend's account when the chat knows it, or by a claim
 * link anyone on campus can open (it works once, and ends when the event starts). Either way the
 * new holder gets a fresh pass and this one stops opening the door.
 */
export function TransferSheet({ ticket, title, when, portal, onClose }: { ticket: Ticket; title: string; when: string; portal: Portal; onClose: () => void }) {
  const t = useTheme();
  const chats = useChats((s) => s.chats);
  const send = useChats((s) => s.send);
  const [picking, setPicking] = useState(false);
  const [busy, setBusy] = useState<'link' | 'direct' | 'cancel' | null>(null);
  const [offered, setOffered] = useState(false);
  const dbId = ticket.dbId!;

  const shareLink = async () => {
    setBusy('link');
    try {
      const token = await tickets.offerTicket(portal, dbId);
      const link = ticketClaimLink(token);
      const message = `🎟️ A ticket for ${title} (${when}) for you. Open this in Campus Hub to claim it: ${link}`;
      setOffered(true);
      if (Platform.OS === 'web' && typeof navigator !== 'undefined' && !navigator.share) {
        await Clipboard.setStringAsync(link);
        toast('Link copied. Send it to one person only — it works once', '🔗');
      } else {
        await Share.share({ message });
      }
    } catch (e) {
      toast(ticketsMessage(e), '⚠️');
    } finally {
      setBusy(null);
    }
  };

  const takeBack = async () => {
    setBusy('cancel');
    try {
      await tickets.cancelOffer(portal, dbId);
      setOffered(false);
      toast('Link cancelled. The ticket stays yours', '🎟️');
    } catch (e) {
      toast(ticketsMessage(e), '⚠️');
    } finally {
      setBusy(null);
    }
  };

  const sendTo = async (chatId: string) => {
    setPicking(false);
    const personId = chats.find((c) => c.id === chatId)?.personId;
    if (!personId || !isUuid(personId)) {
      toast('That chat isn’t linked to an account yet. Share a link instead', '🔗');
      return;
    }
    setBusy('direct');
    try {
      await tickets.transferTicket(portal, dbId, personId);
      useEvents.getState().transfer(ticket.id, personId);
      usePasses.setState((s) => ({ gone: { ...s.gone, [dbId]: 'not_yours' } }));
      send(chatId, { kind: 'text', text: `🎟️ I’ve sent you my ticket for ${title} (${when}). It’s in your Campus Hub tickets with a fresh code.` });
      toast(personName(personId) === 'Someone' ? 'Ticket sent' : `Ticket sent to ${firstName(personId)}`, '🎟️');
      onClose();
    } catch (e) {
      toast(ticketsMessage(e), '⚠️');
    } finally {
      setBusy(null);
    }
  };

  return (
    <>
      <Sheet title="Pass this ticket on" onClose={onClose}>
        <View style={[styles.note, { backgroundColor: t.trustSoft }]}>
          <Icon name="shield-checkmark" size={16} color="trust" />
          <Text variant="small" style={{ flex: 1 }}>
            Your friend gets a fresh code. Yours stops opening the door the moment they have it, so a screenshot can’t be used twice.
          </Text>
        </View>
        <View style={{ gap: 10 }}>
          <Button title="Send to a friend on Campus Hub" icon="chatbubble-ellipses-outline" variant="brand" full loading={busy === 'direct'} disabled={!!busy} onPress={() => setPicking(true)} />
          <Button title={offered ? 'Share the link again' : 'Share a claim link'} icon="link-outline" variant="secondary" full loading={busy === 'link'} disabled={!!busy} onPress={shareLink} />
          {offered && <Button title="Take the link back" icon="close-circle-outline" variant="ghost" full loading={busy === 'cancel'} disabled={!!busy} onPress={takeBack} />}
        </View>
        <Text variant="small" color="textFaint">
          A link works once, for a verified student or staff member on this campus, until the event starts.
        </Text>
      </Sheet>
      {picking && <ChatPickerModal title="Send your ticket to…" only={(c) => c.kind === 'dm' && !!c.personId} onClose={() => setPicking(false)} onPick={sendTo} />}
    </>
  );
}

const styles = StyleSheet.create({
  note: { flexDirection: 'row', gap: 10, padding: 12, borderRadius: radius.lg, alignItems: 'flex-start' },
});
