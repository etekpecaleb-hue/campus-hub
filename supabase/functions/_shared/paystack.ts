// A small Paystack REST client: only the calls Campus Hub makes. Amounts are always kobo.
// The secret key lives in the edge functions' secrets and never in the app.

export const PAYSTACK_BASE_URL = 'https://api.paystack.co';

/** Paystack's names for the three ways the app lets you pay. */
export const CHANNELS = { card: 'card', transfer: 'bank_transfer', ussd: 'ussd' } as const;
export type PaymentMethod = keyof typeof CHANNELS;
export type Channel = (typeof CHANNELS)[PaymentMethod];

export class PaystackError extends Error {
  status: number;
  /** A 4xx Paystack won't accept on retry (bad recipient, reversed transaction…). Timeouts and 5xx are not. */
  permanent: boolean;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'PaystackError';
    this.status = status;
    this.permanent = status >= 400 && status < 500 && status !== 408 && status !== 409 && status !== 429;
  }
}

export type VerifiedCharge = { status: string; amountKobo: number; currency: string; reference: string; raw: Record<string, unknown> };
export type Bank = { name: string; code: string };

export type PaystackApi = {
  initialize(input: {
    email: string;
    amountKobo: number;
    reference: string;
    channels: Channel[];
    callbackUrl?: string;
    metadata: Record<string, unknown>;
  }): Promise<{ authorizationUrl: string; accessCode: string; reference: string }>;
  verify(reference: string): Promise<VerifiedCharge>;
  /** Idempotent by `reference`: a repeat returns the refund Paystack already has. */
  refund(input: { transaction: string; amountKobo: number; reference: string }): Promise<{ id: string; status: string }>;
  listBanks(): Promise<Bank[]>;
  resolveAccount(accountNumber: string, bankCode: string): Promise<{ accountName: string }>;
  createRecipient(input: { name: string; accountNumber: string; bankCode: string }): Promise<{ recipientCode: string }>;
  transfer(input: { amountKobo: number; recipient: string; reference: string; reason: string }): Promise<{ transferCode: string; status: string }>;
  /** null when Paystack has no transfer with this reference. */
  verifyTransfer(reference: string): Promise<{ transferCode: string; status: string } | null>;
};

type Options = { secretKey: string; baseUrl?: string; fetch?: typeof fetch; timeoutMs?: number };

type Envelope = { status?: boolean; message?: string; data?: unknown; meta?: Record<string, unknown> };

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const str = (v: unknown): string => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '');

export function paystackApi({ secretKey, baseUrl = PAYSTACK_BASE_URL, fetch: doFetch = fetch, timeoutMs = 15_000 }: Options): PaystackApi {
  async function call(method: 'GET' | 'POST', path: string, body?: unknown): Promise<Envelope> {
    let res: Response;
    try {
      res = await doFetch(`${baseUrl}${path}`, {
        method,
        headers: { Authorization: `Bearer ${secretKey}`, 'Content-Type': 'application/json', Accept: 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (e) {
      throw new PaystackError(`Paystack unreachable: ${e instanceof Error ? e.message : String(e)}`, 0);
    }
    let json: Envelope = {};
    try {
      json = (await res.json()) as Envelope;
    } catch {
      // empty or non-JSON body (a gateway error): handled below
    }
    if (!res.ok || json.status === false) throw new PaystackError(json.message || `Paystack answered ${res.status}`, res.ok ? 400 : res.status);
    return json;
  }

  async function findRefund(reference: string) {
    const list = await call('GET', `/refund?reference=${encodeURIComponent(reference)}`);
    const first = obj(Array.isArray(list.data) ? list.data[0] : list.data);
    if (!first.id) throw new PaystackError(`Refund ${reference} not found`, 404);
    return { id: str(first.id), status: str(first.status) || 'pending' };
  }

  return {
    async initialize({ email, amountKobo, reference, channels, callbackUrl, metadata }) {
      const { data } = await call('POST', '/transaction/initialize', {
        email,
        amount: amountKobo,
        currency: 'NGN',
        reference,
        channels,
        ...(callbackUrl ? { callback_url: callbackUrl } : {}),
        metadata,
      });
      const d = obj(data);
      return { authorizationUrl: str(d.authorization_url), accessCode: str(d.access_code), reference: str(d.reference) || reference };
    },

    async verify(reference) {
      const { data } = await call('GET', `/transaction/verify/${encodeURIComponent(reference)}`);
      const d = obj(data);
      return { status: str(d.status), amountKobo: Number(d.amount), currency: str(d.currency), reference: str(d.reference), raw: d };
    },

    async refund({ transaction, amountKobo, reference }) {
      try {
        const { data } = await call('POST', '/refund', { transaction, amount: amountKobo, reference, merchant_note: 'Campus Hub refund' });
        const d = obj(data);
        return { id: str(d.id), status: str(d.status) || 'pending' };
      } catch (e) {
        // 409: this refund reference already exists (an earlier try got through). Not a failure.
        if (e instanceof PaystackError && e.status === 409) return findRefund(reference);
        throw e;
      }
    },

    async listBanks() {
      const banks = new Map<string, Bank>();
      let next = '';
      for (let page = 0; page < 10; page++) {
        const res = await call('GET', `/bank?country=nigeria&currency=NGN&perPage=100&use_cursor=true${next ? `&next=${encodeURIComponent(next)}` : ''}`);
        for (const b of Array.isArray(res.data) ? res.data : []) {
          const bank = obj(b);
          if (bank.active === false || bank.is_deleted === true || !str(bank.code)) continue;
          if (!banks.has(str(bank.code))) banks.set(str(bank.code), { name: str(bank.name), code: str(bank.code) });
        }
        next = str(obj(res.meta).next);
        if (!next) break;
      }
      return [...banks.values()].sort((a, b) => a.name.localeCompare(b.name));
    },

    async resolveAccount(accountNumber, bankCode) {
      const { data } = await call('GET', `/bank/resolve?account_number=${encodeURIComponent(accountNumber)}&bank_code=${encodeURIComponent(bankCode)}`);
      return { accountName: str(obj(data).account_name) };
    },

    async createRecipient({ name, accountNumber, bankCode }) {
      const { data } = await call('POST', '/transferrecipient', { type: 'nuban', name, account_number: accountNumber, bank_code: bankCode, currency: 'NGN' });
      return { recipientCode: str(obj(data).recipient_code) };
    },

    async transfer({ amountKobo, recipient, reference, reason }) {
      const { data } = await call('POST', '/transfer', { source: 'balance', amount: amountKobo, recipient, reference, reason, currency: 'NGN' });
      const d = obj(data);
      return { transferCode: str(d.transfer_code), status: str(d.status) };
    },

    async verifyTransfer(reference) {
      try {
        const { data } = await call('GET', `/transfer/verify/${encodeURIComponent(reference)}`);
        const d = obj(data);
        return d.transfer_code ? { transferCode: str(d.transfer_code), status: str(d.status) } : null;
      } catch (e) {
        if (e instanceof PaystackError && (e.status === 404 || e.status === 400)) return null;
        throw e;
      }
    },
  };
}
