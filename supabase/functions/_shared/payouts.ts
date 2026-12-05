// Payouts to stores and runners: adding a bank account (payout-account), withdrawing
// (payout-request) and sending requested payouts as Paystack Transfers (paystack-worker).
// Campus Hub pays runners and stores from its own Paystack balance once escrow is released;
// see supabase/README.md → Payments for why this uses Transfers rather than split payments.

import type { AuthUser, ClaimedPayout, PaymentsDb, UserDb } from './db.ts';
import { HttpError } from './http.ts';
import type { Log } from './log.ts';
import { PaystackError, type Bank, type PaystackApi } from './paystack.ts';

export type PayoutDeps = { db: PaymentsDb; paystack: PaystackApi; log: Log };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TRANSFER_REASON = 'Campus Hub payout';

/** Sends one claimed payout as a transfer. Returns the payout's status afterwards. */
export async function sendPayout(p: ClaimedPayout, deps: PayoutDeps): Promise<'paid' | 'processing' | 'requested' | 'failed'> {
  const finish = async (transferCode: string, status: string) => {
    await deps.db.payoutSent(p.id, transferCode, status);
    deps.log('info', 'transfer sent', { payout: p.reference, status });
    if (status === 'otp') deps.log('error', 'transfer waits for an OTP: turn off "Confirm transfers before sending" in the Paystack dashboard', { payout: p.reference });
    return status === 'success' ? 'paid' : ['failed', 'reversed', 'rejected', 'abandoned'].includes(status) ? 'failed' : 'processing';
  };
  try {
    const res = await deps.paystack.transfer({ amountKobo: p.amount_kobo, recipient: p.recipient_code, reference: p.reference, reason: TRANSFER_REASON });
    return await finish(res.transferCode, res.status);
  } catch (e) {
    // The transfer may have gone through even though the answer didn't reach us (a timeout, or a
    // retry of a reference Paystack already has). Ask before giving the money back.
    const existing = await deps.paystack.verifyTransfer(p.reference).catch(() => null);
    if (existing) return finish(existing.transferCode, existing.status);
    const message = e instanceof Error ? e.message : String(e);
    // A low Paystack balance is Campus Hub's problem, not the runner's: keep retrying.
    const permanent = e instanceof PaystackError && e.permanent && !/balance/i.test(message);
    await deps.db.payoutSendFailed(p.id, message, permanent);
    deps.log(permanent ? 'error' : 'warn', permanent ? 'transfer refused; money returned to the balance' : 'transfer will be retried', { payout: p.reference, message });
    return permanent ? 'failed' : 'requested';
  }
}

export async function sendPayouts(deps: PayoutDeps, limit = 10) {
  const claimed = await deps.db.claimPayouts(limit);
  const results = { paid: 0, processing: 0, requested: 0, failed: 0 };
  for (const p of claimed) results[await sendPayout(p, deps)]++;
  return results;
}

// ── Payout accounts ────────────────────────────────────────────────────────────────────────────
let bankCache: { at: number; banks: Bank[] } | null = null;

async function banks(paystack: PaystackApi, now = Date.now()): Promise<Bank[]> {
  if (!bankCache || now - bankCache.at > 6 * 60 * 60 * 1000) bankCache = { at: now, banks: await paystack.listBanks() };
  return bankCache.banks;
}

/** For tests. */
export function clearBankCache() {
  bankCache = null;
}

function party(user: AuthUser, body: Record<string, unknown>): { partyType: 'runner' | 'vendor'; partyId: string } {
  if (body.partyType === 'runner') return { partyType: 'runner', partyId: user.id }; // a runner only ever pays themself
  if (body.partyType === 'vendor' && typeof body.partyId === 'string' && UUID.test(body.partyId)) return { partyType: 'vendor', partyId: body.partyId };
  throw new HttpError(400, 'bad_party', 'partyType must be "runner", or "vendor" with the store id');
}

function account(body: Record<string, unknown>) {
  const bankCode = typeof body.bankCode === 'string' ? body.bankCode.trim() : '';
  const accountNumber = typeof body.accountNumber === 'string' ? body.accountNumber.replace(/\s+/g, '') : '';
  if (!/^[0-9A-Za-z]{2,10}$/.test(bankCode)) throw new HttpError(400, 'bad_bank', 'Choose your bank');
  if (!/^[0-9]{10}$/.test(accountNumber)) throw new HttpError(400, 'bad_account_number', 'Account numbers have 10 digits');
  return { bankCode, accountNumber };
}

async function resolve(paystack: PaystackApi, accountNumber: string, bankCode: string) {
  try {
    const { accountName } = await paystack.resolveAccount(accountNumber, bankCode);
    if (!accountName) throw new HttpError(422, 'account_not_found', 'That account number doesn’t match the bank');
    return accountName;
  } catch (e) {
    if (e instanceof PaystackError && e.permanent) throw new HttpError(422, 'account_not_found', 'That account number doesn’t match the bank');
    throw e;
  }
}

/**
 * payout-account. Actions:
 *  · banks — Nigerian banks Paystack can pay into
 *  · resolve { bankCode, accountNumber } — the name on the account, to confirm before saving
 *  · save { partyType, partyId?, bankCode, accountNumber } — confirms the name with Paystack,
 *    creates a transfer recipient and keeps only its code and the last 4 digits
 */
export async function payoutAccount(user: AuthUser, body: Record<string, unknown>, deps: PayoutDeps) {
  if (body.action === 'banks') return { banks: await banks(deps.paystack) };

  if (body.action === 'resolve') {
    const { bankCode, accountNumber } = account(body);
    return { accountName: await resolve(deps.paystack, accountNumber, bankCode) };
  }

  if (body.action === 'save') {
    const { partyType, partyId } = party(user, body);
    if (!(await deps.db.canManagePayouts(user.id, partyType, partyId))) throw new HttpError(403, 'not_yours');
    const { bankCode, accountNumber } = account(body);
    const bank = (await banks(deps.paystack)).find((b) => b.code === bankCode);
    if (!bank) throw new HttpError(400, 'bad_bank', 'Choose your bank');
    const accountName = await resolve(deps.paystack, accountNumber, bankCode);
    const { recipientCode } = await deps.paystack.createRecipient({ name: accountName, accountNumber, bankCode });
    const last4 = accountNumber.slice(-4);
    await deps.db.savePayoutAccount({ user: user.id, partyType, partyId, bankCode, bankName: bank.name, last4, accountName, recipientCode });
    deps.log('info', 'payout account saved', { partyType, bank: bank.name });
    return { bankName: bank.name, last4, accountName };
  }

  throw new HttpError(400, 'bad_action', 'action must be banks, resolve or save');
}

/**
 * payout-request ("Withdraw now"). Runs request_payout as the signed-in user, so the database
 * checks who may withdraw and how much is available; then sends the transfer straight away.
 * Without an amount, everything available is withdrawn (the phone's number is never trusted).
 */
export async function requestPayout(user: AuthUser, body: Record<string, unknown>, deps: PayoutDeps & { asUser: UserDb }) {
  const { partyType, partyId } = party(user, body);
  let amountKobo = typeof body.amountKobo === 'number' && Number.isInteger(body.amountKobo) ? body.amountKobo : null;
  if (amountKobo === null) amountKobo = await deps.asUser.availableBalance(partyType, partyId);
  if (amountKobo <= 0) throw new HttpError(400, 'nothing_to_withdraw', 'Nothing to withdraw yet');
  const payoutId = await deps.asUser.requestPayout(partyType, partyId, amountKobo);
  const [claimed] = await deps.db.claimPayouts(1, payoutId);
  // Not claimed: the payout account was changed in the last 24 hours, so it goes later.
  const status = claimed ? await sendPayout(claimed, deps) : 'requested';
  return { payoutId, amountKobo, status };
}
