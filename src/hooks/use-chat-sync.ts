import { useEffect } from 'react';

import { toast } from '@/components/ui/toast';
import { isLive } from '@/lib/backend/config';
import { startChatSync } from '@/lib/chat/sync';

/**
 * Live mode: runs chats for the account the shared app shows (lib/chat/sync): the list, live
 * messages, the offline queue. Mock mode: does nothing (the chats store is the prototype).
 */
export function useChatSync() {
  useEffect(() => {
    if (!isLive) return;
    return startChatSync(toast);
  }, []);
}
