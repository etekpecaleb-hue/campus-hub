import { Redirect, router, useLocalSearchParams } from 'expo-router';

import { ChatInfo } from '@/components/chat/chat-info';
import { Screen } from '@/components/ui/layout';
import { useLayout } from '@/hooks/use-layout';

/** Phone: contact/group info as its own screen. Desktop shows it as a panel beside the chat. */
export default function ChatInfoRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { isDesktop } = useLayout();
  if (isDesktop) return <Redirect href={{ pathname: '/chats', params: { c: id, info: '1' } }} />;
  return (
    <Screen noTopInset>
      <ChatInfo
        chatId={id}
        mode="screen"
        onClose={() => (router.canGoBack() ? router.back() : router.replace(`/chat/${id}`))}
        onOpenChat={(chatId) => router.push(`/chat/${chatId}`)}
      />
    </Screen>
  );
}
