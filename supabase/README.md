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
| `migrations/…05200001_hq_role.sql` | The `hq` role for CaChi HQ, the company console above every campus |
| `migrations/…05200002_hq_console.sql` | Campus lifecycle (draft, pilot, live, paused), feature flags per campus, versioned platform settings (fees, commission, runner shares), console access and suspensions, and an append-only audit log of every HQ change. Only HQ writes them |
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
- **CaChi HQ** alone switches feature flags, publishes platform settings (a new version each time, never an edit), moves a campus between draft, pilot, live and paused (pausing needs a reason and stops orders), grants console access and suspends accounts. A campus reads only its own flags; guests get on/off without HQ's notes (`campus_flags`). Every change lands in `admin_audit_log`, which nobody can edit or delete, and HQ can't remove the last HQ admin. Pricing still uses its fixed functions until it's switched to read `platform_settings`.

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
4. Add a small server function for Paystack: start a payment (`create_payment`), and a webhook
   that verifies Paystack's signature and calls `record_payment`. These need the **service role
   key**, which must never ship in the app.
5. Connect the ICTC's student records to fill `student_records` and grant the `student` role.
6. Point the app at the project (URL and the public anon key) and replace the in-app stores with
   database calls, screen by screen.
