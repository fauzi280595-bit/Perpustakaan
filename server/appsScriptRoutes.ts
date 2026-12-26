import { Router } from 'express';
import type { Response } from 'express';
import { requireAuth, requireSuperAdmin } from './auth.ts';
import type { AuthenticatedRequest } from './auth.ts';
import {
  getSyncStatusSnapshot,
  pingAppsScript,
  pullTablesFromAppsScript,
  pushTablesToAppsScript,
} from './appsScriptSync.ts';
import { syncOverdueStatuses } from './db.ts';

export const sheetsRouter = Router();

sheetsRouter.get('/status', requireAuth, requireSuperAdmin, (_req: AuthenticatedRequest, res: Response) => {
  res.json(getSyncStatusSnapshot());
});

sheetsRouter.post('/ping', requireAuth, requireSuperAdmin, async (_req: AuthenticatedRequest, res: Response) => {
  try {
    const status = await pingAppsScript();
    res.json(status);
  } catch (err) {
    res.status(502).json({
      error: err instanceof Error ? err.message : 'Gagal terhubung ke Google Spreadsheet.',
      status: getSyncStatusSnapshot(),
    });
  }
});

sheetsRouter.post('/push', requireAuth, requireSuperAdmin, async (_req: AuthenticatedRequest, res: Response) => {
  try {
    const result = await pushTablesToAppsScript();
    res.json({
      ok: true,
      updated: result.updated,
      updatedAt: result.updatedAt,
      status: getSyncStatusSnapshot(),
    });
  } catch (err) {
    res.status(502).json({
      error: err instanceof Error ? err.message : 'Gagal mengirim data ke Google Spreadsheet.',
      status: getSyncStatusSnapshot(),
    });
  }
});

sheetsRouter.post('/pull', requireAuth, requireSuperAdmin, async (_req: AuthenticatedRequest, res: Response) => {
  try {
    const result = await pullTablesFromAppsScript();
    await syncOverdueStatuses();
    res.json({
      ok: true,
      pulled: result.pulled,
      updatedAt: result.updatedAt,
      status: getSyncStatusSnapshot(),
    });
  } catch (err) {
    res.status(502).json({
      error: err instanceof Error ? err.message : 'Gagal menarik data dari Google Spreadsheet.',
      status: getSyncStatusSnapshot(),
    });
  }
});
