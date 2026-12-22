# Database

Local development uses SQLite through the Node built in `node:sqlite` module. The file lives at `server/data/arenax.db` by default (`DATABASE_FILE` in `.env`).

## Migrations

Files in `server/db/migrations` run in name order inside `BEGIN IMMEDIATE` and are recorded in `_migrations`. `prepareDatabase()` in `src/app.ts` runs the migrations and rebuilds the knowledge base on start, so a fresh clone only needs `npm install` and `npm run dev`.

| File | Contents |
|---|---|
| `001_init.sql` | All tables, indexes, unique rules and the partial unique index that stops double booking |

Add a new file such as `002_add_referee_notes.sql`. Never edit an applied file.

## Tables

| Table | Purpose | Key rules |
|---|---|---|
| users | Every account, all four roles | unique email, unique mobile, unique player_id, unique faculty_id, role CHECK |
| pending_registrations | Registration waiting for the code | expires_at, attempts |
| otp_codes | Reset and login codes | hashed code, purpose CHECK, consumed_at |
| rate_limits | Sign-in and code attempt counters | index on bucket, identifier, created_at |
| organisations | Facility organisations | unique org_code, status CHECK |
| organisation_members | Staff of an organisation | unique organisation and user |
| player_profiles | Player details and statistics | skill CHECK, JSON achievements |
| faculty_profiles | Faculty ID, sports, organisation | unique faculty_id |
| sports | The 19 launch sports, plus future ones | category and participation CHECK |
| player_sports | Player interest per sport | primary key user_id and sport_id |
| grounds | A venue owned by an organisation | status CHECK |
| facilities | Indoor and outdoor facility inside a ground | type CHECK |
| facility_sports | Sports a facility supports | primary key facility and sport |
| courts | Bookable court with a price | status CHECK |
| booking_slots | One date and time on one court | unique court, date, start_time |
| bookings | A request for a slot | partial unique index on slot_id for PENDING, CONFIRMED, COMPLETED |
| payments | Mock payment per booking | status CHECK |
| teams | Team with a captain and a sport | unique name |
| team_members | Membership and role | unique team and player |
| team_invites | Invitation from a captain | unique team and player |
| friend_requests | Requests in both directions | unique from and to, CHECK from <> to |
| challenges | Individual and team challenges | status CHECK with nine states |
| challenge_participants | Player sides of a challenge | unique challenge and user |
| matches | The scheduled match | unique challenge_id, status CHECK |
| faculty_assignments | One faculty member per match | unique match_id |
| match_scores | Score history, newest wins | winner_side CHECK |
| match_events | Goals, wickets, incidents | - |
| match_reports | Official report, one per match | unique match_id, status CHECK |
| match_media | Photo and video links | type CHECK |
| rankings | One row per subject per sport | unique subject_type, subject_id, sport_id |
| notifications | Per user, with read_at | index on user and created_at |
| support_tickets | User to administrator tickets | status CHECK |
| disputes | Dispute on a verified match | status CHECK |
| audit_logs | Append only log | actor, role, action, entity, JSON metadata |
| knowledge_documents | Knowledge base documents | allowed_roles JSON |
| knowledge_chunks | Chunks with a vector | embedding JSON, ordinal |
| chat_sessions | Assistant conversations | per user |
| chat_messages | Messages, sources, tool calls | role CHECK |

## Concurrency

The data layer is asynchronous on both backends. `src/db.ts` is the only module the routes import, and it gives the same four calls on SQLite and on Postgres: `all`, `one`, `run` and `transaction`. Every call is awaited.

- **SQLite (today).** `src/db.sqlite.ts` wraps `node:sqlite` in promises. One connection serves the process, so statements wait in a small queue. A transaction holds the queue for its whole body, and the statements inside it run at once through `AsyncLocalStorage`, so the body cannot deadlock on the queue. `transaction()` runs `BEGIN IMMEDIATE`, so two writers cannot interleave. A transaction started inside another one joins the outer transaction.
- **Postgres (when `DATABASE_URL` is set).** `src/db.pg.ts` uses a pool of 5 connections. `transaction()` takes one connection and stores it for the body, so `all`, `one` and `run` inside it use the same connection. Placeholders stay `?` in the SQL; `toPg()` rewrites them to `$1...$n`.

Booking creation and challenge acceptance both use `transaction()`. The partial unique index on `bookings.slot_id` is the second guard: even a logic bug cannot create two active bookings for one slot.

## Choosing the backend

| `DATABASE_URL` | Backend | Used by |
|---|---|---|
| empty | SQLite file at `DATABASE_FILE` | Development and the acceptance suite |
| set | Postgres (Supabase) | The deployed API |

`src/db.ts` picks the backend once, at import time. No route code changes.

## Data rules worth knowing

- A slot is free only when no row in `bookings` for it has the status PENDING, CONFIRMED or COMPLETED. The API never writes an "occupied" flag on the slot.
- A match that uses a court receives a booking row with `purpose = 'MATCH'` and `match_id` set. The owner can accept or reject it, but cannot change the result.
- Result submission writes the report and updates rankings in one transaction. A failure rolls both back.
- Disputes never delete the match, report or score rows.

## PostgreSQL version

`server/db/postgres/001_schema.sql` is the Postgres 15+ version of the same 38 tables. `server/db/postgres/002_rls.sql` adds the row level security layer.

### How the two files were compared

The two files are compared by a repo script, not by eye:

```bash
cd arenax
npm run db:compare
```

It builds an in-memory SQLite database from `001_init.sql`, reads every column, type, nullability, default, index, CHECK value and unique rule, parses `001_schema.sql` into the same shape, prints every difference and exits with code 1 when the two files have drifted apart. It needs no database server, so it also works in CI. Run it after any schema change. The only extra index it allows is `idx_chunks_embedding`, which is the pgvector HNSW index that SQLite cannot have.

Result of the last run at the time of writing:

- 38 tables in both files, no table missing on either side.
- Every column of every table exists in both files, with the same nullability.
- Every index named in `idx_*` and `uq_booking_active_slot` exists in both files.
- Every unique rule, primary key and CHECK list matches.
- One real defect was found and fixed: `chat_messages.tool_calls` defaulted to `'{}'::jsonb` instead of the `'[]'::jsonb` that the SQLite file and the code use.

Re-run the comparison any time the schema changes: rebuild the SQLite file from the migration, then diff it against the Postgres file the same way.

### Decisions taken in the Postgres file

| Change | Why | Effect |
|---|---|---|
| `TEXT` ids stay `text` | The app generates ids (`AXP-...`, random hex). A uuid column would reject them | none |
| `INTEGER` 0/1 columns become `boolean` | The real meaning is true and false | The port must send real booleans; a 0 or 1 literal will be rejected by Postgres |
| `REAL` money becomes `numeric(10,2)` | Exact rupees and paise, no floating point drift | The driver returns these as strings; the port converts to number at the boundary |
| `created_at`, `updated_at` and expiries become `timestamptz` | Real time comparison, timezone safe | The port writes UTC ISO strings; old naive local strings would be read as UTC |
| `slot_date` and `proposed_date` become `date` | Range queries and ordering by day | The API keeps sending `YYYY-MM-DD` strings, which Postgres accepts |
| JSON text columns become `jsonb` | Validation and query support | The port sends JSON text; Postgres parses it |
| `knowledge_chunks.embedding` becomes `vector(384)` with an HNSW cosine index | Semantic search in the database instead of in memory | The port writes `[0.1,0.2,...]` literals and reads arrays, not JSON text |
| `date_of_birth` stays `text` | The API and UI treat it as a plain `YYYY-MM-DD` string | none |
| Added the `ranking_board` view | Joins rankings to players, teams and sports for the leaderboard and the assistant | Additive only; no table changes |
| Foreign keys are always enforced | SQLite needs `PRAGMA foreign_keys = ON`; Postgres never forgets | Seed and import order must respect the parent rows, as it already does |

Things the Postgres file does not solve on its own, and the port must handle:

1. ~~`all`, `one`, `run` and `transaction` become asynchronous~~ — done: the data layer in `src/db.ts` is asynchronous on both backends and every call site awaits it.
2. ~~Placeholders `?` become `$1...$n`~~ — done by `toPg()` in `src/db.pg.ts`.
3. `run()` returns `rowCount`, not `changes` (no call site reads `changes` today).
4. Reading a `timestamptz` gives a `Date` object unless the driver is configured to return text.
5. `numeric` and `vector` values come back as strings.
6. SQL that only SQLite understands must be ported: `datetime('now')` in the migration runner, `GROUP_CONCAT` in the assistant tools, `GLOB`, and `LIKE` with a lower-cased column. The first run against Postgres will list them one by one.
7. `migrate()` does nothing on Postgres. The schema is applied by hand with `001_schema.sql`, and `002_rls.sql` after it.

## Moving to Supabase

1. Create a Supabase project and enable the `vector` extension (the schema file does this).
2. Apply `server/db/postgres/001_schema.sql` with the direct connection string.
3. Apply `server/db/postgres/002_rls.sql` as the second layer of defence.
4. Set `DATABASE_URL` to the pooled connection string. `src/db.ts` then uses `src/db.pg.ts`, because the call sites are already asynchronous.
5. Port the SQLite only SQL listed above (start with `GROUP_CONCAT` and `datetime('now')`).
6. Change `retrieveForRole` to `ORDER BY embedding <=> $1` so pgvector does the ranking.
7. Keep the API role and ownership checks. RLS is a backstop, not the main guard.
