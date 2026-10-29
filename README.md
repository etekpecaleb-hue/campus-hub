# Campus Hub — by CaChiCloud (C3)

One app for a Nigerian campus. Students order food and services from campus vendors (pickup or delivery, tracked live), chat like WhatsApp, join their department, hostel and club communities, buy event tickets, pay association dues, sell to each other safely, and read every past question in the e-library. Vendors get their own dashboard with orders, menu, opening hours, ads and payouts.

It runs on **web, Android and iOS from one codebase** (Expo + React Native) and is built for bad networks: light images, queued messages, offline tickets and network time instead of the phone's clock.

> **Status: front-end prototype.** Every screen works end to end, but data is mocked in `src/data` and lives in memory (a page reload resets it). Payments, SMS codes, uploads and maps are simulated. There is no backend yet.

## Run it

```bash
npm install
npm run dev          # web at http://localhost:8081
npx expo start       # phones via Expo Go (scan the QR code)
```

| Script | What it does |
| --- | --- |
| `npm run dev` | Expo dev server, opens the web build |
| `npx tsc --noEmit` | Type-check (do this before every commit) |
| `npm run lint` | ESLint via `expo lint` |
| `npm run icons` | Regenerate the icon set after using a new Ionicons name |

## What's in the app

| Area | Routes | Notes |
| --- | --- | --- |
| Website | `/welcome` | The landing page. On the web, opening the site (`/`) shows it until a student logs in. Has log-in buttons for all three portals, how payment works, runner earnings and vendor pricing. |
| Portal log-in | `/login?portal=student\|vendor\|runner` | One page for all three portals: pick a portal, phone + code. The session is kept per portal in the browser, and each portal's Log out returns to the website. |
| Runner portal | `/runner` | Go online, accept jobs, pick up the sealed bag, take the student's code at the door (pays runner and vendor together), no-show after 10 min, wallet and withdraw. |
| Join as a runner or vendor | `/join/runner`, `/join/vendor` | Applications with next steps; payout accounts are added after verification. |
| Sign-up & verification | `/onboarding/*` | Phone + code (SMS or WhatsApp), school email or matric + ID review, profile, interests, auto-joined spaces. Profile → Sign out replays it. |
| Home | `/` | Smart pre-order around your timetable, trending, events, deals. Desktop has a bento layout and side rail. |
| Feed | `/feed` | Stories, posts, polls, events, listings, trending; `?tag=` filters. |
| Market | `/market`, `/vendor/[id]`, `/checkout`, `/order/[id]`, `/orders` | **Vendors** and **From students** tabs (`?tab=students`). Orders track live; payment is held until the buyer gives the vendor a 4-digit code. |
| Student selling | `/sell`, `/listing/[id]` | Verified students list items; "Buy safely" holds the money until the meet-up code. |
| Chats | `/chats`, `/chat/[id]`, `/chat-info/[id]`, `/community/[id]` | WhatsApp-style DMs, groups, communities, contacts, contact & group info. |
| Events | `/events`, `/event/[id]`, `/tickets`, `/ticket/[id]` | Tiers, quantity, e-tickets with a QR-style code that open offline. |
| Dues | `/dues/[id]` | Departmental/faculty dues with breakdown, paid count, published spending and instant receipt. |
| Library | `/library`, `/library/[id]`, `/library/read/[id]` | Past questions and notes, offline downloads (5/month on Free), AI study help on Max. |
| Search | `/search` | One box across vendors, dishes, events, listings, communities, people, library and posts. |
| Notifications | `/notifications` | Campus, social, order and account alerts with deep links and alert preferences. |
| Plans | `/plans` | Free / Plus ₦800 / Max ₦2,000 (or by semester), savings calculator, comparison, FAQ. |
| Profile | `/me` | Plan, settings, network clock, Data Saver, vendor dashboard switch. |
| Vendor dashboard | `/business/*` | Live orders and handover, menu & stock, opening hours per day, ads, payouts. |

## How the money works (encoded in `src/lib/pricing.ts` and `src/data/plans.ts`)

- **Buyers** pay a small service fee per order: ₦50 under ₦2k, ₦100 under ₦5k, ₦150 above. The same fee applies to paid event tickets and student listings.
- **Plus** waives it from ₦3k and takes ₦100 off delivery; **Max** waives it always and makes delivery free.
- **Vendors and organisers** pay a 6% commission from their payout; students never pay more because of their plan.
- **Campus Runners are paid by Campus Hub, never by vendors.** The delivery fee is part of what the student pays up front; runners get 85% of it (plus all tips, and ₦150 if a student doesn't show after 10 minutes).
- **Escrow**: orders, listings and tickets are paid up front and released only when the buyer hands over a 4-digit code (or the event happens). For deliveries the vendor gives the sealed bag to the runner with no code; the student's code at the door pays the vendor and the runner in the same moment. Notifications never show that code.
- **Vendor ads** are monthly plans plus optional boosts (see `/business/ads`).

## Project layout

```
src/
  app/              routes (Expo Router); _layout.tsx files are navigators
  components/
    ui/             design-system pieces: Text, Button, Field, Toggle, Icon, Photo, Stripes…
    web/            desktop shell: sidebar, top bar, Page, Grid, side rails
    business/       vendor dashboard pieces
    chat/ feed/ events/ listings/ library/ onboarding/ pay/ plans/
  data/             mock data (vendors, people, communities, events, dues, plans…)
  store/            zustand stores (cart, orders, chats, events, listings, notifications…)
  lib/              pure logic: pricing, network clock, opening hours, search, events
  hooks/            useLayout, useNow, useLiveVendor, useUpcomingEvents
  theme/            colour tokens (Ember orange family), gradients, fonts
scripts/build-icons.mjs   generates the icon subset from ionicons
```

Read **CLAUDE.md** before changing code — it lists the rules that keep the app correct (network time, store selectors, typed routes, icons, web quirks).

## Deployment

The code lives in a private GitHub repository (`etekpecaleb-hue/campus-hub`). `vercel.json` is ready for a static web deploy (`npx expo export --platform web` → `dist/`), but no Vercel project is connected yet, on purpose.

## Open product decisions

- **Max's free delivery is uncapped.** A student with two deliveries a week saves about ₦3,900/month in delivery fees against a ₦2,000 plan, so C3 would be paying runners the difference. Consider capping free deliveries (e.g. 8 a month) or pricing Max nearer ₦3,000.
- **Student listings:** buyers pay the normal service fee and sellers pay nothing. Decide whether sellers should pay a small commission once listings take off.
- **Dues:** the association absorbs Campus Hub's fee so students pay the exact amount. Confirm with a pilot department.

## Next: the backend

The prototype's stores map one-to-one to the services we need: auth + student verification, orders with escrow and payouts (Paystack/Flutterwave), chat (WebSocket with offline queue), media uploads with server-side compression, events/tickets with signed QR codes, notifications (push + in-app), search, and the vendor dashboard APIs.
