# Campus Hub backend (database)

The database for every feature in the app, written for **Supabase** (managed Postgres with
sign-in, storage and live updates). The same files run on a **self-hosted Supabase**, for example
on the university's own servers, if the ICTC decides student data must stay on campus.

Nothing here is live yet. No Supabase project, keys or Paystack account have been created.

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
| `seed.sql` | The RSU campus, its student email domain and its delivery spots |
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
- **Verified students come from the records.** Only a match with the ICTC's records (or an ICTC
  decision) grants the `student` role. Students never see the records, and a claim's reason never
  repeats another student's details. A student whose record says graduated, withdrawn or suspended
  loses the role at the next import.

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
webhook signatures and both server functions. `npm run functions:check` type-checks the functions.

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

## Going live (later, once agreed with the ICTC)

Everything below is configuration: no code changes. Do it on a **staging** project first.

### 1. The project and the database

1. Create a Supabase project, or self-host Supabase on the university's servers.
2. Apply the migrations and the seed:
   ```powershell
   npx supabase link --project-ref <project-ref>
   npx supabase db push
   ```
   then run `seed.sql` in the SQL editor. **Confirm the student email domain** it sets
   (`student.rsu.edu.ng`) with the ICTC, and keep `src/data/campus.ts` → `studentEmailDomain` the same.
3. Storage buckets: `avatars`, `posts`, `clips`, `listings` (public); `library` and
   `records-imports` (private).
4. Payments (Paystack) are set up separately; see the payments work.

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

`npm run db:test`, `npm test`, `npm run functions:check`, `npx tsc --noEmit` and `npm run lint` all
pass. Try every portal's log-in on staging with the test number, import `sample.csv`, approve and
reject a student in the ICTC console, then move to production with the test number removed.
