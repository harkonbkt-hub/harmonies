import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { initUsersFromEnvIfPresent } from './server/auth.ts';
import { createApiRouter } from './server/routes.ts';
import { ensureDatabase, hasGasBridgeConfigured } from './server/googleWorkspace.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function startServer() {
  initUsersFromEnvIfPresent();

  // Attempt automatic Google Sheets & Drive initialization on startup if GAS is configured
  if (hasGasBridgeConfigured()) {
    ensureDatabase('SYSTEM').catch((err) => {
      console.warn(
        '[HARMONI] Inisialisasi awal Google Spreadsheet via GAS tertunda:',
        err instanceof Error ? err.message : err
      );
    });
  }

  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '2mb' }));
  app.use(express.urlencoded({ extended: true }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'HARMONI-HARKON' });
  });

  app.use('/api', createApiRouter());

  const isProd = process.env.NODE_ENV === 'production';
  const distDir = path.resolve(__dirname, 'dist');

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else if (fs.existsSync(distDir)) {
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const port = Number(process.env.PORT || 3000);
  app.listen(port, '0.0.0.0', () => {
    console.log(`[HARMONI] Server berjalan di http://0.0.0.0:${port}`);
  });
}

startServer();
