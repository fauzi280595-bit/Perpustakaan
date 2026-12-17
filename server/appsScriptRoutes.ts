import crypto from 'crypto';
import { Router } from 'express';
import type { NextFunction, Request, Response } from 'express';
import { dbGet, dbRun, nowTimestamp } from './db.ts';
import { hashPassword, hashToken, requireAuth, requireSuperAdmin, verifyPassword } from './auth.ts';
import type { AuthenticatedRequest } from './auth.ts';
import { GOOGLE_APPS_SCRIPT_CODE } from './appsScriptTemplate.ts';
import {
  connectAppsScript,
  disconnectAppsScript,
  getAppsScriptStatus,
  pullFromAppsScript,
  pushAllToAppsScript,
} from './appsScriptSync.ts';

export const sheetsRouter = Router();

const FORM_PASSWORD_SETTING_KEY = 'apps_script_form_password_hash';
const ACCESS_TTL_MS = 1000 * 60 * 60 * 2; // 2 hours in memory
const unlockedTokens = new Map<string, { userId: number; expiresAt: number }>();

function pruneExpiredTokens(): void {
  const now = Date.now();
  for (const [key, entry] of unlockedTokens.entries()) {
    if (entry.expiresAt <= now) {
      unlockedTokens.delete(key);
    }
  }
}

function getEnvDatabaseFormPassword(): string | null {
  const raw = process.env.DATABASE_FORM_PASSWORD?.trim();
  return raw ? raw : null;
}

function verifyConstantTimeText(input: string, expected: string): boolean {
  const a = crypto.createHash('sha256').update(input).digest();
  const b = crypto.createHash('sha256').update(expected).digest();
  return crypto.timingSafeEqual(a, b);
}

async function getStoredDatabaseFormPasswordHash(): Promise<string | null> {
  const row = await dbGet<{ value: string }>('SELECT value FROM settings WHERE key = ?', [FORM_PASSWORD_SETTING_KEY]);
  const val = row?.value?.trim();
  return val ? val : null;
}

function issueAccessToken(userId: number): string {
  pruneExpiredTokens();
  const raw = crypto.randomBytes(32).toString('hex');
  unlockedTokens.set(hashToken(raw), {
    userId,
    expiresAt: Date.now() + ACCESS_TTL_MS,
  });
  return raw;
}

function getValidAccessEntry(req: AuthenticatedRequest): string | null {
  const header = req.headers['x-sheets-access-token'];
  const raw = typeof header === 'string' ? header.trim() : '';
  if (!raw || !req.user) return null;
  const tokenHash = hashToken(raw);
  const entry = unlockedTokens.get(tokenHash);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now() || entry.userId !== req.user.id) {
    unlockedTokens.delete(tokenHash);
    return null;
  }
  return tokenHash;
}

function requireDatabaseFormAccess(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  if (!getValidAccessEntry(req)) {
    res.status(403).json({
      error: 'Akses Form Database terkunci. Masukkan password terlebih dahulu.',
      code: 'DATABASE_FORM_LOCKED',
    });
    return;
  }
  next();
}

function wrap(handler: (req: AuthenticatedRequest, res: Response, next: NextFunction) => Promise<void>) {
  return (req: Request, res: Response, next: NextFunction) => {
    handler(req as AuthenticatedRequest, res, next).catch((err) => {
      console.error('Sheets sync route error:', err);
      if (!res.headersSent) {
        const message = err instanceof Error ? err.message : 'Gagal memproses sinkronisasi Google Sheets.';
        res.status(400).json({ error: message });
      }
    });
  };
}

sheetsRouter.use(requireAuth, requireSuperAdmin);

sheetsRouter.get(
  '/access/status',
  wrap(async (req, res) => {
    const envPassword = getEnvDatabaseFormPassword();
    const storedHash = envPassword ? null : await getStoredDatabaseFormPasswordHash();
    const unlocked = Boolean(getValidAccessEntry(req));
    res.json({
      ok: true,
      needsSetup: !envPassword && !storedHash,
      envConfigured: Boolean(envPassword),
      unlocked,
    });
  }),
);

sheetsRouter.post(
  '/access/setup',
  wrap(async (req, res) => {
    const envPassword = getEnvDatabaseFormPassword();
    if (envPassword) {
      res.status(409).json({ error: 'Password Form Database sudah diatur melalui Secrets / Environment.' });
      return;
    }

    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    if (password.trim().length < 4) {
      res.status(400).json({ error: 'Password minimal 4 karakter.' });
      return;
    }

    const ts = nowTimestamp();
    const result = await dbRun(
      `INSERT INTO settings (key, value, updated_at)
       VALUES (?, ?, ?)
       ON CONFLICT(key) DO NOTHING`,
      [FORM_PASSWORD_SETTING_KEY, hashPassword(password), ts],
    );

    if (result.changes === 0) {
      res.status(409).json({ error: 'Password Form Database sudah dibuat sebelumnya.' });
      return;
    }

    const accessToken = req.user ? issueAccessToken(req.user.id) : '';
    res.status(201).json({
      ok: true,
      accessToken,
      message: 'Password Form Database berhasil disimpan dan form dibuka.',
    });
  }),
);

sheetsRouter.post(
  '/access/verify',
  wrap(async (req, res) => {
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    if (!password) {
      res.status(400).json({ error: 'Password Form Database wajib diisi.' });
      return;
    }

    const envPassword = getEnvDatabaseFormPassword();
    let valid = false;

    if (envPassword) {
      valid = verifyConstantTimeText(password, envPassword);
    } else {
      const storedHash = await getStoredDatabaseFormPasswordHash();
      if (!storedHash) {
        res.status(400).json({ error: 'Password Form Database belum diatur. Silakan buat password terlebih dahulu.' });
        return;
      }
      valid = verifyPassword(password, storedHash);
    }

    if (!valid) {
      res.status(401).json({ error: 'Password Form Database salah.' });
      return;
    }

    const accessToken = req.user ? issueAccessToken(req.user.id) : '';
    res.json({
      ok: true,
      accessToken,
      message: 'Akses Form Database berhasil dibuka.',
    });
  }),
);

sheetsRouter.post(
  '/access/lock',
  wrap(async (req, res) => {
    const tokenHash = getValidAccessEntry(req);
    if (tokenHash) {
      unlockedTokens.delete(tokenHash);
    }
    res.json({ ok: true });
  }),
);

sheetsRouter.use(requireDatabaseFormAccess);

sheetsRouter.get(
  '/status',
  wrap(async (_req, res) => {
    const status = await getAppsScriptStatus();
    res.json({ ok: true, status });
  }),
);

sheetsRouter.get(
  '/apps-script-code',
  wrap(async (_req, res) => {
    res.json({ ok: true, code: GOOGLE_APPS_SCRIPT_CODE });
  }),
);

sheetsRouter.post(
  '/connect-apps-script',
  wrap(async (req, res) => {
    const webAppUrl = typeof req.body?.webAppUrl === 'string' ? req.body.webAppUrl : '';
    const apiToken = typeof req.body?.apiToken === 'string' ? req.body.apiToken : '';
    const pushNow = Boolean(req.body?.pushNow);

    const result = await connectAppsScript(webAppUrl, apiToken, pushNow);
    res.json({ ok: true, ...result });
  }),
);

sheetsRouter.post(
  '/sync',
  wrap(async (req, res) => {
    const direction = req.body?.direction === 'push' ? 'push' : 'pull';
    if (direction === 'push') {
      const result = await pushAllToAppsScript();
      const status = await getAppsScriptStatus();
      res.json({
        ok: true,
        direction: 'push',
        counts: result.counts,
        status,
        message: 'Seluruh data berhasil dikirim ke Google Sheets.',
      });
    } else {
      const result = await pullFromAppsScript();
      const status = await getAppsScriptStatus();
      res.json({
        ok: true,
        direction: 'pull',
        counts: result.counts,
        status,
        message: 'Seluruh data berhasil ditarik dari Google Sheets ke aplikasi.',
      });
    }
  }),
);

sheetsRouter.delete(
  '/connect-apps-script',
  wrap(async (_req, res) => {
    await disconnectAppsScript();
    const status = await getAppsScriptStatus();
    res.json({
      ok: true,
      status,
      message: 'Koneksi Google Apps Script berhasil diputuskan.',
    });
  }),
);
