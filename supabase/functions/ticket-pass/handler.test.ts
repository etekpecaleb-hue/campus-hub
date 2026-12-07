import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { DbError, type Rpc } from '../_shared/db.ts';
import { eventKey, passBody, passMessage, PASS_PREFIX } from '../_shared/ticket-pass.ts';
import { handleTicketPass, type TicketPassDeps } from './handler.ts';

const USER = '00000000-0000-4000-8000-0000000000a2';
const TICKET = '5f0c2a8e-3b1d-4c7a-9e21-6d4f8b0a1c33';
const EVENT = '9a7e5c3b-1d2f-4a6b-8c0e-2f4a6c8e0b1d';
const OTHER_EVENT = '1b3d5f7a-9c0e-4b2d-8f6a-0c2e4a6b8d0f';
const SECRET = 'test-secret-for-ticket-passes-0123456789';

type Call = { fn: string; args: Record<string, unknown>; as: string };

function fakes(answers: Partial<Record<string, unknown>> = {}, env: Record<string, string> = { TICKET_PASS_SECRET: SECRET }) {
  const calls: Call[] = [];
  const make = (as: string) =>
    (async (fn: string, args: Record<string, unknown>) => {
      calls.push({ fn, args, as });
      const answer = answers[fn];
      if (answer instanceof Error) throw answer;
      if (typeof answer === 'function') return (answer as (a: Record<string, unknown>) => unknown)(args);
      return answer ?? null;
    }) as Rpc;
  const deps: TicketPassDeps = {
    env: (name) => env[name],
    rpc: make('service'),
    rpcAs: (token) => make(`user:${token}`),
    getUser: async (token) => (token === 'good-token' ? { id: USER } : null),
  };
  return { deps, calls };
}

const claimsRow = (over: Record<string, unknown> = {}) => [
  { ticket_id: TICKET, event_id: EVENT, serial: 2, qty: 3, tier: 'VIP', holder: 'Amaka T.', status: 'valid', pass_key: null, ...over },
];

const call = (body: unknown, token = 'good-token') =>
  new Request('https://x.supabase.co/functions/v1/ticket-pass', {
    method: 'POST',
    body: JSON.stringify(body),
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
  });

function fromBase64url(s: string): Uint8Array<ArrayBuffer> {
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

async function verifies(pass: string, eventId: string, publicKey: string): Promise<boolean> {
  const bytes = fromBase64url(pass.slice(PASS_PREFIX.length));
  const body = bytes.slice(0, bytes.length - 64);
  const signature = bytes.slice(bytes.length - 64);
  const key = await crypto.subtle.importKey('raw', fromBase64url(publicKey), { name: 'Ed25519' }, false, ['verify']);
  return crypto.subtle.verify({ name: 'Ed25519' }, key, signature, passMessage(eventId, body));
}

describe('ticket-pass: who may ask', () => {
  test('signed-out callers are refused', async () => {
    const { deps, calls } = fakes({ ticket_pass_claims: claimsRow() });
    const res = await handleTicketPass(call({ ticket: TICKET }, 'bad-token'), deps);
    assert.equal(res.status, 401);
    assert.deepEqual(await res.json(), { error: 'sign_in_required' });
    assert.equal(calls.length, 0);
  });

  test('without the secret, passes are off (the app shows the typed code instead)', async () => {
    const { deps } = fakes({ ticket_pass_claims: claimsRow() }, {});
    const res = await handleTicketPass(call({ ticket: TICKET }), deps);
    assert.equal(res.status, 503);
    assert.deepEqual(await res.json(), { error: 'passes_not_configured' });
  });

  test('the database decides whose ticket it is, as the caller', async () => {
    const { deps, calls } = fakes({ ticket_pass_claims: new DbError('not_yours', 400, 'P0001') });
    const res = await handleTicketPass(call({ ticket: TICKET }), deps);
    assert.equal(res.status, 403);
    assert.deepEqual(await res.json(), { error: 'not_yours' });
    assert.deepEqual(calls[0], { fn: 'ticket_pass_claims', args: { p_ticket: TICKET }, as: 'user:good-token' });
  });

  test('a refunded or cancelled ticket gets no pass', async () => {
    const { deps } = fakes({ ticket_pass_claims: new DbError('not_valid', 400, 'P0001') });
    const res = await handleTicketPass(call({ ticket: TICKET }), deps);
    assert.equal(res.status, 409);
  });

  test('anything but a ticket id is a bad request', async () => {
    const { deps, calls } = fakes();
    assert.equal((await handleTicketPass(call({ ticket: 'TK-7Q4M' }), deps)).status, 400);
    assert.equal((await handleTicketPass(call({ action: 'key', event: 'nope' }), deps)).status, 400);
    assert.equal(calls.length, 0);
  });
});

describe('ticket-pass: the pass', () => {
  test('signed with the event’s key, which the first pass records', async () => {
    const { deps, calls } = fakes({ ticket_pass_claims: claimsRow(), set_event_pass_key: 'ok' });
    const res = await handleTicketPass(call({ ticket: TICKET }), deps);
    assert.equal(res.status, 200);
    const out = (await res.json()) as { pass: string; publicKey: string; serial: number; eventId: string; ticketId: string };
    assert.ok(out.pass.startsWith(PASS_PREFIX));
    assert.equal(out.serial, 2);
    assert.equal(out.eventId, EVENT);
    assert.equal(out.publicKey, (await eventKey(SECRET, EVENT)).publicKey);
    assert.ok(await verifies(out.pass, EVENT, out.publicKey));
    const set = calls.find((c) => c.fn === 'set_event_pass_key');
    assert.deepEqual(set, { fn: 'set_event_pass_key', args: { p_event: EVENT, p_key: out.publicKey }, as: 'service' });
  });

  test('carries the ticket, its pass number, how many it admits, the holder and the tier', async () => {
    const { deps } = fakes({ ticket_pass_claims: claimsRow() });
    const out = (await (await handleTicketPass(call({ ticket: TICKET }), deps)).json()) as { pass: string };
    const bytes = fromBase64url(out.pass.slice(PASS_PREFIX.length));
    const body = bytes.slice(0, bytes.length - 64);
    assert.deepEqual(body, passBody({ ticketId: TICKET, serial: 2, qty: 3, holder: 'Amaka T.', tier: 'VIP' }));
  });

  test('fails at another event’s door', async () => {
    const { deps } = fakes({ ticket_pass_claims: claimsRow() });
    const out = (await (await handleTicketPass(call({ ticket: TICKET }), deps)).json()) as { pass: string; publicKey: string };
    assert.equal(await verifies(out.pass, OTHER_EVENT, out.publicKey), false);
    assert.equal(await verifies(out.pass, OTHER_EVENT, (await eventKey(SECRET, OTHER_EVENT)).publicKey), false);
  });

  test('keys come from the secret: the same event always gets the same key, others differ', async () => {
    const a = await eventKey(SECRET, EVENT);
    const b = await eventKey(SECRET, EVENT);
    const c = await eventKey(SECRET, OTHER_EVENT);
    const d = await eventKey(`${SECRET}-rotated`, EVENT);
    assert.equal(a.publicKey, b.publicKey);
    assert.notEqual(a.publicKey, c.publicKey);
    assert.notEqual(a.publicKey, d.publicKey);
    assert.match(a.publicKey, /^[A-Za-z0-9_-]{43}$/);
  });

  test('a key already recorded is not sent again', async () => {
    const stored = (await eventKey(SECRET, EVENT)).publicKey;
    const { deps, calls } = fakes({ ticket_pass_claims: claimsRow({ pass_key: stored }) });
    assert.equal((await handleTicketPass(call({ ticket: TICKET }), deps)).status, 200);
    assert.equal(calls.some((c) => c.fn === 'set_event_pass_key'), false);
  });

  test('a changed secret is caught instead of issuing passes the doors would refuse', async () => {
    const stored = (await eventKey('an-older-secret-that-was-replaced-000', EVENT)).publicKey;
    const logged: string[] = [];
    const { deps } = fakes({ ticket_pass_claims: claimsRow({ pass_key: stored }) });
    deps.log = (_level, message) => logged.push(message);
    const res = await handleTicketPass(call({ ticket: TICKET }), deps);
    assert.equal(res.status, 500);
    assert.deepEqual(await res.json(), { error: 'pass_key_mismatch' });
    assert.ok(logged.some((m) => m.includes('mismatch')));
  });

  test('long names are cut on a character boundary', () => {
    const body = passBody({ ticketId: TICKET, serial: 1, qty: 1, holder: 'Ọlá Àdébáyọ̀-Williamson Jr.', tier: 'Table for ten (front row)' });
    const holderLength = body[20];
    assert.ok(holderLength <= 24);
    const holder = new TextDecoder('utf-8', { fatal: true }).decode(body.slice(21, 21 + holderLength));
    assert.ok('Ọlá Àdébáyọ̀-Williamson Jr.'.startsWith(holder));
  });
});

describe('ticket-pass: the key for door phones', () => {
  test('organisers and door staff get it (and it is recorded)', async () => {
    const { deps, calls } = fakes({ can_door_event: true, set_event_pass_key: 'ok' });
    const res = await handleTicketPass(call({ action: 'key', event: EVENT }), deps);
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { eventId: EVENT, publicKey: (await eventKey(SECRET, EVENT)).publicKey });
    assert.deepEqual(calls[0], { fn: 'can_door_event', args: { p_event: EVENT }, as: 'user:good-token' });
    assert.ok(calls.some((c) => c.fn === 'set_event_pass_key' && c.as === 'service'));
  });

  test('anyone else is refused', async () => {
    const { deps, calls } = fakes({ can_door_event: false });
    const res = await handleTicketPass(call({ action: 'key', event: EVENT }), deps);
    assert.equal(res.status, 403);
    assert.deepEqual(await res.json(), { error: 'door_only' });
    assert.equal(calls.some((c) => c.fn === 'set_event_pass_key'), false);
  });
});
