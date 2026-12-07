import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import Animated, { FadeIn, FadeInDown } from 'react-native-reanimated';

import { PushPrompt } from '@/components/notify/push-prompt';
import { Avatar } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Chip } from '@/components/ui/chip';
import { Icon, type IconName } from '@/components/ui/icon';
import { CircleButton, Divider, Header, Screen } from '@/components/ui/layout';
import { Photo } from '@/components/ui/photo';
import { Tap } from '@/components/ui/tap';
import { Text } from '@/components/ui/text';
import { Toggle } from '@/components/ui/toggle';
import { Page, PageHeader } from '@/components/web/page';
import { people } from '@/data/chat';
import { useLayout } from '@/hooks/use-layout';
import { useLivePrefs } from '@/hooks/use-live-prefs';
import { useNow } from '@/hooks/use-now';
import { isLive } from '@/lib/backend/config';
import { toTrusted, zonedDate } from '@/lib/clock';
import { timeAgo } from '@/lib/format';
import type { LivePrefKey } from '@/lib/notify/api';
import { refreshInbox } from '@/lib/notify/sync';
import { useNotifications, useUnreadNotifications, type Notif, type NotifKind, type NotifPrefs } from '@/store/notifications';
import type { ThemeColor } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

type Filter = NotifKind | 'all';

const FILTERS: { key: Filter; label: string; icon: IconName }[] = [
  { key: 'all', label: 'All', icon: 'notifications-outline' },
  { key: 'campus', label: 'Campus', icon: 'school-outline' },
  { key: 'social', label: 'Social', icon: 'heart-outline' },
  { key: 'orders', label: 'Orders', icon: 'bag-handle-outline' },
  { key: 'account', label: 'Account', icon: 'shield-checkmark-outline' },
];

const KIND_COLOR: Record<NotifKind, { bg: ThemeColor; fg: ThemeColor }> = {
  campus: { bg: 'primarySoft', fg: 'primary' },
  social: { bg: 'violetSoft', fg: 'violet' },
  orders: { bg: 'successSoft', fg: 'success' },
  account: { bg: 'surfaceAlt', fg: 'textMuted' },
};

const PREF_ROWS: { key: keyof NotifPrefs; title: string; detail: string; icon: IconName }[] = [
  { key: 'campus', title: 'Campus', detail: 'Class groups, events, dues, library', icon: 'school-outline' },
  { key: 'social', title: 'Social', detail: 'Mentions, follows, comments', icon: 'heart-outline' },
  { key: 'orders', title: 'Orders', detail: 'Every step of a delivery or pickup', icon: 'bag-handle-outline' },
  { key: 'account', title: 'Account & security', detail: 'Sign-ins and payments — always on', icon: 'shield-checkmark-outline' },
  { key: 'quietHours', title: 'Quiet hours', detail: '11 PM – 6 AM: no sounds or banners', icon: 'moon-outline' },
];

/** Live mode's settings: one per kind of push the server sends (account alerts are always on). */
const LIVE_PREF_ROWS: { key: LivePrefKey | 'account'; title: string; detail: string; icon: IconName }[] = [
  { key: 'orders', title: 'Orders', detail: 'Every step of a delivery or pickup', icon: 'bag-handle-outline' },
  { key: 'announcements', title: 'Notices', detail: 'From the school, your faculty and the union', icon: 'megaphone-outline' },
  { key: 'events', title: 'Events', detail: 'Tickets, changes and reminders', icon: 'calendar-outline' },
  { key: 'chats', title: 'Chats', detail: 'Messages and mentions', icon: 'chatbubbles-outline' },
  { key: 'social', title: 'Feed', detail: 'Likes, comments, mentions and new followers', icon: 'heart-outline' },
  { key: 'calls', title: 'Calls', detail: 'Ringing and missed calls', icon: 'call-outline' },
  { key: 'account', title: 'Account & security', detail: 'Sign-ins and payments — always on', icon: 'shield-checkmark-outline' },
  { key: 'quietHours', title: 'Quiet hours', detail: '11 PM – 6 AM: silent, except urgent notices and your order arriving', icon: 'moon-outline' },
];

export default function NotificationsScreen() {
  const { isDesktop } = useLayout();
  const items = useNotifications((s) => s.items);
  const markAllRead = useNotifications((s) => s.markAllRead);
  const unread = useUnreadNotifications();
  const [filter, setFilter] = useState<Filter>('all');
  const [showPrefs, setShowPrefs] = useState(false);
  const now = useNow(30_000);
  // Live mode: the inbox is read from the database each time the screen opens (mock: nothing to do).
  useFocusEffect(
    useCallback(() => {
      if (isLive) void refreshInbox();
    }, []),
  );

  const visible = filter === 'all' ? items : items.filter((n) => n.kind === filter);
  const today = zonedDate(now).toDateString();
  const groups: { title: string; items: Notif[] }[] = [
    { title: 'Today', items: visible.filter((n) => zonedDate(toTrusted(n.at)).toDateString() === today) },
    { title: 'Earlier', items: visible.filter((n) => zonedDate(toTrusted(n.at)).toDateString() !== today) },
  ].filter((g) => g.items.length > 0);

  const chips = (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0, flexShrink: 0 }} contentContainerStyle={[styles.chips, isDesktop && { paddingHorizontal: 0 }]}>
      {FILTERS.map((f) => (
        <Chip key={f.key} label={f.label} icon={f.icon} selected={filter === f.key} onPress={() => setFilter(f.key)} />
      ))}
    </ScrollView>
  );

  const list = groups.length ? (
    groups.map((g) => (
      <View key={g.title} style={{ gap: 6 }}>
        <Text variant="caption" color="textFaint" style={{ paddingHorizontal: 4 }}>
          {g.title}
        </Text>
        <Card padded={false}>
          {g.items.map((n, i) => (
            <View key={n.id}>
              {i > 0 && <Divider style={{ marginLeft: 70 }} />}
              <Animated.View entering={FadeInDown.delay(i * 30).duration(250)}>
                <NotifRow notif={n} now={now} />
              </Animated.View>
            </View>
          ))}
        </Card>
      </View>
    ))
  ) : (
    <View style={styles.empty}>
      <Text style={{ fontSize: 44 }}>🔕</Text>
      <Text variant="bodyStrong">You’re all caught up</Text>
      <Text variant="small" color="textMuted" center>
        Nothing here yet. Mentions, class updates and order steps will show up as they happen.
      </Text>
    </View>
  );

  if (isDesktop) {
    return (
      <Page>
        <PageHeader
          eyebrow="Inbox"
          title="Notifications"
          subtitle={unread ? `${unread} unread — tap one to jump straight to it.` : 'You’re all caught up.'}
          right={unread > 0 ? <Button title="Mark all as read" icon="checkmark-done" variant="secondary" onPress={markAllRead} /> : undefined}
        />
        <View style={styles.desk}>
          <View style={{ flex: 1, gap: 16 }}>
            {chips}
            {list}
          </View>
          <View style={{ width: 340, gap: 12 }}>
            <Text variant="h3">Alerts</Text>
            <AlertSettings />
          </View>
        </View>
      </Page>
    );
  }

  return (
    <Screen>
      <Header
        title="Notifications"
        subtitle={unread ? `${unread} unread` : 'All caught up'}
        right={<CircleButton icon={showPrefs ? 'close' : 'settings-outline'} label="Alert settings" onPress={() => setShowPrefs((v) => !v)} />}
      />
      <ScrollView contentContainerStyle={{ paddingBottom: 40, gap: 14 }}>
        {showPrefs && (
          <Animated.View entering={FadeIn.duration(200)} style={{ paddingHorizontal: 16 }}>
            <AlertSettings />
          </Animated.View>
        )}
        {isLive && <PushPrompt reason="inbox" style={{ marginHorizontal: 16 }} />}
        {chips}
        {unread > 0 && (
          <Tap onPress={markAllRead} style={styles.markAll}>
            <Icon name="checkmark-done" size={16} color="primary" />
            <Text variant="smallStrong" color="primary">
              Mark all as read
            </Text>
          </Tap>
        )}
        <View style={{ paddingHorizontal: 16, gap: 16 }}>{list}</View>
      </ScrollView>
    </Screen>
  );
}

function NotifRow({ notif: n, now }: { notif: Notif; now: number }) {
  const t = useTheme();
  const markRead = useNotifications((s) => s.markRead);
  const actor = n.actor ? people[n.actor] : undefined;
  const colors = KIND_COLOR[n.kind];
  return (
    <Tap
      scaleTo={0.99}
      onPress={() => {
        markRead(n.id);
        if (n.href) router.push(n.href);
      }}
      style={[styles.row, !n.read && { backgroundColor: t.primarySoft }]}>
      <View>
        {actor ? (
          <Avatar initials={actor.initials} photo={actor.avatar} size={44} />
        ) : (
          <View style={[styles.icon, { backgroundColor: t[colors.bg] }]}>
            <Icon name={n.icon} size={20} color={colors.fg} />
          </View>
        )}
        {actor && (
          <View style={[styles.kindBadge, { backgroundColor: t[colors.fg], borderColor: t.surface }]}>
            <Icon name={n.icon} size={10} tint="#fff" />
          </View>
        )}
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <Text variant={n.read ? 'body' : 'bodyStrong'} numberOfLines={2}>
          {n.title}
        </Text>
        {n.body && (
          <Text variant="small" color="textMuted" numberOfLines={2}>
            {n.body}
          </Text>
        )}
        <Text variant="small" color={n.read ? 'textFaint' : 'primary'} style={{ fontSize: 12 }}>
          {timeAgo(n.at, now)}
        </Text>
      </View>
      {n.photo ? <Photo id={n.photo} requestWidth={96} requestHeight={96} width={48} height={48} radius={12} /> : null}
      {!n.read && <View style={[styles.dot, { backgroundColor: t.primary }]} />}
    </Tap>
  );
}

function Prefs() {
  const prefs = useNotifications((s) => s.prefs);
  const setPref = useNotifications((s) => s.setPref);
  return (
    <Card padded={false}>
      {PREF_ROWS.map((p, i) => (
        <View key={p.key}>
          {i > 0 && <Divider style={{ marginLeft: 56 }} />}
          <View style={styles.pref}>
            <Icon name={p.icon} size={20} color="textMuted" />
            <View style={{ flex: 1 }}>
              <Text variant="bodyStrong">{p.title}</Text>
              <Text variant="small" color="textMuted">
                {p.detail}
              </Text>
            </View>
            <Toggle value={prefs[p.key]} disabled={p.key === 'account'} onValueChange={(v) => setPref(p.key, v)} />
          </View>
        </View>
      ))}
      <Text variant="small" color="textFaint" style={{ padding: 14, paddingTop: 4 }}>
        Turning a type off only stops alerts — everything still lands here.
      </Text>
    </Card>
  );
}

function LivePrefsCard() {
  const { prefs, failed, set } = useLivePrefs();
  return (
    <Card padded={false}>
      {LIVE_PREF_ROWS.map((p, i) => (
        <View key={p.key}>
          {i > 0 && <Divider style={{ marginLeft: 56 }} />}
          <View style={styles.pref}>
            <Icon name={p.icon} size={20} color="textMuted" />
            <View style={{ flex: 1 }}>
              <Text variant="bodyStrong">{p.title}</Text>
              <Text variant="small" color="textMuted">
                {p.detail}
              </Text>
            </View>
            <Toggle
              value={p.key === 'account' ? true : (prefs?.[p.key] ?? false)}
              disabled={p.key === 'account' || !prefs}
              onValueChange={(v) => {
                if (p.key !== 'account') set(p.key, v);
              }}
            />
          </View>
        </View>
      ))}
      <Text variant="small" color="textFaint" style={{ padding: 14, paddingTop: 4 }}>
        {failed && !prefs ? 'Couldn’t load your settings — check your connection.' : 'Turning a type off only stops alerts — everything still lands here.'}
      </Text>
    </Card>
  );
}

/** Mock mode keeps the prototype's settings; live mode saves them on the server. */
const AlertSettings = isLive ? LivePrefsCard : Prefs;

const styles = StyleSheet.create({
  chips: { gap: 8, paddingHorizontal: 16 },
  markAll: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-end', paddingHorizontal: 16 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14 },
  icon: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  kindBadge: { position: 'absolute', right: -3, bottom: -3, width: 20, height: 20, borderRadius: 10, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  dot: { width: 9, height: 9, borderRadius: 5 },
  empty: { alignItems: 'center', gap: 8, padding: 32 },
  desk: { flexDirection: 'row', gap: 28, alignItems: 'flex-start' },
  pref: { flexDirection: 'row', alignItems: 'center', gap: 14, padding: 14 },
});
