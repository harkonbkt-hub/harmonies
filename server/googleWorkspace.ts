import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { GoogleConnectionStatus, Role } from '../src/types/sipeka.ts';
import {
  getRuntimeUsers,
  hashPassword,
  setRuntimeUsers,
  type StoredUserRecord,
} from './auth.ts';
import {
  DEFAULT_GAS_SHARED_SECRET,
  DEFAULT_GAS_WEBAPP_URL,
  DEFAULT_SPREADSHEET_ID,
  nowIso,
  SHEET_HEADERS,
  SHEET_NAMES,
  TARGET_DB_FOLDER_ID,
  TARGET_PHOTO_FOLDER_ID,
  TARGET_SPREADSHEET_NAME,
  type SheetName,
} from './schema.ts';

export type AuthSheetName = 'USER' | 'USERS';
export type AnySheetName = SheetName | 'USER';

function getGasConfigFile(): string {
  return path.resolve(process.cwd(), '.harmoni-gas-config.json');
}
function getGasSecretFile(): string {
  return path.resolve(process.cwd(), '.harmoni-gas-secret');
}
function getGasDisconnectedFile(): string {
  return path.resolve(process.cwd(), '.harmoni-gas-disconnected');
}
const SCRYPT_HASH_REGEX = /^[0-9a-f]{32}:[0-9a-f]{128}$/i;
const plaintextHashCache = new Map<string, string>();
let activeAuthSheetName: AuthSheetName = 'USERS';
let activeAuthSheetHeaders: string[] = [...SHEET_HEADERS.USERS];

const MASTER_CACHE_TTL_MS = 30_000;
const TRANSACTION_CACHE_TTL_MS = 4_000;
const MASTER_SHEET_SET = new Set<string>([
  'MASTER_TIM',
  'MASTER_ULP',
  'MASTER_PENYULANG',
  'MASTER_JENIS_PEKERJAAN',
  'MASTER_MATERIAL',
]);

const sheetReadCache = new Map<
  string,
  { expiresAt: number; data: { headers: string[]; rows: Array<Record<string, string>> } }
>();
const inFlightSheetReads = new Map<
  string,
  Promise<{ headers: string[]; rows: Array<Record<string, string>> }>
>();

export function invalidateSheetCache(sheetName?: AnySheetName | string): void {
  if (!sheetName) {
    sheetReadCache.clear();
    inFlightSheetReads.clear();
    return;
  }
  const key = String(sheetName).trim().toUpperCase();
  sheetReadCache.delete(key);
  inFlightSheetReads.delete(key);
}

interface PersistedGasConfig {
  url: string;
  secret: string;
  pinnedSpreadsheetId?: string | null;
}

function loadOrCreateRuntimeSecret(preferredSecret?: string): string {
  if (preferredSecret && preferredSecret.trim()) {
    return preferredSecret.trim();
  }
  try {
    const secretFile = getGasSecretFile();
    if (fs.existsSync(secretFile)) {
      const existing = fs.readFileSync(secretFile, 'utf8').trim();
      if (existing) return existing;
    }
  } catch {
    // ignore read error
  }
  const generated = crypto.randomBytes(16).toString('hex');
  try {
    fs.writeFileSync(getGasSecretFile(), generated, { mode: 0o600 });
  } catch {
    // non-fatal if filesystem is read-only
  }
  return generated;
}

function loadPersistedGasConfig(): PersistedGasConfig | null {
  try {
    const configFile = getGasConfigFile();
    if (!fs.existsSync(configFile)) return null;
    const raw = fs.readFileSync(configFile, 'utf8');
    const parsed = JSON.parse(raw) as Partial<PersistedGasConfig>;
    if (!parsed.url || !parsed.secret) return null;
    return {
      url: String(parsed.url).trim(),
      secret: String(parsed.secret).trim(),
      pinnedSpreadsheetId: parsed.pinnedSpreadsheetId
        ? String(parsed.pinnedSpreadsheetId).trim()
        : null,
    };
  } catch {
    return null;
  }
}

function savePersistedGasConfig(): void {
  try {
    if (!gasBridgeState) return;
    const payload: PersistedGasConfig = {
      url: gasBridgeState.url,
      secret: gasBridgeState.secret,
      pinnedSpreadsheetId,
    };
    fs.writeFileSync(getGasConfigFile(), JSON.stringify(payload, null, 2), {
      mode: 0o600,
    });
  } catch {
    // Non-fatal if filesystem is read-only
  }
}

function isExplicitlyDisconnected(): boolean {
  try {
    return fs.existsSync(getGasDisconnectedFile());
  } catch {
    return false;
  }
}

function markExplicitlyDisconnected(): void {
  try {
    fs.writeFileSync(getGasDisconnectedFile(), new Date().toISOString(), { mode: 0o600 });
  } catch {
    // Non-fatal
  }
}

function clearDisconnectedMarker(): void {
  try {
    const marker = getGasDisconnectedFile();
    if (fs.existsSync(marker)) {
      fs.unlinkSync(marker);
    }
  } catch {
    // Non-fatal
  }
}

function removePersistedGasConfig(): void {
  try {
    const configFile = getGasConfigFile();
    if (fs.existsSync(configFile)) {
      fs.unlinkSync(configFile);
    }
  } catch {
    // Non-fatal
  }
}

export function clearPersistedGasConfigOnly(): void {
  removePersistedGasConfig();
}

let bootStateInitialized = false;
let runtimeGasSecretCache: string | null = null;
let gasBridgeState: { url: string; secret: string } | null = null;
let pinnedSpreadsheetId: string | null = null;
let activeSpreadsheetId: string | null = null;
let activeSpreadsheetUrl: string | null = null;
let schemaVerified = false;
let missingSheetsCache: string[] = [...SHEET_NAMES];
let lastCheckedAt: string | null = null;
let lastErrorMessage: string | null = null;
let dbInitPromise: Promise<void> | null = null;
let hasRuntimeGasOverride = false;
let envSecretProvided = false;

function getOrInitRuntimeSecret(preferredSecret?: string): string {
  const candidate = (preferredSecret || DEFAULT_GAS_SHARED_SECRET || '').trim();
  if (candidate) {
    runtimeGasSecretCache = candidate;
    return runtimeGasSecretCache;
  }
  if (runtimeGasSecretCache) return runtimeGasSecretCache;
  runtimeGasSecretCache = loadOrCreateRuntimeSecret();
  return runtimeGasSecretCache;
}

function ensureBootStateInitialized(): void {
  if (bootStateInitialized) return;
  bootStateInitialized = true;

  const persistedOnBoot = loadPersistedGasConfig();
  const envUrl = (process.env.GAS_WEBAPP_URL || '').trim();
  const envSecret = (process.env.GAS_SHARED_SECRET || '').trim();
  const envSheetId = (process.env.GOOGLE_SPREADSHEET_ID || '').trim();
  const secret = getOrInitRuntimeSecret(
    envSecret || persistedOnBoot?.secret || DEFAULT_GAS_SHARED_SECRET
  );

  const effectiveUrl = envUrl || persistedOnBoot?.url || DEFAULT_GAS_WEBAPP_URL;
  const effectiveSecret =
    envSecret || persistedOnBoot?.secret || secret || DEFAULT_GAS_SHARED_SECRET;

  if (effectiveUrl && (!isExplicitlyDisconnected() || envUrl)) {
    gasBridgeState = {
      url: effectiveUrl,
      secret: effectiveSecret,
    };
  } else {
    gasBridgeState = null;
  }

  let resolvedSheetId =
    persistedOnBoot?.pinnedSpreadsheetId || DEFAULT_SPREADSHEET_ID || null;
  if (envSheetId) {
    try {
      resolvedSheetId = extractSpreadsheetId(envSheetId) || resolvedSheetId;
    } catch {
      // keep default
    }
  }

  pinnedSpreadsheetId = resolvedSheetId;
  activeSpreadsheetId = gasBridgeState ? pinnedSpreadsheetId : null;
  activeSpreadsheetUrl = activeSpreadsheetId
    ? `https://docs.google.com/spreadsheets/d/${activeSpreadsheetId}`
    : null;
}

export function syncGasConfigFromEnv(overrides?: {
  gasUrl?: string;
  gasSecret?: string;
  spreadsheetId?: string;
}): void {
  if (overrides?.gasUrl?.trim()) {
    process.env.GAS_WEBAPP_URL = overrides.gasUrl.trim();
  }
  if (overrides?.gasSecret?.trim()) {
    process.env.GAS_SHARED_SECRET = overrides.gasSecret.trim();
    envSecretProvided = true;
  } else if ((process.env.GAS_SHARED_SECRET || '').trim()) {
    envSecretProvided = true;
  }
  if (overrides?.spreadsheetId?.trim()) {
    process.env.GOOGLE_SPREADSHEET_ID = overrides.spreadsheetId.trim();
  }

  ensureBootStateInitialized();
  if (hasRuntimeGasOverride || isExplicitlyDisconnected()) return;
  const envUrl = (overrides?.gasUrl || process.env.GAS_WEBAPP_URL || '').trim();
  const envSecret = (overrides?.gasSecret || process.env.GAS_SHARED_SECRET || '').trim();
  const envSheetId = (overrides?.spreadsheetId || process.env.GOOGLE_SPREADSHEET_ID || '').trim();

  if (envSheetId) {
    try {
      const extracted = extractSpreadsheetId(envSheetId);
      if (extracted && extracted !== pinnedSpreadsheetId) {
        pinnedSpreadsheetId = extracted;
        activeSpreadsheetId = gasBridgeState ? pinnedSpreadsheetId : null;
        activeSpreadsheetUrl = activeSpreadsheetId
          ? `https://docs.google.com/spreadsheets/d/${activeSpreadsheetId}`
          : null;
        schemaVerified = false;
      }
    } catch {
      // ignore invalid env id
    }
  }

  const targetUrl = envUrl || gasBridgeState?.url || DEFAULT_GAS_WEBAPP_URL;
  const targetSecret =
    envSecret || gasBridgeState?.secret || DEFAULT_GAS_SHARED_SECRET || getOrInitRuntimeSecret();

  if (targetUrl) {
    if (
      !gasBridgeState ||
      gasBridgeState.url !== targetUrl ||
      gasBridgeState.secret !== targetSecret
    ) {
      gasBridgeState = { url: targetUrl, secret: targetSecret };
      activeSpreadsheetId = pinnedSpreadsheetId;
      activeSpreadsheetUrl = activeSpreadsheetId
        ? `https://docs.google.com/spreadsheets/d/${activeSpreadsheetId}`
        : null;
      schemaVerified = false;
      lastErrorMessage = null;
    }
  }
}

export function hasGasBridgeConfigured(): boolean {
  ensureBootStateInitialized();
  return Boolean(gasBridgeState?.url);
}

export function getDefaultGasWebAppUrl(): string {
  return DEFAULT_GAS_WEBAPP_URL;
}

export function getDefaultSpreadsheetId(): string {
  return DEFAULT_SPREADSHEET_ID;
}

export class GoogleWorkspaceError extends Error {
  code: string;
  status: number;

  constructor(code: string, message: string, status = 500) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

export function getGasBridgeSecret(): string {
  ensureBootStateInitialized();
  return gasBridgeState?.secret || getOrInitRuntimeSecret();
}

export function getActiveAuthSheetInfo(): {
  sheetName: AuthSheetName;
  headers: string[];
} {
  return {
    sheetName: activeAuthSheetName,
    headers: [...activeAuthSheetHeaders],
  };
}

function pickRowField(
  row: Record<string, string>,
  candidates: string[]
): string {
  for (const key of candidates) {
    if (key in row && row[key] !== undefined && row[key] !== null) {
      const val = String(row[key]).trim();
      if (val !== '') return val;
    }
  }
  const lowerEntries = Object.entries(row).map(
    ([k, v]) => [k.trim().toLowerCase(), String(v ?? '').trim()] as const
  );
  for (const candidate of candidates) {
    const target = candidate.trim().toLowerCase();
    const match = lowerEntries.find(([k, v]) => k === target && v !== '');
    if (match) return match[1];
  }
  return '';
}

function inferRoleFromUsername(username: string): Role {
  const lower = username.trim().toLowerCase();
  if (lower === 'admin' || lower.startsWith('admin')) return 'Admin';
  if (lower === 'adm') return 'Adm';
  return 'Users';
}

function normalizeRoleValue(rawRole: string, username: string): Role {
  const lower = rawRole.trim().toLowerCase();
  if (lower === 'admin' || lower === 'administrator') return 'Admin';
  if (lower === 'adm' || lower === 'pengawas') return 'Adm';
  if (lower === 'users' || lower === 'user') return 'Users';
  return inferRoleFromUsername(username);
}

function inferTeamId(rawTeam: string, role: Role, username: string): string {
  if (rawTeam.trim()) return rawTeam.trim();
  if (role !== 'Users') return 'ALL';
  const lower = username.trim().toLowerCase();
  if (lower.includes('02')) return 'TIM-02';
  if (lower.includes('01')) return 'TIM-01';
  const numMatch = /(\d{2})$/.exec(lower);
  if (numMatch) return `TIM-${numMatch[1]}`;
  return 'TIM-01';
}

function resolvePasswordHash(
  idUser: string,
  username: string,
  rawPass: string
): string {
  const cleaned = rawPass.trim();
  if (!cleaned) return '';
  if (SCRYPT_HASH_REGEX.test(cleaned)) {
    return cleaned;
  }
  const cacheKey = `${idUser}:${username}:${cleaned}`;
  const cached = plaintextHashCache.get(cacheKey);
  if (cached) return cached;
  const hashed = hashPassword(cleaned);
  plaintextHashCache.set(cacheKey, hashed);
  return hashed;
}

export function mapSheetRowsToStoredUsers(
  rows: Array<Record<string, string>>
): StoredUserRecord[] {
  const ts = nowIso();
  const result: StoredUserRecord[] = [];
  for (const r of rows) {
    const idUser = pickRowField(r, ['ID_User', 'Id', 'id', 'ID', 'id_user', 'col_0']);
    const username = pickRowField(r, [
      'Username',
      'username',
      'name',
      'Name',
      'Nama_User',
      'User',
      'user',
      'col_1',
    ]);
    if (!idUser || !username) continue;

    const rawPass = pickRowField(r, [
      'Password_Hash',
      'password_hash',
      'Password',
      'password',
      'Pass',
      'pass',
      'col_2',
      '',
    ]);
    const role = normalizeRoleValue(
      pickRowField(r, ['Role', 'role', 'Peran', 'peran']),
      username
    );
    const idTim = inferTeamId(
      pickRowField(r, ['ID_Tim', 'id_tim', 'Tim', 'tim']),
      role,
      username
    );
    const namaLengkap =
      pickRowField(r, ['Nama_Lengkap', 'nama_lengkap', 'Nama', 'nama']) ||
      (role === 'Admin'
        ? 'Administrator HARMONI'
        : role === 'Adm'
          ? 'Pengawas & Rekapitulasi (Adm)'
          : username);
    const mustChangeRaw = pickRowField(r, [
      'Must_Change_Password',
      'must_change_password',
    ]);
    const statusRaw = pickRowField(r, ['Status_Aktif', 'status_aktif', 'Status', 'status']);

    result.push({
      idUser,
      username,
      passwordHash: resolvePasswordHash(idUser, username, rawPass),
      role,
      idTim,
      namaLengkap,
      mustChangePassword: mustChangeRaw.toUpperCase() === 'TRUE',
      statusAktif: statusRaw.toLowerCase() === 'nonaktif' ? 'Nonaktif' : 'Aktif',
      createdAt: pickRowField(r, ['Created At', 'created_at']) || ts,
      createdBy: pickRowField(r, ['Created By', 'created_by']) || 'SPREADSHEET',
      updatedAt: pickRowField(r, ['Updated At', 'updated_at']) || ts,
      updatedBy: pickRowField(r, ['Updated By', 'updated_by']) || 'SPREADSHEET',
    });
  }
  return result;
}

export async function readAuthUsersSheetRows(): Promise<{
  sheetName: AuthSheetName;
  headers: string[];
  rows: Array<Record<string, string>>;
}> {
  const userSheet = await callGasBridge<{
    ok: boolean;
    exists?: boolean;
    headers?: string[];
    rows?: Array<Record<string, string>>;
  }>({ action: 'readSheet', sheetName: 'USER' });

  if (userSheet.rows && userSheet.rows.length > 0) {
    activeAuthSheetName = 'USER';
    activeAuthSheetHeaders = (userSheet.headers || []).map((h) => String(h ?? '').trim());
    return {
      sheetName: 'USER',
      headers: activeAuthSheetHeaders,
      rows: userSheet.rows,
    };
  }

  // Fallback for older GAS deployments where tab may be titled "User" (case-sensitive)
  if (userSheet.exists === undefined || userSheet.exists === false) {
    const titleUserSheet = await callGasBridge<{
      ok: boolean;
      exists?: boolean;
      headers?: string[];
      rows?: Array<Record<string, string>>;
    }>({ action: 'readSheet', sheetName: 'User' });

    if (titleUserSheet.rows && titleUserSheet.rows.length > 0) {
      activeAuthSheetName = 'USER';
      activeAuthSheetHeaders = (titleUserSheet.headers || []).map((h) =>
        String(h ?? '').trim()
      );
      return {
        sheetName: 'USER',
        headers: activeAuthSheetHeaders,
        rows: titleUserSheet.rows,
      };
    }
  }

  const usersSheet = await callGasBridge<{
    ok: boolean;
    exists?: boolean;
    headers?: string[];
    rows?: Array<Record<string, string>>;
  }>({ action: 'readSheet', sheetName: 'USERS' });

  if (userSheet.exists && (!usersSheet.rows || usersSheet.rows.length === 0)) {
    activeAuthSheetName = 'USER';
    activeAuthSheetHeaders = (userSheet.headers || []).map((h) => String(h ?? '').trim());
    return {
      sheetName: 'USER',
      headers: activeAuthSheetHeaders,
      rows: [],
    };
  }

  activeAuthSheetName = 'USERS';
  activeAuthSheetHeaders =
    usersSheet.headers && usersSheet.headers.length > 0
      ? usersSheet.headers.map((h) => String(h ?? '').trim())
      : [...SHEET_HEADERS.USERS];

  return {
    sheetName: 'USERS',
    headers: activeAuthSheetHeaders,
    rows: usersSheet.rows || [],
  };
}

export function extractSpreadsheetId(rawInput: string): string {
  const trimmed = rawInput.trim();
  if (!trimmed) return '';
  const urlMatch = /\/spreadsheets\/d\/([a-zA-Z0-9_-]{15,120})/.exec(trimmed);
  const candidate = urlMatch ? urlMatch[1] : trimmed;
  if (!/^[a-zA-Z0-9_-]{15,120}$/.test(candidate)) {
    throw new GoogleWorkspaceError(
      'INVALID_SPREADSHEET_ID',
      'Link atau ID Google Spreadsheet tidak valid. Gunakan URL Google Sheets (https://docs.google.com/spreadsheets/d/...) atau ID Spreadsheet yang benar.',
      400
    );
  }
  return candidate;
}

export function getPinnedSpreadsheetId(): string | null {
  ensureBootStateInitialized();
  return pinnedSpreadsheetId;
}

export function setPinnedSpreadsheetId(rawInput: string | null): string | null {
  ensureBootStateInitialized();
  const cleaned = rawInput ? extractSpreadsheetId(rawInput) : '';
  pinnedSpreadsheetId = cleaned || null;
  activeSpreadsheetId = pinnedSpreadsheetId;
  activeSpreadsheetUrl = pinnedSpreadsheetId
    ? `https://docs.google.com/spreadsheets/d/${pinnedSpreadsheetId}`
    : null;
  schemaVerified = false;
  missingSheetsCache = [...SHEET_NAMES];
  lastErrorMessage = null;
  dbInitPromise = null;
  invalidateSheetCache();
  savePersistedGasConfig();
  return pinnedSpreadsheetId;
}

export function validateGasWebAppUrl(rawUrl: string): string {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new GoogleWorkspaceError(
      'INVALID_GAS_URL',
      'Format URL Web App Google Apps Script tidak valid.',
      400
    );
  }
  if (parsed.protocol !== 'https:') {
    throw new GoogleWorkspaceError(
      'INVALID_GAS_URL',
      'URL Web App GAS wajib menggunakan HTTPS.',
      400
    );
  }
  if (parsed.username || parsed.password) {
    throw new GoogleWorkspaceError(
      'INVALID_GAS_URL',
      'URL tidak boleh mengandung kredensial.',
      400
    );
  }
  if (parsed.hostname !== 'script.google.com') {
    throw new GoogleWorkspaceError(
      'INVALID_GAS_URL',
      'Host URL harus script.google.com (URL Web App Deployment resmi Google Apps Script).',
      400
    );
  }
  if (!parsed.pathname.startsWith('/macros/s/') || !parsed.pathname.endsWith('/exec')) {
    throw new GoogleWorkspaceError(
      'INVALID_GAS_URL',
      'URL harus berupa Web App deployment resmi (/macros/s/.../exec).',
      400
    );
  }
  return parsed.toString();
}

export function setGasBridgeConfig(rawUrl: string, secret?: string): void {
  ensureBootStateInitialized();
  const safeUrl = validateGasWebAppUrl(rawUrl);
  hasRuntimeGasOverride = true;
  clearDisconnectedMarker();
  gasBridgeState = {
    url: safeUrl,
    secret:
      (secret || '').trim() ||
      (process.env.GAS_SHARED_SECRET || '').trim() ||
      getOrInitRuntimeSecret(),
  };
  activeSpreadsheetId = null;
  activeSpreadsheetUrl = null;
  schemaVerified = false;
  missingSheetsCache = [...SHEET_NAMES];
  lastErrorMessage = null;
  dbInitPromise = null;
  invalidateSheetCache();
  savePersistedGasConfig();
}

export function resetAllConnections(): void {
  ensureBootStateInitialized();
  hasRuntimeGasOverride = true;
  markExplicitlyDisconnected();
  gasBridgeState = null;
  pinnedSpreadsheetId = null;
  activeSpreadsheetId = null;
  activeSpreadsheetUrl = null;
  schemaVerified = false;
  missingSheetsCache = [...SHEET_NAMES];
  lastCheckedAt = null;
  lastErrorMessage = null;
  dbInitPromise = null;
  invalidateSheetCache();
  removePersistedGasConfig();
}

async function sleepMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function callGasBridge<T extends Record<string, unknown>>(
  payload: Record<string, unknown>
): Promise<T> {
  ensureBootStateInitialized();
  if (!gasBridgeState) {
    throw new GoogleWorkspaceError(
      'GAS_NOT_CONNECTED',
      'Konfigurasi koneksi Google Apps Script (GAS) pada sistem belum tersedia.',
      503
    );
  }
  const safeUrl = validateGasWebAppUrl(gasBridgeState.url);
  const bodyJson = JSON.stringify({
    spreadsheetId:
      payload.action !== 'recreateDatabase'
        ? pinnedSpreadsheetId || activeSpreadsheetId || undefined
        : undefined,
    ...payload,
    secret: gasBridgeState.secret,
  });

  const maxAttempts = 3;
  let lastErr: unknown;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const timeoutSignal =
        typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
          ? AbortSignal.timeout(25_000)
          : undefined;
      const resp = await fetch(safeUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        redirect: 'follow',
        ...(timeoutSignal ? { signal: timeoutSignal } : {}),
        body: bodyJson,
      });

      if (resp.url) {
        const finalHost = new URL(resp.url).hostname;
        if (
          finalHost !== 'script.google.com' &&
          finalHost !== 'script.googleusercontent.com'
        ) {
          throw new GoogleWorkspaceError(
            'GAS_REDIRECT_ERROR',
            'Redirect URL GAS tidak valid.',
            502
          );
        }
      }

      const text = await resp.text();
      let data: Record<string, unknown>;
      try {
        data = JSON.parse(text) as Record<string, unknown>;
      } catch {
        const parseErr = new GoogleWorkspaceError(
          'GAS_RESPONSE_ERROR',
          'Respons Web App GAS bukan JSON. Pastikan akses Web App diatur ke "Anyone" dan Execute as "Me".',
          502
        );
        if (attempt < maxAttempts) {
          lastErr = parseErr;
          await sleepMs(450 * attempt);
          continue;
        }
        throw parseErr;
      }

      if (!resp.ok || data.ok === false) {
        const rawErrMsg = String(
          data.error || `Gagal menjalankan perintah GAS (${resp.status}).`
        );
        if (rawErrMsg.toLowerCase().includes('unauthorized gas secret')) {
          const hasEnvSecret =
            envSecretProvided || Boolean((process.env.GAS_SHARED_SECRET || '').trim());
          const friendlySecretMsg = hasEnvSecret
            ? 'GAS_SHARED_SECRET tidak cocok dengan secret pada Web App Google Apps Script. Samakan nilai GAS_SHARED_SECRET di Variables and Secrets dengan DEFAULT_SHARED_SECRET / SIPEKA_GAS_SECRET pada Apps Script Anda.'
            : 'GAS_SHARED_SECRET belum diatur di server/Worker. Tambahkan GAS_SHARED_SECRET di Settings → Variables and Secrets (Cloudflare) atau Secrets (AI Studio) sesuai DEFAULT_SHARED_SECRET / SIPEKA_GAS_SECRET pada Apps Script Anda.';
          throw new GoogleWorkspaceError(
            'GAS_UNAUTHORIZED_SECRET',
            friendlySecretMsg,
            502
          );
        }
        const isTransientStatus = resp.status === 429 || resp.status >= 500;
        const execErr = new GoogleWorkspaceError('GAS_EXECUTION_ERROR', rawErrMsg, 502);
        if (isTransientStatus && attempt < maxAttempts) {
          lastErr = execErr;
          await sleepMs(450 * attempt);
          continue;
        }
        if (!isTransientStatus) {
          throw new GoogleWorkspaceError(
            'GAS_EXECUTION_NON_RETRYABLE',
            rawErrMsg,
            502
          );
        }
        throw execErr;
      }

      return data as T;
    } catch (err) {
      if (
        err instanceof GoogleWorkspaceError &&
        (err.code === 'GAS_REDIRECT_ERROR' ||
          err.code === 'GAS_NOT_CONNECTED' ||
          err.code === 'INVALID_GAS_URL' ||
          err.code === 'GAS_UNAUTHORIZED_SECRET' ||
          err.code === 'GAS_EXECUTION_NON_RETRYABLE')
      ) {
        throw err;
      }
      lastErr = err;
      if (attempt < maxAttempts) {
        await sleepMs(450 * attempt);
        continue;
      }
      if (err instanceof GoogleWorkspaceError) {
        throw err;
      }
      throw new GoogleWorkspaceError(
        'GAS_NETWORK_ERROR',
        err instanceof Error
          ? `Gagal menghubungi Web App GAS: ${err.message}`
          : 'Gagal menghubungi Web App Google Apps Script.',
        502
      );
    }
  }

  throw lastErr instanceof Error
    ? lastErr
    : new GoogleWorkspaceError(
        'GAS_NETWORK_ERROR',
        'Gagal menghubungi Web App Google Apps Script.',
        502
      );
}

export async function getGoogleConnectionStatus(): Promise<GoogleConnectionStatus> {
  ensureBootStateInitialized();
  const mode: GoogleConnectionStatus['mode'] = gasBridgeState?.url ? 'gas' : 'none';
  return {
    connected: mode === 'gas' && Boolean(activeSpreadsheetId) && schemaVerified,
    mode,
    spreadsheetId: activeSpreadsheetId,
    spreadsheetName: TARGET_SPREADSHEET_NAME,
    spreadsheetUrl: activeSpreadsheetId
      ? activeSpreadsheetUrl ||
        `https://docs.google.com/spreadsheets/d/${activeSpreadsheetId}`
      : null,
    dbFolderId: TARGET_DB_FOLDER_ID,
    photoFolderId: TARGET_PHOTO_FOLDER_ID,
    connectedLabel: mode === 'gas' ? 'Google Apps Script (Web App)' : null,
    sheetsReady: schemaVerified && missingSheetsCache.length === 0,
    missingSheets: missingSheetsCache,
    lastCheckedAt,
    errorMessage: lastErrorMessage,
  };
}

export async function recreateFreshDatabase(
  actorUsername = 'ADMIN'
): Promise<string> {
  ensureBootStateInitialized();
  pinnedSpreadsheetId = null;
  activeSpreadsheetId = null;
  activeSpreadsheetUrl = null;
  schemaVerified = false;
  missingSheetsCache = [...SHEET_NAMES];
  lastErrorMessage = null;
  dbInitPromise = null;
  return ensureDatabase(actorUsername, { forceNew: true });
}

export async function ensureDatabase(
  _actorUsername = 'SYSTEM',
  options?: { forceNew?: boolean }
): Promise<string> {
  ensureBootStateInitialized();
  const forceNew = Boolean(options?.forceNew);
  if (!forceNew && schemaVerified && activeSpreadsheetId) {
    return activeSpreadsheetId;
  }
  if (!forceNew && dbInitPromise) {
    await dbInitPromise;
    if (activeSpreadsheetId) return activeSpreadsheetId;
  }

  dbInitPromise = (async () => {
    try {
      const gasRes = await callGasBridge<{
        ok: boolean;
        spreadsheetId: string;
        spreadsheetUrl?: string;
      }>({
        action: forceNew ? 'recreateDatabase' : 'ensureDatabase',
        spreadsheetId: !forceNew && pinnedSpreadsheetId ? pinnedSpreadsheetId : undefined,
      });

      activeSpreadsheetId = gasRes.spreadsheetId;
      activeSpreadsheetUrl = gasRes.spreadsheetUrl || null;

      // Sync USER (prioritas) atau USERS between Sheet and runtime store via GAS
      const authSheet = await readAuthUsersSheetRows();

      if (authSheet.rows && authSheet.rows.length > 0) {
        const loadedUsers = mapSheetRowsToStoredUsers(authSheet.rows);
        if (loadedUsers.length > 0) {
          setRuntimeUsers(loadedUsers);
        }
      } else {
        const runtimeUsers = getRuntimeUsers();
        if (runtimeUsers.length > 0) {
          await callGasBridge({
            action: 'appendRows',
            sheetName: authSheet.sheetName,
            rows: runtimeUsers.map((u) => ({
              ID_User: u.idUser,
              Id: u.idUser,
              col_0: u.idUser,
              Username: u.username,
              name: u.username,
              col_1: u.username,
              Password_Hash: u.passwordHash,
              Password: u.passwordHash,
              col_2: u.passwordHash,
              Role: u.role,
              ID_Tim: u.idTim,
              Nama_Lengkap: u.namaLengkap,
              Must_Change_Password: u.mustChangePassword ? 'TRUE' : 'FALSE',
              Status_Aktif: u.statusAktif,
              'Created At': u.createdAt,
              'Created By': u.createdBy,
              'Updated At': u.updatedAt,
              'Updated By': u.updatedBy,
            })),
          });
        }
      }

      missingSheetsCache = [];
      schemaVerified = true;
      lastCheckedAt = nowIso();
      lastErrorMessage = null;
    } catch (err) {
      lastCheckedAt = nowIso();
      lastErrorMessage =
        err instanceof Error
          ? err.message
          : 'Gagal terhubung ke Google Apps Script Web App';
      throw err;
    } finally {
      dbInitPromise = null;
    }
  })();

  await dbInitPromise;
  return activeSpreadsheetId!;
}

export async function readSheetRows(
  sheetName: AnySheetName
): Promise<{ headers: string[]; rows: Array<Record<string, string>> }> {
  await ensureDatabase();
  const cacheKey = String(sheetName).trim().toUpperCase();
  const cached = sheetReadCache.get(cacheKey);
  if (cached && Date.now() < cached.expiresAt) {
    return cached.data;
  }

  const existingPromise = inFlightSheetReads.get(cacheKey);
  if (existingPromise) {
    return existingPromise;
  }

  const fetchPromise = (async () => {
    try {
      const res = await callGasBridge<{
        ok: boolean;
        headers: string[];
        rows: Array<Record<string, string>>;
      }>({ action: 'readSheet', sheetName });
      const data = {
        headers:
          res.headers ||
          (sheetName === 'USER' ? ['Id', 'name', ''] : SHEET_HEADERS[sheetName]),
        rows: res.rows || [],
      };
      const ttl = MASTER_SHEET_SET.has(cacheKey)
        ? MASTER_CACHE_TTL_MS
        : TRANSACTION_CACHE_TTL_MS;
      sheetReadCache.set(cacheKey, { expiresAt: Date.now() + ttl, data });
      return data;
    } finally {
      inFlightSheetReads.delete(cacheKey);
    }
  })();

  inFlightSheetReads.set(cacheKey, fetchPromise);
  return fetchPromise;
}

export async function appendSheetRows(
  sheetName: AnySheetName,
  rowObjects: Array<Record<string, string | number>>
): Promise<void> {
  await ensureDatabase();
  await callGasBridge({
    action: 'appendRows',
    sheetName,
    rows: rowObjects,
  });
  invalidateSheetCache(sheetName);
}

export async function updateSheetRowById(
  sheetName: AnySheetName,
  idColumn: string,
  idValue: string,
  patch: Record<string, string | number>
): Promise<boolean> {
  await ensureDatabase();
  const res = await callGasBridge<{ ok: boolean; updated?: boolean }>({
    action: 'updateRowById',
    sheetName,
    idColumn,
    idValue,
    patch,
  });
  invalidateSheetCache(sheetName);
  return Boolean(res.updated);
}

export async function replaceWorkOrderDetailRows(
  sheetName: 'DETAIL_PEKERJAAN' | 'DETAIL_MATERIAL',
  idWorkOrder: string,
  tahap: 'AWAL' | 'REALISASI',
  newRows: Array<Record<string, string | number>>
): Promise<void> {
  await ensureDatabase();
  await callGasBridge({
    action: 'replaceDetailRows',
    sheetName,
    idWorkOrder,
    tahap,
    rows: newRows,
  });
  invalidateSheetCache(sheetName);
}

export async function deleteSheetRowById(
  sheetName: SheetName,
  idColumn: string,
  idValue: string
): Promise<boolean> {
  await ensureDatabase();
  const res = await callGasBridge<{ ok: boolean; deleted?: boolean }>({
    action: 'deleteRowById',
    sheetName,
    idColumn,
    idValue,
  });
  invalidateSheetCache(sheetName);
  return Boolean(res.deleted);
}

export async function appendActivityLog(params: {
  username: string;
  role: string;
  aksi: string;
  entitas: string;
  idEntitas: string;
  detail: string;
}): Promise<void> {
  try {
    const ts = nowIso();
    const idLog = `LOG-${Date.now()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
    await appendSheetRows('LOG_AKTIVITAS', [
      {
        ID_Log: idLog,
        Waktu: ts,
        Username: params.username,
        Role: params.role,
        Aksi: params.aksi,
        Entitas: params.entitas,
        ID_Entitas: params.idEntitas,
        Detail: params.detail,
        'Created At': ts,
        'Created By': params.username,
        'Updated At': ts,
        'Updated By': params.username,
      },
    ]);
  } catch {
    // Non-fatal if logging fails before GAS connection is configured
  }
}

export async function ensureWorkOrderPhotoFolder(
  tanggalDDMMYYYY: string,
  nomorWo: string
): Promise<string> {
  const res = await callGasBridge<{ ok: boolean; folderId: string }>({
    action: 'ensurePhotoFolder',
    tanggal: tanggalDDMMYYYY,
    nomorWo,
  });
  return res.folderId;
}

export async function uploadPhotoToDrive(params: {
  buffer: Buffer;
  mimeType: string;
  fileName: string;
  folderId: string;
}): Promise<{ fileId: string; webViewLink: string }> {
  const res = await callGasBridge<{
    ok: boolean;
    fileId: string;
    webViewLink: string;
  }>({
    action: 'uploadPhoto',
    folderId: params.folderId,
    mimeType: params.mimeType,
    fileName: params.fileName,
    base64: params.buffer.toString('base64'),
  });
  return {
    fileId: res.fileId,
    webViewLink:
      res.webViewLink || `https://drive.google.com/file/d/${res.fileId}/view`,
  };
}

export async function fetchDrivePhotoMedia(fileId: string): Promise<{
  buffer: Buffer;
  contentType: string;
  fileName: string;
}> {
  if (!/^[a-zA-Z0-9_-]{10,120}$/.test(fileId)) {
    throw new GoogleWorkspaceError('INVALID_FILE_ID', 'ID file tidak valid.', 400);
  }
  const res = await callGasBridge<{
    ok: boolean;
    base64: string;
    contentType?: string;
    fileName?: string;
  }>({ action: 'fetchPhoto', fileId });
  return {
    buffer: Buffer.from(res.base64, 'base64'),
    contentType: res.contentType || 'image/jpeg',
    fileName: res.fileName || `${fileId}.jpg`,
  };
}
