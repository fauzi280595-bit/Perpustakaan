import crypto from 'crypto';
import { Router } from 'express';
import type { NextFunction, Request, Response } from 'express';
import { hashToken, requireAuth, requireSuperAdmin, verifyPassword } from './auth.ts';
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

const PERMANENT_DATABASE_FORM_PASSWORD_HASH =
  'dedb317f1d8c02f5a54f02e1abf752f5:8921bd4b7efa2faa76c036502603aa7ad24663a90959ed4a8232566f6b017fa72d72cafe189a9fa1fc0c0a593ec091f96c8781936d0dfcb09bd031ad7a9a866a';
const ACCESS_TTL_MS = 1000 * 60 * 60 * 12; // 12 hours stateless HMAC token
const FORM_TOKEN_SECRET = crypto
  .createHash('sha256')
  .update(PERMANENT_DATABASE_FORM_PASSWORD_HASH)
  .digest();
const revokedTokenHashes = new Set<string>();

function signAccessPayload(payload: string): string {
  return crypto.createHmac('sha256', FORM_TOKEN_SECRET).update(payload).digest('hex');
}

function issueAccessToken(userId: number): string {
  const expiresAt = Date.now() + ACCESS_TTL_MS;
  const nonce = crypto.randomBytes(16).toString('hex');
  const payload = `${userId}.${expiresAt}.${nonce}`;
  const signature = signAccessPayload(payload);
  return `${payload}.${signature}`;
}

function getValidAccessEntry(req: AuthenticatedRequest): string | null {
  const header = req.headers['x-sheets-access-token'];
  const raw = typeof header === 'string' ? header.trim() : '';
  if (!raw || !req.user) return null;

  const tokenHash = hashToken(raw);
  if (revokedTokenHashes.has(tokenHash)) return null;

  const parts = raw.split('.');
  if (parts.length !== 4) return null;

  const [userIdStr, expiresAtStr, nonce, signature] = parts;
  if (!userIdStr || !expiresAtStr || !nonce || !signature) return null;

  const userId = Number(userIdStr);
  const expiresAt = Number(expiresAtStr);
  if (!Number.isInteger(userId) || userId !== req.user.id) return null;
  if (!Number.isFinite(expiresAt) || expiresAt <= Date.now()) return null;

  const payload = `${userIdStr}.${expiresAtStr}.${nonce}`;
  const expectedSig = signAccessPayload(payload);
  if (signature.length !== expectedSig.length || !/^[0-9a-f]+$/i.test(signature)) {
    return null;
  }

  const sigBuf = Buffer.from(signature, 'hex');
  const expectedBuf = Buffer.from(expectedSig, 'hex');
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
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
    const unlocked = Boolean(getValidAccessEntry(req));
    const status = await getAppsScriptStatus();
    res.json({
      ok: true,
      needsSetup: false,
      envConfigured: false,
      unlocked,
      syncSummary: {
        connected: status.connected,
        spreadsheetTitle: status.spreadsheetTitle,
        lastSyncedAt: status.lastSyncedAt,
        lastError: status.lastError,
      },
    });
  }),
);

sheetsRouter.post(
  '/access/setup',
  wrap(async (_req, res) => {
    res.status(409).json({
      error: 'Password Form Database sudah ditetapkan secara permanen.',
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

    const valid = verifyPassword(password, PERMANENT_DATABASE_FORM_PASSWORD_HASH);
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
      if (revokedTokenHashes.size >= 500) {
        revokedTokenHashes.clear();
      }
      revokedTokenHashes.add(tokenHash);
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
      message: 'URL sinkronisasi dikembalikan ke URL database bawaan aplikasi (tetap tersambung).',
    });
  }),
);
