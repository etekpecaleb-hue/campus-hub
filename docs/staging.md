# Stages: development, staging, production

The plan for running Campus Hub in three stages. **Nothing in it exists yet**: no Supabase project,
Paystack or Termii account, Sentry project, Expo (EAS) project or Vercel project has been created.
[What you need to create](#what-you-need-to-create) lists them in order. The database side of going
live is in `supabase/README.md` → "Going live"; this page is how the stages fit together.

- **Development** is your machine and the Claude sessions: the app in mock mode, tests on PGlite.
- **Staging** is a full copy of production with test money and test sign-in, for you, testers and a
  pilot group. Every change goes there first.
- **Production** is the campus.

## The three stages

| | Development | Staging | Production |
| --- | --- | --- | --- |
| Who uses it | You and the Claude sessions | You, testers, a pilot group | Every student, vendor and runner |
| Backend | Mock mode (no keys): sample data, code 246810 | Supabase project `campus-hub-staging` | Supabase project `campus-hub-production` |
| Supabase plan | none | Free is fine (it pauses after a week unused; restore it from the dashboard) | Pro: daily backups, no pausing; SAML single sign-on needs it |
| Database changes | `npm run db:test` (PGlite, in memory) | `npx supabase db push` here first | `npx supabase db push` once staging has passed |
| Payments | Simulated (`EXPO_PUBLIC_PAYMENTS=mock`) | Paystack **test** mode: `sk_test_…`, `PAYSTACK_LIVE=false`, test webhook URL | Paystack **live** mode: `sk_live_…`, `PAYSTACK_LIVE=true`, live webhook URL, signing secret required, webhook IP allow-list on |
| Sign-in codes | Any 6 digits except 000000 | Termii sends real SMS; Supabase test number 2348031234567 → 246810 is turned on | Termii with the approved sender ID; **no** test numbers |
| Student records | `sample.csv` in the tests | `sample.csv`, or a test export from the ICTC | The ICTC's nightly feed |
| Error monitoring | Off (no DSN) | Sentry, environment `staging` | Sentry, environment `production` |
| Web | `npm run dev` (localhost) | Vercel preview deployments | Vercel production, on the campus domain |
| Phone builds (EAS) | Expo Go (or a development build) | Build profile `staging`, internal distribution: an APK link, TestFlight internal testers | Build profile `production`: Play Store and App Store |
| Over-the-air updates | none | `eas update --channel staging` | `eas update --channel production` |
| University sign-on | Off | The ICTC's test tenant, if they have one | The ICTC's SAML or OIDC |

One Paystack account has both modes, each with its own keys, so staging and production share the
account. One Sentry project serves both, told apart by environment. Termii is one account too; staging
leans on the test number so it barely spends credit.

## Settings per stage

### In the app (`EXPO_PUBLIC_*`, public)

These are compiled into the app (see `.env.example`). Development reads `.env.local`; staging and
production builds read them from EAS environment variables (phones) and Vercel environment variables
(web). EAS has three environments, `development`, `preview` and `production`: staging uses `preview`.
In Vercel, staging is the Preview environment.

| Variable | Development | Staging (EAS `preview`, Vercel Preview) | Production |
| --- | --- | --- | --- |
| `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_ANON_KEY` | empty (mock mode) | the staging project's | the production project's |
| `EXPO_PUBLIC_CAMPUS_ID` | `rsu` | `rsu` | `rsu` |
| `EXPO_PUBLIC_PAYMENTS` | `mock` | `paystack` once checkout reads the catalogue from the database | `paystack` |
| `EXPO_PUBLIC_PAYSTACK_CALLBACK_URL` | default | `campushub://pay/return` | `campushub://pay/return` |
| `EXPO_PUBLIC_SSO_*` | unset | the ICTC's test settings, if any | the ICTC's settings |
| `EXPO_PUBLIC_SENTRY_DSN` | empty | the Sentry project's DSN | the same DSN |
| `EXPO_PUBLIC_SENTRY_ENVIRONMENT` | unset (reports as `development`) | `staging` | unset (reports as `production`) |

`EXPO_PUBLIC_BACKEND=mock` keeps a build in mock mode even with keys set: use it for demo and
screenshot builds, never for staging.

### For builds (secrets and build settings, never in the app)

| Variable | Where | Staging | Production |
| --- | --- | --- | --- |
| `SENTRY_AUTH_TOKEN` | EAS (visibility *secret*) and Vercel | yes, once source maps are on | yes |
| `SENTRY_ORG`, `SENTRY_PROJECT` | EAS and Vercel (plain) | yes, once source maps are on | yes |

### On the server (Supabase function secrets, one set per project)

Set with `npx supabase secrets set` on each project; the full list and what each does is in
`supabase/README.md` (Phone sign-in, Student records, Payments → Secrets). What differs:

| Secret | Staging | Production |
| --- | --- | --- |
| `PAYSTACK_SECRET_KEY` / `PAYSTACK_LIVE` | `sk_test_…` / `false` | `sk_live_…` / `true` |
| `PAYSTACK_WEBHOOK_SECRET` | the test `whsec_…` | the live `whsec_…` |
| `PAYSTACK_REQUIRE_SIGNING_SECRET`, `PAYSTACK_ENFORCE_WEBHOOK_IPS` | `false` while testing | `true` |
| `PAYMENTS_ALLOWED_ORIGINS` | the staging web address | the production web address |
| `PAYMENTS_WORKER_SECRET`, `SEND_SMS_HOOK_SECRET`, `RECORDS_SYNC_SECRET` | its own random values | its own random values (never shared with staging) |
| `TERMII_API_KEY`, `TERMII_SENDER_ID` | the Termii key, `CampusHub` | the same |
| `RECORDS_API_URL`, `RECORDS_API_TOKEN` | the ICTC's test endpoint, or unset (files) | the ICTC's endpoint |

## How a release moves through the stages

1. **Branch.** Work happens on a branch. Every push runs CI on GitHub (type-check, lint, all tests;
   CLAUDE.md → "CI"). Nothing moves on while CI is red.
2. **Merge.** The branch is merged into `prototype/student-ordering` (later `main`); CI runs again on
   the merged commit.
3. **Staging.**
   - Database: `npx supabase link --project-ref <staging ref>`, then `npx supabase db push`; deploy
     changed edge functions to staging.
   - Web: the Vercel preview deployment of the merged commit.
   - Phones: a change to JavaScript only goes out with `eas update --channel staging`. A native change
     (a new native package, a config plugin in `app.json`, an Expo SDK upgrade) needs a new build:
     `eas build --profile staging`.
4. **Test on staging.** Log in on every portal with the test number, place and deliver one order end to
   end (seal scan at pickup and at the door), pay with a Paystack test card, refuse a broken seal and see
   the refund, import `sample.csv` and approve a student in the ICTC console, and check Sentry receives a
   test error tagged `staging` with nothing personal in it. The payment checklist is in
   `supabase/README.md` → "Test-mode checklist".
5. **Production.** In this order: make sure a fresh backup exists before a risky migration (Pro keeps
   daily backups under Database → Backups; `npx supabase db dump` takes one by hand), `npx supabase db push`
   to the production project, deploy the edge functions, promote the web deployment to production in
   Vercel, then `eas update --channel production` (or `eas build --profile production` and `eas submit`)
   for phones.
6. **Watch.** Keep an eye on Sentry (environment `production`) for the first hours.
7. **Roll back** if needed: the web, by promoting the previous deployment in Vercel; phones, by
   republishing the previous update (`eas update:republish`); the database, with a new migration that
   undoes the change (migrations only go forward).

Phones keep running the old JavaScript until they fetch the update, and app-store builds take days to
reach everyone. So a migration must keep the previous app version working: add columns and functions
first, ship the app that uses them, and remove old ones in a later release.

## What you need to create

In this order; each step says what Campus Hub needs from it.

1. **Supabase**: an organisation with two projects, `campus-hub-staging` (Free) and
   `campus-hub-production` (Pro). For each: the project ref, URL and anon key; then the steps in
   `supabase/README.md` → "Going live", on staging first.
2. **Paystack**: one business account. Test mode works at once (staging). Live mode (production) needs
   Paystack's compliance review: CAC registration documents, the directors' BVN and ID, a settlement
   account in the business's name, and the terms, privacy and refund pages. Turn on Transfers and turn
   off transfer OTP (see `supabase/README.md` → Payments).
3. **Termii**: an account, credit, and an approved sender ID (`CampusHub`); approval can take a few days,
   so ask early.
4. **Sentry**: an account, an organisation and one project (platform: React Native), then
   - copy the project's **DSN** (Project Settings → Client Keys) into `EXPO_PUBLIC_SENTRY_DSN` for
     staging and production;
   - in Project Settings → Security & Privacy, keep **Data Scrubber** and **Use Default Scrubbers** on,
     turn on **Prevent Storing of IP Addresses**, and add `phone`, `email`, `code`, `seal`, `pickup_code`
     and `token` to **Additional Sensitive Fields**. The app already scrubs before sending
     (`src/lib/monitoring.ts`); this is a second net on Sentry's side;
   - later, for readable stack traces: an organisation auth token (see below).
   The free Developer plan is enough to start.
5. **Expo (EAS)**: an Expo account, then `npx eas-cli@latest init` (writes the project id into
   `app.json`) and `npx eas-cli@latest build:configure` (creates `eas.json`; make its build profiles look
   like the one below). Set each environment's variables on the project's Environment variables page at
   expo.dev (or with the `eas env` commands). Store accounts: Apple Developer Program for TestFlight and
   the App Store, Google Play Console for Android.
   Over-the-air updates need `expo-updates`: `npx eas-cli@latest update:configure` installs it and sets
   the runtime version.
6. **Vercel**: a project connected to the GitHub repository (`vercel.json` is ready: `npm ci`,
   `npx expo export --platform web`, `dist/`), the Preview and Production environment variables from the
   tables above, and the campus domain (a `staging.` subdomain for previews if you want a fixed address).
7. **GitHub** (optional): protect `prototype/student-ordering` (later `main`) so a merge needs the CI check
   to pass. CI skips pushes that change only Markdown or `docs/`, so a docs-only pull request would wait
   for a check that never comes; mark the check required only if that's acceptable.

### `eas.json` build profiles

```json
{
  "build": {
    "development": { "developmentClient": true, "distribution": "internal", "environment": "development" },
    "staging": { "distribution": "internal", "environment": "preview", "channel": "staging", "android": { "buildType": "apk" } },
    "production": { "environment": "production", "channel": "production", "autoIncrement": true }
  }
}
```

`development` needs `expo-dev-client`, added when the app outgrows Expo Go (native crash reports from
Sentry, for one, only work in a real build). The `channel` names are what `eas update --channel …`
targets.

## Error monitoring: turning it on

Monitoring is built in and off (`src/lib/monitoring.ts`, called once from the root layout). It starts
only when `EXPO_PUBLIC_SENTRY_DSN` has a value; without one the Sentry SDK isn't even in the bundle.
When on, it reports crashes and unhandled errors on web, Android and iOS, with release health (crash-free
sessions). It sends no screenshots, view hierarchy, session replays, performance traces or Sentry Logs
(this SDK turns Logs on by default, so the app switches them off), and `sendDefaultPii` is off. Before
anything leaves the phone:

- phone numbers, emails, pickup and handover codes, seal numbers, tokens, keys and Expo push tokens are
  blanked;
- a link that works as a key on its own keeps only its host. These are signed storage and playback links
  (`token=`, `Signature=`, `X-Amz-Signature=`, `sig=`; Mux's upload link is one of them) and one-time
  upload links (Cloudflare's `upload.videodelivery.net/…`, any host named upload or uploads);
- text is cut at 2,000 characters first, so scrubbing a very long log line can't stall the app;
- the user is cut down to an id.

If Logs are ever turned on, they're scrubbed the same way (`beforeSendLog`); tracing and replays would
need scrubbing of their own. Crashes in native code (Android or iOS, not JavaScript) are sent by
Sentry's native layer, which doesn't run that scrubber. They carry stack frames, device details and the
breadcrumbs (already scrubbed when they were recorded), and Sentry's server-side scrubbing settings are
what covers them (see [What you need to create](#what-you-need-to-create), step 4).

1. Set `EXPO_PUBLIC_SENTRY_DSN` (and `EXPO_PUBLIC_SENTRY_ENVIRONMENT=staging` for staging) in EAS and
   Vercel. The next build or update reports errors.
2. Check it on staging: a test error appears under the `staging` environment with its message scrubbed.

Stack traces from those builds are minified until source maps are uploaded. To get readable ones:

1. Add Sentry's config plugin to the `plugins` in `app.json`:
   `["@sentry/react-native/expo", { "url": "https://sentry.io/", "organization": "<org slug>", "project": "<project slug>" }]`.
   It isn't there yet on purpose: without an organisation and project it prints a warning on every Expo
   command, and an iOS release build fails when it can't upload.
2. Add a `metro.config.js` that uses `getSentryExpoConfig(__dirname)` from `@sentry/react-native/metro`,
   so bundles and source maps share debug ids.
3. Create a Sentry organisation auth token and set `SENTRY_AUTH_TOKEN` (secret), `SENTRY_ORG` and
   `SENTRY_PROJECT` in the EAS `preview` and `production` environments. Release builds then upload
   their source maps and debug symbols; debug builds skip it. `SENTRY_DISABLE_AUTO_UPLOAD=true` turns the
   upload off for a build.
4. After each `eas update`, upload that update's source maps: `npx sentry-expo-upload-sourcemaps dist`.
5. Web: export with `--source-maps`, upload the maps from `dist/` with `sentry-cli` in the Vercel build,
   and delete the `.map` files before they're served. Follow Sentry's current guide for the exact command.
