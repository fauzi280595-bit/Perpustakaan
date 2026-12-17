import 'dotenv/config';
import express from 'express';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import { ensureDbInitialized } from './server/db.ts';
import { ensureSystemSuperAdminUser } from './server/auth.ts';
import { startEmailNotificationScheduler } from './server/emailService.ts';
import { getAppsScriptStatus, pullFromAppsScript } from './server/appsScriptSync.ts';
import { apiRouter } from './server/routes.ts';

async function startServer(): Promise<void> {
  await ensureDbInitialized();
  await ensureSystemSuperAdminUser();
  startEmailNotificationScheduler();

  void getAppsScriptStatus()
    .then((status) => (status.connected ? pullFromAppsScript() : null))
    .catch((err) => {
      console.warn('Initial Google Sheets sync skipped:', err instanceof Error ? err.message : err);
    });

  const app = express();
  const PORT = Number(process.env.PORT) || 3000;

  app.use(express.json({ limit: '10mb' }));
  app.use('/api', apiRouter);

  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*path', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
