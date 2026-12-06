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
| Portal log-in | `/login?portal=student\|staff\|vendor\|runner` | One page for every portal: pick a portal, phone + code. The session is kept per portal in the browser, and each portal's Log out returns to the website. |
| Guest mode | `/guest` | Visitors, parents and people seeking admission explore without an account. The guest home has the campus map (pick a place to see the walk from the gate), what's on and where to eat; the Market's Shop and Stores and every event page are open too. Chats, the feed, the library and the student market show a friendly "for verified students" screen, and ordering and tickets ask them to join (the cart is kept). Ways in: "Look around as a guest" on the website, "Just visiting?" on the log-in page, "Just looking?" on the phone welcome screen. |
| Staff portal | `/staff`, `/join/staff` | Lecturers and university staff order like students — same Market, checkout and tracking — but to their office (office drop spots, standard fees, no student plans). Lecturers also post to their class groups (official mark; students get a notification), share course material straight into the E-Library, answer office-hour requests and check the notes students upload before they go live. Staff apply with a staff ID and an @rsu.edu.ng email. On phones: Profile → Staff portal (prototype). |
| Ops console | `/ops`, `/login?portal=ops` | The Campus Hub team's back office (a hidden "Team" portal, desktop and phone). Live orders across campus: refund in full (a second tap confirms), give a delivery to a closer runner, message the student. Incidents: broken seals and late or wrong orders, with the runner paused or cleared. Verification queues for student IDs, runners, vendors and staff, where every check must be ticked to approve. Anonymous reports: take down posts, clips and comments, or suspend an account, and it disappears from the app. Plus the support inbox, daily payouts with failed-payout retries, and campus settings (pause deliveries with a reason; a notice on every student's home). Actions reach the student app live. |
| CaChi HQ | `/hq`, `/login?portal=hq` | The company console above every campus (hidden like ops, in CaChi's own colours). Every campus at a glance; chapters (add a school, pilot, go live, pause with a reason); feature flags per campus with rollout shares, which hide the feature in the student app; every account with roles, console access and suspensions; versioned fee, commission and runner-share settings with review and history (not live yet); payments, refunds and payouts; vendor and runner approvals and badges; moderation queues and appeals; company banners and withdrawing a campus announcement; service health, app minimum versions and the audit log of every HQ action. Sample data until the backend is live. |
| Runner portal | `/runner` | Go online, offer to take jobs (the student picks), scan the bag's seal at pickup, get paid when the student scans it at the door (code as a fallback), no-show after 10 min, badge level and share, wallet and withdraw. |
| Join as a runner or vendor | `/join/runner`, `/join/vendor` | Applications with next steps; payout accounts are added after verification. |
| Sign-up & verification | `/onboarding/*` | Phone + code (SMS or WhatsApp), school email or matric + ID review, profile, interests, auto-joined spaces. Profile → Sign out replays it. |
| Home | `/` | Smart pre-order around your timetable, trending, events, deals. Desktop has a bento layout and side rail. |
| Feed | `/feed` | Stories, posts, polls, events, listings, trending; `?tag=` filters. |
| Clips | `/clips` | Short campus videos (the Posts \| Clips switch in Feed): swipe up, tap for sound, double-tap to like, comments, save, send to a chat, "Order from …" on vendor clips, topic filters, post your own from the camera (or pick a video on the web). Only the clip on screen and its neighbours load; Data Saver waits for a tap and phones get the 360p file. `?start=` opens at a clip. |
| Product page | `/product/[id]` | A product inside its seller's store: photos, price and discount, condition (New / UK-used / Used), stock, specs, delivery and escrow promise, then more from the same shelf and store. |
| Market | `/market`, `/vendor/[id]`, `/checkout`, `/order/[id]`, `/orders` | **Shop** (product-first: a mall front with deals and a row per department, then department, shelf, condition, deals and open-now filters), **Stores** and **Students** tabs (`?tab=stores|students`, `?category=`, `?shelf=`). One cart per store; each checks out as its own delivery. Orders track live; payment is held until the student confirms. Deliveries: choose your runner or "Pick for me", scan the seal at the door (or refuse a broken seal for a full refund), rate the runner. Pickups: show a 4-digit code. |
| Student selling | `/sell`, `/listing/[id]` | Verified students list items; "Buy safely" holds the money until the meet-up code. |
| Chats | `/chats`, `/chat/[id]`, `/chat-info/[id]`, `/community/[id]` | WhatsApp-style DMs, groups, communities, contacts, contact & group info. Polls, @mentions, files, campus locations (live for a while), cards for Campus Hub links, select several messages, message info (read by), chat lists (Classes, Hostel, Clubs, Business or your own), message requests with scam warnings, Data Saver tap-to-download, and privacy (last seen, read receipts, who can message you). |
| Events | `/events`, `/event/[id]`, `/tickets`, `/ticket/[id]` | Tiers, quantity, e-tickets with a QR-style code that open offline. |
| Dues | `/dues/[id]` | Departmental/faculty dues with breakdown, paid count, published spending and instant receipt. |
| Library | `/library`, `/library/[id]`, `/library/read/[id]` | Past questions, notes and textbooks by course: search, saves, offline downloads, uploads checked by lecturers and class reps, reporting, and AI summaries, flashcards and quizzes. Open to every verified student. |
| Search | `/search` | One box across vendors, dishes, events, listings, communities, people, library and posts. |
| Notifications | `/notifications` | Campus, social, order and account alerts with deep links and alert preferences. |
| Plans | `/plans` | Free / Plus ₦800 / Max ₦2,000 (or by semester), savings calculator, comparison, FAQ. |
| Profile | `/me` | Plan, settings, network clock, Data Saver, vendor dashboard switch. |
| Vendor dashboard | `/business/*` | Live orders and handover, menu & stock, opening hours per day, ads, payouts. |

## How the money works (encoded in `src/lib/pricing.ts` and `src/data/plans.ts`)

- **Buyers** pay a small service fee per order: ₦50 under ₦2k, ₦100 under ₦5k, ₦150 above. The same fee applies to paid event tickets and student listings.
- **Plus** waives it from ₦3k and takes ₦100 off delivery; **Max** waives it always and includes 8 free deliveries a month, then ₦100 off like Plus (`MAX_FREE_DELIVERIES`).
- **Vendors and organisers** pay a 6% commission from their payout; students never pay more because of their plan.
- **Campus Runners are paid by Campus Hub, never by vendors.** The delivery fee is part of what the student pays up front; runners keep 85% of it, 88% at Gold and 90% as a Campus Legend (`BADGES` in `src/data/runners.ts`), plus all tips and ₦150 if a student doesn't show after 10 minutes. On a Max free delivery Campus Hub pays the runner in full.
- **Escrow**: orders, listings and tickets are paid up front and released only when the buyer confirms: a 4-digit code at pickup or a meet-up, or the event happening. Notifications never show that code.
- **Delivery safety (the seal)**: the vendor closes every delivery bag with a numbered, tamper-evident seal (QR + number). The runner scans it at pickup, which logs the bag to them; the student checks it is unbroken and scans it at the door, which pays the vendor and the runner in the same moment. A broken or missing seal means the student refuses the bag, gets a full refund, and the runner is paused while the trip is reviewed. Food and drinks only go with Trusted runners or above.
- **Runner choice**: nearby runners are notified and offer to take a job; the student sees the best five (photo, rating, badge) and picks one, or leaves "Pick for me" on (favourites first, then badge, rating, distance). No pick in 60 seconds and we choose. Badges need drops, rating and a clean record; a confirmed seal incident drops a runner back to New.
- **Vendor ads** are monthly plans plus optional boosts (see `/business/ads`).

## Project layout

```
src/
  app/              routes (Expo Router); _layout.tsx files are navigators
  components/
    ui/             design-system pieces: Text, Button, Field, Toggle, Icon, Photo, Stripes…
    web/            desktop shell: sidebar, top bar, Page, Grid, side rails
    business/       vendor dashboard pieces
    chat/ clips/ feed/ events/ listings/ library/ onboarding/ pay/ plans/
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

- **Student listings:** buyers pay the normal service fee and sellers pay nothing. Decide whether sellers should pay a small commission once listings take off.
- **Dues:** the association absorbs Campus Hub's fee so students pay the exact amount. Confirm with a pilot department.

## Next: the backend

The prototype's stores map one-to-one to the services we need: auth + student verification, orders with escrow and payouts (Paystack/Flutterwave), chat (WebSocket with offline queue), media uploads with server-side compression, events/tickets with signed QR codes, notifications (push + in-app), search, and the vendor dashboard APIs.
