/// <reference types="node" />
// Events and tickets over HTTP (npm test): the right portal's token, the right endpoint and
// arguments, and the server's refusals as codes the screens can explain.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import type { Portal } from '../backend/portals';
import { createTicketsApi, TicketsError, ticketsMessage } from './api';

type Sent = { url: string; init: RequestInit };

function api(answer: (sent: Sent) => { status?: number; body?: unknown } | Error, tokens: Partial<Record<Portal, string>> = { student: 'tok-student', sug: 'tok-sug' }) {
  const sent: Sent[] = [];
  const client = createTicketsApi({
    url: 'https://proj.supabase.co/',
    anonKey: 'sb_publishable_test',
    token: (portal) => tokens[portal] ?? null,
    fetch: (async (url: string, init: RequestInit) => {
      const s = { url, init };
      sent.push(s);
      const a = answer(s);
      if (a instanceof Error) throw a;
      return new Response(a.body === undefined ? '' : JSON.stringify(a.body), { status: a.status ?? 200 });
    }) as unknown as typeof fetch,
  });
  return { client, sent };
}

const bodyOf = (s: Sent) => JSON.parse(String(s.init.body));
const headersOf = (s: Sent) => s.init.headers as Record<string, string>;

describe('tickets api', () => {
  test('database actions go to PostgREST as the portal’s account', async () => {
    const { client, sent } = api(() => ({ body: 'published' }));
    assert.equal(await client.publishEvent('sug', 'ev-1'), 'published');
    assert.equal(sent[0].url, 'https://proj.supabase.co/rest/v1/rpc/publish_event');
    assert.deepEqual(bodyOf(sent[0]), { p_event: 'ev-1' });
    assert.equal(headersOf(sent[0]).Authorization, 'Bearer tok-sug');
    assert.equal(headersOf(sent[0]).apikey, 'sb_publishable_test');
  });

  test('passes come from the ticket-pass function', async () => {
    const { client, sent } = api(() => ({ body: { pass: 'CH1.x', ticketId: 't', eventId: 'e', serial: 1, publicKey: 'k' } }));
    const p = await client.pass('student', 't');
    assert.equal(p.serial, 1);
    assert.equal(sent[0].url, 'https://proj.supabase.co/functions/v1/ticket-pass');
    assert.deepEqual(bodyOf(sent[0]), { ticket: 't' });
    await client.eventKey('sug', 'e');
    assert.deepEqual(bodyOf(sent[1]), { action: 'key', event: 'e' });
  });

  test('an online scan is checked in as online; a queue goes in one call', async () => {
    const { client, sent } = api(() => ({ body: { scan_id: 's1', outcome: 'admitted', ticket_id: 't1', first_scanned_at: null } }));
    const scan = { scan_id: 's1', ticket_id: 't1', serial: 2, scanned_at: '2026-12-12T18:00:00.000Z', device: 'door-1', method: 'qr' as const };
    await client.checkIn('sug', 'ev-1', scan);
    assert.deepEqual(bodyOf(sent[0]), {
      p_event: 'ev-1',
      p_ticket: 't1',
      p_serial: 2,
      p_scan: 's1',
      p_scanned_at: '2026-12-12T18:00:00.000Z',
      p_device: 'door-1',
      p_method: 'qr',
      p_offline: false,
    });
    await client.checkInMany('sug', 'ev-1', [scan]);
    assert.equal(sent[1].url.endsWith('/rpc/check_in_tickets'), true);
    assert.deepEqual(bodyOf(sent[1]), { p_event: 'ev-1', p_scans: [scan] });
  });

  test('the server’s refusals become codes, with a line to show', async () => {
    const { client } = api(() => ({ status: 400, body: { code: 'P0001', message: 'transfers_closed' } }));
    await assert.rejects(client.offerTicket('student', 't'), (e: unknown) => e instanceof TicketsError && e.code === 'transfers_closed' && e.status === 400);
    assert.match(ticketsMessage(new TicketsError('transfers_closed')), /once the event starts/);
    const fnError = api(() => ({ status: 403, body: { error: 'door_only', message: 'Only the door team.' } }));
    await assert.rejects(fnError.client.eventKey('sug', 'e'), (e: unknown) => e instanceof TicketsError && e.code === 'door_only');
    const odd = api(() => ({ status: 500, body: { message: 'duplicate key value violates unique constraint "x"' } }));
    await assert.rejects(odd.client.organiserEvents('sug'), (e: unknown) => e instanceof TicketsError && e.code === 'failed_500');
    assert.equal(ticketsMessage(new TicketsError('failed_500')), 'Something went wrong. Try again.');
  });

  test('no token, no request; no connection says so', async () => {
    const { client, sent } = api(() => ({ body: null }), {});
    await assert.rejects(client.organiserEvents('staff'), (e: unknown) => e instanceof TicketsError && e.code === 'sign_in_required');
    assert.equal(sent.length, 0);
    const down = api(() => new TypeError('Network request failed'));
    await assert.rejects(down.client.doorKit('sug', 'e'), (e: unknown) => e instanceof TicketsError && e.code === 'offline');
  });

  test('an unconfigured build refuses before asking for a token', async () => {
    const client = createTicketsApi({ url: '', anonKey: '', token: () => 'x', fetch: (() => assert.fail('no request')) as unknown as typeof fetch });
    await assert.rejects(client.organiserEvents('sug'), (e: unknown) => e instanceof TicketsError && e.code === 'not_configured');
  });

  test('organiser_events with nothing to show is an empty list', async () => {
    const { client } = api(() => ({ body: null }));
    assert.deepEqual(await client.organiserEvents('sug'), []);
  });
});
