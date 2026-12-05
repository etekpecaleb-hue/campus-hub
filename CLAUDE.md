# Working on Campus Hub

Read AGENTS.md first (Expo SDK rules: use versioned docs, `npx expo install` for Expo packages). This file adds the project's own rules. README.md explains the product and layout.

## Verify every change

1. `npx tsc --noEmit` must pass.
2. `npm run lint` must pass.
3. Check the screen in the browser at desktop (1440×900) **and** phone (375×812) size. Desktop is `isDesktop` from `useLayout()` (web and width ≥ 900); many screens have separate desktop and phone layouts.
4. Commit with a descriptive message and push to the private GitHub repo. Don't deploy anywhere else without asking.

## CI

Every push to GitHub runs `.github/workflows/ci.yml`, one job of about 2 minutes: it generates the typed routes with `npx expo customize tsconfig.json` (works locally too, no dev server needed), then runs `npx tsc --noEmit`, `npm run lint`, `npm test`, `npm run db:test`, `npm run payments:test` and `npm run functions:check`. Pushes that change only Markdown or `docs/` skip it, and a newer push cancels the older run on the same branch. A pull request shows its branch's push run; only pull requests from forks get a run of their own.

- **Reading a failure:** `gh run list --branch <branch>`, then `gh run view <run id> --log-failed` (or open the run on GitHub and expand the red step). Every check runs even when an earlier one fails, so one run lists all the problems. Reproduce with the same command locally.
- **Error monitoring** is Sentry in `src/lib/monitoring.ts`, started once from the root layout and off until `EXPO_PUBLIC_SENTRY_DSN` is set. It blanks phone numbers, emails, codes, seals and tokens before anything is sent; name new private fields so its rules catch them (or extend the rules and their tests). Don't import Sentry anywhere else. Stages, keys and switching it on: `docs/staging.md`.

## Rules that keep the app correct

- **Time comes from the network, not the phone.** Store timestamps as `Date.now()` (device ms). Display them with `clockTime()` / `timeAgo()` from `lib/format`, which go through `toTrusted()` and `zonedDate()` in `lib/clock`. For "now" in components use `useNow()`; in logic use `trustedNow()` / `zonedDate()`. Never format `new Date()` directly. Countdowns that only need elapsed time may use timers.
- **Zustand selectors return primitives or existing references.** `useStore((s) => s.items.filter(...))` creates a new array every render and loops forever. Select the array, then derive outside, or select a number/boolean (see `useUnreadNotifications`).
- **New route files need a dev-server restart.** Typed routes (`.expo/types/router.d.ts`) only regenerate on start. After adding a file under `src/app/`, restart `npm run dev`, wait until the new path appears in that file (and stray entries like component file names disappear), then run tsc.
- **Icons are a generated subset.** `IconName` comes from `src/components/ui/icons.generated.ts`. If tsc says an icon name isn't assignable, run `npm run icons` (it scans `src/` for Ionicons names). Don't import `@expo/vector-icons` — that brings back the 390 KB font.
- **Money:** format with `naira()`. Fees come only from `lib/pricing` (`serviceFeeFor`, `buyerFee`, `quote`), so checkout, tickets and listings stay in sync. **There are no student subscription plans** (Campus Hub runs under an agreement with the university): everyone pays the same per-order fees, and the library, AI study help and Data Saver are open to every verified student. Vendor ad plans (`business/ads`) are separate and stay.
- **Never put a handover/pickup code in a notification or toast** — they show on lock screens.
- **Runners are paid by Campus Hub when the student confirms the delivery, never by vendors.** The student scans the bag's seal (or the runner enters their code as a fallback). Use `runnerPay(fee, BADGES[tier].share)` / `myPay()`; tiers live in `data/runners`. A delivery goes `ready → with_runner → completed` in the vendor dashboard.
- **Delivery seals:** every delivery has a seal number (`order.seal`). The runner scans it at pickup and the student scans it at the door; a broken seal ends in `refuseDelivery` (status `refunded`), never a payout. Food and drinks (`isEdible`) only go to Trusted runners and above.
- **The campus mall:** stores sit in departments (`categories` in `data/vendors`) with shared shelves; every store section has a `shelf` id, which is how its products reach the Market. `products` is the static list; screens use `useMarketProducts()` / `useStoreMenu(vendor)` (hooks/use-store-menu), which layer the vendor dashboard's edits on top (`applyEdits` in lib/store-menu). Goods departments show photo grids and product pages (`/product/[id]`); food and services keep menu rows.
- **One cart per store** (`store/cart`): `add(vendorId, itemId)`, `decrement(vendorId, itemId)`, `clear(vendorId)`; checkout takes `?vendor=`. Never merge stores into one order: one order is one store, one runner, one sealed bag.
- **React Compiler rules (enforced by lint):** write Reanimated shared values with `.set(...)`, not `.value =`; copy URL params into state with `useOnChange` (hooks/use-on-change) instead of an effect; never call `Date.now()` or read refs during render.
- Keep non-route code out of `src/app/` (only default-exported screens there).
- **Backend (`src/lib/backend`):** the app is in mock mode until `.env.local` has Supabase keys (`.env.example`); keep both paths working and mock identical to the prototype. Sign-in goes through `auth` (never import `@supabase/supabase-js` or `lib/backend/client` in screens); live data through `database(portal)` behind `isLive`. Portals and the roles that open them live in ONE table, `PORTAL_ACCESS` in `lib/backend/portals.ts`: add a portal there. `npm test` (unit), `npm run db:test` (SQL) and `npm run functions:check` cover it; `supabase/README.md` → "Going live" is the switch-on runbook.
- **Portals and sessions:** `store/session` keeps one sign-in per portal (student, staff, vendor, runner, plus the university's own `ictc` and `sug` portals at `/ictc` and `/sug`, built from `components/office`), saved in localStorage on the web. On the web, Home (`/`) redirects to `/welcome`, `/business`, `/runner` and `/staff` redirect to `/login?portal=…` until signed in. Phones skip the website (student starts signed in). Full-screen routes are listed in `FULL_SCREEN` in `components/web/app-shell.tsx`.
- **Guest mode:** `/guest` turns on `session.guest` (`enterGuest` / `leaveGuest`; read it with `useGuest()`) for visitors exploring without an account. Guests get `GuestHome` on `/`, the Market's Shop and Stores tabs, events and the campus map, and the Profile tab becomes Join. Student-only routes (feed, chats, library, student market, checkout, orders, tickets, search, alerts) show `GuestLock` over the screen; the list lives in `components/guest/guest-lock.tsx`, so add new student-only routes there. Logging in to the student or staff portal ends guest mode.
- **Who is buying:** lecturers and staff (staff portal) shop the same Market, checkout and orders as students. `session.as` says which account the shared app is showing; read it through `useAccount()` (hooks/use-account) for the name, role line and delivery spots (`officeSpots` for staff, `dropSpots` for students; look any spot up with `spotById`). Don't assume the buyer is the student in shared screens: staff pay the same fees and have no student timetable.

- **Announcements:** the ICTC portal sends for the university (or ICTC), the SUG portal for the undergraduate or postgraduate union (its programme is locked). Each has an `Audience` (programme + whole school / levels / faculties / departments); students only see matches via `isForStudent` (lib/announcements) through `useMyAnnouncements()`. Faculty/department lists and reach numbers in `data/announcements` and `lib/announcements` are SAMPLES until the ICTC connects student records.
- **Student tabs:** Home, Notices (`/announcements`), Feed, Market, Map (`/map`, `components/map/map-tab`), Library, Chats. The phone bar tightens with 6+ tabs and shows only the selected icon under 390px wide; the desktop sidebar lists Announcements and Campus map too. Guests get Map but not Notices.
- **Trends** is the short-video feed (route `/trends`; code still calls the items clips: `data/clips`, `components/clips`).
- **CaChi HQ** (`/hq`, `/login?portal=hq`, hidden like `ops`) is the company console above every campus, in `components/hq` with state in `store/hq`. It wears CaChi's identity: it wraps itself in `ThemeScope` with `COMPANY_SCOPE` (theme/company), so design-system components turn CaChi blue there; campus screens never set it. Every HQ action writes an audit entry (the `commit` helper in `store/hq`); destructive ones go through `ConfirmSheet` with a reason.
- **Feature flags:** HQ switches features per campus (`data/features`, `store/platform`, persisted and shared between tabs on the web). Gate new student features with `useFeature(key)` (hooks/use-feature): hide the entry points, and add the route to `ROUTES` in `components/feature-off.tsx` so a direct link shows `FeatureOff`. Money settings in HQ (`lib/platform-settings`) are versioned but not live yet: pricing still comes from `lib/pricing`.

## Building UI

- Use the design system: `Text` (variants), `Button` (`brand` = the one hero action), `Field`, `Toggle`, `Chip`, `Segmented`, `Card`, `Badge`, `Photo`, `Avatar`, `ArtTile`, `Stripes`; payments use `PaymentPicker` + `PaymentOverlay`; seal scans use `ScanSheet`; runners use `RunnerAvatar`, `RunnerBadge`, `RunnerOffers`.
- Sheets that can open from inside a card or list (like `ScanSheet`) render in a `Modal` so they cover the whole screen.
- **Calm motion — no bounce.** Springs and pop-in zooms made people dizzy. Use timing animations only: `FadeIn` / `FadeInDown` / `SlideInDown` with `.duration(220)` (no `.springify()`, no `ZoomIn`, no `withSpring`), `LinearTransition.duration(220)` for layout changes, and short eased `withTiming` for presses. No looping movement; only tiny status indicators (pulse dot, typing dots, caret) may loop.
- **Glass look:** floating chrome (tab bar, web sidebar and top bar, sheets, toasts, round buttons) uses `Glass` from `components/ui/glass` — Liquid Glass on iOS 26+, a blurred panel on the web, a frosted tint without blur on Android and older iPhones. `Screen` paints `AmbientGlow` behind every screen so the glass has colour to catch. `t.surface` is frosted on web and iOS and solid on Android; use `t.surfaceSolid` for menus and popovers that sit over other content. A sheet gets a bare `<Glass variant="sheet" bare style={StyleSheet.absoluteFill} />` behind its content and `overflow: 'hidden'`.
- Colours come from `useTheme()` tokens (light and dark), which are built from the campus chapter in `theme/chapter.ts` (RSU: crest green, ribbon purple, navy, white, gold striped edges). Never hard-code a brand hex; another campus is a new chapter entry. Gradients: `brandGlow`, `inkGlow`, `gradients.*`; texture: diagonal `Stripes` and the gold `GoldEdge`. The school lockup is `ChapterLogo` (components/brand/chapter-logo), always shown with `ByCaChi` on the same screen.
- **CaChi blue means "Campus Hub vouches for this."** Use `trust` / `trustSoft` (Badge tone `trust`) for verified marks and badges (`AuthorMark`), money held until you confirm, seals, and privacy or security notes. Never for buttons, highlights or decoration: the chapter green sells, blue reassures. The company byline is `ByCaChi` (components/brand/cachi); it follows the brand guide in `assets/brand/cachi-cloud/BRAND.md` (the small mark, without "C3", under 40 px). **The CaChi mark is never recoloured** — only CaChi blue or white, and the app icon is the official `cachi-cloud-app-icon.svg` as-is; school colours never go on it.
- Photos: `Photo` with the display size in `requestWidth/Height` (it asks the CDN for that size and drops quality in Data Saver mode).
- Desktop pages: `Page` + `PageHeader` + `Grid`. Full-screen flows (`/onboarding`, `/business`) are excluded from the student shell in `components/web/app-shell.tsx`.

## React Native Web gotchas we've hit

- `flex: 0` becomes a `0%` basis on web and collapses the element. Use `flexGrow: 0, flexShrink: 1, flexBasis: 'auto'`.
- An absolutely positioned background paints over a bare `<svg>` that comes after it. `Icon` wraps its SVG in a `View` for this reason.
- `autoFocus` is lost when a screen mounts mid-transition. Focus in an effect after ~300 ms (see `CodeInput`).
- expo-image's fade relies on repaint timing. `Photo` disables the transition on web.
- Windows has no flag emoji (🇳🇬 shows as "NG"). Draw flags with Views.
- react-native-web's `Switch` paints a teal thumb. Use `Toggle`.
- An entering animation owns `transform`. Put rotations/scales on an inner view.

## Browser checks in the desktop app

The preview pane is often hidden, which slows animations and can return stale screenshots. Pass a `scale` (e.g. 0.99) to screenshots to get a fresh frame, wait a few seconds after navigation, and prefer DOM reads (`get_page_text`, `javascript_tool`) to confirm state. A full page load resets all in-memory stores, so test multi-step flows with in-app navigation.
