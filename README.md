# ArenaX

AI powered community sports platform. Players find grounds, book courts, form teams, challenge each other, play faculty supervised matches and build verified rankings. Facility owners manage grounds and bookings. Administrators run the platform and resolve disputes.

This folder is a complete, working application. It is separate from the voice project in the repository root.

## Stack

| Part | Technology |
|---|---|
| Web app | React 18, TypeScript, Vite, Tailwind CSS, React Router, TanStack Query |
| API | Node.js, Express, TypeScript |
| Database | SQLite through the built-in `node:sqlite` module, plain SQL migrations. Postgres when `DATABASE_URL` is set; the data layer is asynchronous on both |
| Auth | JWT access tokens, bcrypt password hashes, hashed one time codes, database rate limits |
| AI | Retrieval augmented assistant with role scoped SQL tools and a local embedding model |
| Files | Local `server/data/uploads` folder, 2 MB limit per file |

The same SQL schema and API design move to PostgreSQL (Supabase) and pgvector without a rewrite. See `docs/DEPLOYMENT.md`.

## Quick start

Requirements: Node.js 22 or newer (tested on Node 26) and npm.

```bash
cd arenax
npm install                 # installs the API and the web app
npm run db:reset            # deletes the local database file
npm run db:seed             # schema, migrations, knowledge base and sample data
npm run dev                 # API on 127.0.0.1:4000 and web app on 127.0.0.1:5173
```

Open <http://127.0.0.1:5173>.

Run the two parts in separate terminals if you prefer: `npm run dev:server` and `npm run dev:web`.

## Sample accounts

The seed prints the generated Faculty ID and Organisation ID. They are random on every seed, so read them from the seed output or run `npm run db:seed` again.

| Role | Email | Password | Extra field |
|---|---|---|---|
| Player | player@arenax.test | Player@123 | - |
| Player | diya@arenax.test | Player@123 | - |
| Player | kabir@arenax.test | Player@123 | - |
| Faculty | faculty@arenax.test | Faculty@123 | Faculty ID from the seed output |
| Faculty | sneha@arenax.test | Faculty@123 | Faculty ID from the seed output |
| Owner | owner@greenfield.test | Owner@123 | Organisation ID from the seed output |
| Owner | owner@smashpoint.test | Owner@123 | Organisation ID from the seed output |
| Administrator | admin@arenax.test | Admin@123 | - |

## What you can do

1. Register a new player with an email or mobile number and a 6 digit code. The API returns the code in development mode only.
2. Pick sports on the home page. Grounds, slots and team suggestions follow the picks.
3. Search grounds by city, sport and indoor or outdoor. Open a court and book a free slot.
4. Sign in as the owner, accept the booking and see the revenue.
5. Send a challenge to another player, accept it from the other account and watch the match appear.
6. Sign in as the assigned faculty member, confirm supervision, start it, record the score, write the report and submit the result.
7. Check the rankings, the player statistics and the audit log.
8. Open the robot in the bottom right corner and ask a question such as "Which chess courts are available tomorrow?".

## Commands

| Command | What it does |
|---|---|
| `npm run dev` | Runs API and web app together |
| `npm run build` | Type checks and builds both parts |
| `npm run test` | Runs the 24 acceptance checks against a temporary database |
| `npm run typecheck` | Type checks the API and the web app |
| `npm run db:reset` | Deletes the local database file |
| `npm run db:seed` | Rebuilds the schema and the sample data (destructive) |
| `npm --workspace server run db:ingest` | Rebuilds the knowledge base from `server/knowledge` |

## Project structure

```
arenax/
  package.json            workspace root, dev scripts
  .env.example            environment template
  README.md               this file
  DECISIONS.md            architecture decisions
  docs/
    API.md                every endpoint
    DATABASE.md           tables, constraints, migrations
    RAG.md                assistant design and safety
    TESTING.md            test plan and results
    DEPLOYMENT.md         free tier deployment guide
  server/
    src/
      app.ts, index.ts    Express app and server start
      env.ts              configuration and environment variables
      db.ts               the data layer the routes use, picks SQLite or Postgres
      db.sqlite.ts        SQLite backend
      db.pg.ts            Postgres backend
      auth.ts, http.ts    auth, guards, errors, helpers
      notify.ts           notifications and server sent events
      routes/             auth, players, facilities, bookings, teams,
                          friends, challenges, matches, faculty, owner,
                          admin, notifications, support, ai
      services/           rankings, match creation and results, challenges
      rag/                embed, knowledge, tools, pipeline
    db/migrations/        SQL migration files
    knowledge/            Markdown knowledge base (11 documents)
    scripts/              reset, seed, ingest, acceptance tests
  web/
    src/
      lib/                api client, auth provider, formatters
      components/         layout, robot, shared UI
      pages/              auth, player, faculty, owner, admin, shared
```

## Limitations in this release

- Payments are a mock provider. A booking moves to PAID when the owner accepts. No card is charged.
- The API runs on SQLite today. The Postgres backend is written and the call sites already await it, but nothing has run against a real Supabase project yet: the two SQL files, the seed data and the vector search still have to be checked there. Supabase and pgvector are not provisioned for you.
- The assistant uses a local hashed bag of words embedding. Word quality is lower than a trained sentence model. Any OpenAI compatible model can be added with `AI_BASE_URL`, `AI_API_KEY` and `AI_MODEL`, or with a Gemini, Groq or OpenRouter key.
- Uploads are capped at 2 MB and stored on the API host. Use object storage in production.
- One faculty member is assigned per match. There is no multi-supervisor support.
- Real time uses server sent events. A sleeping free tier host drops the stream until the next request.

See `docs/TESTING.md` for what was run and `docs/DEPLOYMENT.md` for the free tier plan.
