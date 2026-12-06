import { Redirect, router, useLocalSearchParams } from 'expo-router';

import { Conversation } from '@/components/chat/conversation';
import { Screen } from '@/components/ui/layout';
import { useLayout } from '@/hooks/use-layout';
import { useChatKey } from '@/lib/chat/hooks';

/** Phone: a full-screen conversation. Desktop shows chats side by side, so redirect there. */
export default function ChatRoute() {
  const params = useLocalSearchParams<{ id: string }>();
  // Live: alerts link to the chat's database id; a direct chat's id in the app is dm-<person>.
  const id = useChatKey(params.id);
  const { isDesktop } = useLayout();
  if (isDesktop) return <Redirect href={{ pathname: '/chats', params: { c: id } }} />;
  return (
    <Screen noTopInset>
      <Conversation chatId={id} onBack={() => (router.canGoBack() ? router.back() : router.replace('/chats'))} />
    </Screen>
  );
}
