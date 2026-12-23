-- ArenaX feature enhancements (PostgreSQL).
-- Mirrors db/migrations/002_enhancements.sql. Safe on an existing database.

create table countries (
  id   text primary key,
  name text not null unique,
  code text not null unique
);

create table states (
  id         text primary key,
  country_id text not null references countries(id) on delete cascade,
  name       text not null,
  code       text,
  unique (country_id, name)
);
create index idx_states_country on states(country_id);

create table districts (
  id       text primary key,
  state_id text not null references states(id) on delete cascade,
  name     text not null,
  unique (state_id, name)
);
create index idx_districts_state on districts(state_id);

create table cities (
  id          text primary key,
  district_id text not null references districts(id) on delete cascade,
  name        text not null,
  unique (district_id, name)
);
create index idx_cities_district on cities(district_id);

alter table player_sports add column playing_position text;
alter table player_sports add column experience_years integer not null default 0;
alter table player_sports add column preferred_format text;
alter table player_sports add column interest_type text not null default 'CASUAL';

alter table grounds add column country_id text;
alter table grounds add column state_id text;
alter table grounds add column district_id text;
alter table grounds add column city_id text;
create index idx_grounds_location on grounds(state_id, district_id, city_id);

alter table challenges add column title text;
alter table challenges add column description text;
alter table challenges add column challenge_type text not null default 'FRIENDLY';
alter table challenges add column format text;
alter table challenges add column ground_id text;
alter table challenges add column city text;
alter table challenges add column players_needed integer;
alter table challenges add column rules text;
alter table challenges add column entry_fee double precision not null default 0;
alter table challenges add column prize text;
create index idx_challenges_sport on challenges(sport_id, status);
create index idx_challenges_date on challenges(proposed_date);
