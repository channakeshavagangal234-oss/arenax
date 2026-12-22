---
collection: app
title: ArenaX application guide
roles: PLAYER,FACULTY,OWNER,ADMIN
source: knowledge/app-guide.md
---

# ArenaX application guide

## What ArenaX is

ArenaX connects players, teams, sports grounds and faculty members. A player can book a court, find a partner, send a challenge and play a supervised match. A faculty member reports the result. Verified results build rankings.

## The four dashboards

- Player: Home, Profile, Ground Booking, Slot Booking, Teams, Challenges, My Matches, Rankings, Find Friends, Notifications, Settings.
- Faculty: Home, Assigned Matches, Match Schedule, Match Reports, Notifications, Profile, Settings.
- Owner: Home, Organisation, My Grounds, My Facilities, Manage Courts, Booking Requests, Slot Management, Match Bookings, Earnings, Notifications, Profile, Settings.
- Administrator: users, faculty, organisations, facilities, bookings, challenges, matches, payments, disputes, support tickets, audit logs, analytics.

Each dashboard has its own menu and its own server checks. A player token cannot call a faculty action.

## The assistant robot

The robot sits in the bottom right corner of every dashboard. It reads your role from your sign-in session, never from your message. It can:

- Search grounds and free slots for a date.
- List your bookings, matches, challenges or ranking.
- Find players who play a sport.
- Explain a policy from this knowledge base.
- Prepare a booking, a cancellation or a challenge.

A prepared action does nothing until you press Confirm. The server checks your permission and the slot again at the moment you confirm.

## What the assistant cannot do

- It cannot submit or verify a match result.
- It cannot change a ranking.
- It cannot show another user's phone number or email.
- It cannot book, cancel or challenge without your confirmation.

## Sports in ArenaX

Outdoor: cricket, football, basketball, volleyball, tennis, kabaddi, kho-kho, athletics, swimming, boxing, archery. Indoor: badminton, chess, carrom, table tennis, squash, snooker, yoga. An administrator can add a sport with its own format, scoring and ranking rule without a code change.

## Support

Settings, Report a problem creates a support ticket. An administrator answers it in the dashboard. Do not contact developers directly.
