import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { createChatApi } from './api';
import { seedChats, seedFolders, seedJoined, seedMessages } from './mock';
import { backoffMs, createOutbox, type OutboxItem, type OutboxStorage } from './outbox';
import { dmKey, isProfileId, localFiles, statusFor, toChat, toMessage, toSend, toSettings, uuid, type Mapper } from './rows';
import { appended, deleted, edited, forwardCopy, movedToTop, myReaction, myVotes, readChat, reactionsOf, restored, setReaction, starred, toggledReaction, voted } from './state';
import { ChatError, chatMessage, isRetryable, type Chat, type ChatRow, type Message, type MessageRow, type NewMessage } from './types';

const ME = '00000000-0000-0000-0000-000000000080';
const BOLA = '00000000-0000-0000-0000-000000000081';
const CHIDI = '00000000-0000-0000-0000-000000000082';
const CHAT = '11111111-1111-4111-8111-111111111111';
const ISO = '2026-12-07T10:00:00.000Z';
const T = Date.parse(ISO);
/** The device clock runs a second behind the server here. */
const m: Mapper = { me: ME, toDevice: (ms) => ms - 1000 };

// ── The offline outbox ──────────────────────────────────────────────────────────────────────

function memory(initial: string | null = null): OutboxStorage & { value: string | null } {
  const box = {
    value: initial,
    read: () => box.value,
    write: (v: string) => {
      box.value = v;
    },
  };
  return box;
}

/** An outbox on a clock the test moves by hand; timers never fire on their own. */
function harness(deliver: (item: OutboxItem, save: (patch: Partial<OutboxItem>) => void) => Promise<unknown>, storage = memory()) {
  let now = 1_000;
  const sent: string[] = [];
  const failed: [string, string][] = [];
  const box = createOutbox({
    storage,
    now: () => now,
    setTimer: () => 0,
    clearTimer: () => undefined,
    deliver,
    onSent: (item) => sent.push(item.id),
    onFailed: (item, code) => failed.push([item.id, code]),
  });
  return {
    box,
    sent,
    failed,
    storage,
    advance: (ms: number) => {
      now += ms;
    },
    item: (id: string, chatKey: string, createdAt = now): Omit<OutboxItem, 'attempts' | 'nextAt'> => ({ id, chatKey, message: { kind: 'text', text: id }, createdAt }),
  };
}

describe('outbox', () => {
  test('waits 2 s, 4 s, 8 s… up to a minute; a minute for the rate limit', () => {
    assert.equal(backoffMs(1), 2_000);
    assert.equal(backoffMs(2), 4_000);
    assert.equal(backoffMs(3), 8_000);
    assert.equal(backoffMs(9), 60_000);
    assert.equal(backoffMs(1, 'slow_down'), 60_000);
  });

  test('sends each chat’s messages in the order they were written', async () => {
    const order: string[] = [];
    const h = harness(async (item) => order.push(item.id));
    h.box.pause();
    await h.box.enqueue(h.item('b1', 'chat-b', 3));
    await h.box.enqueue(h.item('a1', 'chat-a', 1));
    await h.box.enqueue(h.item('a2', 'chat-a', 2));
    await h.box.resume();
    await h.box.idle();
    assert.deepEqual(order, ['a1', 'a2', 'b1']);
    assert.deepEqual(h.sent, ['a1', 'a2', 'b1']);
    assert.equal(h.box.pending().length, 0);
  });

  test('a message that has to wait holds back the rest of its chat, not other chats', async () => {
    let busy = true;
    const h = harness(async (item) => {
      if (item.id === 'a1' && busy) throw new ChatError('slow_down');
      return item.id;
    });
    h.box.pause();
    await h.box.enqueue(h.item('a1', 'chat-a', 1));
    await h.box.enqueue(h.item('a2', 'chat-a', 2));
    await h.box.enqueue(h.item('b1', 'chat-b', 3));
    await h.box.resume();
    await h.box.idle();
    assert.deepEqual(h.sent, ['b1']);
    assert.deepEqual(
      h.box.pending().map((i) => [i.id, i.attempts, i.lastError ?? '']),
      [
        ['a1', 1, 'slow_down'],
        ['a2', 0, ''],
      ],
    );
    // Not due yet: nothing goes.
    h.advance(30_000);
    await h.box.start();
    assert.deepEqual(h.sent, ['b1']);
    // A minute later the server lets it through, then the next one follows.
    busy = false;
    h.advance(30_000);
    await h.box.start();
    await h.box.idle();
    assert.deepEqual(h.sent, ['b1', 'a1', 'a2']);
  });

  test('offline (or signed out) holds every chat until it’s back', async () => {
    let online = false;
    const h = harness(async (item) => {
      if (!online) throw new ChatError('offline');
      return item.id;
    });
    h.box.pause();
    await h.box.enqueue(h.item('a1', 'chat-a', 1));
    await h.box.enqueue(h.item('b1', 'chat-b', 2));
    await h.box.resume();
    await h.box.idle();
    assert.deepEqual(h.sent, []);
    assert.equal(h.box.pending().find((i) => i.id === 'b1')?.attempts, 0, 'the other chat waited without trying');
    online = true;
    await h.box.resume();
    await h.box.idle();
    assert.deepEqual(h.sent, ['a1', 'b1']);
  });

  test('anything that isn’t a ChatError counts as being offline', async () => {
    const h = harness(async () => {
      throw new TypeError('Network request failed');
    });
    await h.box.enqueue(h.item('a1', 'chat-a'));
    await h.box.idle();
    assert.deepEqual(h.failed, []);
    assert.equal(h.box.pending()[0].lastError, 'offline');
  });

  test('a message the server refuses for good is handed back, and the chat moves on', async () => {
    const h = harness(async (item) => {
      if (item.id === 'a1') throw new ChatError('blocked');
      return item.id;
    });
    h.box.pause();
    await h.box.enqueue(h.item('a1', 'chat-a', 1));
    await h.box.enqueue(h.item('a2', 'chat-a', 2));
    await h.box.resume();
    await h.box.idle();
    assert.deepEqual(h.failed, [['a1', 'blocked']]);
    assert.deepEqual(h.sent, ['a2']);
  });

  test('waiting messages survive a restart', async () => {
    const storage = memory();
    const first = harness(async () => {
      throw new ChatError('offline');
    }, storage);
    await first.box.enqueue(first.item('a1', 'chat-a'));
    await first.box.idle();
    first.box.stop();
    assert.match(storage.value ?? '', /"a1"/);

    const second = harness(async (item) => item.id, storage);
    second.advance(5_000); // the app opens again later, after the retry was due
    await second.box.start();
    await second.box.idle();
    assert.deepEqual(second.sent, ['a1']);
    assert.equal(JSON.parse(storage.value ?? '[]').length, 0);
  });

  test('unreadable storage starts empty', async () => {
    const h = harness(async (item) => item.id, memory('{not json'));
    await h.box.start();
    assert.deepEqual(h.box.pending(), []);
  });

  test('a deleted message stops waiting; one that already went reports false', async () => {
    const h = harness(async (item) => item.id);
    h.box.pause();
    await h.box.enqueue(h.item('a1', 'chat-a'));
    assert.equal(h.box.has('a1'), true);
    assert.equal(h.box.remove('a1'), true);
    await h.box.resume();
    assert.deepEqual(h.sent, []);
    assert.equal(h.box.remove('a1'), false);
  });

  test('an upload finished before a failure isn’t repeated on the retry', async () => {
    let uploads = 0;
    let fail = true;
    const h = harness(async (item, save) => {
      if (item.message.photo === 'file:///photo.jpg') {
        uploads += 1;
        save({ message: { ...item.message, photo: `chats/rsu/${ME}/p.jpg` } });
      }
      if (fail) throw new ChatError('offline');
      return item.message.photo;
    });
    await h.box.enqueue({ id: 'p1', chatKey: 'chat-a', message: { kind: 'image', photo: 'file:///photo.jpg' } });
    await h.box.idle();
    fail = false;
    await h.box.resume();
    await h.box.idle();
    assert.equal(uploads, 1);
    assert.deepEqual(h.sent, ['p1']);
    assert.match(h.storage.value ?? '', /^\[\]$/);
  });
});

// ── The prototype's transitions (what the mock store does) ──────────────────────────────────

const chat = (over: Partial<Chat> = {}): Chat => ({ id: 'c1', kind: 'dm', title: 'Amaka', unread: 0, ...over });
const msg = (over: Partial<Message> = {}): Message => ({ id: 'm1', from: 'amaka', kind: 'text', text: 'Hi', at: 1, ...over });

describe('chat state (mock store)', () => {
  test('the sample chats are complete', () => {
    const ids = seedChats.map((c) => c.id);
    assert.equal(new Set(ids).size, ids.length, 'chat ids are unique');
    for (const c of seedChats) {
      if (c.kind === 'dm') assert.ok(c.personId, `${c.id} has a person`);
      assert.ok(seedMessages[c.id]?.length, `${c.id} has messages`);
    }
    assert.ok(seedFolders.some((f) => f.auto === 'business'));
    assert.equal(typeof seedJoined, 'object');
  });

  test('a message from someone else bumps the unread count; yours doesn’t', () => {
    const s = { chats: [chat()], messages: {} };
    assert.equal(appended(s, 'c1', msg(), true).chats[0].unread, 1);
    const mine = appended(s, 'c1', msg({ from: 'me' }), false);
    assert.equal(mine.chats[0].unread, 0);
    assert.equal(mine.messages.c1.length, 1);
  });

  test('sending moves the chat to the top; reading clears the dot (same list when nothing changes)', () => {
    const list = [chat({ id: 'a' }), chat({ id: 'b', unread: 2, markedUnread: true })];
    assert.deepEqual(
      movedToTop(list, 'b').map((c) => c.id),
      ['b', 'a'],
    );
    const read = readChat(list, 'b');
    assert.deepEqual([read[1].unread, read[1].markedUnread], [0, false]);
    assert.equal(readChat(read, 'b'), read);
  });

  test('mock reactions toggle; live reactions are one each', () => {
    const messages = { c1: [msg()] };
    const once = toggledReaction(messages, 'c1', 'm1', '🔥');
    assert.deepEqual(once.c1[0].reactions, ['🔥']);
    assert.deepEqual(toggledReaction(once, 'c1', 'm1', '🔥').c1[0].reactions, []);

    let live = setReaction(messages, 'c1', 'm1', 'me', '❤️');
    live = setReaction(live, 'c1', 'm1', BOLA, '😂');
    live = setReaction(live, 'c1', 'm1', CHIDI, '😂');
    assert.deepEqual(live.c1[0].reactions, ['😂', '❤️']);
    assert.equal(myReaction(live.c1[0], '❤️'), null, 'the same emoji again takes yours away');
    assert.equal(myReaction(live.c1[0], '🔥'), '🔥');
    live = setReaction(live, 'c1', 'm1', 'me', null);
    assert.deepEqual(live.c1[0].reactors, { [BOLA]: '😂', [CHIDI]: '😂' });
    assert.equal(reactionsOf({}), undefined);
  });

  test('deleting for everyone leaves a tombstone and unpins; for you it disappears (and undo puts it back)', () => {
    const s = { chats: [chat({ pinnedMessageId: 'm1' })], messages: { c1: [msg({ reactions: ['🔥'], starred: true }), msg({ id: 'm2' })] } };
    const everyone = deleted(s, 'c1', 'm1', true);
    assert.deepEqual([everyone.messages.c1[0].deleted, everyone.messages.c1[0].text, everyone.messages.c1[0].starred], [true, undefined, false]);
    assert.equal(everyone.chats[0].pinnedMessageId, undefined);
    const forMe = deleted(s, 'c1', 'm1', false);
    assert.deepEqual(
      forMe.messages.c1.map((x) => x.id),
      ['m2'],
    );
    const back = restored(forMe.messages, 'c1', s.messages.c1[0], 0);
    assert.deepEqual(
      back?.c1.map((x) => x.id),
      ['m1', 'm2'],
    );
    assert.equal(restored(s.messages, 'c1', s.messages.c1[0], 0), null, 'already there');
  });

  test('editing and starring', () => {
    const messages = { c1: [msg()] };
    assert.deepEqual([edited(messages, 'c1', 'm1', 'Hello').c1[0].text, edited(messages, 'c1', 'm1', 'Hello').c1[0].edited], ['Hello', true]);
    assert.equal(starred(messages, 'c1', 'm1').c1[0].starred, true);
    assert.equal(starred(messages, 'c1', 'm1', false).c1[0].starred, false);
  });

  test('one answer replaces the last unless the poll takes several; tapping it again takes it back', () => {
    const poll = (multi: boolean) => ({
      c1: [
        msg({
          kind: 'poll',
          poll: {
            question: 'When?',
            multi,
            options: [
              { id: 'o1', text: 'Mon', votes: ['me', 'amaka'] },
              { id: 'o2', text: 'Tue', votes: [] },
            ],
          },
        }),
      ],
    });
    const single = voted(poll(false), 'c1', 'm1', 'o2');
    assert.deepEqual(myVotes(single.c1[0]), ['o2']);
    assert.deepEqual(single.c1[0].poll?.options[0].votes, ['amaka']);
    assert.deepEqual(myVotes(voted(poll(true), 'c1', 'm1', 'o2').c1[0]), ['o1', 'o2']);
    assert.deepEqual(myVotes(voted(poll(false), 'c1', 'm1', 'o1').c1[0]), []);
  });

  test('forwarding: polls and deleted messages stay put', () => {
    assert.equal(forwardCopy(msg({ kind: 'poll' })), null);
    assert.equal(forwardCopy(msg({ deleted: true })), null);
    assert.deepEqual(forwardCopy(msg({ text: 'Notes' })), { kind: 'text', text: 'Notes', photo: undefined, filter: undefined, duration: undefined, audio: undefined, docId: undefined, orderId: undefined, file: undefined, location: undefined, forwarded: true });
  });
});

// ── From the database to the screens, and back ──────────────────────────────────────────────

const row = (over: Partial<MessageRow> = {}): MessageRow => ({ id: 'r1', chat_id: CHAT, sender_id: BOLA, kind: 'text', body: 'Hi', created_at: ISO, ...over });

describe('rows', () => {
  test('ids: real accounts are uuids; a direct chat is dm-<person>; new ids are v4', () => {
    assert.equal(isProfileId(BOLA), true);
    assert.equal(isProfileId('amaka'), false);
    assert.equal(dmKey(BOLA), `dm-${BOLA}`);
    assert.match(uuid(), /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });

  test('a message: you are “me”, times move to the device clock, your own say sent', () => {
    const theirs = toMessage(row(), m);
    assert.deepEqual([theirs.from, theirs.at, theirs.text, theirs.status], [BOLA, T - 1000, 'Hi', undefined]);
    const mine = toMessage(row({ sender_id: ME, mentions: [ME, BOLA], reactions: { [ME]: '🔥', [BOLA]: '🔥' } }), m);
    assert.deepEqual([mine.from, mine.status, mine.mentions, mine.reactions, mine.reactors], ['me', 'sent', ['me', BOLA], ['🔥'], { me: '🔥', [BOLA]: '🔥' }]);
  });

  test('attachments become the photo, the recording and the file’s ref', () => {
    const ref = `chats/rsu/${BOLA}/a.jpg`;
    assert.equal(toMessage(row({ kind: 'image', payload: { attachments: [{ ref, kind: 'image' }] } }), m).photo, ref);
    const voice = toMessage(row({ kind: 'voice', payload: { attachments: [{ ref, kind: 'voice', duration_ms: 65_000 }] } }), m);
    assert.deepEqual([voice.audio, voice.duration], [ref, '1:05']);
    const file = toMessage(row({ kind: 'file', payload: { file: { name: 'notes.pdf', size: 2048, mime: 'application/pdf' }, attachments: [{ ref, kind: 'file' }] } }), m);
    assert.deepEqual(file.file, { name: 'notes.pdf', size: 2048, mime: 'application/pdf', ref });
  });

  test('polls carry who voted; live locations end on the device clock', () => {
    const poll = toMessage(row({ kind: 'poll', payload: { poll: { question: 'When?', options: [{ id: 'o1', text: 'Mon' }] } }, votes: { o1: [ME, BOLA] } }), m);
    assert.deepEqual(poll.poll?.options[0].votes, ['me', BOLA]);
    const loc = toMessage(row({ kind: 'location', payload: { location: { placeId: 'library', name: 'Library', liveUntil: T + 60_000 } } }), m);
    assert.equal(loc.location?.liveUntil, T + 59_000);
  });

  test('deleted messages are tombstones; a reply to one says so', () => {
    const gone = toMessage(row({ deleted_at: ISO, reactions: { [BOLA]: '🔥' } }), m);
    assert.deepEqual([gone.deleted, gone.text, gone.reactions], [true, undefined, undefined]);
    const reply = toMessage(row({ reply: { id: 'r0', sender_id: ME, kind: 'text', body: 'secret', deleted: true } }), m);
    assert.deepEqual(reply.replyTo, { id: 'r0', from: 'me', text: 'This message was deleted' });
  });

  test('notices about you read “You …”', () => {
    const made = toMessage(row({ kind: 'system', sender_id: ME, body: 'Ada created “Chess”', payload: { event: 'created', actor: ME, title: 'Chess' } }), m);
    assert.deepEqual([made.from, made.text], ['system', 'You created “Chess”']);
    const added = toMessage(row({ kind: 'system', sender_id: ME, body: 'Ada added Bola', payload: { event: 'added', actor: ME } }), m);
    assert.equal(added.text, 'You added Bola');
    const theirs = toMessage(row({ kind: 'system', sender_id: BOLA, body: 'Bola left', payload: { event: 'left', actor: BOLA } }), m);
    assert.equal(theirs.text, 'Bola left');
  });

  test('sending: refs in the payload, live locations on the server clock, poll votes left behind', () => {
    const toServer = (ms: number) => ms + 1000;
    assert.deepEqual(toSend({ kind: 'image', photo: `chats/rsu/${ME}/p.jpg`, text: '  ' }, toServer), {
      kind: 'image',
      body: null,
      payload: { filter: undefined, attachments: [{ ref: `chats/rsu/${ME}/p.jpg`, kind: 'image', mime: 'image/jpeg' }] },
    });
    const loc = toSend({ kind: 'location', location: { placeId: 'library', name: 'Library', liveUntil: 5_000 } }, toServer);
    assert.deepEqual((loc.payload?.location as { liveUntil: number }).liveUntil, 6_000);
    const poll = toSend({ kind: 'poll', poll: { question: 'When?', multi: false, options: [{ id: 'o1', text: 'Mon', votes: ['me'] }] } }, toServer);
    assert.deepEqual(poll.payload, { poll: { question: 'When?', multi: false, options: [{ id: 'o1', text: 'Mon' }] } });
    assert.equal(toSend({ kind: 'system', text: 'x' }, toServer).kind, 'text');
  });

  test('only local picks are uploaded (a file already stored isn’t sent again)', () => {
    const isRef = (v: string) => v.startsWith('chats/');
    assert.deepEqual(localFiles({ kind: 'image', photo: 'blob:x' }, isRef), { photo: 'blob:x', file: undefined, audio: undefined });
    assert.deepEqual(localFiles({ kind: 'image', photo: 'chats/rsu/u/p.jpg' }, isRef), { photo: undefined, file: undefined, audio: undefined });
    const stored: NewMessage = { kind: 'file', file: { name: 'a.pdf', size: 1, uri: 'file:///a.pdf', ref: 'chats/rsu/u/a.pdf' } };
    assert.equal(localFiles(stored, isRef).file, undefined);
  });

  test('a chat: deleted ones are null, direct chats keep dm-<person>, groups their id', () => {
    const base: ChatRow = { id: CHAT, kind: 'dm', created_at: ISO, other: { id: BOLA, first_name: 'Bola', last_name: 'Ade' }, unread: 2, pinned: true };
    assert.equal(toChat({ ...base, hidden: true }, m), null);
    assert.equal(toChat({ ...base, other: null }, m), null);
    const dm = toChat(base, m);
    assert.deepEqual([dm?.id, dm?.serverId, dm?.title, dm?.personId, dm?.unread, dm?.pinned], [`dm-${BOLA}`, CHAT, 'Bola Ade', BOLA, 2, true]);
    const group = toChat({ id: CHAT, kind: 'group', title: 'CSC 300L', created_at: ISO, member_count: 40, left: 'removed', space: true }, m);
    assert.deepEqual([group?.id, group?.members, group?.left, group?.space], [CHAT, 40, true, true]);
    assert.deepEqual(toSettings({ settings: { send: 'admins', approveJoins: true, editInfo: 'nobody' as never } }), { send: 'admins', approveJoins: true });
  });

  test('ticks: read once everyone read past it, delivered once everyone has it', () => {
    const at = T - 1000; // the message's time on the device
    assert.equal(statusFor(at, [], m), 'sent');
    const later = new Date(T + 5000).toISOString();
    const earlier = new Date(T - 5000).toISOString();
    assert.equal(statusFor(at, [{ user_id: BOLA, read_at: later }, { user_id: CHIDI, read_at: later }], m), 'read');
    assert.equal(statusFor(at, [{ user_id: BOLA, read_at: later }, { user_id: CHIDI, delivered_at: later }], m), 'delivered');
    assert.equal(statusFor(at, [{ user_id: BOLA, read_at: later }, { user_id: CHIDI, delivered_at: earlier }], m), 'sent');
  });
});

// ── The chat functions over HTTP ────────────────────────────────────────────────────────────

type Call = { url: string; method: string; headers: Record<string, string>; body: unknown };

function fakeApi(respond: (call: Call) => { status: number; body?: unknown } | Error, token: string | null = 'jwt') {
  const calls: Call[] = [];
  const api = createChatApi({
    url: 'https://db.example.test/',
    anonKey: 'anon',
    token: async () => token,
    fetch: (async (url: string, init: RequestInit) => {
      const call: Call = { url, method: init.method ?? 'GET', headers: init.headers as Record<string, string>, body: init.body ? JSON.parse(String(init.body)) : undefined };
      calls.push(call);
      const out = respond(call);
      if (out instanceof Error) throw out;
      return new Response(out.body === undefined ? '' : JSON.stringify(out.body), { status: out.status });
    }) as unknown as typeof fetch,
  });
  return { api, calls };
}

describe('api', () => {
  test('functions are POSTed to /rest/v1/rpc as the signed-in account', async () => {
    const { api, calls } = fakeApi(() => ({ status: 200, body: { id: 'x' } }));
    await api.send({ chat: CHAT, id: 'm1', kind: 'text', body: 'Hi', payload: null, mentions: [BOLA] });
    assert.equal(calls[0].url, 'https://db.example.test/rest/v1/rpc/send_message');
    assert.equal(calls[0].method, 'POST');
    assert.deepEqual([calls[0].headers.apikey, calls[0].headers.Authorization], ['anon', 'Bearer jwt']);
    assert.deepEqual(calls[0].body, { p_chat: CHAT, p_id: 'm1', p_kind: 'text', p_body: 'Hi', p_payload: null, p_reply_to: null, p_mentions: [BOLA], p_forwarded: false });
  });

  test('your own rows are read with GET', async () => {
    const { api, calls } = fakeApi(() => ({ status: 200, body: [{ blocked_id: BOLA }] }));
    assert.deepEqual(await api.blocks(), [BOLA]);
    assert.deepEqual([calls[0].method, calls[0].url.endsWith('/rest/v1/blocks?select=blocked_id'), calls[0].body], ['GET', true, undefined]);
  });

  test('history pages pass the cursor; empty answers are empty lists', async () => {
    const { api, calls } = fakeApi(() => ({ status: 200, body: null }));
    assert.deepEqual(await api.history(CHAT, { at: ISO, id: 'r9' }, 20), []);
    assert.deepEqual(calls[0].body, { p_chat: CHAT, p_before: ISO, p_before_id: 'r9', p_limit: 20 });
  });

  test('errors come back as codes the app can explain', async () => {
    const refused = fakeApi(() => ({ status: 400, body: { message: 'blocked' } }));
    await assert.rejects(refused.api.markRead(CHAT, true), (e: ChatError) => e.code === 'blocked' && e.status === 400);
    const broken = fakeApi(() => ({ status: 500, body: { message: 'syntax error at or near "x"' } }));
    await assert.rejects(broken.api.heartbeat(), (e: ChatError) => e.code === 'failed_500' && isRetryable(e.code));
    const expired = fakeApi(() => ({ status: 401, body: { message: 'JWT expired' } }));
    await assert.rejects(expired.api.heartbeat(), (e: ChatError) => e.code === 'sign_in_required');
    const offline = fakeApi(() => new TypeError('Failed to fetch'));
    await assert.rejects(offline.api.heartbeat(), (e: ChatError) => e.code === 'offline');
    const signedOut = fakeApi(() => ({ status: 200 }), null);
    await assert.rejects(signedOut.api.heartbeat(), (e: ChatError) => e.code === 'sign_in_required');
    assert.equal(signedOut.calls.length, 0);
  });

  test('without keys nothing is sent', async () => {
    const api = createChatApi({ url: '', anonKey: '', token: async () => 'jwt', fetch: (() => assert.fail('no request')) as unknown as typeof fetch });
    await assert.rejects(api.heartbeat(), (e: ChatError) => e.code === 'not_configured');
  });

  test('what people are told, and what is worth trying again', () => {
    assert.match(chatMessage('slow_down'), /too fast/);
    assert.equal(chatMessage('something_new'), 'Something went wrong — try again');
    for (const code of ['offline', 'slow_down', 'sign_in_required', 'failed_0', 'failed_429', 'failed_503']) assert.equal(isRetryable(code), true, code);
    for (const code of ['blocked', 'not_a_member', 'failed_400', 'bad_attachment']) assert.equal(isRetryable(code), false, code);
  });
});
