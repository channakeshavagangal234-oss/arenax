#!/usr/bin/env node
/**
 * Compares the SQLite migration (the schema we run today) with the PostgreSQL schema
 * (the schema we will run on Supabase). Fails with exit code 1 on any drift, so a column,
 * default, CHECK, unique rule or index cannot be added to one file and forgotten in the other.
 *
 * Usage: npm run db:compare
 * Needs no database server: the SQLite file is built in memory.
 */
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const sqliteDir = path.join(root, 'db/migrations');
const pgDir = path.join(root, 'db/postgres');
// Every migration file runs in name order, so compare the whole set on both sides.
const sqliteFiles = fs
  .readdirSync(sqliteDir)
  .filter((file) => file.endsWith('.sql'))
  .sort()
  .map((file) => path.join(sqliteDir, file));
const pgFiles = fs
  .readdirSync(pgDir)
  .filter((file) => file.endsWith('.sql'))
  .sort()
  .map((file) => path.join(pgDir, file));
const sqlitePath = sqliteDir;
const pgPath = pgDir;

const sqliteText = sqliteFiles.map((file) => fs.readFileSync(file, 'utf8')).join('\n');
const pgText = pgFiles.map((file) => fs.readFileSync(file, 'utf8')).join('\n');

const problems = [];
const fail = (message) => problems.push(message);

// ---------------------------------------------------------------- SQLite side
const db = new DatabaseSync(':memory:');
db.exec(sqliteText);

const tableNames = db
  .prepare("select name from sqlite_master where type='table' and name not like 'sqlite_%' and name <> '_migrations'")
  .all()
  .map((row) => row.name)
  .sort();

const sqlite = new Map();
for (const table of tableNames) {
  const def = db.prepare('select sql from sqlite_master where name = ?').get(table)?.sql ?? '';
  const columns = new Map();
  for (const col of db.prepare(`pragma table_info(${JSON.stringify(table)})`).all()) {
    columns.set(col.name, { type: col.type.toUpperCase(), notNull: col.notnull === 1, dflt: col.dflt_value });
  }
  const indexes = db
    .prepare("select name from sqlite_master where type='index' and tbl_name = ? and name not like 'sqlite_autoindex%'")
    .all(table)
    .map((row) => row.name)
    .sort();
  sqlite.set(table, { def, columns, indexes });
}

// ------------------------------------------------------------- PostgreSQL side
// Comments are stripped first, so a "-- unique" line cannot be read as a rule.
const pgBody = pgText.replace(/--[^\n]*/g, '');

function readTables(body) {
  const tables = new Map();
  const start = /create table (\w+) \(/gi;
  let match;
  while ((match = start.exec(body))) {
    let depth = 1;
    let i = start.lastIndex;
    for (; i < body.length && depth > 0; i += 1) {
      if (body[i] === '(') depth += 1;
      else if (body[i] === ')') depth -= 1;
    }
    tables.set(match[1], body.slice(start.lastIndex, i - 1));
  }
  return tables;
}

// Indexes are declared outside the table blocks, so read them from the whole file.
const pgIndexes = new Map();
for (const m of pgBody.matchAll(/create (?:unique )?index (\w+) on (\w+)/gi)) {
  if (!pgIndexes.has(m[2])) pgIndexes.set(m[2], []);
  pgIndexes.get(m[2]).push(m[1]);
}

const pg = new Map();
for (const [table, body] of readTables(pgBody)) {
  const columns = new Map();
  for (const raw of body.split('\n')) {
    const line = raw.trim();
    if (!line || /^(constraint|unique|primary key|check)\b/i.test(line)) continue;
    const col = line.match(/^([a-z_]+)\s+((?:double precision|[a-z0-9_]+(?:\([^)]*\))?))(.*)$/i);
    if (!col) {
      fail(`${table}: cannot read this line of the Postgres file: ${line}`);
      continue;
    }
    const rest = col[3];
    const dflt = rest.match(/default\s+(.+?)(?=\s+(?:not null|constraint|check|references|unique)|,?\s*$)/i);
    columns.set(col[1], {
      type: col[2].toLowerCase(),
      notNull: /not null/i.test(rest),
      dflt: dflt ? dflt[1].trim().replace(/,$/, '') : null,
    });
  }
  pg.set(table, { def: body, columns, indexes: pgIndexes.get(table) ?? [] });
}

// Columns added later with ALTER TABLE ADD COLUMN are not inside the CREATE TABLE block.
for (const match of pgBody.matchAll(/alter table (\w+) add column (\w+) ([^;]+);/gi)) {
  const table = pg.get(match[1]);
  if (!table) {
    fail(`${match[1]}: alter table target is not a known table`);
    continue;
  }
  const rest = match[3].trim();
  const type = rest.match(/^((?:double precision|[a-z0-9_]+(?:\([^)]*\))?))/i);
  const dflt = rest.match(/default\s+(.+?)(?=\s+(?:not null|constraint|check|references|unique)|,?\s*$)/i);
  table.columns.set(match[2], {
    type: type ? type[1].toLowerCase() : '',
    notNull: /not null/i.test(rest),
    dflt: dflt ? dflt[1].trim().replace(/,$/, '') : null,
  });
  // SQLite folds added columns into the CREATE TABLE text, so keep ALTER text for the value scan.
  table.def += `\n${match[0]}`;
}

// ------------------------------------------------------------------- helpers
const values = (sql) => (sql.match(/'[A-Z_]+'/g) ?? []).map((v) => v.slice(1, -1)).sort();
const uniques = (sql) =>
  [...sql.matchAll(/unique\s*\(([^)]*)\)/gi)].map((m) => m[1].replace(/\s+/g, '').toLowerCase()).sort();
const partial = (sql) => {
  const m = sql.match(/unique index \w+ on\s+(\w+)\s*\(([^)]*)\)\s*where\s*([^;]*);/i);
  return m ? `${m[1]}(${m[2].replace(/\s+/g, '')}) where ${m[3].replace(/\s+/g, '').replace(/'/g, '').toLowerCase()}` : null;
};
const defaultText = (value) => {
  if (value === null || value === undefined) return null;
  return value
    .replace(/,$/, '')
    .replace(/::[a-z0-9_ ]+/gi, '')
    .replace(/datetime\('now'\)/gi, 'now()')
    .replace(/['()]/g, '')
    .replace(/\s+/g, '')
    .toLowerCase()
    .replace(/^false$/, '0')
    .replace(/^true$/, '1');
};
// SQLite stores one of three types. Each one may land on one or more Postgres types.
const TYPE_MAP = {
  TEXT: /^(text|date|timestamp.*|jsonb|vector\(\d+\))$/,
  INTEGER: /^(integer|boolean|bigint|smallint)$/,
  REAL: /^(numeric.*|double precision|real)$/,
};

// ---------------------------------------------------------------- comparison
const onlySqlite = [...sqlite.keys()].filter((t) => !pg.has(t));
const onlyPg = [...pg.keys()].filter((t) => !sqlite.has(t));
if (onlySqlite.length) fail(`tables only in SQLite: ${onlySqlite.join(', ')}`);
if (onlyPg.length) fail(`tables only in Postgres: ${onlyPg.join(', ')}`);

for (const table of tableNames) {
  const a = sqlite.get(table);
  const b = pg.get(table);
  if (!b) continue;

  for (const [name, col] of a.columns) {
    const other = b.columns.get(name);
    if (!other) {
      fail(`${table}.${name}: missing in Postgres`);
      continue;
    }
    if (col.notNull !== other.notNull) {
      fail(`${table}.${name}: nullability differs (SQLite ${col.notNull ? 'NOT NULL' : 'nullable'}, Postgres ${other.notNull ? 'NOT NULL' : 'nullable'})`);
    }
    if (defaultText(col.dflt) !== defaultText(other.dflt)) {
      fail(`${table}.${name}: default differs (SQLite ${col.dflt ?? 'none'}, Postgres ${other.dflt ?? 'none'})`);
    }
    const allowed = TYPE_MAP[col.type];
    if (!allowed) fail(`${table}.${name}: no type rule for SQLite type ${col.type}`);
    else if (!allowed.test(other.type)) fail(`${table}.${name}: type ${other.type} does not match SQLite ${col.type}`);
  }
  for (const name of b.columns.keys()) {
    if (!a.columns.has(name)) fail(`${table}.${name}: present in Postgres only`);
  }

  for (const name of a.indexes) {
    if (!b.indexes.includes(name)) fail(`${table}: index ${name} missing in Postgres`);
  }
  for (const name of b.indexes) {
    // The vector index only exists on Postgres, because SQLite has no pgvector.
    if (!a.indexes.includes(name) && name !== 'idx_chunks_embedding') {
      fail(`${table}: index ${name} exists only in Postgres`);
    }
  }

  const [sv, pv] = [values(a.def), values(b.def)];
  for (const value of sv) if (!pv.includes(value)) fail(`${table}: CHECK value ${value} missing in Postgres`);
  for (const value of pv) if (!sv.includes(value)) fail(`${table}: CHECK value ${value} exists only in Postgres`);

  const [su, pu] = [uniques(a.def), uniques(b.def)];
  for (const rule of su) if (!pu.includes(rule)) fail(`${table}: unique (${rule}) missing in Postgres`);
  for (const rule of pu) if (!su.includes(rule)) fail(`${table}: unique (${rule}) exists only in Postgres`);
}

const partialSqlite = partial(sqliteText);
const partialPg = partial(pgText);
if (partialSqlite !== partialPg) {
  fail(`double booking index differs (SQLite: ${partialSqlite}, Postgres: ${partialPg})`);
}

// --------------------------------------------------------------------- report
const columnCount = [...sqlite.values()].reduce((n, t) => n + t.columns.size, 0);
console.log(`SQLite:   ${path.relative(process.cwd(), sqlitePath)}`);
console.log(`Postgres: ${path.relative(process.cwd(), pgPath)}`);
console.log(`Compared ${tableNames.length} tables, ${columnCount} columns.`);

if (problems.length) {
  console.error(`\n${problems.length} difference(s) found:\n`);
  for (const message of problems) console.error(`  - ${message}`);
  console.error('\nUpdate the Postgres schema, or both files, then run the command again.');
  process.exit(1);
}

console.log('No differences. Both schemas match on tables, columns, types, defaults, CHECK values, unique rules and indexes.');
