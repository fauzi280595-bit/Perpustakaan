import { dbAll, dbGet, dbRun, dbTransaction, nowTimestamp } from './db.ts';

export const SYNC_TABLES = [
  'users',
  'settings',
  'categories',
  'racks',
  'books',
  'members',
  'loans',
  'loan_items',
  'library_visits',
  'email_logs',
] as const;

export type SyncTableName = (typeof SYNC_TABLES)[number];

export const EMBEDDED_APPS_SCRIPT_URL =
  'https://script.google.com/macros/s/AKfycbyC65t8Gu_QdCn7TOXf_ELAasYDKLwoCcM4XNEkdnj3XuGU1yt0pQ4RNbeCajY95ljyOQ/exec';

const SETTING_KEYS = {
  url: 'apps_script_url',
  token: 'apps_script_token',
  envDisabled: 'apps_script_env_disabled',
  spreadsheetId: 'apps_script_spreadsheet_id',
  spreadsheetTitle: 'apps_script_spreadsheet_title',
  lastSyncedAt: 'apps_script_last_synced_at',
  lastError: 'apps_script_last_error',
} as const;

const INTERNAL_SETTING_PREFIX = 'apps_script_';
const ALLOWED_HOSTS = new Set(['script.google.com', 'script.googleusercontent.com']);
const REQUEST_TIMEOUT_MS = 45_000;

export interface AppsScriptStatusInfo {
  connected: boolean;
  appsScriptUrl: string | null;
  envAppsScriptUrlSet: boolean;
  hasToken: boolean;
  spreadsheetId: string | null;
  spreadsheetTitle: string | null;
  lastSyncedAt: string | null;
  lastError: string | null;
}

interface AppsScriptJsonResponse {
  ok?: boolean;
  error?: string;
  spreadsheetId?: string;
  spreadsheetTitle?: string;
  syncedAt?: string;
  counts?: Record<string, number>;
  data?: Record<string, Array<Record<string, unknown>>>;
}

async function getSettingValue(key: string): Promise<string | null> {
  const row = await dbGet<{ value: string }>('SELECT value FROM settings WHERE key = ?', [key]);
  return row ? String(row.value) : null;
}

async function setSettingValue(key: string, value: string): Promise<void> {
  const ts = nowTimestamp();
  await dbRun(
    `INSERT INTO settings (key, value, updated_at)
     VALUES (?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    [key, value, ts],
  );
}

async function deleteSettingValue(key: string): Promise<void> {
  await dbRun('DELETE FROM settings WHERE key = ?', [key]);
}

export function validateAppsScriptUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    throw new Error('URL Web App Google Apps Script wajib diisi.');
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('Format URL Google Apps Script tidak valid.');
  }
  if (parsed.protocol !== 'https:') {
    throw new Error('URL Google Apps Script harus menggunakan HTTPS.');
  }
  if (parsed.hostname !== 'script.google.com') {
    throw new Error('URL harus berasal dari domain script.google.com.');
  }
  if (!parsed.pathname.includes('/macros/s/') || !parsed.pathname.endsWith('/exec')) {
    throw new Error('URL Web App Google Apps Script harus mengandung /macros/s/ dan berakhiran /exec.');
  }
  return parsed.origin + parsed.pathname;
}

function assertAllowedRedirectUrl(urlString: string): string {
  let parsed: URL;
  try {
    parsed = new URL(urlString);
  } catch {
    throw new Error('URL pengalihan dari Google Apps Script tidak valid.');
  }
  if (parsed.protocol !== 'https:' || !ALLOWED_HOSTS.has(parsed.hostname)) {
    throw new Error('Tujuan pengalihan tidak diizinkan (bukan domain Google Apps Script).');
  }
  return parsed.toString();
}

async function fetchAppsScriptJsonOnce(
  url: string,
  options: { method: 'GET' } | { method: 'POST'; body: Record<string, unknown> },
): Promise<AppsScriptJsonResponse> {
  let currentUrl = assertAllowedRedirectUrl(url);
  let method: 'GET' | 'POST' = options.method;
  let bodyStr = options.method === 'POST' ? JSON.stringify(options.body) : undefined;

  for (let hop = 0; hop < 4; hop += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
      const res = await fetch(currentUrl, {
        method,
        headers:
          method === 'POST'
            ? { 'Content-Type': 'text/plain;charset=utf-8', Accept: 'application/json' }
            : { Accept: 'application/json' },
        body: method === 'POST' ? bodyStr : undefined,
        redirect: 'manual',
        signal: controller.signal,
      });

      if (res.status >= 300 && res.status < 400) {
        const location = res.headers.get('location');
        if (!location) {
          throw new Error(`Pengalihan HTTP ${res.status} tanpa alamat tujuan.`);
        }
        currentUrl = assertAllowedRedirectUrl(new URL(location, currentUrl).toString());
        method = 'GET';
        bodyStr = undefined;
        continue;
      }

      const rawText = await res.text();
      if (!res.ok) {
        throw new Error(`Google Apps Script mengembalikan HTTP ${res.status}.`);
      }

      let parsed: AppsScriptJsonResponse;
      try {
        parsed = JSON.parse(rawText) as AppsScriptJsonResponse;
      } catch {
        throw new Error(
          'Respon dari URL Web App bukan JSON valid. Pastikan Deployment disetel "Who has access: Anyone" dan gunakan kode Code.gs terbaru.',
        );
      }

      if (parsed.ok === false) {
        throw new Error(parsed.error || 'Google Apps Script melaporkan kesalahan.');
      }

      return parsed;
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        throw new Error('Koneksi ke Google Apps Script melebihi batas waktu (45 detik).');
      }
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }

  throw new Error('Terlalu banyak pengalihan dari Google Apps Script.');
}

async function fetchAppsScriptJson(
  url: string,
  options: { method: 'GET' } | { method: 'POST'; body: Record<string, unknown> },
): Promise<AppsScriptJsonResponse> {
  let lastError: unknown;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      return await fetchAppsScriptJsonOnce(url, options);
    } catch (err) {
      lastError = err;
      const msg = err instanceof Error ? err.message : '';
      const isFatal =
        msg.includes('Token API tidak valid') ||
        msg.includes('bukan JSON valid') ||
        msg.includes('tidak diizinkan');
      if (attempt === 0 && !isFatal) {
        await new Promise((resolve) => setTimeout(resolve, 900));
        continue;
      }
      throw err;
    }
  }
  throw lastError;
}

async function getActiveConnection(): Promise<{ url: string; token: string; envUrlSet: boolean } | null> {
  const storedUrl = await getSettingValue(SETTING_KEYS.url);
  const storedToken = (await getSettingValue(SETTING_KEYS.token)) || '';
  if (storedUrl) {
    try {
      return { url: validateAppsScriptUrl(storedUrl), token: storedToken, envUrlSet: false };
    } catch {
      // Fallback to env or embedded URL
    }
  }

  const envDisabled = (await getSettingValue(SETTING_KEYS.envDisabled)) === '1';
  const envUrl = !envDisabled ? process.env.GOOGLE_APPS_SCRIPT_URL?.trim() || '' : '';
  const envToken = process.env.GOOGLE_APPS_SCRIPT_TOKEN?.trim() || storedToken || '';

  if (envUrl) {
    try {
      return { url: validateAppsScriptUrl(envUrl), token: envToken, envUrlSet: true };
    } catch {
      // Fallback to embedded URL
    }
  }

  try {
    return { url: validateAppsScriptUrl(EMBEDDED_APPS_SCRIPT_URL), token: envToken, envUrlSet: false };
  } catch {
    return null;
  }
}

export async function getAppsScriptStatus(): Promise<AppsScriptStatusInfo> {
  const active = await getActiveConnection();
  const [spreadsheetId, spreadsheetTitle, lastSyncedAt, lastError] = await Promise.all([
    getSettingValue(SETTING_KEYS.spreadsheetId),
    getSettingValue(SETTING_KEYS.spreadsheetTitle),
    getSettingValue(SETTING_KEYS.lastSyncedAt),
    getSettingValue(SETTING_KEYS.lastError),
  ]);

  return {
    connected: Boolean(active),
    appsScriptUrl: active ? active.url : null,
    envAppsScriptUrlSet: Boolean(active?.envUrlSet),
    hasToken: Boolean(active?.token),
    spreadsheetId,
    spreadsheetTitle,
    lastSyncedAt,
    lastError,
  };
}

async function buildTablesPayload(): Promise<Record<SyncTableName, Array<Record<string, unknown>>>> {
  const [users, settings, categories, racks, books, members, loans, loan_items, library_visits, email_logs] =
    await Promise.all([
      dbAll<Record<string, unknown>>(
        'SELECT id, uuid, name, email, password_hash, role, is_active, created_at, updated_at FROM users ORDER BY id ASC',
      ),
      dbAll<Record<string, unknown>>('SELECT key, value, updated_at FROM settings WHERE key NOT LIKE ? ORDER BY key ASC', [
        `${INTERNAL_SETTING_PREFIX}%`,
      ]),
      dbAll<Record<string, unknown>>('SELECT * FROM categories ORDER BY id ASC'),
      dbAll<Record<string, unknown>>('SELECT * FROM racks ORDER BY id ASC'),
      dbAll<Record<string, unknown>>('SELECT * FROM books ORDER BY id ASC'),
      dbAll<Record<string, unknown>>('SELECT * FROM members ORDER BY id ASC'),
      dbAll<Record<string, unknown>>('SELECT * FROM loans ORDER BY id ASC'),
      dbAll<Record<string, unknown>>('SELECT * FROM loan_items ORDER BY id ASC'),
      dbAll<Record<string, unknown>>('SELECT * FROM library_visits ORDER BY id ASC'),
      dbAll<Record<string, unknown>>('SELECT * FROM email_logs ORDER BY id ASC'),
    ]);

  return {
    users,
    settings,
    categories,
    racks,
    books,
    members,
    loans,
    loan_items,
    library_visits,
    email_logs,
  };
}

function asStr(val: unknown, fallback = ''): string {
  if (val === null || val === undefined) return fallback;
  return String(val);
}

function asNullableStr(val: unknown): string | null {
  if (val === null || val === undefined || String(val).trim() === '') return null;
  return String(val);
}

function asNum(val: unknown, fallback = 0): number {
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
}

function asNullableNum(val: unknown): number | null {
  if (val === null || val === undefined || String(val).trim() === '') return null;
  const n = Number(val);
  return Number.isFinite(n) ? n : null;
}

let syncChain: Promise<unknown> = Promise.resolve();
let activeSyncOperations = 0;

function withSyncLock<T>(fn: () => Promise<T>): Promise<T> {
  activeSyncOperations += 1;
  const run = syncChain.then(fn, fn);
  syncChain = run.catch(() => undefined).finally(() => {
    activeSyncOperations = Math.max(0, activeSyncOperations - 1);
  });
  return run;
}

async function pushAllToAppsScriptUnlocked(
  override?: { url: string; token: string },
): Promise<{ counts: Record<string, number>; spreadsheetId: string | null; spreadsheetTitle: string | null }> {
  const conn = override ?? (await getActiveConnection());
  if (!conn) {
    throw new Error('Google Apps Script belum terhubung.');
  }

  const tables = await buildTablesPayload();
  const payload: Record<string, unknown> = {
    action: 'replace_all',
    tables,
  };
  if (conn.token) {
    payload.token = conn.token;
  }

  const response = await fetchAppsScriptJson(conn.url, { method: 'POST', body: payload });
  const nowIso = new Date().toISOString();

  await Promise.all([
    setSettingValue(SETTING_KEYS.lastSyncedAt, nowIso),
    setSettingValue(SETTING_KEYS.lastError, ''),
    response.spreadsheetId ? setSettingValue(SETTING_KEYS.spreadsheetId, response.spreadsheetId) : Promise.resolve(),
    response.spreadsheetTitle
      ? setSettingValue(SETTING_KEYS.spreadsheetTitle, response.spreadsheetTitle)
      : Promise.resolve(),
  ]);

  return {
    counts: response.counts || {},
    spreadsheetId: response.spreadsheetId || null,
    spreadsheetTitle: response.spreadsheetTitle || null,
  };
}

export function pushAllToAppsScript(
  override?: { url: string; token: string },
): Promise<{ counts: Record<string, number>; spreadsheetId: string | null; spreadsheetTitle: string | null }> {
  return withSyncLock(() => pushAllToAppsScriptUnlocked(override));
}

export function pushTablesToAppsScript(
  tableNames: SyncTableName[],
): Promise<{ connected: boolean; synced: boolean; error?: string }> {
  return withSyncLock(async () => {
    const conn = await getActiveConnection();
    if (!conn) {
      return { connected: false, synced: false };
    }

    try {
      const allTables = await buildTablesPayload();
      const tables: Record<string, Array<Record<string, unknown>>> = {};
      for (const name of tableNames) {
        tables[name] = allTables[name];
      }

      const payload: Record<string, unknown> = {
        action: 'sync_tables',
        tables,
      };
      if (conn.token) {
        payload.token = conn.token;
      }

      const response = await fetchAppsScriptJson(conn.url, { method: 'POST', body: payload });
      const nowIso = new Date().toISOString();

      await Promise.all([
        setSettingValue(SETTING_KEYS.lastSyncedAt, nowIso),
        setSettingValue(SETTING_KEYS.lastError, ''),
        response.spreadsheetId ? setSettingValue(SETTING_KEYS.spreadsheetId, response.spreadsheetId) : Promise.resolve(),
        response.spreadsheetTitle
          ? setSettingValue(SETTING_KEYS.spreadsheetTitle, response.spreadsheetTitle)
          : Promise.resolve(),
      ]);

      return { connected: true, synced: true };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal menyinkronkan data ke Google Sheets.';
      await setSettingValue(SETTING_KEYS.lastError, msg).catch(() => undefined);
      return { connected: true, synced: false, error: msg };
    }
  });
}

async function pullFromAppsScriptUnlocked(
  override?: { url: string; token: string },
): Promise<{ counts: Record<string, number>; spreadsheetId: string | null; spreadsheetTitle: string | null }> {
  const conn = override ?? (await getActiveConnection());
  if (!conn) {
    throw new Error('Google Apps Script belum terhubung.');
  }

  const reqUrl = new URL(conn.url);
  reqUrl.searchParams.set('action', 'all');
  if (conn.token) {
    reqUrl.searchParams.set('token', conn.token);
  }

  const response = await fetchAppsScriptJson(reqUrl.toString(), { method: 'GET' });
  const data = response.data;
  if (!data || typeof data !== 'object') {
    throw new Error('Data tabel tidak ditemukan dalam respon Google Apps Script (?action=all).');
  }

  const counts: Record<string, number> = {};
  const ts = nowTimestamp();

  await dbTransaction(async (tx) => {
    const incomingUsers = Array.isArray(data.users) ? data.users : [];
    let usersApplied = 0;
    for (const r of incomingUsers) {
      const email = asStr(r.email).trim().toLowerCase();
      if (!email) continue;
      const role = asStr(r.role) === 'super_admin' ? 'super_admin' : 'admin';
      const isActive = asNum(r.is_active, 1) === 0 ? 0 : 1;
      const passwordHash = asStr(r.password_hash).trim();
      const existingByEmail = await tx.get<{ id: number; password_hash: string }>(
        'SELECT id, password_hash FROM users WHERE LOWER(email) = ?',
        [email],
      );

      if (existingByEmail) {
        await tx.run(
          `UPDATE users
           SET uuid = ?, name = ?, password_hash = ?, role = ?, is_active = ?, updated_at = ?
           WHERE id = ?`,
          [
            asStr(r.uuid),
            asStr(r.name, email),
            passwordHash || existingByEmail.password_hash,
            role,
            isActive,
            asStr(r.updated_at, ts),
            existingByEmail.id,
          ],
        );
        usersApplied += 1;
      } else if (passwordHash) {
        const rawId = asNum(r.id, 0);
        if (rawId > 0) {
          const idTaken = await tx.get<{ id: number }>('SELECT id FROM users WHERE id = ?', [rawId]);
          if (!idTaken) {
            await tx.run(
              `INSERT INTO users (id, uuid, name, email, password_hash, role, is_active, created_at, updated_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
              [
                rawId,
                asStr(r.uuid),
                asStr(r.name, email),
                email,
                passwordHash,
                role,
                isActive,
                asStr(r.created_at, ts),
                asStr(r.updated_at, ts),
              ],
            );
            usersApplied += 1;
            continue;
          }
        }
        await tx.run(
          `INSERT INTO users (uuid, name, email, password_hash, role, is_active, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            asStr(r.uuid),
            asStr(r.name, email),
            email,
            passwordHash,
            role,
            isActive,
            asStr(r.created_at, ts),
            asStr(r.updated_at, ts),
          ],
        );
        usersApplied += 1;
      }
    }
    if (incomingUsers.length > 0) {
      counts.users = usersApplied;
    }

    const existingUserRows = await tx.all<{ id: number }>('SELECT id FROM users');
    const validUserIds = new Set(existingUserRows.map((u) => Number(u.id)));

    if (Array.isArray(data.categories)) {
      await tx.run('DELETE FROM loan_items');
      await tx.run('DELETE FROM loans');
      await tx.run('DELETE FROM library_visits');
      await tx.run('DELETE FROM email_logs');
      await tx.run('DELETE FROM books');
      await tx.run('DELETE FROM members');
      await tx.run('DELETE FROM racks');
      await tx.run('DELETE FROM categories');
    }

    const categories = Array.isArray(data.categories) ? data.categories : [];
    for (const r of categories) {
      await tx.run(
        `INSERT INTO categories (id, uuid, name, description, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [asNum(r.id), asStr(r.uuid), asStr(r.name), asStr(r.description), asStr(r.created_at, ts), asStr(r.updated_at, ts)],
      );
    }
    counts.categories = categories.length;

    const racks = Array.isArray(data.racks) ? data.racks : [];
    for (const r of racks) {
      await tx.run(
        `INSERT INTO racks (id, uuid, code, name, location, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [
          asNum(r.id),
          asStr(r.uuid),
          asStr(r.code),
          asStr(r.name),
          asStr(r.location),
          asStr(r.created_at, ts),
          asStr(r.updated_at, ts),
        ],
      );
    }
    counts.racks = racks.length;

    const books = Array.isArray(data.books) ? data.books : [];
    for (const r of books) {
      await tx.run(
        `INSERT INTO books (
           id, uuid, title, author, publisher, isbn, publish_year, cover_url,
           category_id, rack_id, stock_total, stock_available, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          asNum(r.id),
          asStr(r.uuid),
          asStr(r.title),
          asStr(r.author),
          asStr(r.publisher),
          asStr(r.isbn),
          asNum(r.publish_year, new Date().getFullYear()),
          asStr(r.cover_url),
          asNum(r.category_id),
          asNum(r.rack_id),
          Math.max(0, asNum(r.stock_total)),
          Math.max(0, asNum(r.stock_available)),
          asStr(r.created_at, ts),
          asStr(r.updated_at, ts),
        ],
      );
    }
    counts.books = books.length;

    const members = Array.isArray(data.members) ? data.members : [];
    for (const r of members) {
      const gender = asStr(r.gender) === 'Perempuan' ? 'Perempuan' : 'Laki-laki';
      await tx.run(
        `INSERT INTO members (
           id, uuid, member_code, name, email, phone, address, birth_date, gender, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          asNum(r.id),
          asStr(r.uuid),
          asStr(r.member_code),
          asStr(r.name),
          asStr(r.email),
          asStr(r.phone),
          asStr(r.address),
          asStr(r.birth_date),
          gender,
          asStr(r.created_at, ts),
          asStr(r.updated_at, ts),
        ],
      );
    }
    counts.members = members.length;

    const loans = Array.isArray(data.loans) ? data.loans : [];
    for (const r of loans) {
      const staffIdRaw = asNullableNum(r.staff_id);
      const staffId = staffIdRaw !== null && validUserIds.has(staffIdRaw) ? staffIdRaw : null;
      await tx.run(
        `INSERT INTO loans (id, uuid, loan_code, member_id, staff_id, loan_date, notes, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          asNum(r.id),
          asStr(r.uuid),
          asStr(r.loan_code),
          asNum(r.member_id),
          staffId,
          asStr(r.loan_date),
          asStr(r.notes),
          asStr(r.created_at, ts),
          asStr(r.updated_at, ts),
        ],
      );
    }
    counts.loans = loans.length;

    const loanItems = Array.isArray(data.loan_items) ? data.loan_items : [];
    for (const r of loanItems) {
      const rawStatus = asStr(r.status);
      const status =
        rawStatus === 'Jatuh Tempo' || rawStatus === 'Dikembalikan' ? rawStatus : 'Normal';
      const rawFineStatus = asStr(r.fine_status);
      const fineStatus =
        rawFineStatus === 'Di Denda' || rawFineStatus === 'Lunas' ? rawFineStatus : 'Tidak Ada';
      await tx.run(
        `INSERT INTO loan_items (
           id, uuid, loan_id, book_id, duration_days, due_date, returned_at,
           status, fine_amount, fine_status, fine_paid_at, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          asNum(r.id),
          asStr(r.uuid),
          asNum(r.loan_id),
          asNum(r.book_id),
          Math.max(1, asNum(r.duration_days, 7)),
          asStr(r.due_date),
          asNullableStr(r.returned_at),
          status,
          Math.max(0, asNum(r.fine_amount)),
          fineStatus,
          asNullableStr(r.fine_paid_at),
          asStr(r.created_at, ts),
          asStr(r.updated_at, ts),
        ],
      );
    }
    counts.loan_items = loanItems.length;

    const visits = Array.isArray(data.library_visits) ? data.library_visits : [];
    const validMemberIds = new Set(members.map((m) => asNum(m.id)));
    const validPurposes = new Set([
      'Membaca di Tempat',
      'Meminjam Buku',
      'Mengembalikan Buku',
      'Belajar / Mengerjakan Tugas',
      'Akses Komputer / Internet',
      'Konsultasi Referensi',
      'Lainnya',
    ]);
    for (const r of visits) {
      const mIdRaw = asNullableNum(r.member_id);
      const mId = mIdRaw !== null && validMemberIds.has(mIdRaw) ? mIdRaw : null;
      const sIdRaw = asNullableNum(r.staff_id);
      const sId = sIdRaw !== null && validUserIds.has(sIdRaw) ? sIdRaw : null;
      const purposeRaw = asStr(r.purpose);
      const purpose = validPurposes.has(purposeRaw) ? purposeRaw : 'Lainnya';
      const vType = asStr(r.visitor_type) === 'Anggota' ? 'Anggota' : 'Tamu / Non-Anggota';
      await tx.run(
        `INSERT INTO library_visits (
           id, uuid, visit_code, member_id, visitor_name, visitor_identifier, visitor_type,
           purpose, notes, visit_date, check_in_at, check_out_at, staff_id, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          asNum(r.id),
          asStr(r.uuid),
          asStr(r.visit_code),
          mId,
          asStr(r.visitor_name),
          asStr(r.visitor_identifier),
          vType,
          purpose,
          asStr(r.notes),
          asStr(r.visit_date),
          asStr(r.check_in_at, ts),
          asNullableStr(r.check_out_at),
          sId,
          asStr(r.created_at, ts),
          asStr(r.updated_at, ts),
        ],
      );
    }
    counts.library_visits = visits.length;

    const emailLogs = Array.isArray(data.email_logs) ? data.email_logs : [];
    const validLoanItemIds = new Set(loanItems.map((li) => asNum(li.id)));
    for (const r of emailLogs) {
      const mIdRaw = asNullableNum(r.member_id);
      const mId = mIdRaw !== null && validMemberIds.has(mIdRaw) ? mIdRaw : null;
      const liIdRaw = asNullableNum(r.loan_item_id);
      const liId = liIdRaw !== null && validLoanItemIds.has(liIdRaw) ? liIdRaw : null;
      const sIdRaw = asNullableNum(r.sent_by_user_id);
      const sId = sIdRaw !== null && validUserIds.has(sIdRaw) ? sIdRaw : null;
      const trigger = asStr(r.trigger_type) === 'Manual' ? 'Manual' : 'Otomatis';
      const statusRaw = asStr(r.status);
      const status = statusRaw === 'Terkirim' || statusRaw === 'Gagal' ? statusRaw : 'Simulasi';
      await tx.run(
        `INSERT INTO email_logs (
           id, uuid, member_id, loan_item_id, recipient_email, recipient_name,
           trigger_type, category, subject, body, status, error_message,
           sent_by_user_id, sent_at, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          asNum(r.id),
          asStr(r.uuid),
          mId,
          liId,
          asStr(r.recipient_email),
          asStr(r.recipient_name),
          trigger,
          asStr(r.category),
          asStr(r.subject),
          asStr(r.body),
          status,
          asStr(r.error_message),
          sId,
          asStr(r.sent_at, ts),
          asStr(r.created_at, ts),
          asStr(r.updated_at, ts),
        ],
      );
    }
    counts.email_logs = emailLogs.length;

    const settingsRows = Array.isArray(data.settings) ? data.settings : [];
    let settingsApplied = 0;
    for (const r of settingsRows) {
      const key = asStr(r.key).trim();
      if (!key || key.startsWith(INTERNAL_SETTING_PREFIX)) continue;
      await tx.run(
        `INSERT INTO settings (key, value, updated_at)
         VALUES (?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
        [key, asStr(r.value), asStr(r.updated_at, ts)],
      );
      settingsApplied += 1;
    }
    counts.settings = settingsApplied;
  });

  const nowIso = new Date().toISOString();
  await Promise.all([
    setSettingValue(SETTING_KEYS.lastSyncedAt, nowIso),
    setSettingValue(SETTING_KEYS.lastError, ''),
    response.spreadsheetId ? setSettingValue(SETTING_KEYS.spreadsheetId, response.spreadsheetId) : Promise.resolve(),
    response.spreadsheetTitle
      ? setSettingValue(SETTING_KEYS.spreadsheetTitle, response.spreadsheetTitle)
      : Promise.resolve(),
  ]);

  return {
    counts,
    spreadsheetId: response.spreadsheetId || null,
    spreadsheetTitle: response.spreadsheetTitle || null,
  };
}

export function pullFromAppsScript(
  override?: { url: string; token: string },
): Promise<{ counts: Record<string, number>; spreadsheetId: string | null; spreadsheetTitle: string | null }> {
  return withSyncLock(() => pullFromAppsScriptUnlocked(override));
}

export async function connectAppsScript(
  rawUrl: string,
  rawToken: string,
  pushNow: boolean,
): Promise<{
  status: AppsScriptStatusInfo;
  counts: Record<string, number>;
  message: string;
}> {
  const url = validateAppsScriptUrl(rawUrl);
  const token = rawToken.trim();

  let syncResult: { counts: Record<string, number>; spreadsheetId: string | null; spreadsheetTitle: string | null };
  if (pushNow) {
    syncResult = await pushAllToAppsScript({ url, token });
  } else {
    const pingUrl = new URL(url);
    pingUrl.searchParams.set('action', 'ping');
    if (token) pingUrl.searchParams.set('token', token);
    const ping = await fetchAppsScriptJson(pingUrl.toString(), { method: 'GET' });
    const existingCount = Object.values(ping.counts || {}).reduce((acc, n) => acc + Number(n || 0), 0);

    if (existingCount === 0) {
      syncResult = await pushAllToAppsScript({ url, token });
    } else {
      syncResult = await pullFromAppsScript({ url, token });
    }
  }

  await Promise.all([
    setSettingValue(SETTING_KEYS.url, url),
    setSettingValue(SETTING_KEYS.token, token),
    deleteSettingValue(SETTING_KEYS.envDisabled),
    setSettingValue(SETTING_KEYS.lastError, ''),
    syncResult.spreadsheetId
      ? setSettingValue(SETTING_KEYS.spreadsheetId, syncResult.spreadsheetId)
      : Promise.resolve(),
    syncResult.spreadsheetTitle
      ? setSettingValue(SETTING_KEYS.spreadsheetTitle, syncResult.spreadsheetTitle)
      : Promise.resolve(),
  ]);

  const status = await getAppsScriptStatus();
  const label = pushNow ? 'dikirim ke' : 'disinkronkan dengan';
  return {
    status,
    counts: syncResult.counts,
    message: `Berhasil terhubung dan data telah ${label} Google Sheets${syncResult.spreadsheetTitle ? ` (${syncResult.spreadsheetTitle})` : ''}.`,
  };
}

export async function disconnectAppsScript(): Promise<void> {
  await Promise.all([
    setSettingValue(SETTING_KEYS.url, EMBEDDED_APPS_SCRIPT_URL),
    deleteSettingValue(SETTING_KEYS.token),
    deleteSettingValue(SETTING_KEYS.envDisabled),
    setSettingValue(SETTING_KEYS.lastError, ''),
  ]);
}

let initialSyncPromise: Promise<void> | null = null;
let initialSyncSucceeded = false;
let lastSuccessfulPullMs = 0;
let periodicTimer: ReturnType<typeof setInterval> | null = null;
const SERVERLESS_REFRESH_INTERVAL_MS = 30_000;

async function performStartupPullOrSeed(): Promise<void> {
  await withSyncLock(async () => {
    const conn = await getActiveConnection();
    if (!conn) return;
    try {
      const pulled = await pullFromAppsScriptUnlocked(conn);
      const totalPulled = Object.values(pulled.counts || {}).reduce((acc, n) => acc + Number(n || 0), 0);
      if (totalPulled === 0) {
        await pushAllToAppsScriptUnlocked(conn);
      }
      initialSyncSucceeded = true;
      lastSuccessfulPullMs = Date.now();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal sinkronisasi awal Google Sheets.';
      await setSettingValue(SETTING_KEYS.lastError, msg).catch(() => undefined);
      console.warn('Startup Google Sheets sync warning:', msg);
    }
  });
}

export function triggerInitialSheetsSync(): Promise<void> {
  if (initialSyncSucceeded) return Promise.resolve();
  if (!initialSyncPromise) {
    initialSyncPromise = performStartupPullOrSeed().finally(() => {
      if (!initialSyncSucceeded) {
        initialSyncPromise = null;
      }
    });
  }
  return initialSyncPromise;
}

export async function ensureInitialSheetsSyncReady(maxWaitMs = 15_000): Promise<void> {
  if (initialSyncSucceeded) {
    if (
      process.env.VERCEL &&
      activeSyncOperations === 0 &&
      Date.now() - lastSuccessfulPullMs > SERVERLESS_REFRESH_INTERVAL_MS
    ) {
      lastSuccessfulPullMs = Date.now();
      const refresh = withSyncLock(async () => {
        const conn = await getActiveConnection();
        if (!conn) return;
        try {
          await pullFromAppsScriptUnlocked(conn);
          lastSuccessfulPullMs = Date.now();
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Gagal menyegarkan data dari Google Sheets.';
          await setSettingValue(SETTING_KEYS.lastError, msg).catch(() => undefined);
        }
      });
      await Promise.race([
        refresh,
        new Promise<void>((resolve) => setTimeout(resolve, maxWaitMs)),
      ]);
    }
    return;
  }
  const p = triggerInitialSheetsSync();
  await Promise.race([
    p,
    new Promise<void>((resolve) => setTimeout(resolve, maxWaitMs)),
  ]);
}

export async function syncAllNowSafe(): Promise<void> {
  await withSyncLock(async () => {
    const active = await getActiveConnection();
    if (!active) return;
    try {
      await pushAllToAppsScriptUnlocked(active);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal menyinkronkan data ke Google Sheets.';
      await setSettingValue(SETTING_KEYS.lastError, msg).catch(() => undefined);
      console.warn('Sheets sync after mutation warning:', msg);
    }
  });
}

export function startPeriodicSheetsSync(intervalMs = 45_000): void {
  if (periodicTimer) return;
  periodicTimer = setInterval(() => {
    if (activeSyncOperations > 0) return;
    void withSyncLock(async () => {
      const conn = await getActiveConnection();
      if (!conn) return;
      try {
        await pullFromAppsScriptUnlocked(conn);
        initialSyncSucceeded = true;
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Gagal menyinkronkan berkala dari Google Sheets.';
        await setSettingValue(SETTING_KEYS.lastError, msg).catch(() => undefined);
      }
    });
  }, intervalMs);
}

let pendingSyncTimer: ReturnType<typeof setTimeout> | null = null;

export function scheduleBackgroundSheetsSync(): void {
  if (pendingSyncTimer) {
    clearTimeout(pendingSyncTimer);
  }
  pendingSyncTimer = setTimeout(() => {
    pendingSyncTimer = null;
    void syncAllNowSafe();
  }, 400);
}
