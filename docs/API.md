# ArenaX API

Base URL: `http://127.0.0.1:4000/api`

All responses are JSON. Authenticated routes need `Authorization: Bearer <token>`.

Errors always use this shape:

```json
{ "error": { "code": "FORBIDDEN", "message": "You do not have access to this action.", "details": null } }
```

Common codes: `VALIDATION` (400), `UNAUTHORIZED` (401), `FORBIDDEN` (403), `NOT_FOUND` (404), `SLOT_TAKEN` and `CONFLICT` (409), `RATE_LIMITED` (429), `SERVER_ERROR` (500).

## Health

| Method | Path | Purpose |
|---|---|---|
| GET | `/health` | Liveness and environment |

## Authentication

| Method | Path | Body | Purpose |
|---|---|---|---|
| POST | `/auth/register/start` | fullName, dateOfBirth, password, channel, email or mobile | Starts a player registration and sends a code. Development mode also returns `devOtp`. |
| POST | `/auth/register/verify` | registrationId, code | Creates the player, a player ID and a token |
| POST | `/auth/register/resend` | registrationId | New code, 10 minute life |
| POST | `/auth/login` | identifier, password, role?, facultyId?, orgCode? | Sign in. Faculty must send `facultyId`; owners must send `orgCode`. |
| POST | `/auth/register/organisation` | organisationName, fullName, email, mobile, password, city?, address? | Creates an organisation in PENDING state and returns its Organisation ID |
| POST | `/auth/otp/request` | identifier | Sends a reset code. The answer does not reveal whether the account exists. |
| POST | `/auth/otp/verify` | identifier, code | Returns a 15 minute reset token |
| POST | `/auth/password/reset` | resetToken, newPassword | Sets a new password |
| POST | `/auth/password/change` | currentPassword, newPassword | Signed-in password change |
| GET | `/auth/me` | - | Current user |

Rate limits: 10 sign-in attempts per 15 minutes per identifier, 4 codes per 15 minutes, 8 registrations per hour per IP. Counts are stored in the database and survive a restart.

## Sports, facilities and slots (any signed-in role)

| Method | Path | Purpose |
|---|---|---|
| GET | `/sports` | All sports with category, format and scoring note |
| GET | `/facilities?q=&city=&sport=&type=&date=` | Grounds with facilities, courts, sports, prices and free slot count |
| GET | `/facilities/:id` | One facility with its ground |
| GET | `/grounds/:id` | One ground with everything inside it |
| GET | `/facilities/:id/slots?date=` | Slots for every court of a facility |
| GET | `/courts/:courtId/slots?date=` | Slots of one court, with `BOOKED` when an active booking exists |
| GET | `/rankings?sport=` | Ranking table for players and teams |

## Player

| Method | Path | Purpose |
|---|---|---|
| GET | `/players/me` | Profile, sports, teams, rankings, match history |
| PATCH | `/players/me` | Edit profile, photo, skill, achievements, privacy |
| PUT | `/players/me/sports` | Replace the player's sports and skill levels |
| GET | `/players/me/home` | Dashboard: slots, grounds, matches, challenges, suggestions, notifications |
| GET | `/players/me/bookings` | Booking history |
| GET | `/players/me/matches` | Matches the player is in, as a player or a team member |
| GET | `/players/search?q=&sport=` | Find players by name or player ID |
| GET | `/players/:userId/profile` | Public profile. Contact details only with the player's consent. |

## Bookings

| Method | Path | Role | Purpose |
|---|---|---|---|
| POST | `/bookings` | Player | Request a slot. Atomic against double booking. |
| GET | `/bookings/:id` | Player, owner, admin | Booking detail |
| POST | `/bookings/:id/cancel` | Player | Cancel a pending or confirmed booking before the date |

## Teams

| Method | Path | Purpose |
|---|---|---|
| GET | `/teams?q=&sport=` | Search teams |
| GET | `/teams/mine` | My teams and pending invitations |
| POST | `/teams` | Create a team (creator becomes captain) |
| GET | `/teams/:id` | Team detail with members and ranking |
| POST | `/teams/:id/join` | Join an active team |
| POST | `/teams/:id/invite` | Captain invites a player |
| POST | `/teams/invites/:inviteId/respond` | Accept or decline an invitation |
| POST | `/teams/:id/captain` | Captain passes the role to a member |
| PATCH | `/teams/:id` | Captain edits description, city, logo |
| POST | `/teams/:id/leave` | Leave. The captain must hand over first. |

## Friends

| Method | Path | Purpose |
|---|---|---|
| GET | `/friends` | Friends, incoming requests, outgoing requests |
| POST | `/friends/requests` | Send a request. An opposite pending request is accepted automatically. |
| POST | `/friends/requests/:id/respond` | Accept or decline |

## Challenges

| Method | Path | Purpose |
|---|---|---|
| POST | `/challenges` | Individual challenge, or team challenge from the captain |
| GET | `/challenges?box=inbox\|sent\|team&status=` | Challenge lists. Stale pending rows expire on read. |
| GET | `/challenges/:id` | Detail with permissions for the caller |
| POST | `/challenges/:id/accept` | Opponent or opponent captain. Creates the match, assigns faculty, creates a match booking when a court was chosen. |
| POST | `/challenges/:id/decline` | Opponent or opponent captain |
| POST | `/challenges/:id/cancel` | Challenger, while pending |
| POST | `/challenges/:id/dispute` | Participant of a verified match. Sets the match to DISPUTED and notifies administrators. |

## Matches

| Method | Path | Purpose |
|---|---|---|
| GET | `/matches/:id` | Match detail. Players in the match, the assigned faculty, the owner of the court and administrators may read it. |

## Faculty

All routes require the FACULTY role.

| Method | Path | Purpose |
|---|---|---|
| GET | `/faculty/home` | Today, upcoming, pending reports, bookings, notifications |
| GET | `/faculty/matches` | Every assigned match |
| GET | `/faculty/matches/:id` | Detail. Rejected unless this faculty member is assigned. |
| POST | `/faculty/matches/:id/confirm` | Confirm supervision |
| POST | `/faculty/matches/:id/start` | Start supervision, match becomes IN_PROGRESS |
| POST | `/faculty/matches/:id/score` | Record the score and the winner |
| POST | `/faculty/matches/:id/events` | Add an event with minute, type and note |
| POST | `/faculty/matches/:id/media` | Attach an uploaded photo or video URL |
| POST | `/faculty/matches/:id/report` | Submit the official result. Requires a score. Updates rankings in one transaction. |
| GET | `/faculty/profile` | Own profile and Faculty ID |

## Owner

All routes require the OWNER role and are limited to the caller's organisation.

| Method | Path | Purpose |
|---|---|---|
| GET | `/owner/home` | Counts, revenue, recent bookings |
| GET / PATCH | `/owner/organisation` | Read or edit organisation details |
| GET / POST | `/owner/grounds` | List or register grounds |
| PATCH | `/owner/grounds/:id` | Edit a ground or set its status |
| GET / POST | `/owner/facilities` | List facilities or create one with sports and courts |
| POST | `/owner/facilities/:id/courts` | Add a court |
| PATCH | `/owner/courts/:id` | Change price, capacity or status |
| GET | `/owner/bookings?status=` | Requests for my courts |
| POST | `/owner/bookings/:id/accept` | Confirm, payment becomes PAID in mock mode |
| POST | `/owner/bookings/:id/reject` | Reject with a reason |
| GET | `/owner/slots?date=` | Slots and courts for a date |
| POST | `/owner/slots` | Create slots between two times |
| POST | `/owner/slots/:id/status` | Block, unblock or set maintenance |
| GET | `/owner/match-bookings` | Court bookings created by accepted challenges |
| GET | `/owner/earnings` | Totals, by court, by month |

## Administrator

All routes require the ADMIN role.

| Method | Path | Purpose |
|---|---|---|
| GET | `/admin/stats` | Platform counts and revenue |
| GET | `/admin/users?role=&q=` | User list |
| POST | `/admin/users/:id/suspend` | Suspend with a reason |
| POST | `/admin/users/:id/activate` | Reactivate |
| GET | `/admin/organisations` | All organisations |
| POST | `/admin/organisations/:id/status` | Approve, suspend or set pending |
| POST | `/admin/faculty` | Provision a faculty account and return its Faculty ID |
| GET | `/admin/bookings` | All bookings |
| GET | `/admin/challenges` | All challenges |
| GET | `/admin/matches` | All matches with faculty and report state |
| GET | `/admin/payments` | Payment records and totals |
| GET | `/admin/disputes` | Disputes with report and result |
| POST | `/admin/disputes/:id/resolve` | Uphold or void. The match record is kept. |
| GET | `/admin/tickets` | Support tickets |
| POST | `/admin/tickets/:id/reply` | Reply and set the status |
| GET | `/admin/audit?limit=` | Audit log |
| GET | `/admin/analytics` | Bookings per day, sport use, busiest grounds |

## Notifications

| Method | Path | Purpose |
|---|---|---|
| GET | `/notifications?unread=1` | List |
| POST | `/notifications/:id/read` | Mark one as read |
| POST | `/notifications/read-all` | Mark all as read |
| GET | `/notifications/stream` | Server sent events. `event: notification` with the new row. |

## Support

| Method | Path | Purpose |
|---|---|---|
| POST | `/support/tickets` | Create a ticket for the administrator |
| GET | `/support/tickets` | My tickets and replies |
| POST | `/support/uploads` | Upload an image or a short video as a data URL. 2 MB limit. |
| GET | `/support/legal/:doc` | `terms`, `privacy` or `guidelines` from the knowledge base |

## Assistant

| Method | Path | Purpose |
|---|---|---|
| POST | `/ai/chat` | `{ message, sessionId? }` returns `answer`, `intent`, `sources`, `toolsUsed`, `links`, `actions` and `sessionId` |
| GET | `/ai/sessions` | My conversations |
| GET | `/ai/sessions/:id` | One conversation with messages |
| POST | `/ai/confirm` | `{ token }` runs a prepared booking, cancellation or challenge |

The `actions` array holds signed tokens. Nothing is executed until the client sends a token back to `/ai/confirm`.
