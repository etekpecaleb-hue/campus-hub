import { useEffect } from 'react';

import { useChats } from '@/store/chats';

import { chatView } from './sync';

/**
 * Live: tells the chat engine this conversation is on screen (its history, members and ticks load,
 * and the server holds back alerts about it while you look). Mock mode: does nothing.
 */
export function useChatView(chatId: string) {
  useEffect(() => {
    chatView(chatId, true);
    return () => chatView(chatId, false);
  }, [chatId]);
}

/**
 * The app's id for the chat a link points at. Links from alerts carry the chat's database id
 * (`/chat/<id>`); a direct chat's id in the app is `dm-<person>`, so it's looked up. Anything else
 * (every mock link) comes back as it is.
 */
export function useChatKey(id: string): string {
  return useChats((s) => (s.chats.some((c) => c.id === id) ? id : (s.chats.find((c) => c.serverId === id)?.id ?? id)));
}
