import fs from 'node:fs';
import { config } from '../src/env.js';
import { closeDb } from '../src/db.js';

for (const suffix of ['', '-wal', '-shm']) {
  const file = `${config.databaseFile}${suffix}`;
  if (fs.existsSync(file)) fs.rmSync(file);
}
await closeDb();
console.log(`[arenax] removed ${config.databaseFile}`);
