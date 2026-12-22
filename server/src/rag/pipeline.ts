import jwt from 'jsonwebtoken';
import { all, one, run } from '../db.js';
import type { AuthUser } from '../auth.js';
import { config } from '../env.js';
import { id, isoPlusMinutes, nowIso, parseJson } from '../http.js';
import { retrieveForRole, type RetrievedChunk } from './knowledge.js';
import { runTool, toolsForRole, type ToolResult } from './tools.js';

export type Intent =
  | 'AVAILABILITY'
  | 'FACILITIES'
  | 'PLAYERS'
  | 'CHALLENGES'
  | 'RANKING'
  | 'MATCHES'
  | 'FACULTY_MATCHES'
  | 'OWNER_DATA'
  | 'PLATFORM_STATS'
  | 'POLICY';

export interface DraftAction {
  kind: 'BOOKING' | 'CANCEL_BOOKING' | 'CHALLENGE';
  label: string;
  details: string;
  token: string;
}

export interface AssistantReply {
  answer: string;
  intent: Intent;
  sources: Array<{ title: string; heading: string | null; collection: string; score: number }>;
  toolsUsed: string[];
  links: Array<{ label: string; to: string }>;
  actions: DraftAction[];
  mode: 'llm' | 'local';
}

const ROLE_LINKS: Record<string, Array<{ label: string; to: string }>> = {
  PLAYER: [
    { label: 'Ground booking', to: '/player/grounds' },
    { label: 'My bookings', to: '/player/bookings' },
    { label: 'Challenges', to: '/player/challenges' },
    { label: 'Rankings', to: '/player/rankings' },
  ],
  FACULTY: [
    { label: 'Assigned matches', to: '/faculty/matches' },
    { label: 'Match reports', to: '/faculty/reports' },
  ],
  OWNER: [
    { label: 'My grounds', to: '/owner/grounds' },
    { label: 'Booking requests', to: '/owner/bookings' },
    { label: 'Slot management', to: '/owner/slots' },
  ],
  ADMIN: [
    { label: 'Users', to: '/admin/users' },
    { label: 'Disputes', to: '/admin/disputes' },
    { label: 'Audit logs', to: '/admin/audit' },
  ],
};

export async function classify(message: string, role: AuthUser['role']): Promise<{ intent: Intent; args: Record<string, unknown> }> {
  const text = message.toLowerCase();
  const args: Record<string, unknown> = {};

  const sportRow = (await all<{ id: string; name: string }>('SELECT id, name FROM sports')).find((sport) =>
    text.includes(sport.name.toLowerCase()) || text.includes(sport.id.toLowerCase()),
  );
  if (sportRow) args.sport = sportRow.name;
  if (text.includes('tomorrow')) args.date = 'tomorrow';
  else if (text.includes('today')) args.date = 'today';
  const explicitDate = /\b(20\d{2})-(\d{2})-(\d{2})\b/.exec(text);
  if (explicitDate) args.date = explicitDate[0];
  if (text.includes('indoor')) args.type = 'INDOOR';
  if (text.includes('outdoor')) args.type = 'OUTDOOR';

  const has = (...words: string[]) => words.some((word) => text.includes(word));

  if (has('available', 'availability', 'free slot', 'free court', 'open slot', 'tomorrow', 'today')) {
    return { intent: 'AVAILABILITY', args };
  }
  if (role === 'PLAYER' && has('challenge', 'challenged')) return { intent: 'CHALLENGES', args };
  if (role === 'PLAYER' && has('ranking', 'rank ', 'points', 'my position')) return { intent: 'RANKING', args };
  if (role === 'FACULTY' && has('assigned', 'my match', 'matches', 'schedule', 'report')) {
    return { intent: 'FACULTY_MATCHES', args };
  }
  if (role === 'OWNER' && has('booking', 'ground', 'court', 'revenue', 'earning', 'slot')) {
    return { intent: 'OWNER_DATA', args };
  }
  if (role === 'ADMIN' && has('users', 'stats', 'how many', 'dispute', 'ticket', 'overview')) {
    return { intent: 'PLATFORM_STATS', args };
  }
  if (has('who plays', 'players interested', 'which players', 'find a player', 'find players')) {
    return { intent: 'PLAYERS', args };
  }
  if (role === 'PLAYER' && has('my match', 'my booking', 'upcoming match', 'my schedule')) {
    return { intent: 'MATCHES', args };
  }
  if (has('ground', 'facility', 'facilities', 'court', 'where can i play')) {
    return { intent: 'FACILITIES', args };
  }
  return { intent: 'POLICY', args };
}

function toolsForIntent(intent: Intent, role: AuthUser['role']): string[] {
  const map: Record<Intent, string[]> = {
    AVAILABILITY: ['search_available_slots'],
    FACILITIES: ['search_facilities'],
    PLAYERS: ['search_players_by_sport'],
    CHALLENGES: ['list_my_challenges'],
    RANKING: ['get_my_ranking'],
    MATCHES: ['list_my_matches'],
    FACULTY_MATCHES: ['list_my_assignments'],
    OWNER_DATA: ['list_my_facilities'],
    PLATFORM_STATS: ['platform_stats'],
    POLICY: [],
  };
  const available = toolsForRole(role).map((tool) => tool.name);
  return map[intent].filter((name) => available.includes(name));
}

function makeActionToken(user: AuthUser, action: unknown): string {
  return jwt.sign({ sub: user.id, role: user.role, scope: 'ai-action', action }, config.jwtSecret, {
    expiresIn: '10m',
  });
}

export function readActionToken(token: string, user: AuthUser): { kind: string; payload: Record<string, unknown> } {
  const payload = jwt.verify(token, config.jwtSecret) as jwt.JwtPayload;
  if (payload.scope !== 'ai-action' || payload.sub !== user.id) throw new Error('This action is not yours.');
  const action = payload.action as { kind: string; payload: Record<string, unknown> };
  return action;
}

function buildDrafts(message: string, user: AuthUser, results: ToolResult[]): DraftAction[] {
  const text = message.toLowerCase();
  const drafts: DraftAction[] = [];
  const slots = results.find((result) => result.tool === 'search_available_slots');
  const matches = results.find((result) => result.tool === 'list_my_matches');

  if (user.role === 'PLAYER' && /(book|reserve|hold)/.test(text) && slots) {
    const data = slots.data as { slots: Array<Record<string, unknown>> };
    for (const slot of (data.slots ?? []).slice(0, 3)) {
      const payload = { slotId: String(slot.slot_id) };
      drafts.push({
        kind: 'BOOKING',
        label: `Book ${slot.ground_name} - ${slot.court_name}`,
        details: `${slot.slot_date} ${slot.start_time}-${slot.end_time}, ₹${slot.price}`,
        token: makeActionToken(user, { kind: 'BOOKING', payload }),
      });
    }
  }

  if (user.role === 'PLAYER' && /cancel/.test(text) && matches) {
    const data = matches.data as { bookings: Array<Record<string, unknown>> };
    for (const booking of (data.bookings ?? [])
      .filter((row) => ['PENDING', 'CONFIRMED'].includes(String(row.status)))
      .slice(0, 3)) {
      drafts.push({
        kind: 'CANCEL_BOOKING',
        label: `Cancel ${booking.court_name}`,
        details: `${booking.slot_date} ${booking.start_time}, ${booking.ground_name}`,
        token: makeActionToken(user, { kind: 'CANCEL_BOOKING', payload: { bookingId: String(booking.id) } }),
      });
    }
  }
  return drafts;
}

function composeLocalAnswer(
  user: AuthUser,
  intent: Intent,
  message: string,
  results: ToolResult[],
  chunks: RetrievedChunk[],
  drafts: DraftAction[],
): string {
  const lines: string[] = [];
  if (results.length === 0) {
    lines.push(`Hello ${user.fullName.split(' ')[0]}. I can help with ${user.role.toLowerCase()} tasks.`);
  }
  for (const result of results) {
    lines.push(result.summary);
    const data = result.data as Record<string, unknown>;
    if (Array.isArray(data.slots)) {
      for (const slot of (data.slots as Array<Record<string, unknown>>).slice(0, 5)) {
        lines.push(`- ${slot.ground_name} (${slot.court_name}): ${slot.slot_date} ${slot.start_time}-${slot.end_time}, ₹${slot.price}`);
      }
    }
    if (Array.isArray(data.grounds)) {
      for (const ground of (data.grounds as Array<Record<string, unknown>>).slice(0, 5)) {
        const sports = ground.sports ? ` Sports: ${String(ground.sports)}.` : '';
        const price = ground.min_price !== null && ground.min_price !== undefined ? ` From ₹${ground.min_price} per hour.` : '';
        lines.push(`- ${ground.name}${ground.city ? `, ${ground.city}` : ''}.${sports}${price}`);
      }
    }
    if (Array.isArray(data.players)) {
      for (const player of (data.players as Array<Record<string, unknown>>).slice(0, 5)) {
        lines.push(`- ${player.full_name} (${player.player_id}), ${player.skill_level}`);
      }
    }
    if (Array.isArray(data.inbox)) {
      const inbox = data.inbox as Array<Record<string, unknown>>;
      if (!inbox.length) lines.push('No challenge is waiting for your answer.');
      for (const challenge of inbox.slice(0, 5)) {
        lines.push(`- ${challenge.from_name} for ${challenge.sport_name} on ${challenge.proposed_date} at ${challenge.proposed_time}`);
      }
    }
    if (Array.isArray(data.matches)) {
      for (const match of (data.matches as Array<Record<string, unknown>>).slice(0, 5)) {
        lines.push(`- ${match.title} - ${match.scheduled_at} (${match.status})`);
      }
    }
    if (Array.isArray(data.rankings)) {
      const rankings = data.rankings as Array<Record<string, unknown>>;
      if (!rankings.length) lines.push('No verified match yet, so no ranking exists.');
      for (const ranking of rankings.slice(0, 5)) {
        lines.push(`- ${ranking.sport_name}: ${ranking.points} points, position ${ranking.rank_position} (${ranking.wins}W ${ranking.losses}L)`);
      }
    }
    if (result.tool === 'platform_stats') {
      for (const [key, value] of Object.entries(data)) lines.push(`- ${key}: ${value}`);
    }
  }
  if (chunks.length && (intent === 'POLICY' || results.length === 0)) {
    const top = chunks[0];
    lines.push('');
    lines.push(`From the ArenaX guide (${top.title}): ${top.content.replace(/^[^\n]+\n\n/, '').slice(0, 480)}`);
  }
  if (drafts.length) {
    lines.push('');
    lines.push('I prepared the request. Nothing is sent until you press Confirm.');
  }
  if (!results.length && !chunks.length) {
    lines.push('I did not find a rule or a record for that. Try asking about a sport, a ground, a booking or a challenge.');
  }
  return lines.join('\n');
}

const SYSTEM_PROMPT = `You are the ArenaX assistant, a friendly robot for a community sports platform.
Rules you must never break:
- Use only the CONTEXT below. If a fact is missing, say you do not know.
- Never invent slot times, prices, names, IDs or rankings.
- Never claim you booked, cancelled or challenged. The user must press a Confirm button.
- Faculty results and rankings are out of scope for players and owners.
- Do not reveal other users' phone numbers, emails or private data.
- Answer in short, plain sentences. Use "- " bullets for lists. Reply in the user's language.
- If the question needs an action, describe the prepared action and say it waits for confirmation.`;

async function callLlm(
  user: AuthUser,
  message: string,
  context: string,
  history: Array<{ role: string; content: string }>,
): Promise<string | null> {
  const providers = [] as Array<{ url: string; key: string; model: string }>;
  if (config.gemini.key) {
    providers.push({
      url: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',
      key: config.gemini.key,
      model: config.gemini.model,
    });
  }
  if (config.groq.key) {
    providers.push({
      url: 'https://api.groq.com/openai/v1/chat/completions',
      key: config.groq.key,
      model: config.groq.model,
    });
  }
  if (config.openrouter.key) {
    providers.push({
      url: 'https://openrouter.ai/api/v1/chat/completions',
      key: config.openrouter.key,
      model: config.openrouter.model,
    });
  }
  if (process.env.AI_BASE_URL && process.env.AI_API_KEY) {
    providers.push({
      url: `${process.env.AI_BASE_URL.replace(/\/$/, '')}/chat/completions`,
      key: process.env.AI_API_KEY,
      model: process.env.AI_MODEL || 'default',
    });
  }

  for (const provider of providers) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12_000);
    try {
      const response = await fetch(provider.url, {
        method: 'POST',
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${provider.key}`,
        },
        body: JSON.stringify({
          model: provider.model,
          temperature: 0.2,
          max_tokens: 500,
          messages: [
            { role: 'system', content: SYSTEM_PROMPT },
            { role: 'system', content: `Signed-in user: ${user.fullName}. Role: ${user.role}.` },
            { role: 'system', content: `CONTEXT:\n${context}` },
            ...history.slice(-6),
            { role: 'user', content: message },
          ],
        }),
      });
      clearTimeout(timer);
      if (!response.ok) continue;
      const json = (await response.json()) as { choices?: Array<{ message?: { content?: string } }> };
      const content = json.choices?.[0]?.message?.content?.trim();
      if (content) return content;
    } catch {
      clearTimeout(timer);
    }
  }
  return null;
}

/** Blocks answers that cross the caller's permissions or invent an action. */
export async function validateAnswer(answer: string, user: AuthUser, drafts: DraftAction[]): Promise<string> {
  let safe = answer.slice(0, 2000);
  // Redact only real contact details of other users, so dates and times stay readable.
  const others = await all<{ email: string | null; mobile: string | null }>(
    'SELECT email, mobile FROM users WHERE id <> ?',
    [user.id],
  );
  for (const other of others) {
    for (const value of [other.email, other.mobile]) {
      if (!value || value.length < 7) continue;
      const pattern = new RegExp(value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');
      safe = safe.replace(pattern, '[hidden contact]');
    }
  }
  safe = safe.replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[hidden email]');
  if (user.role !== 'FACULTY' && /official result (is|has been) (now )?(submitted|verified)|i verified the result/i.test(safe)) {
    safe = 'I cannot submit or verify match results. Only the assigned faculty member can do that.';
  }
  if (user.role === 'PLAYER' && /ranking (has been|is) (updated|changed) by me/i.test(safe)) {
    safe = 'Rankings change only after the assigned faculty member submits a verified result.';
  }
  if (drafts.length && /(i (have )?(booked|cancelled|sent the challenge))/i.test(safe)) {
    safe += '\n\nNothing was sent yet. Press Confirm to finish.';
  }
  return safe;
}

export async function answerQuestion(
  user: AuthUser,
  message: string,
  sessionId?: string,
): Promise<{ reply: AssistantReply; sessionId: string; messageId: string }> {
  const { intent, args } = await classify(message, user.role);
  const toolNames = toolsForIntent(intent, user.role);

  let results: ToolResult[] = [];
  for (const name of toolNames) {
    const result = await runTool(name, user, args);
    if (result) results.push(result);
  }

  const chunks = await retrieveForRole(message, user.role, {
    limit: 4,
    collectionBoost: intent === 'POLICY' ? ['policies', 'legal', 'faq', 'sports-rules'] : [],
  });

  const drafts = buildDrafts(message, user, results);

  const history = sessionId
    ? (await all<{ role: string; content: string }>(
        `SELECT role, content FROM chat_messages WHERE session_id = ? ORDER BY created_at DESC LIMIT 8`,
        [sessionId],
      )).reverse()
    : [];

  const context = [
    `ROLE: ${user.role}`,
    results.length
      ? `LIVE DATA (from the database at ${nowIso()}):\n${results
          .map((result) => `${result.summary}\n${JSON.stringify(result.data).slice(0, 1800)}`)
          .join('\n')}`
      : 'LIVE DATA: none for this question.',
    chunks.length
      ? `KNOWLEDGE BASE:\n${chunks.map((chunk, index) => `[${index + 1}] ${chunk.content.slice(0, 800)}`).join('\n\n')}`
      : 'KNOWLEDGE BASE: no matching document.',
  ].join('\n\n');

  const llmAnswer = await callLlm(user, message, context, history);
  const mode: 'llm' | 'local' = llmAnswer ? 'llm' : 'local';
  const answer = await validateAnswer(
    llmAnswer ?? composeLocalAnswer(user, intent, message, results, chunks, drafts),
    user,
    drafts,
  );

  const resolvedSessionId = sessionId && await one('SELECT 1 FROM chat_sessions WHERE id = ? AND user_id = ?', [sessionId, user.id])
    ? sessionId
    : id('cht');
  if (resolvedSessionId !== sessionId) {
    await run(
      `INSERT INTO chat_sessions (id, user_id, role, title, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)`,
      [resolvedSessionId, user.id, user.role, message.slice(0, 60), nowIso(), nowIso()],
    );
  }

  const assistantMessageId = id('chm');
  const sources = chunks.map((chunk) => ({
    title: chunk.title,
    heading: chunk.heading,
    collection: chunk.collection,
    score: Number(chunk.score.toFixed(3)),
  }));
  await run(`INSERT INTO chat_messages (id, session_id, role, content, sources, tool_calls, created_at) VALUES (?, ?, 'USER', ?, '[]', '[]', ?)`, [
    id('chm'),
    resolvedSessionId,
    message,
    nowIso(),
  ]);
  await run(
    `INSERT INTO chat_messages (id, session_id, role, content, sources, tool_calls, created_at)
     VALUES (?, ?, 'ASSISTANT', ?, ?, ?, ?)`,
    [
      assistantMessageId,
      resolvedSessionId,
      answer,
      JSON.stringify(sources),
      JSON.stringify({ tools: results.map((result) => result.tool), mode, drafts: drafts.map((draft) => draft.kind) }),
      nowIso(),
    ],
  );
  await run('UPDATE chat_sessions SET updated_at = ? WHERE id = ?', [nowIso(), resolvedSessionId]);
  await run(
    `INSERT INTO audit_logs (id, actor_id, actor_role, action, entity_type, entity_id, metadata, created_at)
     VALUES (?, ?, ?, 'AI_QUERY', 'CHAT', ?, ?, ?)`,
    [
      id('aud'),
      user.id,
      user.role,
      resolvedSessionId,
      JSON.stringify({ intent, tools: results.map((result) => result.tool), mode, drafts: drafts.length }),
      nowIso(),
    ],
  );

  return {
    reply: {
      answer,
      intent,
      sources,
      toolsUsed: results.map((result) => result.tool),
      links: ROLE_LINKS[user.role] ?? [],
      actions: drafts,
      mode,
    },
    sessionId: resolvedSessionId,
    messageId: assistantMessageId,
  };
}

export async function sessionHistory(userId: string, sessionId: string) {
  const session = await one<Record<string, unknown>>('SELECT * FROM chat_sessions WHERE id = ? AND user_id = ?', [
    sessionId,
    userId,
  ]);
  if (!session) return null;
  const messages = await all<Record<string, unknown>>(
    `SELECT id, role, content, sources, tool_calls, created_at FROM chat_messages
     WHERE session_id = ? ORDER BY created_at`,
    [sessionId],
  );
  return {
    session: { id: session.id, title: session.title, createdAt: session.created_at, updatedAt: session.updated_at },
    messages: messages.map((row) => ({
      id: row.id,
      role: row.role,
      content: row.content,
      sources: parseJson(row.sources, []),
      toolCalls: parseJson(row.tool_calls, {}),
      createdAt: row.created_at,
    })),
  };
}

export const actionExpiry = isoPlusMinutes(10);
