/**
 * The Expo Push API (https://docs.expo.dev/push-notifications/sending-notifications/): Expo hands
 * each message to FCM (Android) or APNs (iOS) with the credentials uploaded to the EAS project.
 *
 *  · send: at most 100 messages a request; one ticket per message, in order.
 *  · receipts: at most 1000 ticket ids a request, ready about 15 minutes after sending, kept 24 h.
 *
 * EXPO_ACCESS_TOKEN is optional. Turn on "Enhanced push security" in the Expo project and set it,
 * so that knowing a phone's push token is no longer enough to send it a push.
 */

import type { PushMessage } from './payload.ts';

export const EXPO_SEND_URL = 'https://exp.host/--/api/v2/push/send';
export const EXPO_RECEIPTS_URL = 'https://exp.host/--/api/v2/push/getReceipts';
export const SEND_CHUNK = 100;
export const RECEIPT_CHUNK = 1000;

export type ExpoError = { status: 'error'; message?: string; details?: { error?: string } };
export type Ticket = { status: 'ok'; id: string } | ExpoError;
export type Receipt = { status: 'ok' } | ExpoError;

/** Either a ticket per message, or why the whole request failed and whether trying again could help. */
export type SendResult = { ok: true; tickets: Ticket[] } | { ok: false; retry: boolean; error: string };

export type ExpoApi = {
  send(messages: PushMessage[]): Promise<SendResult>;
  /** Receipts by ticket id (those not ready yet are missing), or null when Expo couldn't be asked. */
  receipts(ids: string[]): Promise<Record<string, Receipt> | null>;
};

async function readJson(res: Response): Promise<unknown> {
  try {
    const text = await res.text();
    return text ? JSON.parse(text) : null;
  } catch {
    return null;
  }
}

export function expoApi({ fetch: doFetch, accessToken }: { fetch: typeof fetch; accessToken?: string }): ExpoApi {
  const headers: Record<string, string> = { Accept: 'application/json', 'Content-Type': 'application/json' };
  if (accessToken) headers.Authorization = `Bearer ${accessToken}`;

  return {
    async send(messages) {
      let res: Response;
      try {
        res = await doFetch(EXPO_SEND_URL, { method: 'POST', headers, body: JSON.stringify(messages) });
      } catch {
        return { ok: false, retry: true, error: 'could not reach Expo' };
      }
      const body = (await readJson(res)) as { data?: unknown; errors?: { code?: string }[] } | null;
      if (!res.ok) {
        const code = body?.errors?.[0]?.code;
        // 429 (more than 600 a second) and 5xx pass; a 400 means the request itself is wrong.
        return { ok: false, retry: res.status === 429 || res.status >= 500, error: `Expo answered ${res.status}${code ? ` (${code})` : ''}` };
      }
      const tickets = Array.isArray(body?.data) ? (body.data as Ticket[]) : null;
      if (!tickets || tickets.length !== messages.length) return { ok: false, retry: true, error: 'Expo answered without a ticket per message' };
      return { ok: true, tickets };
    },

    async receipts(ids) {
      const out: Record<string, Receipt> = {};
      for (let i = 0; i < ids.length; i += RECEIPT_CHUNK) {
        let res: Response;
        try {
          res = await doFetch(EXPO_RECEIPTS_URL, { method: 'POST', headers, body: JSON.stringify({ ids: ids.slice(i, i + RECEIPT_CHUNK) }) });
        } catch {
          return null;
        }
        if (!res.ok) return null;
        const body = (await readJson(res)) as { data?: Record<string, Receipt> } | null;
        Object.assign(out, body?.data ?? {});
      }
      return out;
    },
  };
}

/** What a ticket or receipt error means for that phone. */
export function judgeError(error: string | undefined): 'dead' | 'retry' | 'failed' {
  switch (error) {
    case 'DeviceNotRegistered':
      return 'dead'; // the app was removed, or the token expired: forget the phone
    case 'MessageTooBig':
      return 'failed'; // the same message won't get smaller
    default:
      // MessageRateExceeded, InvalidCredentials (FCM/APNs keys to fix in EAS), MismatchSenderId, unknown
      return 'retry';
  }
}
