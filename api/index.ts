import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import { ensureDbInitialized } from '../server/db.ts';
import { ensureSystemSuperAdminUser } from '../server/auth.ts';
import { ensureInitialSheetsSyncReady } from '../server/appsScriptSync.ts';
import { apiRouter } from '../server/routes.ts';

const app = express();
app.use(express.json({ limit: '10mb' }));

let readyPromise: Promise<void> | null = null;

async function ensureAppReady(): Promise<void> {
  if (!readyPromise) {
    readyPromise = (async () => {
      await ensureDbInitialized();
      await ensureSystemSuperAdminUser();
    })().catch((err) => {
      readyPromise = null;
      throw err;
    });
  }
  await readyPromise;
  await ensureInitialSheetsSyncReady();
}

app.use(async (_req: Request, res: Response, next: NextFunction) => {
  try {
    await ensureAppReady();
    next();
  } catch (err) {
    console.error('Database initialization error:', err);
    res.status(500).json({
      error: 'Gagal menginisialisasi database aplikasi.',
    });
  }
});

app.use('/api', apiRouter);
app.use('/', apiRouter);

export default app;
