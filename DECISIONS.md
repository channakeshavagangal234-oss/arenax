# Architecture decisions

Short records of the choices that shape ArenaX. Each one says what was chosen, why, and what it costs.

## D1. Separate `arenax/` folder, existing project untouched

The repository root holds an unrelated voice proof of concept. ArenaX is added in its own folder with its own `package.json` workspace, so no existing file is edited or removed. Cost: two projects share one repository.

## D2. SQLite through `node:sqlite` instead of Prisma and PostgreSQL for local runs

`node:sqlite` ships with Node 22 and later. It needs no native build, no codegen and no database server, so `npm install` and `npm run dev` work on any machine. Migrations are plain SQL files in `server/db/migrations`, applied in order and tracked in `_migrations`.

Cost: no Prisma client, no automatic Postgres typing. The schema uses portable SQL (TEXT ids, ISO timestamps, CHECK constraints, partial unique indexes) so the move to Supabase is a small job. See `docs/DATABASE.md`.

## D3. Hand written SQL repositories, no ORM

Every query is explicit in `src/routes` and `src/services`. A reviewer can read the access filter next to the query, which matters for role isolation. Cost: more code than an ORM.

## D4. Stateless JWT sessions, no server session table

The token holds the user id and role, lasts 12 hours and is sent as a Bearer token. The user stays signed in across reloads. Suspension is checked on every request by loading the user row in `requireAuth`.

Cost: a suspended account keeps a valid token but is rejected because the user row is re-read. Logout is client side.

## D5. Role checks in the route layer plus ownership checks in the query

`requireRole` blocks a role at the router. Ownership is checked inside the handler (booking owner, assigned faculty, organisation scope). Faculty match actions call `assignedMatch(matchId, facultyUserId)` first, so a faculty member can never touch another match.

## D6. Double booking prevention at two levels

The booking handler runs inside `BEGIN IMMEDIATE`, re-reads the slot, checks for an active booking and then inserts. The table also has a partial unique index:

```sql
CREATE UNIQUE INDEX uq_booking_active_slot ON bookings(slot_id)
WHERE status IN ('PENDING','CONFIRMED','COMPLETED');
```

The API returns `SLOT_TAKEN` (409) from both paths. Cost: the index must be recreated in Postgres with the same predicate.

## D7. Match result authority rests with one faculty member

Only the faculty row in `faculty_assignments` may submit a match. Submission writes the report, sets the report and match to VERIFIED, and updates rankings in one transaction. Nobody else can edit the score. An administrator can resolve a dispute and either uphold or void the result, but the match row, report and evidence stay in place.

## D8. Rankings are a table, not a computed view

`rankings` holds one row per subject per sport: 1000 points to start, +30 win, +10 draw, -10 loss, floor 800. Positions are recomputed for the whole sport after each verified result. Cost: extra writes, but ranks are stable and easy to read.

## D9. Faculty assignment by simple eligibility rules

`pickFaculty` prefers a faculty member who lists the sport and has no match within two hours, then any free faculty member, then any active faculty member. Cost: it is a greedy match, not an optimiser. An administrator can assign by hand later.

## D10. Notifications through a table plus server sent events

Each notification is a row, so history and unread counts are reliable. An in-memory listener set pushes new rows to open SSE streams. The web app also polls every 20 seconds, so a dropped stream is not a lost notification.

Cost: the listener set lives in one process. With several API instances, use Postgres LISTEN/NOTIFY or a queue.

## D11. The assistant is a pipeline, not a chat wrapper

`src/rag/pipeline.ts` runs: classify, authorise, run role scoped SQL tools, retrieve knowledge chunks for the role, build context, generate, validate, save. The model never writes SQL and never picks data outside the caller's role.

Cost: the rule based classifier is simple and can misfire on unusual wording. Unclear questions fall back to policy retrieval.

## D12. Local hashed embeddings, no paid key required

`src/rag/embed.ts` builds a 384 dimension vector from word and word pair feature hashing, with a keyword overlap boost. It is deterministic, offline and free. The knowledge base stores the vector next to the text, so every answer can cite the source chunk.

Cost: weaker semantic matching than a trained model. The upgrade path is a sentence transformer or a hosted embedding API writing to pgvector. The interface is `embed()` and `retrieveForRole()` only.

## D13. A generic OpenAI compatible model option

The assistant calls Gemini, Groq, OpenRouter or any `AI_BASE_URL` endpoint that speaks the OpenAI chat format. The first configured provider wins. If no provider is set or the call fails within 12 seconds, the answer is composed locally from tool results and chunks, so the assistant always answers.

## D14. Assistant actions need a signed confirmation token

The assistant prepares a booking, cancellation or challenge and returns a JWT scoped to that user with a 10 minute life. Nothing changes until the web app sends the token to `/api/ai/confirm`. The server re-checks the role, the ownership and the slot at that moment.

Cost: the user makes two taps for an action that needs one.

## D15. Faculty accounts are provisioned, never self registered

`POST /api/admin/faculty` creates the account and returns the Faculty ID. Faculty cannot register from the public form, and sign-in needs email or mobile, password and the Faculty ID. Owners get an Organisation ID only through the organisation registration flow or an administrator.

## D16. Uploads are small data URLs with a hard cap

`POST /api/support/uploads` accepts PNG, JPEG, WEBP, MP4 or WEBM under 2 MB, writes a file and returns a URL. Match media stores the URL only. This keeps the free tier disk small and avoids large rows in the database.

Cost: no chunked upload and no video length limit beyond the size cap.

## D17. Plain tsx acceptance runner instead of Vitest

Vitest cannot load the built-in `node:sqlite` module through its bundler. The acceptance suite is `server/scripts/acceptance.ts`, run with `tsx`, using `supertest` and `node:assert`. It seeds a throw-away database, runs 24 checks and exits non-zero on failure.

Cost: no test watch mode or HTML report. Coverage is workflow based, not line based.

## D18. One asynchronous data layer for SQLite and Postgres

`src/db.ts` is the only module the routes import, and it picks a backend once, at import time: `src/db.sqlite.ts` when `DATABASE_URL` is empty, `src/db.pg.ts` when it is set. Every call returns a promise on both backends, so all the call sites `await` today and the app does not need a second code path when Supabase is ready. The SQL keeps the `?` placeholder; the Postgres backend rewrites it to `$1...$n`.

Transactions use `AsyncLocalStorage` to carry the connection, so `all`, `one` and `run` inside `transaction(fn)` use that transaction without an extra argument. On SQLite a small queue keeps the single connection safe, and the queue is skipped inside the transaction body.

Cost: an `await` on every database call, and a queue that makes the SQLite path one statement at a time, as it already was. Payoff: no rewrite of the routes when Supabase exists.
