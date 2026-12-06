import { httpServerHandler } from 'cloudflare:node';
import express from 'express';
import { initUsersFromEnvIfPresent } from './server/auth.ts';
import { syncGasConfigFromEnv } from './server/googleWorkspace.ts';
import { createApiRouter } from './server/routes.ts';

interface WorkerEnv {
  ASSETS?: {
    fetch: (request: Request) => Promise<Response>;
  };
  [key: string]: unknown;
}

const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '2mb' }));
app.use(express.urlencoded({ extended: true }));

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, service: 'HARMONI-HARKON' });
});

app.use('/api', createApiRouter());

const server = app.listen(8080);
const nodeHandler = httpServerHandler(server);

export default {
  async fetch(
    request: Request,
    env: WorkerEnv,
    ctx: unknown
  ): Promise<Response> {
    if (env && typeof env === 'object') {
      for (const [key, value] of Object.entries(env)) {
        if (typeof value === 'string') {
          process.env[key] = value;
        }
      }
    }

    initUsersFromEnvIfPresent();
    syncGasConfigFromEnv();

    const url = new URL(request.url);
    if (url.pathname === '/api' || url.pathname.startsWith('/api/')) {
      return nodeHandler.fetch(request, env as Record<string, unknown>, ctx);
    }

    if (env.ASSETS) {
      return env.ASSETS.fetch(request);
    }

    return new Response('Not Found', { status: 404 });
  },
};
