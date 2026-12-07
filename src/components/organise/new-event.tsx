import { router, useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Panel } from '@/components/business/ui';
import { Button } from '@/components/ui/button';
import { Chip } from '@/components/ui/chip';
import { Field } from '@/components/ui/field';
import { Icon } from '@/components/ui/icon';
import { Tap } from '@/components/ui/tap';
import { Text } from '@/components/ui/text';
import { toast } from '@/components/ui/toast';
import { campus } from '@/data/campus';
import { useLayout } from '@/hooks/use-layout';
import { useNow } from '@/hooks/use-now';
import { campusDays, tickets, ticketsMessage, type EventCategoryName } from '@/lib/tickets';
import { radius } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

import { CATEGORIES, CATEGORY_GRADIENT, hostFrom, OrganiseFrame, portalFrom } from './common';
import { blankTier, tierInput, tierProblem, TierFields, WhenPicker, whenToIso, type TierDraft, type When } from './fields';

const DURATIONS = [60, 120, 180, 240, 360, 480];
const HOST_LINE: Record<string, string> = {
  'sug-ug': 'for the undergraduate SUG',
  'sug-pg': 'for the postgraduate SUG',
  staff: 'for your department',
  community: 'for your club or association',
  campus: 'for the campus',
};

/**
 * A new event (live mode; the mock stand-in in previews). It's saved as a draft with its ticket
 * types; the organiser publishes it from its page when it's ready. Who may host for which group is
 * the database's rule (can_host_event).
 */
export function NewEvent() {
  const t = useTheme();
  const { isDesktop } = useLayout();
  const params = useLocalSearchParams<{ as?: string; host?: string; community?: string }>();
  const portal = portalFrom(params.as);
  const host = hostFrom(params.host, portal);
  const now = useNow(60_000);
  const dayKey = Math.floor((now + campus.utcOffsetMin * 60_000) / 86_400_000);
  // Recomputed once a day, not every minute.
  const days = useMemo(() => campusDays(dayKey * 86_400_000 - campus.utcOffsetMin * 60_000, campus.utcOffsetMin, 120), [dayKey]);

  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<EventCategoryName>('Social');
  const [start, setStart] = useState<When>({ day: days[Math.min(7, days.length - 1)].key, minutes: 18 * 60 });
  const [duration, setDuration] = useState(180);
  const [venue, setVenue] = useState('');
  const [capacity, setCapacity] = useState('');
  const [about, setAbout] = useState('');
  const [tiers, setTiers] = useState<TierDraft[]>([blankTier('t0')]);
  const [saving, setSaving] = useState(false);

  const cap = Number(capacity.replace(/\D/g, '') || '0');
  const problem =
    title.trim().length < 4
      ? 'Give the event a title (at least 4 characters).'
      : venue.trim().length < 3
        ? 'Say where it is.'
        : cap < 1
          ? 'How many people can come?'
          : (tiers.map((x) => tierProblem(x, cap)).find(Boolean) ?? null);

  const save = async () => {
    if (problem) return;
    const startsAt = whenToIso(start, days);
    if (!startsAt) return;
    setSaving(true);
    try {
      const emoji = CATEGORIES.find((c) => c.key === category)?.emoji ?? '🎟️';
      const id = await tickets.createEvent(portal, {
        host,
        community_id: params.community ?? null,
        title: title.trim(),
        category,
        starts_at: startsAt,
        duration_min: duration,
        venue: venue.trim(),
        capacity: cap,
        about: about.trim(),
        emoji,
        gradient: CATEGORY_GRADIENT[category],
        tiers: tiers.map((x) => tierInput(x, days)),
      });
      toast('Draft saved. Publish it when you’re ready to sell tickets', '🎟️');
      router.replace({ pathname: '/organise/[id]', params: { id, as: portal } });
    } catch (e) {
      toast(ticketsMessage(e), '⚠️');
    } finally {
      setSaving(false);
    }
  };

  const details = (
    <Panel title="The event">
      <Field label="Title" value={title} onChangeText={setTitle} placeholder="e.g. Freshers’ Night" maxLength={80} />
      <View style={{ gap: 8 }}>
        <Text variant="smallStrong" color="textMuted">
          Category
        </Text>
        <View style={styles.wrap}>
          {CATEGORIES.map((c) => (
            <Chip key={c.key} label={c.key} emoji={c.emoji} selected={category === c.key} onPress={() => setCategory(c.key)} />
          ))}
        </View>
      </View>
      <Field label="Venue" value={venue} onChangeText={setVenue} placeholder="e.g. Convocation Arena" maxLength={80} />
      <Field label="Capacity" value={capacity} onChangeText={(v) => setCapacity(v.replace(/\D/g, ''))} placeholder="How many people fit" keyboardType="number-pad" maxLength={5} />
      <Field label="About (optional)" value={about} onChangeText={setAbout} placeholder="What’s happening, who it’s for, what to bring" multiline maxLength={2000} />
    </Panel>
  );

  const when = (
    <Panel title="When">
      <WhenPicker label="Starts" value={start} days={days} onChange={setStart} />
      <View style={{ gap: 8 }}>
        <Text variant="smallStrong" color="textMuted">
          How long
        </Text>
        <View style={styles.wrap}>
          {DURATIONS.map((d) => (
            <Chip key={d} label={`${d / 60} h`} selected={duration === d} onPress={() => setDuration(d)} />
          ))}
        </View>
      </View>
    </Panel>
  );

  const tierPanel = (
    <Panel title="Tickets">
      {tiers.map((tier, i) => (
        <View key={tier.key} style={[styles.tier, { borderColor: t.border }]}>
          {tiers.length > 1 && (
            <Tap onPress={() => setTiers(tiers.filter((x) => x.key !== tier.key))} style={styles.remove} accessibilityRole="button" accessibilityLabel={`Remove ${tier.name || 'this ticket type'}`}>
              <Icon name="close" size={16} color="textFaint" />
            </Tap>
          )}
          <TierFields value={tier} onChange={(next) => setTiers(tiers.map((x, k) => (k === i ? next : x)))} days={days} defaultWhen={start} />
        </View>
      ))}
      {tiers.length < 8 && <Button title="Add a ticket type" icon="add" variant="ghost" size="sm" onPress={() => setTiers([...tiers, blankTier(`t${Date.now()}`, '')])} />}
      <Text variant="small" color="textFaint">
        Buyers pay the same booking fee as any order. Campus Hub keeps a 6% commission from ticket money; free events cost nothing.
      </Text>
    </Panel>
  );

  const footer = (
    <View style={{ gap: 8 }}>
      {problem && (
        <Text variant="small" color="textMuted" center>
          {problem}
        </Text>
      )}
      <Button title="Save as draft" icon="checkmark-circle" variant="brand" size="lg" full disabled={!!problem} loading={saving} onPress={save} />
    </View>
  );

  return (
    <OrganiseFrame title="New event" subtitle={HOST_LINE[host]} wide>
      {isDesktop ? (
        <View style={styles.cols}>
          <View style={{ flex: 1, gap: 18 }}>
            {details}
            {when}
          </View>
          <View style={{ flex: 1, gap: 18 }}>
            {tierPanel}
            {footer}
          </View>
        </View>
      ) : (
        <>
          {details}
          {when}
          {tierPanel}
          {footer}
        </>
      )}
    </OrganiseFrame>
  );
}

const styles = StyleSheet.create({
  cols: { flexDirection: 'row', gap: 18, alignItems: 'flex-start' },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  tier: { gap: 12, padding: 14, borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth },
  remove: { position: 'absolute', top: 10, right: 10, zIndex: 1, padding: 4 },
});
