-- Row Level Security for ArenaX on Supabase.
-- Run after 001_schema.sql. This is the second layer of defence, not the only one.
--
-- The API connects with the service role key, which bypasses RLS, so the API keeps its own
-- role and ownership checks. These policies stop a leaked anon key from reading private data
-- through the Supabase client libraries.

alter table users enable row level security;
alter table pending_registrations enable row level security;
alter table otp_codes enable row level security;
alter table rate_limits enable row level security;
alter table organisations enable row level security;
alter table organisation_members enable row level security;
alter table player_profiles enable row level security;
alter table faculty_profiles enable row level security;
alter table sports enable row level security;
alter table player_sports enable row level security;
alter table grounds enable row level security;
alter table facilities enable row level security;
alter table facility_sports enable row level security;
alter table courts enable row level security;
alter table booking_slots enable row level security;
alter table bookings enable row level security;
alter table payments enable row level security;
alter table teams enable row level security;
alter table team_members enable row level security;
alter table team_invites enable row level security;
alter table friend_requests enable row level security;
alter table challenges enable row level security;
alter table challenge_participants enable row level security;
alter table matches enable row level security;
alter table faculty_assignments enable row level security;
alter table match_scores enable row level security;
alter table match_events enable row level security;
alter table match_reports enable row level security;
alter table match_media enable row level security;
alter table rankings enable row level security;
alter table notifications enable row level security;
alter table support_tickets enable row level security;
alter table disputes enable row level security;
alter table audit_logs enable row level security;
alter table knowledge_documents enable row level security;
alter table knowledge_chunks enable row level security;
alter table chat_sessions enable row level security;
alter table chat_messages enable row level security;

-- No direct table access for the public anonymous role.
revoke all on all tables in schema public from anon;

-- Public catalogue: anyone may read sports and active grounds through the API or a client.
create policy "catalogue sports readable" on sports
  for select to anon, authenticated using (is_active);

create policy "catalogue grounds readable" on grounds
  for select to anon, authenticated using (status = 'ACTIVE');

create policy "catalogue facilities readable" on facilities
  for select to anon, authenticated using (status = 'ACTIVE');

create policy "catalogue courts readable" on courts
  for select to anon, authenticated using (status = 'ACTIVE');

-- Signed-in users may read their own rows only. The API uses the service role, so a
-- normal user session cannot read another user's bookings, chats or notifications.
create policy "own user row" on users
  for select to authenticated using (id = auth.uid()::text);

create policy "own profile" on player_profiles
  for select to authenticated using (user_id = auth.uid()::text);

create policy "own notifications" on notifications
  for select to authenticated using (user_id = auth.uid()::text);

create policy "own chat sessions" on chat_sessions
  for select to authenticated using (user_id = auth.uid()::text);

create policy "own chat messages" on chat_messages
  for select to authenticated
  using (session_id in (select id from chat_sessions where user_id = auth.uid()::text));

create policy "own bookings" on bookings
  for select to authenticated using (player_id = auth.uid()::text);

create policy "own tickets" on support_tickets
  for select to authenticated using (user_id = auth.uid()::text);

-- Everything else stays closed to anon and authenticated roles.
-- The API service role is the only reader of audit_logs, disputes, match reports and OTP data.
