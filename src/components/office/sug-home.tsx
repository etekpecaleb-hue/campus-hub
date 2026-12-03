import { router } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { AnnouncementCard } from '@/components/announcements/announcement-card';
import { Composer } from '@/components/office/composer';
import { OfficeColumns, OfficeShell, Stat } from '@/components/office/office-shell';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Segmented } from '@/components/ui/segmented';
import { Text } from '@/components/ui/text';
import { SENDERS } from '@/data/announcements';
import { useAnnouncements } from '@/store/announcements';
import { chapter } from '@/theme/chapter';

type Body = 'sug-ug' | 'sug-pg';

/**
 * The students' union portal, for the undergraduate SUG and the postgraduate SUG. Each union
 * announces only to its own students (the composer locks the programme) and promotes its events.
 */
export function SugHome() {
  const [body, setBody] = useState<Body>('sug-ug');
  const items = useAnnouncements((s) => s.items);
  const sent = items.filter((a) => a.from === body);
  const programme = body === 'sug-ug' ? 'undergraduate' : 'postgraduate';

  return (
    <OfficeShell portal="sug" office="SUG portal">
      <View style={{ gap: 4 }}>
        <Text variant="caption" color="textFaint">
          {chapter.name}
        </Text>
        <Text variant="h1">{SENDERS[body].name}</Text>
        <Text color="textMuted">Reach {programme} students directly: notices, elections, events and welfare updates.</Text>
      </View>

      {/* Each union has its own account; switching here stands in for logging in as the other one. */}
      <View style={{ maxWidth: 420 }}>
        <Segmented
          options={[
            { key: 'sug-ug', label: 'Undergraduate' },
            { key: 'sug-pg', label: 'Postgraduate' },
          ]}
          value={body}
          onChange={setBody}
        />
      </View>

      <View style={styles.stats}>
        <Stat label="Announcements sent" value={String(sent.length)} />
        <Stat label="Students reached" value="—" note="Shows once student records are connected" />
      </View>

      <OfficeColumns
        main={<Composer key={body} senders={[body]} programme={programme} />}
        side={
          <>
            <Card style={{ gap: 10 }}>
              <Text variant="h3">Events</Text>
              <Text variant="small" color="textMuted">
                Sell tickets for union events in Campus Hub Events. Students pay in the app and get a ticket with a QR code.
              </Text>
              <Button title="Open Events" icon="calendar" variant="secondary" onPress={() => router.push('/events')} />
            </Card>
            <View style={{ gap: 10 }}>
              <Text variant="h3">Sent</Text>
              {sent.map((a) => (
                <AnnouncementCard key={a.id} item={a} />
              ))}
              {sent.length === 0 && (
                <Text variant="small" color="textMuted">
                  Nothing sent yet.
                </Text>
              )}
            </View>
          </>
        }
      />
    </OfficeShell>
  );
}

const styles = StyleSheet.create({
  stats: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
});
