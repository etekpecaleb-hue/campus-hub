import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import Animated, { FadeIn, FadeInUp } from 'react-native-reanimated';

import { ChatAvatar, chatTitle } from '@/components/chat/chat-list';
import { Button } from '@/components/ui/button';
import { Glass } from '@/components/ui/glass';
import { Icon } from '@/components/ui/icon';
import { Tap } from '@/components/ui/tap';
import { Text } from '@/components/ui/text';
import { useChats, type Chat } from '@/store/chats';
import { radius } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

/** Bottom sheet listing your chats (announcement channels excluded) to share something into. */
export function ChatPicker({ title, onPick, onClose, only }: { title: string; onPick: (chatId: string) => void; onClose: () => void; only?: (chat: Chat) => boolean }) {
  const t = useTheme();
  // Select the stable array, filter outside — a selector returning a new array re-renders forever.
  const chats = useChats((s) => s.chats).filter((c) => c.kind !== 'announcement' && (!only || only(c)));
  return (
    <Animated.View entering={FadeIn.duration(150)} style={[StyleSheet.absoluteFill, styles.wrap, { backgroundColor: t.overlay }]}>
      <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Close" />
      <Animated.View entering={FadeInUp.duration(220)} style={styles.sheet}>
        <Glass variant="sheet" bare style={StyleSheet.absoluteFill} />
        <View style={styles.head}>
          <Text variant="h3" style={{ flex: 1 }}>
            {title}
          </Text>
          <Tap onPress={onClose} accessibilityLabel="Close">
            <Icon name="close" size={22} color="textMuted" />
          </Tap>
        </View>
        <ScrollView contentContainerStyle={{ gap: 4, paddingBottom: 8 }}>
          {chats.map((c) => (
            <Tap key={c.id} scaleTo={0.99} onPress={() => onPick(c.id)} style={styles.row}>
              <ChatAvatar chat={c} size={42} />
              <Text variant="bodyStrong" numberOfLines={1} style={{ flex: 1 }}>
                {chatTitle(c)}
              </Text>
              <Icon name="send" size={16} color="primary" />
            </Tap>
          ))}
        </ScrollView>
        <Button title="Cancel" variant="secondary" full onPress={onClose} />
      </Animated.View>
    </Animated.View>
  );
}

/** The picker in its own Modal — for cards deep inside a list, where an overlay would be clipped by the card. */
export function ChatPickerModal(props: Parameters<typeof ChatPicker>[0]) {
  return (
    <Modal visible transparent animationType="none" statusBarTranslucent onRequestClose={props.onClose}>
      <ChatPicker {...props} />
    </Modal>
  );
}

const styles = StyleSheet.create({
  wrap: { justifyContent: 'flex-end', alignItems: 'center', zIndex: 40 },
  sheet: { width: '100%', maxWidth: 560, maxHeight: '75%', borderTopLeftRadius: radius.xxl, borderTopRightRadius: radius.xxl, padding: 18, gap: 10, overflow: 'hidden' },
  head: { flexDirection: 'row', alignItems: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 6, borderRadius: radius.md },
});
