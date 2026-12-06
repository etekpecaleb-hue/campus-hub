import { LinearGradient } from 'expo-linear-gradient';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, TextInput, View } from 'react-native';

import { ChatInfo } from '@/components/chat/chat-info';
import { ChatList } from '@/components/chat/chat-list';
import { CommunitiesList, CommunityView } from '@/components/chat/communities';
import { ContactsView } from '@/components/chat/contacts';
import { Conversation } from '@/components/chat/conversation';
import { ProfileButton } from '@/components/profile-button';
import { CampusCamera, type Capture } from '@/components/camera/campus-camera';
import { ChatPicker } from '@/components/chat/chat-picker';
import { Icon } from '@/components/ui/icon';
import { CircleButton, Screen } from '@/components/ui/layout';
import { Segmented } from '@/components/ui/segmented';
import { Stripes } from '@/components/ui/stripes';
import { Tap } from '@/components/ui/tap';
import { toast } from '@/components/ui/toast';
import { Text } from '@/components/ui/text';
import { RailToggle, SideRail } from '@/components/web/side-rail';
import { useLayout } from '@/hooks/use-layout';
import { useOnChange } from '@/hooks/use-on-change';
import { useChatKey } from '@/lib/chat/hooks';
import { useChats, useUnreadChats } from '@/store/chats';
import { brandGlow, fonts, inkGlow, palette, radius } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

type Section = 'chats' | 'communities' | 'contacts';
type Selection = { type: 'chat' | 'community'; id: string } | null;

export default function ChatsScreen() {
  const t = useTheme();
  const { isDesktop, bottomSpace } = useLayout();
  const params = useLocalSearchParams<{ c?: string; community?: string; tab?: Section; info?: string }>();
  const [infoOpen, setInfoOpen] = useState(params.info === '1');
  const [section, setSection] = useState<Section>(params.tab ?? (params.community ? 'communities' : 'chats'));
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<Selection>(
    params.c ? { type: 'chat', id: params.c } : params.community ? { type: 'community', id: params.community } : null,
  );
  const openDm = useChats((s) => s.openDm);
  const unread = useUnreadChats();
  // Live: links from alerts carry the chat's database id; the list knows a direct chat as dm-<person>.
  const chatKey = useChatKey(selected?.type === 'chat' ? selected.id : '');
  // A chat deleted from the list (or a stale link) falls back to the empty pane.
  const chatGone = useChats((s) => selected?.type === 'chat' && !s.chats.some((c) => c.id === chatKey));

  // Deep links (?c=, ?community=, ?tab=) re-select when they change.
  useOnChange(`${params.c ?? ''}|${params.info ?? ''}`, () => {
    if (params.c) {
      setSection('chats');
      setSelected({ type: 'chat', id: params.c });
      setInfoOpen(params.info === '1');
    }
  });
  useOnChange(params.community, (community) => {
    if (community) {
      setSection('communities');
      setSelected({ type: 'community', id: community });
    }
  });
  useOnChange(params.tab, (tab) => {
    if (tab) setSection(tab);
  });

  const openChat = (id: string) => {
    if (isDesktop) {
      setSection('chats');
      setSelected({ type: 'chat', id });
      setInfoOpen(false);
    } else router.push(`/chat/${id}`);
  };

  // Camera → pick a chat → the photo is sent there.
  const [camera, setCamera] = useState(false);
  const [toSend, setToSend] = useState<Capture>();
  const send = useChats((s) => s.send);
  const chatTitleOf = useChats((s) => s.chats);
  const cameraFlow = (
    <>
      <CampusCamera
        visible={camera}
        purpose="chat"
        onClose={() => setCamera(false)}
        onDone={(capture) => {
          setCamera(false);
          setToSend(capture);
        }}
      />
      {toSend && (
        <ChatPicker
          title={toSend.kind === 'video' ? 'Send video to…' : 'Send photo to…'}
          onClose={() => setToSend(undefined)}
          onPick={(chatId) => {
            const stickers = toSend.stickers.map((s) => s.label).join('  ');
            send(chatId, { kind: 'image', photo: toSend.uri, filter: toSend.filter, text: [toSend.caption, stickers].filter(Boolean).join('  ') || undefined });
            setToSend(undefined);
            toast(`Sent to ${chatTitleOf.find((c) => c.id === chatId)?.title ?? 'the chat'}`, '📨');
            openChat(chatId);
          }}
        />
      )}
    </>
  );

  const openCommunity = (id: string) => (isDesktop ? setSelected({ type: 'community', id }) : router.push(`/community/${id}`));
  const message = (personId: string) => openChat(openDm(personId));

  const header = (
    <View style={[styles.head, isDesktop && { paddingTop: 18 }]}>
      {!isDesktop && <ProfileButton />}
      <Text variant="h1" style={{ flex: 1 }}>
        Chats
      </Text>
      <CircleButton icon="camera-outline" label="Camera" onPress={() => setCamera(true)} />
      <CircleButton icon="create-outline" label="New chat" onPress={() => setSection('contacts')} />
      {isDesktop && <RailToggle id="chats-list" side="left" label="chat list" />}
    </View>
  );

  const search = (
    <View style={[styles.search, { backgroundColor: t.surfaceAlt }]}>
      <Icon name="search" size={18} color="textMuted" />
      <TextInput
        value={query}
        onChangeText={setQuery}
        placeholder={section === 'contacts' ? 'Search contacts' : section === 'communities' ? 'Search communities' : 'Search chats'}
        placeholderTextColor={t.textFaint}
        style={[styles.searchInput, { color: t.text }]}
      />
    </View>
  );

  const tabs = (
    <Segmented<Section>
      value={section}
      onChange={setSection}
      options={[
        { key: 'chats', label: 'Chats', icon: 'chatbubbles-outline' },
        { key: 'communities', label: 'Communities', icon: 'people-outline' },
        { key: 'contacts', label: 'Contacts', icon: 'call-outline' },
      ]}
    />
  );

  // Phones keep only the title bar fixed: the search and section switch scroll away with the list,
  // so more chats fit on screen. Scroll back to the top to reach them.
  const listTop = isDesktop ? undefined : (
    <View style={{ paddingHorizontal: 16, gap: 10, paddingBottom: 10 }}>
      {search}
      {tabs}
    </View>
  );

  const body =
    section === 'chats' ? (
      <ChatList selectedId={selected?.type === 'chat' ? chatKey : undefined} onOpen={openChat} query={query} header={listTop} />
    ) : section === 'communities' ? (
      <CommunitiesList selectedId={selected?.type === 'community' ? selected.id : undefined} onOpen={openCommunity} header={listTop} />
    ) : (
      <ContactsView onMessage={message} onOpenChat={openChat} query={query} header={listTop} />
    );

  if (isDesktop) {
    return (
      <View style={{ flex: 1, flexDirection: 'row' }}>
        <SideRail id="chats-list" side="left" title="Chats" icon="chatbubbles" width={420} badge={unread} scroll={false} bare>
          {header}
          <View style={{ paddingHorizontal: 14, gap: 10, paddingBottom: 10 }}>
            {search}
            {tabs}
          </View>
          {body}
        </SideRail>
        <View style={{ flex: 1 }}>
          {selected?.type === 'chat' && !chatGone ? (
            <View style={{ flex: 1, flexDirection: 'row' }}>
              <View style={{ flex: 1 }}>
                <Conversation key={chatKey} chatId={chatKey} onOpenInfo={() => setInfoOpen(!infoOpen)} />
              </View>
              {infoOpen && (
                <View style={[styles.info, { borderColor: t.border }]}>
                  <ChatInfo key={chatKey} chatId={chatKey} mode="panel" onClose={() => setInfoOpen(false)} onOpenChat={openChat} />
                </View>
              )}
            </View>
          ) : selected?.type === 'community' ? (
            <CommunityView key={selected.id} id={selected.id} onOpenChat={openChat} />
          ) : (
            <EmptyPane onContacts={() => setSection('contacts')} />
          )}
        </View>
      </View>
    );
  }

  return (
    <Screen>
      {header}
      {body}
      <Tap haptic scaleTo={0.9} onPress={() => setSection('contacts')} accessibilityLabel="New chat" style={[styles.fab, { bottom: bottomSpace - 18 }]}>
        <LinearGradient colors={brandGlow} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
        <Icon name="chatbubble-ellipses" size={24} tint="#fff" />
      </Tap>
      {cameraFlow}
    </Screen>
  );
}

function EmptyPane({ onContacts }: { onContacts: () => void }) {
  return (
    <LinearGradient colors={inkGlow} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.empty}>
      <View style={[styles.glow, { backgroundColor: palette.ember, width: 420, height: 420, right: -120, top: -160, opacity: 0.4 }]} />
      <View style={[styles.glow, { backgroundColor: palette.raspberry, width: 260, height: 260, left: -80, bottom: -120, opacity: 0.25 }]} />
      <Stripes color="rgba(255,255,255,0.04)" />
      <Text style={{ fontSize: 64 }}>💬</Text>
      <Text style={{ fontFamily: fonts.display, fontSize: 32, lineHeight: 36, color: '#fff', textAlign: 'center' }}>Campus Hub Chats</Text>
      <Text style={{ color: 'rgba(255,255,255,0.8)', textAlign: 'center', maxWidth: 420, fontFamily: fonts.medium, fontSize: 15, lineHeight: 22 }}>
        Message classmates, your hostel and your clubs. Messages queue when the network drops and send the moment you’re back.
      </Text>
      <Tap scaleTo={0.97} onPress={onContacts} style={styles.emptyBtn}>
        <Icon name="people" size={18} tint="#0D0C1D" />
        <Text variant="title" style={{ color: '#0D0C1D' }}>
          Start a chat from Contacts
        </Text>
      </Tap>
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16, paddingTop: 6, paddingBottom: 8 },
  info: { width: 380, borderLeftWidth: StyleSheet.hairlineWidth },
  search: { flexDirection: 'row', alignItems: 'center', gap: 8, height: 44, borderRadius: radius.pill, paddingHorizontal: 14 },
  searchInput: { flex: 1, height: '100%', fontFamily: fonts.medium, fontSize: 15, outlineWidth: 0 },
  fab: {
    position: 'absolute',
    right: 18,
    width: 58,
    height: 58,
    borderRadius: 20,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#067C35',
    shadowOpacity: 0.45,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 },
    elevation: 8,
  },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 14, padding: 32, overflow: 'hidden' },
  glow: { position: 'absolute', borderRadius: 999 },
  emptyBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    height: 48,
    paddingHorizontal: 20,
    borderRadius: radius.pill,
    backgroundColor: '#F2C230',
    marginTop: 8,
  },
});
