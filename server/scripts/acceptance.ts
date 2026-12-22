/**
 * ArenaX acceptance tests (24 checks).
 *
 * Runs the real Express app with supertest against a freshly seeded throw-away database.
 * Run with: npm --workspace server run test
 *
 * The runner is plain tsx + node:assert because Vitest cannot load the built-in `node:sqlite`
 * module that the data layer uses. Every check prints PASS or FAIL, and the process exits
 * with a non-zero code when any check fails.
 */
import assert from 'node:assert/strict';
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import request from 'supertest';
import type { Express } from 'express';

const TEST_DB = './data/test-arenax.db';
process.env.DATABASE_FILE = TEST_DB;
process.env.NODE_ENV = 'development';
process.env.DEV_EXPOSE_OTP = 'true';
process.env.JWT_SECRET = 'acceptance-test-secret';

const tomorrow = () => {
  const date = new Date();
  date.setDate(date.getDate() + 1);
  return date.toISOString().slice(0, 10);
};

let passed = 0;
const failures: string[] = [];

async function check(name: string, fn: () => Promise<void>) {
  try {
    await fn();
    passed += 1;
    console.log(`  PASS  ${name}`);
  } catch (error) {
    failures.push(name);
    console.error(`  FAIL  ${name}`);
    console.error(`        ${(error as Error).message.replace(/\n+/g, ' | ').slice(0, 400)}`);
  }
}

async function main() {
  for (const suffix of ['', '-wal', '-shm']) {
    const file = path.join(process.cwd(), `${TEST_DB}${suffix}`);
    if (fs.existsSync(file)) fs.rmSync(file);
  }
  console.log('[arenax] seeding a temporary database for the acceptance run...');
  execSync('npx tsx scripts/seed.ts', { cwd: process.cwd(), env: { ...process.env, DATABASE_FILE: TEST_DB }, stdio: 'pipe' });

  const { createApp } = await import('../src/app.js');
  const app: Express = createApp();
  const db = new DatabaseSync(path.join(process.cwd(), TEST_DB));

  const login = async (identifier: string, password: string, extra: Record<string, string> = {}) =>
    request(app).post('/api/auth/login').send({ identifier, password, ...extra });

  const facultyRow = db
    .prepare(`SELECT email, faculty_id FROM users WHERE email = 'faculty@arenax.test'`)
    .get() as { email: string; faculty_id: string };
  const ownerRow = db
    .prepare(`SELECT o.org_code FROM organisations o JOIN users u ON u.id = o.owner_user_id WHERE u.email = 'owner@greenfield.test'`)
    .get() as { org_code: string };

  const playerLogin = await login('player@arenax.test', 'Player@123');
  const playerToken: string = playerLogin.body.token;
  const playerId: string = playerLogin.body.user.id;

  const otherLogin = await login('kabir@arenax.test', 'Player@123');
  const otherPlayerToken: string = otherLogin.body.token;
  const otherPlayerId: string = otherLogin.body.user.id;

  let facultyToken: string = (
    await login(facultyRow.email, 'Faculty@123', { role: 'FACULTY', facultyId: facultyRow.faculty_id })
  ).body.token;
  const ownerToken: string = (
    await login('owner@greenfield.test', 'Owner@123', { role: 'OWNER', orgCode: ownerRow.org_code })
  ).body.token;
  const adminToken: string = (await login('admin@arenax.test', 'Admin@123')).body.token;

  let bookedSlotId = '';
  let matchId = '';

  console.log('[arenax] acceptance checks:');

  await check('1. health endpoint answers', async () => {
    const response = await request(app).get('/api/health');
    assert.equal(response.status, 200);
    assert.equal(response.body.ok, true);
  });

  await check('2. new player registers with OTP and gets a player ID', async () => {
    const start = await request(app).post('/api/auth/register/start').send({
      fullName: 'Test Player',
      dateOfBirth: '2005-05-05',
      password: 'Testpass1',
      channel: 'EMAIL',
      email: `test.player.${Date.now()}@arenax.test`,
    });
    assert.equal(start.status, 201, JSON.stringify(start.body));
    assert.match(String(start.body.devOtp), /^\d{6}$/);

    const wrong = await request(app).post('/api/auth/register/verify').send({ registrationId: start.body.registrationId, code: '000000' });
    assert.equal(wrong.status, 400);

    const verified = await request(app).post('/api/auth/register/verify').send({ registrationId: start.body.registrationId, code: start.body.devOtp });
    assert.equal(verified.status, 201, JSON.stringify(verified.body));
    assert.match(verified.body.user.playerId, /^AXP-/);
  });

  await check('3. existing player signs in, wrong password fails', async () => {
    assert.equal((await login('player@arenax.test', 'Player@123')).status, 200);
    assert.equal((await login('player@arenax.test', 'wrong-password')).status, 401);
  });

  await check('4. faculty sign-in needs the correct Faculty ID', async () => {
    assert.equal((await login('faculty@arenax.test', 'Faculty@123', { role: 'FACULTY', facultyId: 'FAC-XXXXXX' })).status, 403);
    assert.equal((await login('faculty@arenax.test', 'Faculty@123', { role: 'FACULTY', facultyId: facultyRow.faculty_id })).status, 200);
  });

  await check('5. owner sign-in needs the correct Organisation ID', async () => {
    assert.equal((await login('owner@greenfield.test', 'Owner@123', { role: 'OWNER', orgCode: 'ORG-WRONG1' })).status, 403);
    assert.equal((await login('owner@greenfield.test', 'Owner@123', { role: 'OWNER', orgCode: ownerRow.org_code })).status, 200);
  });

  await check('6. role guards block cross-role API calls', async () => {
    assert.equal((await request(app).get('/api/admin/stats').set('Authorization', `Bearer ${playerToken}`)).status, 403);
    assert.equal((await request(app).get('/api/faculty/home').set('Authorization', `Bearer ${playerToken}`)).status, 403);
    assert.equal((await request(app).get('/api/players/me/home').set('Authorization', `Bearer ${facultyToken}`)).status, 403);
  });

  await check('7. grounds and real slots are listed', async () => {
    const response = await request(app).get('/api/facilities?sport=chess');
    assert.equal(response.status, 200);
    assert.ok(response.body.grounds.length > 0, 'no ground for chess');
    const court = response.body.grounds[0].facilities[0].courts[0];
    const slots = await request(app).get(`/api/courts/${court.id}/slots?date=${tomorrow()}`);
    assert.equal(slots.status, 200);
    const free = slots.body.slots.find((slot: { status: string }) => slot.status === 'AVAILABLE');
    assert.ok(free, 'no free slot tomorrow');
    bookedSlotId = free.id;
  });

  await check('8. practice booking works and double booking is blocked', async () => {
    const created = await request(app)
      .post('/api/bookings')
      .set('Authorization', `Bearer ${playerToken}`)
      .send({ slotId: bookedSlotId, purpose: 'PRACTICE', note: 'Acceptance test booking' });
    assert.equal(created.status, 201, JSON.stringify(created.body));
    assert.equal(created.body.booking.status, 'PENDING');

    const duplicate = await request(app)
      .post('/api/bookings')
      .set('Authorization', `Bearer ${otherPlayerToken}`)
      .send({ slotId: bookedSlotId, purpose: 'PRACTICE' });
    assert.equal(duplicate.status, 409);
    assert.equal(duplicate.body.error.code, 'SLOT_TAKEN');
  });

  await check('9. owner sees the request and confirms it', async () => {
    const list = await request(app).get('/api/owner/bookings?status=PENDING').set('Authorization', `Bearer ${ownerToken}`);
    assert.equal(list.status, 200);
    const booking = list.body.bookings[0];
    assert.ok(booking, 'no pending owner booking');
    const accepted = await request(app).post(`/api/owner/bookings/${booking.id}/accept`).set('Authorization', `Bearer ${ownerToken}`);
    assert.equal(accepted.status, 200);
    assert.equal(accepted.body.booking.status, 'CONFIRMED');
  });

  await check('10. player sends an individual challenge', async () => {
    const response = await request(app)
      .post('/api/challenges')
      .set('Authorization', `Bearer ${playerToken}`)
      .send({
        type: 'INDIVIDUAL',
        sportId: 'table-tennis',
        date: tomorrow(),
        time: '18:00',
        opponentPlayerId: otherPlayerId,
        message: 'Acceptance test challenge',
      });
    assert.equal(response.status, 201, JSON.stringify(response.body));
    assert.equal(response.body.challenge.status, 'PENDING');
  });

  await check('11. only the challenged player accepts, and a match is created', async () => {
    const inbox = await request(app).get('/api/challenges?box=inbox').set('Authorization', `Bearer ${otherPlayerToken}`);
    const challenge = inbox.body.challenges.find(
      (row: { status: string; sportName: string }) => row.status === 'PENDING' && row.sportName === 'Table Tennis',
    );
    assert.ok(challenge, 'challenge not in inbox');

    const wrongPerson = await request(app).post(`/api/challenges/${challenge.id}/accept`).set('Authorization', `Bearer ${playerToken}`);
    assert.equal(wrongPerson.status, 403);

    const accepted = await request(app).post(`/api/challenges/${challenge.id}/accept`).set('Authorization', `Bearer ${otherPlayerToken}`);
    assert.equal(accepted.status, 200, JSON.stringify(accepted.body));
    assert.ok(accepted.body.matchId);
    assert.equal(accepted.body.facultyAssigned, true);
    matchId = accepted.body.matchId;
  });

  await check('12. only the assigned faculty member submits the result', async () => {
    const assignment = db.prepare('SELECT faculty_user_id FROM faculty_assignments WHERE match_id = ?').get(matchId) as {
      faculty_user_id: string;
    };
    const assigned = db.prepare('SELECT email, faculty_id FROM users WHERE id = ?').get(assignment.faculty_user_id) as {
      email: string;
      faculty_id: string;
    };
    facultyToken = (await login(assigned.email, 'Faculty@123', { role: 'FACULTY', facultyId: assigned.faculty_id })).body.token;

    const playerAttempt = await request(app)
      .post(`/api/faculty/matches/${matchId}/report`)
      .set('Authorization', `Bearer ${playerToken}`)
      .send({ summary: 'A player must never be able to submit this official result at all.' });
    assert.equal(playerAttempt.status, 403);

    assert.equal((await request(app).post(`/api/faculty/matches/${matchId}/confirm`).set('Authorization', `Bearer ${facultyToken}`)).status, 200);
    assert.equal((await request(app).post(`/api/faculty/matches/${matchId}/start`).set('Authorization', `Bearer ${facultyToken}`)).status, 200);

    const score = await request(app)
      .post(`/api/faculty/matches/${matchId}/score`)
      .set('Authorization', `Bearer ${facultyToken}`)
      .send({ sideALabel: 'A', sideAScore: '11', sideBLabel: 'B', sideBScore: '7', winnerSide: 'A' });
    assert.equal(score.status, 201, JSON.stringify(score.body));

    const event = await request(app)
      .post(`/api/faculty/matches/${matchId}/events`)
      .set('Authorization', `Bearer ${facultyToken}`)
      .send({ minute: '3', eventType: 'Point', description: 'Long rally' });
    assert.equal(event.status, 201);

    const report = await request(app)
      .post(`/api/faculty/matches/${matchId}/report`)
      .set('Authorization', `Bearer ${facultyToken}`)
      .send({ summary: 'Three games were played under standard table tennis rules. No incident was reported.' });
    assert.equal(report.status, 200, JSON.stringify(report.body));
    assert.equal(report.body.match.status, 'VERIFIED');

    const second = await request(app)
      .post(`/api/faculty/matches/${matchId}/report`)
      .set('Authorization', `Bearer ${facultyToken}`)
      .send({ summary: 'Trying to submit the official result a second time for the same match here.' });
    assert.equal(second.status, 409);
  });

  await check('13. verified result updates rankings and statistics', async () => {
    const rankings = await request(app).get('/api/rankings?sport=table-tennis');
    assert.equal(rankings.status, 200);
    const winner = rankings.body.rankings.find((row: { subject_id: string }) => row.subject_id === playerId);
    assert.ok(winner, 'winner has no ranking row');
    assert.equal(winner.wins, 1);
    assert.equal(winner.rank_position, 1);

    const profile = await request(app).get('/api/players/me').set('Authorization', `Bearer ${playerToken}`);
    assert.ok(profile.body.profile.stats.matchesPlayed >= 1);
  });

  await check('14. player disputes a result and admin resolves it', async () => {
    const match = await request(app).get(`/api/matches/${matchId}`).set('Authorization', `Bearer ${playerToken}`);
    assert.equal(match.status, 200);
    const dispute = await request(app)
      .post(`/api/challenges/${match.body.match.challengeId}/dispute`)
      .set('Authorization', `Bearer ${playerToken}`)
      .send({ reason: 'The third game score was recorded the wrong way round.' });
    assert.equal(dispute.status, 201, JSON.stringify(dispute.body));

    const list = await request(app).get('/api/admin/disputes').set('Authorization', `Bearer ${adminToken}`);
    const open = list.body.disputes.find((row: { match_id: string; status: string }) => row.match_id === matchId && row.status === 'OPEN');
    assert.ok(open, 'dispute not visible to admin');

    const resolved = await request(app)
      .post(`/api/admin/disputes/${open.id}/resolve`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ resolution: 'Reviewed the faculty report and the score sheet. The result stands.', action: 'UPHOLD' });
    assert.equal(resolved.status, 200);
  });

  await check('15. friend request round trip works', async () => {
    const search = await request(app).get('/api/players/search?q=Meera').set('Authorization', `Bearer ${playerToken}`);
    const meera = search.body.players[0];
    assert.ok(meera, 'Meera not found');
    const sent = await request(app).post('/api/friends/requests').set('Authorization', `Bearer ${playerToken}`).send({ toUserId: meera.id });
    assert.ok([200, 201].includes(sent.status), JSON.stringify(sent.body));

    const meeraToken: string = (await login('meera@arenax.test', 'Player@123')).body.token;
    const incoming = await request(app).get('/api/friends').set('Authorization', `Bearer ${meeraToken}`);
    const row = incoming.body.incoming.find((item: { user_id: string }) => item.user_id === playerId);
    if (row) {
      // Normal path: the request waits in Meera's inbox.
      const accepted = await request(app).post(`/api/friends/requests/${row.id}/respond`).set('Authorization', `Bearer ${meeraToken}`).send({ accept: true });
      assert.equal(accepted.status, 200);
      assert.equal(accepted.body.status, 'ACCEPTED');
    } else {
      // Seeded data already has a pending request from Meera, so the new request auto-accepts it.
      assert.equal(sent.body.status, 'ACCEPTED');
    }

    const friends = await request(app).get('/api/friends').set('Authorization', `Bearer ${meeraToken}`);
    assert.ok(
      friends.body.friends.some((friend: { id: string }) => friend.id === playerId),
      'the accepted request is not in the friend list',
    );
  });

  await check('16. support ticket reaches the administrator', async () => {
    const created = await request(app)
      .post('/api/support/tickets')
      .set('Authorization', `Bearer ${playerToken}`)
      .send({ subject: 'Acceptance ticket', category: 'BOOKING', message: 'The booking page showed a wrong price for one slot.' });
    assert.equal(created.status, 201);
    const tickets = await request(app).get('/api/admin/tickets').set('Authorization', `Bearer ${adminToken}`);
    assert.ok(tickets.body.tickets.some((row: { subject: string }) => row.subject === 'Acceptance ticket'));
  });

  await check('17. assistant answers live availability from the database', async () => {
    const response = await request(app)
      .post('/api/ai/chat')
      .set('Authorization', `Bearer ${playerToken}`)
      .send({ message: 'Which chess courts are available tomorrow?' });
    assert.equal(response.status, 200, JSON.stringify(response.body));
    assert.equal(response.body.reply.intent, 'AVAILABILITY');
    assert.ok(response.body.reply.toolsUsed.includes('search_available_slots'));
    assert.match(response.body.reply.answer, /slot/i);
    assert.ok(response.body.sessionId);
  });

  await check('18. assistant keeps role isolation', async () => {
    const player = await request(app)
      .post('/api/ai/chat')
      .set('Authorization', `Bearer ${playerToken}`)
      .send({ message: 'What matches are assigned to me as faculty?' });
    assert.equal(player.status, 200);
    assert.ok(!player.body.reply.toolsUsed.includes('list_my_assignments'));

    const faculty = await request(app)
      .post('/api/ai/chat')
      .set('Authorization', `Bearer ${facultyToken}`)
      .send({ message: 'What matches are assigned to me?' });
    assert.equal(faculty.status, 200);
    assert.ok(faculty.body.reply.toolsUsed.includes('list_my_assignments'));
  });

  await check('19. assistant prepares an action but changes nothing before confirm', async () => {
    const before = await request(app).get('/api/players/me/bookings').set('Authorization', `Bearer ${playerToken}`);
    const beforeCount = before.body.bookings.length;

    const chat = await request(app)
      .post('/api/ai/chat')
      .set('Authorization', `Bearer ${playerToken}`)
      .send({ message: 'Book a chess court for me tomorrow' });
    assert.equal(chat.status, 200);

    const after = await request(app).get('/api/players/me/bookings').set('Authorization', `Bearer ${playerToken}`);
    assert.equal(after.body.bookings.length, beforeCount, 'a booking was created without confirmation');

    const action = chat.body.reply.actions?.[0];
    if (action) {
      const confirmed = await request(app).post('/api/ai/confirm').set('Authorization', `Bearer ${playerToken}`).send({ token: action.token });
      assert.ok([200, 409].includes(confirmed.status), JSON.stringify(confirmed.body));
      const finalList = await request(app).get('/api/players/me/bookings').set('Authorization', `Bearer ${playerToken}`);
      assert.ok(finalList.body.bookings.length >= beforeCount);
    }
  });

  await check('20. an assistant action token belongs to one user', async () => {
    const chat = await request(app)
      .post('/api/ai/chat')
      .set('Authorization', `Bearer ${playerToken}`)
      .send({ message: 'Book a chess court tomorrow' });
    const action = chat.body.reply.actions?.[0];
    if (action) {
      const stolen = await request(app).post('/api/ai/confirm').set('Authorization', `Bearer ${otherPlayerToken}`).send({ token: action.token });
      assert.equal(stolen.status, 400);
    }
  });

  await check('21. notifications are written for booking events', async () => {
    const response = await request(app).get('/api/notifications').set('Authorization', `Bearer ${playerToken}`);
    assert.equal(response.status, 200);
    const types = response.body.notifications.map((row: { type: string }) => row.type);
    assert.ok(types.includes('BOOKING_CREATED'), `types: ${types.join(',')}`);
  });

  await check('22. audit log records sensitive actions', async () => {
    const response = await request(app).get('/api/admin/audit?limit=300').set('Authorization', `Bearer ${adminToken}`);
    assert.equal(response.status, 200);
    const actions = response.body.logs.map((row: { action: string }) => row.action);
    assert.ok(actions.includes('MATCH_RESULT_VERIFIED'), 'result submission missing from the audit log');
    assert.ok(actions.includes('BOOKING_ACCEPTED'), 'booking decision missing from the audit log');
  });

  await check('23. unauthenticated requests are rejected', async () => {
    assert.equal((await request(app).get('/api/players/me/home')).status, 401);
    assert.equal((await request(app).get('/api/bookings/x')).status, 401);
  });

  await check('24. suspended account cannot sign in', async () => {
    const row = db.prepare(`SELECT id FROM users WHERE email = 'rohan@arenax.test'`).get() as { id: string };
    const suspend = await request(app)
      .post(`/api/admin/users/${row.id}/suspend`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ reason: 'Acceptance test suspension' });
    assert.equal(suspend.status, 200);
    assert.equal((await login('rohan@arenax.test', 'Player@123')).status, 403);
    assert.equal((await request(app).post(`/api/admin/users/${row.id}/activate`).set('Authorization', `Bearer ${adminToken}`)).status, 200);
    assert.equal((await login('rohan@arenax.test', 'Player@123')).status, 200);
  });

  console.log(`\n[arenax] ${passed} passed, ${failures.length} failed.`);
  if (failures.length) {
    console.error('[arenax] failed checks:');
    for (const name of failures) console.error(`  - ${name}`);
    process.exit(1);
  }
}

main().catch((error) => {
  console.error('[arenax] acceptance run crashed:', error);
  process.exit(1);
});
