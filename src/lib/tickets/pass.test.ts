/// <reference types="node" />
// The app reads exactly the passes the ticket-pass function signs (npm test): the server's signer
// (supabase/functions/_shared/ticket-pass.ts) against the app's verifier, with no network.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { base64url, eventKey, passBody, signPass, type PassClaims } from '../../../supabase/functions/_shared/ticket-pass';
import { fromBase64url, looksLikePass, readPass, verifyPass } from './pass';

const EVENT = '9a7e5c3b-1d2f-4a6b-8c0e-2f4a6c8e0b1d';
const OTHER_EVENT = '1b3d5f7a-9c0e-4b2d-8f6a-0c2e4a6b8d0f';
const SECRET = 'test-secret-for-ticket-passes-0123456789';
const claims: PassClaims = { ticketId: '5f0c2a8e-3b1d-4c7a-9e21-6d4f8b0a1c33', serial: 2, qty: 3, holder: 'Amaka T.', tier: 'VIP' };

describe('ticket passes: the app reads what the server signs', () => {
  test('a pass verifies with its event’s key and gives back what it claims', async () => {
    const key = await eventKey(SECRET, EVENT);
    const pass = await signPass(key, EVENT, claims);
    assert.ok(looksLikePass(pass));
    assert.deepEqual(verifyPass(pass, EVENT, key.publicKey), claims);
    assert.deepEqual(verifyPass(`  ${pass}\n`, EVENT, key.publicKey), claims, 'scanners add whitespace');
  });

  test('another event’s door refuses it, with either key', async () => {
    const key = await eventKey(SECRET, EVENT);
    const other = await eventKey(SECRET, OTHER_EVENT);
    const pass = await signPass(key, EVENT, claims);
    assert.equal(verifyPass(pass, OTHER_EVENT, key.publicKey), null);
    assert.equal(verifyPass(pass, OTHER_EVENT, other.publicKey), null);
    assert.equal(verifyPass(pass, EVENT, other.publicKey), null);
  });

  test('a changed pass fails: serial, admits, name or signature', async () => {
    const key = await eventKey(SECRET, EVENT);
    const pass = await signPass(key, EVENT, claims);
    const bytes = fromBase64url(pass.slice(4))!;
    const tamper = (at: number, value: number) => {
      const copy = bytes.slice();
      copy[at] = value;
      return `CH1.${base64url(copy)}`;
    };
    assert.equal(verifyPass(tamper(18, 3), EVENT, key.publicKey), null, 'serial 2 → 3');
    assert.equal(verifyPass(tamper(19, 9), EVENT, key.publicKey), null, 'admits 3 → 9');
    assert.equal(verifyPass(tamper(21, 'B'.charCodeAt(0)), EVENT, key.publicKey), null, 'holder');
    assert.equal(verifyPass(tamper(bytes.length - 1, bytes[bytes.length - 1] ^ 1), EVENT, key.publicKey), null, 'signature');
    // The tampered passes still read (only the signature catches them).
    assert.equal(readPass(tamper(18, 3))?.claims.serial, 3);
  });

  test('names in any script survive, cut to 24 bytes on a character boundary', async () => {
    const key = await eventKey(SECRET, EVENT);
    const named = { ...claims, holder: 'Ọlámidé Ẹ̀kọ́-Adébáyọ̀ 🎉🎉', tier: 'Table for 4 🍾' };
    const pass = await signPass(key, EVENT, named);
    const read = verifyPass(pass, EVENT, key.publicKey);
    assert.ok(read);
    assert.ok(new TextEncoder().encode(read.holder).length <= 24);
    assert.ok(named.holder.startsWith(read.holder));
    assert.equal(read.tier, 'Table for 4 🍾');
  });

  test('anything else is not a pass', async () => {
    const key = await eventKey(SECRET, EVENT);
    for (const text of ['', 'RSU-7Q4M-K92X', 'CH1.', 'CH1.***', 'CH2.AAAA', `CH1.${base64url(new Uint8Array(90))}`]) {
      assert.equal(verifyPass(text, EVENT, key.publicKey), null, text);
    }
    assert.equal(looksLikePass('RSU-7Q4M-K92X'), false);
    // Version 2 bodies aren't read by this app.
    const body = passBody(claims);
    body[0] = 2;
    assert.equal(readPass(`CH1.${base64url(new Uint8Array([...body, ...new Uint8Array(64)]))}`), null);
  });

  test('a bad or degenerate key never verifies anything', async () => {
    const key = await eventKey(SECRET, EVENT);
    const pass = await signPass(key, EVENT, claims);
    assert.equal(verifyPass(pass, EVENT, ''), null);
    assert.equal(verifyPass(pass, EVENT, 'not-a-key'), null);
    assert.equal(verifyPass(pass, 'not-an-event', key.publicKey), null);
    // An all-zero key with an all-zero signature passes lax (ZIP-215) checks; strict ones refuse it.
    const zeros = `CH1.${base64url(new Uint8Array([...passBody(claims), ...new Uint8Array(64)]))}`;
    assert.equal(verifyPass(zeros, EVENT, base64url(new Uint8Array(32))), null);
  });

  test('base64url decoding matches the server’s encoding', () => {
    for (let n = 0; n < 40; n++) {
      const bytes = Uint8Array.from({ length: n }, (_, i) => (i * 37 + n) & 0xff);
      assert.deepEqual(fromBase64url(base64url(bytes)), bytes);
    }
    assert.equal(fromBase64url('A'), null);
    assert.equal(fromBase64url('ab+c'), null, 'standard base64 characters are refused');
  });
});
