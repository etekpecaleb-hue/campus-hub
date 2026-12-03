# Unfinished buttons

Every button that still only shows a message instead of doing its job, found by searching for
toast-only handlers (31 October 2026). Tick items off as they're built. Things that need the real
backend (Supabase, Paystack, calls over the network) are listed last — their screens can still be built.

## Camera

- [x] Snapchat-style filters: 11 looks, swipe the photo or tap a thumbnail; the look follows the photo into posts, chats and stories
- [x] Time and date stickers

## Sharing (said "link copied" but copied nothing)

Now opens the phone's share sheet (WhatsApp and the rest); browsers without one copy the link.

- [x] Profile link (`me.tsx`)
- [x] Event link (`event/[id].tsx`)
- [x] Listing link ×3 (`listing/[id].tsx`)
- [x] Product link (`product/[id].tsx`)
- [x] Storefront link ×2 (`vendor/[id].tsx`)
- [x] Contact card, group invite link (`chat-info.tsx`)
- [x] Community invite and community link (`communities.tsx`)

## Feed

- [x] Comments: open, read, write, like and reply (`post-card.tsx` ×2, "View all comments")
- [x] Story replies and reactions go to the person's DM (typing pauses the story) (`stories.tsx`)

## Chats

- [x] The message box stays above the keyboard on phones
- [x] Voice and video call screens (conversation header, chat info for people and groups, order runner call)
- [x] Search inside a chat (chat info for people and groups)
- [x] Profile photo full screen (`chat-info.tsx`)
- [x] New groups, add members, group permissions (who sends, edits, adds; approve joins), invite link (`chat-info.tsx`)
- [x] Report a person or group with reasons (`chat-info.tsx`)
- [x] Message the admins of an announcement channel (`conversation.tsx`)
- [x] Create a community (`communities.tsx`)
- [x] Mute or unmute every chat in a community (`communities.tsx`)
- [x] Invite a contact — the share sheet offers SMS and WhatsApp (`contacts.tsx`)

## Profile

- [x] Edit profile: name, photo, bio, hostel (`me.tsx`)
- [x] Payment methods (`me.tsx`)
- [x] Safety & help centre: blocked people, report a problem, safety tips, campus security (`me.tsx`)

## Orders

- [x] Support chat ×2 (`order/[id].tsx`)
- [x] Chat with any runner, not only Emeka (`order/[id].tsx`)
- [x] Add a photo to a problem report (`order/[id].tsx`)
- [x] "I feel unwell": call 112 or chat with support, who pass details to the clinic (`order/[id].tsx`)

## Events and tickets

- [x] Directions: the walking route on the campus map, and Google Maps (`event/[id].tsx`, `ticket/[id].tsx`)
- [x] Add to calendar (Google Calendar, campus time zone) (`ticket/[id].tsx`)
- [x] Transfer a ticket to a friend (`ticket/[id].tsx`)
- [x] Dues receipt as PDF (`dues/[id].tsx`)

## Library

- [x] Downloads for offline reading (`library.tsx`)
- [x] Upload a document (and scanned pages) for review (`library.tsx`)

## Vendor portal

- [x] Notifications bell: new orders, reviews, payouts (`business/shell.tsx`)
- [x] Invite staff with a role (`business/payouts.tsx`)
- [ ] Change payout account — needs a PIN and a BVN check, so it waits for the backend (`business/payouts.tsx`)

## Website

- [x] Footer: About CaChiCloud opens cachicloud.com; Privacy and Terms pages (plain-language drafts — have a lawyer review them before launch)

## Needs the backend (Phase 2)

The database for all of this is written and tested (`supabase/`, `npm run db:test`, 4 December 2026):
orders priced on the server, sealed deliveries, escrow, payouts, tickets, announcements and every
table's security rules. Still to do: a Supabase project (or ICTC servers), the Paystack server
function, the ICTC student-records link, then wiring each screen to the database.

- Paying for orders, tickets and dues — Paystack (database side done: `create_payment`, `record_payment`)
- Instant withdrawals and payout accounts (`business/payouts.tsx`, `runner.tsx`) — Paystack transfers
- Calls over the network — the screens above are built first, then WebRTC
- Resending the school email link, the "not at your school yet" waitlist (`onboarding/school.tsx`)
