import { dbAll, dbTransaction, nowTimestamp, syncPostgresSequences } from './db.ts';
import { ensureSystemSuperAdminUser } from './auth.ts';

export const DEFAULT_APPS_SCRIPT_URL =
  'https://script.google.com/macros/s/AKfycbywHX0UXCXE_2YQgJY7DHcCASaXAbldjnz6PI6jTCoYOLnKymda7lyI5uFLa4BNuvIc/exec';

export const SYNC_TABLES = [
  'users',
  'settings',
  'categories',
  'racks',
  'books',
  'members',
  'loans',
  'loan_items',
  'email_logs',
  'library_visits',
  'archive_logs',
] as const;

export type SyncTableName = (typeof SYNC_TABLES)[number];

const TABLE_COLUMNS: Record<SyncTableName, string[]> = {
  users: ['id', 'uuid', 'name', 'email', 'password_hash', 'role', 'is_active', 'created_at', 'updated_at'],
  settings: ['key', 'value', 'updated_at'],
  categories: ['id', 'uuid', 'name', 'description', 'created_at', 'updated_at'],
  racks: ['id', 'uuid', 'code', 'name', 'location', 'created_at', 'updated_at'],
  books: [
    'id',
    'uuid',
    'title',
    'author',
    'publisher',
    'isbn',
    'publish_year',
    'cover_url',
    'category_id',
    'rack_id',
    'stock_total',
    'stock_available',
    'created_at',
    'updated_at',
  ],
  members: [
    'id',
    'uuid',
    'member_code',
    'name',
    'email',
    'phone',
    'address',
    'birth_date',
    'gender',
    'created_at',
    'updated_at',
  ],
  loans: ['id', 'uuid', 'loan_code', 'member_id', 'staff_id', 'loan_date', 'notes', 'created_at', 'updated_at'],
  loan_items: [
    'id',
    'uuid',
    'loan_id',
    'book_id',
    'duration_days',
    'due_date',
    'returned_at',
    'status',
    'fine_amount',
    'fine_status',
    'fine_paid_at',
    'created_at',
    'updated_at',
  ],
  email_logs: [
    'id',
    'uuid',
    'member_id',
    'loan_item_id',
    'recipient_email',
    'recipient_name',
    'trigger_type',
    'category',
    'subject',
    'body',
    'status',
    'error_message',
    'sent_by_user_id',
    'sent_at',
    'created_at',
    'updated_at',
  ],
  library_visits: [
    'id',
    'uuid',
    'visit_code',
    'member_id',
    'visitor_name',
    'visitor_identifier',
    'visitor_type',
    'purpose',
    'notes',
    'visit_date',
    'check_in_at',
    'check_out_at',
    'staff_id',
    'created_at',
    'updated_at',
  ],
  archive_logs: ['id', 'uuid', 'source_table', 'record_id', 'summary', 'payload_json', 'archived_at'],
};

const NUMERIC_COLUMNS = new Set([
  'id',
  'is_active',
  'publish_year',
  'category_id',
  'rack_id',
  'stock_total',
  'stock_available',
  'member_id',
  'staff_id',
  'loan_id',
  'book_id',
  'duration_days',
  'fine_amount',
  'loan_item_id',
  'sent_by_user_id',
]);

const NULLABLE_COLUMNS = new Set([
  'staff_id',
  'member_id',
  'loan_item_id',
  'sent_by_user_id',
  'returned_at',
  'fine_paid_at',
  'check_out_at',
]);

interface SyncState {
  connected: boolean;
  spreadsheetName: string | null;
  lastSyncAt: string | null;
  lastSyncDirection: 'push' | 'pull' | 'ping' | null;
  lastError: string | null;
  remoteCounts: Record<string, number>;
  initialSyncDone: boolean;
}

const syncState: SyncState = {
  connected: false,
  spreadsheetName: null,
  lastSyncAt: null,
  lastSyncDirection: null,
  lastError: null,
  remoteCounts: {},
  initialSyncDone: false,
};

let initialSyncPromise: Promise<void> | null = null;
let lastPullAtMs = 0;

const LEGACY_APPS_SCRIPT_URLS = new Set([
  'https://script.google.com/macros/s/AKfycbzOBiGJ-EQrCqzndtuvaj3hVa9I2NSjIlBceUOsh9-ZeSinj2AHsRSxH7WWvs_vMowc/exec',
  'https://script.google.com/macros/s/AKfycbw6WCSUuhVSqcV5167TRQ9OohFt3M8fMdG7ju0u_L7c1a4fZvFDIFAmUt7mpDpOFXV-/exec',
]);

export function getAppsScriptUrl(): string {
  const fromEnv = process.env.GOOGLE_APPS_SCRIPT_URL?.trim();
  if (fromEnv && !LEGACY_APPS_SCRIPT_URLS.has(fromEnv)) {
    return fromEnv;
  }
  return DEFAULT_APPS_SCRIPT_URL;
}

function getAppsScriptToken(): string {
  return process.env.GOOGLE_APPS_SCRIPT_TOKEN?.trim() || '';
}

export function getSyncStatusSnapshot() {
  return {
    configured: Boolean(getAppsScriptUrl()),
    url: getAppsScriptUrl(),
    connected: syncState.connected,
    spreadsheetName: syncState.spreadsheetName,
    lastSyncAt: syncState.lastSyncAt,
    lastSyncDirection: syncState.lastSyncDirection,
    lastError: syncState.lastError,
    remoteCounts: syncState.remoteCounts,
    initialSyncDone: syncState.initialSyncDone,
  };
}

async function fetchJsonWithTimeout(url: string, init: RequestInit, timeoutMs = 25000): Promise<Record<string, unknown>> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      ...init,
      redirect: 'follow',
      signal: controller.signal,
    });
    const text = await res.text();
    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(text) as Record<string, unknown>;
    } catch {
      throw new Error(`Respons Google Apps Script bukan JSON valid (HTTP ${res.status}).`);
    }
    if (!res.ok) {
      throw new Error(typeof parsed.error === 'string' ? parsed.error : `HTTP ${res.status} dari Google Apps Script.`);
    }
    if (parsed.ok === false) {
      throw new Error(typeof parsed.error === 'string' ? parsed.error : 'Google Apps Script mengembalikan error.');
    }
    return parsed;
  } finally {
    clearTimeout(timer);
  }
}

export async function pingAppsScript(): Promise<ReturnType<typeof getSyncStatusSnapshot>> {
  const baseUrl = getAppsScriptUrl();
  const token = getAppsScriptToken();
  const url = new URL(baseUrl);
  url.searchParams.set('action', 'ping');
  if (token) url.searchParams.set('token', token);

  try {
    const data = await fetchJsonWithTimeout(url.toString(), { method: 'GET' }, 15000);
    syncState.connected = true;
    syncState.spreadsheetName = typeof data.spreadsheetName === 'string' ? data.spreadsheetName : syncState.spreadsheetName;
    syncState.remoteCounts =
      data.counts && typeof data.counts === 'object' ? (data.counts as Record<string, number>) : syncState.remoteCounts;
    syncState.lastSyncAt = typeof data.updatedAt === 'string' ? data.updatedAt : new Date().toISOString();
    syncState.lastSyncDirection = 'ping';
    syncState.lastError = null;
    return getSyncStatusSnapshot();
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Gagal menghubungi Google Apps Script.';
    syncState.connected = false;
    syncState.lastError = msg;
    throw new Error(msg);
  }
}

function normalizeRowForLocalDb(table: SyncTableName, raw: Record<string, unknown>): Record<string, unknown> {
  const cols = TABLE_COLUMNS[table];
  const out: Record<string, unknown> = {};
  const now = nowTimestamp();

  for (const col of cols) {
    const v = raw[col];
    if (NUMERIC_COLUMNS.has(col)) {
      if (v === '' || v === null || v === undefined) {
        out[col] = NULLABLE_COLUMNS.has(col) ? null : 0;
      } else {
        const num = Number(v);
        out[col] = Number.isFinite(num) ? Math.trunc(num) : NULLABLE_COLUMNS.has(col) ? null : 0;
      }
      continue;
    }

    if (NULLABLE_COLUMNS.has(col)) {
      out[col] = v === '' || v === null || v === undefined ? null : String(v);
      continue;
    }

    if (col === 'created_at' || col === 'updated_at' || col === 'sent_at' || col === 'check_in_at' || col === 'archived_at') {
      out[col] = v === '' || v === null || v === undefined ? now : String(v);
      continue;
    }

    out[col] = v === null || v === undefined ? '' : String(v);
  }

  return out;
}

export async function pushTablesToAppsScript(
  tableNames?: SyncTableName[],
): Promise<{ updated: Record<string, number>; updatedAt: string }> {
  const targetTables = tableNames && tableNames.length > 0 ? tableNames : [...SYNC_TABLES];
  const tablesPayload: Record<string, Record<string, unknown>[]> = {};

  for (const table of targetTables) {
    const orderBy = table === 'settings' ? 'key ASC' : 'id ASC';
    const rows = await dbAll<Record<string, unknown>>(`SELECT * FROM ${table} ORDER BY ${orderBy}`);
    tablesPayload[table] = rows;
  }

  const token = getAppsScriptToken();
  try {
    const data = await fetchJsonWithTimeout(
      getAppsScriptUrl(),
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'push',
          ...(token ? { token } : {}),
          tables: tablesPayload,
        }),
      },
      30000,
    );

    const updated =
      data.updated && typeof data.updated === 'object' ? (data.updated as Record<string, number>) : {};
    const updatedAt = typeof data.updatedAt === 'string' ? data.updatedAt : new Date().toISOString();

    syncState.connected = true;
    syncState.lastSyncAt = updatedAt;
    syncState.lastSyncDirection = 'push';
    syncState.lastError = null;
    syncState.remoteCounts = { ...syncState.remoteCounts, ...updated };

    return { updated, updatedAt };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Gagal mengirim data ke Google Spreadsheet.';
    syncState.connected = false;
    syncState.lastError = msg;
    throw new Error(msg);
  }
}

export async function pullTablesFromAppsScript(
  tableNames?: SyncTableName[],
): Promise<{ pulled: Record<string, number>; updatedAt: string }> {
  const targetTables = tableNames && tableNames.length > 0 ? tableNames : [...SYNC_TABLES];
  const token = getAppsScriptToken();
  const url = new URL(getAppsScriptUrl());
  url.searchParams.set('action', 'pull');
  url.searchParams.set('tables', targetTables.join(','));
  if (token) url.searchParams.set('token', token);

  let data: Record<string, unknown>;
  try {
    data = await fetchJsonWithTimeout(url.toString(), { method: 'GET' }, 30000);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Gagal menarik data dari Google Spreadsheet.';
    syncState.connected = false;
    syncState.lastError = msg;
    throw new Error(msg);
  }

  const remoteTables = (data.tables && typeof data.tables === 'object'
    ? data.tables
    : {}) as Record<string, unknown>;

  const tableSet = new Set<SyncTableName>(targetTables.filter((t) => Array.isArray(remoteTables[t])));
  const orderedInsert = SYNC_TABLES.filter((t) => tableSet.has(t));
  const orderedDelete = [...orderedInsert].reverse();

  const pulledCounts: Record<string, number> = {};

  await dbTransaction(async (tx) => {
    for (const table of orderedDelete) {
      await tx.run(`DELETE FROM ${table}`);
    }

    const userIds = new Set<number>();
    const memberIds = new Set<number>();
    const loanItemIds = new Set<number>();

    if (!tableSet.has('users')) {
      for (const r of await tx.all<{ id: number }>('SELECT id FROM users')) userIds.add(Number(r.id));
    }
    if (!tableSet.has('members')) {
      for (const r of await tx.all<{ id: number }>('SELECT id FROM members')) memberIds.add(Number(r.id));
    }
    if (!tableSet.has('loan_items')) {
      for (const r of await tx.all<{ id: number }>('SELECT id FROM loan_items')) loanItemIds.add(Number(r.id));
    }

    for (const table of orderedInsert) {
      const rawRows = remoteTables[table] as Record<string, unknown>[];
      const cols = TABLE_COLUMNS[table];
      const placeholders = cols.map(() => '?').join(', ');
      const sql = `INSERT INTO ${table} (${cols.join(', ')}) VALUES (${placeholders})`;

      let count = 0;
      for (const rawRow of rawRows) {
        if (!rawRow || typeof rawRow !== 'object') continue;
        const row = normalizeRowForLocalDb(table, rawRow);

        if (table === 'loans' && row.staff_id !== null && !userIds.has(Number(row.staff_id))) {
          row.staff_id = null;
        }
        if (table === 'library_visits') {
          if (row.staff_id !== null && !userIds.has(Number(row.staff_id))) row.staff_id = null;
          if (row.member_id !== null && !memberIds.has(Number(row.member_id))) row.member_id = null;
        }
        if (table === 'email_logs') {
          if (row.member_id !== null && !memberIds.has(Number(row.member_id))) row.member_id = null;
          if (row.loan_item_id !== null && !loanItemIds.has(Number(row.loan_item_id))) row.loan_item_id = null;
          if (row.sent_by_user_id !== null && !userIds.has(Number(row.sent_by_user_id))) row.sent_by_user_id = null;
        }

        const values = cols.map((c) => row[c]);
        await tx.run(sql, values);
        count += 1;

        if (table === 'users' && typeof row.id === 'number') userIds.add(row.id);
        if (table === 'members' && typeof row.id === 'number') memberIds.add(row.id);
        if (table === 'loan_items' && typeof row.id === 'number') loanItemIds.add(row.id);
      }

      pulledCounts[table] = count;
    }

    const seqTables = orderedInsert.filter((t) => t !== 'settings');
    await syncPostgresSequences(tx, seqTables);
  });

  // Always guarantee system Super Admin account exists locally after pull
  await ensureSystemSuperAdminUser();

  const updatedAt = typeof data.updatedAt === 'string' ? data.updatedAt : new Date().toISOString();
  syncState.connected = true;
  syncState.lastSyncAt = updatedAt;
  syncState.lastSyncDirection = 'pull';
  syncState.lastError = null;
  syncState.remoteCounts = { ...syncState.remoteCounts, ...pulledCounts };
  lastPullAtMs = Date.now();

  return { pulled: pulledCounts, updatedAt };
}

export async function runInitialSheetsSync(): Promise<void> {
  try {
    const status = await pingAppsScript();
    const totalRemoteRows = Object.values(status.remoteCounts || {}).reduce((sum, n) => sum + Number(n || 0), 0);

    if (totalRemoteRows > 0) {
      await pullTablesFromAppsScript();
    } else {
      await ensureSystemSuperAdminUser();
      await pushTablesToAppsScript();
    }
    syncState.initialSyncDone = true;
  } catch (err) {
    console.warn('[SheetsSync] Initial sync skipped:', err instanceof Error ? err.message : err);
  }
}

export function triggerInitialSheetsSync(): void {
  if (!initialSyncPromise) {
    initialSyncPromise = runInitialSheetsSync().finally(() => {
      if (!syncState.initialSyncDone) {
        initialSyncPromise = null;
      }
    });
  }
}

export async function ensureInitialSheetsSyncReady(): Promise<void> {
  if (syncState.initialSyncDone) {
    // On serverless (Vercel), refresh from Spreadsheet if local cache is stale (> 60s)
    if (process.env.VERCEL && Date.now() - lastPullAtMs > 60_000) {
      try {
        await pullTablesFromAppsScript();
      } catch (err) {
        console.warn('[SheetsSync] Periodic refresh failed:', err instanceof Error ? err.message : err);
      }
    }
    return;
  }
  if (!initialSyncPromise) {
    initialSyncPromise = runInitialSheetsSync().finally(() => {
      if (!syncState.initialSyncDone) {
        initialSyncPromise = null;
      }
    });
  }
  await initialSyncPromise;
}

export function resolveAffectedTablesForRequest(method: string, routePath: string): SyncTableName[] {
  const m = method.toUpperCase();
  if (m === 'GET' || m === 'HEAD' || m === 'OPTIONS') return [];

  const p = routePath.toLowerCase();
  if (p.startsWith('/sheets')) return [];
  if (p === '/auth/login' || p === '/auth/logout') return [];
  if (p === '/auth/claim-super-admin' || p.startsWith('/accounts')) return ['users'];
  if (p.startsWith('/public/visits') || p.startsWith('/visits')) return ['library_visits'];
  if (p.startsWith('/categories')) return ['categories'];
  if (p.startsWith('/racks')) return ['racks'];
  if (p.startsWith('/books/import-excel')) return ['books', 'categories', 'racks'];
  if (p.startsWith('/books')) return ['books'];
  if (p.startsWith('/members')) return ['members'];
  if (p.startsWith('/loans')) return ['loans', 'loan_items', 'books'];
  if (p.startsWith('/fines')) return ['loan_items', 'email_logs'];
  if (p.startsWith('/notifications')) return ['email_logs'];
  if (p.startsWith('/settings')) return ['settings', 'loan_items'];
  if (p.startsWith('/backup/import-json') || p.startsWith('/admin/reset-data')) return [...SYNC_TABLES];

  return [];
}

let periodicTimer: NodeJS.Timeout | null = null;
export function startPeriodicSheetsSync(intervalMs = 120_000): void {
  if (periodicTimer || process.env.VERCEL) return;
  periodicTimer = setInterval(() => {
    if (!syncState.initialSyncDone) {
      triggerInitialSheetsSync();
    }
  }, intervalMs);
  periodicTimer.unref?.();
}
