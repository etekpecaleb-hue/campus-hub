/// <reference types="node" />
// Unit tests for sign-in (npm test). Mock mode must behave exactly like the prototype; live mode is
// checked against a fake Supabase client that records what it was asked.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import type { SupabaseClient } from '@supabase/supabase-js';

import { authFailure } from './errors';
import { createLiveAuth, type LiveDeps } from './live-auth';
import { createMockAuth, TEST_CODE, TEST_PHONE, WRONG_CODE } from './mock-auth';
import { canOpen, PORTAL_ACCESS, PORTALS, portalsFor, type Access } from './portals';
import { ssoConfig } from './sso-config';

const access = (over: Partial<Access> = {}): Access => ({ userId: 'u1', campusId: 'rsu', roles: [], vendorIds: [], claim: 'none', ...over });

describe('portal table', () => {
  test('every portal has a home and at least one way in', () => {
    for (const p of PORTALS) {
      const rule = PORTAL_ACCESS[p] as { home: string; roles: readonly string[]; vendor?: boolean };
      assert.ok(rule.home.startsWith('/'), p);
      assert.ok(rule.roles.length > 0 || rule.vendor, p);
    }
  });

  test('roles open their portals, on their own', () => {
    assert.deepEqual(portalsFor(access({ roles: ['student', 'runner'] })), ['student', 'runner']);
    assert.deepEqual(portalsFor(access({ roles: ['sug_pg'] })), ['sug']);
    assert.deepEqual(portalsFor(access({ roles: ['ictc'] })), ['ictc']);
    assert.deepEqual(portalsFor(access({ roles: ['ops'] })), ['ops']);
    assert.deepEqual(portalsFor(access({ roles: ['staff'] })), ['staff']);
  });

  test('a store membership opens the vendor portal', () => {
    assert.deepEqual(portalsFor(access({ vendorIds: ['v1'] })), ['vendor']);
  });

  test('a student still being checked may come in, a rejected one may not', () => {
    assert.equal(canOpen('student', access({ claim: 'needs_review' })), true);
    assert.equal(canOpen('student', access({ claim: 'pending' })), true);
    assert.equal(canOpen('student', access({ claim: 'rejected' })), false);
    assert.equal(canOpen('student', access()), false);
    assert.equal(canOpen('staff', access({ claim: 'needs_review' })), false);
  });
});

describe('mock sign-in (the prototype flow)', () => {
  const auth = createMockAuth();

  test('is mock, with the prototype’s test number and codes', () => {
    assert.equal(auth.mode, 'mock');
    assert.equal(TEST_PHONE, '8031234567');
    assert.equal(TEST_CODE, '246810');
    assert.equal(WRONG_CODE, '000000');
  });

  test('sending a code always works, at once', async () => {
    assert.deepEqual(await auth.sendPhoneCode('vendor', '0803 123 4567'), { ok: true });
  });

  test('any six digits sign in to any portal, except 000000', async () => {
    for (const p of PORTALS) assert.deepEqual(await auth.verifyPhoneCode(p, TEST_PHONE, '123456', { mockDelayMs: 0 }), { ok: true, access: null });
    assert.deepEqual(await auth.verifyPhoneCode('student', TEST_PHONE, TEST_CODE, { mockDelayMs: 0 }), { ok: true, access: null });
    const wrong = await auth.verifyPhoneCode('student', TEST_PHONE, WRONG_CODE, { mockDelayMs: 0 });
    assert.equal(wrong.ok, false);
    assert.equal(!wrong.ok && wrong.code, 'wrong_code');
  });

  test('checking takes the screen’s prototype time', async () => {
    const started = performance.now();
    await auth.verifyPhoneCode('student', TEST_PHONE, '111111', { mockDelayMs: 120 });
    assert.ok(performance.now() - started >= 110);
  });

  test('school email: the link sends, resends and confirms', async () => {
    assert.deepEqual(await auth.sendSchoolEmailLink('tobi@student.rsu.edu.ng', { mockDelayMs: 0 }), { ok: true });
    assert.deepEqual(await auth.resendSchoolEmailLink('tobi@student.rsu.edu.ng'), { ok: true });
    assert.deepEqual(await auth.checkSchoolEmail('tobi@student.rsu.edu.ng', { mockDelayMs: 0 }), { ok: true, confirmed: true });
  });

  test('claims: a school email verifies at once, a matric number goes for review', async () => {
    const email = await auth.submitStudentClaim({ method: 'email', email: 'a@student.rsu.edu.ng' });
    assert.ok(email.ok && email.status === 'matched');
    const matric = await auth.submitStudentClaim({ method: 'matric', matric: 'RSU/1' });
    assert.ok(matric.ok && matric.status === 'needs_review');
  });

  test('nothing is restored and single sign-on is off', async () => {
    assert.deepEqual(await auth.restore('student'), { kind: 'none' });
    assert.equal(auth.sso.enabled, false);
    const sso = await auth.sso.start('student');
    assert.ok(!sso.ok && sso.code === 'sso_off');
  });
});

// ── Live, with a fake Supabase client ───────────────────────────────────────────────────────────
type Call = { what: string; args: unknown };

function fakeSupabase(script: {
  verify?: { error?: { code?: string; message: string } };
  send?: { error?: { code?: string; message: string; status?: number } };
  access?: Partial<{ user_id: string; campus_id: string; roles: string[]; vendor_ids: string[]; claim: string }> | null;
  accessError?: { message: string };
  user?: { email?: string; email_confirmed_at?: string | null } | null;
  session?: boolean;
  claimStatus?: string;
}) {
  const calls: Call[] = [];
  let changeListener: ((event: string) => void) | undefined;
  const client = {
    auth: {
      signInWithOtp: async (args: unknown) => (calls.push({ what: 'signInWithOtp', args }), { data: {}, error: script.send?.error ?? null }),
      verifyOtp: async (args: unknown) => (calls.push({ what: 'verifyOtp', args }), script.verify?.error ? { data: { session: null }, error: script.verify.error } : { data: { session: { user: { id: 'u1' } } }, error: null }),
      signOut: async (args: unknown) => (calls.push({ what: 'signOut', args }), { error: null }),
      getUser: async () => ({ data: { user: script.user === undefined ? { id: 'u1' } : script.user }, error: null }),
      getSession: async () => ({ data: { session: script.session === false ? null : { user: { id: 'u1' } } }, error: null }),
      updateUser: async (attrs: unknown, opts: unknown) => (calls.push({ what: 'updateUser', args: { attrs, opts } }), { data: {}, error: null }),
      resend: async (args: unknown) => (calls.push({ what: 'resend', args }), { data: {}, error: null }),
      onAuthStateChange: (cb: (event: string) => void) => {
        changeListener = cb;
        return { data: { subscription: { unsubscribe() {} } } };
      },
    },
    rpc: async (fn: string, args?: unknown) => {
      calls.push({ what: `rpc:${fn}`, args });
      if (fn === 'my_access') {
        if (script.accessError) return { data: null, error: script.accessError };
        return { data: script.access === null ? null : { user_id: 'u1', campus_id: 'rsu', roles: [], vendor_ids: [], claim: 'none', ...script.access }, error: null };
      }
      if (fn === 'submit_student_claim') return { data: script.claimStatus ?? 'matched', error: null };
      return { data: null, error: null };
    },
  };
  return { client: client as unknown as SupabaseClient, calls, fire: (event: string) => changeListener?.(event) };
}

function live(fake: ReturnType<typeof fakeSupabase>, over: Partial<LiveDeps> = {}) {
  return createLiveAuth({
    client: async () => fake.client,
    hasStoredSession: async () => true,
    campusId: 'rsu',
    redirectUrl: (path, params) => `https://campushub.test${path}${params ? `?${new URLSearchParams(params)}` : ''}`,
    openSignIn: async () => null,
    sso: { kind: 'off' },
    ...over,
  });
}

describe('live sign-in', () => {
  test('a log-in sends the code in international form and never creates an account', async () => {
    const fake = fakeSupabase({});
    assert.deepEqual(await live(fake).sendPhoneCode('vendor', '0803 123 4567'), { ok: true });
    assert.deepEqual(fake.calls[0], { what: 'signInWithOtp', args: { phone: '+2348031234567', options: { shouldCreateUser: false, channel: 'sms', data: undefined } } });
  });

  test('student sign-up may create the account, on this campus', async () => {
    const fake = fakeSupabase({});
    await live(fake).sendPhoneCode('student', '+234 803 123 4567', { signUp: true });
    assert.deepEqual((fake.calls[0].args as { options: unknown }).options, { shouldCreateUser: true, channel: 'sms', data: { campus_id: 'rsu' } });
  });

  test('only the student portal can sign up', async () => {
    const fake = fakeSupabase({});
    await live(fake).sendPhoneCode('runner', '8031234567', { signUp: true });
    assert.equal((fake.calls[0].args as { options: { shouldCreateUser: boolean } }).options.shouldCreateUser, false);
  });

  test('a number with no account is told so', async () => {
    const fake = fakeSupabase({ send: { error: { code: 'otp_disabled', message: 'Signups not allowed for otp' } } });
    const r = await live(fake).sendPhoneCode('student', '8031234567');
    assert.ok(!r.ok && r.code === 'no_account');
  });

  test('a wrong code shows the wrong-code state', async () => {
    const fake = fakeSupabase({ verify: { error: { code: 'otp_expired', message: 'Token has expired or is invalid' } } });
    const r = await live(fake).verifyPhoneCode('student', '8031234567', '123456');
    assert.ok(!r.ok && r.code === 'wrong_code');
  });

  test('the right code with the right role opens the portal', async () => {
    const fake = fakeSupabase({ access: { roles: ['runner', 'student'] } });
    const r = await live(fake).verifyPhoneCode('runner', '8031234567', '246810');
    assert.ok(r.ok && r.access?.roles.includes('runner'));
    assert.deepEqual(fake.calls.find((c) => c.what === 'verifyOtp')?.args, { phone: '+2348031234567', token: '246810', type: 'sms' });
    assert.ok(!fake.calls.some((c) => c.what === 'signOut'));
  });

  test('the right code without the role is refused, and the sign-in is dropped', async () => {
    const fake = fakeSupabase({ access: { roles: ['student'] } });
    const r = await live(fake).verifyPhoneCode('ictc', '8031234567', '246810');
    assert.ok(!r.ok && r.code === 'not_allowed');
    assert.deepEqual(fake.calls.at(-1), { what: 'signOut', args: { scope: 'local' } });
  });

  test('a student account that doesn’t exist yet is sent to sign up', async () => {
    const fake = fakeSupabase({ access: {} });
    const r = await live(fake).verifyPhoneCode('student', '8031234567', '246810');
    assert.ok(!r.ok && r.code === 'no_account');
  });

  test('a store owner opens the vendor portal', async () => {
    const fake = fakeSupabase({ access: { vendor_ids: ['v1'] } });
    assert.ok((await live(fake).verifyPhoneCode('vendor', '8031234567', '246810')).ok);
  });

  test('sign-up keeps the new account even before it has a role', async () => {
    const fake = fakeSupabase({ access: {} });
    const r = await live(fake).verifyPhoneCode('student', '8031234567', '246810', { signUp: true });
    assert.ok(r.ok && r.access?.roles.length === 0);
  });

  test('school email: adds the address to the signed-in account, which sends the link', async () => {
    const fake = fakeSupabase({ user: { email: undefined } });
    const auth = live(fake);
    assert.deepEqual(await auth.sendSchoolEmailLink('tobi.adeyemi@student.rsu.edu.ng'), { ok: true });
    assert.deepEqual(fake.calls.at(-1), { what: 'updateUser', args: { attrs: { email: 'tobi.adeyemi@student.rsu.edu.ng' }, opts: { emailRedirectTo: 'https://campushub.test/onboarding/school' } } });
    await auth.resendSchoolEmailLink('tobi.adeyemi@student.rsu.edu.ng');
    assert.deepEqual(fake.calls.at(-1)?.args, { type: 'email_change', email: 'tobi.adeyemi@student.rsu.edu.ng', options: { emailRedirectTo: 'https://campushub.test/onboarding/school' } });
  });

  test('school email: not confirmed until the link is tapped', async () => {
    assert.deepEqual(await live(fakeSupabase({ user: { email: 'old@x.com', email_confirmed_at: null } })).checkSchoolEmail('tobi@student.rsu.edu.ng'), { ok: true, confirmed: false });
    assert.deepEqual(await live(fakeSupabase({ user: { email: 'Tobi@student.rsu.edu.ng', email_confirmed_at: '2026-12-05T10:00:00Z' } })).checkSchoolEmail('tobi@student.rsu.edu.ng'), { ok: true, confirmed: true });
  });

  test('school email needs the phone sign-in first', async () => {
    const r = await live(fakeSupabase({ user: null })).sendSchoolEmailLink('tobi@student.rsu.edu.ng');
    assert.ok(!r.ok && r.code === 'not_signed_in');
  });

  test('the claim goes to the database with every field', async () => {
    const fake = fakeSupabase({ claimStatus: 'needs_review', access: { claim: 'needs_review' } });
    const r = await live(fake).submitStudentClaim({ method: 'matric', matric: 'RSU/2023/CSC/0142', firstName: 'Tobi', lastName: 'Adeyemi', level: '300L', department: 'Computer Science' });
    assert.ok(r.ok && r.status === 'needs_review' && r.access?.claim === 'needs_review');
    assert.deepEqual(fake.calls.find((c) => c.what === 'rpc:submit_student_claim')?.args, {
      p_method: 'matric',
      p_matric: 'RSU/2023/CSC/0142',
      p_email: null,
      p_first_name: 'Tobi',
      p_last_name: 'Adeyemi',
      p_level: '300L',
      p_department: 'Computer Science',
      p_id_card_path: null,
    });
  });

  test('restore: a stored sign-in with its role comes back', async () => {
    const r = await live(fakeSupabase({ access: { roles: ['staff'] } })).restore('staff');
    assert.ok(r.kind === 'signed_in' && r.access.roles[0] === 'staff');
  });

  test('restore: nothing stored means no client is even made', async () => {
    let made = 0;
    const fake = fakeSupabase({});
    const r = await live(fake, { hasStoredSession: async () => false, client: async () => (made++, fake.client) }).restore('ops');
    assert.equal(r.kind, 'none');
    assert.equal(made, 0);
  });

  test('restore: a role taken away ends that sign-in', async () => {
    const fake = fakeSupabase({ access: { roles: [] } });
    assert.equal((await live(fake).restore('runner')).kind, 'none');
    assert.deepEqual(fake.calls.at(-1), { what: 'signOut', args: { scope: 'local' } });
  });

  test('restore: offline at launch keeps the stored sign-in, unconfirmed', async () => {
    const r = await live(fakeSupabase({ accessError: { message: 'Failed to fetch' } })).restore('student');
    assert.equal(r.kind, 'unconfirmed');
  });

  test('a sign-out elsewhere (or an expired session) reaches the app', async () => {
    const fake = fakeSupabase({ access: { roles: ['runner'] } });
    const auth = live(fake);
    const seen: [string, Access | null][] = [];
    auth.onChange((portal, a) => seen.push([portal, a]));
    await auth.restore('runner');
    fake.fire('SIGNED_OUT');
    await new Promise((r) => setTimeout(r, 5));
    assert.deepEqual(seen, [['runner', null]]);
  });

  test('a token refresh re-reads the roles', async () => {
    const fake = fakeSupabase({ access: { roles: ['runner'] } });
    const auth = live(fake);
    const seen: [string, Access | null][] = [];
    auth.onChange((portal, a) => seen.push([portal, a]));
    await auth.restore('runner');
    fake.fire('TOKEN_REFRESHED');
    await new Promise((r) => setTimeout(r, 5));
    assert.equal(seen[0][0], 'runner');
    assert.deepEqual(seen[0][1]?.roles, ['runner']);
  });

  test('signing out of one portal is local to it', async () => {
    const fake = fakeSupabase({});
    await live(fake).signOut('vendor');
    assert.deepEqual(fake.calls, [{ what: 'signOut', args: { scope: 'local' } }]);
  });
});

describe('single sign-on', () => {
  test('off unless configured', () => {
    assert.deepEqual(ssoConfig({}), { kind: 'off' });
    assert.deepEqual(ssoConfig({ kind: 'saml' }), { kind: 'off' }, 'SAML needs a domain or provider id');
    assert.deepEqual(ssoConfig({ kind: 'oidc' }), { kind: 'off' }, 'OIDC needs a provider');
  });

  test('SAML by the school’s domain, for students and staff by default', () => {
    assert.deepEqual(ssoConfig({ kind: 'SAML', domain: 'rsu.edu.ng' }), { kind: 'saml', domain: 'rsu.edu.ng', providerId: undefined, label: 'Sign in with your university account', portals: ['student', 'staff'] });
  });

  test('OIDC with a chosen label and portals; unknown portals are ignored', () => {
    assert.deepEqual(ssoConfig({ kind: 'oidc', provider: 'azure', label: 'RSU account', portals: 'staff, nonsense' }), { kind: 'oidc', provider: 'azure', scopes: undefined, label: 'RSU account', portals: ['staff'] });
  });

  test('the live adapter is off until configured', async () => {
    const auth = live(fakeSupabase({}));
    assert.equal(auth.sso.enabled, false);
    const r = await auth.sso.start('student');
    assert.ok(!r.ok && r.code === 'sso_off');
  });

  test('SAML starts at the school’s page and comes back to /auth/callback for that portal', async () => {
    const fake = fakeSupabase({});
    let ssoArgs: unknown;
    (fake.client.auth as unknown as { signInWithSSO: unknown }).signInWithSSO = async (args: unknown) => ((ssoArgs = args), { data: { url: 'https://idp.rsu.test/login' }, error: null });
    let opened: [string, string] | undefined;
    const auth = live(fake, { sso: ssoConfig({ kind: 'saml', domain: 'rsu.edu.ng' }), openSignIn: async (url, back) => ((opened = [url, back]), null) });
    const r = await auth.sso.start('staff');
    assert.deepEqual(r, { ok: true, access: null });
    assert.deepEqual(ssoArgs, { domain: 'rsu.edu.ng', options: { redirectTo: 'https://campushub.test/auth/callback?portal=staff' } });
    assert.deepEqual(opened, ['https://idp.rsu.test/login', 'https://campushub.test/auth/callback?portal=staff']);
  });

  test('finishing: the code becomes a session, and a new student’s school email becomes their claim', async () => {
    const fake = fakeSupabase({ access: { claim: 'none' } });
    (fake.client.auth as unknown as { exchangeCodeForSession: unknown }).exchangeCodeForSession = async () => ({ data: { session: { user: { id: 'u1', email: 'tobi@student.rsu.edu.ng' } } }, error: null });
    const auth = live(fake, { sso: ssoConfig({ kind: 'saml', domain: 'rsu.edu.ng' }) });
    await auth.sso.finish('student', 'https://campushub.test/auth/callback?portal=student&code=abc');
    assert.deepEqual(fake.calls.find((c) => c.what === 'rpc:submit_student_claim')?.args, { p_method: 'email', p_email: 'tobi@student.rsu.edu.ng' });
  });

  test('finishing: an error from the school is shown', async () => {
    const auth = live(fakeSupabase({}), { sso: ssoConfig({ kind: 'saml', domain: 'rsu.edu.ng' }) });
    const r = await auth.sso.finish('student', 'https://campushub.test/auth/callback?error=access_denied&error_description=Account%20disabled');
    assert.ok(!r.ok && r.message === 'Account disabled');
  });
});

describe('error messages', () => {
  test('Supabase codes and messages map to what the screens say', () => {
    assert.equal(authFailure({ code: 'over_sms_send_rate_limit', status: 429 }).code, 'too_many');
    assert.equal(authFailure({ message: 'Token has expired or is invalid' }).code, 'wrong_code');
    assert.equal(authFailure({ name: 'AuthRetryableFetchError', message: 'Failed to fetch', status: 0 }).code, 'offline');
    assert.equal(authFailure({ code: 'P0001', message: 'not_school_email' }).code, 'not_school_email');
    assert.equal(authFailure({ code: 'email_exists' }).code, 'email_taken');
    assert.equal(authFailure({ code: 'user_banned' }).code, 'suspended');
    assert.equal(authFailure(null, 'send_failed').code, 'send_failed');
    assert.equal(authFailure({ message: 'something odd' }).code, 'unknown');
  });
});
