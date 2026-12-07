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
| `migrations/20261205000001_records.sql` | The university's student records (`records_roster`), imports, student claims, matching, the ICTC's verification queue and decisions |
| `migrations/20261205000002_access.sql` | `my_access()`: after sign-in, the account's roles, stores and verification status in one call |
| `functions/records-sync/` | Server function that imports the ICTC's records (nightly CSV, pushed rows, or a pull from their API) |
| `functions/auth-send-sms/` | Supabase Auth's Send SMS hook: delivers sign-in codes through Termii |
| `functions/_shared/records.ts` | The student records contract (fields, CSV format, accepted spellings) |
| `migrations/20261205100001_payments_gateway.sql` | Paystack: the webhook log, the refund queue, payout transfers, and the server-only actions the payment functions call |
| `functions/` | The Paystack edge functions (Deno): start and check charges, the webhook, refunds and payouts. See [Payments](#payments-paystack) |
| `migrations/…05200001_hq_role.sql` | The `hq` role for CaChi HQ, the company console above every campus |
| `migrations/…05200002_hq_console.sql` | Campus lifecycle (draft, pilot, live, paused), feature flags per campus, versioned platform settings (fees, commission, runner shares), console access and suspensions, and an append-only audit log of every HQ change. Only HQ writes them |
| `migrations/20261206300001_notifications.sql` | Notifications: phones registered for pushes (per portal), the delivery queue that triggers fill (order steps, tickets and events, announcements to their audience), alert settings per category, and the inbox actions. See [Notifications](#notifications) |
| `functions/notify-dispatch/` | Sends the queue through Expo Push every minute, with a Termii SMS fallback for critical order steps. See [Notifications](#notifications) |
| `migrations/20261206200001_media_storage.sql` | Storage buckets and who may upload or read each file: profile and product photos (public), feed, market, library and ID-card files (private). See [Media and storage](#media-and-storage) |
| `migrations/20261206200002_clip_uploads.sql` | Trends uploads through a video provider (Mux or Cloudflare Stream): each upload from address to published clip |
| `functions/video-upload-url/`, `functions/video-webhook/` | One-time upload addresses for Trends videos, and the provider's events that publish them |
| `migrations/20261207200001_feed.sql` | The feed and Trends: saves, hides, mutes, clip views, hashtags and their trending score, mentions, the review queue, ranked snapshots, batched social alerts, tunable settings (`feed_settings`), and row-level security that keeps it to your campus and hides blocked people both ways. See [Feed and Trends](#feed-and-trends) |
| `migrations/20261207200002_feed_actions.sql` | Every feed action (post, like, vote, comment, follow, story, report, Trends taps) as a server function with rate limits, the cards' JSON, social alerts and moderation |
| `migrations/20261207200003_feed_ranking.sql` | For you (`feed_for`), the simple orders (`feed_list`: latest, following, spaces, hashtag, saved, trending) and Trends (`trends_for`), with cursor pages |
| `migrations/20261207400001_library.sql` | The library on live data: filing by course, review (submitted → approved or declined), library reps, full-text search, saves, downloads counted once per person, copyright reports and takedowns. See [Library and AI study help](#library-and-ai-study-help) |
| `migrations/20261207400002_study_ai.sql`, `functions/study-ai/` | AI study help: summaries, flashcards and quizzes from approved documents through the Claude API, cached per document, with a daily limit per person |
| `migrations/20261206100001_catalogue.sql` | The Market's departments and shelves, the storefront fields the app shows, which store columns members may change, products kept in their own store's sections, opening hours enforced for ASAP orders, tickets sold per tier. See [Catalogue data](#catalogue-data) |
| `migrations/20261207300001_events_engine.sql` | Events run by organisers: drafts, review, ticket tiers with sale windows, unpaid holds that expire, signed door passes, check-in that is safe to repeat, transfers and claim links, cancelling with refunds. See [Events and tickets](#events-and-tickets) |
| `migrations/20261207300002_events_payments.sql` | Paying dues through Paystack (a `dues` payment), and ticket payments that respect holds |
| `functions/ticket-pass/` | Signs each ticket's QR pass with its event's key, and hands door phones the public key |
| `migrations/20261207100001`–`05_chat_*.sql` | Chats: roles, the rules every message passes, read state, edits and deletes, reactions, pins; direct chats, message requests, groups, communities, blocks and reports; spaces filled from the student records; alerts and live channels; chat files. See [Chat](#chat) |
| `seed.sql` | The RSU campus, its student email domain and its delivery spots |
| `seeds/` | Generated from `src/data` by `npm run seed:build`: `campus.sql` (departments, shelves, drop spots; safe everywhere) and `sample-catalogue.sql` (the sample stores and events; staging and tests only) |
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
- **Opening hours hold.** An ASAP order outside the store's hours is refused (`store_closed`); pre-orders
  aren't. Store members change only their storefront (not the store's name, rating or verification).
- **Pickup codes** are readable only by the buyer, and never go into notifications.
- **Phone numbers** live in `profile_private`, readable only by the person themself and the team.
- **Announcements** reach only their audience (programme, levels, faculties, departments). The ICTC
  sends as the university or the ICTC; each union only as itself, to its own students.
- **Announcement channels**: only admins post. Groups can be set so that only admins send.
- **Withdrawals** need a verified payout account, and can't exceed what was released.
- **Verified students come from the records.** Only a match with the ICTC's records (or an ICTC
  decision) grants the `student` role. Students never see the records, and a claim's reason never
  repeats another student's details. A student whose record says graduated, withdrawn or suspended
  loses the role at the next import.
- **The feed** is written only through its functions (`create_post`, `set_post_like`, `vote_post_poll`, …), never
  by direct inserts: one vote per poll, one level of replies, rate limits on posting, likes, comments, follows,
  reports and stories, and only your own photo uploads in a post or story. People see only their own campus;
  someone who blocked you, or whom you blocked, disappears from both sides (posts, clips, comments, stories,
  suggestions), and blocking ends follows. Reported content waits hidden for the campus team (see
  [Feed and Trends](#feed-and-trends)). Stories end after 24 hours.
- **CaChi HQ** alone switches feature flags, publishes platform settings (a new version each time, never an edit), moves a campus between draft, pilot, live and paused (pausing needs a reason and stops orders), grants console access and suspends accounts. A campus reads only its own flags; guests get on/off without HQ's notes (`campus_flags`). Every change lands in `admin_audit_log`, which nobody can edit or delete, and HQ can't remove the last HQ admin. Pricing still uses its fixed functions until it's switched to read `platform_settings`.

## Running the tests

```powershell
npm run db:test
```

This applies the migrations to PGlite (Postgres compiled to run inside Node), signs in as each
kind of user and checks the rules above, then runs the records-sync function end to end on the
sample CSV. It needs no Docker, Supabase account or internet (Node 22.18 or newer).

```powershell
npm test
```

Unit tests for sign-in (mock and live, against a fake Supabase client), the records contract, the
webhook signatures, the media service (uploads, signed links, Trends videos), the library client and
offline downloads, the chat client (offline queue, sample chats, API) and the server functions.
`npm run functions:check` type-checks the functions.

## How sign-in works

The app runs in **mock mode** until it is given a Supabase URL and anon key (`.env.example`). Mock
mode is the prototype exactly: any Nigerian number, any 6 digits except `000000` (test number
803 123 4567, code 246810), sample data everywhere. The code lives in `src/lib/backend/`:

| File | What it does |
| --- | --- |
| `portals.ts` | **The portal → role table.** One entry per portal: its home and which roles (or a store membership) open it. Add a portal with one entry. |
| `config.ts` | Reads `EXPO_PUBLIC_*` and decides mock or live |
| `mock-auth.ts` / `live-auth.ts` | The two implementations of one `AuthService` (`types.ts`) |
| `client.ts` | One Supabase client **per portal**, each with its own stored sign-in, so portals stay independent as they are today |
| `index.ts` | `auth` (mock or live) and `database(portal)` for live data |

In live mode: the phone code comes from Supabase Auth; after it, `my_access()` returns the account's
roles on its campus, and the portal opens only if the table allows it. Log-ins never create
accounts; only student sign-up does. Stored sign-ins are checked with the server at launch (the
splash screen waits), tokens refresh by themselves, and a sign-in whose role was removed ends.

| Portal | Opens with |
| --- | --- |
| student | role `student`, or a claim still being checked (unverified: can't order until matched) |
| staff | role `staff` |
| vendor | a row in `vendor_members` |
| runner | role `runner` |
| ictc | role `ictc` |
| sug | role `sug_ug` or `sug_pg` |
| ops | role `ops` |

## Catalogue data

Stores, products, menus, opening hours and events come from the database in live mode. Mock mode keeps
showing the sample data in `src/data`, exactly as the prototype did.

**Seeds.** `npm run seed:build` turns the sample data into:

| File | What | Run it on |
| --- | --- | --- |
| `seeds/campus.sql` | The Market's departments and shelves, and the delivery spots | Every project, production included (after `seed.sql`) |
| `seeds/sample-catalogue.sql` | The sample stores, products, hours, events and ticket tiers | Staging, demos and tests only. Never production: real stores join through the vendor portal |
| `src/lib/catalogue/ids.generated.ts` | The sample rows' database ids, for the app | (generated) |

The ids are the UUID v5 of `rsu/<kind>/<sample id>` in a fixed namespace, so they are the same on every
project and every run. The app keeps the sample ids (`iya-basira`, `ib-jollof`) for those rows, and
`src/lib/catalogue/ids` maps them to and from the database's (`dbVendorId`, `appProductId`, …). A row created
live (a new store or product) uses its uuid in the app as well. Running `sample-catalogue.sql` again never
overwrites an edit: it only puts back deleted sample rows and moves each sample event to its next weekly date.
`npm test` fails when the generated files fall behind `src/data`.

**Who can change what** (row-level security). Everyone reads the catalogue. Owners and managers edit the
storefront: the "taking orders" switch, busy mode, hours and sections. Owners, managers and kitchen staff edit
products: prices, discounts, stock, sold out, photos, new items. Any member moves orders on and confirms pickups. The
vendor dashboard shows a change at once; if the database refuses it, the change is put back with a message.

**In the app** (`src/lib/catalogue`, read through `hooks/use-catalogue`, `useMarketProducts` and `useStoreMenu`):

- Live, the catalogue loads at launch and refreshes every minute and whenever the app comes back to the front.
- Product photos: the dashboard saves an upload's reference (`products/<campus>/<owner>/<file>`, as
  `media.upload` returns it) on the product, newest first, and never a web address. A picture that isn't an
  upload stays on that device. The uploads themselves come with the media and storage work.
- Orders and tickets go live together with payments (`EXPO_PUBLIC_PAYMENTS=paystack`). Checkout sends
  `place_order` the database ids and opens the server's order. The orders list and order screen read the
  buyer's orders (student or staff account) every 20 seconds, and the student confirms or refuses at the door
  with `confirm_delivery` / `refuse_delivery`. The vendor dashboard reads its store's orders every 15 seconds and
  moves them on with `vendor_update_order` (`placed → accepted → preparing → ready`; a delivery is sealed when
  it's ready) and `collect_pickup`. Tickets come from `reserve_tickets`.
- Not live yet: the runner app (taking a job, scanning the seal at pickup, arriving), so a live delivery waits at
  "ready" until a runner calls `runner_accept` and `runner_pickup`; choosing a runner from live offers; order
  notes; sending a ticket to a friend; live updates instead of polling. Staff with a personal office spot
  (`office-cs` in the sample data) need it added as a drop spot before they can order to it.

`npm run db:test` checks the seed and these rules with test users `…0050` to `…0055`; `npm test` checks the id
mapping and that seeded rows map back to the sample data.

## Going live (later, once agreed with the ICTC)

Everything below is configuration: no code changes. Do it on a **staging** project first.

### 1. The project and the database

1. Create a Supabase project, or self-host Supabase on the university's servers.
2. Apply the migrations and the seed:
   ```powershell
   npx supabase link --project-ref <project-ref>
   npx supabase db push
   ```
   then run `seed.sql` and `seeds/campus.sql` in the SQL editor (on staging, also `seeds/sample-catalogue.sql`;
   never on production). **Confirm the student email domain** it sets
   (`student.rsu.edu.ng`) with the ICTC, and keep `src/data/campus.ts` → `studentEmailDomain` the same.
3. Storage buckets come with the migrations (`avatars` and `products` public; `posts`, `listings`,
   `library`, `id-cards` and `records-imports` private). Decide on image transformations and the
   video provider: see [Media and storage](#media-and-storage).
4. Payments (Paystack): deploy the payment functions and connect Paystack, see [Payments](#payments-paystack).
5. Notifications: deploy `notify-dispatch`, schedule it and set up Expo push, see [Notifications](#notifications).

### 2. Point the app at it

Copy `.env.example` to `.env.local`, fill in `EXPO_PUBLIC_SUPABASE_URL` and
`EXPO_PUBLIC_SUPABASE_ANON_KEY`, and restart `npm run dev`. For app builds, set the same
`EXPO_PUBLIC_*` values as EAS environment variables. Only the public anon key goes in the app.

What changes in live mode: real codes by SMS; the prototype hints ("tap to fill 246810") disappear;
phones start at sign-up instead of signed in; the vendor and runner apps on phones ask for a log-in;
the ICTC console's Students section shows the real queue. The rest of the app still shows sample
data until each screen is moved to the database.

The first accounts with roles are made by hand. Each person signs in once (or is invited from
Authentication → Users), then in the SQL editor:

```sql
-- Supabase stores phone numbers without the plus.
insert into user_roles (user_id, campus_id, role)
select id, 'rsu', 'ictc' from auth.users where phone = '2348031234567';   -- or 'ops', 'staff', 'runner', 'sug_ug', 'sug_pg'
```

### 3. Phone sign-in, with Termii delivering the codes

Supabase makes the 6-digit code; the `auth-send-sms` hook sends it through Termii (Nigerian DND
route, so lines with Do-Not-Disturb still get it).

1. Termii: create the account, get the API key, and have a sender ID approved (e.g. `CampusHub`).
2. Deploy the hook:
   ```powershell
   npx supabase functions deploy auth-send-sms --no-verify-jwt
   ```
3. Dashboard → Authentication → Providers → **Phone**: enable phone sign-in. Set the OTP to expire
   after 600 seconds (the text says 10 minutes).
4. Dashboard → Authentication → **Hooks** → Send SMS → HTTPS, URL
   `https://<project-ref>.supabase.co/functions/v1/auth-send-sms`, and generate a secret
   (`v1,whsec_…`).
5. Secrets:
   ```powershell
   npx supabase secrets set SEND_SMS_HOOK_SECRET="v1,whsec_…" TERMII_API_KEY=… TERMII_SENDER_ID=CampusHub
   ```
   Optional: `TERMII_CHANNEL` (`dnd` default, `generic`, `whatsapp`) and `TERMII_BASE_URL` (the base
   URL on your Termii dashboard, default `https://api.ng.termii.com`).
6. **Test number** (staging only, never production): Providers → Phone → test phone numbers, add
   `2348031234567` with OTP `246810`. This is the prototype's demo number and code.

Not yet: the app's "send by WhatsApp" and "call me" choices. Supabase doesn't pass the choice to
the hook, so live mode hides them and sends every code by SMS.

### 4. School email links (sign-up)

A student who signs up with their school email adds it to their account; Supabase emails a one-time
confirmation link ("Resend link" asks for another). "I've tapped the link" checks with the server.

1. Authentication → URL Configuration: Site URL = the web address. Redirect URLs: add
   `https://<web address>/onboarding/school`, `https://<web address>/auth/callback` and
   `campushub://**` (phones).
2. Authentication → Emails: set up custom SMTP (Supabase's built-in sender is for testing only), and
   word the **Change email address** template for students ("Confirm your school email for Campus Hub").
3. `campuses.email_domain` must be the student domain: other addresses are refused.

### 5. Student records from the ICTC

The contract is in `functions/_shared/records.ts`: matric number, first name, surname, other names,
level, programme, faculty, department, status (active, deferred, suspended, withdrawn, graduated) and
optionally the school email. `functions/records-sync/sample.csv` is an example export. Common header
spellings ("Matric No", "Surname", "Dept") and values ("UG", "PG", "300") are understood; bad lines
are reported with their line number and skipped.

1. Deploy and give it a secret (keep the secret for the ICTC's script and the schedule):
   ```powershell
   npx supabase functions deploy records-sync --no-verify-jwt
   npx supabase secrets set RECORDS_SYNC_SECRET=<long random string> DEFAULT_CAMPUS=rsu
   ```
   For an API pull instead of files, also set `RECORDS_API_URL` and `RECORDS_API_TOKEN` (JSON list
   of students, or CSV).
2. Pick how the records arrive:
   - **The ICTC pushes the nightly CSV** (simplest for them):
     ```powershell
     curl.exe -X POST "https://<project-ref>.supabase.co/functions/v1/records-sync?campus=rsu" -H "x-records-sync-secret: <secret>" -H "content-type: text/csv" --data-binary "@students.csv"
     ```
   - **The ICTC drops the CSV in storage** (`records-imports/rsu/2026-12-05.csv`) and the nightly
     schedule picks up the newest file.
   - **Campus Hub pulls from the ICTC's API** on the schedule.
3. Schedule the nightly run (pg_cron and pg_net, with the URL and secret in Vault):
   ```sql
   select vault.create_secret('https://<project-ref>.supabase.co', 'project_url');
   select vault.create_secret('<records sync secret>', 'records_sync_secret');
   select cron.schedule('records-sync-nightly', '0 2 * * *', $$
     select net.http_post(
       url := (select decrypted_secret from vault.decrypted_secrets where name = 'project_url') || '/functions/v1/records-sync',
       headers := jsonb_build_object('content-type', 'application/json',
         'x-records-sync-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'records_sync_secret')),
       body := '{"campus": "rsu", "pull": "auto"}'::jsonb
     );
   $$);
   ```
   (02:00 UTC is 03:00 in Port Harcourt. `auto` pulls from the API if `RECORDS_API_URL` is set,
   otherwise the newest file in storage.)

What happens on each import: faculties and departments are created from the records; students
already on Campus Hub follow their record (new level, department; the `student` role is removed
when the record says they left and comes back if they return); and every student waiting in the
verification queue is checked again. Each run is kept in `records_sync_runs`, which the ICTC
console shows.

**Matching.** A matric number matches when the record is active and the name agrees (surname plus
first name or one of the other names; surname-first records work too). A school email matches the
record holding that address once the student has tapped the link. Anything else, or a matric number
already linked to another account, waits for the ICTC to approve or reject in the console. To make
every matric sign-up wait for a person (checking the ID card photo), set
`update campuses set matric_auto_verify = false where id = 'rsu';`.

### 6. University single sign-on (when the ICTC chooses it)

- **SAML 2.0** (Supabase Pro plan):
  `npx supabase sso add --type saml --metadata-url "<ICTC metadata URL>" --domains rsu.edu.ng`,
  then in `.env.local`: `EXPO_PUBLIC_SSO_KIND=saml` and `EXPO_PUBLIC_SSO_DOMAIN=rsu.edu.ng`.
- **OpenID Connect**: enable the provider in Authentication → Providers (e.g. Azure for Microsoft 365
  school accounts, Keycloak, or Google for Google Workspace), then `EXPO_PUBLIC_SSO_KIND=oidc` and
  `EXPO_PUBLIC_SSO_OIDC_PROVIDER=azure`.

The log-in page then shows "Sign in with your university account" on the student and staff portals
(`EXPO_PUBLIC_SSO_LABEL`, `EXPO_PUBLIC_SSO_PORTALS` change that). The university sends people back
to `/auth/callback`; a new student's school email from the university becomes their claim and is
matched against the records like any other.

### 7. Before switching on

`npm run db:test`, `npm test`, `npm run payments:test`, `npm run functions:check`, `npx tsc --noEmit` and
`npm run lint` all pass. Try every portal's log-in on staging with the test number, import `sample.csv`, approve and
reject a student in the ICTC console, then move to production with the test number removed.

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
- **The catalogue in the database.** Built: run `seeds/campus.sql` (and `seeds/sample-catalogue.sql` on
  staging), see [Catalogue data](#catalogue-data). Checkout and tickets send the database's ids, and the vendor
  payouts screen uses the signed-in store's id.

Until then, student-market payments say they aren't available online in live mode, rather than pretending
to charge. Dues are paid through Paystack (see [Events and tickets](#events-and-tickets)).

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
- Paystack for the student market (`create_payment` supports orders, tickets and dues).

## Notifications

Built and tested, switched off. Mock mode keeps the prototype's inbox exactly as it is. In live mode the
inbox is the database, and pushes start once `notify-dispatch` is deployed and scheduled. No Expo, Firebase,
Apple or Termii setup has been done for it yet (see [What to set up](#what-to-set-up)).

### How it works

1. **Inbox first.** Every notification is a row in `notifications`, the in-app inbox. A trigger queues one
   push for each new row (`notification_outbox`), so anything that calls `notify()` or `notify_user()` also
   reaches the phone. Alert settings only silence pushes: everything still lands in the inbox.
2. **What creates them.** The order actions already tell the store about a paid order and the buyer about
   each step; triggers add a runner taking the delivery, a new job for the runners online and a bag refused
   at the door. Tickets: booked, passed on and refunded; a new time or venue reaches every holder, and a
   reminder goes out 2 hours before. Announcements reach exactly their audience (the rule students read them
   by; a test checks the two agree), in batches, so a whole-school notice doesn't hold up the sender.
3. **Phones.** The app registers the phone for each portal signed in (`register_push_device`), once the
   person allows notifications. Students are asked at a sensible moment (after ordering, or in the inbox),
   never at first launch; a deliberate sign-in to the store or runner app asks at once. Signing out of a
   portal forgets the phone for it. Tapping a push opens its screen in the right account and marks it read.
   The web gets the inbox only.
4. **Sending.** Supabase Cron calls `notify-dispatch` every minute. It claims queued pushes (two runs never
   take the same one), sends them to the Expo Push API 100 at a time, and records which phones have each
   one, so a retry only goes to the phones that didn't. Failures back off (a minute, doubling, at most an
   hour; 6 tries). Receipts are read after 15 minutes, and a phone Expo no longer knows is forgotten.
5. **Priorities.** *Critical* is an order step the buyer must act on now: the runner is on the way, or a
   pickup order is ready. It ignores quiet hours and, if the push reaches none of their phones, goes by SMS
   through Termii (at most 5 texts a day each). *Urgent* (urgent announcements, new runner jobs, an event
   changed less than a day before) ignores quiet hours. Everything else follows the person's settings, and
   quiet hours (off by default; 11 PM to 6 AM on the campus clock) deliver it without a sound.
6. **Stale pushes aren't sent.** A runner job is dropped after 30 minutes, an order step after 3 hours, an
   event alert after 12, a chat after a day, anything else after 3 days; so is a push already read in the app.
7. **Never a code.** Pickup codes, ticket codes and seal numbers never go into a notification, a push or a
   text: they show on lock screens. `prepare_notification` removes them from every notification about an
   order or a ticket, and the function's payload builders hide anything that still looks like one. A test
   fails if any builder lets one through.

| Function | Called by | Auth |
| --- | --- | --- |
| `notify-dispatch` | Supabase Cron, every minute | `x-worker-secret` header (deploy with `--no-verify-jwt`) |

In the app, `src/lib/notify/` holds the calls (`api.ts`, made as each portal's own account; `lib/backend`
hands it the token through `setNotifyAuth`), the sync that keeps the inbox current and the phone registered
(`sync.ts`), and expo-notifications (`push.native.ts`, loaded only in live mode; `push.ts` is the web's
stand-in). `components/notify/push-prompt.tsx` is the in-app ask before the system prompt.

### Tests

```powershell
npm run db:test
npm test
npm run functions:check
```

`db:test` runs `tests/notify-checks.mjs`: phones and who can see them, every order step (and that no pickup
code, seal number or ticket code reaches a notification), announcements reaching exactly their audience,
tickets and reminders, settings, and the queue (claiming, retries, the SMS limit, receipts, housekeeping).
`npm test` runs `notify-dispatch` against fake Expo and Termii servers (rate limits, outages, dead phones, the
SMS fallback, the worker secret), the leak test over every payload builder, and the app's calls and inbox.

### Secrets

| Secret | What it's for |
| --- | --- |
| `NOTIFY_WORKER_SECRET` | the `x-worker-secret` Supabase Cron sends to `notify-dispatch`; without it the function answers 503 |
| `EXPO_ACCESS_TOKEN` | optional; required once *Enhanced push security* is on for the Expo project |
| `NOTIFY_SMS_FALLBACK` | `false` turns the SMS fallback off |
| `TERMII_API_KEY`, `TERMII_SENDER_ID` (`TERMII_CHANNEL`, `TERMII_BASE_URL`) | the same Termii settings as the sign-in codes ([step 3](#3-phone-sign-in-with-termii-delivering-the-codes)); without them, no texts |

### Deploying (later, with the user's go-ahead)

```powershell
npx supabase functions deploy notify-dispatch --no-verify-jwt
```

Then schedule it every minute, with the secret in Vault (as for `paystack-worker`):

```sql
select vault.create_secret('<NOTIFY_WORKER_SECRET>', 'notify_worker_secret');
select cron.schedule('notify-dispatch', '* * * * *', $$
  select net.http_post(
    url := 'https://<project-ref>.supabase.co/functions/v1/notify-dispatch',
    headers := jsonb_build_object('Content-Type', 'application/json',
      'x-worker-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'notify_worker_secret')),
    body := '{}'::jsonb,
    timeout_milliseconds := 55000)
$$);
```

A run stops taking new work after 40 seconds, so runs rarely overlap; when they do, they never send the
same push twice.

### What to set up

None of this has been created. Each item needs the user's own account:

1. **App ids and an EAS project.** `app.json` has no Android package or iOS bundle identifier yet; choose
   them (they can't change after release). `npx eas-cli@latest init` then links the app to an Expo project
   and writes `extra.eas.projectId`, which the push token needs. Without it the app skips push
   registration and shows only the inbox.
2. **Android: Firebase Cloud Messaging.** A Firebase project with the Android app, its `google-services.json`
   (`android.googleServicesFile` in `app.json`), and an FCM V1 service-account key uploaded to EAS
   (`npx eas-cli@latest credentials` → Android → FCM V1).
3. **iOS: an APNs key.** Needs a paid Apple Developer account. `npx eas-cli@latest credentials` → iOS creates
   or uploads the push key.
4. **A development build** to try pushes: Expo Go on Android can't receive them, and the web shows the inbox
   only.
5. **Optional: an Expo access token**, with *Enhanced push security* turned on, as `EXPO_ACCESS_TOKEN`.
6. **Termii for the SMS fallback:** the sign-in codes' account and approved sender ID. Every text costs money;
   there are at most 5 a day per person, only for critical order steps and only when a push reached none
   of their phones. `NOTIFY_SMS_FALLBACK=false` keeps texts off.
7. **The Android notification icon:** a 96×96 white-on-transparent PNG of the small CaChi mark, set as the
   `expo-notifications` plugin's `icon` (with `color` CaChi blue). Android draws this icon from its shape
   alone, so the full-colour app icon would show as a plain square.

### Not built yet

- Chat alerts are built: see [Chat](#chat).
- A new portal also needs `is_notify_portal()` updated, in a new migration (a unit test fails until it is).

## Delivery dispatch

How a paid delivery finds a runner and reaches the door, live: offers and assignment, the seal scans,
the runner's live location and unpaid orders that stop holding stock. Database:
`migrations/20261207500001_order_expired.sql` and `migrations/20261207500002_dispatch.sql`. App:
`src/lib/dispatch` (plain HTTP to the functions below, token from `setDispatchAuth`), the runner app
(`components/runners/runner-live.tsx`) and the order screen. Mock mode doesn't use any of it.

### How it works

- **Offers open when the store accepts the order.** Who can take a job is decided in the database: a
  verified runner who is online, not paused, under their badge's job limit (`max_jobs`), Trusted or
  above for food and drinks, and not the buyer. `runner_board()` lists the jobs a runner could take
  (calling it is also the app's check-in).
- **"auto" orders** go to the first eligible runner who calls `runner_accept`. The order row is locked,
  so the first valid accept wins and a second gets `already_taken`. **"choose" orders** collect offers:
  `order_offers(order)` gives the student the offers and a countdown by the server's clock,
  `choose_runner` picks one, and `pick_runner_for_me` (or the window closing) picks the best one
  (favourite runners first, then badge and rating).
- **Seals.** The store's "Mark ready" stores the bag's seal number: `sealFor(order number)` by default, or
  the real sticker scanned at the counter with `EXPO_PUBLIC_SEALS=stickers` (`.env.example`). The runner
  scans it before leaving (`runner_scan_seal`); a mismatch leaves the bag at the store and tells the
  store, which puts on a new seal (`vendor_reseal`). At the door the student scans it (`door_scan`): a
  match is `delivered` and pays the store and the runner from escrow; the seal of another bag the same
  runner carries is `wrong_bag`; anything else is `mismatch`, and the app offers `refuse_delivery` (a full
  refund through the worker queue, no payout). The runner's code fallback, `runner_handover`, stops
  working after `handover_attempts` wrong codes.
- **Timers.** `dispatch_tick()` runs every 30 seconds (pg_cron, below). It expires unpaid orders past the
  hold, picks for students who didn't choose in time, takes back jobs not collected within
  `pickup_minutes` (they go to the next runner), re-offers open jobs every `reoffer_minutes` up to
  `max_reoffers`, tells the store and the campus team after `escalate_minutes` without a runner, and puts
  runners offline when their app has been silent for `idle_offline_minutes` (never while carrying a bag).
- **Broken seals pause the runner.** `pause_after_refusals` refused deliveries in 30 days pause them. The
  campus team reviews and calls `ops_resume_runner(runner, confirmed)`: a confirmed incident drops the
  badge to New.
- **No-shows.** After `no_show_wait_minutes` at the drop spot the runner can report a no-show; the student
  and the campus team are told. No money moves (the prototype paid the runner ₦150): the user's decision.
- **Live location.** While the bag is on its way, the runner's phone sends its position (whole metres on
  the campus map, about every 10 seconds or 15 m) on the private Realtime broadcast channel
  `delivery:<order id>`. Only that runner may send and only the buyer and the runner may listen
  (policies on `realtime.messages`, from `install_location_policies()`). Broadcasts aren't stored, so no
  location trail exists anywhere; the order screen turns the last position into "Arriving in ~N min".
  Location is asked for while the app is open only (`expo-location` in `app.json`); there's no background
  location.
- **Unpaid orders hold stock** for `campuses.order_hold_minutes` (30). After that the order can't be paid
  (`order_expired`) and `dispatch_tick` marks it `expired`; the student places it again. A payment that
  lands late anyway still goes through, and if the last item sold meanwhile the stock stops at zero and
  the store declines (a full refund). Ticket holds belong to the events engine.

### Settings (placeholders: the user's decision)

Per campus in `dispatch_settings` (a row is made for every campus), plus the hold on `campuses`:

| Setting | Default | What it does |
| --- | --- | --- |
| `choose_seconds` | 60 | "Let me choose": time from the first offer before the best one is picked |
| `pickup_minutes` | 20 | To collect a sealed bag before the job goes to another runner |
| `reoffer_minutes` / `max_reoffers` | 3 / 5 | Alerts again for a job nobody took |
| `escalate_minutes` | 10 | No runner yet: tell the store and the campus team |
| `handover_attempts` | 5 | Wrong codes before the code fallback stops working |
| `no_show_wait_minutes` | 10 | At the drop spot before a no-show can be reported |
| `idle_offline_minutes` | 180 | App silent this long: the runner goes offline |
| `pause_after_refusals` | 2 | Broken-seal refusals in 30 days before a pause (0 = never) |
| `max_jobs` | new 1, trusted 1, gold 2, legend 2 | Bags a runner may carry at once |
| `campuses.order_hold_minutes` | 30 | How long an unpaid order holds its stock |

Change them with SQL for now (`update dispatch_settings set … where campus_id = 'rsu'`); there's no HQ
screen for them yet.

### Tests

`npm run db:test` runs `supabase/tests/dispatch-checks.mjs`: who may take a job (badge, food and drinks),
job limits, two runners accepting at once, timeouts and re-offers, seals at the store and the door, a
broken seal ending in a refund with no payout, unpaid orders expiring, location policies and idle
runners. `npm test` covers the app side (`src/lib/dispatch/dispatch.test.ts`: the HTTP calls, rows,
arrival estimates, seal reading).

### Going live

1. Orders must be live (Supabase keys and `EXPO_PUBLIC_PAYMENTS=paystack`): dispatch follows `ordersLive`.
2. Turn on the pg_cron extension (Dashboard → Database → Extensions) and schedule the sweep:
   ```sql
   select cron.schedule('dispatch-tick', '30 seconds', $$select public.dispatch_tick()$$);
   ```
3. Realtime: in the project's Realtime settings turn off "Allow public access", so only the policies
   above decide who joins a delivery channel. If the migration ran before Realtime was set up, run
   `select public.install_location_policies();` once (it returns `true` when the policies are in place).
4. Confirm the settings above with the user, and switch on `EXPO_PUBLIC_SEALS=stickers` once the printed
   seal stickers exist.

### Not built yet

- Background location: the runner keeps the app open while walking.
- Settling a no-show (money), and campus-team screens for paused runners and escalations (the functions
  `ops_pause_runner` and `ops_resume_runner` exist; the ops portal still shows samples).
- An HQ screen for the dispatch settings.

## Media and storage

Photos, documents and ID cards go to Supabase Storage; Trends videos go to a video provider. Built and
tested, live only: in mock mode nothing is uploaded and a picked photo stays on the phone, as in the prototype.

### Buckets

Created by `migrations/20261206200001_media_storage.sql`; the app's copy of the limits is `src/lib/media/rules.ts`.

| Bucket | Holds | Served | Limit | Types | Who uploads | Who reads |
| --- | --- | --- | --- | --- | --- | --- |
| `avatars` | Profile photos | Public CDN | 2 MB | JPEG, PNG, WebP | The person, into their own folder | Anyone with the link |
| `products` | Store product photos | Public CDN | 5 MB | JPEG, PNG, WebP | The store's owner and managers, into the store's folder | Anyone with the link (guests browse the Market) |
| `posts` | Feed photos | Signed links, 1 hour | 5 MB | JPEG, PNG, WebP | Anyone signed in, into their own folder | Signed-in people on the same campus |
| `listings` | Student-market photos | Signed links, 1 hour | 5 MB | JPEG, PNG, WebP | Anyone signed in, into their own folder | Signed-in people on the same campus |
| `library` | Notes, past questions | Signed links, 10 minutes | 25 MB | PDF, Word, PowerPoint, images | Verified students and staff, into their own folder | The uploader; staff and the campus team while it's in review; the campus once it's live |
| `id-cards` | ID photos from matric sign-ups | Signed links, 5 minutes | 5 MB | JPEG, PNG, WebP | The student, into their own folder (before they're verified: that's what it's for) | The student; the ICTC and the campus team, for cards attached to a claim on their campus. Not CaChi HQ |
| `records-imports` | The ICTC's nightly CSV | Server only | 20 MB | CSV | The server (service role) | The server |

- **Paths** are `<campus>/<owner>/<random id>.<ext>`; the owner is the user, or the store for product
  photos. The rules read the campus and owner from the path, so nobody writes into someone else's folder
  or another campus. Suspended accounts can't upload.
- **What's stored in the tables** is the media ref, `<bucket>/<path>` (`profiles.avatar_url`,
  `posts.media`, `listings.photos`, `products.photos`). `library_docs.file_path` and
  `student_claims.id_card_path` keep the path inside their own bucket. A trigger refuses a claim or a
  library document that points at someone else's file, or at a file that isn't there.
- **Nothing is replaced in place** in `library` or `id-cards`: a new version is a new upload (and a new
  review). Owners can't remove a library file once it's live, or an ID card while its claim is in review.
- **Deleting** goes through the Storage API (Supabase refuses direct SQL deletes on its storage tables).
  The app removes a replaced profile photo or ID card itself.

### On the phone

- Photos are shrunk before they're sent (longest side 512 px for profile photos, 1,600 px for the rest,
  1,080 px for feed and market photos with Data Saver on) and saved as JPEG, which also drops the
  location data phones hide in photos. ID cards are never shrunk further: the ICTC must read them.
  Documents are sent as picked.
- Uploads show progress, retry three times when the connection drops, and use random names that are
  never reused, so photos can be cached for a year.
- Photos are fetched at the size they're shown (twice that for sharp screens; the size itself and lower
  quality with Data Saver), like the sample photos. Signed links are kept until five minutes before they
  expire, and the picture is cached under a stable key, so a renewed link doesn't download it again.
- `expo-image-manipulator` is new in this build: phone builds need rebuilding before live uploads work
  there. Mock mode and the web are unaffected.

### Image transformations (decide before going live)

Sizing photos on the fly uses Supabase's image transformations: **Pro plan and up**, $5 per 1,000
origin images a month with 100 included (list prices, December 2026). On the Free plan set
`EXPO_PUBLIC_MEDIA_TRANSFORMS=off` in the app's settings: photos are then fetched as uploaded, already
shrunk on the phone (a few hundred KB each). A self-hosted Supabase needs its imgproxy service for them.

### Trends videos: Mux or Cloudflare Stream (decide)

Videos never pass through our servers or Supabase Storage:

1. The app asks `video-upload-url` for an address. The database checks the person may post
   (`video_upload_start`: verified student or staff, not suspended, campus not paused, 10 uploads an hour).
2. The function asks the provider for a one-time direct-upload address with the server's secret key;
   the phone sends the file straight there.
3. The provider prepares the video. `video-webhook` hears about it (signed events), asks the provider for
   the MP4 addresses and publishes the clip (`video_upload_ready`, once however often it's called). The
   author's app also checks the status for a few minutes and says when the clip is live for everyone.

The app plays MP4s (a light one for Data Saver and a sharper one): expo-video plays MP4 on phones and in
every browser, while HLS streams would need a player library on the web.

Turn it on with `VIDEO_PROVIDER` and the provider's keys in the functions' secrets, and
`EXPO_PUBLIC_VIDEO=stream` in the app. Until then a recorded clip plays from the phone that made it.

| | Mux (recommended) | Cloudflare Stream |
| --- | --- | --- |
| Pricing model | Pay per minute. Basic quality: encoding free; storage $0.0024 per minute a month up to 720p, $0.003 at 1080p (most phone videos); delivery $0.0008 per minute (720p) after 100,000 free minutes a month. The 720p MP4 costs $0.008 per minute to prepare and $0.0006 per minute a month to keep; the estimate below counts the 360p one at the same price | Prepaid: $5 per 1,000 minutes stored a month, $1 per 1,000 minutes delivered. Encoding free; MP4 downloads count as delivery |
| Free to try | Free plan: 10 videos, enough to test. Adding a card gives a $20 monthly credit | No free tier |
| Data Saver | Two MP4s: 360p (about 1 MB for 15 seconds) and 720p | One MP4 per video: Data Saver gets the same file |
| Events | Signed, retried for 24 hours; set up per environment | Signed, one webhook per account; no event when the MP4 is ready (the webhook waits up to 20 seconds, then the author's status check publishes it) |
| Limits set by Campus Hub | Clips over `VIDEO_MAX_SECONDS` are refused after upload (and deleted at Mux) | `VIDEO_MAX_SECONDS` is set on each upload address; up to 200 MB per upload |

A rough month, from the list prices above (December 2026; check the pricing pages before deciding):
students upload 1,000 minutes (about 2,000 clips of 30 seconds) and watch 25,000 minutes.

- **Mux:** up to about $16 to prepare the MP4s, $4.20 to keep that month's videos at 1080p with their MP4s
  (growing by about $4.20 for each month's worth kept), delivery free while under 100,000 minutes. **About
  $20 in the first month**, about $65 a month after a year.
- **Cloudflare Stream:** $5 storage (growing by $5 for each month's worth kept) and $25 delivery. **About
  $30 in the first month**, about $85 a month after a year.

Mux is cheaper at campus scale because of its free delivery minutes, gives Data Saver a real light file,
and has a free plan to try it with. Cloudflare's prepaid bill is simpler to predict.

**What to sign up for (the user's decision; nothing has been created):**

- **Mux:** an account at mux.com and an environment (one for staging, one for production). An access
  token with Mux Video read and write (Settings → Access tokens; the secret is shown once). A webhook in
  that environment pointing at `https://<project>.supabase.co/functions/v1/video-webhook`, whose signing
  secret goes in `MUX_WEBHOOK_SECRET`. A card on file before production (the free plan stops at 10 videos).
- **Cloudflare Stream:** a Cloudflare account with Stream storage bought, the account id, an API token
  with Stream Edit, and the customer code from the Stream page. The webhook is set with
  `PUT https://api.cloudflare.com/client/v4/accounts/<account id>/stream/webhook` and
  `{"notificationUrl": "https://<project>.supabase.co/functions/v1/video-webhook"}`; the answer's
  `secret` goes in `CLOUDFLARE_STREAM_WEBHOOK_SECRET`.

**Secrets** (in `supabase/functions/.env`, never in the app; see `supabase/functions/.env.example`):

| Secret | |
| --- | --- |
| `VIDEO_PROVIDER` | `mux` or `cloudflare`. Unset: `video-upload-url` answers `video_not_configured` |
| `MUX_TOKEN_ID`, `MUX_TOKEN_SECRET` | The access token |
| `MUX_WEBHOOK_SECRET` | The webhook signing secret (two, comma-separated, while rotating) |
| `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_STREAM_TOKEN`, `CLOUDFLARE_STREAM_CUSTOMER_CODE` | The account, the API token and the customer code |
| `CLOUDFLARE_STREAM_WEBHOOK_SECRET` | The webhook secret |
| `VIDEO_MAX_SECONDS` | Longest clip accepted (default 60; the app records up to 30) |
| `VIDEO_ALLOWED_ORIGINS` | Web origins that may upload from a browser, comma-separated (empty: any) |
| `VIDEO_WEBHOOK_WAIT_SECONDS` | Cloudflare only: how long the webhook waits for the MP4 (default 20) |

Deploying, later and with the user's go-ahead:

```powershell
npx supabase secrets set --env-file supabase/functions/.env
npx supabase functions deploy video-upload-url
npx supabase functions deploy video-webhook --no-verify-jwt
```

### Not built yet

- Scanned notes don't become a PDF yet: the scanner counts pages, and scans aren't uploaded in live mode.
- Videos attached to feed posts stay on the phone; only Trends clips go to the video provider.
- The rows for posts, listings and products are the catalogue's job: media uploads the files and hands
  back refs for them.
- Cleaning up files nobody points at (a listing photo uploaded for a listing never created), and a
  scheduled status check for video uploads left processing.
- Automatic checks on uploaded images; reports and moderation work as for other content.

## Events and tickets

Built and tested, switched off with the rest of live mode. Mock mode keeps the prototype's events, tickets
and dues exactly as they are. In live mode the app goes through `src/lib/tickets` for organising, the door,
passes, transfers and dues.

### Who runs events

`can_host_event` in `20261207300001_events_engine.sql` is the one place that says who may host. **It is a
proposal to confirm with the university and the unions**, and changing it takes one migration:

| Host | Who may create its events |
| --- | --- |
| `sug-ug`, `sug-pg` | the undergraduate or postgraduate union (roles `sug_ug`, `sug_pg`), in the SUG portal |
| `staff` | any verified member of staff, from the staff portal |
| `community` | an admin of an Official (department, faculty) or Organization (club, association) community. Interest groups can't sell tickets |
| `campus` | the Campus Hub campus team (role `ops`) |

An event is managed (edited, tiers changed, sales seen, cancelled) by its creator, the owners and managers
in `event_organisers`, anyone in the union's portal for a union's event, the community's admins, and the
campus team. Door staff (organiser role `door`) can only download the ticket list and check people in. There
is no screen yet to add co-organisers or door staff: `add_event_organiser` does it.

New events start as **drafts**. Publishing puts them on sale, or into **review** when the campus has
`events_need_review` switched on; the campus team then approves or sends them back with a note
(`review_event`; no screen yet). Ticket tiers are free or ₦100 to ₦1,000,000, with an optional number of
seats, an optional sales window and at most 10 tickets per booking.

In the app: the SUG portal's Events section and the staff home list the events someone runs;
`/organise/new` creates one, `/organise/<id>` is its dashboard (tiers, sales, publish, edit, cancel) and
`/door/<id>` is the door.

### Booking, holds and the minute job

`reserve_tickets` locks the event's row while it counts, so two people can't both get the last seats. An
unpaid booking holds its seats for `campuses.ticket_hold_minutes` (**20 by default, a placeholder for the
campus to choose**, 5 to 120); starting the payment extends it. Seats are free again the moment a hold ends,
because every count checks `hold_until`. A payment that lands after its hold ran out still gets the ticket if
seats are free, and is refunded if not.

`expire_ticket_holds()` tidies the statuses of holds that ran out. Schedule it every minute (SQL editor):

```sql
select cron.schedule('expire-ticket-holds', '* * * * *', $$ select public.expire_ticket_holds() $$);
```

### Passes and the door

A ticket's QR is a pass signed by the `ticket-pass` function: `CH1.` and base64url of the ticket id, its pass
serial, the number of people, the holder's short name and the tier, with an Ed25519 signature over those and
the event's id. Each event's key pair is derived from `TICKET_PASS_SECRET`; only the public half is stored
(`events.pass_key`). Phones keep their passes, so a ticket opens without signal.

The door phone downloads the event's list and public key (`door_kit`), then checks passes **offline**: the
signature, the serial (a pass from before a transfer is refused) and the list. Every scan carries an id made
on the phone, so `check_in_tickets` counts a scan synced twice once. When two doors let the same ticket in
while offline, the scan the server receives first counts and the other is flagged on its phone. A ticket's
code can be typed when the camera fails.

`TICKET_PASS_SECRET` (at least 32 random characters) must be set once and never changed while passes are out:
a new secret makes every door refuse the old passes. If it ever leaks, set a new one and clear the stored keys
(`update events set pass_key = null`); phones fetch new passes the next time they open the ticket online,
and door phones must download the list again.

### Transfers and claim links

A holder can send a ticket to someone on Campus Hub (`transfer_ticket`) or share a claim link (`offer_ticket`,
opened at `/ticket/claim?token=…`; only the token's hash is stored, and the holder can take it back with
`cancel_ticket_offer`). Links expire when the event starts or after 7 days, and transfers close when the event
starts. Every transfer raises the ticket's pass serial, so the old QR stops opening the door, and both people
are told (the alert never carries the code).

### Cancelling an event

Organisers can cancel until the event ends; the campus team at any time. A reason is required. Every paid
ticket, used or not, becomes refunded and goes through the refund queue (`paystack-worker` refunds the full
charge); free tickets and unpaid holds are cancelled; everyone holding one is told.

### Dues

`dues_checkout` opens one charge per member for the dues total (no service fee), and `paystack-initialize`
charges it as a `dues` payment. When the money is in, the member gets a receipt (`dues_payments`) and an alert
without the receipt number; a second charge for the same dues is refunded. The treasurer sees who paid;
members see only how many have. In the app, `/dues/<id>` with a database id is the live screen.

### Tests

`npm run db:test` runs `tests/events-checks.mjs`: organisers and row-level security, capacity, holds and their
expiry, check-in repeated and synced offline, transfers and claim links, cancelling with refunds, and dues.
`npm test` covers the `ticket-pass` function and the app side (`src/lib/tickets`: pass checks, the door's
offline logic, the API's errors); `npm run payments:test` covers dues charges. The database tests run on one
connection, so they check the lock is taken but can't race two bookings for real: try that on staging.

### Deploying (later, with the user's go-ahead)

Add `TICKET_PASS_SECRET` (and `TICKETS_ALLOWED_ORIGINS` for the web app's origins) to
`supabase/functions/.env`, then:

```powershell
npx supabase secrets set --env-file supabase/functions/.env
npx supabase functions deploy ticket-pass
```

Then schedule `expire_ticket_holds()` as above.

### Decisions for the university and the unions

These are placeholders until someone with the authority decides:

- who may host which events (the table above);
- how long an unpaid booking holds its seats (20 minutes) and whether new events wait for review (off);
- the lowest paid ticket price (₦100);
- whether organisers pay a commission on ticket sales, and how organisers are paid (neither is built: the
  dashboard shows ticket money before any commission);
- when transfers and claim links close (at the start; links after 7 days at most);
- that organisers can cancel until the end and that used tickets are refunded too.

### Not built yet

- Cover photos for events (needs an events media bucket); events show their category's emoji and colours for now.
- Paying organisers their ticket money (the escrow and payouts cover stores only).
- Finding people to add as co-organisers or door staff, and the campus team's review screen.
## Feed and Trends

Posts, polls, comments (one level of replies), likes, reposts, saves, follows, hashtags, stories and the
Trends short-video feed. The app reads and writes them through `src/lib/feed` in live mode; mock mode
keeps the prototype's sample feed exactly as it was.

### How it works

- **Writes are functions.** Row-level security lets the app read the feed but not insert into it; every
  action is a `security definer` function that checks the campus, the person (verified students and staff,
  the campus team, or a store's owner or manager for its own posts), blocks, rate limits (`limit_*` in
  `feed_settings`) and the HQ feature flag (`feed` or `trends`; reads return `{ "off": true }` when it's off).
- **Media are refs, never links.** `create_post` and `post_story` accept only photos from your own folder in
  the `posts` bucket (`posts/<campus>/<you>/<file>`); a video post must point at one of your published
  Trends clips.
- **Counters** (likes, comments, reposts, votes, views, completions, shares) are kept by triggers, so the
  cards never count rows.
- **Hashtags and @mentions** are picked up from the text by triggers. Each campus's tags keep a running
  score that halves every `tag_half_life_hours` (6); the same person repeating a tag within 6 hours adds
  only `tag_repeat_weight` (0.25). A tag trends once `tag_min_authors` (2) different people used it this
  week (`trending_hashtags`).
- **Stories** end 24 hours after they're posted (`expires_at`, set by a trigger).

### Ranking

**For you** (`feed_for(cursor, limit)`) scores the newest `feed_candidates` (400) posts of the last
`feed_window_days` (14). A post's score is the sum of the terms that apply, and each item comes back with
its `score` and `reasons` (the terms and their points), which the app shows under "Why am I seeing this?".
Every weight lives in `feed_settings` (CaChi HQ can tune them; the names below are its keys):

| Term | Key | Default | When |
| --- | --- | --- | --- |
| Following | `w_following` | 3.0 | You follow the author |
| Space | `w_space` | 1.5 | Posted in a space (community) you belong to |
| Department | `w_department` | 0.8 | The author is in your department |
| Level | `w_level` | 0.3 | The author is in your level |
| Official | `w_official` | 1.0 | An official announcement, or the ICTC, a union or the campus team |
| Self | `w_self` | 1.0 | Your own post |
| Promoted | `w_promoted` | 0.5 | A store promoted it |
| Recency | `w_recency` | 4.0 | × 2^(−age in hours ÷ `recency_half_life_hours` (12)) |
| Engagement | `w_engagement` | 1.5 | × ln(1 + e) ÷ ln(1 + `engagement_ref` (500)), where e = likes + 3 × comments + 2 × reposts + votes ÷ 2 |

The best `feed_snapshot_size` (200) are then ordered so that no page of `page_size` (20) has more than
`author_cap_per_page` (2) posts by one person (if nothing else is left, the rest follow). After the
snapshot, older posts follow newest first. Posts you hid, people you muted or blocked, and posts under
review never appear.

**Following** and **Latest** are simple orders, newest first (Following is the people you follow, plus
you). **Spaces**, a **hashtag** and **Saved** are newest first too. **Trending** is one page of the posts
of the last `trending_window_hours` (48) with at least `trending_min_engagement` (3), by engagement that
halves every `trending_half_life_hours` (12); the top `trending_badges` (5) carry the flame pill everywhere.

**Trends** (`trends_for(cursor, limit, topic)`) ranks your campus's clips of the last `t_window_days` (30):

| Term | Key | Default | When |
| --- | --- | --- | --- |
| Completion | `t_completion` | 3.0 | × the share of views watched to the end, smoothed as if each clip had `completion_prior_views` (5) more views completed at `completion_prior_rate` (0.4) |
| Recency | `t_recency` | 2.0 | × 2^(−age in hours ÷ `t_recency_half_life_hours` (24)) |
| Engagement | `t_engagement` | 1.0 | × ln(1 + e) ÷ ln(1 + `t_engagement_ref` (2000)), where e = likes + 2 × comments + 3 × shares |
| Following | `t_following` | 0.5 | You follow the author |
| Self | `t_self` | 6.0 | Your own clip from the last day (so you see it first) |
| Seen | `t_seen_factor` | 0.25 | A clip you already watched keeps this share of its score |

A view counts as completed at `completion_share` (90%) of the clip; the app sends how long you watched
(`record_clip_view`) when a clip leaves the screen. Trends is campus-only for now (see the decisions below).

### Pages and cursors

Ranked lists are **snapshots**: the first page ranks once and stores the order (`feed_snapshots`), and
`next` is `r|<snapshot>|<position>`, so scrolling never repeats or skips a post while new ones arrive. After
the snapshot's last item the cursor becomes `x|<snapshot>|<time>|<id>` (older posts by time, still skipping
the snapshot's). A snapshot lasts six hours (`cursor_expired` after that: the app starts again from the top).
Simple orders use keyset cursors, `k|<time>|<id>`. Times are UTC to the microsecond.

### Alerts

Likes, comments, replies, follows and mentions reach the person through `notify_user(…)` in the new
`social` category (the **Feed** switch in alert settings; the server saves it with `set_social_alerts`).
They're batched: while an alert is unread, the next like, comment or follow on the same thing rewrites it
("Ama and 3 others liked your post") instead of sending another push, for up to `alert_window_hours` (24). Like milestones (10, 50,
100, 500, 1k…) get their own alert. One person can mention another in at most `limit_mentions_day` (5)
alerts a day. Social pushes are never urgent, expire within a day and respect quiet hours.

### Reports and the review queue

`report_content` takes a post, clip or comment once per person, hides it for that person at once, and
counts it in `moderation_queue` (one row per item, with its reasons). The campus team reads the queue and
decides with `moderation_decide(id, 'remove' | 'clear', note)`: remove takes it down for good and tells
the author; clear puts it back. There's no review screen yet (data only).

**Auto-hide (a decision for the user).** As built, an item is hidden from everyone but its author and the
team, until reviewed, once **3 different people** report it, or **2** when they report violence or threats
or sexual content (`auto_hide_reports`, `auto_hide_reports_severe`). The author is told it's under review.
Lower numbers protect faster but let two friends hide a post they dislike; higher numbers leave harmful
posts up longer. Change the two settings to tune it.

### Housekeeping

Schedule `feed_housekeeping()` hourly with Supabase Cron (it clears ranked snapshots older than six hours,
stories that ended two days ago, and batched-alert records older than 30 days):

```sql
select cron.schedule('feed-housekeeping', '0 * * * *', $$ select public.feed_housekeeping() $$);
```

### In the app

`src/lib/feed`: `api.ts` (PostgREST calls; its token comes from `setFeedAuth`, registered in
`src/lib/backend/index.ts`), `rows.ts` (database rows onto the prototype's `Post`, `Clip`, `Comment` and
`Story`), `mock.ts` (the prototype's list rules, which mock mode still uses), `live.ts` (live pages and
optimistic actions that settle on the server's counts and roll back with a toast), `hooks.ts`. Screens
branch on `isLive`; HQ's flags still hide the Feed and Trends entry points (`useFeature`).

### Tests

`npm run db:test` (`tests/feed-checks.mjs`) covers posting rules and rate limits, one vote per poll, likes
and the batched alerts, one level of replies, follows and blocks (both ways), the campus wall, story
expiry, the trending decay, Trends views, reports and auto-hide, the feature flag, and the ranking order
and paging (no duplicates) on fixtures. `npm test` covers the app side (`src/lib/feed/feed.test.ts`).

### Decisions and not built yet

- **Auto-hide threshold:** above (3 reporters, 2 for violence or sexual content).
- **Trends beyond the campus:** clips are ranked from your own campus only. Showing other campuses'
  clips (a network tier) is a product decision, and would need a sharing setting per clip.
- **Feature flags:** the server checks that the flag is on for the campus; a gradual rollout percentage is
  applied by the app only.
- **Not built yet:** a review screen for the campus team; a poll composer (polls can be created through
  `create_post` but the app's Poll button still says they're coming); story replies in live mode (they go
  through chat); search over live posts (search still reads the samples); a refresh when you come back to
  the feed after a while.

## Library and AI study help

Documents and past questions on live data: filing, review, search, saves, downloads, copyright reports
and takedowns, offline copies on phones, and AI summaries, flashcards and quizzes made from approved
documents. Built and tested, live only: mock mode shows the prototype's sample documents and canned
study help, exactly as before.

### How a document goes live

```
review (submitted) ──► live (approved)
                  └──► declined (with a note for the uploader)
live ──► removed (taken down) ──► live (restored by the Campus Hub team)
```

- **Filing.** `CSC305`, `csc-305` and `CSC  305` are all `CSC 305`. When the course is in `courses`, its
  title, department, faculty and level are filled in from it; search and the course list use them.
- **Who uploads.** Verified students and staff (the `library` bucket's rules), at most 20 a day each. The
  database sets the uploader's role from their account (Lecturer, Class Rep, Student), never from what
  the phone sends. Staff uploads go live at once, as the staff portal does today.
- **Who reviews** (a proposal for the university to confirm): lecturers and other staff on the campus;
  **library reps**, students (class reps) or library staff whom a lecturer or the Campus Hub team names
  for a department, or the team names for the whole campus (`appoint_library_rep`); and the Campus Hub
  team. Nobody reviews their own upload. A staff approval shows as **Verified** (CaChi blue), a rep's as
  **Checked by a class rep**.
- **Reports and takedowns.** Anyone on the campus can report a live document once (copyright, wrong
  course, spam, offensive, other); the uploader never sees who. Staff and the team see open reports in
  the review queue (`library_queue`, the staff portal's Notes to check), take the document down with a
  reason (`take_down_library_doc`) or dismiss the report. Only the team restores. A takedown also deletes
  everything AI study help made from the document. The uploader hears about every decision through
  notifications, which never carry a file link.
- **Downloads** count people, not taps (`record_library_download`), so nobody can inflate them.
- **Search** is Postgres full-text search (`search_library`): course codes and exact words, English word
  forms, and the last word as a prefix while you type. Results rank by match, then downloads.

### On the phone and the web

- The Library tab, document page, reader, downloads sheet and the staff portal read and act through
  `src/hooks/use-library.ts`, which calls `src/lib/library` (mock and live behind `isLive`). The token
  comes from `setLibraryAuth` in `src/lib/backend`.
- **Offline copies (phones):** Download keeps the file in the app's documents folder for reading without
  data: up to 500 MB per phone, always leaving 200 MB free. With Data Saver on it asks first for files
  over 5 MB (or of unknown size). Each account on a phone keeps its own copies; opening one uses the
  phone's own viewer. The limits live in `OFFLINE_LIMITS` (`src/lib/library/offline.ts`).
- **The web** keeps no copies: Download saves the file through the browser, and Read opens it in a new
  tab (opened during the tap, so pop-up blockers allow it). File links are signed for 10 minutes.

### AI study help (`study-ai`)

1. The app asks `functions/study-ai` for a summary, flashcards or a quiz on a document. Only signed-in
   people reach it (JWT verification stays on).
2. `study_ai_begin` checks that the person is a student or staff member on the document's campus and not
   suspended, and that the document is live. If anyone asked for the same answer before, it comes from
   the cache: free, and it doesn't count.
3. Otherwise, within the daily limit (10 new answers per person per campus day), the function downloads
   the file with the service key and extracts its text once: PDF, Word, PowerPoint or plain text, up to
   240,000 characters or 300 pages, noting how much of a long document it read. The text is cached in
   `library_doc_text`.
4. It sends the Claude API the document's text and filing (title, course, type, level) and nothing about
   who is asking. Structured outputs keep the answer's shape; the function checks it, caches it in
   `library_ai_results` for everyone, and counts it against the person's day.
5. A refusal is cached as "can't help with this file" and given back; any failure frees the slot, so it
   doesn't count either.

Scans and photos have no text to read: the app says the file may be a scan. The assistant shows where
CaChi HQ's `aiStudy` switch is on for the campus (`data/features`); mock mode keeps the prototype's
canned assistant for everyone.

### Model and cost (decide)

The default is **Claude Haiku 5.5** at low effort (`STUDY_AI_MODEL`, `STUDY_AI_EFFORT`). List prices,
December 2026, per new answer and for 1,000 active students a month:

| Model | New answer, typical file | New answer, longest file | 1,000 active students a month |
| --- | --- | --- | --- |
| Claude Haiku 5.5 (default, $0.10 / $0.50 per million tokens in / out) | ≈ $0.004 | ≈ $0.011 | ≈ $20–55 |
| Claude Sonnet 5.5 ($2 / $10) | ≈ $0.08 | ≈ $0.22 | ≈ $400–1,100 |
| Claude Opus 5.5 ($4 / $20) | ≈ $0.16 | ≈ $0.44 | ≈ $800–2,200 |

How the estimate is made:

- Each active student asks for about 20 answers a month (20,000 requests). Classmates ask about the same
  files, so about 1 in 4 is new (5,000 answers); the other 15,000 come from the cache and cost nothing.
- These models count about 3 characters of English per token (their tokenizer counts about 30% more
  tokens than older Claude models). A 30-page lecture note of ~75,000 characters is ~25,000 tokens; the
  240,000-character cap is ~80,000 tokens, below Haiku 5.5's price step at 100,000.
- An answer is 2,000–6,000 output tokens, including the model's thinking at low effort.
- **The ceiling is the library, not the students:** each answer is made once per file and kind, so the
  most a 2,000-file library can ever cost is 2,000 × 3 × $0.011 ≈ $66 on Haiku 5.5, until the model or
  prompt changes (which starts a fresh cache). The daily limit stops one account from walking the whole
  library in a day.
- Batch pricing doesn't apply (students wait for the answer) and prompt caching isn't used (each file is
  read once, then the answer is cached in the database).

Recommendation: keep Haiku 5.5, spot-check answers on real course files during the pilot, and move to
Sonnet 5.5 only for the kinds where Haiku falls short.

### Switching it on (later, with the user's go-ahead)

1. Campus Hub needs an Anthropic API account (Claude Console) with a monthly spend limit set there.
2. Put `ANTHROPIC_API_KEY` in `supabase/functions/.env` (never in the app or an `EXPO_PUBLIC_` variable),
   with any `STUDY_AI_*` settings from `supabase/functions/.env.example`, then:

```powershell
npx supabase secrets set --env-file supabase/functions/.env
npx supabase functions deploy study-ai
```

3. Turn on `aiStudy` for the campus in CaChi HQ.

Without the key, new answers fail with `ai_not_configured` (the app says the assistant isn't switched on
yet) and answers already cached still show.

Supabase runs each request with 2 s of CPU and must answer within 150 s. Text extraction happens once
per document, but a very long PDF may run out of CPU: try real files on staging and lower
`STUDY_AI_MAX_PAGES` if it does. Calls to Claude time out at 60 s with one retry, inside the 150 s.

### Tests

`npm run db:test` checks review permissions (reps, staff, the team, never your own upload), search,
reports and takedowns, downloads counted once, and AI study help's limit, cache and refunds
(`tests/library-checks.mjs`). `npm test` covers the library client (mock and live), the offline
download manager, text extraction, and the `study-ai` handler with the Claude API mocked.

### Not built yet

- OCR for scanned PDFs and photos.
- Removing a phone's offline copy when its document is taken down later (it stays readable on that phone
  until removed).
- Ratings: live documents show downloads instead of stars.
- Class lists and the exam timetable from the ICTC. Until then live mode shows the courses that have
  files and the newest files instead of "Your courses" and "Exams coming up".
- Telling reviewers when something new is waiting (they see it in Notes to check), and hiding a document
  automatically after several reports.
- Earnings for uploaders: the prototype promises credit per download; nothing pays it, so live mode
  doesn't promise it.
- "Send to a chat" with a live document needs the chat engine to load it by id (`useLibraryDoc`).
## Chat

Direct messages, groups, class, department and hostel spaces, and communities. Built and tested, switched
off: mock mode keeps the prototype's sample chats exactly as they are. In live mode `store/chats` still
shows every change at once, and `src/lib/chat` sends it to the database, keeps the list and the open chat
current over Realtime, and queues messages while the phone is offline. Apart from the Supabase project it
needs two scheduled jobs and one Realtime setting ([Before switching chats on](#before-switching-chats-on)).

### How it works

1. **Every change is a server function.** Phones change chats only through the functions in the chat
   migrations (`send_message`, `edit_message`, `delete_message`, `react`, `pin_message`, `mark_read`,
   `start_dm`, `create_group`, `add_members`, `leave_chat`, `report_message` and the rest), each checked on
   the server. Every message, through `send_message()` or a plain insert, passes `chat_message_check()`:
   the sender is a current member, may post there (announcement channels and "only admins can send"
   groups take admins and moderators), isn't blocked by the person they're writing to, and is under the
   limits below. Times come from the server's clock.
2. **Members only.** Only current members read a chat. Someone who leaves or is removed keeps what was
   said before and sees nothing after. Plain groups show new members what's said from the moment they
   join; spaces and announcement channels show their whole history. Roles: admin, moderator (posts where
   only admins can, deletes other people's messages, removes members, pins) and member.
3. **Message requests and blocks.** A direct chat from someone outside your chats arrives as a request:
   the sender can send 3 messages until it's accepted, and neither sees the other's ticks. Each person
   chooses who may start one and who may add them to groups without asking. A block, either way, stops
   new direct messages, group invites and typing between the two. A direct chat is made with its first
   message, so opening a profile doesn't use up the day's new chats.
4. **Spaces.** A space is a chat or community with an `auto_join` rule (faculty, department, level,
   programme, hostel) matched against the university's records; only verified students are matched, and
   verified staff of the same department or faculty can be brought in as moderators to post. People move
   in and out as their record changes (a new level each session) or they change hostel; anyone who left
   on their own or was removed stays out. `ensure_record_spaces('<campus>')` makes the standard spaces (a
   community per faculty with its announcement channel, a group per department and per class) and only
   ever adds what's missing. Hostels are made by hand (`create_space_community`) while the map's place ids
   are placeholders.
5. **Live updates** are Realtime Broadcast sent by the database (`realtime.send`) on private channels:
   `chat:<chat id>` carries new messages, edits, reactions, votes, receipts and member changes, and phones
   add typing and presence; `chat-inbox:<user id>` says a chat is new to you or you were removed. Rules on
   `realtime.messages` (`chat_topic_allowed`) let only current members join a chat's channel, and only you
   join your inbox. The app keeps channels open for the 30 most recent chats and the open one, and
   catches up on anything it missed after a reconnect.
6. **Offline.** A message shows at once with a clock and waits in a queue saved on the phone
   (`lib/chat/outbox.ts`): each chat's messages go in order, retries back off from 2 seconds to a minute,
   and a message the server refuses for good (blocked, not a member) is taken off the screen with a note
   saying why. Message
   ids are made on the phone, so a retry never sends twice. Other actions need a connection; when one
   fails, the screen goes back to what the server has and says why.
7. **Alerts** go through `notify_user(…, 'chats')`, so alert settings, quiet hours and the push builders'
   code scrubbing all apply. Nobody is alerted who is looking at the chat, muted it (or its community),
   blocked the sender or has already read it. Direct messages and channel posts alert each time; groups
   once per unread streak (plus @mentions and replies to you); a request once. Previews never carry codes:
   whatever follows "code", "PIN", "OTP", "seal" or "password", runs of 4 to 8 digits (years aside),
   seal-shaped tokens and long hex strings become ••••. Chats over 200 members are alerted by a scheduled
   job instead.
8. **Files** (photos, documents) go through `src/lib/media` (kinds `chat-photo` and `chat-file`) into
   the private `chats` bucket, under the sender's own folder. A file is readable by whoever can read a
   message that carries it; deleting the message for everyone takes that away.
9. **Reports** of a message, a person or a chat go into `reports` with a snapshot of what the server saw,
   for the team to review.

| Limit (all in `chat_limit()`) | |
| --- | --- |
| Messages | 30 a minute, 2,000 a day |
| New direct chats with people outside your chats | 20 a day |
| Messages before a request is accepted | 3 |
| Groups, communities made | 10, 3 a day |
| Reactions | 60 a minute |
| Reports | 20 a day |
| Group size | 1,024 (spaces have no cap) |
| Edit, delete for everyone | within 15, 60 minutes |
| Pins | 3 a chat |
| Read receipts and Message info | chats of up to 256 members |

The app says "You're sending messages too fast" when a limit is hit.

In the app, `src/lib/chat/` holds the calls (`api.ts`, made as the signed-in account; `lib/backend` hands it
the token through `setChatAuth`), the channels (`realtime.ts`), the queue (`outbox.ts`), the engine
(`live.ts`), `sync.ts` (runs it for the account the app is showing; `useChatSync` in the root layout),
`rows.ts` (database rows in the screens' shapes) and `state.ts` and `mock.ts` (the prototype's rules and
sample chats, used by `store/chats` in both modes).

### Tests

```powershell
npm run db:test
npm test
```

`db:test` runs `tests/chat-checks.mjs`: spaces following the records, roles, who reads and writes, direct
messages, requests and blocks, the limits, edits and deletes, reactions, polls and pins, read state, alerts
(mutes, streaks, no codes), who may join which live channel, files and reports. `npm test` runs
`src/lib/chat/chat.test.ts`: the offline queue (order, backoff, offline, restarts, failures), the sample
chats and the store's rules, the row conversions, and the calls against a fake server.

### Before switching chats on

1. **Schedule two jobs** (Supabase Cron, with the user's go-ahead). The first alerts chats over 200
   members; the second deletes disappearing messages once they're due and clears finished alert jobs.

   ```sql
   select cron.schedule('chat-alerts', '* * * * *', $$ select public.expand_chat_alerts() $$);
   select cron.schedule('chat-housekeeping', '*/15 * * * *', $$ select public.chat_housekeeping() $$);
   ```

2. **Make the standard spaces** once the ICTC's records are in, and again after each session's import
   (or nightly after it): `select public.ensure_record_spaces('rsu');`
3. **Realtime:** in the dashboard's Realtime settings, turn off *Allow public access*, so every channel
   needs the rules above.
4. **File size:** chat files are capped at 50 MB (the `chats` bucket, `lib/media/rules.ts` and the chat
   screen), matching the Free plan's upload cap. To allow more on Pro, raise the project's upload limit
   and those three together.

### Not built yet

- **Voice notes in live mode:** recording needs `expo-audio` (added with `npx expo install`); until then
  the record button says they're coming soon.
- **Phone contacts:** matching a phone's contacts against Campus Hub stays sample-only; in live mode
  Contacts lists the people from your chats.
- **The support chat** stays scripted in live mode.
- **Only messages queue offline;** reactions, edits and the rest need a connection.
- **Disappearing messages** are deleted on the server on time, but a chat already open keeps showing
  them until it reloads.
- **Removed members:** Realtime checks the rules when a phone joins a channel and again when its token
  refreshes (about hourly), so someone removed can keep receiving that chat's live updates until then.
  They can't load its history or send.
- **Files nobody points at** (uploaded for a message never sent, deleted for everyone, or disappeared)
  stay in Storage until a Storage sweep, as for other media.
- **Hostels** come from what students set on their profile, not a record, until the university's housing
  list is connected.

## Calls

Voice and video calls from chats, and in-app calls between a student and the runner carrying their order.
Built and tested, switched off: mock mode keeps the prototype's call screen exactly as it is. In live mode
the database decides who may call, rings people and keeps the call log; the sound and pictures go over
WebRTC through a provider (LiveKit, behind a small adapter in `src/lib/calls`), never through Supabase.

**Calls are never recorded, ever.** Nothing in the migrations, the functions or the app keeps what was said
or shown: the provider tokens forbid recording (`roomRecord: false`), the functions never start an egress
or recording, and the database stores only who called whom, when, for how long and how it ended. Don't add
recording, transcription or "call summaries" without a new decision by the user and the university.

### How it works

1. **Who may call** (`call_refusal` / `can_call` in `20261207600001_calls.sql`): the two people in a direct
   chat (no block either way, no message request waiting); members of a group of up to 32 (announcement
   channels never ring; bigger groups, such as whole classes, post instead); and the buyer of a delivery
   with the runner carrying it, from when the runner takes it until 15 minutes after it closes. Never
   strangers. Runner calls show the other person's first name and photo only: **no phone numbers are
   ever shared**, and the push carries only the caller's first name and "your runner" or "the order you're
   delivering".
2. **Every change is a server function:** `start_call`, `call_ringing`, `answer_call`, `decline_call`,
   `end_call`, `call_state`, `my_ringing_calls` and `set_call_alerts`. RLS lets people read only calls they
   are in. Limits live in one place, `call_limit()`: 45 s of ringing, 6 people in a call, groups of up to
   32 ring, 10 calls started per 10 minutes and 100 a day (`slow_down`), calls left open end after 4
   hours. A one-to-one call to someone already in a call is `busy`, and you're in one call at a time.
3. **Ringing:** `start_call` sends an urgent push through `notify_user(…, 'calls')` (a new `calls` category,
   added to the existing list without dropping `social` or any other) and a Broadcast on the callee's
   private channel `call-inbox:<user id>` for apps that are open. The phone shows the incoming screen
   (`components/call/incoming-call.tsx`, Accept or Decline). The ring alert is deleted once the call is
   answered, declined or over. On Android the push goes to a `calls` channel (highest importance).
4. **Missed calls:** a call nobody answers in 45 s ends as missed. The chat gets "📞 Missed voice call" (a
   finished call leaves "📞 Voice call · 2:14") and the people it rang get a normal-priority missed-call
   alert. The **Calls** switch in alert settings (`notification_prefs.calls`) stops call pushes; the app
   still rings while it's open, and missed calls still reach the inbox.
5. **Joining:** the caller asks `call-token` for a pass as soon as the call starts (so they're in the room
   when the other person answers); everyone else after answering. The function checks the call with
   `call_token_grant`, makes the room (`call-<id>`, at most 6 people, closes when empty) and signs a
   10-minute token. Voice calls get microphone-only tokens, so a voice call can't turn into a video call;
   video calls get camera and microphone. Nobody may publish data, record or administer the room.
6. **What really happened** comes from the provider: `call-webhook` checks LiveKit's signature and passes
   joins, leaves and room ends to `call_room_event`, so durations and "ended" come out right even when a
   phone dies. `call_housekeeping()` (every minute) ends calls whose ring time passed, calls with nobody
   left for 2 minutes (a lost webhook), group calls down to one person, and calls over 4 hours.
7. **Live channels:** `call:<id>` for the people in a call and `call-inbox:<user id>` for its owner only
   (`call_topic_allowed` in the `realtime.messages` rules). Phones only listen; the server sends.

### Data-light by default

Built for 3G and expensive data (`src/lib/calls/livekit.ts`):

- Audio first: LiveKit's `speech` preset with silence not sent (DTX); under Data Saver the `telephone`
  preset with redundancy off. A voice call uses roughly 0.5 MB a minute.
- Video small: 360p (180p under Data Saver), with adaptive stream and dynacast so nobody sends or receives
  more than the tiles on screen need. Data Saver starts video calls with the camera off and asks for the
  low layer of everyone else's video.
- When the connection turns poor or is lost, the call drops to audio only and says so.

### Functions and secrets

| Function | Who calls it | Deploy |
| --- | --- | --- |
| `call-token` | the app, signed in (`POST {call_id}` → `{url, token, room, identity, kind, expires_at}`) | `npx supabase functions deploy call-token` |
| `call-webhook` | LiveKit (signed with your API key) | `npx supabase functions deploy call-webhook --no-verify-jwt` |

Secrets (Supabase secrets, never in the app; names in `supabase/functions/.env.example`): `LIVEKIT_URL`
(`wss://<project>.livekit.cloud`), `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`, optional
`CALLS_TOKEN_TTL_SECONDS` (60–3600, default 600) and `CALLS_ALLOWED_ORIGINS` (the web app's origins).
Without them both functions answer 503 `calls_not_configured` and the app says calls aren't available.

### Switching calls on (later, with the user's go-ahead)

1. **Sign up for LiveKit Cloud** (the user's account), make a project, and create an API key and secret.
   LiveKit Cloud has a free tier for building and testing; check current prices on livekit.io before
   picking a paid plan. Its nearest region to Nigeria is South Africa (Johannesburg): measure call quality
   from Port Harcourt on 3G before launch. LiveKit is open source, so it can also be self-hosted later.
2. **Set the secrets** above with `npx supabase secrets set …` and deploy both functions.
3. **Webhook:** in the LiveKit project's settings add a webhook to
   `https://<project-ref>.supabase.co/functions/v1/call-webhook`, signed with the same API key.
4. **Schedule the minute job** (Supabase Cron):

   ```sql
   select cron.schedule('call-housekeeping', '* * * * *', $$ select public.call_housekeeping() $$);
   ```

5. **Build the app:** the phone needs a development or store build (`npx expo install expo-dev-client`,
   then `npx expo run:android` / `npx expo run:ios`, or EAS Build). Expo Go can't make live calls: the
   WebRTC module (`@livekit/react-native`, `@livekit/react-native-webrtc`) is native. The config plugins
   are already in `app.json`, and the module only loads when a live call starts, so Expo Go keeps working
   for everything else. The web app needs nothing extra (`livekit-client`).
6. Realtime's *Allow public access* must be off (as for chats).

### The alternative: Agora

If LiveKit doesn't work out (price, quality in Nigeria), Agora is the closest swap. Only the adapter
changes: a `createAgoraRoom()` next to `createLiveKitRoom()` with the same `MediaRoom` shape, and
`call-token` signing Agora tokens instead (`agora-token` package; App ID and App Certificate as secrets).
The phone uses `react-native-agora` (needs a development build), the web `agora-rtc-sdk-ng`. Agora bills
per thousand minutes (about $0.99 for audio and $3.99 for HD video at the time of writing, with 10,000
free minutes a month); its coverage and quality in Nigeria need checking first. Agora has no webhook
signature like LiveKit's: its "notification callbacks" need their own check in `call-webhook`.

### Native incoming calls (not built yet)

Today a call rings as a high-priority push and, with the app open, the full-screen incoming screen. Ringing
on a locked phone like a normal phone call needs:

- **iOS:** CallKit plus PushKit VoIP pushes. Apple requires every VoIP push to show a CallKit call. Needs
  an Apple Developer account, an APNs VoIP key (or certificate), the permanent bundle id, the "Voice over
  IP" background mode, and a small service that sends VoIP pushes straight to APNs (Expo's push service
  doesn't send them).
- **Android:** ConnectionService (or a full-screen-intent notification with a foreground service) and
  FCM high-priority data messages, with the permanent application id and FCM credentials.
- A library such as `react-native-callkeep` (or LiveKit's own guide) wired to `acceptCall` /
  `declineCall` in `lib/calls/sync`, and a config plugin. All of this needs development builds and real
  devices.

### Tests

```powershell
npm run db:test
npm test
npm run functions:check
```

`db:test` runs `tests/calls-checks.mjs`: the new category (keeping every other), who may call, a direct
call answered and ended with its log line, token passes, missed, cancelled and declined calls, busy and one
call at a time, group calls and the size cap, webhook events, the rate limit, buyer and runner calls (portals,
links, the 15-minute grace), the live channel rules and the Calls switch. `npm test` runs
`src/lib/calls/calls.test.ts` (the mock timeline, the call state machine, status lines and the API against
a fake server) and the push payload tests. `functions:check` covers `call-token` and `call-webhook`
(tokens, refusals, signatures, event mapping).

### Not built yet

- **Live calls haven't been tried end to end:** there are no LiveKit keys yet. The first real test needs
  the steps above and two phones with development builds.
- **Unverified versions:** `@livekit/react-native-webrtc` hasn't been confirmed on React Native 0.88 /
  SDK 58 (LiveKit's quickstart uses SDK 57), and `@config-plugins/react-native-webrtc` lists support up to
  SDK 56. Check both in the first development build.
- **Native incoming calls** (above).
- **Switching a live voice call to video**, screen sharing and adding people to a call already going.
## Campus map

The map is MapLibre drawing OpenStreetMap data, offline, in the chapter's colours. No map account,
no key and no per-view bill: there's nothing to sign up for and nothing on the server.

### How it works

- **Tiles:** `npm run map:tiles` cuts the campus (±1.2 km, zoom 12–15) out of a Protomaps daily
  build into `public/map/campus.pmtiles` (about 350 KB) with the Noto Sans glyphs beside it, and
  writes `src/data/map-tiles.ts` and `components/map/map-assets.native.ts`. Both are committed: the
  map needs no network. Rebuild only to pick up newer OpenStreetMap edits. The credit
  "© OpenStreetMap contributors" stays on every map (ODbL).
- **Renderers:** `CampusMapView` (components/map) takes `CampusMap`'s props. On the web it loads
  `campus-map-gl.tsx` (maplibre-gl, kept out of the main bundle; its worker is served from
  `public/map/maplibre-gl-worker.mjs`, refreshed with `npm run map:worker` after updating
  maplibre-gl, and a unit test fails while it's stale). Phone builds use `campus-map-gl.native.tsx`
  (MapLibre Native, which reads the files copied out of the app bundle once per map build). Expo Go,
  thumbnails, browsers without WebGL and any failed start keep the drawn `CampusMap`
  (`chooseRenderer` in lib/map/renderer).
- **Style:** `lib/map/style.ts` builds it from theme tokens only (a test fails on any other colour).
  The campus overlay (buildings by kind, footpaths, areas, names) comes from `data/campus-geo`.
- **Search:** `lib/map/search.ts`, offline, over places, OpenStreetMap building names, stores and drop
  spots. Names that aren't confirmed keep their note in every result.
- **Directions:** `lib/walk` routes on the OpenStreetMap footpath graph, from a place or any point
  (your location). Drop spots, event directions, the guide and the map tab share it.
- **Your location** (`hooks/use-my-location`): asked for only when you tap "centre on me" or "From me",
  foreground only, followed while the map is open. It stays in the screen's state: never stored, sent
  or logged.
- **Live layer** (`hooks/use-live-layer`, `lib/map/live`): stores open now, today's events, drop spots
  and your runner. The runner is only ever your own delivery on its way, from the private broadcast
  in `lib/dispatch/location` (mock mode: the prototype's ride). No tables of its own.

### Not built yet

- **Phones are untested on a device.** MapLibre Native needs a development build (`npx expo run:android`
  / `run:ios`); check the local `pmtiles://file://` tiles and `file://` glyphs there first.
- **The web map works offline only once cached:** the files are static, but nothing caches them for
  a first visit without signal (that would be a service worker).
- **Satellite imagery** is left out on purpose (it needs a paid provider).
