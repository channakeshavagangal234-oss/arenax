import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import path from 'node:path';
import fs from 'node:fs';
import { config, SERVER_ROOT } from './env.js';
import { errorMiddleware, notFound } from './http.js';
import { authRouter } from './routes/auth.js';
import { playersRouter } from './routes/players.js';
import { facilitiesRouter } from './routes/facilities.js';
import { bookingsRouter } from './routes/bookings.js';
import { teamsRouter } from './routes/teams.js';
import { friendsRouter } from './routes/friends.js';
import { challengesRouter } from './routes/challenges.js';
import { facultyRouter } from './routes/faculty.js';
import { ownerRouter } from './routes/owner.js';
import { adminRouter } from './routes/admin.js';
import { notificationsRouter } from './routes/notifications.js';
import { supportRouter } from './routes/support.js';
import { aiRouter } from './routes/ai.js';
import { matchesRouter } from './routes/matches.js';
import { migrate } from './db.js';
import { ingestKnowledge } from './rag/knowledge.js';

export function createApp() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
  app.use(cors({ origin: config.webOrigin, credentials: false }));
  app.use(express.json({ limit: '3mb' }));

  const uploads = path.join(SERVER_ROOT, 'data', 'uploads');
  fs.mkdirSync(uploads, { recursive: true });
  app.use('/uploads', express.static(uploads, { maxAge: '1h' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'arenax-api', time: new Date().toISOString(), env: config.env });
  });

  app.use('/api/auth', authRouter);
  app.use('/api/players', playersRouter);
  app.use('/api', facilitiesRouter);
  app.use('/api/bookings', bookingsRouter);
  app.use('/api/teams', teamsRouter);
  app.use('/api/friends', friendsRouter);
  app.use('/api/challenges', challengesRouter);
  app.use('/api/faculty', facultyRouter);
  app.use('/api/owner', ownerRouter);
  app.use('/api/admin', adminRouter);
  app.use('/api/notifications', notificationsRouter);
  app.use('/api/support', supportRouter);
  app.use('/api/ai', aiRouter);
  app.use('/api/matches', matchesRouter);

  app.use('/api', (_req, _res, next) => next(notFound('Unknown API route.')));
  app.use(errorMiddleware);
  return app;
}

export async function prepareDatabase(verbose = true): Promise<void> {
  const ran = await migrate();
  if (verbose && ran.length) console.log(`[arenax] migrations applied: ${ran.join(', ')}`);
  const knowledge = await ingestKnowledge(verbose);
  if (verbose && !knowledge.documents) console.warn('[arenax] no knowledge documents found in server/knowledge');
}
