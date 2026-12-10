import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import { ensureDbInitialized } from '../server/db.ts';
import { ensureSystemSuperAdminUser } from '../server/auth.ts';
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
  return readyPromise;
}

app.use(async (_req: Request, res: Response, next: NextFunction) => {
  try {
    await ensureAppReady();
    next();
  } catch (err) {
    const rawMsg = err instanceof Error ? err.message : 'Gagal menghubungkan ke database.';
    if (rawMsg.startsWith('DB_NOT_CONFIGURED:')) {
      res.status(503).json({ error: rawMsg.replace('DB_NOT_CONFIGURED:', '') });
      return;
    }
    console.error('Database initialization error on Vercel:', err);
    res.status(500).json({
      error: 'Koneksi database Supabase gagal. Periksa kembali POSTGRES_URL / DATABASE_URL di Vercel Environment Variables.',
    });
  }
});

app.use('/api', apiRouter);
app.use('/', apiRouter);

export default app;
