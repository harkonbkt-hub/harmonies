import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import type { Role } from '../src/types/sipeka.ts';
import { DEFAULT_GAS_SHARED_SECRET } from './schema.ts';

export interface StoredUserRecord {
  idUser: string;
  username: string;
  passwordHash: string;
  role: Role;
  idTim: string;
  namaLengkap: string;
  mustChangePassword: boolean;
  statusAktif: 'Aktif' | 'Nonaktif';
  createdAt: string;
  createdBy: string;
  updatedAt: string;
  updatedBy: string;
}

export interface SessionPayload {
  jti: string;
  idUser: string;
  username: string;
  role: Role;
  idTim: string;
  exp: number;
}

export interface AuthenticatedRequest extends Request {
  authUser?: SessionPayload;
}

const SESSION_TTL_MS = 8 * 60 * 60 * 1000; // 8 hours
let fallbackRuntimeSessionSecret: string | null = null;
let runtimeSessionSecretOverride: string | null = null;
let runtimeGasSecretFallback: string | null = null;

export function setRuntimeAuthSecrets(secrets: {
  sessionSecret?: string;
  gasSecret?: string;
}): void {
  if (secrets.sessionSecret && secrets.sessionSecret.trim()) {
    runtimeSessionSecretOverride = secrets.sessionSecret.trim();
    process.env.SESSION_SECRET = runtimeSessionSecretOverride;
  }
  if (secrets.gasSecret && secrets.gasSecret.trim()) {
    runtimeGasSecretFallback = secrets.gasSecret.trim();
  }
}

function getSessionSecret(): string {
  const envSecret =
    runtimeSessionSecretOverride || (process.env.SESSION_SECRET || '').trim();
  if (envSecret) return envSecret;
  const gasSecret =
    runtimeGasSecretFallback ||
    (process.env.GAS_SHARED_SECRET || '').trim() ||
    DEFAULT_GAS_SHARED_SECRET;
  if (gasSecret) {
    return crypto
      .createHash('sha256')
      .update(`harmoni-session:${gasSecret}`)
      .digest('hex');
  }
  if (!fallbackRuntimeSessionSecret) {
    fallbackRuntimeSessionSecret = crypto.randomBytes(32).toString('hex');
  }
  return fallbackRuntimeSessionSecret;
}

const revokedJtis = new Set<string>();

// In-memory bootstrap/fallback store used before Google Sheets is connected
// or to keep initial claimed credentials ready to sync into USERS sheet.
const runtimeUsers = new Map<string, StoredUserRecord>();
let bootstrapClaimed = false;

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  if (!storedHash || !storedHash.includes(':')) return false;
  const [salt, keyHex] = storedHash.split(':');
  if (!salt || !keyHex) return false;
  try {
    const keyBuf = Buffer.from(keyHex, 'hex');
    const derived = crypto.scryptSync(password, salt, 64);
    if (keyBuf.length !== derived.length) return false;
    return crypto.timingSafeEqual(keyBuf, derived);
  } catch {
    return false;
  }
}

export function signSessionToken(user: {
  idUser: string;
  username: string;
  role: Role;
  idTim: string;
}): string {
  const payload: SessionPayload = {
    jti: crypto.randomUUID(),
    idUser: user.idUser,
    username: user.username,
    role: user.role,
    idTim: user.idTim,
    exp: Date.now() + SESSION_TTL_MS,
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sessionSecret = getSessionSecret();
  const sig = crypto
    .createHmac('sha256', sessionSecret)
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifySessionToken(token: string): SessionPayload | null {
  if (!token || !token.includes('.')) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(encoded)
    .digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length) return null;
  if (!crypto.timingSafeEqual(sigBuf, expBuf)) return null;

  try {
    const payload = JSON.parse(
      Buffer.from(encoded, 'base64url').toString('utf8')
    ) as SessionPayload;
    if (!payload.jti || !payload.username || !payload.role || !payload.exp) {
      return null;
    }
    if (Date.now() > payload.exp) return null;
    if (revokedJtis.has(payload.jti)) return null;
    return payload;
  } catch {
    return null;
  }
}

export function revokeSessionToken(token: string): void {
  const payload = verifySessionToken(token);
  if (payload) {
    revokedJtis.add(payload.jti);
  }
}

export function extractBearerToken(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    return authHeader.slice(7).trim();
  }
  const queryToken = req.query.token;
  if (typeof queryToken === 'string' && queryToken.length > 0) {
    return queryToken;
  }
  return null;
}

export function requireAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): void {
  const token = extractBearerToken(req);
  if (!token) {
    res.status(401).json({ error: 'Sesi tidak ditemukan. Silakan login terlebih dahulu.' });
    return;
  }
  const payload = verifySessionToken(token);
  if (!payload) {
    res.status(401).json({ error: 'Sesi telah kedaluwarsa atau tidak valid. Silakan login ulang.' });
    return;
  }
  req.authUser = payload;
  next();
}

export function requireRole(...allowedRoles: Role[]) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    if (!req.authUser) {
      res.status(401).json({ error: 'Autentikasi diperlukan.' });
      return;
    }
    if (!allowedRoles.includes(req.authUser.role)) {
      res.status(403).json({
        error: 'Akses ditolak. Peran Anda tidak memiliki izin untuk tindakan ini.',
      });
      return;
    }
    next();
  };
}

export function initUsersFromEnvIfPresent(): void {
  if (bootstrapClaimed || runtimeUsers.size > 0) return;
  const envAdminPass = (process.env.INITIAL_ADMIN_PASSWORD || '').trim();
  const envUserPass = (process.env.INITIAL_USER_PASSWORD || '').trim();
  if (!envAdminPass) return;

  const ts = new Date().toISOString();
  const userPass = envUserPass || envAdminPass;
  const adminHash = hashPassword(envAdminPass);
  const userHash = hashPassword(userPass);

  const defaults: StoredUserRecord[] = [
    {
      idUser: 'USR-01',
      username: 'HARKON01',
      passwordHash: userHash,
      role: 'Users',
      idTim: 'TIM-01',
      namaLengkap: 'Tim Lapangan HARKON 01',
      mustChangePassword: true,
      statusAktif: 'Aktif',
      createdAt: ts,
      createdBy: 'SYSTEM',
      updatedAt: ts,
      updatedBy: 'SYSTEM',
    },
    {
      idUser: 'USR-02',
      username: 'HARKON02',
      passwordHash: userHash,
      role: 'Users',
      idTim: 'TIM-02',
      namaLengkap: 'Tim Lapangan HARKON 02',
      mustChangePassword: true,
      statusAktif: 'Aktif',
      createdAt: ts,
      createdBy: 'SYSTEM',
      updatedAt: ts,
      updatedBy: 'SYSTEM',
    },
    {
      idUser: 'USR-03',
      username: 'Admin',
      passwordHash: adminHash,
      role: 'Admin',
      idTim: 'ALL',
      namaLengkap: 'Administrator HARMONI',
      mustChangePassword: false,
      statusAktif: 'Aktif',
      createdAt: ts,
      createdBy: 'SYSTEM',
      updatedAt: ts,
      updatedBy: 'SYSTEM',
    },
    {
      idUser: 'USR-04',
      username: 'Adm',
      passwordHash: userHash,
      role: 'Adm',
      idTim: 'ALL',
      namaLengkap: 'Pengawas & Rekapitulasi (Adm)',
      mustChangePassword: true,
      statusAktif: 'Aktif',
      createdAt: ts,
      createdBy: 'SYSTEM',
      updatedAt: ts,
      updatedBy: 'SYSTEM',
    },
  ];

  for (const u of defaults) {
    runtimeUsers.set(u.username.toLowerCase(), u);
  }
  bootstrapClaimed = true;
}

export function claimInitialPasswords(
  adminPassword: string,
  defaultUserPassword: string
): StoredUserRecord[] {
  const ts = new Date().toISOString();
  const adminHash = hashPassword(adminPassword);
  const userHash = hashPassword(defaultUserPassword);

  const users: StoredUserRecord[] = [
    {
      idUser: 'USR-01',
      username: 'HARKON01',
      passwordHash: userHash,
      role: 'Users',
      idTim: 'TIM-01',
      namaLengkap: 'Tim Lapangan HARKON 01',
      mustChangePassword: true,
      statusAktif: 'Aktif',
      createdAt: ts,
      createdBy: 'BOOTSTRAP',
      updatedAt: ts,
      updatedBy: 'BOOTSTRAP',
    },
    {
      idUser: 'USR-02',
      username: 'HARKON02',
      passwordHash: userHash,
      role: 'Users',
      idTim: 'TIM-02',
      namaLengkap: 'Tim Lapangan HARKON 02',
      mustChangePassword: true,
      statusAktif: 'Aktif',
      createdAt: ts,
      createdBy: 'BOOTSTRAP',
      updatedAt: ts,
      updatedBy: 'BOOTSTRAP',
    },
    {
      idUser: 'USR-03',
      username: 'Admin',
      passwordHash: adminHash,
      role: 'Admin',
      idTim: 'ALL',
      namaLengkap: 'Administrator HARMONI',
      mustChangePassword: false,
      statusAktif: 'Aktif',
      createdAt: ts,
      createdBy: 'BOOTSTRAP',
      updatedAt: ts,
      updatedBy: 'BOOTSTRAP',
    },
    {
      idUser: 'USR-04',
      username: 'Adm',
      passwordHash: userHash,
      role: 'Adm',
      idTim: 'ALL',
      namaLengkap: 'Pengawas & Rekapitulasi (Adm)',
      mustChangePassword: true,
      statusAktif: 'Aktif',
      createdAt: ts,
      createdBy: 'BOOTSTRAP',
      updatedAt: ts,
      updatedBy: 'BOOTSTRAP',
    },
  ];

  runtimeUsers.clear();
  for (const u of users) {
    runtimeUsers.set(u.username.toLowerCase(), u);
  }
  bootstrapClaimed = true;
  return users;
}

export function isBootstrapClaimed(): boolean {
  return bootstrapClaimed || runtimeUsers.size > 0;
}

export function setRuntimeUsers(users: StoredUserRecord[]): void {
  runtimeUsers.clear();
  for (const u of users) {
    runtimeUsers.set(u.username.toLowerCase(), u);
  }
  if (users.length > 0) {
    bootstrapClaimed = true;
  }
}

export function getRuntimeUsers(): StoredUserRecord[] {
  return Array.from(runtimeUsers.values());
}

export function getRuntimeUserByUsername(username: string): StoredUserRecord | undefined {
  return runtimeUsers.get(username.trim().toLowerCase());
}

export function upsertRuntimeUser(user: StoredUserRecord): void {
  runtimeUsers.set(user.username.trim().toLowerCase(), user);
  bootstrapClaimed = true;
}

export function hasEnvAdminPassword(): boolean {
  return Boolean((process.env.INITIAL_ADMIN_PASSWORD || '').trim());
}
