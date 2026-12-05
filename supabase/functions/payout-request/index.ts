// POST { partyType: 'runner' | 'vendor', partyId? (store id), amountKobo? } with the user's
// access token → { payoutId, amountKobo, status }. "Withdraw now": request_payout runs as the
// user (the database checks who and how much), then the transfer is sent straight away.

import { requestPayout } from '../_shared/payouts.ts';
import { serveForUser } from '../_shared/serve.ts';

serveForUser('payout-request', ({ user, body, db, paystack, log, asUser }) => requestPayout(user, body, { db, paystack, log, asUser }));
