import { router } from 'expo-router';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { Panel } from '@/components/business/ui';
import { ArtTile } from '@/components/ui/art-tile';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Tap } from '@/components/ui/tap';
import { Text } from '@/components/ui/text';
import { useRemote } from '@/hooks/use-remote';
import type { Portal } from '@/lib/backend';
import { naira } from '@/lib/format';
import { tickets, TicketsError, ticketsMessage, type HostKind, type OrganiserEventRow } from '@/lib/tickets';
import { chapter } from '@/theme/chapter';
import type { GradientName } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

import { num, STATUS, whenLabel } from './common';

/**
 * The events this account runs (or works the door for), from the database: status, sales and who's
 * in, a way into each one, and a button for a new event. Live mode only; the prototype keeps its
 * sample panels.
 */
export function OrganiserEvents({ portal, host, title = 'Your events', only }: { portal: Portal; host: HostKind; title?: string; only?: (e: OrganiserEventRow) => boolean }) {
  const t = useTheme();
  const list = useRemote(`organiser:${portal}`, () => tickets.organiserEvents(portal));
  const rows = (list.data ?? []).filter((e) => !only || only(e));
  const create = () => router.push({ pathname: '/organise/new', params: { as: portal, host } });

  return (
    <Panel title={title} action={<Button title="New event" icon="add" size="sm" variant="secondary" onPress={create} />}>
      {list.loading && <ActivityIndicator color={t.primary} style={{ paddingVertical: 16 }} />}
      {!!list.error && (
        <View style={{ gap: 8 }}>
          <Text color="textMuted">
            {list.error instanceof TicketsError && list.error.code === 'sign_in_required' ? 'Sign in to this portal to see your events.' : ticketsMessage(list.error)}
          </Text>
          <Button title="Try again" icon="refresh" size="sm" variant="ghost" onPress={list.reload} />
        </View>
      )}
      {!list.loading && !list.error && !rows.length && <Text color="textMuted">No events yet. A new event starts as a draft; tickets go on sale when you publish it.</Text>}
      {rows.map((e) => (
        <EventRow key={e.id} e={e} portal={portal} />
      ))}
    </Panel>
  );
}

function EventRow({ e, portal }: { e: OrganiserEventRow; portal: Portal }) {
  const t = useTheme();
  const sold = num(e.sold);
  const pct = Math.min(100, Math.round((sold / Math.max(1, e.capacity)) * 100));
  const status = STATUS[e.status];
  const open = () => router.push(e.can_manage ? { pathname: '/organise/[id]', params: { id: e.id, as: portal } } : { pathname: '/door/[id]', params: { id: e.id, as: portal } });
  return (
    <Tap scaleTo={0.99} onPress={open} accessibilityRole="link" style={[styles.row, { borderColor: t.border }]}>
      <ArtTile emoji={e.emoji ?? '🎟️'} gradient={(e.gradient as GradientName | null) ?? 'coral'} size={48} radius={12} />
      <View style={{ flex: 1, gap: 5 }}>
        <View style={styles.inline}>
          <Text variant="bodyStrong" numberOfLines={1} style={{ flex: 1 }}>
            {e.title}
          </Text>
          <Badge label={e.can_manage ? status.label : 'Door team'} tone={e.can_manage ? status.tone : 'violet'} />
        </View>
        <Text variant="small" color="textMuted" numberOfLines={1}>
          {whenLabel(e.starts_at)} · {e.venue}
        </Text>
        {e.status !== 'draft' && (
          <>
            <View style={[styles.track, { backgroundColor: t.surfaceAlt }]}>
              <View style={[styles.fill, { width: `${pct}%`, backgroundColor: pct >= 80 ? chapter.colors.gold : t.primary }]} />
            </View>
            <Text variant="small" color="textMuted">
              {sold.toLocaleString('en-NG')} of {e.capacity.toLocaleString('en-NG')} sold
              {num(e.checked_in) > 0 ? ` · ${num(e.checked_in).toLocaleString('en-NG')} in` : ''}
              {e.gross_kobo != null && num(e.gross_kobo) > 0 ? ` · ${naira(num(e.gross_kobo) / 100)}` : ''}
            </Text>
          </>
        )}
      </View>
    </Tap>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth },
  inline: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  track: { height: 6, borderRadius: 3, overflow: 'hidden' },
  fill: { height: '100%', borderRadius: 3 },
});
