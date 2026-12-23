-- ArenaX feature enhancements (SQLite).
-- Adds the location hierarchy, richer sports preferences and richer challenges.
-- Safe on an existing database: only CREATE TABLE and ADD COLUMN statements.

CREATE TABLE countries (
  id   TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  code TEXT NOT NULL UNIQUE
);

CREATE TABLE states (
  id         TEXT PRIMARY KEY,
  country_id TEXT NOT NULL REFERENCES countries(id) ON DELETE CASCADE,
  name       TEXT NOT NULL,
  code       TEXT,
  UNIQUE (country_id, name)
);
CREATE INDEX idx_states_country ON states(country_id);

CREATE TABLE districts (
  id       TEXT PRIMARY KEY,
  state_id TEXT NOT NULL REFERENCES states(id) ON DELETE CASCADE,
  name     TEXT NOT NULL,
  UNIQUE (state_id, name)
);
CREATE INDEX idx_districts_state ON districts(state_id);

CREATE TABLE cities (
  id          TEXT PRIMARY KEY,
  district_id TEXT NOT NULL REFERENCES districts(id) ON DELETE CASCADE,
  name        TEXT NOT NULL,
  UNIQUE (district_id, name)
);
CREATE INDEX idx_cities_district ON cities(district_id);

ALTER TABLE player_sports ADD COLUMN playing_position TEXT;
ALTER TABLE player_sports ADD COLUMN experience_years INTEGER NOT NULL DEFAULT 0;
ALTER TABLE player_sports ADD COLUMN preferred_format TEXT;
ALTER TABLE player_sports ADD COLUMN interest_type TEXT NOT NULL DEFAULT 'CASUAL';

ALTER TABLE grounds ADD COLUMN country_id TEXT;
ALTER TABLE grounds ADD COLUMN state_id TEXT;
ALTER TABLE grounds ADD COLUMN district_id TEXT;
ALTER TABLE grounds ADD COLUMN city_id TEXT;
CREATE INDEX idx_grounds_location ON grounds(state_id, district_id, city_id);

ALTER TABLE challenges ADD COLUMN title TEXT;
ALTER TABLE challenges ADD COLUMN description TEXT;
ALTER TABLE challenges ADD COLUMN challenge_type TEXT NOT NULL DEFAULT 'FRIENDLY';
ALTER TABLE challenges ADD COLUMN format TEXT;
ALTER TABLE challenges ADD COLUMN ground_id TEXT;
ALTER TABLE challenges ADD COLUMN city TEXT;
ALTER TABLE challenges ADD COLUMN players_needed INTEGER;
ALTER TABLE challenges ADD COLUMN rules TEXT;
ALTER TABLE challenges ADD COLUMN entry_fee REAL NOT NULL DEFAULT 0;
ALTER TABLE challenges ADD COLUMN prize TEXT;
CREATE INDEX idx_challenges_sport ON challenges(sport_id, status);
CREATE INDEX idx_challenges_date ON challenges(proposed_date);
