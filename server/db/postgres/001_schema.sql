-- ArenaX schema for PostgreSQL 15+ (Supabase free plan).
-- Run this once in the Supabase SQL editor, or with: psql "$DATABASE_URL" -f 001_schema.sql
--
-- Differences from db/migrations/001_init.sql (SQLite):
--   * integers used as booleans are now real booleans
--   * timestamps are timestamptz with now()
--   * JSON text columns are jsonb
--   * knowledge_chunks.embedding is a pgvector column with an HNSW index
--   * the partial unique index that blocks double booking is unchanged

create extension if not exists vector;

-- ---------------------------------------------------------------------------
-- Accounts and access
-- ---------------------------------------------------------------------------

create table users (
  id                text primary key,
  role              text not null check (role in ('PLAYER','FACULTY','OWNER','ADMIN')),
  full_name         text not null,
  email             text unique,
  mobile            text unique,
  password_hash     text not null,
  date_of_birth     text,
  status            text not null default 'ACTIVE' check (status in ('ACTIVE','SUSPENDED','PENDING')),
  player_id         text unique,
  faculty_id        text unique,
  organisation_id   text,
  avatar_url        text,
  email_verified    boolean not null default false,
  mobile_verified   boolean not null default false,
  last_login_at     timestamptz,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);
create index idx_users_role on users(role);
create index idx_users_org on users(organisation_id);

create table pending_registrations (
  id            text primary key,
  full_name     text not null,
  date_of_birth text not null,
  email         text,
  mobile        text,
  password_hash text not null,
  channel       text not null check (channel in ('EMAIL','MOBILE')),
  code_hash     text not null,
  attempts      integer not null default 0,
  expires_at    timestamptz not null,
  created_at    timestamptz not null default now()
);

create table otp_codes (
  id          text primary key,
  user_id     text references users(id) on delete cascade,
  destination text not null,
  channel     text not null check (channel in ('EMAIL','MOBILE')),
  purpose     text not null check (purpose in ('REGISTER','RESET','LOGIN','PROFILE')),
  code_hash   text not null,
  attempts    integer not null default 0,
  consumed_at timestamptz,
  expires_at  timestamptz not null,
  created_at  timestamptz not null default now()
);
create index idx_otp_user on otp_codes(user_id, purpose);

create table rate_limits (
  id         text primary key,
  bucket     text not null,
  identifier text not null,
  created_at timestamptz not null default now()
);
create index idx_rate_bucket on rate_limits(bucket, identifier, created_at);

create table organisations (
  id             text primary key,
  name           text not null,
  org_code       text not null unique,
  owner_user_id  text references users(id),
  contact_email  text,
  contact_mobile text,
  address        text,
  city           text,
  status         text not null default 'PENDING' check (status in ('PENDING','ACTIVE','SUSPENDED')),
  created_at     timestamptz not null default now()
);

create table organisation_members (
  id              text primary key,
  organisation_id text not null references organisations(id) on delete cascade,
  user_id         text not null references users(id) on delete cascade,
  role_in_org     text not null default 'STAFF',
  created_at      timestamptz not null default now(),
  unique (organisation_id, user_id)
);

create table player_profiles (
  user_id              text primary key references users(id) on delete cascade,
  bio                  text,
  photo_url            text,
  city                 text,
  area                 text,
  playing_position     text,
  skill_level          text not null default 'BEGINNER' check (skill_level in ('BEGINNER','INTERMEDIATE','ADVANCED','PRO')),
  wins                 integer not null default 0,
  losses               integer not null default 0,
  draws                integer not null default 0,
  matches_played       integer not null default 0,
  achievements         jsonb not null default '[]'::jsonb,
  privacy_show_contact boolean not null default false,
  notify_email         boolean not null default true,
  notify_push          boolean not null default true,
  updated_at           timestamptz not null default now()
);

create table faculty_profiles (
  user_id         text primary key references users(id) on delete cascade,
  faculty_id      text not null unique,
  organisation_id text references organisations(id),
  sports          jsonb not null default '[]'::jsonb,
  bio             text,
  verified_at     timestamptz,
  updated_at      timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Sports and facilities
-- ---------------------------------------------------------------------------

create table sports (
  id            text primary key,
  name          text not null unique,
  category      text not null check (category in ('INDOOR','OUTDOOR')),
  participation text not null check (participation in ('SINGLES','DOUBLES','TEAM')),
  scoring_notes text,
  min_players   integer not null default 1,
  max_players   integer not null default 2,
  icon          text,
  is_active     boolean not null default true
);

create table player_sports (
  user_id      text not null references users(id) on delete cascade,
  sport_id     text not null references sports(id) on delete cascade,
  skill_level  text not null default 'BEGINNER',
  is_preferred boolean not null default true,
  primary key (user_id, sport_id)
);
create index idx_player_sports_sport on player_sports(sport_id);

create table grounds (
  id              text primary key,
  organisation_id text not null references organisations(id) on delete cascade,
  name            text not null,
  description     text,
  address         text,
  city            text,
  area            text,
  latitude        double precision,
  longitude       double precision,
  photo_url       text,
  open_time       text not null default '06:00',
  close_time      text not null default '22:00',
  status          text not null default 'ACTIVE' check (status in ('ACTIVE','MAINTENANCE','INACTIVE')),
  created_at      timestamptz not null default now()
);
create index idx_grounds_city on grounds(city);

create table facilities (
  id          text primary key,
  ground_id   text not null references grounds(id) on delete cascade,
  name        text not null,
  type        text not null check (type in ('INDOOR','OUTDOOR')),
  description text,
  photo_url   text,
  capacity    integer not null default 10,
  status      text not null default 'ACTIVE',
  created_at  timestamptz not null default now()
);

create table facility_sports (
  facility_id text not null references facilities(id) on delete cascade,
  sport_id    text not null references sports(id) on delete cascade,
  primary key (facility_id, sport_id)
);

create table courts (
  id             text primary key,
  facility_id    text not null references facilities(id) on delete cascade,
  name           text not null,
  surface        text,
  price_per_hour numeric(10,2) not null default 0,
  capacity       integer not null default 10,
  status         text not null default 'ACTIVE' check (status in ('ACTIVE','MAINTENANCE','INACTIVE')),
  created_at     timestamptz not null default now()
);

create table booking_slots (
  id         text primary key,
  court_id   text not null references courts(id) on delete cascade,
  slot_date  date not null,
  start_time text not null,
  end_time   text not null,
  price      numeric(10,2) not null default 0,
  status     text not null default 'AVAILABLE' check (status in ('AVAILABLE','BLOCKED','MAINTENANCE')),
  note       text,
  created_at timestamptz not null default now(),
  unique (court_id, slot_date, start_time)
);
create index idx_slots_date on booking_slots(slot_date, status);

-- ---------------------------------------------------------------------------
-- Bookings and payments
-- ---------------------------------------------------------------------------

create table bookings (
  id               text primary key,
  slot_id          text not null references booking_slots(id) on delete cascade,
  player_id        text not null references users(id),
  purpose          text not null default 'PRACTICE' check (purpose in ('PRACTICE','MATCH','COACHING','TRAINING')),
  status           text not null default 'PENDING' check (status in ('PENDING','CONFIRMED','REJECTED','CANCELLED','COMPLETED')),
  amount           numeric(10,2) not null default 0,
  note             text,
  rejection_reason text,
  match_id         text,
  decided_at       timestamptz,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
-- Double booking guard: one active booking per slot. Same predicate as SQLite.
create unique index uq_booking_active_slot on bookings(slot_id)
  where status in ('PENDING','CONFIRMED','COMPLETED');
create index idx_bookings_player on bookings(player_id);

create table payments (
  id         text primary key,
  booking_id text not null references bookings(id) on delete cascade,
  amount     numeric(10,2) not null,
  method     text not null default 'MOCK' check (method in ('MOCK','UPI','CARD','CASH')),
  status     text not null default 'PENDING' check (status in ('PENDING','PAID','REFUNDED','FAILED')),
  reference  text,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Teams and social
-- ---------------------------------------------------------------------------

create table teams (
  id          text primary key,
  name        text not null unique,
  sport_id    text not null references sports(id),
  captain_id  text not null references users(id),
  description text,
  logo_url    text,
  city        text,
  status      text not null default 'ACTIVE',
  created_at  timestamptz not null default now()
);
create index idx_teams_sport on teams(sport_id);

create table team_members (
  id        text primary key,
  team_id   text not null references teams(id) on delete cascade,
  player_id text not null references users(id) on delete cascade,
  role      text not null default 'MEMBER' check (role in ('CAPTAIN','MEMBER')),
  joined_at timestamptz not null default now(),
  unique (team_id, player_id)
);

create table team_invites (
  id         text primary key,
  team_id    text not null references teams(id) on delete cascade,
  player_id  text not null references users(id) on delete cascade,
  invited_by text not null references users(id),
  status     text not null default 'PENDING' check (status in ('PENDING','ACCEPTED','DECLINED')),
  created_at timestamptz not null default now(),
  unique (team_id, player_id)
);

create table friend_requests (
  id           text primary key,
  from_user_id text not null references users(id) on delete cascade,
  to_user_id   text not null references users(id) on delete cascade,
  status       text not null default 'PENDING' check (status in ('PENDING','ACCEPTED','DECLINED','BLOCKED')),
  created_at   timestamptz not null default now(),
  responded_at timestamptz,
  unique (from_user_id, to_user_id),
  check (from_user_id <> to_user_id)
);
create index idx_friend_to on friend_requests(to_user_id, status);

-- ---------------------------------------------------------------------------
-- Challenges and matches
-- ---------------------------------------------------------------------------

create table challenges (
  id                 text primary key,
  type               text not null check (type in ('INDIVIDUAL','TEAM')),
  sport_id           text not null references sports(id),
  challenger_id      text not null references users(id),
  opponent_id        text references users(id),
  challenger_team_id text references teams(id),
  opponent_team_id   text references teams(id),
  proposed_date      date not null,
  proposed_time      text not null,
  court_id           text references courts(id),
  message            text,
  status             text not null default 'PENDING'
    check (status in ('PENDING','ACCEPTED','DECLINED','CANCELLED','EXPIRED','SCHEDULED','IN_PROGRESS','COMPLETED','DISPUTED')),
  expires_at         timestamptz not null,
  responded_at       timestamptz,
  created_at         timestamptz not null default now()
);
create index idx_challenges_opponent on challenges(opponent_id, status);
create index idx_challenges_team on challenges(opponent_team_id, status);

create table challenge_participants (
  id           text primary key,
  challenge_id text not null references challenges(id) on delete cascade,
  user_id      text not null references users(id) on delete cascade,
  side         text not null check (side in ('CHALLENGER','OPPONENT')),
  unique (challenge_id, user_id)
);

create table matches (
  id             text primary key,
  challenge_id   text unique references challenges(id),
  sport_id       text not null references sports(id),
  type           text not null check (type in ('INDIVIDUAL','TEAM')),
  title          text not null,
  scheduled_at   timestamptz not null,
  court_id       text references courts(id),
  facility_name  text,
  venue_text     text,
  booking_id     text references bookings(id),
  status         text not null default 'SCHEDULED'
    check (status in ('SCHEDULED','IN_PROGRESS','COMPLETED','VERIFIED','DISPUTED','CANCELLED')),
  result_summary text,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create index idx_matches_status on matches(status, scheduled_at);

create table faculty_assignments (
  id              text primary key,
  match_id        text not null unique references matches(id) on delete cascade,
  faculty_user_id text not null references users(id),
  status          text not null default 'ASSIGNED'
    check (status in ('ASSIGNED','CONFIRMED','IN_PROGRESS','COMPLETED','REASSIGNED')),
  assigned_at     timestamptz not null default now(),
  confirmed_at    timestamptz,
  started_at      timestamptz,
  created_by      text
);
create index idx_assign_faculty on faculty_assignments(faculty_user_id, status);

create table match_scores (
  id           text primary key,
  match_id     text not null references matches(id) on delete cascade,
  side_a_label text not null,
  side_a_score text not null,
  side_b_label text not null,
  side_b_score text not null,
  winner_side  text check (winner_side in ('A','B','DRAW')),
  detail       jsonb not null default '{}'::jsonb,
  recorded_by  text not null references users(id),
  created_at   timestamptz not null default now()
);

create table match_events (
  id          text primary key,
  match_id    text not null references matches(id) on delete cascade,
  minute      text,
  event_type  text not null,
  side        text,
  description text,
  created_by  text not null references users(id),
  created_at  timestamptz not null default now()
);

create table match_reports (
  id           text primary key,
  match_id     text not null unique references matches(id) on delete cascade,
  faculty_id   text not null references users(id),
  summary      text not null,
  incidents    text,
  submitted_at timestamptz not null default now(),
  status       text not null default 'SUBMITTED' check (status in ('SUBMITTED','VERIFIED','DISPUTED','REJECTED')),
  verified_by  text references users(id),
  verified_at  timestamptz
);

create table match_media (
  id          text primary key,
  match_id    text not null references matches(id) on delete cascade,
  type        text not null check (type in ('IMAGE','VIDEO')),
  url         text not null,
  caption     text,
  uploaded_by text not null references users(id),
  created_at  timestamptz not null default now()
);

create table rankings (
  id             text primary key,
  subject_type   text not null check (subject_type in ('PLAYER','TEAM')),
  subject_id     text not null,
  sport_id       text not null references sports(id),
  points         integer not null default 1000,
  wins           integer not null default 0,
  losses         integer not null default 0,
  draws          integer not null default 0,
  matches_played integer not null default 0,
  rank_position  integer not null default 0,
  updated_at     timestamptz not null default now(),
  unique (subject_type, subject_id, sport_id)
);
create index idx_rankings_sport on rankings(sport_id, points desc);

-- ---------------------------------------------------------------------------
-- Communication, support and audit
-- ---------------------------------------------------------------------------

create table notifications (
  id         text primary key,
  user_id    text not null references users(id) on delete cascade,
  type       text not null,
  title      text not null,
  body       text,
  link       text,
  read_at    timestamptz,
  created_at timestamptz not null default now()
);
create index idx_notifications_user on notifications(user_id, created_at desc);

create table support_tickets (
  id          text primary key,
  user_id     text not null references users(id) on delete cascade,
  subject     text not null,
  category    text not null default 'OTHER',
  message     text not null,
  status      text not null default 'OPEN' check (status in ('OPEN','IN_REVIEW','RESOLVED','CLOSED')),
  admin_reply text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create table disputes (
  id          text primary key,
  match_id    text not null references matches(id) on delete cascade,
  raised_by   text not null references users(id),
  reason      text not null,
  status      text not null default 'OPEN' check (status in ('OPEN','RESOLVED','REJECTED')),
  resolution  text,
  resolved_by text references users(id),
  created_at  timestamptz not null default now(),
  resolved_at timestamptz
);

create table audit_logs (
  id          text primary key,
  actor_id    text,
  actor_role  text,
  action      text not null,
  entity_type text,
  entity_id   text,
  metadata    jsonb not null default '{}'::jsonb,
  ip          text,
  created_at  timestamptz not null default now()
);
create index idx_audit_created on audit_logs(created_at desc);

-- ---------------------------------------------------------------------------
-- Assistant knowledge base and conversations
-- ---------------------------------------------------------------------------

create table knowledge_documents (
  id            text primary key,
  collection    text not null,
  title         text not null,
  allowed_roles jsonb not null default '["PLAYER","FACULTY","OWNER","ADMIN"]'::jsonb,
  source        text,
  version       text not null default '1',
  updated_at    timestamptz not null default now()
);

create table knowledge_chunks (
  id          text primary key,
  document_id text not null references knowledge_documents(id) on delete cascade,
  ordinal     integer not null,
  heading     text,
  content     text not null,
  embedding   vector(384) not null,
  token_count integer not null default 0
);
create index idx_chunks_doc on knowledge_chunks(document_id);
-- Cosine distance index for semantic search.
create index idx_chunks_embedding on knowledge_chunks
  using hnsw (embedding vector_cosine_ops);

create table chat_sessions (
  id         text primary key,
  user_id    text not null references users(id) on delete cascade,
  role       text not null,
  title      text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table chat_messages (
  id         text primary key,
  session_id text not null references chat_sessions(id) on delete cascade,
  role       text not null check (role in ('USER','ASSISTANT','TOOL','SYSTEM')),
  content    text not null,
  sources    jsonb not null default '[]'::jsonb,
  tool_calls jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);
create index idx_chat_messages_session on chat_messages(session_id, created_at);

-- ---------------------------------------------------------------------------
-- Convenience view used by the assistant and the rankings page
-- ---------------------------------------------------------------------------

create or replace view ranking_board as
select r.*, s.name as sport_name,
       case when r.subject_type = 'PLAYER' then u.full_name else t.name end as display_name
from rankings r
join sports s on s.id = r.sport_id
left join users u on r.subject_type = 'PLAYER' and u.id = r.subject_id
left join teams t on r.subject_type = 'TEAM' and t.id = r.subject_id
order by r.sport_id, r.points desc;
