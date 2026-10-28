import { Redirect, router, useLocalSearchParams } from 'expo-router';

import { CommunityView } from '@/components/chat/communities';
import { Screen } from '@/components/ui/layout';
import { useLayout } from '@/hooks/use-layout';

export default function CommunityRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { isDesktop } = useLayout();
  if (isDesktop) return <Redirect href={{ pathname: '/chats', params: { community: id } }} />;
  return (
    <Screen noTopInset>
      <CommunityView
        id={id}
        onBack={() => (router.canGoBack() ? router.back() : router.replace('/chats'))}
        onOpenChat={(chatId) => router.push(`/chat/${chatId}`)}
      />
    </Screen>
  );
}
