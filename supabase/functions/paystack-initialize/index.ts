// POST { purpose: 'order' | 'ticket' | 'dues', id, method?: 'card' | 'transfer' | 'ussd' } with the user's
// access token → { reference, accessCode, authorizationUrl, amountKobo }.
// Creates the payment row (amount from the database) and starts a Paystack transaction.

import { initializePayment } from '../_shared/charges.ts';
import { serveForUser } from '../_shared/serve.ts';

serveForUser('paystack-initialize', ({ user, body, db, paystack, log, cfg }) =>
  initializePayment(user, body, { db, paystack, log, callbackUrl: cfg.callbackUrl, emailDomain: cfg.emailDomain }),
);
