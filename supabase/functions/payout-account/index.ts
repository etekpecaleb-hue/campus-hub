// POST with the user's access token:
//   { action: 'banks' }                                         → { banks: [{ name, code }] }
//   { action: 'resolve', bankCode, accountNumber }              → { accountName }
//   { action: 'save', partyType, partyId?, bankCode, accountNumber } → { bankName, last4, accountName }
// Saving confirms the name with Paystack, creates a transfer recipient, and keeps only its code
// and the last 4 digits. Runners save their own account; stores need the owner.

import { payoutAccount } from '../_shared/payouts.ts';
import { serveForUser } from '../_shared/serve.ts';

serveForUser('payout-account', ({ user, body, db, paystack, log }) => payoutAccount(user, body, { db, paystack, log }));
