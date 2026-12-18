import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import { ensureDbInitialized } from '../server/db.ts';
import { ensureSystemSuperAdminUser } from '../server/auth.ts';
import { ensureInitialSheetsSyncReady, triggerInitialSheetsSync } from '../server/appsScriptSync.ts';
import { apiRouter } from '../server/routes.ts';

const app = express();
app.use(express.json({ limit: '10mb' }));

let readyPromise: Promise<void> | null = null;

async function ensureAppReady(): Promise<void> {
  if (!readyPromise) {
    readyPromise = (async () => {
      await ensureDbInitialized();
      await ensureSystemSuperAdminUser();
      void triggerInitialSheetsSync();
    })().catch((err) => {
      readyPromise = null;
      throw err;
    });
  }
  return readyPromise;
}

app.use(async (_req: Request, res: Response, next: NextFunction) => {
  try {
    await ensureAppReady();
    await ensureInitialSheetsSyncReady();
    next();
  } catch (err) {
    console.error('Database initialization error:', err);
    res.status(500).json({
      error: 'Gagal menghubungkan ke database Google Sheets. Silakan muat ulang halaman.',
    });
  }
});

app.use('/api', apiRouter);
app.use('/', apiRouter);

export default app;
