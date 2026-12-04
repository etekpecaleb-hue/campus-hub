import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { AnnouncementCard } from '@/components/announcements/announcement-card';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Chip } from '@/components/ui/chip';
import { Field } from '@/components/ui/field';
import { Text } from '@/components/ui/text';
import { toast } from '@/components/ui/toast';
import { Toggle } from '@/components/ui/toggle';
import { FACULTIES, LEVELS, PG_LEVELS, SENDERS, type Audience, type Programme, type Sender } from '@/data/announcements';
import { audienceLabel, estimateReach } from '@/lib/announcements';
import { useAnnouncements } from '@/store/announcements';

type Scope = Audience['scope'];

const SCOPES: { key: Scope; label: string }[] = [
  { key: 'all', label: 'Everyone' },
  { key: 'level', label: 'Levels' },
  { key: 'faculty', label: 'Faculties' },
  { key: 'department', label: 'Departments' },
];

const PROGRAMMES: { key: Programme; label: string }[] = [
  { key: 'all', label: 'All students' },
  { key: 'undergraduate', label: 'Undergraduate' },
  { key: 'postgraduate', label: 'Postgraduate' },
];

/**
 * Write an announcement and choose exactly who gets it: the whole school, some levels, faculties
 * or departments. `senders` are the names this office may send as; `programme` locks the audience
 * (each students' union only reaches its own students).
 */
export function Composer({ senders, programme: locked, onSent }: { senders: Sender[]; programme?: Programme; onSent?: (title: string, from: Sender) => void }) {
  const send = useAnnouncements((s) => s.send);
  const [from, setFrom] = useState<Sender>(senders[0]);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [programme, setProgramme] = useState<Programme>(locked ?? 'all');
  const [scope, setScope] = useState<Scope>('all');
  const [targets, setTargets] = useState<string[]>([]);
  const [faculty, setFaculty] = useState(FACULTIES[0].name);
  const [urgent, setUrgent] = useState(false);

  const audience: Audience = { programme, scope, targets: scope === 'all' ? [] : targets };
  const ready = title.trim().length >= 4 && body.trim().length >= 10 && (scope === 'all' || targets.length > 0);
  const levels = programme === 'postgraduate' ? PG_LEVELS : programme === 'undergraduate' ? LEVELS : [...LEVELS, ...PG_LEVELS];

  const toggle = (v: string) => setTargets((list) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]));
  const pickScope = (s: Scope) => {
    setScope(s);
    setTargets([]);
  };

  const submit = () => {
    send({ from, title: title.trim(), body: body.trim(), audience, urgent });
    onSent?.(title.trim(), from);
    toast(`Sent to ${audienceLabel(audience).toLowerCase()}`, '📣');
    setTitle('');
    setBody('');
    setUrgent(false);
  };

  return (
    <Card style={{ gap: 14 }}>
      <Text variant="h3">New announcement</Text>

      {senders.length > 1 && (
        <Group label="Send as">
          {senders.map((s) => (
            <Chip key={s} label={SENDERS[s].name} icon={SENDERS[s].icon} selected={from === s} onPress={() => setFrom(s)} />
          ))}
        </Group>
      )}

      <Field label="Title" value={title} onChangeText={setTitle} placeholder="e.g. Course registration closes Friday" maxLength={90} />
      <Field label="Message" value={body} onChangeText={setBody} placeholder="What students need to know, and what to do" multiline maxLength={1200} />

      {!locked && (
        <Group label="Students">
          {PROGRAMMES.map((p) => (
            <Chip
              key={p.key}
              label={p.label}
              selected={programme === p.key}
              onPress={() => {
                setProgramme(p.key);
                if (scope === 'level') setTargets([]);
              }}
            />
          ))}
        </Group>
      )}

      <Group label="Who gets it">
        {SCOPES.map((s) => (
          <Chip key={s.key} label={s.label} selected={scope === s.key} onPress={() => pickScope(s.key)} />
        ))}
      </Group>

      {scope === 'level' && (
        <Group label="Levels">
          {levels.map((l) => (
            <Chip key={l} label={l} selected={targets.includes(l)} onPress={() => toggle(l)} />
          ))}
        </Group>
      )}
      {scope === 'faculty' && (
        <Group label="Faculties">
          {FACULTIES.map((f) => (
            <Chip key={f.name} label={f.name.replace('Faculty of ', '')} selected={targets.includes(f.name)} onPress={() => toggle(f.name)} />
          ))}
        </Group>
      )}
      {scope === 'department' && (
        <>
          <Group label="Faculty">
            {FACULTIES.map((f) => (
              <Chip key={f.name} label={f.name.replace('Faculty of ', '')} selected={faculty === f.name} onPress={() => setFaculty(f.name)} />
            ))}
          </Group>
          <Group label={`Departments${targets.length ? ` · ${targets.length} chosen` : ''}`}>
            {(FACULTIES.find((f) => f.name === faculty)?.departments ?? []).map((d) => (
              <Chip key={d} label={d} selected={targets.includes(d)} onPress={() => toggle(d)} />
            ))}
          </Group>
        </>
      )}

      <View style={styles.row}>
        <View style={{ flex: 1 }}>
          <Text variant="smallStrong">Mark as important</Text>
          <Text variant="small" color="textMuted">
            Pinned to the top of students’ announcements.
          </Text>
        </View>
        <Toggle value={urgent} onValueChange={setUrgent} />
      </View>

      {ready && (
        <View style={{ gap: 6 }}>
          <Text variant="caption" color="textFaint">
            Preview
          </Text>
          <AnnouncementCard item={{ id: 'preview', from, title: title.trim(), body: body.trim(), audience, at: 0, urgent }} />
        </View>
      )}

      <Text variant="small" color="textMuted">
        Reaches about {estimateReach(audience).toLocaleString('en-NG')} students · {audienceLabel(audience)} (sample figures until student records are connected)
      </Text>
      <Button title="Send announcement" icon="megaphone" variant="brand" full disabled={!ready} onPress={submit} />
    </Card>
  );
}

function Group({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <View style={{ gap: 8 }}>
      <Text variant="smallStrong">{label}</Text>
      <View style={styles.chips}>{children}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
});
