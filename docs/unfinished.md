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
- [ ] Story reactions go to the person's DM (`stories.tsx`)

## Chats

- [x] The message box stays above the keyboard on phones
- [ ] Voice and video call screens (conversation header, chat info for people and groups, order runner call)
- [ ] Search inside a chat (chat info for people and groups)
- [ ] Profile photo full screen (`chat-info.tsx`)
- [ ] Add members, group admin settings, invite link (`chat-info.tsx`)
- [ ] Report a person or group with reasons (`chat-info.tsx`)
- [ ] Message the admins of an announcement channel (`conversation.tsx`)
- [ ] Create a community (`communities.tsx`)
- [x] Mute or unmute every chat in a community (`communities.tsx`)
- [ ] Invite a contact by SMS (`contacts.tsx`)

## Profile

- [ ] Edit profile: name, photo, bio, hostel (`me.tsx`)
- [ ] Payment methods (`me.tsx`)
- [ ] Safety & help centre: blocked people, report a problem, safety tips, campus security (`me.tsx`)

## Orders

- [ ] Support chat ×2 (`order/[id].tsx`)
- [ ] Chat with any runner, not only Emeka (`order/[id].tsx`)
- [ ] Add a photo to a problem report (`order/[id].tsx`)
- [ ] Campus clinic contact (`order/[id].tsx`)

## Events and tickets

- [ ] Directions on the campus map (`event/[id].tsx`, `ticket/[id].tsx`)
- [ ] Add to calendar (`ticket/[id].tsx`)
- [ ] Transfer a ticket to a friend (`ticket/[id].tsx`)
- [ ] Dues receipt as PDF (`dues/[id].tsx`)

## Library

- [ ] Downloads for offline reading (`library.tsx`)
- [ ] Upload a document (`library.tsx`)

## Vendor portal

- [ ] Notifications bell (`business/shell.tsx`)
- [ ] Invite staff, change payout account (`business/payouts.tsx`)

## Website

- [ ] Footer pages: About, Careers, Privacy, Terms and the rest (`welcome.tsx`)

## Needs the backend (Phase 2)

- Paying for Hub Plus and Hub Max (`checkout.tsx`, `library/[id].tsx`) — Paystack
- Instant withdrawals and payout accounts (`business/payouts.tsx`, `runner.tsx`) — Paystack transfers
- Calls over the network — the screens above are built first, then WebRTC
- Resending the school email link, the "not at your school yet" waitlist (`onboarding/school.tsx`)
