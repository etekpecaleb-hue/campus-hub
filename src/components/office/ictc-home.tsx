import { StyleSheet, View } from 'react-native';

import { AnnouncementCard } from '@/components/announcements/announcement-card';
import { Composer } from '@/components/office/composer';
import { OfficeColumns, OfficeShell, Stat } from '@/components/office/office-shell';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { Icon, type IconName } from '@/components/ui/icon';
import { Text } from '@/components/ui/text';
import { SENDERS } from '@/data/announcements';
import { useAnnouncements } from '@/store/announcements';
import { chapter } from '@/theme/chapter';
import { useTheme } from '@/theme/use-theme';

/** What the university's IT centre sets up with us. Status is honest: nothing is connected yet. */
const SETUP: { icon: IconName; title: string; detail: string }[] = [
  { icon: 'id-card', title: 'Student records', detail: 'Matric number, level and department, so only real students get in and announcements reach the right people.' },
  { icon: 'log-in', title: 'University sign-in', detail: 'Students log in with their school account instead of a new password.' },
  { icon: 'people', title: 'Office accounts', detail: 'Who may announce: university offices, faculties, departments and the students’ unions.' },
  { icon: 'server', title: 'Hosting and data', detail: 'Where student data lives and who can see it, agreed with the ICTC.' },
];

/**
 * The ICTC portal: the university's IT centre announces to students on the university's behalf,
 * manages which offices may announce, and tracks the integration with Campus Hub.
 */
export function IctcHome() {
  const t = useTheme();
  const sent = useAnnouncements((s) => s.items).filter((a) => a.from === 'university' || a.from === 'ictc');

  return (
    <OfficeShell portal="ictc" office="ICTC portal">
      <View style={{ gap: 4 }}>
        <Text variant="caption" color="textFaint">
          {chapter.name}
        </Text>
        <Text variant="h1">ICT Centre</Text>
        <Text color="textMuted">Announce to students for the university, and manage how {chapter.short} connects to Campus Hub.</Text>
      </View>

      <View style={styles.stats}>
        <Stat label="Announcements sent" value={String(sent.length)} />
        <Stat label="Students on Campus Hub" value="—" note="Shows once student records are connected" />
        <Stat label="Offices that can announce" value="3" note="University, ICTC, both SUGs" />
      </View>

      <OfficeColumns
        main={<Composer senders={['university', 'ictc']} />}
        side={
          <>
            <Card style={{ gap: 12 }}>
              <Text variant="h3">Setting up with Campus Hub</Text>
              {SETUP.map((s) => (
                <View key={s.title} style={styles.setup}>
                  <View style={[styles.icon, { backgroundColor: t.surfaceAlt }]}>
                    <Icon name={s.icon} size={18} tint={t.textMuted} />
                  </View>
                  <View style={{ flex: 1, gap: 2 }}>
                    <View style={styles.inline}>
                      <Text variant="smallStrong" style={{ flexShrink: 1 }}>
                        {s.title}
                      </Text>
                      <Badge label="To agree" tone="warning" />
                    </View>
                    <Text variant="small" color="textMuted">
                      {s.detail}
                    </Text>
                  </View>
                </View>
              ))}
            </Card>
            <Card style={{ gap: 10 }}>
              <Text variant="h3">Students’ unions</Text>
              {(['sug-ug', 'sug-pg'] as const).map((k) => (
                <View key={k} style={styles.inline}>
                  <Icon name={SENDERS[k].icon} size={18} tint={t.violet} />
                  <Text variant="smallStrong" style={{ flex: 1 }}>
                    {SENDERS[k].name}
                  </Text>
                  <Badge label="Can announce" tone="success" />
                </View>
              ))}
            </Card>
            <View style={{ gap: 10 }}>
              <Text variant="h3">Sent</Text>
              {sent.map((a) => (
                <AnnouncementCard key={a.id} item={a} />
              ))}
            </View>
          </>
        }
      />
    </OfficeShell>
  );
}

const styles = StyleSheet.create({
  stats: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  setup: { flexDirection: 'row', gap: 12, alignItems: 'flex-start' },
  icon: { width: 36, height: 36, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  inline: { flexDirection: 'row', alignItems: 'center', gap: 8 },
});
