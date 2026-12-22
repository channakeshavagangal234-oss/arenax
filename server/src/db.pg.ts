/**
 * PostgreSQL backend for ArenaX (Supabase). Selected when DATABASE_URL is set.
 *
 * Placeholders: the route SQL uses `?`, which Postgres does not accept. `toPg()` rewrites `?`
 * to `$1`, `$2`, ... in order, so no route SQL has to change for the driver.
 *
 * Transactions: `transaction(fn)` takes one connection and stores it in AsyncLocalStorage, so
 * `all`, `one` and `run` called inside `fn` use that connection without an extra argument.
 *
 * Behaviour differences to keep in mind:
 *   - `run()` returns `rowCount` instead of SQLite `changes`.
 *   - dates come back as JS Date objects unless the pool types are configured to return text.
 *   - booleans are real booleans, not 0 and 1.
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import { Pool, type PoolClient, type QueryResultRow } from 'pg';
import { config } from './env.js';

let pool: Pool | null = null;
const txClient = new AsyncLocalStorage<PoolClient>();

export function getPool(): Pool {
  if (!pool) {
    if (!config.databaseUrl) throw new Error('DATABASE_URL is not set.');
    pool = new Pool({
      connectionString: config.databaseUrl,
      ssl: config.databaseSsl ? { rejectUnauthorized: false } : undefined,
      max: 5,
      idleTimeoutMillis: 20_000,
      connectionTimeoutMillis: 10_000,
    });
  }
  return pool;
}

export async function closeDb(): Promise<void> {
  if (pool) {
    await pool.end();
    pool = null;
  }
}

/** Rewrites the SQLite style `?` placeholders into Postgres `$1..$n`. */
export function toPg(sql: string): string {
  let index = 0;
  return sql.replace(/\?/g, () => `$${(index += 1)}`);
}

type Queryable = Pick<Pool | PoolClient, 'query'>;

function connection(): Queryable {
  return txClient.getStore() ?? getPool();
}

export async function all<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T[]> {
  const result = await connection().query<T & QueryResultRow>(toPg(sql), params as never[]);
  return result.rows as T[];
}

export async function one<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T | undefined> {
  const rows = await all<T>(sql, params);
  return rows[0];
}

export async function run(sql: string, params: unknown[] = []): Promise<{ changes: number }> {
  const result = await connection().query(toPg(sql), params as never[]);
  return { changes: result.rowCount ?? 0 };
}

/** Runs fn inside one transaction on one connection. Nested calls join the outer transaction. */
export async function transaction<T>(fn: () => Promise<T> | T): Promise<T> {
  if (txClient.getStore()) return fn();
  const client = await getPool().connect();
  try {
    await client.query('BEGIN');
    const value = await txClient.run(client, fn);
    await client.query('COMMIT');
    return value;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

/**
 * The Postgres schema is applied once with `server/db/postgres/001_schema.sql`; it is not
 * tracked in a migrations table yet. Nothing to do here, so the app can boot.
 */
export async function migrate(): Promise<string[]> {
  console.warn('[arenax] Postgres: apply server/db/postgres/001_schema.sql and 002_rls.sql once on the database.');
  return [];
}
