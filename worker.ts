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

const MAX_BODY_BYTES = 2 * 1024 * 1024;

function readRawBody(req: express.Request): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;
    req.on('data', (chunk: Buffer | string) => {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      total += buf.length;
      if (total > MAX_BODY_BYTES) {
        reject(new Error('Payload terlalu besar (maksimal 2MB).'));
        return;
      }
      chunks.push(buf);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

const app = express();
app.set('trust proxy', 1);
app.use(async (req, res, next) => {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') {
    next();
    return;
  }
  const contentType = String(req.headers['content-type'] || '').toLowerCase();
  if (
    !contentType.includes('application/json') &&
    !contentType.includes('application/x-www-form-urlencoded')
  ) {
    next();
    return;
  }
  try {
    const buf = await readRawBody(req);
    const text = buf.toString('utf8').trim();
    if (!text) {
      req.body = {};
    } else if (contentType.includes('application/json')) {
      req.body = JSON.parse(text);
    } else {
      const params = new URLSearchParams(text);
      const parsed: Record<string, string> = {};
      params.forEach((v, k) => {
        parsed[k] = v;
      });
      req.body = parsed;
    }
    next();
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Format body permintaan tidak valid.',
    });
  }
});

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    service: 'HARMONI-HARKON',
    envConfigured: {
      GAS_SHARED_SECRET: Boolean((process.env.GAS_SHARED_SECRET || '').trim()),
      GAS_WEBAPP_URL: Boolean((process.env.GAS_WEBAPP_URL || '').trim()),
      GOOGLE_SPREADSHEET_ID: Boolean((process.env.GOOGLE_SPREADSHEET_ID || '').trim()),
      SESSION_SECRET: Boolean((process.env.SESSION_SECRET || '').trim()),
    },
  });
});

app.use('/api', createApiRouter());

app.listen(8080);
const nodeHandler = httpServerHandler({ port: 8080 });

async function resolveEnvString(val: unknown): Promise<string | null> {
  if (typeof val === 'string') return val;
  if (
    val &&
    typeof val === 'object' &&
    'get' in val &&
    typeof (val as { get?: unknown }).get === 'function'
  ) {
    try {
      const secretVal = await (val as { get: () => Promise<string> }).get();
      return typeof secretVal === 'string' ? secretVal : null;
    } catch {
      return null;
    }
  }
  return null;
}

export default {
  async fetch(
    request: Request,
    env: WorkerEnv,
    ctx: unknown
  ): Promise<Response> {
    let resolvedGasUrl: string | undefined;
    let resolvedGasSecret: string | undefined;
    let resolvedSheetId: string | undefined;

    if (env && typeof env === 'object') {
      for (const [key, value] of Object.entries(env)) {
        if (typeof value === 'string') {
          process.env[key] = value;
        }
      }
      for (const key of [
        'GAS_SHARED_SECRET',
        'GAS_WEBAPP_URL',
        'GOOGLE_SPREADSHEET_ID',
        'SESSION_SECRET',
        'INITIAL_ADMIN_PASSWORD',
        'INITIAL_USER_PASSWORD',
      ]) {
        if (key in env) {
          const resolved = await resolveEnvString(env[key]);
          if (resolved) {
            process.env[key] = resolved;
            if (key === 'GAS_WEBAPP_URL') resolvedGasUrl = resolved;
            if (key === 'GAS_SHARED_SECRET') resolvedGasSecret = resolved;
            if (key === 'GOOGLE_SPREADSHEET_ID') resolvedSheetId = resolved;
          }
        }
      }
    }

    initUsersFromEnvIfPresent();
    syncGasConfigFromEnv({
      gasUrl: resolvedGasUrl || process.env.GAS_WEBAPP_URL,
      gasSecret: resolvedGasSecret || process.env.GAS_SHARED_SECRET,
      spreadsheetId: resolvedSheetId || process.env.GOOGLE_SPREADSHEET_ID,
    });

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
