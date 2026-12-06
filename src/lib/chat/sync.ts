/**
 * Live mode: runs the chat engine (lib/chat/live) for the account the shared app is showing
 * (`session.as`: student or staff, when it's signed in). Started once by the root layout
 * (useChatSync); does nothing in mock mode, where the store alone is the prototype.
 *
 *  · Signing in, out or switching account starts the engine for that account or stops it.
 *  · The app coming to the front catches up and sends what was waiting; on the web the browser's
 *    online/offline events drive the store's `online` flag (the banner and the outbox).
 *  · Screens reach the engine through the small functions below, which do nothing until it runs.
 */
import { AppState, Platform } from 'react-native';

import { isLive } from '@/lib/backend/config';
import { useChats } from '@/store/chats';
import { useSession } from '@/store/session';

import type { ChatEngine, ChatEngineDeps, MessageReceipt } from './live';
import type { OutboxStorage } from './outbox';

type Session = ReturnType<typeof useSession.getState>;

/** The profile id of the account the shared app shows, if it's signed in. */
function account(s: Session = useSession.getState()) {
  return s[s.as] ? (s.accounts[s.as]?.userId ?? null) : null;
}

let engine: ChatEngine | null = null;
let loading: Promise<ChatEngine> | null = null;
/** The conversation on screen, kept for an engine that starts after it opened (a link at launch). */
let onScreen: string | null = null;

/** Loaded only in live mode, so mock builds never run it. */
function load(say: ChatEngineDeps['say']) {
  loading ??= Promise.all([import('./live'), import('@/lib/backend/storage')]).then(([{ createChatEngine }, { authStorage }]) => {
    const storage = (key: string): OutboxStorage | null =>
      authStorage ? { read: () => authStorage.getItem(key), write: (value) => authStorage.setItem(key, value) } : null;
    engine = createChatEngine({ say, storage });
    return engine;
  });
  return loading;
}

/** Starts following the session; returns the stop function. */
export function startChatSync(say: ChatEngineDeps['say']): () => void {
  if (!isLive) return () => undefined;
  let stopped = false;
  let current: string | null | undefined;

  const follow = async () => {
    const user = account();
    if (user === current) return;
    current = user;
    const e = await load(say);
    if (stopped || current !== user) return;
    if (!user) return e.stop();
    const started = e.start(user);
    if (onScreen) e.view(onScreen, true);
    await started;
  };
  void follow();
  const offSession = useSession.subscribe((s, prev) => {
    if (account(s) !== account(prev)) void follow();
  });

  const appState = AppState.addEventListener('change', (state) => engine?.setActive(state === 'active'));

  let offNetwork: () => void = () => undefined;
  if (Platform.OS === 'web' && typeof window !== 'undefined') {
    const online = () => useChats.getState().setOnline(true);
    const offline = () => useChats.getState().setOnline(false);
    window.addEventListener('online', online);
    window.addEventListener('offline', offline);
    if (typeof navigator !== 'undefined' && navigator.onLine === false) offline();
    offNetwork = () => {
      window.removeEventListener('online', online);
      window.removeEventListener('offline', offline);
    };
  }

  return () => {
    stopped = true;
    offSession();
    appState.remove();
    offNetwork();
    engine?.stop();
  };
}

// ── For screens (all no-ops in mock mode) ───────────────────────────────────────────────────

/** A conversation is on screen (true) or closed (false). */
export function chatView(chatId: string, open: boolean) {
  if (open) onScreen = chatId;
  else if (onScreen === chatId) onScreen = null;
  engine?.view(chatId, open);
}

/** You're typing in this chat (throttled; the others see "typing…"). */
export function chatTyping(chatId: string) {
  engine?.typing(chatId);
}

/** Who has received and read your message (Message info). Empty in mock mode. */
export async function chatReceipts(chatId: string, messageId: string): Promise<MessageReceipt[]> {
  return engine ? engine.receiptsFor(chatId, messageId) : [];
}

export async function reportChatMessage(messageId: string, reason: string) {
  return engine?.reportMessage(messageId, reason) ?? null;
}

export async function reportChatPerson(personId: string, reason: string, chatId?: string) {
  return engine?.reportPerson(personId, reason, chatId) ?? null;
}

export async function reportWholeChat(chatId: string, reason: string) {
  return engine?.reportChat(chatId, reason) ?? null;
}

export async function removeChatMember(chatId: string, personId: string) {
  await engine?.removeMember(chatId, personId);
}

export async function chatInviteCode(chatId: string, reset = false) {
  return engine?.inviteCode(chatId, reset) ?? null;
}
