/**
 * Payout accounts and withdrawals for stores and runners (live mode). The server confirms the
 * account name with Paystack and keeps only Paystack's recipient code and the last 4 digits.
 */
import { callFunction } from './api';

export type Bank = { name: string; code: string };
export type PayoutParty = { partyType: 'runner' } | { partyType: 'vendor'; partyId: string };
export type SavedAccount = { bankName: string; last4: string; accountName: string };

export async function listBanks(): Promise<Bank[]> {
  return (await callFunction<{ banks: Bank[] }>('payout-account', { action: 'banks' })).banks;
}

export async function resolveAccount(bankCode: string, accountNumber: string): Promise<string> {
  return (await callFunction<{ accountName: string }>('payout-account', { action: 'resolve', bankCode, accountNumber })).accountName;
}

export function savePayoutAccount(party: PayoutParty, bankCode: string, accountNumber: string): Promise<SavedAccount> {
  return callFunction<SavedAccount>('payout-account', { action: 'save', ...party, bankCode, accountNumber });
}

/**
 * "Withdraw now": everything available goes to the saved account. The server works out how much;
 * the phone's balance is never sent. `requested` means it goes after the 24-hour wait that follows
 * an account change.
 */
export function withdraw(party: PayoutParty): Promise<{ payoutId: string; amountKobo: number; status: 'paid' | 'processing' | 'requested' | 'failed' }> {
  return callFunction('payout-request', { ...party });
}
