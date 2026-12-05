import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ScrollView, StyleSheet, TextInput, View, type TextInputInstance } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ArtTile } from '@/components/ui/art-tile';
import { Avatar } from '@/components/ui/avatar';
import { Chip } from '@/components/ui/chip';
import { Icon } from '@/components/ui/icon';
import { CircleButton, Divider } from '@/components/ui/layout';
import { Photo } from '@/components/ui/photo';
import { Tap } from '@/components/ui/tap';
import { Text } from '@/components/ui/text';
import { PAGE_MAX_WIDTH } from '@/components/web/page';
import { trending } from '@/data/feed';
import { useCatalogueEvents, useVendors } from '@/hooks/use-catalogue';
import { useLayout } from '@/hooks/use-layout';
import { useOnChange } from '@/hooks/use-on-change';
import { compact } from '@/lib/format';
import { searchAll, SEARCH_KINDS, TRY_SEARCHING, type SearchHit, type SearchKind } from '@/lib/search';
import { useChats } from '@/store/chats';
import { useFeed } from '@/store/feed';
import { useListings } from '@/store/listings';
import { useSearchHistory } from '@/store/search';
import { fonts, radius } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

type Scope = SearchKind | 'all';
const PREVIEW = 3;

export default function SearchScreen() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { isDesktop } = useLayout();
  const params = useLocalSearchParams<{ q?: string; scope?: Scope }>();
  const [query, setQuery] = useState(params.q ?? '');
  const [scope, setScope] = useState<Scope>(params.scope ?? 'all');
  const listings = useListings((s) => s.items);
  const myPosts = useFeed((s) => s.mine);
  const remember = useSearchHistory((s) => s.remember);
  const input = useRef<TextInputInstance>(null);

  // Arriving from the top bar with ?q= replaces whatever was typed before.
  useOnChange(params.q, (q) => {
    if (q !== undefined) setQuery(q);
  });
  useEffect(() => {
    const id = setTimeout(() => input.current?.focus(), 300);
    return () => clearTimeout(id);
  }, []);

  const vendors = useVendors();
  const events = useCatalogueEvents();
  const results = useMemo(() => searchAll(query, listings, myPosts, { vendors, events }), [query, listings, myPosts, vendors, events]);
  const total = SEARCH_KINDS.reduce((n, k) => n + results[k.key].length, 0);
  const active = query.trim().length >= 2;

  const box = (
    <View style={[styles.box, { backgroundColor: t.surface, borderColor: t.primary }]}>
      <Icon name="search" size={19} color="primary" />
      <TextInput
        ref={input}
        value={query}
        onChangeText={setQuery}
        onSubmitEditing={() => remember(query)}
        placeholder="Search food, people, events, past questions…"
        placeholderTextColor={t.textFaint}
        returnKeyType="search"
        style={[styles.input, { color: t.text }]}
      />
      {query.length > 0 && (
        <Tap onPress={() => setQuery('')} accessibilityLabel="Clear search" style={[styles.clear, { backgroundColor: t.surfaceAlt }]}>
          <Icon name="close" size={14} color="textMuted" />
        </Tap>
      )}
    </View>
  );

  const scopes = active && (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0, flexShrink: 0 }} contentContainerStyle={[styles.chips, isDesktop && { paddingHorizontal: 0 }]}>
      <Chip label={`All · ${total}`} selected={scope === 'all'} onPress={() => setScope('all')} />
      {SEARCH_KINDS.filter((k) => results[k.key].length > 0).map((k) => (
        <Chip key={k.key} label={`${k.label} · ${results[k.key].length}`} icon={k.icon} selected={scope === k.key} onPress={() => setScope(k.key)} />
      ))}
    </ScrollView>
  );

  const onHit = () => remember(query);

  const body = !active ? (
    <Idle onPick={setQuery} />
  ) : total === 0 ? (
    <View style={styles.empty}>
      <Text style={{ fontSize: 44 }}>🔍</Text>
      <Text variant="h3" center>
        Nothing on campus matches “{query.trim()}”
      </Text>
      <Text color="textMuted" center>
        Check the spelling, or try a course code, a dish or someone’s name.
      </Text>
      <View style={[styles.wrap, { justifyContent: 'center' }]}>
        {TRY_SEARCHING.slice(0, 5).map((s) => (
          <Chip key={s} label={s} onPress={() => setQuery(s)} />
        ))}
      </View>
    </View>
  ) : scope === 'all' ? (
    <View style={{ gap: 18 }}>
      {SEARCH_KINDS.filter((k) => results[k.key].length > 0).map((k) => (
        <Group key={k.key} title={k.label} count={results[k.key].length} onAll={results[k.key].length > PREVIEW ? () => setScope(k.key) : undefined}>
          {results[k.key].slice(0, PREVIEW).map((hit, i) => (
            <View key={hit.id}>
              {i > 0 && <Divider style={{ marginLeft: 68 }} />}
              <HitRow hit={hit} query={query} onOpen={onHit} />
            </View>
          ))}
        </Group>
      ))}
    </View>
  ) : (
    <Group title={SEARCH_KINDS.find((k) => k.key === scope)?.label ?? ''} count={results[scope].length}>
      {results[scope].map((hit, i) => (
        <View key={hit.id}>
          {i > 0 && <Divider style={{ marginLeft: 68 }} />}
          <HitRow hit={hit} query={query} onOpen={onHit} />
        </View>
      ))}
    </Group>
  );

  if (isDesktop) {
    return (
      <ScrollView style={{ flex: 1, backgroundColor: t.background }} contentContainerStyle={styles.deskScroll}>
        <View style={styles.desk}>
          <View style={{ gap: 4 }}>
            <Text variant="caption" color="textMuted">
              Search
            </Text>
            <Text variant="display">{active ? `Results for “${query.trim()}”` : 'Find anything on campus'}</Text>
          </View>
          {box}
          {scopes}
          {body}
        </View>
      </ScrollView>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: t.background, paddingTop: insets.top }}>
      <View style={styles.top}>
        <CircleButton icon="chevron-back" label="Back" onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} />
        <View style={{ flex: 1 }}>{box}</View>
      </View>
      {scopes}
      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 48 }} keyboardShouldPersistTaps="handled">
        {body}
      </ScrollView>
    </View>
  );
}

/** Before typing: recent searches, what's trending, and ideas. */
function Idle({ onPick }: { onPick: (q: string) => void }) {
  const recent = useSearchHistory((s) => s.recent);
  const forget = useSearchHistory((s) => s.forget);
  const clear = useSearchHistory((s) => s.clear);
  return (
    <Animated.View entering={FadeIn.duration(200)} style={{ gap: 22 }}>
      {recent.length > 0 && (
        <View style={{ gap: 10 }}>
          <View style={styles.between}>
            <Text variant="h3">Recent</Text>
            <Tap onPress={clear}>
              <Text variant="smallStrong" color="primary">
                Clear
              </Text>
            </Tap>
          </View>
          {recent.map((r) => (
            <View key={r} style={styles.recent}>
              <Icon name="time-outline" size={18} color="textMuted" />
              <Tap onPress={() => onPick(r)} style={{ flex: 1 }}>
                <Text>{r}</Text>
              </Tap>
              <Tap onPress={() => forget(r)} accessibilityLabel={`Remove ${r}`} hitSlop={8}>
                <Icon name="close" size={16} color="textFaint" />
              </Tap>
            </View>
          ))}
        </View>
      )}
      <View style={{ gap: 10 }}>
        <Text variant="h3">Trending on campus</Text>
        {trending.slice(0, 5).map((tr, i) => (
          <Tap key={tr.tag} onPress={() => router.push({ pathname: '/feed', params: { tag: tr.tag } })} style={styles.recent}>
            <Text style={{ fontFamily: fonts.display, fontSize: 18, width: 22 }} color="primary">
              {i + 1}
            </Text>
            <View style={{ flex: 1 }}>
              <Text variant="bodyStrong">{tr.tag}</Text>
              <Text variant="small" color="textMuted">
                {tr.context} · {compact(tr.posts)} posts
              </Text>
            </View>
            <Icon name="trending-up" size={18} color="primary" />
          </Tap>
        ))}
      </View>
      <View style={{ gap: 10 }}>
        <Text variant="h3">Try searching</Text>
        <View style={styles.wrap}>
          {TRY_SEARCHING.map((s) => (
            <Chip key={s} label={s} onPress={() => onPick(s)} />
          ))}
        </View>
      </View>
    </Animated.View>
  );
}

function Group({ title, count, onAll, children }: { title: string; count: number; onAll?: () => void; children: ReactNode }) {
  return (
    <View style={{ gap: 8 }}>
      <View style={styles.between}>
        <Text variant="caption" color="textMuted">
          {title} · {count}
        </Text>
        {onAll && (
          <Tap onPress={onAll}>
            <Text variant="smallStrong" color="primary">
              See all
            </Text>
          </Tap>
        )}
      </View>
      <GroupCard>{children}</GroupCard>
    </View>
  );
}

function GroupCard({ children }: { children: ReactNode }) {
  const t = useTheme();
  return <View style={[styles.card, { backgroundColor: t.surface, borderColor: t.border }]}>{children}</View>;
}

function HitRow({ hit, query, onOpen }: { hit: SearchHit; query: string; onOpen: () => void }) {
  const t = useTheme();
  const openDm = useChats((s) => s.openDm);
  const open = () => {
    onOpen();
    if (hit.personId) router.push(`/chat/${openDm(hit.personId)}`);
    else if (hit.href) router.push(hit.href);
  };
  return (
    <Tap scaleTo={0.99} onPress={open} style={styles.hit}>
      {hit.avatar ? (
        <Avatar initials={hit.avatar.initials} photo={hit.avatar.photo} size={44} />
      ) : hit.photo ? (
        <Photo id={hit.photo} requestWidth={96} requestHeight={96} width={44} height={44} radius={12} fallbackEmoji={hit.emoji} fallbackGradient={hit.gradient} />
      ) : hit.icon ? (
        <View style={[styles.iconTile, { backgroundColor: t.primarySoft }]}>
          <Icon name={hit.icon} size={20} color="primary" />
        </View>
      ) : (
        <ArtTile emoji={hit.emoji ?? '✨'} gradient={hit.gradient ?? 'ember'} size={44} radius={12} />
      )}
      <View style={{ flex: 1, gap: 2 }}>
        <Highlight text={hit.title} query={query} />
        <Text variant="small" color="textMuted" numberOfLines={1}>
          {hit.subtitle}
        </Text>
      </View>
      <Icon name={hit.personId ? 'chatbubble-ellipses-outline' : 'chevron-forward'} size={16} color="textFaint" />
    </Tap>
  );
}

/** The title with the matched part in bold brand colour. */
function Highlight({ text, query }: { text: string; query: string }) {
  const q = query.trim().replace(/^#/, '');
  const i = q ? text.toLowerCase().indexOf(q.toLowerCase()) : -1;
  if (i < 0) {
    return (
      <Text variant="bodyStrong" numberOfLines={2}>
        {text}
      </Text>
    );
  }
  return (
    <Text variant="bodyStrong" numberOfLines={2}>
      {text.slice(0, i)}
      <Text variant="bodyStrong" color="primary">
        {text.slice(i, i + q.length)}
      </Text>
      {text.slice(i + q.length)}
    </Text>
  );
}

const styles = StyleSheet.create({
  top: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, paddingTop: 8, paddingBottom: 12 },
  box: { flexDirection: 'row', alignItems: 'center', gap: 10, height: 50, paddingHorizontal: 14, borderRadius: radius.lg, borderWidth: 1.5 },
  input: { flex: 1, height: '100%', fontFamily: fonts.medium, fontSize: 16 },
  clear: { width: 26, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  chips: { gap: 8, paddingHorizontal: 16, paddingBottom: 4 },
  empty: { alignItems: 'center', gap: 10, paddingVertical: 32, maxWidth: 460, alignSelf: 'center' },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  recent: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 6 },
  card: { borderRadius: radius.xl, borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden' },
  hit: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12 },
  iconTile: { width: 44, height: 44, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  deskScroll: { paddingHorizontal: 32, paddingTop: 28, paddingBottom: 56 },
  desk: { width: '100%', maxWidth: Math.min(PAGE_MAX_WIDTH, 860), alignSelf: 'center', gap: 18 },
});
