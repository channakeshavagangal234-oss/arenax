/**
 * Development seed. DESTRUCTIVE: it empties every table and writes sample data.
 * Run with: npm --workspace server run db:seed
 */
import bcrypt from 'bcryptjs';
import { all, run, transaction } from '../src/db.js';
import { prepareDatabase } from '../src/app.js';
import { id, nowIso, publicCode } from '../src/http.js';
import { ingestKnowledge } from '../src/rag/knowledge.js';
import { findCityByName } from '../src/services/locations.js';

const SPORTS = [
  ['cricket', 'Cricket', 'OUTDOOR', 'TEAM', 11, 16],
  ['football', 'Football', 'OUTDOOR', 'TEAM', 7, 14],
  ['basketball', 'Basketball', 'OUTDOOR', 'TEAM', 3, 10],
  ['volleyball', 'Volleyball', 'OUTDOOR', 'TEAM', 6, 12],
  ['tennis', 'Tennis', 'OUTDOOR', 'SINGLES', 2, 4],
  ['kabaddi', 'Kabaddi', 'OUTDOOR', 'TEAM', 7, 12],
  ['kho-kho', 'Kho-Kho', 'OUTDOOR', 'TEAM', 9, 12],
  ['athletics', 'Athletics', 'OUTDOOR', 'SINGLES', 1, 8],
  ['swimming', 'Swimming', 'OUTDOOR', 'SINGLES', 1, 8],
  ['boxing', 'Boxing', 'OUTDOOR', 'SINGLES', 2, 2],
  ['archery', 'Archery', 'OUTDOOR', 'SINGLES', 1, 4],
  ['badminton', 'Badminton', 'INDOOR', 'DOUBLES', 2, 4],
  ['chess', 'Chess', 'INDOOR', 'SINGLES', 2, 2],
  ['carrom', 'Carrom', 'INDOOR', 'DOUBLES', 2, 4],
  ['table-tennis', 'Table Tennis', 'INDOOR', 'SINGLES', 2, 4],
  ['squash', 'Squash', 'INDOOR', 'SINGLES', 2, 2],
  ['snooker', 'Snooker', 'INDOOR', 'SINGLES', 2, 2],
  ['yoga', 'Yoga', 'INDOOR', 'SINGLES', 1, 20],
] as const;

const PASSWORD = {
  player: 'Player@123',
  faculty: 'Faculty@123',
  owner: 'Owner@123',
  admin: 'Admin@123',
};

async function clearAll() {
  const tables = [
    'chat_messages', 'chat_sessions', 'knowledge_chunks', 'knowledge_documents',
    'notifications', 'audit_logs', 'support_tickets', 'disputes', 'match_media',
    'match_reports', 'match_events', 'match_scores', 'faculty_assignments', 'matches',
    'challenge_participants', 'challenges', 'friend_requests', 'team_invites', 'team_members',
    'teams', 'payments', 'bookings', 'booking_slots', 'courts', 'facility_sports',
    'facilities', 'grounds', 'player_sports', 'rankings', 'player_profiles', 'faculty_profiles',
    'organisation_members', 'organisations', 'otp_codes', 'pending_registrations',
    'rate_limits', 'users', 'sports',
  ];
  for (const table of tables) await run(`DELETE FROM ${table}`);
}

function datePlus(days: number) {
  const date = new Date();
  date.setDate(date.getDate() + days);
  return date.toISOString().slice(0, 10);
}

async function main() {
  await prepareDatabase(true);
  await transaction(clearAll);

  const playerHash = await bcrypt.hash(PASSWORD.player, 10);
  const facultyHash = await bcrypt.hash(PASSWORD.faculty, 10);
  const ownerHash = await bcrypt.hash(PASSWORD.owner, 10);
  const adminHash = await bcrypt.hash(PASSWORD.admin, 10);

  const summary: string[] = [];

  await transaction(async () => {
    for (const [slug, name, category, participation, minPlayers, maxPlayers] of SPORTS) {
      await run(
        `INSERT INTO sports (id, name, category, participation, min_players, max_players, is_active)
         VALUES (?, ?, ?, ?, ?, ?, 1)`,
        [slug, name, category, participation, minPlayers, maxPlayers],
      );
    }

    // Administrator
    const adminId = id('usr');
    await run(
      `INSERT INTO users (id, role, full_name, email, mobile, password_hash, status, created_at, updated_at)
       VALUES (?, 'ADMIN', 'Platform Admin', 'admin@arenax.test', '+919000000001', ?, 'ACTIVE', ?, ?)`,
      [adminId, adminHash, nowIso(), nowIso()],
    );
    summary.push(`ADMIN  admin@arenax.test / ${PASSWORD.admin}`);

    // Organisations and owners
    const makeOrg = async (name: string, city: string, ownerName: string, email: string, mobile: string) => {
      const orgId = id('org');
      const orgCode = publicCode('ORG');
      const ownerId = id('usr');
      await run(
        `INSERT INTO organisations (id, name, org_code, owner_user_id, contact_email, contact_mobile, city, status, created_at)
         VALUES (?, ?, ?, NULL, ?, ?, ?, 'ACTIVE', ?)`,
        [orgId, name, orgCode, email, mobile, city, nowIso()],
      );
      await run(
        `INSERT INTO users (id, role, full_name, email, mobile, password_hash, status, organisation_id, created_at, updated_at)
         VALUES (?, 'OWNER', ?, ?, ?, ?, 'ACTIVE', ?, ?, ?)`,
        [ownerId, ownerName, email, mobile, ownerHash, orgId, nowIso(), nowIso()],
      );
      await run('UPDATE organisations SET owner_user_id = ? WHERE id = ?', [ownerId, orgId]);
      await run('INSERT INTO organisation_members (id, organisation_id, user_id, role_in_org) VALUES (?, ?, ?, ?)', [
        id('mem'), orgId, ownerId, 'OWNER',
      ]);
      summary.push(`OWNER  ${email} / ${PASSWORD.owner} / ${orgCode}`);
      return { orgId, ownerId };
    };

    const greenfield = await makeOrg('Greenfield Sports Club', 'Pune', 'Vikram Rao', 'owner@greenfield.test', '+919000000002');
    const smashpoint = await makeOrg('SmashPoint Indoor Arena', 'Mumbai', 'Nisha Kapoor', 'owner@smashpoint.test', '+919000000003');

    // Faculty
    const makeFaculty = async (name: string, email: string, mobile: string, orgId: string, sports: string[]) => {
      const userId = id('usr');
      const facultyId = publicCode('FAC');
      await run(
        `INSERT INTO users (id, role, full_name, email, mobile, password_hash, status, faculty_id, organisation_id, created_at, updated_at)
         VALUES (?, 'FACULTY', ?, ?, ?, ?, 'ACTIVE', ?, ?, ?, ?)`,
        [userId, name, email, mobile, facultyHash, facultyId, orgId, nowIso(), nowIso()],
      );
      await run(
        `INSERT INTO faculty_profiles (user_id, faculty_id, organisation_id, sports, verified_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [userId, facultyId, orgId, JSON.stringify(sports), nowIso(), nowIso()],
      );
      summary.push(`FACULTY ${email} / ${PASSWORD.faculty} / ${facultyId}  (${sports.join(', ')})`);
      return userId;
    };
    await makeFaculty('Dr. Anil Mehta', 'faculty@arenax.test', '+919000000004', greenfield.orgId, ['cricket', 'football', 'chess']);
    await makeFaculty('Prof. Sneha Iyer', 'sneha@arenax.test', '+919000000005', smashpoint.orgId, ['badminton', 'table-tennis', 'chess']);

    // Players
    const makePlayer = async (name: string, email: string, mobile: string, dob: string, skill: string, sports: string[], city: string) => {
      const userId = id('usr');
      const playerId = publicCode('AXP');
      await run(
        `INSERT INTO users (id, role, full_name, email, mobile, password_hash, date_of_birth, status, player_id, email_verified, created_at, updated_at)
         VALUES (?, 'PLAYER', ?, ?, ?, ?, ?, 'ACTIVE', ?, 1, ?, ?)`,
        [userId, name, email, mobile, playerHash, dob, playerId, nowIso(), nowIso()],
      );
      await run(
        `INSERT INTO player_profiles (user_id, city, skill_level, playing_position, bio, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [userId, city, skill, skill === 'PRO' ? 'All rounder' : 'Forward', `${name} plays on ArenaX.`, nowIso()],
      );
      for (const sportId of sports) {
        await run('INSERT INTO player_sports (user_id, sport_id, skill_level, is_preferred) VALUES (?, ?, ?, 1)', [
          userId, sportId, skill,
        ]);
      }
      summary.push(`PLAYER ${email} / ${PASSWORD.player} / ${playerId}`);
      return userId;
    };

    const aarav = await makePlayer('Aarav Sharma', 'player@arenax.test', '+919000000010', '2004-04-12', 'ADVANCED', ['cricket', 'chess', 'football'], 'Pune');
    const diya = await makePlayer('Diya Nair', 'diya@arenax.test', '+919000000011', '2005-09-03', 'INTERMEDIATE', ['chess', 'badminton'], 'Pune');
    const kabir = await makePlayer('Kabir Singh', 'kabir@arenax.test', '+919000000012', '2003-01-21', 'ADVANCED', ['cricket', 'badminton', 'table-tennis'], 'Pune');
    const meera = await makePlayer('Meera Joshi', 'meera@arenax.test', '+919000000013', '2006-06-18', 'BEGINNER', ['badminton', 'table-tennis'], 'Mumbai');
    await makePlayer('Rohan Das', 'rohan@arenax.test', '+919000000014', '2004-11-30', 'INTERMEDIATE', ['football', 'chess'], 'Pune');

    // Grounds, facilities, courts
    const makeGround = async (
      orgId: string,
      name: string,
      city: string,
      area: string,
      description: string,
      latitude: number,
      longitude: number,
    ) => {
      const groundId = id('gnd');
      const location = await findCityByName(area) ?? await findCityByName(city);
      await run(
        `INSERT INTO grounds (id, organisation_id, name, description, address, city, area, open_time, close_time, status, created_at,
           country_id, state_id, district_id, city_id, latitude, longitude)
         VALUES (?, ?, ?, ?, ?, ?, ?, '06:00', '22:00', 'ACTIVE', ?, ?, ?, ?, ?, ?, ?)`,
        [
          groundId, orgId, name, description, `${area}, ${city}`, city, area, nowIso(),
          'co-in', location?.state_id ?? null, location?.district_id ?? null, location?.city_id ?? null,
          latitude, longitude,
        ],
      );
      return groundId;
    };
    const makeFacility = async (groundId: string, name: string, type: 'INDOOR' | 'OUTDOOR', sports: string[], capacity: number) => {
      const facilityId = id('fac');
      await run(
        `INSERT INTO facilities (id, ground_id, name, type, description, capacity, status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, 'ACTIVE', ?)`,
        [facilityId, groundId, name, type, `${type === 'INDOOR' ? 'Indoor' : 'Outdoor'} facility for ${sports.join(', ')}.`, capacity, nowIso()],
      );
      for (const sportId of sports) {
        await run('INSERT INTO facility_sports (facility_id, sport_id) VALUES (?, ?)', [facilityId, sportId]);
      }
      return facilityId;
    };
    const makeCourt = async (facilityId: string, name: string, price: number, surface: string) => {
      const courtId = id('crt');
      await run(
        `INSERT INTO courts (id, facility_id, name, surface, price_per_hour, capacity, status, created_at)
         VALUES (?, ?, ?, ?, ?, 20, 'ACTIVE', ?)`,
        [courtId, facilityId, name, surface, price, nowIso()],
      );
      for (let day = 0; day < 7; day += 1) {
        for (let hour = 6; hour < 22; hour += 1) {
          await run(
            `INSERT INTO booking_slots (id, court_id, slot_date, start_time, end_time, price, status, created_at)
             VALUES (?, ?, ?, ?, ?, ?, 'AVAILABLE', ?)`,
            [
              id('slt'),
              courtId,
              datePlus(day),
              `${String(hour).padStart(2, '0')}:00`,
              `${String(hour + 1).padStart(2, '0')}:00`,
              price,
              nowIso(),
            ],
          );
        }
      }
      return courtId;
    };

    const cricketGround = await makeGround(greenfield.orgId, 'Greenfield Cricket Ground', 'Pune', 'Kothrud', 'Turf wicket with nets and a boundary.', 18.5074, 73.8077);
    const cricketFacility = await makeFacility(cricketGround, 'Main Ground', 'OUTDOOR', ['cricket', 'football'], 200);
    await makeCourt(cricketFacility, 'Main Turf', 1200, 'Natural turf');
    await makeCourt(cricketFacility, 'Practice Nets', 500, 'Cement');

    const tennisGround = await makeGround(greenfield.orgId, 'Greenfield Tennis Courts', 'Pune', 'Baner', 'Two hard courts with floodlights.', 18.559, 73.7868);
    const tennisFacility = await makeFacility(tennisGround, 'Tennis Arena', 'OUTDOOR', ['tennis'], 40);
    await makeCourt(tennisFacility, 'Court 1', 600, 'Hard');
    await makeCourt(tennisFacility, 'Court 2', 600, 'Hard');

    const indoorGround = await makeGround(smashpoint.orgId, 'SmashPoint Indoor Arena', 'Mumbai', 'Andheri', 'Six indoor courts for badminton, chess and table tennis.', 19.1197, 72.8464);
    const badmintonFacility = await makeFacility(indoorGround, 'Badminton Hall', 'INDOOR', ['badminton', 'table-tennis'], 60);
    await makeCourt(badmintonFacility, 'Badminton 1', 400, 'Synthetic');
    await makeCourt(badmintonFacility, 'Badminton 2', 400, 'Synthetic');
    const chessFacility = await makeFacility(indoorGround, 'Chess Room', 'INDOOR', ['chess', 'carrom'], 24);
    await makeCourt(chessFacility, 'Chess Table 1', 150, 'Wood');
    await makeCourt(chessFacility, 'Chess Table 2', 150, 'Wood');

    // Teams
    const makeTeam = async (name: string, sportId: string, captainId: string, members: string[], city: string) => {
      const teamId = id('tm');
      await run(
        `INSERT INTO teams (id, name, sport_id, captain_id, description, city, status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, 'ACTIVE', ?)`,
        [teamId, name, sportId, captainId, `${name} plays ${sportId} on ArenaX.`, city, nowIso()],
      );
      await run('INSERT INTO team_members (id, team_id, player_id, role) VALUES (?, ?, ?, ?)', [id('tmb'), teamId, captainId, 'CAPTAIN']);
      for (const member of members) {
        await run('INSERT INTO team_members (id, team_id, player_id, role) VALUES (?, ?, ?, ?)', [id('tmb'), teamId, member, 'MEMBER']);
      }
      return teamId;
    };
    const strikers = await makeTeam('Greenfield Strikers', 'cricket', aarav, [diya, kabir], 'Pune');
    const smashers = await makeTeam('Smashpoint Smashers', 'badminton', meera, [kabir], 'Mumbai');

    // Friends
    await run(
      `INSERT INTO friend_requests (id, from_user_id, to_user_id, status, created_at, responded_at)
       VALUES (?, ?, ?, 'ACCEPTED', ?, ?)`,
      [id('frq'), aarav, kabir, nowIso(), nowIso()],
    );
    await run(
      `INSERT INTO friend_requests (id, from_user_id, to_user_id, status, created_at) VALUES (?, ?, ?, 'PENDING', ?)`,
      [id('frq'), meera, aarav, nowIso()],
    );

    // One pending individual challenge: Diya challenges Aarav to chess tomorrow
    const challengeId = id('chl');
    await run(
      `INSERT INTO challenges (id, type, title, description, challenge_type, format, sport_id, challenger_id, opponent_id,
        proposed_date, proposed_time, city, message, status, expires_at, created_at)
       VALUES (?, 'INDIVIDUAL', 'Sunday rapid chess', 'Best of three rapid games at SmashPoint.', 'FRIENDLY', 'Rapid',
        'chess', ?, ?, ?, '17:00', 'Pune', 'Best of three rapid games at SmashPoint.', 'PENDING', ?, ?)`,
      [challengeId, diya, aarav, datePlus(1), new Date(Date.now() + 7 * 86400000).toISOString(), nowIso()],
    );
    await run(`INSERT INTO challenge_participants (id, challenge_id, user_id, side) VALUES (?, ?, ?, 'CHALLENGER')`, [id('cpt'), challengeId, diya]);
    await run(`INSERT INTO challenge_participants (id, challenge_id, user_id, side) VALUES (?, ?, ?, 'OPPONENT')`, [id('cpt'), challengeId, aarav]);

    // One pending practice booking by Kabir for tomorrow
    const slot = (await all<{ id: string; price: number }>(
      `SELECT sl.id, sl.price FROM booking_slots sl JOIN courts c ON c.id = sl.court_id
       JOIN facilities f ON f.id = c.facility_id JOIN grounds g ON g.id = f.ground_id
       WHERE g.name = 'Greenfield Cricket Ground' AND sl.slot_date = ? AND sl.start_time = '18:00'
       ORDER BY c.name LIMIT 1`,
      [datePlus(1)],
    ))[0];
    if (slot) {
      const bookingId = id('bkg');
      await run(
        `INSERT INTO bookings (id, slot_id, player_id, purpose, status, amount, note, created_at, updated_at)
         VALUES (?, ?, ?, 'PRACTICE', 'PENDING', ?, 'Evening practice with the team.', ?, ?)`,
        [bookingId, slot.id, kabir, slot.price, nowIso(), nowIso()],
      );
      await run(`INSERT INTO payments (id, booking_id, amount, method, status, reference, created_at) VALUES (?, ?, ?, 'MOCK', 'PENDING', ?, ?)`, [
        id('pay'), bookingId, slot.price, `PAY-${bookingId.slice(-6).toUpperCase()}`, nowIso(),
      ]);
      await run(
        `INSERT INTO notifications (id, user_id, type, title, body, link, created_at)
         VALUES (?, ?, 'BOOKING_CREATED', 'New booking request', ?, '/owner/bookings', ?)`,
        [id('ntf'), greenfield.ownerId, `Kabir Singh asked for a practice slot on ${datePlus(1)} at 18:00.`, nowIso()],
      );
    }

    await run(
      `INSERT INTO notifications (id, user_id, type, title, body, link, created_at)
       VALUES (?, ?, 'CHALLENGE_RECEIVED', 'Chess challenge from Diya Nair', 'Proposed for tomorrow at 17:00.', '/player/challenges', ?)`,
      [id('ntf'), aarav, nowIso()],
    );

    // A sample verified match so rankings and reports are visible.
    const pastChallenge = id('chl');
    await run(
      `INSERT INTO challenges (id, type, sport_id, challenger_id, opponent_id, proposed_date, proposed_time,
        status, expires_at, created_at, responded_at)
       VALUES (?, 'INDIVIDUAL', 'chess', ?, ?, ?, '16:00', 'SCHEDULED', ?, ?, ?)`,
      [pastChallenge, aarav, kabir, datePlus(-2), new Date(Date.now() - 86400000).toISOString(), nowIso(), nowIso()],
    );
    await run(`INSERT INTO challenge_participants (id, challenge_id, user_id, side) VALUES (?, ?, ?, 'CHALLENGER')`, [id('cpt'), pastChallenge, aarav]);
    await run(`INSERT INTO challenge_participants (id, challenge_id, user_id, side) VALUES (?, ?, ?, 'OPPONENT')`, [id('cpt'), pastChallenge, kabir]);
    const pastMatch = id('mat');
    await run(
      `INSERT INTO matches (id, challenge_id, sport_id, type, title, scheduled_at, facility_name, status, result_summary, created_at, updated_at)
       VALUES (?, ?, 'chess', 'INDIVIDUAL', 'Aarav Sharma vs Kabir Singh - Chess', ?, 'SmashPoint Indoor Arena', 'VERIFIED', 'Aarav Sharma 2 - 1 Kabir Singh', ?, ?)`,
      [pastMatch, pastChallenge, `${datePlus(-2)}T16:00:00`, nowIso(), nowIso()],
    );
    const facultyAnil = (await all<{ user_id: string }>(`SELECT user_id FROM faculty_profiles WHERE sports LIKE '%chess%' LIMIT 1`))[0];
    await run(
      `INSERT INTO faculty_assignments (id, match_id, faculty_user_id, status, assigned_at, confirmed_at, started_at)
       VALUES (?, ?, ?, 'COMPLETED', ?, ?, ?)`,
      [id('fas'), pastMatch, facultyAnil.user_id, nowIso(), nowIso(), nowIso()],
    );
    await run(
      `INSERT INTO match_scores (id, match_id, side_a_label, side_a_score, side_b_label, side_b_score, winner_side, detail, recorded_by, created_at)
       VALUES (?, ?, 'Aarav Sharma', '2', 'Kabir Singh', '1', 'A', '{}', ?, ?)`,
      [id('msc'), pastMatch, facultyAnil.user_id, nowIso()],
    );
    await run(
      `INSERT INTO match_reports (id, match_id, faculty_id, summary, submitted_at, status, verified_by, verified_at)
       VALUES (?, ?, ?, ?, ?, 'VERIFIED', ?, ?)`,
      [
        id('mrp'),
        pastMatch,
        facultyAnil.user_id,
        'Three rapid games were played. Aarav won the first and third game. No incidents. Both players followed the rules.',
        nowIso(),
        facultyAnil.user_id,
        nowIso(),
      ],
    );
    const ranking = async (subjectType: 'PLAYER', subjectId: string, outcome: 'WIN' | 'LOSS') => {
      const points = outcome === 'WIN' ? 1030 : 990;
      await run(
        `INSERT INTO rankings (id, subject_type, subject_id, sport_id, points, wins, losses, draws, matches_played, updated_at)
         VALUES (?, 'PLAYER', ?, 'chess', ?, ?, ?, 0, 1, ?)`,
        [id('rnk'), subjectId, points, outcome === 'WIN' ? 1 : 0, outcome === 'LOSS' ? 1 : 0, nowIso()],
      );
    };
    await ranking('PLAYER', aarav, 'WIN');
    await ranking('PLAYER', kabir, 'LOSS');
    await run('UPDATE player_profiles SET matches_played = 1, wins = 1 WHERE user_id = ?', [aarav]);
    await run('UPDATE player_profiles SET matches_played = 1, losses = 1 WHERE user_id = ?', [kabir]);
    await run('UPDATE rankings SET rank_position = 1 WHERE subject_id = ?', [aarav]);
    await run('UPDATE rankings SET rank_position = 2 WHERE subject_id = ?', [kabir]);

    await run(
      `INSERT INTO support_tickets (id, user_id, subject, category, message, status, created_at, updated_at)
       VALUES (?, ?, 'Cannot see my booking', 'BOOKING', 'I booked a practice slot and the page shows nothing. Please check.', 'OPEN', ?, ?)`,
      [id('tkt'), kabir, nowIso(), nowIso()],
    );

    void strikers;
    void smashers;
  });

  const counts = await ingestKnowledge(false);
  console.log(`[arenax] seed complete. ${counts.documents} knowledge documents, ${counts.chunks} chunks.\n`);
  console.log('Sign in with any of these accounts:');
  for (const line of summary) console.log(`  ${line}`);
  console.log('\nFaculty and owner sign-in also need the Faculty ID or Organisation ID shown above.');
}

main().catch((error) => {
  console.error('[arenax] seed failed:', error);
  process.exit(1);
});
