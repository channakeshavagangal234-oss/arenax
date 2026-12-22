# Testing

## Automated acceptance suite

```bash
cd arenax
npm run test
```

`npm run test` runs two things, in this order:

1. `npm run db:compare` — the schema drift check. It compares the SQLite migration with the Postgres schema and exits with code 1 on any difference in tables, columns, types, defaults, CHECK values, unique rules or indexes. If it fails, the suite stops and no acceptance check runs.
2. The acceptance suite below, `server/scripts/acceptance.ts`.

So `npm run test` now fails when the two schema files drift apart, as well as when a workflow breaks.

The runner is `server/scripts/acceptance.ts`. It:

1. Deletes a throw-away database `server/data/test-arenax.db`.
2. Seeds it with the real seed script.
3. Starts the real Express app with `supertest`.
4. Runs 24 checks and exits with a non-zero code if any check fails.

The suite runs on the SQLite backend, because it needs no server. The route code it exercises is the same code that runs on Postgres: every database call goes through `src/db.ts`, which is asynchronous on both backends.

Vitest is not used because its bundler cannot load the built-in `node:sqlite` module. The runner uses `tsx` with `node:assert`.

### How to check that the drift check works

Inject one change into `server/db/postgres/001_schema.sql`, run `npm run db:compare`, then put the file back. Example: change line 136, `min_players   integer not null default 1,`, to `min_players   text not null default 1,`. The script prints the column name and exits 1:

```
1 difference(s) found:

  - sports.min_players: type text does not match SQLite INTEGER
```

No acceptance check runs, because `npm test` stops at the first failure. With the file back in place the same command prints `No differences.` and exits 0. Checked on 2026-12-22. Do not keep a test file for this; the injection is a manual step that touches the real schema file.

### Last run

Date: 2026-12-22. Node 26.13.0, Windows.

```
No differences. Both schemas match on tables, columns, types, defaults, CHECK values, unique rules and indexes.
24 passed, 0 failed
```

The 24 workflow checks:

| # | Check | What it proves |
|---|---|---|
| 0 | Schema drift | The Postgres schema still matches the SQLite migration (runs before check 1) |
| 1 | Health endpoint | The API boots and reads its environment |
| 2 | Player registration and OTP | Code is hashed, wrong code fails, a player ID is created |
| 3 | Player sign-in | Correct password works, wrong password gives 401 |
| 4 | Faculty sign-in | A wrong Faculty ID is refused, the right one signs in |
| 5 | Owner sign-in | A wrong Organisation ID is refused, the right one signs in |
| 6 | Role guards | Player cannot call admin or faculty routes, faculty cannot call player routes |
| 7 | Grounds and slots | Grounds, facilities, courts and real slots are returned |
| 8 | Booking and double booking | First booking is created, the second gets 409 `SLOT_TAKEN` |
| 9 | Owner decision | The owner sees the request and confirms it |
| 10 | Individual challenge | A challenge is created in PENDING |
| 11 | Accept rules | The challenger cannot accept their own challenge, the opponent can, a match and a faculty assignment appear |
| 12 | Result authority | A player gets 403, the assigned faculty submits, a second report gets 409 |
| 13 | Rankings | Points, wins and position update after the verified result |
| 14 | Dispute flow | Player opens a dispute, administrator sees it and resolves it |
| 15 | Friends | Request and acceptance work in both directions |
| 16 | Support ticket | The ticket reaches the administrator list |
| 17 | Assistant live answer | Availability question uses `search_available_slots` |
| 18 | Assistant role isolation | Player gets no faculty tool, faculty gets it |
| 19 | Assistant confirmation | No booking exists before Confirm, and a safe result after |
| 20 | Assistant token ownership | Another user cannot use a stolen action token |
| 21 | Notifications | A `BOOKING_CREATED` notification exists for the player |
| 22 | Audit log | `MATCH_RESULT_VERIFIED` and `BOOKING_ACCEPTED` are recorded |
| 23 | Unauthenticated access | Protected routes give 401 |
| 24 | Suspension | A suspended account cannot sign in, reactivation restores access |

## Manual checks run during development

- `npm run db:reset && npm run db:seed` completes and prints the accounts and codes.
- `npm run typecheck` passes for the API and the web app.
- `npm run build` builds the web bundle (about 387 kB JavaScript, 28 kB CSS).
- Sign-in with the four roles, the player home payload, the facility search, the slot list and the assistant were checked with direct API calls.
- The web app was served by Vite and its production build was produced. The layout was not reviewed on a screen by the developer of this change; open it and check the four dashboards yourself.

## What is not covered by automation

- Visual layout and responsive behaviour at each screen size.
- Real browser event flows (clicks, file pickers, drag and drop).
- Payment money movement, because the provider is a mock.
- Email and SMS delivery of codes. In development the code comes back in the API response.
- Load and soak testing.

## Adding tests

Add a new `await check('25. name', async () => { ... })` block in `server/scripts/acceptance.ts` before the summary. Use `assert` and the seeded accounts. Keep each check independent of order where you can, and remember that the runner reseeds on every run, so Faculty IDs and Organisation IDs change each time; read them from the database inside the test.
