import { httpServerHandler } from 'cloudflare:node';
import { env as cfModuleEnv } from 'cloudflare:workers';
import express from 'express';
import { initUsersFromEnvIfPresent, setRuntimeAuthSecrets } from './server/auth.ts';
import { syncGasConfigFromEnv } from './server/googleWorkspace.ts';
import { createApiRouter } from './server/routes.ts';
import {
  DEFAULT_GAS_SHARED_SECRET,
  DEFAULT_GAS_WEBAPP_URL,
  DEFAULT_SPREADSHEET_ID,
} from './server/schema.ts';

let lastFetchEnvKeys: string[] = [];
let lastResolvedFlags = {
  GAS_SHARED_SECRET: false,
  GAS_WEBAPP_URL: false,
  GOOGLE_SPREADSHEET_ID: false,
  SESSION_SECRET: false,
};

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
  const cfKeys =
    cfModuleEnv && typeof cfModuleEnv === 'object' ? Object.keys(cfModuleEnv) : [];
  res.json({
    ok: true,
    service: 'HARMONI-HARKON',
    fetchEnvKeys: lastFetchEnvKeys,
    cfModuleEnvKeys: cfKeys,
    envConfigured: {
      GAS_SHARED_SECRET:
        lastResolvedFlags.GAS_SHARED_SECRET ||
        Boolean((process.env.GAS_SHARED_SECRET || '').trim()),
      GAS_WEBAPP_URL:
        lastResolvedFlags.GAS_WEBAPP_URL ||
        Boolean((process.env.GAS_WEBAPP_URL || '').trim()),
      GOOGLE_SPREADSHEET_ID:
        lastResolvedFlags.GOOGLE_SPREADSHEET_ID ||
        Boolean((process.env.GOOGLE_SPREADSHEET_ID || '').trim()),
      SESSION_SECRET:
        lastResolvedFlags.SESSION_SECRET ||
        Boolean((process.env.SESSION_SECRET || '').trim()),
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
    let resolvedSessionSecret: string | undefined;

    const mergedSources: Array<Record<string, unknown>> = [];
    if (cfModuleEnv && typeof cfModuleEnv === 'object') {
      mergedSources.push(cfModuleEnv as Record<string, unknown>);
    }
    if (env && typeof env === 'object') {
      lastFetchEnvKeys = Object.keys(env);
      mergedSources.push(env as Record<string, unknown>);
    } else {
      lastFetchEnvKeys = [];
    }

    for (const source of mergedSources) {
      for (const [key, value] of Object.entries(source)) {
        if (typeof value === 'string' && value.trim()) {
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
        if (key in source) {
          const resolved = await resolveEnvString(source[key]);
          if (resolved && resolved.trim()) {
            const clean = resolved.trim();
            process.env[key] = clean;
            if (key === 'GAS_WEBAPP_URL') resolvedGasUrl = clean;
            if (key === 'GAS_SHARED_SECRET') resolvedGasSecret = clean;
            if (key === 'GOOGLE_SPREADSHEET_ID') resolvedSheetId = clean;
            if (key === 'SESSION_SECRET') resolvedSessionSecret = clean;
          }
        }
      }
    }

    lastResolvedFlags = {
      GAS_SHARED_SECRET: Boolean(
        resolvedGasSecret ||
        (process.env.GAS_SHARED_SECRET || '').trim() ||
        DEFAULT_GAS_SHARED_SECRET
      ),
      GAS_WEBAPP_URL: Boolean(
        resolvedGasUrl ||
        (process.env.GAS_WEBAPP_URL || '').trim() ||
        DEFAULT_GAS_WEBAPP_URL
      ),
      GOOGLE_SPREADSHEET_ID: Boolean(
        resolvedSheetId ||
        (process.env.GOOGLE_SPREADSHEET_ID || '').trim() ||
        DEFAULT_SPREADSHEET_ID
      ),
      SESSION_SECRET: Boolean(
        resolvedSessionSecret ||
        (process.env.SESSION_SECRET || '').trim() ||
        DEFAULT_GAS_SHARED_SECRET
      ),
    };

    initUsersFromEnvIfPresent();
    setRuntimeAuthSecrets({
      sessionSecret: resolvedSessionSecret || process.env.SESSION_SECRET,
      gasSecret:
        resolvedGasSecret ||
        process.env.GAS_SHARED_SECRET ||
        DEFAULT_GAS_SHARED_SECRET,
    });
    syncGasConfigFromEnv({
      gasUrl:
        resolvedGasUrl || process.env.GAS_WEBAPP_URL || DEFAULT_GAS_WEBAPP_URL,
      gasSecret:
        resolvedGasSecret ||
        process.env.GAS_SHARED_SECRET ||
        DEFAULT_GAS_SHARED_SECRET,
      spreadsheetId:
        resolvedSheetId ||
        process.env.GOOGLE_SPREADSHEET_ID ||
        DEFAULT_SPREADSHEET_ID,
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
