import { Router } from 'express';
import type { NextFunction, Request, Response } from 'express';
import { requireAuth, requireSuperAdmin } from './auth.ts';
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
  wrap(async (_req, res) => {
    const status = await getAppsScriptStatus();
    res.json({
      ok: true,
      needsSetup: false,
      envConfigured: false,
      unlocked: true,
      syncSummary: {
        connected: status.connected,
        spreadsheetTitle: status.spreadsheetTitle,
        lastSyncedAt: status.lastSyncedAt,
        lastError: status.lastError,
      },
    });
  }),
);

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
