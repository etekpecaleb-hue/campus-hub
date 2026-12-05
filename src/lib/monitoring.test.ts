/// <reference types="node" />
// Unit tests for error monitoring (npm test): off without a DSN, and nothing personal is ever sent.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import type { Breadcrumb, ErrorEvent } from '@sentry/react-native';

import { initMonitoring, scrubBreadcrumb, scrubEvent, scrubLog, scrubText, scrubValue } from './monitoring';

const errorEvent = (over: Partial<ErrorEvent>): ErrorEvent => ({ type: undefined, ...over });

describe('monitoring switch', () => {
  test('stays off without a DSN', () => {
    delete process.env.EXPO_PUBLIC_SENTRY_DSN;
    assert.equal(initMonitoring(), false);
  });
});

describe('scrubText', () => {
  test('blanks phone numbers in every common spelling', () => {
    for (const phone of ['+234 803 123 4567', '2348031234567', '08031234567', '803 123 4567', '(0803) 123-4567', '0803-123-4567']) {
      const out = scrubText(`Couldn't reach ${phone} today`);
      assert.equal(out, "Couldn't reach [number] today", phone);
    }
  });

  test('blanks bank account, card and BVN numbers, and IP addresses', () => {
    assert.equal(scrubText('account 0123456789 at GTB'), 'account [number] at GTB');
    assert.equal(scrubText('card 4084 0840 8408 4081'), 'card [number]');
    assert.equal(scrubText('BVN: 22212345678'), 'BVN: [number]');
    assert.equal(scrubText('from 10.0.0.12 via 192.168.1.1'), 'from [ip] via [ip]');
  });

  test('blanks emails', () => {
    assert.equal(scrubText('No account for ada.obi@student.rsu.edu.ng'), 'No account for [email]');
    assert.equal(scrubText('mail ADA+test@Example.com now'), 'mail [email] now');
  });

  test('blanks pickup, handover and sign-in codes', () => {
    assert.equal(scrubText('Wrong pickup code 4829'), 'Wrong pickup code [Filtered]');
    assert.equal(scrubText('handover: 1173'), 'handover: [Filtered]');
    assert.equal(scrubText('{"id":"CH-5307","code":"7315"}'), '{"id":"CH-5307","code":"[Filtered]"}');
    assert.equal(scrubText('OTP 246810 expired'), 'OTP [Filtered] expired');
    assert.equal(scrubText('PIN=0000'), 'PIN=[Filtered]');
  });

  test('blanks seal numbers', () => {
    assert.equal(scrubText('Seal KTR-418 does not match KQP-204'), 'Seal [seal] does not match [seal]');
    assert.equal(scrubText('seal no. 00482913'), 'seal no. [Filtered]');
  });

  test('blanks tokens and keys', () => {
    const jwt = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ1MSJ9.c2lnbmF0dXJlLXN0dWZm';
    assert.equal(scrubText(`token ${jwt}`), 'token [token]');
    assert.equal(scrubText('Authorization: Bearer abc.def-ghi'), 'Authorization: Bearer [token]');
    assert.equal(scrubText('sk_live_0123456789abcdef and pk_test_abc123'), '[key] and [key]');
    assert.equal(scrubText('secret whsec_MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw'), 'secret [key]');
    assert.equal(scrubText('key sb_secret_abc123XYZ'), 'key [key]');
    assert.equal(scrubText('refresh 8f14e45fceea167a5a36dedd4bea2543a1b2c3d4e5f6'), 'refresh [token]');
  });

  test('cuts signed links down to their host', () => {
    const jwt = 'eyJhbGciOiJIUzI1NiJ9.eyJ1cmwiOiJjaGF0L3UxL2EuanBnIn0.c2ln';
    const cases: [string, string][] = [
      // Supabase Storage, as the media layer signs it (with a download name)
      [`https://abc.supabase.co/storage/v1/object/sign/chat/u_123/photo.jpg?token=${jwt}`, 'https://abc.supabase.co'],
      [`https://abc.supabase.co/storage/v1/render/image/sign/ids/ada.jpg?token=${jwt}&download=Ada%20Obi.jpg`, 'https://abc.supabase.co'],
      // Mux: signed playback, and the direct-upload link (a signed Google Storage link)
      [`https://stream.mux.com/a1b2c3.m3u8?token=${jwt}`, 'https://stream.mux.com'],
      [
        'https://storage.googleapis.com/video-storage-us-east1-uploads/zd01Pe2b?Expires=1544390868&GoogleAccessId=mux-direct-upload%40mux-cloud.iam.gserviceaccount.com&Signature=Rk9P%2Bx',
        'https://storage.googleapis.com',
      ],
      // S3-style storage (R2), CloudFront, ?sig= CDNs
      [
        'https://acct.r2.cloudflarestorage.com/media/a.mp4?X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Credential=AKIAEXAMPLE%2F20261205%2Fauto%2Fs3%2Faws4_request&X-Amz-Signature=abc123',
        'https://acct.r2.cloudflarestorage.com',
      ],
      ['https://d111.cloudfront.net/v/a.mp4?Expires=1&Signature=abc&Key-Pair-Id=K2', 'https://d111.cloudfront.net'],
      ['https://cdn.example.net/a.jpg?exp=1&sig=abc', 'https://cdn.example.net'],
      // An auth callback carries a session
      ['https://campushub.app/auth/callback#access_token=abc&refresh_token=def&type=sms', 'https://campushub.app'],
    ];
    for (const [link, host] of cases) assert.equal(scrubText(link), `${host}/[signed link]`, link);
    assert.equal(
      scrubText('Upload to https://storage.googleapis.com/b/o?Signature=abc failed (403)'),
      'Upload to https://storage.googleapis.com/[signed link] failed (403)',
    );
    assert.equal(
      scrubText('{"url":"https://abc.supabase.co/storage/v1/object/sign/a.jpg?token=t1","ok":false}'),
      '{"url":"https://abc.supabase.co/[signed link]","ok":false}',
    );
    assert.equal(scrubText(`signed /storage/v1/object/sign/chat/a.jpg?token=${jwt}`), 'signed [signed link]');
  });

  test('cuts one-time upload links down to their host', () => {
    const cases: [string, string][] = [
      ['https://upload.videodelivery.net/f65014bc6ff5419ea86e7972a047ba22', 'https://upload.videodelivery.net'],
      ['https://upload.cloudflarestream.com/f65014bc6ff5419ea86e7972a047ba22', 'https://upload.cloudflarestream.com'],
      ['https://upload.videodelivery.net/tus/f65014bc?tusv2=true', 'https://upload.videodelivery.net'],
      ['https://upload.imagedelivery.net/Vi7wi5KSItxGFsWRG2Us6Q/2cdc28f0', 'https://upload.imagedelivery.net'],
      ['https://direct-uploads.example.com/u/abc', 'https://direct-uploads.example.com'],
      ['https://storage.googleapis.com/upload/storage/v1/b/media/o?uploadType=resumable&upload_id=ADPycdv', 'https://storage.googleapis.com'],
    ];
    for (const [link, host] of cases) assert.equal(scrubText(link), `${host}/[upload link]`, link);
    assert.equal(
      scrubText('POST https://upload.videodelivery.net/f65014bc6ff5419ea86e7972a047ba22 failed: 0'),
      'POST https://upload.videodelivery.net/[upload link] failed: 0',
    );
  });

  test('blanks Expo push tokens', () => {
    assert.equal(scrubText('Push to ExponentPushToken[aB3dE5fG7hI9jK1lM3nO5p] failed'), 'Push to [push token] failed');
    assert.equal(scrubText('{"to":"ExpoPushToken[xYz-123_abc]","title":"Order ready"}'), '{"to":"[push token]","title":"Order ready"}');
    assert.equal(scrubText('GET /push?to=ExponentPushToken%5BaB3dE5fG%5D'), 'GET /push?to=[push token]');
  });

  test('cuts very long text before scrubbing it', () => {
    assert.equal(scrubText(`call 08031234567 ${'9f'.repeat(50000)}`), 'call [number] [token]…');
  });

  test('blanks private values in links', () => {
    assert.equal(
      scrubText('GET https://x.supabase.co/rest/v1/profile_private?phone=eq.2348031234567&select=*'),
      'GET https://x.supabase.co/rest/v1/profile_private?phone=[Filtered]&select=*',
    );
    assert.equal(scrubText('/auth/callback?code=abc-123&next=/'), '/auth/callback?code=[Filtered]&next=/');
  });

  test('keeps what helps debugging', () => {
    for (const text of [
      'Network request failed',
      'Request failed with status code 500',
      'Error code ERR_NETWORK',
      'Order CH-5307 total ₦3,650 at 12:30',
      'issue seal_broken on order 550e8400-e29b-41d4-a716-446655440000',
      '/order/CH-5307?vendor=iya-basira',
      'expo-router@58.0.27',
      'Pickup 2 orders',
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/146.0.7680.153 Safari/537.36',
      'https://abc.supabase.co/storage/v1/object/public/avatars/u1.jpg',
      'POST https://abc.supabase.co/functions/v1/video-upload-url 200',
      'https://image.mux.com/a1b2c3/thumbnail.jpg?width=320',
    ]) {
      assert.equal(scrubText(text), text);
    }
  });
});

describe('scrubValue', () => {
  test('blanks private fields by name and keeps the rest', () => {
    const order = {
      id: 'CH-5307',
      total: 3650,
      pickupCode: '4829',
      code: '1173',
      p_code: 9981,
      seal: 'KTR-418',
      seal_no: 'XYZ-001',
      phone: '08031234567',
      buyerEmail: 'ada@example.com',
      access_token: 'abc',
      'x-paystack-signature': 'f00',
      apiKey: 'k',
      access_code: 'w3kd9x',
      status_code: 500,
      recipient_code: 'RCP_1x2y3z',
      errorCode: 'PGRST116',
      phoneVerified: true,
    };
    assert.deepEqual(scrubValue(order), {
      id: 'CH-5307',
      total: 3650,
      pickupCode: '[Filtered]',
      code: '[Filtered]',
      p_code: '[Filtered]',
      seal: '[Filtered]',
      seal_no: '[Filtered]',
      phone: '[Filtered]',
      buyerEmail: '[Filtered]',
      access_token: '[Filtered]',
      'x-paystack-signature': '[Filtered]',
      apiKey: '[Filtered]',
      access_code: '[Filtered]',
      status_code: 500,
      recipient_code: 'RCP_1x2y3z',
      errorCode: 'PGRST116',
      phoneVerified: true,
    });
  });

  test('blanks links and push tokens kept in fields', () => {
    const push = 'ExponentPushToken[aB3dE5fG7hI9jK1lM3nO5p]';
    const fields = {
      pushToken: push,
      uploadURL: 'https://upload.videodelivery.net/f65014bc6ff5419ea86e7972a047ba22',
      uploadId: 'f65014bc6ff5419ea86e7972a047ba22',
      signedUrl: 'https://abc.supabase.co/storage/v1/object/sign/a.jpg?token=t1',
      to: push,
      url: 'https://abc.supabase.co/functions/v1/video-upload-url',
      method: 'PUT',
    };
    assert.deepEqual(scrubValue(fields), {
      pushToken: '[Filtered]',
      uploadURL: '[Filtered]',
      uploadId: '[Filtered]',
      signedUrl: '[Filtered]',
      to: '[push token]',
      url: 'https://abc.supabase.co/functions/v1/video-upload-url',
      method: 'PUT',
    });
  });

  test('scrubs strings deep inside and survives cycles', () => {
    const loop: Record<string, unknown> = { note: 'call 08031234567', list: ['ada@example.com'] };
    loop.self = loop;
    assert.deepEqual(scrubValue(loop), { note: 'call [number]', list: ['[email]'], self: '[Filtered]' });
  });
});

describe('scrubBreadcrumb', () => {
  test('console breadcrumbs keep only the scrubbed message', () => {
    const crumb: Breadcrumb = {
      category: 'console',
      level: 'log',
      message: 'order {"code":"4829"} for 08031234567',
      data: { logger: 'console', arguments: ['order', { code: '4829' }, '08031234567'] },
    };
    assert.deepEqual(scrubBreadcrumb(crumb), {
      category: 'console',
      level: 'log',
      message: 'order {"code":"[Filtered]"} for [number]',
      data: { logger: 'console' },
    });
  });

  test('fetch and navigation breadcrumbs lose private URL values, keep the status', () => {
    const fetch = scrubBreadcrumb({
      type: 'http',
      category: 'fetch',
      data: { method: 'GET', url: 'https://x.supabase.co/rest/v1/profiles?email=eq.ada@example.com', status_code: 404 },
    });
    assert.deepEqual(fetch.data, { method: 'GET', url: 'https://x.supabase.co/rest/v1/profiles?email=[Filtered]', status_code: 404 });
    const nav = scrubBreadcrumb({ category: 'navigation', data: { from: '/login', to: '/auth/callback#access_token=eyJabc.eyJdef.ghi' } });
    assert.deepEqual(nav.data, { from: '/login', to: '[signed link]' });
  });

  test('video upload requests keep the method and status, not the link', () => {
    const mux = scrubBreadcrumb({
      type: 'http',
      category: 'xhr',
      data: {
        method: 'PUT',
        url: 'https://storage.googleapis.com/video-storage-us-east1-uploads/zd01?Expires=1&GoogleAccessId=mux%40x.iam.gserviceaccount.com&Signature=abc',
        status_code: 403,
      },
    });
    assert.deepEqual(mux.data, { method: 'PUT', url: 'https://storage.googleapis.com/[signed link]', status_code: 403 });
    const cloudflare = scrubBreadcrumb({
      type: 'http',
      category: 'xhr',
      data: { method: 'POST', url: 'https://upload.videodelivery.net/f65014bc6ff5419ea86e7972a047ba22', status_code: 0 },
    });
    assert.deepEqual(cloudflare.data, { method: 'POST', url: 'https://upload.videodelivery.net/[upload link]', status_code: 0 });
  });
});

describe('scrubLog', () => {
  test('scrubs the message and the attributes', () => {
    const log = scrubLog({
      level: 'warn',
      message: 'Link https://abc.supabase.co/storage/v1/object/sign/a.jpg?token=t1 expired for 08031234567',
      attributes: { 'sentry.message.parameter.0': 'ExponentPushToken[aB3dE5fG]', phone: '08031234567', tries: 2 },
    });
    assert.deepEqual(log, {
      level: 'warn',
      message: 'Link https://abc.supabase.co/[signed link] expired for [number]',
      attributes: { 'sentry.message.parameter.0': '[push token]', phone: '[Filtered]', tries: 2 },
    });
  });
});

describe('scrubEvent', () => {
  test('scrubs the error, the request, extras and breadcrumbs', () => {
    const event = scrubEvent(
      errorEvent({
        message: 'Payment failed for ada@example.com',
        exception: { values: [{ type: 'Error', value: 'Wrong seal KTR-418 from 08031234567' }] },
        request: {
          url: 'https://campushub.app/pay/return?reference=r1&code=4829',
          headers: { Authorization: 'Bearer abc', Cookie: 'sb=1', Referer: 'https://campushub.app/login?phone=08031234567' },
          cookies: { sb: '1' },
        },
        extra: { order: { id: 'CH-5307', pickupCode: '4829' } },
        tags: { portal: 'student' },
        breadcrumbs: [{ category: 'console', message: 'OTP 246810' }],
      }),
    );
    assert.equal(event.message, 'Payment failed for [email]');
    assert.equal(event.exception?.values?.[0].value, 'Wrong seal [seal] from [number]');
    assert.deepEqual(event.request, {
      url: 'https://campushub.app/pay/return?reference=r1&code=[Filtered]',
      headers: { Authorization: '[Filtered]', Cookie: '[Filtered]', Referer: 'https://campushub.app/login?phone=[Filtered]' },
    });
    assert.deepEqual(event.extra, { order: { id: 'CH-5307', pickupCode: '[Filtered]' } });
    assert.deepEqual(event.tags, { portal: 'student' });
    assert.equal(event.breadcrumbs?.[0].message, 'OTP [Filtered]');
  });

  test('keeps only the user id', () => {
    const withId = scrubEvent(errorEvent({ user: { id: 'u1', email: 'ada@example.com', ip_address: '10.0.0.1', username: 'ada' } }));
    assert.deepEqual(withId.user, { id: 'u1' });
    const withoutId = scrubEvent(errorEvent({ user: { email: 'ada@example.com' } }));
    assert.equal(withoutId.user, undefined);
  });

  test('leaves trace ids alone', () => {
    const trace = { trace_id: '4bf92f3577b34da6a3ce929d0e0e4736', span_id: '00f067aa0ba902b7' };
    const event = scrubEvent(errorEvent({ contexts: { trace, app: { app_name: 'Campus Hub', note: 'for 08031234567' } } }));
    assert.deepEqual(event.contexts?.trace, trace);
    assert.deepEqual(event.contexts?.app, { app_name: 'Campus Hub', note: 'for [number]' });
  });
});
