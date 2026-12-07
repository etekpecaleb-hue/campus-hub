/**
 * Chats: direct messages, groups, class/department/hostel spaces and communities.
 *
 * Screens keep using store/chats exactly as in the prototype. In mock mode that store is the whole
 * story. In live mode lib/chat/live (started by useChatSync in the root layout) fills it from the
 * database, sends what screens do to the server, and keeps it current over Realtime. The rest of
 * this module is what screens need beyond the store: the open conversation, typing, receipts,
 * reports and group links. See supabase/README.md → "Chat".
 */
export { setChatAuth, type ChatAuth } from './auth';
export { useChatKey, useChatView } from './hooks';
export type { MessageReceipt } from './live';
export { chatInviteCode, chatReceipts, chatTyping, chatView, removeChatMember, reportChatMessage, reportChatPerson, reportWholeChat, startChatSync } from './sync';
export { ChatError, chatMessage } from './types';
