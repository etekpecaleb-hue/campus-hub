// POST { reference } with the user's access token → { status, purpose, id }.
// The app polls this after the Paystack window closes; a pending payment is checked with
// Paystack's Verify Transaction, so a late webhook never keeps the student waiting.

import { verifyPayment } from '../_shared/charges.ts';
import { serveForUser } from '../_shared/serve.ts';

serveForUser('paystack-verify', ({ user, body, db, paystack, log }) => verifyPayment(user, body, { db, paystack, log }));
