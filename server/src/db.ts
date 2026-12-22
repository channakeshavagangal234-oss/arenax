/**
 * The data layer the rest of the server uses. Every function returns a promise, so the same
 * code runs on SQLite today and on Postgres when DATABASE_URL is set.
 *
 *   import { all, one, run, transaction } from '../db.js';
 *   const rows = await all<Row>('SELECT ... WHERE id = ?', [id]);
 *   await transaction(async () => { await run('INSERT ...', [...]); });
 *
 * SQL keeps the `?` placeholder on both backends. The Postgres backend rewrites it to `$1..$n`.
 */
import { config } from './env.js';
import * as sqlite from './db.sqlite.js';
import * as postgres from './db.pg.js';

export interface Database {
  all<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>;
  one<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T | undefined>;
  run(sql: string, params?: unknown[]): Promise<{ changes: number }>;
  transaction<T>(fn: () => Promise<T> | T): Promise<T>;
  migrate(): Promise<string[]>;
  closeDb(): Promise<void>;
}

/** True when DATABASE_URL is set. Until then the app uses the local SQLite file. */
const usingPostgres = Boolean(config.databaseUrl);

const backend: Database = usingPostgres ? postgres : sqlite;

export const all = backend.all;
export const one = backend.one;
export const run = backend.run;
export const transaction = backend.transaction;
export const migrate = backend.migrate;
export const closeDb = backend.closeDb;
