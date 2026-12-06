import { LinearGradient } from 'expo-linear-gradient';
import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';

import { Avatar } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Photo } from '@/components/ui/photo';
import { Stripes } from '@/components/ui/stripes';
import { Tap } from '@/components/ui/tap';
import { toast } from '@/components/ui/toast';
import { Text } from '@/components/ui/text';
import { suggestions } from '@/data/feed';
import { photos } from '@/data/photos';
import { isLive } from '@/lib/backend';
import { liveFeed, useAuthor, useLiveFollows, useLiveSuggestions, useTrendingTags } from '@/lib/feed';
import { compact } from '@/lib/format';
import { brandGlow, fonts, radius } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

export function TrendingCard({ onTag }: { onTag: (tag: string) => void }) {
  const t = useTheme();
  const list = useTrendingTags();
  if (list.length === 0) return null;
  return (
    <View style={[styles.card, { backgroundColor: t.surface, borderColor: t.border }]}>
      <Text variant="h3">Trending at RSU</Text>
      {list.map((tr, i) => (
        <Tap key={tr.tag} scaleTo={0.98} onPress={() => onTag(tr.tag)} style={styles.trendRow}>
          <Text style={[styles.rank, { color: i < 3 ? t.primary : t.textFaint }]}>{i + 1}</Text>
          <View style={{ flex: 1 }}>
            <Text variant="caption" color="textFaint" style={{ fontSize: 10 }}>
              {tr.context}
            </Text>
            <Text variant="title">{tr.tag}</Text>
            <Text variant="small" color="textMuted" style={{ fontSize: 12 }}>
              {compact(tr.posts)} posts
            </Text>
          </View>
        </Tap>
      ))}
    </View>
  );
}

/** Big, loud "what's hot" card that sits on top of the right rail. */
export function HotNowCard({ onPress }: { onPress: () => void }) {
  return (
    <Tap hoverLift scaleTo={0.98} onPress={onPress} style={styles.hot}>
      <Photo id={photos.dance} requestWidth={340} requestHeight={220} style={StyleSheet.absoluteFill} fallbackGradient="ember" />
      <LinearGradient colors={['rgba(255,90,31,0.15)', 'rgba(224,36,94,0.55)', 'rgba(13,12,29,0.9)']} style={StyleSheet.absoluteFill} />
      <Stripes color="rgba(255,255,255,0.06)" />
      <View style={styles.liveBadge}>
        <View style={styles.liveDot} />
        <Text variant="caption" style={{ color: '#0D0C1D', fontSize: 10 }}>
          Hot right now
        </Text>
      </View>
      <View style={{ gap: 4 }}>
        <Text style={{ fontFamily: fonts.display, fontSize: 24, lineHeight: 27, color: '#fff' }}>Culture Night rehearsals 🔥</Text>
        <Text variant="small" style={{ color: 'rgba(255,255,255,0.85)' }}>
          8.9k views · 2.1k likes in the last 5 hours
        </Text>
      </View>
    </Tap>
  );
}

export function FollowCard() {
  const t = useTheme();
  const [following, setFollowing] = useState<Record<string, boolean>>({});
  // Live: suggestions and who you follow come from the database.
  const liveIds = useLiveSuggestions(isLive);
  const liveFollows = useLiveFollows(isLive);
  const ids = isLive ? (liveIds ?? []) : suggestions;
  if (ids.length === 0) return null;
  return (
    <View style={[styles.card, { backgroundColor: t.surface, borderColor: t.border }]}>
      <Text variant="h3">Who to follow</Text>
      {ids.map((id) => (
        <FollowRow
          key={id}
          id={id}
          on={isLive ? !!liveFollows?.[id] : !!following[id]}
          onToggle={(on, name) => {
            if (isLive) {
              void liveFeed.follow(id, !on).then((ok) => ok && !on && toast(`You’re following ${name}`, '✨'));
              return;
            }
            setFollowing({ ...following, [id]: !on });
            if (!on) toast(`You’re following ${name}`, '✨');
          }}
        />
      ))}
    </View>
  );
}

function FollowRow({ id, on, onToggle }: { id: string; on: boolean; onToggle: (on: boolean, name: string) => void }) {
  const a = useAuthor(id);
  return (
    <View style={styles.followRow}>
      <Avatar photo={a.avatar} initials={a.initials} size={42} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text variant="smallStrong" numberOfLines={1}>
          {a.name}
        </Text>
        <Text variant="small" color="textMuted" numberOfLines={1} style={{ fontSize: 12 }}>
          {a.meta}
        </Text>
      </View>
      <Button title={on ? 'Following' : 'Follow'} size="sm" variant={on ? 'secondary' : 'inverse'} onPress={() => onToggle(on, a.name)} />
    </View>
  );
}

/** Horizontal trending hashtags for the mobile feed. */
export function TrendingChips({ onTag, active }: { onTag: (tag: string) => void; active?: string }) {
  const t = useTheme();
  const list = useTrendingTags();
  if (list.length === 0) return null;
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingHorizontal: 16 }}>
      {list.map((tr, i) => {
        const on = active === tr.tag;
        return (
          <Tap key={tr.tag} haptic onPress={() => onTag(tr.tag)} style={[styles.chip, { borderColor: on ? 'transparent' : t.border, backgroundColor: t.surface }]}>
            {on && <LinearGradient colors={brandGlow} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />}
            <Text variant="smallStrong" style={{ color: on ? '#fff' : t.text }}>
              {i < 3 ? '🔥 ' : ''}
              {tr.tag}
            </Text>
            <Text variant="small" style={{ color: on ? 'rgba(255,255,255,0.85)' : t.textMuted, fontSize: 12 }}>
              {compact(tr.posts)}
            </Text>
          </Tap>
        );
      })}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: radius.xl, borderWidth: StyleSheet.hairlineWidth, padding: 18, gap: 12 },
  trendRow: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  rank: { fontFamily: fonts.display, fontSize: 28, width: 26, textAlign: 'center' },
  hot: { height: 220, borderRadius: radius.xl, overflow: 'hidden', padding: 18, justifyContent: 'flex-end' },
  liveBadge: {
    position: 'absolute',
    top: 14,
    left: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#F2C230',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radius.pill,
  },
  liveDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: '#0D0C1D' },
  followRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 36,
    paddingHorizontal: 12,
    borderRadius: radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
});
