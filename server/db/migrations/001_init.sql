-- ArenaX initial schema.
-- Portable SQL: TEXT ids, ISO timestamps, CHECK constraints for enums.
-- The same statements load into PostgreSQL with small type changes (see docs/DATABASE.md).

PRAGMA foreign_keys = ON;

CREATE TABLE users (
  id                TEXT PRIMARY KEY,
  role              TEXT NOT NULL CHECK (role IN ('PLAYER','FACULTY','OWNER','ADMIN')),
  full_name         TEXT NOT NULL,
  email             TEXT UNIQUE,
  mobile            TEXT UNIQUE,
  password_hash     TEXT NOT NULL,
  date_of_birth     TEXT,
  status            TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','SUSPENDED','PENDING')),
  player_id         TEXT UNIQUE,
  faculty_id        TEXT UNIQUE,
  organisation_id   TEXT,
  avatar_url        TEXT,
  email_verified    INTEGER NOT NULL DEFAULT 0,
  mobile_verified   INTEGER NOT NULL DEFAULT 0,
  last_login_at     TEXT,
  created_at        TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at        TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_users_role ON users(role);
CREATE INDEX idx_users_org ON users(organisation_id);

CREATE TABLE pending_registrations (
  id            TEXT PRIMARY KEY,
  full_name     TEXT NOT NULL,
  date_of_birth TEXT NOT NULL,
  email         TEXT,
  mobile        TEXT,
  password_hash TEXT NOT NULL,
  channel       TEXT NOT NULL CHECK (channel IN ('EMAIL','MOBILE')),
  code_hash     TEXT NOT NULL,
  attempts      INTEGER NOT NULL DEFAULT 0,
  expires_at    TEXT NOT NULL,
  created_at    TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE otp_codes (
  id          TEXT PRIMARY KEY,
  user_id     TEXT REFERENCES users(id) ON DELETE CASCADE,
  destination TEXT NOT NULL,
  channel     TEXT NOT NULL CHECK (channel IN ('EMAIL','MOBILE')),
  purpose     TEXT NOT NULL CHECK (purpose IN ('REGISTER','RESET','LOGIN','PROFILE')),
  code_hash   TEXT NOT NULL,
  attempts    INTEGER NOT NULL DEFAULT 0,
  consumed_at TEXT,
  expires_at  TEXT NOT NULL,
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_otp_user ON otp_codes(user_id, purpose);

CREATE TABLE rate_limits (
  id         TEXT PRIMARY KEY,
  bucket     TEXT NOT NULL,
  identifier TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_rate_bucket ON rate_limits(bucket, identifier, created_at);

CREATE TABLE organisations (
  id             TEXT PRIMARY KEY,
  name           TEXT NOT NULL,
  org_code       TEXT NOT NULL UNIQUE,
  owner_user_id  TEXT REFERENCES users(id),
  contact_email  TEXT,
  contact_mobile TEXT,
  address        TEXT,
  city           TEXT,
  status         TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','ACTIVE','SUSPENDED')),
  created_at     TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE organisation_members (
  id              TEXT PRIMARY KEY,
  organisation_id TEXT NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  user_id         TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role_in_org     TEXT NOT NULL DEFAULT 'STAFF',
  created_at      TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (organisation_id, user_id)
);

CREATE TABLE player_profiles (
  user_id       TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  bio           TEXT,
  photo_url     TEXT,
  city          TEXT,
  area          TEXT,
  playing_position TEXT,
  skill_level   TEXT NOT NULL DEFAULT 'BEGINNER' CHECK (skill_level IN ('BEGINNER','INTERMEDIATE','ADVANCED','PRO')),
  wins          INTEGER NOT NULL DEFAULT 0,
  losses        INTEGER NOT NULL DEFAULT 0,
  draws         INTEGER NOT NULL DEFAULT 0,
  matches_played INTEGER NOT NULL DEFAULT 0,
  achievements  TEXT NOT NULL DEFAULT '[]',
  privacy_show_contact INTEGER NOT NULL DEFAULT 0,
  notify_email  INTEGER NOT NULL DEFAULT 1,
  notify_push   INTEGER NOT NULL DEFAULT 1,
  updated_at    TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE faculty_profiles (
  user_id         TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  faculty_id      TEXT NOT NULL UNIQUE,
  organisation_id TEXT REFERENCES organisations(id),
  sports          TEXT NOT NULL DEFAULT '[]',
  bio             TEXT,
  verified_at     TEXT,
  updated_at      TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE sports (
  id              TEXT PRIMARY KEY,
  name            TEXT NOT NULL UNIQUE,
  category        TEXT NOT NULL CHECK (category IN ('INDOOR','OUTDOOR')),
  participation   TEXT NOT NULL CHECK (participation IN ('SINGLES','DOUBLES','TEAM')),
  scoring_notes   TEXT,
  min_players     INTEGER NOT NULL DEFAULT 1,
  max_players     INTEGER NOT NULL DEFAULT 2,
  icon            TEXT,
  is_active       INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE player_sports (
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  sport_id    TEXT NOT NULL REFERENCES sports(id) ON DELETE CASCADE,
  skill_level TEXT NOT NULL DEFAULT 'BEGINNER',
  is_preferred INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY (user_id, sport_id)
);
CREATE INDEX idx_player_sports_sport ON player_sports(sport_id);

CREATE TABLE grounds (
  id              TEXT PRIMARY KEY,
  organisation_id TEXT NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  name            TEXT NOT NULL,
  description     TEXT,
  address         TEXT,
  city            TEXT,
  area            TEXT,
  latitude        REAL,
  longitude       REAL,
  photo_url       TEXT,
  open_time       TEXT NOT NULL DEFAULT '06:00',
  close_time      TEXT NOT NULL DEFAULT '22:00',
  status          TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','MAINTENANCE','INACTIVE')),
  created_at      TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_grounds_city ON grounds(city);

CREATE TABLE facilities (
  id          TEXT PRIMARY KEY,
  ground_id   TEXT NOT NULL REFERENCES grounds(id) ON DELETE CASCADE,
  name        TEXT NOT NULL,
  type        TEXT NOT NULL CHECK (type IN ('INDOOR','OUTDOOR')),
  description TEXT,
  photo_url   TEXT,
  capacity    INTEGER NOT NULL DEFAULT 10,
  status      TEXT NOT NULL DEFAULT 'ACTIVE',
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE facility_sports (
  facility_id TEXT NOT NULL REFERENCES facilities(id) ON DELETE CASCADE,
  sport_id    TEXT NOT NULL REFERENCES sports(id) ON DELETE CASCADE,
  PRIMARY KEY (facility_id, sport_id)
);

CREATE TABLE courts (
  id              TEXT PRIMARY KEY,
  facility_id     TEXT NOT NULL REFERENCES facilities(id) ON DELETE CASCADE,
  name            TEXT NOT NULL,
  surface         TEXT,
  price_per_hour  REAL NOT NULL DEFAULT 0,
  capacity        INTEGER NOT NULL DEFAULT 10,
  status          TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','MAINTENANCE','INACTIVE')),
  created_at      TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE booking_slots (
  id          TEXT PRIMARY KEY,
  court_id    TEXT NOT NULL REFERENCES courts(id) ON DELETE CASCADE,
  slot_date   TEXT NOT NULL,
  start_time  TEXT NOT NULL,
  end_time    TEXT NOT NULL,
  price       REAL NOT NULL DEFAULT 0,
  status      TEXT NOT NULL DEFAULT 'AVAILABLE' CHECK (status IN ('AVAILABLE','BLOCKED','MAINTENANCE')),
  note        TEXT,
  created_at  TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (court_id, slot_date, start_time)
);
CREATE INDEX idx_slots_date ON booking_slots(slot_date, status);

CREATE TABLE bookings (
  id               TEXT PRIMARY KEY,
  slot_id          TEXT NOT NULL REFERENCES booking_slots(id) ON DELETE CASCADE,
  player_id        TEXT NOT NULL REFERENCES users(id),
  purpose          TEXT NOT NULL DEFAULT 'PRACTICE' CHECK (purpose IN ('PRACTICE','MATCH','COACHING','TRAINING')),
  status           TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','CONFIRMED','REJECTED','CANCELLED','COMPLETED')),
  amount           REAL NOT NULL DEFAULT 0,
  note             TEXT,
  rejection_reason TEXT,
  match_id         TEXT,
  decided_at       TEXT,
  created_at       TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at       TEXT NOT NULL DEFAULT (datetime('now'))
);
-- Double booking guard: one active booking per slot.
CREATE UNIQUE INDEX uq_booking_active_slot ON bookings(slot_id) WHERE status IN ('PENDING','CONFIRMED','COMPLETED');
CREATE INDEX idx_bookings_player ON bookings(player_id);

CREATE TABLE payments (
  id         TEXT PRIMARY KEY,
  booking_id TEXT NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  amount     REAL NOT NULL,
  method     TEXT NOT NULL DEFAULT 'MOCK' CHECK (method IN ('MOCK','UPI','CARD','CASH')),
  status     TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','PAID','REFUNDED','FAILED')),
  reference  TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE teams (
  id              TEXT PRIMARY KEY,
  name            TEXT NOT NULL UNIQUE,
  sport_id        TEXT NOT NULL REFERENCES sports(id),
  captain_id      TEXT NOT NULL REFERENCES users(id),
  description     TEXT,
  logo_url        TEXT,
  city            TEXT,
  status          TEXT NOT NULL DEFAULT 'ACTIVE'
  ,created_at     TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_teams_sport ON teams(sport_id);

CREATE TABLE team_members (
  id        TEXT PRIMARY KEY,
  team_id   TEXT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  player_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role      TEXT NOT NULL DEFAULT 'MEMBER' CHECK (role IN ('CAPTAIN','MEMBER')),
  joined_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (team_id, player_id)
);

CREATE TABLE team_invites (
  id         TEXT PRIMARY KEY,
  team_id    TEXT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  player_id  TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  invited_by TEXT NOT NULL REFERENCES users(id),
  status     TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','ACCEPTED','DECLINED')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (team_id, player_id)
);

CREATE TABLE friend_requests (
  id           TEXT PRIMARY KEY,
  from_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  to_user_id   TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status       TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','ACCEPTED','DECLINED','BLOCKED')),
  created_at   TEXT NOT NULL DEFAULT (datetime('now')),
  responded_at TEXT,
  UNIQUE (from_user_id, to_user_id),
  CHECK (from_user_id <> to_user_id)
);
CREATE INDEX idx_friend_to ON friend_requests(to_user_id, status);

CREATE TABLE challenges (
  id               TEXT PRIMARY KEY,
  type             TEXT NOT NULL CHECK (type IN ('INDIVIDUAL','TEAM')),
  sport_id         TEXT NOT NULL REFERENCES sports(id),
  challenger_id    TEXT NOT NULL REFERENCES users(id),
  opponent_id      TEXT REFERENCES users(id),
  challenger_team_id TEXT REFERENCES teams(id),
  opponent_team_id TEXT REFERENCES teams(id),
  proposed_date    TEXT NOT NULL,
  proposed_time    TEXT NOT NULL,
  court_id         TEXT REFERENCES courts(id),
  message          TEXT,
  status           TEXT NOT NULL DEFAULT 'PENDING'
    CHECK (status IN ('PENDING','ACCEPTED','DECLINED','CANCELLED','EXPIRED','SCHEDULED','IN_PROGRESS','COMPLETED','DISPUTED')),
  expires_at       TEXT NOT NULL,
  responded_at     TEXT,
  created_at       TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_challenges_opponent ON challenges(opponent_id, status);
CREATE INDEX idx_challenges_team ON challenges(opponent_team_id, status);

CREATE TABLE challenge_participants (
  id           TEXT PRIMARY KEY,
  challenge_id TEXT NOT NULL REFERENCES challenges(id) ON DELETE CASCADE,
  user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  side         TEXT NOT NULL CHECK (side IN ('CHALLENGER','OPPONENT')),
  UNIQUE (challenge_id, user_id)
);

CREATE TABLE matches (
  id            TEXT PRIMARY KEY,
  challenge_id  TEXT UNIQUE REFERENCES challenges(id),
  sport_id      TEXT NOT NULL REFERENCES sports(id),
  type          TEXT NOT NULL CHECK (type IN ('INDIVIDUAL','TEAM')),
  title         TEXT NOT NULL,
  scheduled_at  TEXT NOT NULL,
  court_id      TEXT REFERENCES courts(id),
  facility_name TEXT,
  venue_text    TEXT,
  booking_id    TEXT REFERENCES bookings(id),
  status        TEXT NOT NULL DEFAULT 'SCHEDULED'
    CHECK (status IN ('SCHEDULED','IN_PROGRESS','COMPLETED','VERIFIED','DISPUTED','CANCELLED')),
  result_summary TEXT,
  created_at    TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at    TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_matches_status ON matches(status, scheduled_at);

CREATE TABLE faculty_assignments (
  id             TEXT PRIMARY KEY,
  match_id       TEXT NOT NULL UNIQUE REFERENCES matches(id) ON DELETE CASCADE,
  faculty_user_id TEXT NOT NULL REFERENCES users(id),
  status         TEXT NOT NULL DEFAULT 'ASSIGNED'
    CHECK (status IN ('ASSIGNED','CONFIRMED','IN_PROGRESS','COMPLETED','REASSIGNED')),
  assigned_at    TEXT NOT NULL DEFAULT (datetime('now')),
  confirmed_at   TEXT,
  started_at     TEXT,
  created_by     TEXT
);
CREATE INDEX idx_assign_faculty ON faculty_assignments(faculty_user_id, status);

CREATE TABLE match_scores (
  id            TEXT PRIMARY KEY,
  match_id      TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  side_a_label  TEXT NOT NULL,
  side_a_score  TEXT NOT NULL,
  side_b_label  TEXT NOT NULL,
  side_b_score  TEXT NOT NULL,
  winner_side   TEXT CHECK (winner_side IN ('A','B','DRAW')),
  detail        TEXT NOT NULL DEFAULT '{}',
  recorded_by   TEXT NOT NULL REFERENCES users(id),
  created_at    TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE match_events (
  id          TEXT PRIMARY KEY,
  match_id    TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  minute      TEXT,
  event_type  TEXT NOT NULL,
  side        TEXT,
  description TEXT,
  created_by  TEXT NOT NULL REFERENCES users(id),
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE match_reports (
  id            TEXT PRIMARY KEY,
  match_id      TEXT NOT NULL UNIQUE REFERENCES matches(id) ON DELETE CASCADE,
  faculty_id    TEXT NOT NULL REFERENCES users(id),
  summary       TEXT NOT NULL,
  incidents     TEXT,
  submitted_at  TEXT NOT NULL DEFAULT (datetime('now')),
  status        TEXT NOT NULL DEFAULT 'SUBMITTED'
    CHECK (status IN ('SUBMITTED','VERIFIED','DISPUTED','REJECTED')),
  verified_by   TEXT REFERENCES users(id),
  verified_at   TEXT
);

CREATE TABLE match_media (
  id          TEXT PRIMARY KEY,
  match_id    TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  type        TEXT NOT NULL CHECK (type IN ('IMAGE','VIDEO')),
  url         TEXT NOT NULL,
  caption     TEXT,
  uploaded_by TEXT NOT NULL REFERENCES users(id),
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE rankings (
  id             TEXT PRIMARY KEY,
  subject_type   TEXT NOT NULL CHECK (subject_type IN ('PLAYER','TEAM')),
  subject_id     TEXT NOT NULL,
  sport_id       TEXT NOT NULL REFERENCES sports(id),
  points         INTEGER NOT NULL DEFAULT 1000,
  wins           INTEGER NOT NULL DEFAULT 0,
  losses         INTEGER NOT NULL DEFAULT 0,
  draws          INTEGER NOT NULL DEFAULT 0,
  matches_played INTEGER NOT NULL DEFAULT 0,
  rank_position  INTEGER NOT NULL DEFAULT 0,
  updated_at     TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (subject_type, subject_id, sport_id)
);
CREATE INDEX idx_rankings_sport ON rankings(sport_id, points DESC);

CREATE TABLE notifications (
  id         TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type       TEXT NOT NULL,
  title      TEXT NOT NULL,
  body       TEXT,
  link       TEXT,
  read_at    TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_notifications_user ON notifications(user_id, created_at DESC);

CREATE TABLE support_tickets (
  id          TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  subject     TEXT NOT NULL,
  category    TEXT NOT NULL DEFAULT 'OTHER',
  message     TEXT NOT NULL,
  status      TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN','IN_REVIEW','RESOLVED','CLOSED')),
  admin_reply TEXT,
  created_at  TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE disputes (
  id          TEXT PRIMARY KEY,
  match_id    TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  raised_by   TEXT NOT NULL REFERENCES users(id),
  reason      TEXT NOT NULL,
  status      TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN','RESOLVED','REJECTED')),
  resolution  TEXT,
  resolved_by TEXT REFERENCES users(id),
  created_at  TEXT NOT NULL DEFAULT (datetime('now')),
  resolved_at TEXT
);

CREATE TABLE audit_logs (
  id          TEXT PRIMARY KEY,
  actor_id    TEXT,
  actor_role  TEXT,
  action      TEXT NOT NULL,
  entity_type TEXT,
  entity_id   TEXT,
  metadata    TEXT NOT NULL DEFAULT '{}',
  ip          TEXT,
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_audit_created ON audit_logs(created_at DESC);

CREATE TABLE knowledge_documents (
  id            TEXT PRIMARY KEY,
  collection    TEXT NOT NULL,
  title         TEXT NOT NULL,
  allowed_roles TEXT NOT NULL DEFAULT '["PLAYER","FACULTY","OWNER","ADMIN"]',
  source        TEXT,
  version       TEXT NOT NULL DEFAULT '1',
  updated_at    TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE knowledge_chunks (
  id          TEXT PRIMARY KEY,
  document_id TEXT NOT NULL REFERENCES knowledge_documents(id) ON DELETE CASCADE,
  ordinal     INTEGER NOT NULL,
  heading     TEXT,
  content     TEXT NOT NULL,
  embedding   TEXT NOT NULL,
  token_count INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX idx_chunks_doc ON knowledge_chunks(document_id);

CREATE TABLE chat_sessions (
  id         TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role       TEXT NOT NULL,
  title      TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE chat_messages (
  id         TEXT PRIMARY KEY,
  session_id TEXT NOT NULL REFERENCES chat_sessions(id) ON DELETE CASCADE,
  role       TEXT NOT NULL CHECK (role IN ('USER','ASSISTANT','TOOL','SYSTEM')),
  content    TEXT NOT NULL,
  sources    TEXT NOT NULL DEFAULT '[]',
  tool_calls TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_chat_messages_session ON chat_messages(session_id, created_at);
