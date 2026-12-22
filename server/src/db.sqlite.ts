/**
 * SQLite backend — the database the app runs on today.
 *
 * `node:sqlite` is synchronous. The other backends are not, so this file gives the same
 * promise-based `all`, `one`, `run` and `transaction` API as the Postgres backend, and the
 * callers in `src/routes` and `src/services` do not care which one is live.
 *
 * One connection serves the whole process. To keep the old one-statement-at-a-time behaviour
 * on that shared connection, every statement waits in a small queue. A transaction takes the
 * queue for its whole body, and statements made inside that body run at once through
 * AsyncLocalStorage instead of deadlocking on the queue.
 */
import fs from 'node:fs';
import path from 'node:path';
import { AsyncLocalStorage } from 'node:async_hooks';
import { DatabaseSync } from 'node:sqlite';
import { config, SERVER_ROOT } from './env.js';

let database: DatabaseSync | null = null;
let queue: Promise<unknown> = Promise.resolve();
const inTransaction = new AsyncLocalStorage<true>();

export function getSqlite(): DatabaseSync {
  if (!database) {
    fs.mkdirSync(path.dirname(config.databaseFile), { recursive: true });
    database = new DatabaseSync(config.databaseFile);
    database.exec('PRAGMA journal_mode = WAL;');
    database.exec('PRAGMA foreign_keys = ON;');
  }
  return database;
}

/** Runs fn after the statements already in the queue. The queue never rejects. */
function exclusive<T>(fn: () => T | Promise<T>): Promise<T> {
  if (inTransaction.getStore()) return Promise.resolve(fn());
  const task = queue.then(() => fn());
  queue = task.then(
    () => undefined,
    () => undefined,
  );
  return task;
}

export function all<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T[]> {
  return exclusive(() => getSqlite().prepare(sql).all(...(params as never[])) as T[]);
}

export function one<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T | undefined> {
  return exclusive(() => getSqlite().prepare(sql).get(...(params as never[])) as T | undefined);
}

/** Ids are made in code, so the row id is not returned. */
export function run(sql: string, params: unknown[] = []): Promise<{ changes: number }> {
  return exclusive(() => ({
    changes: Number(getSqlite().prepare(sql).run(...(params as never[])).changes),
  }));
}

/**
 * Runs fn inside BEGIN IMMEDIATE so two writers cannot interleave.
 * Used by booking creation and challenge acceptance (double-booking guard).
 * A transaction started inside another one joins the outer transaction.
 */
export function transaction<T>(fn: () => Promise<T> | T): Promise<T> {
  if (inTransaction.getStore()) return Promise.resolve(fn());
  return exclusive(async () => {
    const db = getSqlite();
    db.exec('BEGIN IMMEDIATE');
    try {
      const value = await inTransaction.run(true, fn);
      db.exec('COMMIT');
      return value;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  });
}

const MIGRATIONS_DIR = path.join(SERVER_ROOT, 'db', 'migrations');

export async function migrate(): Promise<string[]> {
  return exclusive(async () => {
    const db = getSqlite();
    db.exec(`CREATE TABLE IF NOT EXISTS _migrations (
      name TEXT PRIMARY KEY,
      applied_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`);
    const applied = db
      .prepare('SELECT name FROM _migrations')
      .all()
      .map((row) => String(row.name));
    const files = fs.readdirSync(MIGRATIONS_DIR).filter((file) => file.endsWith('.sql')).sort();
    const ran: string[] = [];
    for (const file of files) {
      if (applied.includes(file)) continue;
      const sql = fs.readFileSync(path.join(MIGRATIONS_DIR, file), 'utf8');
      db.exec('BEGIN IMMEDIATE');
      try {
        db.exec(sql);
        db.prepare('INSERT INTO _migrations (name) VALUES (?)').run(file);
        db.exec('COMMIT');
        ran.push(file);
      } catch (error) {
        db.exec('ROLLBACK');
        throw new Error(`Migration ${file} failed: ${(error as Error).message}`);
      }
    }
    return ran;
  });
}

export async function closeDb(): Promise<void> {
  if (database) {
    database.close();
    database = null;
  }
}
