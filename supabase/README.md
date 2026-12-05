# Campus Hub backend (database)

The database for every feature in the app, written for **Supabase** (managed Postgres with
sign-in, storage and live updates). The same files run on a **self-hosted Supabase**, for example
on the university's own servers, if the ICTC decides student data must stay on campus.

Nothing here is live yet. No Supabase project, keys or Paystack account have been created. The Paystack
payment functions are built and tested but switched off (see [Payments](#payments-paystack)).

## What's in it

| File | What it covers |
| --- | --- |
| `migrations/…01_core.sql` | Campuses (one per chapter), faculties, departments, profiles, private details (phone), roles, student and staff records, drop spots |
| `migrations/…02_commerce.sql` | Stores, products, hours, orders, the pickup code, order history, runners and badges, payments, the escrow ledger, payout accounts, payouts |
| `migrations/…03_social.sql` | Communities, chats and messages (reactions, polls, stars), the feed, Trends (short videos), comments, stories, follows, blocks, reports |
| `migrations/…04_campus.sql` | Events and tickets, dues, the library, the student market, announcements, notifications, lecturer tools |
| `migrations/…05_security.sql` | Row-level security on every table, and the server actions for orders and money |
| `migrations/20261205100001_payments_gateway.sql` | Paystack: the webhook log, the refund queue, payout transfers, and the server-only actions the payment functions call |
| `functions/` | The Paystack edge functions (Deno): start and check charges, the webhook, refunds and payouts. See [Payments](#payments-paystack) |
| `seed.sql` | The RSU campus and its delivery spots |
| `tests/` | Runs everything on an in-memory Postgres and checks the rules (`npm run db:test`) |

## Rules the database enforces

These match `CLAUDE.md`; the phone can't get around them.

- **Prices come from the database.** `place_order()` reads each product's price, the delivery fee
  and the service fee itself. The phone only sends product ids and quantities.
- **One order is one store**, and only verified students and staff can order.
- **Money is held until the student confirms.** Paystack's webhook calls `record_payment()`, which
  puts the total in escrow. Nothing is paid out until the seal is confirmed.
- **Seals.** The store can't mark a delivery ready without a seal number. The runner must scan the
  same seal at pickup (`runner_pickup`), and the student at the door (`confirm_delivery`).
- **Payouts on confirmation.** `confirm_delivery` pays the store its sales less 6% commission, and
  the runner their badge share of the delivery fee (85%, 88% Gold, 90% Legend). Campus Hub keeps
  the rest. A store's own free-delivery promo comes out of the store's share.
- **A broken seal refunds every naira** (`refuse_delivery`), pays nobody, and files a report.
- **Food and drinks need a Trusted runner** or above.
- **Pickup codes** are readable only by the buyer, and never go into notifications.
- **Phone numbers** live in `profile_private`, readable only by the person themself and the team.
- **Announcements** reach only their audience (programme, levels, faculties, departments). The ICTC
  sends as the university or the ICTC; each union only as itself, to its own students.
- **Announcement channels**: only admins post. Groups can be set so that only admins send.
- **Withdrawals** need a verified payout account, and can't exceed what was released.

## Running the tests

```powershell
npm run db:test
```

This applies the migrations to PGlite (Postgres compiled to run inside Node), signs in as each
kind of user and checks the rules above. It needs no Docker, Supabase account or internet.

## Going live (later, once agreed with the ICTC)

1. Create a Supabase project (or self-host Supabase on the university's servers).
2. Apply the migrations: `npx supabase db push`, or paste each file into the SQL editor in order.
3. Create storage buckets: `avatars`, `posts`, `clips`, `listings` (public) and `library` (private,
   served through signed links).
4. Deploy the payment functions and connect Paystack: see [Payments](#payments-paystack). They use
   the **service role key**, which never ships in the app.
5. Connect the ICTC's student records to fill `student_records` and grant the `student` role.
6. Point the app at the project (URL and the public anon key) and replace the in-app stores with
   database calls, screen by screen.

## Payments (Paystack)

Built and tested, switched off. The app uses the simulated checkout until `EXPO_PUBLIC_PAYMENTS=paystack`,
and the edge functions do nothing until they're deployed with Paystack keys. No Paystack account,
keys or deploys exist yet; everything below runs in **test mode** first.

### How the money moves

1. **Paying.** The app creates the order on the server (`place_order`, which prices it) or books the
   tickets (`reserve_tickets`), then calls **`paystack-initialize`** with only `{ purpose, id }`. The
   function checks the order is the caller's, creates the payment row with the amount from the
   database (`start_payment` → `create_payment`), and starts a Paystack transaction (card, bank
   transfer and USSD; the method picked in the app opens first). The app opens Paystack: the popup
   (InlineJS, resumed with the access code) on the web, the in-app browser on phones.
2. **Confirming.** Paystack calls **`paystack-webhook`**. It checks the signature on the raw body, stores
   the event (`paystack_events`, without card tokens or emails), answers 200, then re-checks the charge
   with Verify Transaction and calls `charge_succeeded`, which calls `record_payment`: the order is
   placed and the money held in escrow. Meanwhile the app polls **`paystack-verify`**, which also asks
   Paystack directly if the webhook is late. Success is only ever what the server says.
3. **Odd charges are refunded, never kept.** A second charge for an order that's already paid, a charge
   for the wrong amount, or a charge for an order no longer waiting for payment goes to the refund queue.
4. **Refunds.** Whenever the database refunds a buyer (broken seal, a store declining, the team using
   `ops_refund_order`, a cancelled event's tickets), a trigger queues a Paystack refund in `refunds`.
   **`paystack-worker`** sends it to the Refund API with our own refund reference (so a retry can't refund
   twice), and `refund.*` webhooks move it to `processed`, which marks the payment refunded and zeroes the
   buyer's ledger balance. Refusals and `needs-attention` refunds wait for the team.
5. **Payouts.** A store owner or runner adds a bank account through **`payout-account`**: Paystack's
   Resolve Account Number confirms the name, a transfer recipient is created, and only its code and the
   last 4 digits are kept. **`payout-request`** ("Withdraw now") runs `request_payout` as the user (the
   database checks who and how much) and sends a Paystack Transfer at once; `paystack-worker` retries
   anything that didn't go, with the same transfer reference. `transfer.success` marks it paid;
   `transfer.failed` / `transfer.reversed` return the money to the balance. A changed account starts
   receiving payouts 24 hours later, so a stolen login can't redirect a balance.

| Function | Called by | Auth |
| --- | --- | --- |
| `paystack-initialize` | the app, to start a charge | user's access token |
| `paystack-verify` | the app, polling after Paystack closes | user's access token |
| `payout-account` | store owners and runners: list banks, confirm a name, save the account | user's access token |
| `payout-request` | "Withdraw now" | user's access token |
| `paystack-webhook` | Paystack | Paystack's signature (deploy with `--no-verify-jwt`) |
| `paystack-worker` | Supabase Cron, every minute | `x-worker-secret` header (deploy with `--no-verify-jwt`) |

Shared code lives in `functions/_shared/` (Paystack client, both signature schemes, PostgREST calls);
it uses only Web APIs, so the Node tests run it as-is.

### Tests

```powershell
npm run payments:test
npm run db:test
```

`payments:test` runs the functions' logic in Node with Paystack-shaped fixtures (`functions/tests/fixtures`):
valid, tampered, expired and rotated signatures, duplicate deliveries, wrong amounts, refunds and transfers,
a database outage, and the event log keeping no card tokens. `db:test` checks the new SQL on Postgres:
starting and confirming charges, the refund queue, payout states, the 24-hour wait, and who can see what.
With Deno installed, `deno check supabase/functions/*/index.ts` and `deno lint supabase/functions` also pass.

### What Paystack needs before going live

- **Test mode** needs only a Paystack account (sign up, verify the email). Test keys work at once.
- **Live mode** needs Paystack's compliance review of the business: registration documents (CAC), the
  directors' BVN and ID, a settlement bank account in the business's name, and a live site or app with
  terms, privacy and refund policies. Paystack's current list is on its dashboard under *Compliance*;
  an unregistered (starter) business gets lower limits and may not get Transfers.
- **Transfers** must be enabled for payouts, and *Confirm transfers before sending* (OTP) turned off under
  Transfer approvals, or every payout waits for someone to type an OTP. Transfers are paid from the Paystack
  balance, so keep settlements in the balance or top it up; a low balance makes payouts wait and retry,
  never fail.

### Test and live keys

| | Test | Live |
| --- | --- | --- |
| Secret key (`PAYSTACK_SECRET_KEY`, functions only) | `sk_test_…` | `sk_live_…`, **and** `PAYSTACK_LIVE=true` |
| Webhook URL (dashboard) | Test webhook URL | Live webhook URL |
| Signing secret (`PAYSTACK_WEBHOOK_SECRET`) | the test `whsec_…` | the live `whsec_…` |
| Money | none moves; test transfers always succeed | real |

The functions refuse a live key unless `PAYSTACK_LIVE=true` is also set, so a key pasted by mistake does
nothing. The app never sees a secret key: InlineJS is resumed with the server's access code, so not even
the public key is needed in the app.

### Webhook URL and IP allow-list

- URL: `https://<project-ref>.supabase.co/functions/v1/paystack-webhook` — set it in Paystack under
  *Settings → API Keys & Webhooks* (test and live separately).
- Signatures: until a signing secret exists, Paystack signs with the secret key (`x-paystack-signature`).
  Create a signing secret under *Developers → API configuration*, set `PAYSTACK_WEBHOOK_SECRET`, and events
  are checked with `Paystack-Signature` (timestamped, so old events can't be replayed). Once they all carry
  it, set `PAYSTACK_REQUIRE_SIGNING_SECRET=true`. While rotating, set both secrets, comma-separated.
- IPs: Paystack sends webhooks only from `52.31.139.75`, `52.49.173.169` and `52.214.14.220` (test and live).
  Set `PAYSTACK_ENFORCE_WEBHOOK_IPS=true` to refuse anything else (checks the first `X-Forwarded-For`
  address). The signature is the real check; the allow-list is extra.
- Bad signatures get 401 and a `webhook refused` log line with the reason and address.

### Secrets

Set with `npx supabase secrets set --env-file supabase/functions/.env` (copy `functions/.env.example`;
the `.env` file is git-ignored). `SUPABASE_URL`, `SUPABASE_ANON_KEY` and `SUPABASE_SERVICE_ROLE_KEY` are
provided by Supabase.

| Secret | What it's for |
| --- | --- |
| `PAYSTACK_SECRET_KEY` | Paystack API calls and the old-style webhook signature |
| `PAYSTACK_LIVE` | must be `true` for a live key |
| `PAYSTACK_WEBHOOK_SECRET` | `whsec_…` signing secret(s), comma-separated while rotating |
| `PAYSTACK_REQUIRE_SIGNING_SECRET` | refuse events signed only with the secret key |
| `PAYSTACK_ENFORCE_WEBHOOK_IPS` | refuse webhook calls from other addresses |
| `PAYSTACK_CALLBACK_URL` | where the phone's in-app browser returns (`campushub://pay/return`) |
| `PAYSTACK_EMAIL_DOMAIN` | payers who signed in by phone get `<user id>@<domain>` (Paystack requires an email) |
| `PAYMENTS_WORKER_SECRET` | the `x-worker-secret` Supabase Cron sends to `paystack-worker` |
| `PAYMENTS_ALLOWED_ORIGINS` | web origins allowed to call the functions (empty allows any) |

The app's public settings are in the root `.env.example`: `EXPO_PUBLIC_PAYMENTS`, `EXPO_PUBLIC_SUPABASE_URL`,
`EXPO_PUBLIC_SUPABASE_ANON_KEY`, `EXPO_PUBLIC_PAYSTACK_CALLBACK_URL`.

### Deploying (later, with the user's go-ahead)

```powershell
npx supabase link --project-ref <project-ref>
npx supabase db push
npx supabase secrets set --env-file supabase/functions/.env
npx supabase functions deploy paystack-initialize paystack-verify payout-account payout-request
npx supabase functions deploy paystack-webhook paystack-worker --no-verify-jwt
```

Then schedule the worker every minute (SQL editor; needs the `pg_cron` and `pg_net` extensions). Keep the
worker secret in Vault rather than in the job:

```sql
select vault.create_secret('<PAYMENTS_WORKER_SECRET>', 'payments_worker_secret');
select cron.schedule('paystack-worker', '* * * * *', $$
  select net.http_post(
    url := 'https://<project-ref>.supabase.co/functions/v1/paystack-worker',
    headers := jsonb_build_object('Content-Type', 'application/json',
      'x-worker-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'payments_worker_secret')),
    body := '{}'::jsonb)
$$);
```

### Before switching the app to `paystack`

The functions are ready; two pieces of the app aren't yet:

- **A real sign-in.** Payments need the user's Supabase access token. The sign-in code registers how to get
  it once: `setPaymentsAuth(() => session.access_token)` from `@/lib/payments` (and `setPaymentsAuth(null)`
  on sign-out).
- **The catalogue in the database.** `place_order` and `reserve_tickets` take database ids. The in-app sample
  data uses readable ids (`iya-basira`, ticket tier `t1`), so live checkout works once stores, products and
  events are served from Supabase (step 6 of Going live). The vendor payouts screen likewise needs the
  signed-in store's database id (marked `TODO(live)` in `app/business/payouts.tsx`).

Until then, dues and student-market payments say they aren't available online in live mode, rather than
pretending to charge.

### Test-mode checklist

1. Create the Paystack account; copy the **test** secret key. Turn off transfer OTP.
2. Fill `supabase/functions/.env` (test key, `PAYSTACK_LIVE=false`, a long random `PAYMENTS_WORKER_SECRET`,
   `PAYSTACK_EMAIL_DOMAIN`), set the secrets, deploy, schedule the worker.
3. Set the test webhook URL in Paystack.
4. Build the app with `EXPO_PUBLIC_PAYMENTS=paystack` and the Supabase URL and anon key; sign in.
5. Pay for an order with a card from Paystack's *Test Payments* page: the order shows as placed,
   `payments.status` is `success`, and `ledger_entries` holds the total in escrow.
6. Resend that event from the Paystack dashboard: `paystack_events.outcome` is `duplicate`, nothing changes.
7. Pay by test bank transfer and USSD too.
8. Have the store decline a paid order: a `refunds` row appears (`queued` → `pending` → `processed`) and the
   payment becomes `refunded`.
9. Add a payout account as a runner, deliver an order, withdraw: the payout goes `processing` → `paid`.
10. Post to the webhook with a wrong signature: 401 and a `webhook refused` log line.
11. Going live: business verified, live key with `PAYSTACK_LIVE=true`, live webhook URL and signing secret,
    `PAYSTACK_REQUIRE_SIGNING_SECRET=true`, `PAYSTACK_ENFORCE_WEBHOOK_IPS=true`, `PAYMENTS_ALLOWED_ORIGINS`
    set to the site's address, and one small real payment and refund end to end.

### Paying stores: transfers, not split payments

Paystack can pay stores in two ways. Campus Hub uses **Transfers**; the other option is **subaccounts with
split payments**.

| | Split payments (subaccounts) | Transfers (built) |
| --- | --- | --- |
| When the store is paid | Paystack splits each charge at payment time and settles the store's share to its bank on the settlement schedule | Campus Hub releases escrow when the student confirms the seal; the store withdraws |
| Escrow and seals | Don't fit: the split happens before the delivery, so a broken seal means clawing the store's share back | Fit exactly: nothing is paid until `confirm_delivery` |
| Runners | Unknown at payment time (and their share depends on their badge at completion) | Paid from the same release, by badge share |
| Refunds | Harder after a split (the share has already gone to the store) | The full charge is refunded from Campus Hub's side |
| Promos | A store's free-delivery promo has to be pre-computed into the split | Comes out of the store's share at release, as now |
| Money held by Campus Hub | Little | Customer money sits in Campus Hub's Paystack balance until release; check this with Paystack and a lawyer (marketplace / CBN rules) |
| Cost and setup | One subaccount per store (bank account checked by Paystack); no transfer fee | A small Paystack fee per transfer; the balance must be funded; OTP off |

Transfers are the only option that keeps the seal-and-escrow promise to students, and they cover runners
too. Split payments could make sense later for big stores that want daily automatic settlement, but only if
they give up escrow — which is the product.

### Not built yet

- The PIN and BVN check before changing a payout account (the schema notes it). The 24-hour wait is the
  current protection.
- Partial refunds (every refund is the full charge) and refunds after release (support handles those by hand).
- Paystack for dues and the student market (`create_payment` supports orders and tickets only).
