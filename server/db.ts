import fs from 'fs';
import path from 'path';
import { Pool, types as pgTypes } from 'pg';
import type { PoolClient } from 'pg';

// Ensure COUNT(*) (INT8) and SUM(...) (NUMERIC) return JS numbers in PostgreSQL just like SQLite
pgTypes.setTypeParser(20, (val: string) => Number(val));
pgTypes.setTypeParser(1700, (val: string) => Number(val));

export type DatabaseDialect = 'postgres' | 'sqlite';

export interface DbExecutor {
  dialect: DatabaseDialect;
  get<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T | undefined>;
  all<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>;
  run(sql: string, params?: unknown[]): Promise<{ changes: number }>;
  insert(sql: string, params?: unknown[]): Promise<number>;
}

interface SqliteDatabaseLike {
  pragma(source: string): unknown;
  exec(source: string): unknown;
  prepare(source: string): {
    get(...params: unknown[]): unknown;
    all(...params: unknown[]): unknown[];
    run(...params: unknown[]): { changes: number; lastInsertRowid: number | bigint };
  };
}

let pgPool: Pool | null = null;
let sqliteDb: SqliteDatabaseLike | null = null;
let sqliteTxQueue: Promise<unknown> = Promise.resolve();
let initPromise: Promise<void> | null = null;

export function getPostgresConnectionString(): string | null {
  const candidates = [
    process.env.POSTGRES_URL,
    process.env.POSTGRES_PRISMA_URL,
    process.env.POSTGRES_URL_NON_POOLING,
    process.env.DATABASE_URL,
  ];
  for (const candidate of candidates) {
    const trimmed = candidate?.trim();
    if (trimmed && (trimmed.startsWith('postgres://') || trimmed.startsWith('postgresql://'))) {
      return trimmed;
    }
  }
  return null;
}

export function getDatabaseDialect(): DatabaseDialect {
  return getPostgresConnectionString() ? 'postgres' : 'sqlite';
}

export function nowTimestamp(): string {
  return new Date().toISOString().slice(0, 19).replace('T', ' ');
}

export function isUniqueConstraintError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const anyErr = err as { code?: unknown; message?: unknown };
  if (anyErr.code === '23505') return true;
  const msg = typeof anyErr.message === 'string' ? anyErr.message : '';
  return msg.includes('UNIQUE') || msg.toLowerCase().includes('duplicate key');
}

function toPostgresSql(sql: string): string {
  let out = '';
  let paramIndex = 1;
  let inSingleQuote = false;
  let inDoubleQuote = false;

  for (let i = 0; i < sql.length; i += 1) {
    const ch = sql[i];
    if (ch === "'" && !inDoubleQuote) {
      out += ch;
      if (inSingleQuote && sql[i + 1] === "'") {
        out += "'";
        i += 1;
      } else {
        inSingleQuote = !inSingleQuote;
      }
      continue;
    }
    if (ch === '"' && !inSingleQuote) {
      inDoubleQuote = !inDoubleQuote;
      out += ch;
      continue;
    }
    if (ch === '?' && !inSingleQuote && !inDoubleQuote) {
      out += `$${paramIndex}`;
      paramIndex += 1;
      continue;
    }
    out += ch;
  }

  return out;
}

function getOrCreatePgPool(): Pool {
  if (pgPool) return pgPool;
  const connectionString = getPostgresConnectionString();
  if (!connectionString) {
    throw new Error('DB_NOT_CONFIGURED:Variabel POSTGRES_URL atau DATABASE_URL belum diatur.');
  }

  const lowerUrl = connectionString.toLowerCase();
  const isLocalHost = lowerUrl.includes('localhost') || lowerUrl.includes('127.0.0.1');
  const explicitlyDisabledSsl = lowerUrl.includes('sslmode=disable');

  pgPool = new Pool({
    connectionString,
    ssl: isLocalHost || explicitlyDisabledSsl ? false : { rejectUnauthorized: false },
    max: process.env.VERCEL ? 5 : 10,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
  });

  return pgPool;
}

async function getOrCreateSqliteDb(): Promise<SqliteDatabaseLike> {
  if (sqliteDb) return sqliteDb;

  const dataDir = process.env.VERCEL ? '/tmp/pustaka-data' : path.resolve(process.cwd(), 'data');
  if (!fs.existsSync(dataDir)) {
    fs.mkdirSync(dataDir, { recursive: true });
  }
  const dbPath = path.join(dataDir, 'library.db');
  const mod = await import('better-sqlite3');
  const BetterSqlite3 = mod.default;
  const instance = new BetterSqlite3(dbPath);
  instance.pragma('journal_mode = WAL');
  instance.pragma('foreign_keys = ON');
  sqliteDb = instance as unknown as SqliteDatabaseLike;
  return sqliteDb;
}

function makePgExecutor(queryable: Pool | PoolClient): DbExecutor {
  return {
    dialect: 'postgres',
    async get<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T | undefined> {
      const result = await queryable.query(toPostgresSql(sql), params);
      return result.rows[0] as T | undefined;
    },
    async all<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T[]> {
      const result = await queryable.query(toPostgresSql(sql), params);
      return result.rows as T[];
    },
    async run(sql: string, params: unknown[] = []): Promise<{ changes: number }> {
      const result = await queryable.query(toPostgresSql(sql), params);
      return { changes: result.rowCount ?? 0 };
    },
    async insert(sql: string, params: unknown[] = []): Promise<number> {
      const trimmed = sql.trim().replace(/;+\s*$/, '');
      const hasReturning = /\breturning\b/i.test(trimmed);
      const finalSql = hasReturning ? trimmed : `${trimmed} RETURNING id`;
      const result = await queryable.query(toPostgresSql(finalSql), params);
      const row = result.rows[0] as { id?: number | string } | undefined;
      return Number(row?.id ?? 0);
    },
  };
}

function makeSqliteExecutor(instance: SqliteDatabaseLike): DbExecutor {
  return {
    dialect: 'sqlite',
    async get<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T | undefined> {
      return instance.prepare(sql).get(...params) as T | undefined;
    },
    async all<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T[]> {
      return instance.prepare(sql).all(...params) as T[];
    },
    async run(sql: string, params: unknown[] = []): Promise<{ changes: number }> {
      const info = instance.prepare(sql).run(...params);
      return { changes: info.changes };
    },
    async insert(sql: string, params: unknown[] = []): Promise<number> {
      const info = instance.prepare(sql).run(...params);
      return Number(info.lastInsertRowid);
    },
  };
}

export async function dbGet<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T | undefined> {
  if (getDatabaseDialect() === 'postgres') {
    return makePgExecutor(getOrCreatePgPool()).get<T>(sql, params);
  }
  const instance = await getOrCreateSqliteDb();
  return makeSqliteExecutor(instance).get<T>(sql, params);
}

export async function dbAll<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T[]> {
  if (getDatabaseDialect() === 'postgres') {
    return makePgExecutor(getOrCreatePgPool()).all<T>(sql, params);
  }
  const instance = await getOrCreateSqliteDb();
  return makeSqliteExecutor(instance).all<T>(sql, params);
}

export async function dbRun(sql: string, params: unknown[] = []): Promise<{ changes: number }> {
  if (getDatabaseDialect() === 'postgres') {
    return makePgExecutor(getOrCreatePgPool()).run(sql, params);
  }
  const instance = await getOrCreateSqliteDb();
  return makeSqliteExecutor(instance).run(sql, params);
}

export async function dbInsert(sql: string, params: unknown[] = []): Promise<number> {
  if (getDatabaseDialect() === 'postgres') {
    return makePgExecutor(getOrCreatePgPool()).insert(sql, params);
  }
  const instance = await getOrCreateSqliteDb();
  return makeSqliteExecutor(instance).insert(sql, params);
}

export async function dbTransaction<T>(fn: (tx: DbExecutor) => Promise<T>): Promise<T> {
  if (getDatabaseDialect() === 'postgres') {
    const client = await getOrCreatePgPool().connect();
    try {
      await client.query('BEGIN');
      const result = await fn(makePgExecutor(client));
      await client.query('COMMIT');
      return result;
    } catch (err) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw err;
    } finally {
      client.release();
    }
  }

  const runSerialized = sqliteTxQueue.then(async () => {
    const instance = await getOrCreateSqliteDb();
    const exec = makeSqliteExecutor(instance);
    instance.exec('BEGIN IMMEDIATE');
    try {
      const result = await fn(exec);
      instance.exec('COMMIT');
      return result;
    } catch (err) {
      try {
        instance.exec('ROLLBACK');
      } catch {
        // ignore rollback error
      }
      throw err;
    }
  });

  sqliteTxQueue = runSerialized.catch(() => undefined);
  return runSerialized;
}

function isoDateDaysAgo(daysAgo: number): string {
  const date = new Date();
  date.setDate(date.getDate() - daysAgo);
  return date.toISOString().slice(0, 10);
}

function isoDateDaysFromNow(daysFromNow: number): string {
  const date = new Date();
  date.setDate(date.getDate() + daysFromNow);
  return date.toISOString().slice(0, 10);
}

const POSTGRES_SCHEMA_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS users (
    id SERIAL PRIMARY KEY,
    uuid TEXT NOT NULL DEFAULT '',
    name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('super_admin', 'admin')),
    is_active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT (TO_CHAR(CURRENT_TIMESTAMP AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')),
    updated_at TEXT NOT NULL DEFAULT (TO_CHAR(CURRENT_TIMESTAMP AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS'))
  )`,
  `CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (TO_CHAR(CURRENT_TIMESTAMP AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS'))
  )`,
  `CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at TEXT NOT NULL DEFAULT (TO_CHAR(CURRENT_TIMESTAMP AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS'))
  )`,
  `CREATE TABLE IF NOT EXISTS categories (
    id SERIAL PRIMARY KEY,
    uuid TEXT NOT NULL DEFAULT '',
    name TEXT NOT NULL UNIQUE,
    description TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (TO_CHAR(CURRENT_TIMESTAMP AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')),
    updated_at TEXT NOT NULL DEFAULT (TO_CHAR(CURRENT_TIMESTAMP AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS'))
  )`,
  `CREATE TABLE IF NOT EXISTS racks (
    id SERIAL PRIMARY KEY,
    uuid TEXT NOT NULL DEFAULT '',
    code TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    location TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (TO_CHAR(CURRENT_TIMESTAMP AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')),
    updated_at TEXT NOT NULL DEFAULT (TO_CHAR(CURRENT_TIMESTAMP AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS'))
  )`,
  `CREATE TABLE IF NOT EXISTS books (
    id SERIAL PRIMARY KEY,
    uuid TEXT NOT NULL DEFAULT '',
    title TEXT NOT NULL,
    author TEXT NOT NULL,
    publisher TEXT NOT NULL,
    isbn TEXT NOT NULL UNIQUE,
    publish_year INTEGER NOT NULL,
    cover_url TEXT NOT NULL DEFAULT '',
    category_id INTEGER NOT NULL REFERENCES categories(id) ON DELETE RESTRICT,
    rack_id INTEGER NOT NULL REFERENCES racks(id) ON DELETE RESTRICT,
    stock_total INTEGER NOT NULL CHECK (stock_total >= 0),
    stock_available INTEGER NOT NULL CHECK (stock_available >= 0),
    created_at TEXT NOT NULL DEFAULT (TO_CHAR(CURRENT_TIMESTAMP AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')),
    updated_at TEXT NOT NULL DEFAULT (TO_CHAR(CURRENT_TIMESTAMP AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS'))
  )`,
  `CREATE TABLE IF NOT EXISTS members (
    id SERIAL PRIMARY KEY,
    uuid TEXT NOT NULL DEFAULT '',
    member_code TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    email TEXT NOT NULL,
    phone TEXT NOT NULL,
    address TEXT NOT NULL,
    birth_date TEXT NOT NULL,
    gender TEXT NOT NULL CHECK (gender IN ('Laki-laki', 'Perempuan')),
    created_at TEXT NOT NULL DEFAULT (TO_CHAR(CURRENT_TIMESTAMP AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')),
    updated_at TEXT NOT NULL DEFAULT (TO_CHAR(CURRENT_TIMESTAMP AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS'))
  )`,
  `CREATE TABLE IF NOT EXISTS loans (
    id SERIAL PRIMARY KEY,
    uuid TEXT NOT NULL DEFAULT '',
    loan_code TEXT NOT NULL UNIQUE,
    member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE RESTRICT,
    staff_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    loan_date TEXT NOT NULL,
    notes TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (TO_CHAR(CURRENT_TIMESTAMP AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')),
    updated_at TEXT NOT NULL DEFAULT (TO_CHAR(CURRENT_TIMESTAMP AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS'))
  )`,
  `CREATE TABLE IF NOT EXISTS loan_items (
    id SERIAL PRIMARY KEY,
    uuid TEXT NOT NULL DEFAULT '',
    loan_id INTEGER NOT NULL REFERENCES loans(id) ON DELETE CASCADE,
    book_id INTEGER NOT NULL REFERENCES books(id) ON DELETE RESTRICT,
    duration_days INTEGER NOT NULL CHECK (duration_days > 0),
    due_date TEXT NOT NULL,
    returned_at TEXT,
    status TEXT NOT NULL CHECK (status IN ('Normal', 'Jatuh Tempo', 'Dikembalikan')),
    fine_amount INTEGER NOT NULL DEFAULT 0,
    fine_status TEXT NOT NULL DEFAULT 'Tidak Ada' CHECK (fine_status IN ('Tidak Ada', 'Di Denda', 'Lunas')),
    fine_paid_at TEXT,
    created_at TEXT NOT NULL DEFAULT (TO_CHAR(CURRENT_TIMESTAMP AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')),
    updated_at TEXT NOT NULL DEFAULT (TO_CHAR(CURRENT_TIMESTAMP AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS'))
  )`,
  `CREATE TABLE IF NOT EXISTS email_logs (
    id SERIAL PRIMARY KEY,
    uuid TEXT NOT NULL DEFAULT '',
    member_id INTEGER REFERENCES members(id) ON DELETE SET NULL,
    loan_item_id INTEGER REFERENCES loan_items(id) ON DELETE SET NULL,
    recipient_email TEXT NOT NULL,
    recipient_name TEXT NOT NULL,
    trigger_type TEXT NOT NULL CHECK (trigger_type IN ('Otomatis', 'Manual')),
    category TEXT NOT NULL,
    subject TEXT NOT NULL,
    body TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('Terkirim', 'Simulasi', 'Gagal')),
    error_message TEXT NOT NULL DEFAULT '',
    sent_by_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    sent_at TEXT NOT NULL DEFAULT (TO_CHAR(CURRENT_TIMESTAMP AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')),
    created_at TEXT NOT NULL DEFAULT (TO_CHAR(CURRENT_TIMESTAMP AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')),
    updated_at TEXT NOT NULL DEFAULT (TO_CHAR(CURRENT_TIMESTAMP AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS'))
  )`,
  `CREATE TABLE IF NOT EXISTS library_visits (
    id SERIAL PRIMARY KEY,
    uuid TEXT NOT NULL DEFAULT '',
    visit_code TEXT NOT NULL UNIQUE,
    member_id INTEGER REFERENCES members(id) ON DELETE SET NULL,
    visitor_name TEXT NOT NULL,
    visitor_identifier TEXT NOT NULL DEFAULT '',
    visitor_type TEXT NOT NULL CHECK (visitor_type IN ('Anggota', 'Tamu / Non-Anggota')),
    purpose TEXT NOT NULL CHECK (purpose IN (
      'Membaca di Tempat',
      'Meminjam Buku',
      'Mengembalikan Buku',
      'Belajar / Mengerjakan Tugas',
      'Akses Komputer / Internet',
      'Konsultasi Referensi',
      'Lainnya'
    )),
    notes TEXT NOT NULL DEFAULT '',
    visit_date TEXT NOT NULL,
    check_in_at TEXT NOT NULL DEFAULT (TO_CHAR(CURRENT_TIMESTAMP AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')),
    check_out_at TEXT,
    staff_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL DEFAULT (TO_CHAR(CURRENT_TIMESTAMP AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')),
    updated_at TEXT NOT NULL DEFAULT (TO_CHAR(CURRENT_TIMESTAMP AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS'))
  )`,
  `CREATE TABLE IF NOT EXISTS archive_logs (
    id SERIAL PRIMARY KEY,
    uuid TEXT NOT NULL DEFAULT '',
    source_table TEXT NOT NULL,
    record_id TEXT NOT NULL,
    summary TEXT NOT NULL DEFAULT '',
    payload_json TEXT NOT NULL DEFAULT '{}',
    archived_at TEXT NOT NULL DEFAULT (TO_CHAR(CURRENT_TIMESTAMP AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS'))
  )`,
];

const SQLITE_SCHEMA_SQL = `
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    uuid TEXT NOT NULL DEFAULT '',
    name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('super_admin', 'admin')),
    is_active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL,
    expires_at TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS categories (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    uuid TEXT NOT NULL DEFAULT '',
    name TEXT NOT NULL UNIQUE,
    description TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS racks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    uuid TEXT NOT NULL DEFAULT '',
    code TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    location TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS books (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    uuid TEXT NOT NULL DEFAULT '',
    title TEXT NOT NULL,
    author TEXT NOT NULL,
    publisher TEXT NOT NULL,
    isbn TEXT NOT NULL UNIQUE,
    publish_year INTEGER NOT NULL,
    cover_url TEXT NOT NULL DEFAULT '',
    category_id INTEGER NOT NULL,
    rack_id INTEGER NOT NULL,
    stock_total INTEGER NOT NULL CHECK (stock_total >= 0),
    stock_available INTEGER NOT NULL CHECK (stock_available >= 0),
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (category_id) REFERENCES categories(id) ON DELETE RESTRICT,
    FOREIGN KEY (rack_id) REFERENCES racks(id) ON DELETE RESTRICT
  );

  CREATE TABLE IF NOT EXISTS members (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    uuid TEXT NOT NULL DEFAULT '',
    member_code TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    email TEXT NOT NULL,
    phone TEXT NOT NULL,
    address TEXT NOT NULL,
    birth_date TEXT NOT NULL,
    gender TEXT NOT NULL CHECK (gender IN ('Laki-laki', 'Perempuan')),
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS loans (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    uuid TEXT NOT NULL DEFAULT '',
    loan_code TEXT NOT NULL UNIQUE,
    member_id INTEGER NOT NULL,
    staff_id INTEGER,
    loan_date TEXT NOT NULL,
    notes TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (member_id) REFERENCES members(id) ON DELETE RESTRICT,
    FOREIGN KEY (staff_id) REFERENCES users(id) ON DELETE SET NULL
  );

  CREATE TABLE IF NOT EXISTS loan_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    uuid TEXT NOT NULL DEFAULT '',
    loan_id INTEGER NOT NULL,
    book_id INTEGER NOT NULL,
    duration_days INTEGER NOT NULL CHECK (duration_days > 0),
    due_date TEXT NOT NULL,
    returned_at TEXT,
    status TEXT NOT NULL CHECK (status IN ('Normal', 'Jatuh Tempo', 'Dikembalikan')),
    fine_amount INTEGER NOT NULL DEFAULT 0,
    fine_status TEXT NOT NULL DEFAULT 'Tidak Ada' CHECK (fine_status IN ('Tidak Ada', 'Di Denda', 'Lunas')),
    fine_paid_at TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (loan_id) REFERENCES loans(id) ON DELETE CASCADE,
    FOREIGN KEY (book_id) REFERENCES books(id) ON DELETE RESTRICT
  );

  CREATE TABLE IF NOT EXISTS email_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    uuid TEXT NOT NULL DEFAULT '',
    member_id INTEGER,
    loan_item_id INTEGER,
    recipient_email TEXT NOT NULL,
    recipient_name TEXT NOT NULL,
    trigger_type TEXT NOT NULL CHECK (trigger_type IN ('Otomatis', 'Manual')),
    category TEXT NOT NULL,
    subject TEXT NOT NULL,
    body TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('Terkirim', 'Simulasi', 'Gagal')),
    error_message TEXT NOT NULL DEFAULT '',
    sent_by_user_id INTEGER,
    sent_at TEXT NOT NULL DEFAULT (datetime('now')),
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (member_id) REFERENCES members(id) ON DELETE SET NULL,
    FOREIGN KEY (loan_item_id) REFERENCES loan_items(id) ON DELETE SET NULL,
    FOREIGN KEY (sent_by_user_id) REFERENCES users(id) ON DELETE SET NULL
  );

  CREATE TABLE IF NOT EXISTS library_visits (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    uuid TEXT NOT NULL DEFAULT '',
    visit_code TEXT NOT NULL UNIQUE,
    member_id INTEGER,
    visitor_name TEXT NOT NULL,
    visitor_identifier TEXT NOT NULL DEFAULT '',
    visitor_type TEXT NOT NULL CHECK (visitor_type IN ('Anggota', 'Tamu / Non-Anggota')),
    purpose TEXT NOT NULL CHECK (purpose IN (
      'Membaca di Tempat',
      'Meminjam Buku',
      'Mengembalikan Buku',
      'Belajar / Mengerjakan Tugas',
      'Akses Komputer / Internet',
      'Konsultasi Referensi',
      'Lainnya'
    )),
    notes TEXT NOT NULL DEFAULT '',
    visit_date TEXT NOT NULL,
    check_in_at TEXT NOT NULL DEFAULT (datetime('now')),
    check_out_at TEXT,
    staff_id INTEGER,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (member_id) REFERENCES members(id) ON DELETE SET NULL,
    FOREIGN KEY (staff_id) REFERENCES users(id) ON DELETE SET NULL
  );

  CREATE TABLE IF NOT EXISTS archive_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    uuid TEXT NOT NULL DEFAULT '',
    source_table TEXT NOT NULL,
    record_id TEXT NOT NULL,
    summary TEXT NOT NULL DEFAULT '',
    payload_json TEXT NOT NULL DEFAULT '{}',
    archived_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
`;

const TABLES_WITH_TRACKING = [
  'users',
  'categories',
  'racks',
  'books',
  'members',
  'loans',
  'loan_items',
  'email_logs',
  'library_visits',
] as const;

async function ensureTrackingColumnsAndBackfill(): Promise<void> {
  const dialect = getDatabaseDialect();
  if (dialect === 'postgres') {
    const pool = getOrCreatePgPool();
    for (const table of TABLES_WITH_TRACKING) {
      await pool.query(`ALTER TABLE ${table} ADD COLUMN IF NOT EXISTS uuid TEXT NOT NULL DEFAULT ''`);
      await pool.query(
        `ALTER TABLE ${table} ADD COLUMN IF NOT EXISTS created_at TEXT NOT NULL DEFAULT (TO_CHAR(CURRENT_TIMESTAMP AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS'))`,
      );
      await pool.query(
        `ALTER TABLE ${table} ADD COLUMN IF NOT EXISTS updated_at TEXT NOT NULL DEFAULT (TO_CHAR(CURRENT_TIMESTAMP AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS'))`,
      );
    }
  } else {
    const instance = await getOrCreateSqliteDb();
    for (const table of TABLES_WITH_TRACKING) {
      const cols = instance.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
      const colNames = new Set(cols.map((c) => c.name));
      if (!colNames.has('uuid')) {
        instance.exec(`ALTER TABLE ${table} ADD COLUMN uuid TEXT NOT NULL DEFAULT ''`);
      }
      if (!colNames.has('created_at')) {
        instance.exec(`ALTER TABLE ${table} ADD COLUMN created_at TEXT NOT NULL DEFAULT ''`);
      }
      if (!colNames.has('updated_at')) {
        instance.exec(`ALTER TABLE ${table} ADD COLUMN updated_at TEXT NOT NULL DEFAULT ''`);
      }
    }
  }

  const now = nowTimestamp();
  const cryptoMod = await import('crypto');
  for (const table of TABLES_WITH_TRACKING) {
    const missingRows = await dbAll<{ id: number; uuid?: string; created_at?: string; updated_at?: string }>(
      `SELECT id, uuid, created_at, updated_at FROM ${table} WHERE uuid = '' OR uuid IS NULL OR created_at = '' OR created_at IS NULL OR updated_at = '' OR updated_at IS NULL`,
    );
    for (const row of missingRows) {
      const uuid = row.uuid && row.uuid.trim() ? row.uuid : cryptoMod.randomUUID();
      const createdAt = row.created_at && row.created_at.trim() ? row.created_at : now;
      const updatedAt = row.updated_at && row.updated_at.trim() ? row.updated_at : createdAt;
      await dbRun(`UPDATE ${table} SET uuid = ?, created_at = ?, updated_at = ? WHERE id = ?`, [
        uuid,
        createdAt,
        updatedAt,
        row.id,
      ]);
    }
  }
}

async function ensureMembersClassSupport(): Promise<void> {
  const dialect = getDatabaseDialect();
  if (dialect === 'postgres') {
    const pool = getOrCreatePgPool();
    await pool.query('ALTER TABLE members DROP CONSTRAINT IF EXISTS members_email_key');
    return;
  }

  const instance = await getOrCreateSqliteDb();
  const tableDef = instance
    .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'members'")
    .get() as { sql?: string } | undefined;

  if (!tableDef?.sql || !/email\s+TEXT\s+NOT\s+NULL\s+UNIQUE/i.test(tableDef.sql)) {
    return;
  }

  instance.pragma('foreign_keys = OFF');
  try {
    instance.exec('BEGIN IMMEDIATE');
    try {
      instance.exec(`
        CREATE TABLE members_new (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          uuid TEXT NOT NULL DEFAULT '',
          member_code TEXT NOT NULL UNIQUE,
          name TEXT NOT NULL,
          email TEXT NOT NULL,
          phone TEXT NOT NULL,
          address TEXT NOT NULL,
          birth_date TEXT NOT NULL,
          gender TEXT NOT NULL CHECK (gender IN ('Laki-laki', 'Perempuan')),
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        INSERT INTO members_new (id, uuid, member_code, name, email, phone, address, birth_date, gender, created_at, updated_at)
        SELECT id, COALESCE(uuid, ''), member_code, name, email, phone, address, birth_date, gender,
               COALESCE(created_at, datetime('now')), COALESCE(updated_at, datetime('now'))
        FROM members;
        DROP TABLE members;
        ALTER TABLE members_new RENAME TO members;
      `);
      instance.exec('COMMIT');
    } catch (err) {
      instance.exec('ROLLBACK');
      throw err;
    }
  } finally {
    instance.pragma('foreign_keys = ON');
  }
}

export async function initializeDatabase(): Promise<void> {
  if (getDatabaseDialect() === 'postgres') {
    const pool = getOrCreatePgPool();
    for (const stmt of POSTGRES_SCHEMA_STATEMENTS) {
      await pool.query(stmt);
    }
  } else {
    const instance = await getOrCreateSqliteDb();
    instance.exec(SQLITE_SCHEMA_SQL);
  }

  await ensureMembersClassSupport();
  await ensureTrackingColumnsAndBackfill();

  const defaults: Array<[string, string]> = [
    ['fine_per_day', '10000'],
    ['default_loan_days', '7'],
    ['library_name', 'Perpustakaan Digital Sekolah'],
    ['auto_email_enabled', '1'],
    ['email_reminder_interval_hours', '24'],
  ];

  const now = nowTimestamp();
  for (const [key, value] of defaults) {
    await dbRun(
      'INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT (key) DO NOTHING',
      [key, value, now],
    );
  }

  const appsScriptDisabledRow = await dbGet<{ value: string }>(
    "SELECT value FROM settings WHERE key = 'apps_script_env_disabled'",
  );
  if (appsScriptDisabledRow?.value !== '1') {
    const embeddedUrl =
      'https://script.google.com/macros/s/AKfycbw6WCSUuhVSqcV5167TRQ9OohFt3M8fMdG7ju0u_L7c1a4fZvFDIFAmUt7mpDpOFXV-/exec';
    await dbRun(
      "INSERT INTO settings (key, value, updated_at) VALUES ('apps_script_url', ?, ?) ON CONFLICT (key) DO NOTHING",
      [embeddedUrl, now],
    );
  }

  const seedFlagRow = await dbGet<{ value: string }>(
    "SELECT value FROM settings WHERE key = 'initial_seed_completed'",
  );
  const countRow = await dbGet<{ count: number }>('SELECT COUNT(*) AS count FROM categories');
  const categoryCount = Number(countRow?.count ?? 0);

  if (categoryCount > 0 && seedFlagRow?.value !== '1') {
    await dbRun(
      "INSERT INTO settings (key, value, updated_at) VALUES ('initial_seed_completed', '1', ?) ON CONFLICT (key) DO UPDATE SET value = '1'",
      [now],
    );
  } else if (categoryCount === 0 && seedFlagRow?.value !== '1') {
    await seedDemoLibraryData();
    await ensureTrackingColumnsAndBackfill();
    await dbRun(
      "INSERT INTO settings (key, value, updated_at) VALUES ('initial_seed_completed', '1', ?) ON CONFLICT (key) DO UPDATE SET value = '1'",
      [now],
    );
  }
}

export async function ensureDbInitialized(): Promise<void> {
  if (!initPromise) {
    initPromise = initializeDatabase().catch((err) => {
      initPromise = null;
      throw err;
    });
  }
  return initPromise;
}

export async function seedDemoLibraryData(): Promise<void> {
  const countRow = await dbGet<{ count: number }>('SELECT COUNT(*) AS count FROM categories');
  const categoryCount = Number(countRow?.count ?? 0);
  if (categoryCount > 0) return;

  await dbTransaction(async (tx) => {
    const cTek = await tx.insert('INSERT INTO categories (name, description) VALUES (?, ?)', [
      'Teknologi & Komputer',
      'Pemrograman, algoritma, jaringan komputer, dan literasi digital',
    ]);
    const cSej = await tx.insert('INSERT INTO categories (name, description) VALUES (?, ?)', [
      'Sejarah & Budaya',
      'Sejarah Nusantara, wawasan kebangsaan, dan kajian budaya',
    ]);
    const cSains = await tx.insert('INSERT INTO categories (name, description) VALUES (?, ?)', [
      'Sains & Matematika',
      'Fisika, kimia, biologi, dan matematika terapan SMA/SMK',
    ]);
    const cSastra = await tx.insert('INSERT INTO categories (name, description) VALUES (?, ?)', [
      'Sastra & Bahasa',
      'Karya sastra Indonesia, antologi puisi, dan tata bahasa',
    ]);
    const cEkon = await tx.insert('INSERT INTO categories (name, description) VALUES (?, ?)', [
      'Ekonomi & Kewirausahaan',
      'Ekonomi digital, manajemen usaha, dan akuntansi dasar',
    ]);

    const rA1 = await tx.insert('INSERT INTO racks (code, name, location) VALUES (?, ?, ?)', [
      'R-A1',
      'Rak Teknologi Lantai 1',
      'Sayap Timur · Baris A1',
    ]);
    const rA2 = await tx.insert('INSERT INTO racks (code, name, location) VALUES (?, ?, ?)', [
      'R-A2',
      'Rak Sains & Eksakta',
      'Sayap Timur · Baris A2',
    ]);
    const rB1 = await tx.insert('INSERT INTO racks (code, name, location) VALUES (?, ?, ?)', [
      'R-B1',
      'Rak Sejarah & Sosial',
      'Sayap Barat · Baris B1',
    ]);
    const rB2 = await tx.insert('INSERT INTO racks (code, name, location) VALUES (?, ?, ?)', [
      'R-B2',
      'Rak Sastra & Fiksi',
      'Sayap Barat · Baris B2',
    ]);
    const rC1 = await tx.insert('INSERT INTO racks (code, name, location) VALUES (?, ?, ?)', [
      'R-C1',
      'Rak Ekonomi & Referensi',
      'Area Baca Utama · Baris C1',
    ]);

    const coverTech = '/src/assets/images/cover_algoritma_pemrograman_1795318475542.jpg';
    const coverHist = '/src/assets/images/cover_sejarah_nusantara_1795318476059.jpg';
    const coverPhys = '/src/assets/images/cover_fisika_kuantum_1795318475890.jpg';
    const coverLit = '/src/assets/images/cover_sastra_indonesia_1795318476650.jpg';
    const coverEcon = '/src/assets/images/cover_ekonomi_digital_1795318475854.jpg';

    const insertBookSql = `
      INSERT INTO books (title, author, publisher, isbn, publish_year, cover_url, category_id, rack_id, stock_total, stock_available)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `;

    const b1 = await tx.insert(insertBookSql, ['Algoritma & Struktur Data Modern', 'Anna L. Chen & David J. Wong', 'Tech Press Nusantara', '978-602-441-101-1', 2024, coverTech, cTek, rA1, 8, 7]);
    const b2 = await tx.insert(insertBookSql, ['Sejarah Indonesia: Narasi Kepulauan', 'Dr. Aryani Wulan', 'Aksara Nusantara', '978-602-441-102-8', 2023, coverHist, cSej, rB1, 6, 5]);
    const b3 = await tx.insert(insertBookSql, ['Mekanika Gelombang & Fisika Modern', 'Dr. Alyssa Chen & Marcus Vance', 'Academic Press', '978-602-441-103-5', 2025, coverPhys, cSains, rA2, 5, 4]);
    const b4 = await tx.insert(insertBookSql, ['Gema Esok: Antologi Sastra Nusantara', 'Eliza Reed & Arthur Morris', 'Balai Pustaka Baru', '978-602-441-104-2', 2022, coverLit, cSastra, rB2, 10, 9]);
    const b5 = await tx.insert(insertBookSql, ['Ekonomi Digital & Kewirausahaan Pelajar', 'Dr. Eliza J. Harper & Marcus L. Chen', 'Pustaka Cendekia', '978-602-441-105-9', 2025, coverEcon, cEkon, rC1, 7, 7]);
    const b6 = await tx.insert(insertBookSql, ['Dasar Pemrograman Web PHP & SQL', 'Budi Santoso, M.Kom', 'Informatika Bandung', '978-602-441-106-6', 2024, coverTech, cTek, rA1, 6, 6]);
    await tx.insert(insertBookSql, ['Biografi Tokoh Perintis Kemerdekaan', 'Prof. Hendra Wijaya', 'Aksara Nusantara', '978-602-441-107-3', 2021, coverHist, cSej, rB1, 4, 4]);
    await tx.insert(insertBookSql, ['Kalkulus & Geometri Analitik SMA', 'Dra. Ratna Kusuma', 'Erlangga Akademik', '978-602-441-108-0', 2023, coverPhys, cSains, rA2, 9, 9]);
    await tx.insert(insertBookSql, ['Kumpulan Cerpen Senja di Sekolah', 'Nadia Kartika', 'Pustaka Sastra', '978-602-441-109-7', 2024, coverLit, cSastra, rB2, 5, 5]);
    await tx.insert(insertBookSql, ['Pengantar Akuntansi & Literasi Keuangan', 'Rizal Firmansyah, S.E.', 'Pustaka Cendekia', '978-602-441-110-3', 2023, coverEcon, cEkon, rC1, 6, 6]);

    const insertMemberSql = `
      INSERT INTO members (member_code, name, email, phone, address, birth_date, gender, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `;
    const m1 = await tx.insert(insertMemberSql, ['LIB-2026-0001', 'Alya Rahmawati', 'X IPA 1', '081234560001', 'Jl. Merdeka No. 14, Bandung', '2009-04-12', 'Perempuan', `${isoDateDaysAgo(5)} 08:30:00`]);
    const m2 = await tx.insert(insertMemberSql, ['LIB-2026-0002', 'Bagas Pratama', 'XI IPA 2', '081234560002', 'Jl. Diponegoro No. 28, Bandung', '2008-09-23', 'Laki-laki', `${isoDateDaysAgo(4)} 09:15:00`]);
    const m3 = await tx.insert(insertMemberSql, ['LIB-2026-0003', 'Citra Lestari', 'X IPS 1', '081234560003', 'Jl. Ahmad Yani No. 5, Bandung', '2009-11-02', 'Perempuan', `${isoDateDaysAgo(2)} 10:10:00`]);
    await tx.insert(insertMemberSql, ['LIB-2026-0004', 'Dimas Saputra', 'XI IPS 1', '081234560004', 'Jl. Asia Afrika No. 41, Bandung', '2008-06-18', 'Laki-laki', `${isoDateDaysAgo(1)} 11:20:00`]);
    const m4Row = await tx.get<{ id: number }>("SELECT id FROM members WHERE member_code = 'LIB-2026-0004'");
    const m4 = Number(m4Row?.id);
    const m5 = await tx.insert(insertMemberSql, ['LIB-2026-0005', 'Eka Putri Maharani', 'X IPA 1', '081234560005', 'Jl. Braga No. 9, Bandung', '2010-01-30', 'Perempuan', `${isoDateDaysAgo(0)} 08:05:00`]);

    const insertLoanSql = `
      INSERT INTO loans (loan_code, member_id, staff_id, loan_date, notes, created_at)
      VALUES (?, ?, NULL, ?, ?, ?)
    `;
    const insertLoanItemSql = `
      INSERT INTO loan_items (loan_id, book_id, duration_days, due_date, returned_at, status, fine_amount, fine_status, fine_paid_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `;

    const l1 = await tx.insert(insertLoanSql, ['PJM-202601-0001', m1, isoDateDaysAgo(2), 'Peminjaman reguler tugas informatika', `${isoDateDaysAgo(2)} 09:00:00`]);
    await tx.run(insertLoanItemSql, [l1, b1, 7, isoDateDaysFromNow(5), null, 'Normal', 0, 'Tidak Ada', null]);
    await tx.run(insertLoanItemSql, [l1, b2, 7, isoDateDaysFromNow(5), null, 'Normal', 0, 'Tidak Ada', null]);

    const l2 = await tx.insert(insertLoanSql, ['PJM-202601-0002', m2, isoDateDaysAgo(10), 'Persiapan olimpiade sains', `${isoDateDaysAgo(10)} 10:30:00`]);
    await tx.run(insertLoanItemSql, [l2, b3, 7, isoDateDaysAgo(3), null, 'Jatuh Tempo', 30000, 'Di Denda', null]);

    const l3 = await tx.insert(insertLoanSql, ['PJM-202601-0003', m3, isoDateDaysAgo(1), 'Referensi lomba karya tulis sastra', `${isoDateDaysAgo(1)} 13:15:00`]);
    await tx.run(insertLoanItemSql, [l3, b4, 7, isoDateDaysFromNow(6), null, 'Normal', 0, 'Tidak Ada', null]);

    const l4 = await tx.insert(insertLoanSql, ['PJM-202601-0004', m4, isoDateDaysAgo(12), 'Tugas kewirausahaan & pemrograman', `${isoDateDaysAgo(12)} 11:00:00`]);
    await tx.run(insertLoanItemSql, [l4, b5, 7, isoDateDaysAgo(5), `${isoDateDaysAgo(6)} 14:20:00`, 'Dikembalikan', 0, 'Tidak Ada', null]);
    await tx.run(insertLoanItemSql, [l4, b6, 7, isoDateDaysAgo(5), `${isoDateDaysAgo(3)} 09:45:00`, 'Dikembalikan', 20000, 'Lunas', `${isoDateDaysAgo(3)} 09:50:00`]);

    const insertVisitSql = `
      INSERT INTO library_visits (visit_code, member_id, visitor_name, visitor_identifier, visitor_type, purpose, notes, visit_date, check_in_at, check_out_at, staff_id)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)
    `;
    await tx.run(insertVisitSql, ['KNJ-2026-0001', m1, 'Alya Rahmawati', 'LIB-2026-0001', 'Anggota', 'Meminjam Buku', 'Mencari referensi algoritma', isoDateDaysAgo(2), `${isoDateDaysAgo(2)} 08:55:00`, null]);
    await tx.run(insertVisitSql, ['KNJ-2026-0002', m3, 'Citra Lestari', 'LIB-2026-0003', 'Anggota', 'Membaca di Tempat', 'Pojok baca sastra', isoDateDaysAgo(1), `${isoDateDaysAgo(1)} 13:05:00`, null]);
    await tx.run(insertVisitSql, ['KNJ-2026-0003', m5, 'Eka Putri Maharani', 'LIB-2026-0005', 'Anggota', 'Belajar / Mengerjakan Tugas', 'Diskusi kelompok IPA', isoDateDaysAgo(0), `${isoDateDaysAgo(0)} 08:20:00`, null]);
    await tx.run(insertVisitSql, ['KNJ-2026-0004', null, 'Ibu Ratna Dewi (Komite Sekolah)', 'Tamu Sekolah', 'Tamu / Non-Anggota', 'Konsultasi Referensi', 'Peninjauan koleksi literasi', isoDateDaysAgo(0), `${isoDateDaysAgo(0)} 09:40:00`, null]);
  });
}

export async function getFinePerDay(): Promise<number> {
  const row = await dbGet<{ value: string }>("SELECT value FROM settings WHERE key = 'fine_per_day'");
  const parsed = Number.parseInt(row?.value ?? '10000', 10);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 10000;
}

export async function getDefaultLoanDays(): Promise<number> {
  const row = await dbGet<{ value: string }>("SELECT value FROM settings WHERE key = 'default_loan_days'");
  const parsed = Number.parseInt(row?.value ?? '7', 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 7;
}

export function calculateDaysLate(dueDateIso: string, referenceDateIso?: string): number {
  const dueStr = dueDateIso.slice(0, 10);
  const refStr = (referenceDateIso || new Date().toISOString()).slice(0, 10);
  const dueMs = Date.parse(`${dueStr}T00:00:00Z`);
  const refMs = Date.parse(`${refStr}T00:00:00Z`);
  if (!Number.isFinite(dueMs) || !Number.isFinite(refMs)) return 0;
  return Math.max(0, Math.floor((refMs - dueMs) / 86_400_000));
}

export async function syncOverdueStatuses(): Promise<void> {
  const todayIso = new Date().toISOString().slice(0, 10);
  const finePerDay = await getFinePerDay();

  const activeItems = await dbAll<{ id: number; due_date: string; status: string; fine_status: string }>(
    'SELECT id, due_date, status, fine_status FROM loan_items WHERE returned_at IS NULL',
  );

  if (activeItems.length === 0) return;

  await dbTransaction(async (tx) => {
    for (const item of activeItems) {
      const daysLate = calculateDaysLate(item.due_date, todayIso);
      if (daysLate > 0) {
        const fineAmount = daysLate * finePerDay;
        const fineStatus = item.fine_status === 'Lunas' ? 'Lunas' : fineAmount > 0 ? 'Di Denda' : 'Tidak Ada';
        await tx.run(
          'UPDATE loan_items SET status = ?, fine_amount = ?, fine_status = ? WHERE id = ?',
          ['Jatuh Tempo', fineAmount, fineStatus, item.id],
        );
      } else if (item.status !== 'Normal') {
        await tx.run(
          'UPDATE loan_items SET status = ?, fine_amount = ?, fine_status = ? WHERE id = ?',
          ['Normal', 0, 'Tidak Ada', item.id],
        );
      }
    }
  });
}

export async function syncPostgresSequences(tx: DbExecutor, tables: string[]): Promise<void> {
  if (tx.dialect !== 'postgres') return;
  for (const table of tables) {
    const maxRow = await tx.get<{ maxId: number | null }>(`SELECT MAX(id) AS "maxId" FROM ${table}`);
    const maxId = Number(maxRow?.maxId ?? 0);
    if (maxId > 0) {
      await tx.get(`SELECT setval(pg_get_serial_sequence('${table}', 'id'), ?, true)`, [maxId]);
    } else {
      await tx.get(`SELECT setval(pg_get_serial_sequence('${table}', 'id'), 1, false)`);
    }
  }
}
