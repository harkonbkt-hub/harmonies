import crypto from 'node:crypto';
import express, { type Request, type Response } from 'express';
import type {
  AuthUser,
  DashboardSummary,
  DetailMaterialItem,
  DetailPekerjaanItem,
  LogAktivitas,
  ManagedUser,
  MasterJenisPekerjaan,
  MasterMaterial,
  MasterPenyulang,
  MasterTim,
  MasterUlp,
  RealisasiRecord,
  Role,
  WorkOrderFull,
  WorkOrderStatus,
} from '../src/types/sipeka.ts';
import {
  type AuthenticatedRequest,
  claimInitialPasswords,
  extractBearerToken,
  getRuntimeUserByUsername,
  getRuntimeUsers,
  hasEnvAdminPassword,
  hashPassword,
  isBootstrapClaimed,
  requireAuth,
  requireRole,
  revokeSessionToken,
  setRuntimeUsers,
  signSessionToken,
  upsertRuntimeUser,
  verifyPassword,
} from './auth.ts';
import {
  appendActivityLog,
  appendSheetRows,
  clearPersistedGasConfigOnly,
  deleteSheetRowById,
  ensureDatabase,
  extractSpreadsheetId,
  getActiveAuthSheetInfo,
  getDefaultGasWebAppUrl,
  getDefaultSpreadsheetId,
  getGasBridgeSecret,
  getGoogleConnectionStatus,
  getPinnedSpreadsheetId,
  GoogleWorkspaceError,
  invalidateSheetCache,
  mapSheetRowsToStoredUsers,
  readAuthUsersSheetRows,
  readSheetRows,
  recreateFreshDatabase,
  replaceWorkOrderDetailRows,
  resetAllConnections,
  setGasBridgeConfig,
  setPinnedSpreadsheetId,
  updateSheetRowById,
} from './googleWorkspace.ts';
import { generateGoogleAppsScriptCode } from './gasGenerator.ts';
import { nowIso } from './schema.ts';

// Idempotency cache for preventing duplicate Work Order submits on rapid clicks
const recentRequestCache = new Map<
  string,
  { workOrderId: string; createdAt: number }
>();

function cleanRecentRequestCache(): void {
  const cutoff = Date.now() - 2 * 60 * 1000;
  for (const [k, v] of recentRequestCache.entries()) {
    if (v.createdAt < cutoff) recentRequestCache.delete(k);
  }
}

function normalizeSheetDateToDdmmyyyy(raw: string): string {
  const cleaned = String(raw || '').replace(/^'/, '').trim();
  if (!cleaned) return '';
  if (/^\d{2}-\d{2}-\d{4}$/.test(cleaned)) {
    return cleaned;
  }
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(cleaned);
  if (iso) {
    return `${iso[3]}-${iso[2]}-${iso[1]}`;
  }
  const parsed = new Date(cleaned);
  if (!Number.isNaN(parsed.getTime())) {
    const dd = String(parsed.getDate()).padStart(2, '0');
    const mm = String(parsed.getMonth() + 1).padStart(2, '0');
    const yyyy = parsed.getFullYear();
    return `${dd}-${mm}-${yyyy}`;
  }
  return cleaned;
}

function toSheetPlainTextDate(raw: string): string {
  const normalized = normalizeSheetDateToDdmmyyyy(raw);
  if (!normalized) return '';
  return normalized.startsWith("'") ? normalized : `'${normalized}`;
}

function parseDdmmyyyyToTime(dateStr: string): number | null {
  const normalized = normalizeSheetDateToDdmmyyyy(dateStr);
  const m = /^(\d{2})-(\d{2})-(\d{4})$/.exec(normalized);
  if (!m) return null;
  const dd = Number(m[1]);
  const mm = Number(m[2]) - 1;
  const yyyy = Number(m[3]);
  const d = new Date(yyyy, mm, dd);
  if (Number.isNaN(d.getTime())) return null;
  return d.getTime();
}

function parseIsoOrDdmmyyyyToTime(dateStr: string): number | null {
  if (!dateStr) return null;
  const ddmmyyyy = parseDdmmyyyyToTime(dateStr);
  if (ddmmyyyy !== null) return ddmmyyyy;
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim());
  if (iso) {
    return new Date(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3])).getTime();
  }
  return null;
}

function normalizeJenisPekerjaan(raw: unknown): string {
  const val = String(raw || '').trim();
  if (!val || val.toLowerCase() === 'undefined' || val.toLowerCase() === 'null') {
    return 'Korektif';
  }
  const lower = val.toLowerCase();
  if (lower === 'preventive') return 'Preventive';
  return 'Korektif';
}

function parseJenisPekerjaanAndKeterangan(
  rawJenis: unknown,
  rawKeterangan: unknown
): { jenisPekerjaan: string; keterangan: string } {
  const directVal = String(rawJenis || '').trim();
  const direct =
    !directVal ||
    directVal.toLowerCase() === 'undefined' ||
    directVal.toLowerCase() === 'null'
      ? ''
      : normalizeJenisPekerjaan(directVal);

  const ket = String(rawKeterangan || '').trim();
  const match = /^\[Jenis:\s*(Korektif|Preventive)\]\s*(.*)$/is.exec(ket);
  if (match) {
    const tagVal =
      match[1].toLowerCase() === 'preventive' ? 'Preventive' : 'Korektif';
    return {
      jenisPekerjaan: direct || tagVal,
      keterangan: (match[2] || '').trim(),
    };
  }
  return {
    jenisPekerjaan: direct || 'Korektif',
    keterangan: ket,
  };
}

function handleRouteError(res: Response, err: unknown): void {
  if (err instanceof GoogleWorkspaceError) {
    res.status(err.status).json({ error: err.message, code: err.code });
    return;
  }
  const message =
    err instanceof Error ? err.message : 'Terjadi kesalahan pada server.';
  res.status(500).json({ error: message });
}

async function syncUsersFromSheetsIfAvailable(): Promise<void> {
  try {
    const status = await getGoogleConnectionStatus();
    if (status.mode === 'none') return;
    if (!status.connected) {
      await ensureDatabase('SYSTEM');
      return;
    }
    const authSheet = await readAuthUsersSheetRows();
    if (authSheet.rows.length > 0) {
      const loaded = mapSheetRowsToStoredUsers(authSheet.rows);
      if (loaded.length > 0) {
        setRuntimeUsers(loaded);
      }
    }
  } catch {
    // Ignore if Google isn't connected yet
  }
}

async function resolveTeamName(idTim: string): Promise<string> {
  if (!idTim || idTim === 'ALL') return 'Semua Tim';
  try {
    const { rows } = await readSheetRows('MASTER_TIM');
    const found = rows.find((r) => r['ID_Tim'] === idTim);
    if (found) return found['Nama_Tim'] || idTim;
  } catch {
    // fallback below
  }
  if (idTim === 'TIM-01') return 'Tim HARKON 01';
  if (idTim === 'TIM-02') return 'Tim HARKON 02';
  return idTim;
}

function nextId(prefix: string, existingIds: string[]): string {
  let maxNum = 0;
  for (const id of existingIds) {
    const m = new RegExp(`^${prefix}-(\\d+)$`).exec(id);
    if (m) {
      const n = parseInt(m[1], 10);
      if (n > maxNum) maxNum = n;
    }
  }
  return `${prefix}-${String(maxNum + 1).padStart(2, '0')}`;
}

export function createApiRouter(): express.Router {
  const router = express.Router();

  // ------------------------------------------------------------------
  // 1. AUTHENTICATION & FIRST-RUN BOOTSTRAP
  // ------------------------------------------------------------------
  router.get('/auth/bootstrap-status', async (_req: Request, res: Response) => {
    await syncUsersFromSheetsIfAvailable();
    const gStatus = await getGoogleConnectionStatus();
    const authInfo = getActiveAuthSheetInfo();
    res.json({
      needsBootstrap: !isBootstrapClaimed() && !hasEnvAdminPassword(),
      hasEnvAdminPassword: hasEnvAdminPassword(),
      gasMode: gStatus.mode,
      gasConnected: gStatus.connected,
      authSheetName: authInfo.sheetName,
      registeredUsersCount: getRuntimeUsers().length,
      spreadsheetId: gStatus.spreadsheetId,
      gasErrorMessage: gStatus.errorMessage,
    });
  });

  router.get('/auth/initial-gas-script', async (req: Request, res: Response) => {
    try {
      const gStatus = await getGoogleConnectionStatus();
      if (gStatus.connected && getRuntimeUsers().length > 0) {
        res.status(403).json({
          error: 'GAS sudah terhubung dan akun aktif. Login sebagai Admin untuk mengelola script GAS.',
        });
        return;
      }
      const secret = getGasBridgeSecret();
      const queryTarget =
        typeof req.query.spreadsheetId === 'string' && req.query.spreadsheetId.trim()
          ? extractSpreadsheetId(req.query.spreadsheetId)
          : null;
      const targetSpreadsheetId =
        queryTarget || getPinnedSpreadsheetId() || gStatus.spreadsheetId;
      const code = generateGoogleAppsScriptCode({
        spreadsheetId: targetSpreadsheetId,
        sharedSecret: secret,
      });
      res.json({
        code,
        filename: 'HARMONI_HARKON_GAS.gs',
        secret,
        dbFolderId: gStatus.dbFolderId,
        photoFolderId: gStatus.photoFolderId,
        spreadsheetId: targetSpreadsheetId,
        defaultGasUrl: getDefaultGasWebAppUrl(),
        defaultSpreadsheetId: getDefaultSpreadsheetId(),
      });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  router.post('/auth/connect-initial-gas', async (req: Request, res: Response) => {
    try {
      const currentStatus = await getGoogleConnectionStatus();
      if (currentStatus.connected && getRuntimeUsers().length > 0) {
        res.status(403).json({
          error: 'GAS sudah terhubung dan akun aktif. Login sebagai Admin untuk mengubah koneksi.',
        });
        return;
      }

      const webAppUrl = String(req.body?.webAppUrl || '').trim();
      const secret = req.body?.secret ? String(req.body.secret).trim() : undefined;
      const targetSpreadsheet = String(req.body?.spreadsheetTarget || '').trim();

      if (!webAppUrl) {
        res.status(400).json({ error: 'URL Web App GAS (/exec) wajib diisi.' });
        return;
      }

      setGasBridgeConfig(webAppUrl, secret);
      if (targetSpreadsheet) {
        setPinnedSpreadsheetId(targetSpreadsheet);
      } else {
        setPinnedSpreadsheetId(null);
      }

      try {
        await ensureDatabase('INITIAL_GAS_SETUP');
        if (getRuntimeUsers().length === 0) {
          const authSheet = await readAuthUsersSheetRows();
          const mapped = mapSheetRowsToStoredUsers(authSheet.rows);
          if (mapped.length > 0) {
            setRuntimeUsers(mapped);
          }
        }
      } catch (err) {
        clearPersistedGasConfigOnly();
        throw err;
      }

      const updatedStatus = await getGoogleConnectionStatus();
      const authInfo = getActiveAuthSheetInfo();
      res.json({
        ...updatedStatus,
        authSheetName: authInfo.sheetName,
        registeredUsersCount: getRuntimeUsers().length,
      });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  router.post('/auth/bootstrap', async (req: Request, res: Response) => {
    await syncUsersFromSheetsIfAvailable();
    if (isBootstrapClaimed() || hasEnvAdminPassword()) {
      res.status(409).json({
        error: 'Konfigurasi password awal sudah dilakukan dan terkunci.',
      });
      return;
    }
    const adminPassword = String(req.body?.adminPassword || '');
    const defaultUserPassword = String(req.body?.defaultUserPassword || '');
    if (adminPassword.length < 6 || defaultUserPassword.length < 6) {
      res.status(400).json({
        error: 'Password awal Admin dan User minimal harus 6 karakter.',
      });
      return;
    }

    const users = claimInitialPasswords(adminPassword, defaultUserPassword);
    // If Google is already connected, persist immediately to USER/USERS sheet if empty
    try {
      const status = await getGoogleConnectionStatus();
      if (status.mode !== 'none') {
        await ensureDatabase('BOOTSTRAP');
        const authSheet = await readAuthUsersSheetRows();
        if (authSheet.rows.length === 0) {
          await appendSheetRows(
            authSheet.sheetName,
            users.map((u) => ({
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
            }))
          );
        }
      }
    } catch {
      // Saved in runtime store until Google Workspace is connected
    }

    res.status(201).json({
      message: 'Konfigurasi password awal berhasil disimpan. Silakan login.',
    });
  });

  router.post('/auth/login', async (req: Request, res: Response) => {
    try {
      await syncUsersFromSheetsIfAvailable();
      const username = String(req.body?.username || '').trim();
      const password = String(req.body?.password || '');

      if (!username || !password) {
        res.status(400).json({ error: 'Username dan password wajib diisi.' });
        return;
      }

      if (!isBootstrapClaimed() && !hasEnvAdminPassword()) {
        const gStatus = await getGoogleConnectionStatus();
        if (gStatus.mode === 'none') {
          res.status(400).json({
            error:
              'Spreadsheet & GAS belum terhubung. Klik "Hubungkan Spreadsheet & GAS (Sheet USER)" di bawah tombol masuk untuk mengaktifkan login dari sheet USER.',
          });
          return;
        }
        if (!gStatus.connected) {
          res.status(400).json({
            error:
              gStatus.errorMessage ||
              'Koneksi GAS belum berhasil membaca Spreadsheet. Periksa URL Web App GAS atau ID Spreadsheet.',
          });
          return;
        }
        res.status(400).json({
          error:
            'Belum ada baris akun pada sheet USER atau USERS di Spreadsheet yang terhubung.',
        });
        return;
      }

      const user = getRuntimeUserByUsername(username);
      if (!user || !verifyPassword(password, user.passwordHash)) {
        res.status(401).json({ error: 'Username atau password salah.' });
        return;
      }

      if (user.statusAktif !== 'Aktif') {
        res.status(403).json({
          error: 'Akun Anda berstatus Nonaktif. Hubungi Administrator.',
        });
        return;
      }

      // Check if user's team is active (for Users role)
      let namaTim = await resolveTeamName(user.idTim);
      if (user.role === 'Users') {
        try {
          const status = await getGoogleConnectionStatus();
          if (status.connected) {
            const { rows: timRows } = await readSheetRows('MASTER_TIM');
            const timRow = timRows.find(
              (t) =>
                t['ID_Tim'] === user.idTim ||
                t['Username'].toLowerCase() === user.username.toLowerCase()
            );
            if (timRow) {
              if (timRow['Status_Aktif'] === 'Nonaktif') {
                res.status(403).json({
                  error: 'Tim Anda sedang dinonaktifkan. Hubungi Administrator.',
                });
                return;
              }
              namaTim = timRow['Nama_Tim'] || namaTim;
            }
          }
        } catch {
          // ignore if Google not connected yet
        }
      }

      const token = signSessionToken({
        idUser: user.idUser,
        username: user.username,
        role: user.role,
        idTim: user.idTim,
      });

      const authUser: AuthUser = {
        idUser: user.idUser,
        username: user.username,
        role: user.role,
        idTim: user.idTim,
        namaTim,
        namaLengkap: user.namaLengkap,
        mustChangePassword: user.mustChangePassword,
      };

      await appendActivityLog({
        username: user.username,
        role: user.role,
        aksi: 'LOGIN',
        entitas: 'USERS',
        idEntitas: user.idUser,
        detail: `User ${user.username} berhasil login ke sistem`,
      });

      res.json({ token, user: authUser });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  router.post(
    '/auth/change-password',
    requireAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        await syncUsersFromSheetsIfAvailable();
        const currentPassword = String(req.body?.currentPassword || '');
        const newPassword = String(req.body?.newPassword || '');
        if (newPassword.length < 6) {
          res.status(400).json({ error: 'Password baru minimal 6 karakter.' });
          return;
        }
        const user = getRuntimeUserByUsername(req.authUser!.username);
        if (!user) {
          res.status(404).json({ error: 'Akun pengguna tidak ditemukan.' });
          return;
        }
        if (!verifyPassword(currentPassword, user.passwordHash)) {
          res.status(400).json({ error: 'Password saat ini tidak sesuai.' });
          return;
        }
        if (currentPassword === newPassword) {
          res.status(400).json({
            error: 'Password baru tidak boleh sama dengan password lama.',
          });
          return;
        }

        const newHash = hashPassword(newPassword);
        const ts = nowIso();
        const updated = {
          ...user,
          passwordHash: newHash,
          mustChangePassword: false,
          updatedAt: ts,
          updatedBy: user.username,
        };
        upsertRuntimeUser(updated);

        try {
          const status = await getGoogleConnectionStatus();
          if (status.mode !== 'none') {
            const { sheetName } = getActiveAuthSheetInfo();
            await updateSheetRowById(sheetName, 'ID_User', user.idUser, {
              Password_Hash: newHash,
              Password: newHash,
              password: newHash,
              col_2: newHash,
              Must_Change_Password: 'FALSE',
              'Updated At': ts,
              'Updated By': user.username,
            });
            await appendActivityLog({
              username: user.username,
              role: user.role,
              aksi: 'UBAH_PASSWORD',
              entitas: sheetName,
              idEntitas: user.idUser,
              detail: `User ${user.username} memperbarui password`,
            });
          }
        } catch {
          // Runtime updated; sheet updates when connected
        }

        res.json({
          message: 'Password berhasil diperbarui.',
          mustChangePassword: false,
        });
      } catch (err) {
        handleRouteError(res, err);
      }
    }
  );

  router.post(
    '/auth/logout',
    requireAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      const token = extractBearerToken(req);
      if (token) revokeSessionToken(token);
      await appendActivityLog({
        username: req.authUser!.username,
        role: req.authUser!.role,
        aksi: 'LOGOUT',
        entitas: 'USERS',
        idEntitas: req.authUser!.idUser,
        detail: `User ${req.authUser!.username} logout`,
      });
      res.json({ message: 'Berhasil keluar dari sistem.' });
    }
  );

  router.get('/auth/me', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    await syncUsersFromSheetsIfAvailable();
    const user = getRuntimeUserByUsername(req.authUser!.username);
    if (!user) {
      res.status(404).json({ error: 'Pengguna tidak ditemukan.' });
      return;
    }
    const namaTim = await resolveTeamName(user.idTim);
    res.json({
      user: {
        idUser: user.idUser,
        username: user.username,
        role: user.role,
        idTim: user.idTim,
        namaTim,
        namaLengkap: user.namaLengkap,
        mustChangePassword: user.mustChangePassword,
      } satisfies AuthUser,
    });
  });

  // ------------------------------------------------------------------
  // 2. GOOGLE DRIVE & SPREADSHEET CONNECTION STATUS
  // ------------------------------------------------------------------
  router.get('/google/status', requireAuth, async (_req: Request, res: Response) => {
    try {
      const current = await getGoogleConnectionStatus();
      if (current.mode === 'gas' && !current.connected) {
        try {
          await ensureDatabase('SYSTEM');
        } catch {
          // status will expose errorMessage
        }
      }
      res.json(await getGoogleConnectionStatus());
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  router.get(
    '/google/gas-script',
    requireAuth,
    requireRole('Admin'),
    async (req: Request, res: Response) => {
      try {
        const status = await getGoogleConnectionStatus();
        const secret = getGasBridgeSecret();
        const queryTarget =
          typeof req.query.spreadsheetId === 'string' && req.query.spreadsheetId.trim()
            ? extractSpreadsheetId(req.query.spreadsheetId)
            : null;
        const targetSpreadsheetId =
          queryTarget || getPinnedSpreadsheetId() || status.spreadsheetId;
        const code = generateGoogleAppsScriptCode({
          spreadsheetId: targetSpreadsheetId,
          sharedSecret: secret,
        });
        res.json({
          code,
          filename: 'HARMONI_HARKON_GAS.gs',
          secret,
          dbFolderId: status.dbFolderId,
          photoFolderId: status.photoFolderId,
          spreadsheetId: targetSpreadsheetId,
          defaultGasUrl: getDefaultGasWebAppUrl(),
          defaultSpreadsheetId: getDefaultSpreadsheetId(),
        });
      } catch (err) {
        handleRouteError(res, err);
      }
    }
  );

  router.post(
    '/google/connect-gas',
    requireAuth,
    requireRole('Admin'),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const webAppUrl = String(req.body?.webAppUrl || '').trim();
        const secret = req.body?.secret ? String(req.body.secret).trim() : undefined;
        const forceNew = Boolean(req.body?.forceNew);
        const targetSpreadsheet = String(req.body?.spreadsheetTarget || '').trim();

        setGasBridgeConfig(webAppUrl, secret);
        if (!forceNew && targetSpreadsheet) {
          setPinnedSpreadsheetId(targetSpreadsheet);
        } else {
          setPinnedSpreadsheetId(null);
        }

        if (forceNew) {
          await recreateFreshDatabase(req.authUser!.username);
        } else {
          await ensureDatabase(req.authUser!.username);
        }
        await appendActivityLog({
          username: req.authUser!.username,
          role: req.authUser!.role,
          aksi: forceNew ? 'BENTUK_DATABASE_BARU' : 'KONEKSI_GAS',
          entitas: 'KONFIGURASI',
          idEntitas: 'GAS_WEBAPP',
          detail: forceNew
            ? 'Terhubung via Google Apps Script dan membentuk Spreadsheet database baru'
            : targetSpreadsheet
            ? `Terhubung ke Spreadsheet target (${getPinnedSpreadsheetId()}) via Google Apps Script`
            : 'Terhubung ke Google Drive & Spreadsheet melalui Google Apps Script Web App',
        });
        res.json(await getGoogleConnectionStatus());
      } catch (err) {
        handleRouteError(res, err);
      }
    }
  );

  router.post(
    '/google/spreadsheet-target',
    requireAuth,
    requireRole('Admin'),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const targetSpreadsheet = String(req.body?.spreadsheetTarget || '').trim();
        if (!targetSpreadsheet) {
          res.status(400).json({
            error: 'Masukkan link atau ID Google Spreadsheet target.',
          });
          return;
        }
        const parsedId = setPinnedSpreadsheetId(targetSpreadsheet);
        const status = await getGoogleConnectionStatus();
        if (status.mode === 'gas') {
          await ensureDatabase(req.authUser!.username);
          await appendActivityLog({
            username: req.authUser!.username,
            role: req.authUser!.role,
            aksi: 'GANTI_SPREADSHEET',
            entitas: 'KONFIGURASI',
            idEntitas: parsedId || '',
            detail: `Mengganti target Spreadsheet ke ID ${parsedId}`,
          });
        }
        res.json(await getGoogleConnectionStatus());
      } catch (err) {
        handleRouteError(res, err);
      }
    }
  );

  router.post(
    '/google/sync',
    requireAuth,
    requireRole('Admin'),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        invalidateSheetCache();
        await ensureDatabase(req.authUser!.username);
        await syncUsersFromSheetsIfAvailable();
        await appendActivityLog({
          username: req.authUser!.username,
          role: req.authUser!.role,
          aksi: 'SINKRON_DATABASE',
          entitas: 'KONFIGURASI',
          idEntitas: 'SPREADSHEET_SCHEMA',
          detail: 'Verifikasi struktur 12 sheet, sheet USER, & folder via Google Apps Script',
        });
        res.json(await getGoogleConnectionStatus());
      } catch (err) {
        handleRouteError(res, err);
      }
    }
  );

  router.post(
    '/google/disconnect',
    requireAuth,
    requireRole('Admin'),
    async (_req: AuthenticatedRequest, res: Response) => {
      resetAllConnections();
      res.json(await getGoogleConnectionStatus());
    }
  );

  router.post(
    '/google/reset-connections',
    requireAuth,
    requireRole('Admin'),
    async (_req: AuthenticatedRequest, res: Response) => {
      resetAllConnections();
      res.json(await getGoogleConnectionStatus());
    }
  );

  router.post(
    '/google/recreate-database',
    requireAuth,
    requireRole('Admin'),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const webAppUrl = req.body?.webAppUrl
          ? String(req.body.webAppUrl).trim()
          : '';
        const secret = req.body?.secret ? String(req.body.secret).trim() : undefined;

        if (webAppUrl) {
          setGasBridgeConfig(webAppUrl, secret);
        }

        const newId = await recreateFreshDatabase(req.authUser!.username);
        await appendActivityLog({
          username: req.authUser!.username,
          role: req.authUser!.role,
          aksi: 'BENTUK_DATABASE_BARU',
          entitas: 'KONFIGURASI',
          idEntitas: newId,
          detail: `Membentuk Spreadsheet database baru (${newId}) dengan 12 sheet & verifikasi folder foto melalui GAS`,
        });
        res.json(await getGoogleConnectionStatus());
      } catch (err) {
        handleRouteError(res, err);
      }
    }
  );

  // ------------------------------------------------------------------
  // 3. MASTER DATA (READ FOR ALL AUTHED, WRITE FOR ADMIN ONLY)
  // ------------------------------------------------------------------
  router.get('/masters/all', requireAuth, async (_req: Request, res: Response) => {
    try {
      const [timRes, ulpRes, penyulangRes, pekerjaanRes, materialRes] =
        await Promise.all([
          readSheetRows('MASTER_TIM'),
          readSheetRows('MASTER_ULP'),
          readSheetRows('MASTER_PENYULANG'),
          readSheetRows('MASTER_JENIS_PEKERJAAN'),
          readSheetRows('MASTER_MATERIAL'),
        ]);

      const tim: MasterTim[] = timRes.rows.map((r) => ({
        idTim: r['ID_Tim'],
        namaTim: r['Nama_Tim'],
        username: r['Username'],
        statusAktif: r['Status_Aktif'] === 'Nonaktif' ? 'Nonaktif' : 'Aktif',
        createdAt: r['Created At'],
        createdBy: r['Created By'],
        updatedAt: r['Updated At'],
        updatedBy: r['Updated By'],
      }));

      const ulp: MasterUlp[] = ulpRes.rows.map((r) => ({
        idUlp: r['ID_ULP'],
        namaUlp: r['Nama_ULP'],
        keterangan: r['Keterangan'],
        statusAktif: r['Status_Aktif'] === 'Nonaktif' ? 'Nonaktif' : 'Aktif',
        createdAt: r['Created At'],
        createdBy: r['Created By'],
        updatedAt: r['Updated At'],
        updatedBy: r['Updated By'],
      }));

      const penyulang: MasterPenyulang[] = penyulangRes.rows.map((r) => ({
        idPenyulang: r['ID_Penyulang'],
        namaPenyulang: r['Nama_Penyulang'],
        idUlp: r['ID_ULP'],
        namaUlp: r['Nama_ULP'],
        keterangan: r['Keterangan'],
        statusAktif: r['Status_Aktif'] === 'Nonaktif' ? 'Nonaktif' : 'Aktif',
        createdAt: r['Created At'],
        createdBy: r['Created By'],
        updatedAt: r['Updated At'],
        updatedBy: r['Updated By'],
      }));

      const jenisPekerjaan: MasterJenisPekerjaan[] = pekerjaanRes.rows.map((r) => ({
        idPekerjaan: r['ID_Pekerjaan'],
        namaJenisPekerjaan: r['Nama_Jenis_Pekerjaan'],
        satuan: r['Satuan'],
        hargaSatuan: Number(r['Harga_Satuan'] || 0),
        keterangan: r['Keterangan'],
        statusAktif: r['Status_Aktif'] === 'Nonaktif' ? 'Nonaktif' : 'Aktif',
        createdAt: r['Created At'],
        createdBy: r['Created By'],
        updatedAt: r['Updated At'],
        updatedBy: r['Updated By'],
      }));

      const material: MasterMaterial[] = materialRes.rows.map((r) => ({
        idMaterial: r['ID_Material'],
        idPekerjaan: String(r['ID_Pekerjaan'] ?? r['id_pekerjaan'] ?? '').trim(),
        namaMaterial: r['Nama_Material'],
        satuan: r['Satuan'],
        hargaSatuan: Number(r['Harga_Satuan'] || 0),
        keterangan: r['Keterangan'],
        statusAktif: r['Status_Aktif'] === 'Nonaktif' ? 'Nonaktif' : 'Aktif',
        createdAt: r['Created At'],
        createdBy: r['Created By'],
        updatedAt: r['Updated At'],
        updatedBy: r['Updated By'],
      }));

      res.json({ tim, ulp, penyulang, jenisPekerjaan, material });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  router.post(
    '/masters/:type',
    requireAuth,
    requireRole('Admin'),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const type = req.params.type;
        const actor = req.authUser!.username;
        const ts = nowIso();
        const body = req.body || {};

        if (type === 'tim') {
          const namaTim = String(body.namaTim || '').trim();
          const username = String(body.username || '').trim();
          if (!namaTim) {
            res.status(400).json({ error: 'Nama Tim wajib diisi.' });
            return;
          }
          const { rows } = await readSheetRows('MASTER_TIM');
          const idTim = nextId(
            'TIM',
            rows.map((r) => r['ID_Tim'])
          );
          await appendSheetRows('MASTER_TIM', [
            {
              ID_Tim: idTim,
              Nama_Tim: namaTim,
              Username: username,
              Status_Aktif: body.statusAktif === 'Nonaktif' ? 'Nonaktif' : 'Aktif',
              'Created At': ts,
              'Created By': actor,
              'Updated At': ts,
              'Updated By': actor,
            },
          ]);
          await appendActivityLog({
            username: actor,
            role: req.authUser!.role,
            aksi: 'TAMBAH_MASTER',
            entitas: 'MASTER_TIM',
            idEntitas: idTim,
            detail: `Menambah Tim ${namaTim} (${username})`,
          });
          res.status(201).json({ id: idTim });
          return;
        }

        if (type === 'ulp') {
          const namaUlp = String(body.namaUlp || '').trim();
          if (!namaUlp) {
            res.status(400).json({ error: 'Nama ULP wajib diisi.' });
            return;
          }
          const { rows } = await readSheetRows('MASTER_ULP');
          const idUlp = nextId(
            'ULP',
            rows.map((r) => r['ID_ULP'])
          );
          await appendSheetRows('MASTER_ULP', [
            {
              ID_ULP: idUlp,
              Nama_ULP: namaUlp,
              Keterangan: String(body.keterangan || '').trim(),
              Status_Aktif: body.statusAktif === 'Nonaktif' ? 'Nonaktif' : 'Aktif',
              'Created At': ts,
              'Created By': actor,
              'Updated At': ts,
              'Updated By': actor,
            },
          ]);
          await appendActivityLog({
            username: actor,
            role: req.authUser!.role,
            aksi: 'TAMBAH_MASTER',
            entitas: 'MASTER_ULP',
            idEntitas: idUlp,
            detail: `Menambah ULP ${namaUlp}`,
          });
          res.status(201).json({ id: idUlp });
          return;
        }

        if (type === 'penyulang') {
          const namaPenyulang = String(body.namaPenyulang || '').trim();
          const idUlp = String(body.idUlp || '').trim();
          if (!namaPenyulang || !idUlp) {
            res.status(400).json({ error: 'Nama Penyulang dan ULP wajib diisi.' });
            return;
          }
          const { rows: ulpRows } = await readSheetRows('MASTER_ULP');
          const ulpRow = ulpRows.find((u) => u['ID_ULP'] === idUlp);
          const { rows } = await readSheetRows('MASTER_PENYULANG');
          const idPenyulang = nextId(
            'PYL',
            rows.map((r) => r['ID_Penyulang'])
          );
          await appendSheetRows('MASTER_PENYULANG', [
            {
              ID_Penyulang: idPenyulang,
              Nama_Penyulang: namaPenyulang,
              ID_ULP: idUlp,
              Nama_ULP: ulpRow?.['Nama_ULP'] || '',
              Keterangan: String(body.keterangan || '').trim(),
              Status_Aktif: body.statusAktif === 'Nonaktif' ? 'Nonaktif' : 'Aktif',
              'Created At': ts,
              'Created By': actor,
              'Updated At': ts,
              'Updated By': actor,
            },
          ]);
          await appendActivityLog({
            username: actor,
            role: req.authUser!.role,
            aksi: 'TAMBAH_MASTER',
            entitas: 'MASTER_PENYULANG',
            idEntitas: idPenyulang,
            detail: `Menambah Penyulang ${namaPenyulang}`,
          });
          res.status(201).json({ id: idPenyulang });
          return;
        }

        if (type === 'pekerjaan') {
          const nama = String(body.namaJenisPekerjaan || '').trim();
          const satuan = String(body.satuan || '').trim();
          const hargaSatuan = Number(body.hargaSatuan);
          if (!nama || !satuan || Number.isNaN(hargaSatuan) || hargaSatuan < 0) {
            res.status(400).json({
              error: 'Nama Jenis Pekerjaan, Satuan, dan Harga Satuan valid wajib diisi.',
            });
            return;
          }
          const { rows } = await readSheetRows('MASTER_JENIS_PEKERJAAN');
          const idPekerjaan = nextId(
            'PKJ',
            rows.map((r) => r['ID_Pekerjaan'])
          );
          await appendSheetRows('MASTER_JENIS_PEKERJAAN', [
            {
              ID_Pekerjaan: idPekerjaan,
              Nama_Jenis_Pekerjaan: nama,
              Satuan: satuan,
              Harga_Satuan: hargaSatuan,
              Keterangan: String(body.keterangan || '').trim(),
              Status_Aktif: body.statusAktif === 'Nonaktif' ? 'Nonaktif' : 'Aktif',
              'Created At': ts,
              'Created By': actor,
              'Updated At': ts,
              'Updated By': actor,
            },
          ]);
          await appendActivityLog({
            username: actor,
            role: req.authUser!.role,
            aksi: 'TAMBAH_MASTER',
            entitas: 'MASTER_JENIS_PEKERJAAN',
            idEntitas: idPekerjaan,
            detail: `Menambah Jenis Pekerjaan ${nama} (Rp ${hargaSatuan})`,
          });
          res.status(201).json({ id: idPekerjaan });
          return;
        }

        if (type === 'material') {
          const nama = String(body.namaMaterial || '').trim();
          const satuan = String(body.satuan || '').trim();
          const hargaSatuan = Number(body.hargaSatuan);
          if (!nama || !satuan || Number.isNaN(hargaSatuan) || hargaSatuan < 0) {
            res.status(400).json({
              error: 'Nama Material, Satuan, dan Harga Satuan valid wajib diisi.',
            });
            return;
          }
          const { rows } = await readSheetRows('MASTER_MATERIAL');
          const idMaterial = nextId(
            'MAT',
            rows.map((r) => r['ID_Material'])
          );
          await appendSheetRows('MASTER_MATERIAL', [
            {
              ID_Material: idMaterial,
              ID_Pekerjaan: String(body.idPekerjaan || '').trim(),
              Nama_Material: nama,
              Satuan: satuan,
              Harga_Satuan: hargaSatuan,
              Keterangan: String(body.keterangan || '').trim(),
              Status_Aktif: body.statusAktif === 'Nonaktif' ? 'Nonaktif' : 'Aktif',
              'Created At': ts,
              'Created By': actor,
              'Updated At': ts,
              'Updated By': actor,
            },
          ]);
          await appendActivityLog({
            username: actor,
            role: req.authUser!.role,
            aksi: 'TAMBAH_MASTER',
            entitas: 'MASTER_MATERIAL',
            idEntitas: idMaterial,
            detail: `Menambah Material ${nama} (Rp ${hargaSatuan})`,
          });
          res.status(201).json({ id: idMaterial });
          return;
        }

        res.status(400).json({ error: 'Tipe master data tidak dikenali.' });
      } catch (err) {
        handleRouteError(res, err);
      }
    }
  );

  router.put(
    '/masters/:type/:id',
    requireAuth,
    requireRole('Admin'),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const type = req.params.type;
        const id = req.params.id;
        const actor = req.authUser!.username;
        const ts = nowIso();
        const body = req.body || {};

        if (type === 'tim') {
          const ok = await updateSheetRowById('MASTER_TIM', 'ID_Tim', id, {
            Nama_Tim: String(body.namaTim || '').trim(),
            Username: String(body.username || '').trim(),
            Status_Aktif: body.statusAktif === 'Nonaktif' ? 'Nonaktif' : 'Aktif',
            'Updated At': ts,
            'Updated By': actor,
          });
          if (!ok) {
            res.status(404).json({ error: 'Data Tim tidak ditemukan.' });
            return;
          }
          await appendActivityLog({
            username: actor,
            role: req.authUser!.role,
            aksi: 'UBAH_MASTER',
            entitas: 'MASTER_TIM',
            idEntitas: id,
            detail: `Memperbarui Tim ${body.namaTim}`,
          });
          res.json({ message: 'Data Tim berhasil diperbarui.' });
          return;
        }

        if (type === 'ulp') {
          const ok = await updateSheetRowById('MASTER_ULP', 'ID_ULP', id, {
            Nama_ULP: String(body.namaUlp || '').trim(),
            Keterangan: String(body.keterangan || '').trim(),
            Status_Aktif: body.statusAktif === 'Nonaktif' ? 'Nonaktif' : 'Aktif',
            'Updated At': ts,
            'Updated By': actor,
          });
          if (!ok) {
            res.status(404).json({ error: 'Data ULP tidak ditemukan.' });
            return;
          }
          await appendActivityLog({
            username: actor,
            role: req.authUser!.role,
            aksi: 'UBAH_MASTER',
            entitas: 'MASTER_ULP',
            idEntitas: id,
            detail: `Memperbarui ULP ${body.namaUlp}`,
          });
          res.json({ message: 'Data ULP berhasil diperbarui.' });
          return;
        }

        if (type === 'penyulang') {
          const { rows: ulpRows } = await readSheetRows('MASTER_ULP');
          const ulpRow = ulpRows.find((u) => u['ID_ULP'] === String(body.idUlp || ''));
          const ok = await updateSheetRowById('MASTER_PENYULANG', 'ID_Penyulang', id, {
            Nama_Penyulang: String(body.namaPenyulang || '').trim(),
            ID_ULP: String(body.idUlp || '').trim(),
            Nama_ULP: ulpRow?.['Nama_ULP'] || '',
            Keterangan: String(body.keterangan || '').trim(),
            Status_Aktif: body.statusAktif === 'Nonaktif' ? 'Nonaktif' : 'Aktif',
            'Updated At': ts,
            'Updated By': actor,
          });
          if (!ok) {
            res.status(404).json({ error: 'Data Penyulang tidak ditemukan.' });
            return;
          }
          await appendActivityLog({
            username: actor,
            role: req.authUser!.role,
            aksi: 'UBAH_MASTER',
            entitas: 'MASTER_PENYULANG',
            idEntitas: id,
            detail: `Memperbarui Penyulang ${body.namaPenyulang}`,
          });
          res.json({ message: 'Data Penyulang berhasil diperbarui.' });
          return;
        }

        if (type === 'pekerjaan') {
          const hargaSatuan = Number(body.hargaSatuan);
          if (Number.isNaN(hargaSatuan) || hargaSatuan < 0) {
            res.status(400).json({ error: 'Harga satuan tidak valid.' });
            return;
          }
          const ok = await updateSheetRowById(
            'MASTER_JENIS_PEKERJAAN',
            'ID_Pekerjaan',
            id,
            {
              Nama_Jenis_Pekerjaan: String(body.namaJenisPekerjaan || '').trim(),
              Satuan: String(body.satuan || '').trim(),
              Harga_Satuan: hargaSatuan,
              Keterangan: String(body.keterangan || '').trim(),
              Status_Aktif: body.statusAktif === 'Nonaktif' ? 'Nonaktif' : 'Aktif',
              'Updated At': ts,
              'Updated By': actor,
            }
          );
          if (!ok) {
            res.status(404).json({ error: 'Data Jenis Pekerjaan tidak ditemukan.' });
            return;
          }
          await appendActivityLog({
            username: actor,
            role: req.authUser!.role,
            aksi: 'UBAH_MASTER',
            entitas: 'MASTER_JENIS_PEKERJAAN',
            idEntitas: id,
            detail: `Memperbarui Jenis Pekerjaan ${body.namaJenisPekerjaan} (Rp ${hargaSatuan})`,
          });
          res.json({ message: 'Data Jenis Pekerjaan berhasil diperbarui.' });
          return;
        }

        if (type === 'material') {
          const hargaSatuan = Number(body.hargaSatuan);
          if (Number.isNaN(hargaSatuan) || hargaSatuan < 0) {
            res.status(400).json({ error: 'Harga satuan tidak valid.' });
            return;
          }
          const ok = await updateSheetRowById('MASTER_MATERIAL', 'ID_Material', id, {
            ID_Pekerjaan: String(body.idPekerjaan || '').trim(),
            Nama_Material: String(body.namaMaterial || '').trim(),
            Satuan: String(body.satuan || '').trim(),
            Harga_Satuan: hargaSatuan,
            Keterangan: String(body.keterangan || '').trim(),
            Status_Aktif: body.statusAktif === 'Nonaktif' ? 'Nonaktif' : 'Aktif',
            'Updated At': ts,
            'Updated By': actor,
          });
          if (!ok) {
            res.status(404).json({ error: 'Data Material tidak ditemukan.' });
            return;
          }
          await appendActivityLog({
            username: actor,
            role: req.authUser!.role,
            aksi: 'UBAH_MASTER',
            entitas: 'MASTER_MATERIAL',
            idEntitas: id,
            detail: `Memperbarui Material ${body.namaMaterial} (Rp ${hargaSatuan})`,
          });
          res.json({ message: 'Data Material berhasil diperbarui.' });
          return;
        }

        res.status(400).json({ error: 'Tipe master data tidak dikenali.' });
      } catch (err) {
        handleRouteError(res, err);
      }
    }
  );

  router.delete(
    '/masters/:type/:id',
    requireAuth,
    requireRole('Admin'),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const type = req.params.type;
        const id = req.params.id;
        const actor = req.authUser!.username;
        const ts = nowIso();

        const [woRes, detPekRes, detMatRes, authUsersRes, pylRes] = await Promise.all([
          readSheetRows('WORK_ORDER'),
          readSheetRows('DETAIL_PEKERJAAN'),
          readSheetRows('DETAIL_MATERIAL'),
          readAuthUsersSheetRows(),
          readSheetRows('MASTER_PENYULANG'),
        ]);
        const mappedUsers = mapSheetRowsToStoredUsers(authUsersRes.rows);

        let isUsed = false;
        let sheetName:
          | 'MASTER_TIM'
          | 'MASTER_ULP'
          | 'MASTER_PENYULANG'
          | 'MASTER_JENIS_PEKERJAAN'
          | 'MASTER_MATERIAL';
        let idCol: string;

        if (type === 'tim') {
          sheetName = 'MASTER_TIM';
          idCol = 'ID_Tim';
          isUsed =
            woRes.rows.some((r) => r['ID_Tim'] === id) ||
            mappedUsers.some((u) => u.idTim === id);
        } else if (type === 'ulp') {
          sheetName = 'MASTER_ULP';
          idCol = 'ID_ULP';
          isUsed =
            woRes.rows.some((r) => r['ID_ULP'] === id) ||
            pylRes.rows.some((r) => r['ID_ULP'] === id);
        } else if (type === 'penyulang') {
          sheetName = 'MASTER_PENYULANG';
          idCol = 'ID_Penyulang';
          isUsed = woRes.rows.some((r) => r['ID_Penyulang'] === id);
        } else if (type === 'pekerjaan') {
          sheetName = 'MASTER_JENIS_PEKERJAAN';
          idCol = 'ID_Pekerjaan';
          isUsed = detPekRes.rows.some((r) => r['ID_Pekerjaan'] === id);
        } else if (type === 'material') {
          sheetName = 'MASTER_MATERIAL';
          idCol = 'ID_Material';
          isUsed = detMatRes.rows.some((r) => r['ID_Material'] === id);
        } else {
          res.status(400).json({ error: 'Tipe master data tidak dikenali.' });
          return;
        }

        if (isUsed) {
          await updateSheetRowById(sheetName, idCol, id, {
            Status_Aktif: 'Nonaktif',
            'Updated At': ts,
            'Updated By': actor,
          });
          await appendActivityLog({
            username: actor,
            role: req.authUser!.role,
            aksi: 'NONAKTIF_MASTER',
            entitas: sheetName,
            idEntitas: id,
            detail: `Data ${id} sudah digunakan pada transaksi, status diubah menjadi Nonaktif`,
          });
          res.json({
            deactivated: true,
            message:
              'Data sudah digunakan pada transaksi sehingga status diubah menjadi Nonaktif agar riwayat tetap aman.',
          });
          return;
        }

        const deleted = await deleteSheetRowById(sheetName, idCol, id);
        if (!deleted) {
          res.status(404).json({ error: 'Data tidak ditemukan.' });
          return;
        }
        await appendActivityLog({
          username: actor,
          role: req.authUser!.role,
          aksi: 'HAPUS_MASTER',
          entitas: sheetName,
          idEntitas: id,
          detail: `Menghapus permanen data master ${id}`,
        });
        res.json({ deactivated: false, message: 'Data master berhasil dihapus.' });
      } catch (err) {
        handleRouteError(res, err);
      }
    }
  );

  // ------------------------------------------------------------------
  // 4. USER MANAGEMENT (ADMIN ONLY)
  // ------------------------------------------------------------------
  router.get(
    '/users',
    requireAuth,
    requireRole('Admin'),
    async (_req: Request, res: Response) => {
      try {
        const status = await getGoogleConnectionStatus();
        if (status.mode !== 'none') {
          if (!status.connected) {
            await ensureDatabase('SYSTEM');
          }
          const authSheet = await readAuthUsersSheetRows();
          const mapped = mapSheetRowsToStoredUsers(authSheet.rows);
          if (mapped.length > 0) {
            setRuntimeUsers(mapped);
          }
          const users: ManagedUser[] = mapped.map((u) => ({
            idUser: u.idUser,
            username: u.username,
            role: u.role,
            idTim: u.idTim,
            namaLengkap: u.namaLengkap,
            mustChangePassword: u.mustChangePassword,
            statusAktif: u.statusAktif,
            createdAt: u.createdAt,
            createdBy: u.createdBy,
            updatedAt: u.updatedAt,
            updatedBy: u.updatedBy,
          }));
          res.json({ users });
          return;
        }
        const users: ManagedUser[] = getRuntimeUsers().map((u) => ({
          idUser: u.idUser,
          username: u.username,
          role: u.role,
          idTim: u.idTim,
          namaLengkap: u.namaLengkap,
          mustChangePassword: u.mustChangePassword,
          statusAktif: u.statusAktif,
          createdAt: u.createdAt,
          createdBy: u.createdBy,
          updatedAt: u.updatedAt,
          updatedBy: u.updatedBy,
        }));
        res.json({ users });
      } catch (err) {
        handleRouteError(res, err);
      }
    }
  );

  router.post(
    '/users',
    requireAuth,
    requireRole('Admin'),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const actor = req.authUser!.username;
        const ts = nowIso();
        const username = String(req.body?.username || '').trim();
        const password = String(req.body?.password || '');
        const role = String(req.body?.role || 'Users') as Role;
        const idTim = String(req.body?.idTim || 'ALL').trim();
        const namaLengkap = String(req.body?.namaLengkap || username).trim();
        const mustChangePassword = req.body?.mustChangePassword !== false;

        if (!username || username.length < 3 || password.length < 6) {
          res.status(400).json({
            error: 'Username (min 3 karakter) dan password (min 6 karakter) wajib diisi.',
          });
          return;
        }
        if (!['Users', 'Admin', 'Adm'].includes(role)) {
          res.status(400).json({ error: 'Role tidak valid.' });
          return;
        }

        await syncUsersFromSheetsIfAvailable();
        if (getRuntimeUserByUsername(username)) {
          res.status(409).json({ error: 'Username sudah digunakan.' });
          return;
        }

        const existingIds = getRuntimeUsers().map((u) => u.idUser);
        const idUser = nextId('USR', existingIds);
        const passwordHash = hashPassword(password);

        const record = {
          idUser,
          username,
          passwordHash,
          role,
          idTim: role === 'Users' ? idTim : 'ALL',
          namaLengkap,
          mustChangePassword,
          statusAktif: 'Aktif' as const,
          createdAt: ts,
          createdBy: actor,
          updatedAt: ts,
          updatedBy: actor,
        };
        upsertRuntimeUser(record);

        const status = await getGoogleConnectionStatus();
        if (status.mode !== 'none') {
          const { sheetName } = getActiveAuthSheetInfo();
          await appendSheetRows(sheetName, [
            {
              ID_User: record.idUser,
              Id: record.idUser,
              col_0: record.idUser,
              Username: record.username,
              name: record.username,
              col_1: record.username,
              Password_Hash: record.passwordHash,
              Password: record.passwordHash,
              password: record.passwordHash,
              col_2: record.passwordHash,
              Role: record.role,
              ID_Tim: record.idTim,
              Nama_Lengkap: record.namaLengkap,
              Must_Change_Password: record.mustChangePassword ? 'TRUE' : 'FALSE',
              Status_Aktif: record.statusAktif,
              'Created At': record.createdAt,
              'Created By': record.createdBy,
              'Updated At': record.updatedAt,
              'Updated By': record.updatedBy,
            },
          ]);
          await appendActivityLog({
            username: actor,
            role: req.authUser!.role,
            aksi: 'TAMBAH_USER',
            entitas: sheetName,
            idEntitas: idUser,
            detail: `Menambah user ${username} (${role}, Tim: ${record.idTim})`,
          });
        }

        res.status(201).json({ idUser, message: 'User berhasil ditambahkan.' });
      } catch (err) {
        handleRouteError(res, err);
      }
    }
  );

  router.put(
    '/users/:id',
    requireAuth,
    requireRole('Admin'),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const idUser = req.params.id;
        const actor = req.authUser!.username;
        const ts = nowIso();
        await syncUsersFromSheetsIfAvailable();
        const existing = getRuntimeUsers().find((u) => u.idUser === idUser);
        if (!existing) {
          res.status(404).json({ error: 'User tidak ditemukan.' });
          return;
        }

        const role = (req.body?.role as Role) || existing.role;
        const idTim =
          role === 'Users'
            ? String(req.body?.idTim || existing.idTim).trim()
            : 'ALL';
        const namaLengkap = String(
          req.body?.namaLengkap ?? existing.namaLengkap
        ).trim();
        const statusAktif =
          req.body?.statusAktif === 'Nonaktif' ? 'Nonaktif' : 'Aktif';
        const newPassword = req.body?.newPassword
          ? String(req.body.newPassword)
          : '';
        const mustChangePassword =
          req.body?.mustChangePassword !== undefined
            ? Boolean(req.body.mustChangePassword)
            : existing.mustChangePassword;

        if (newPassword && newPassword.length < 6) {
          res.status(400).json({ error: 'Password baru minimal 6 karakter.' });
          return;
        }

        const passwordHash = newPassword
          ? hashPassword(newPassword)
          : existing.passwordHash;

        const updated = {
          ...existing,
          role,
          idTim,
          namaLengkap,
          statusAktif: statusAktif as 'Aktif' | 'Nonaktif',
          passwordHash,
          mustChangePassword,
          updatedAt: ts,
          updatedBy: actor,
        };
        upsertRuntimeUser(updated);

        const status = await getGoogleConnectionStatus();
        if (status.mode !== 'none') {
          const { sheetName } = getActiveAuthSheetInfo();
          await updateSheetRowById(sheetName, 'ID_User', idUser, {
            Username: updated.username,
            name: updated.username,
            col_1: updated.username,
            Role: updated.role,
            ID_Tim: updated.idTim,
            Nama_Lengkap: updated.namaLengkap,
            Status_Aktif: updated.statusAktif,
            Password_Hash: updated.passwordHash,
            Password: updated.passwordHash,
            password: updated.passwordHash,
            col_2: updated.passwordHash,
            Must_Change_Password: updated.mustChangePassword ? 'TRUE' : 'FALSE',
            'Updated At': ts,
            'Updated By': actor,
          });
          await appendActivityLog({
            username: actor,
            role: req.authUser!.role,
            aksi: 'UBAH_USER',
            entitas: sheetName,
            idEntitas: idUser,
            detail: `Memperbarui user ${existing.username} (${role}, ${statusAktif}${
              newPassword ? ', password direset' : ''
            })`,
          });
        }

        res.json({ message: 'Data user berhasil diperbarui.' });
      } catch (err) {
        handleRouteError(res, err);
      }
    }
  );

  // ------------------------------------------------------------------
  // 5. WORK ORDERS & REALISASI (STRICT BACKEND RBAC)
  // ------------------------------------------------------------------
  async function loadAllWorkOrdersFull(
    user: { role: Role; idTim: string },
    filters?: {
      idTim?: string;
      idUlp?: string;
      idPenyulang?: string;
      status?: string;
      startDate?: string;
      endDate?: string;
      q?: string;
    }
  ): Promise<WorkOrderFull[]> {
    const [woRes, detPekRes, detMatRes, realRes] = await Promise.all([
      readSheetRows('WORK_ORDER'),
      readSheetRows('DETAIL_PEKERJAAN'),
      readSheetRows('DETAIL_MATERIAL'),
      readSheetRows('REALISASI'),
    ]);

    const pekByWo = new Map<string, DetailPekerjaanItem[]>();
    for (const r of detPekRes.rows) {
      const idWo = r['ID_Work_Order'];
      if (!idWo) continue;
      const item: DetailPekerjaanItem = {
        idDetailPekerjaan: r['ID_Detail_Pekerjaan'],
        idWorkOrder: idWo,
        tahap: r['Tahap'] === 'REALISASI' ? 'REALISASI' : 'AWAL',
        idPekerjaan: r['ID_Pekerjaan'],
        namaJenisPekerjaan: r['Nama_Jenis_Pekerjaan'],
        satuan: r['Satuan'],
        volume: Number(r['Volume'] || 0),
        hargaSatuanSnapshot: Number(r['Harga_Satuan_Snapshot'] || 0),
        subtotal: Number(r['Subtotal'] || 0),
        createdAt: r['Created At'],
        createdBy: r['Created By'],
        updatedAt: r['Updated At'],
        updatedBy: r['Updated By'],
      };
      const arr = pekByWo.get(idWo) || [];
      arr.push(item);
      pekByWo.set(idWo, arr);
    }

    const matByWo = new Map<string, DetailMaterialItem[]>();
    for (const r of detMatRes.rows) {
      const idWo = r['ID_Work_Order'];
      if (!idWo) continue;
      const item: DetailMaterialItem = {
        idDetailMaterial: r['ID_Detail_Material'],
        idWorkOrder: idWo,
        tahap: r['Tahap'] === 'REALISASI' ? 'REALISASI' : 'AWAL',
        idMaterial: r['ID_Material'],
        namaMaterial: r['Nama_Material'],
        satuan: r['Satuan'],
        volume: Number(r['Volume'] || 0),
        hargaSatuanSnapshot: Number(r['Harga_Satuan_Snapshot'] || 0),
        subtotal: Number(r['Subtotal'] || 0),
        createdAt: r['Created At'],
        createdBy: r['Created By'],
        updatedAt: r['Updated At'],
        updatedBy: r['Updated By'],
      };
      const arr = matByWo.get(idWo) || [];
      arr.push(item);
      matByWo.set(idWo, arr);
    }

    const realByWo = new Map<string, RealisasiRecord>();
    for (const r of realRes.rows) {
      const idWo = String(r['ID_Work_Order'] || '').trim();
      if (!idWo) continue;
      realByWo.set(idWo, {
        idRealisasi: r['ID_Realisasi'],
        idWorkOrder: idWo,
        tanggalRealisasi: normalizeSheetDateToDdmmyyyy(r['Tanggal_Realisasi']),
        keteranganRealisasi: r['Keterangan_Realisasi'],
        fotoSebelumRealisasiUrl: r['Foto_Sebelum_Realisasi_URL'],
        fotoSebelumRealisasiFileId: r['Foto_Sebelum_Realisasi_File_ID'],
        fotoSesudahRealisasiUrl: r['Foto_Sesudah_Realisasi_URL'],
        fotoSesudahRealisasiFileId: r['Foto_Sesudah_Realisasi_File_ID'],
        statusPekerjaan: (r['Status_Pekerjaan'] as WorkOrderStatus) || 'Draft',
        totalHargaPekerjaan: Number(r['Total_Harga_Pekerjaan'] || 0),
        totalHargaMaterial: Number(r['Total_Harga_Material'] || 0),
        totalRealisasi: Number(r['Total_Realisasi'] || 0),
        createdAt: r['Created At'],
        createdBy: r['Created By'],
        updatedAt: r['Updated At'],
        updatedBy: r['Updated By'],
      });
    }

    const startTime = filters?.startDate
      ? parseIsoOrDdmmyyyyToTime(filters.startDate)
      : null;
    const endTime = filters?.endDate
      ? parseIsoOrDdmmyyyyToTime(filters.endDate)
      : null;
    const qLower = (filters?.q || '').trim().toLowerCase();

    const list: WorkOrderFull[] = [];
    for (const r of woRes.rows) {
      const idWo = r['ID_Work_Order'];
      if (!idWo) continue;

      // STRICT TEAM ISOLATION FOR USERS ROLE
      if (user.role === 'Users' && r['ID_Tim'] !== user.idTim) {
        continue;
      }

      if (
        filters?.idTim &&
        filters.idTim !== 'ALL' &&
        r['ID_Tim'] !== filters.idTim
      ) {
        continue;
      }
      if (
        filters?.idUlp &&
        filters.idUlp !== 'ALL' &&
        r['ID_ULP'] !== filters.idUlp
      ) {
        continue;
      }
      if (
        filters?.idPenyulang &&
        filters.idPenyulang !== 'ALL' &&
        r['ID_Penyulang'] !== filters.idPenyulang
      ) {
        continue;
      }
      if (
        filters?.status &&
        filters.status !== 'ALL' &&
        r['Status'] !== filters.status
      ) {
        continue;
      }
      const normalizedWoDate = normalizeSheetDateToDdmmyyyy(r['Tanggal']);
      if (startTime !== null || endTime !== null) {
        const woTime = parseDdmmyyyyToTime(normalizedWoDate);
        if (woTime !== null) {
          if (startTime !== null && woTime < startTime) continue;
          if (endTime !== null && woTime > endTime) continue;
        }
      }
      if (qLower) {
        const haystack = [
          r['Nomor_WO'],
          r['Judul_Work_Order'],
          r['Lokasi'],
          r['Nama_Tim'],
          r['Nama_ULP'],
          r['Nama_Penyulang'],
        ]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(qLower)) continue;
      }

      const allPek = pekByWo.get(idWo) || [];
      const allMat = matByWo.get(idWo) || [];
      const { jenisPekerjaan, keterangan: cleanKeterangan } =
        parseJenisPekerjaanAndKeterangan(r['Jenis_Pekerjaan'], r['Keterangan']);

      list.push({
        idWorkOrder: idWo,
        nomorWo: r['Nomor_WO'],
        idTim: r['ID_Tim'],
        namaTim: r['Nama_Tim'],
        hari: r['Hari'],
        tanggal: normalizedWoDate,
        judulWorkOrder: r['Judul_Work_Order'],
        idUlp: r['ID_ULP'],
        namaUlp: r['Nama_ULP'],
        idPenyulang: r['ID_Penyulang'],
        namaPenyulang: r['Nama_Penyulang'],
        lokasi: r['Lokasi'],
        fotoSebelumUrl: r['Foto_Sebelum_URL'],
        fotoSebelumFileId: r['Foto_Sebelum_File_ID'],
        fotoSesudahUrl: r['Foto_Sesudah_URL'],
        fotoSesudahFileId: r['Foto_Sesudah_File_ID'],
        jenisPekerjaan,
        keterangan: cleanKeterangan,
        status: (r['Status'] as WorkOrderStatus) || 'Draft',
        totalHargaPekerjaan: Number(r['Total_Harga_Pekerjaan'] || 0),
        totalHargaMaterial: Number(r['Total_Harga_Material'] || 0),
        totalRealisasi: Number(r['Total_Realisasi'] || 0),
        createdAt: r['Created At'],
        createdBy: r['Created By'],
        updatedAt: r['Updated At'],
        updatedBy: r['Updated By'],
        detailPekerjaanAwal: allPek.filter((p) => p.tahap === 'AWAL'),
        detailMaterialAwal: allMat.filter((m) => m.tahap === 'AWAL'),
        detailPekerjaanRealisasi: allPek.filter((p) => p.tahap === 'REALISASI'),
        detailMaterialRealisasi: allMat.filter((m) => m.tahap === 'REALISASI'),
        realisasi: realByWo.get(idWo) || null,
      });
    }

    list.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
    return list;
  }

  router.get(
    '/work-orders',
    requireAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const list = await loadAllWorkOrdersFull(req.authUser!, {
          idTim: typeof req.query.idTim === 'string' ? req.query.idTim : undefined,
          idUlp: typeof req.query.idUlp === 'string' ? req.query.idUlp : undefined,
          idPenyulang:
            typeof req.query.idPenyulang === 'string'
              ? req.query.idPenyulang
              : undefined,
          status: typeof req.query.status === 'string' ? req.query.status : undefined,
          startDate:
            typeof req.query.startDate === 'string' ? req.query.startDate : undefined,
          endDate:
            typeof req.query.endDate === 'string' ? req.query.endDate : undefined,
          q: typeof req.query.q === 'string' ? req.query.q : undefined,
        });
        res.json({ workOrders: list });
      } catch (err) {
        handleRouteError(res, err);
      }
    }
  );

  router.get(
    '/work-orders/:id',
    requireAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const all = await loadAllWorkOrdersFull({
          role: 'Admin',
          idTim: 'ALL',
        });
        const wo = all.find((w) => w.idWorkOrder === req.params.id);
        if (!wo) {
          res.status(404).json({ error: 'Work Order tidak ditemukan.' });
          return;
        }
        if (
          req.authUser!.role === 'Users' &&
          wo.idTim !== req.authUser!.idTim
        ) {
          res.status(403).json({
            error: 'Anda tidak memiliki izin mengakses Work Order tim lain.',
          });
          return;
        }
        res.json({ workOrder: wo });
      } catch (err) {
        handleRouteError(res, err);
      }
    }
  );

  router.post(
    '/work-orders',
    requireAuth,
    requireRole('Users', 'Admin'),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        cleanRecentRequestCache();
        const actor = req.authUser!.username;
        const body = req.body || {};
        const clientRequestId = String(body.clientRequestId || '').trim();
        if (clientRequestId && recentRequestCache.has(clientRequestId)) {
          const cached = recentRequestCache.get(clientRequestId)!;
          res.status(200).json({
            idWorkOrder: cached.workOrderId,
            duplicatePrevented: true,
            message: 'Work Order sudah tersimpan.',
          });
          return;
        }

        const judulWorkOrder = String(body.judulWorkOrder || '').trim();
        const hari = String(body.hari || '').trim();
        const tanggal = String(body.tanggal || '').trim();
        const idUlp = String(body.idUlp || '').trim();
        const idPenyulang = String(body.idPenyulang || '').trim();
        const lokasi = String(body.lokasi || '').trim();
        const jenisPekerjaan = normalizeJenisPekerjaan(body.jenisPekerjaan);
        const keterangan = String(body.keterangan || '').trim();
        const statusInput =
          body.status === 'Draft' || body.status === 'Dalam Proses' || body.status === 'Selesai'
            ? (body.status as WorkOrderStatus)
            : 'Dalam Proses';

        if (!judulWorkOrder || !tanggal || !idUlp || !lokasi) {
          res.status(400).json({
            error:
              'Judul Work Order, Tanggal, ULP, dan Lokasi wajib diisi.',
          });
          return;
        }

        let pekerjaanInput: Array<{
          idPekerjaan: string;
          volume: number;
          isManual?: boolean;
          namaJenisPekerjaan?: string;
          satuan?: string;
        }> = [];
        let materialInput: Array<{ idMaterial: string; volume: number }> = [];
        try {
          pekerjaanInput = Array.isArray(body.pekerjaan)
            ? body.pekerjaan
            : body.pekerjaan
              ? JSON.parse(String(body.pekerjaan))
              : [];
          materialInput = Array.isArray(body.material)
            ? body.material
            : body.material
              ? JSON.parse(String(body.material))
              : [];
        } catch {
          res.status(400).json({ error: 'Format rincian pekerjaan/material tidak valid.' });
          return;
        }

        // Resolve authoritative master records
        const [timRes, ulpRes, pylRes, pekRes, matRes, woExisting] =
          await Promise.all([
            readSheetRows('MASTER_TIM'),
            readSheetRows('MASTER_ULP'),
            readSheetRows('MASTER_PENYULANG'),
            readSheetRows('MASTER_JENIS_PEKERJAAN'),
            readSheetRows('MASTER_MATERIAL'),
            readSheetRows('WORK_ORDER'),
          ]);

        // Enforce Team strictly from logged-in user if role === 'Users'
        const targetIdTim =
          req.authUser!.role === 'Users'
            ? String(req.authUser!.idTim || 'TIM-01').trim()
            : String(body.idTim || req.authUser!.idTim || 'TIM-01').trim();
        const timRow = timRes.rows.find(
          (t) => String(t['ID_Tim'] || '').trim() === targetIdTim
        );
        const namaTim = timRow?.['Nama_Tim'] || (await resolveTeamName(targetIdTim));

        const ulpRow = ulpRes.rows.find(
          (u) => String(u['ID_ULP'] || '').trim() === idUlp
        );
        const pylRow = idPenyulang
          ? pylRes.rows.find(
              (p) => String(p['ID_Penyulang'] || '').trim() === idPenyulang
            )
          : undefined;
        if (!ulpRow || (idPenyulang && !pylRow)) {
          res.status(400).json({ error: 'Data master ULP atau Penyulang tidak valid.' });
          return;
        }

        const normalizedTanggal = normalizeSheetDateToDdmmyyyy(tanggal) || tanggal;
        const ts = nowIso();
        const seqNum = woExisting.rows.length + 1;
        const dateParts = normalizedTanggal.split('-');
        const yyyymmdd =
          dateParts.length === 3
            ? `${dateParts[2]}${dateParts[1]}${dateParts[0]}`
            : new Date().toISOString().slice(0, 10).replace(/-/g, '');
        const randSuffix = crypto.randomBytes(2).toString('hex').toUpperCase();
        const idWorkOrder = `WO-${yyyymmdd}-${String(seqNum).padStart(3, '0')}-${randSuffix}`;
        const customNomorWo = String(body.nomorWo || '').trim();
        const nomorWo = customNomorWo;

        // Compute authoritative prices from Master Data (and preserve manual pekerjaan entries)
        const detailPekRows: Array<Record<string, string | number>> = [];
        let totalHargaPekerjaan = 0;
        for (const item of pekerjaanInput) {
          const vol = Math.max(0, Number(item.volume || 0));
          if (vol <= 0) continue;
          if (
            item.isManual ||
            item.idPekerjaan === 'MANUAL' ||
            String(item.idPekerjaan || '').startsWith('MANUAL-')
          ) {
            const manualName = String(item.namaJenisPekerjaan || '').trim();
            const manualSatuan =
              String(item.satuan || 'Pekerjaan').trim() || 'Pekerjaan';
            if (!manualName) continue;
            detailPekRows.push({
              ID_Detail_Pekerjaan: `DPK-${Date.now()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`,
              ID_Work_Order: idWorkOrder,
              Tahap: 'AWAL',
              ID_Pekerjaan: 'MANUAL',
              Nama_Jenis_Pekerjaan: manualName,
              Satuan: manualSatuan,
              Volume: vol,
              Harga_Satuan_Snapshot: 0,
              Subtotal: 0,
              'Created At': ts,
              'Created By': actor,
              'Updated At': ts,
              'Updated By': actor,
            });
            continue;
          }
          const master = pekRes.rows.find(
            (p) => String(p['ID_Pekerjaan'] || '').trim() === String(item.idPekerjaan || '').trim()
          );
          if (!master) continue;
          const harga = Number(master['Harga_Satuan'] || 0);
          const subtotal = vol * harga;
          totalHargaPekerjaan += subtotal;
          detailPekRows.push({
            ID_Detail_Pekerjaan: `DPK-${Date.now()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`,
            ID_Work_Order: idWorkOrder,
            Tahap: 'AWAL',
            ID_Pekerjaan: master['ID_Pekerjaan'],
            Nama_Jenis_Pekerjaan: master['Nama_Jenis_Pekerjaan'],
            Satuan: master['Satuan'],
            Volume: vol,
            Harga_Satuan_Snapshot: harga,
            Subtotal: subtotal,
            'Created At': ts,
            'Created By': actor,
            'Updated At': ts,
            'Updated By': actor,
          });
        }

        const detailMatRows: Array<Record<string, string | number>> = [];
        let totalHargaMaterial = 0;
        for (const item of materialInput) {
          const master = matRes.rows.find(
            (m) => String(m['ID_Material'] || '').trim() === String(item.idMaterial || '').trim()
          );
          const vol = Math.max(0, Number(item.volume || 0));
          if (!master || vol <= 0) continue;
          const harga = Number(master['Harga_Satuan'] || 0);
          const subtotal = vol * harga;
          totalHargaMaterial += subtotal;
          detailMatRows.push({
            ID_Detail_Material: `DMT-${Date.now()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`,
            ID_Work_Order: idWorkOrder,
            Tahap: 'AWAL',
            ID_Material: master['ID_Material'],
            Nama_Material: master['Nama_Material'],
            Satuan: master['Satuan'],
            Volume: vol,
            Harga_Satuan_Snapshot: harga,
            Subtotal: subtotal,
            'Created At': ts,
            'Created By': actor,
            'Updated At': ts,
            'Updated By': actor,
          });
        }

        const totalRealisasi = totalHargaPekerjaan + totalHargaMaterial;
        const hasJenisPekerjaanCol = woExisting.headers.some(
          (h) => String(h).trim().toLowerCase() === 'jenis_pekerjaan'
        );
        const sheetKeterangan =
          !hasJenisPekerjaanCol && jenisPekerjaan
            ? keterangan
              ? `[Jenis: ${jenisPekerjaan}] ${keterangan}`
              : `[Jenis: ${jenisPekerjaan}]`
            : keterangan;

        await appendSheetRows('WORK_ORDER', [
          {
            ID_Work_Order: idWorkOrder,
            Nomor_WO: nomorWo,
            ID_Tim: targetIdTim,
            Nama_Tim: namaTim,
            Hari: hari,
            Tanggal: toSheetPlainTextDate(normalizedTanggal),
            Judul_Work_Order: judulWorkOrder,
            ID_ULP: idUlp,
            Nama_ULP: ulpRow['Nama_ULP'],
            ID_Penyulang: idPenyulang,
            Nama_Penyulang: pylRow?.['Nama_Penyulang'] || '',
            Lokasi: lokasi,
            Foto_Sebelum_URL: '',
            Foto_Sebelum_File_ID: '',
            Foto_Sesudah_URL: '',
            Foto_Sesudah_File_ID: '',
            Jenis_Pekerjaan: jenisPekerjaan,
            Keterangan: sheetKeterangan,
            Status: statusInput,
            Total_Harga_Pekerjaan: totalHargaPekerjaan,
            Total_Harga_Material: totalHargaMaterial,
            Total_Realisasi: totalRealisasi,
            'Created At': ts,
            'Created By': actor,
            'Updated At': ts,
            'Updated By': actor,
          },
        ]);

        if (detailPekRows.length > 0) {
          await appendSheetRows('DETAIL_PEKERJAAN', detailPekRows);
        }
        if (detailMatRows.length > 0) {
          await appendSheetRows('DETAIL_MATERIAL', detailMatRows);
        }

        await appendActivityLog({
          username: actor,
          role: req.authUser!.role,
          aksi: 'TAMBAH_WORK_ORDER',
          entitas: 'WORK_ORDER',
          idEntitas: idWorkOrder,
          detail: `Membuat ${nomorWo}: ${judulWorkOrder} (${statusInput})`,
        });

        if (clientRequestId) {
          recentRequestCache.set(clientRequestId, {
            workOrderId: idWorkOrder,
            createdAt: Date.now(),
          });
        }

        res.status(201).json({
          idWorkOrder,
          nomorWo,
          message: `Work Order ${nomorWo} berhasil disimpan.`,
        });
      } catch (err) {
        handleRouteError(res, err);
      }
    }
  );

  router.put(
    '/work-orders/:id/realisasi',
    requireAuth,
    requireRole('Users', 'Admin'),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const idWorkOrder = req.params.id;
        const actor = req.authUser!.username;
        const body = req.body || {};

        const { rows: woRows } = await readSheetRows('WORK_ORDER');
        const wo = woRows.find((w) => w['ID_Work_Order'] === idWorkOrder);
        if (!wo) {
          res.status(404).json({ error: 'Work Order tidak ditemukan.' });
          return;
        }
        if (
          req.authUser!.role === 'Users' &&
          wo['ID_Tim'] !== req.authUser!.idTim
        ) {
          res.status(403).json({
            error: 'Anda tidak berhak mengubah realisasi pekerjaan tim lain.',
          });
          return;
        }

        const tanggalRealisasi = String(
          body.tanggalRealisasi || wo['Tanggal']
        ).trim();
        const keteranganRealisasi = String(body.keteranganRealisasi || '').trim();
        const statusPekerjaan =
          body.statusPekerjaan === 'Draft' ||
          body.statusPekerjaan === 'Dalam Proses' ||
          body.statusPekerjaan === 'Selesai'
            ? (body.statusPekerjaan as WorkOrderStatus)
            : 'Dalam Proses';

        let pekInput: Array<{
          idPekerjaan: string;
          volume: number;
          isManual?: boolean;
          namaJenisPekerjaan?: string;
          satuan?: string;
        }> = [];
        let matInput: Array<{ idMaterial: string; volume: number }> = [];
        try {
          pekInput = Array.isArray(body.pekerjaanRealisasi)
            ? body.pekerjaanRealisasi
            : body.pekerjaanRealisasi
              ? JSON.parse(String(body.pekerjaanRealisasi))
              : [];
          matInput = Array.isArray(body.materialRealisasi)
            ? body.materialRealisasi
            : body.materialRealisasi
              ? JSON.parse(String(body.materialRealisasi))
              : [];
        } catch {
          res.status(400).json({
            error: 'Format rincian realisasi pekerjaan/material tidak valid.',
          });
          return;
        }

        const [pekRes, matRes, realRes, existingDetPek, existingDetMat] =
          await Promise.all([
            readSheetRows('MASTER_JENIS_PEKERJAAN'),
            readSheetRows('MASTER_MATERIAL'),
            readSheetRows('REALISASI'),
            readSheetRows('DETAIL_PEKERJAAN'),
            readSheetRows('DETAIL_MATERIAL'),
          ]);

        // Historical price snapshot: if an item already had a snapshot in REALISASI for this WO,
        // preserve it unless Admin explicitly refreshes; otherwise take current master price.
        const prevPekSnapshots = new Map<string, number>();
        for (const r of existingDetPek.rows) {
          if (r['ID_Work_Order'] === idWorkOrder && r['Tahap'] === 'REALISASI') {
            prevPekSnapshots.set(
              r['ID_Pekerjaan'],
              Number(r['Harga_Satuan_Snapshot'] || 0)
            );
          }
        }
        const prevMatSnapshots = new Map<string, number>();
        for (const r of existingDetMat.rows) {
          if (r['ID_Work_Order'] === idWorkOrder && r['Tahap'] === 'REALISASI') {
            prevMatSnapshots.set(
              r['ID_Material'],
              Number(r['Harga_Satuan_Snapshot'] || 0)
            );
          }
        }

        const ts = nowIso();
        const detailPekRows: Array<Record<string, string | number>> = [];
        let totalHargaPekerjaan = 0;
        for (const item of pekInput) {
          const vol = Math.max(0, Number(item.volume || 0));
          if (vol <= 0) continue;
          if (
            item.isManual ||
            item.idPekerjaan === 'MANUAL' ||
            String(item.idPekerjaan || '').startsWith('MANUAL-')
          ) {
            const manualName = String(item.namaJenisPekerjaan || '').trim();
            const manualSatuan =
              String(item.satuan || 'Pekerjaan').trim() || 'Pekerjaan';
            if (!manualName) continue;
            detailPekRows.push({
              ID_Detail_Pekerjaan: `DPK-${Date.now()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`,
              ID_Work_Order: idWorkOrder,
              Tahap: 'REALISASI',
              ID_Pekerjaan: 'MANUAL',
              Nama_Jenis_Pekerjaan: manualName,
              Satuan: manualSatuan,
              Volume: vol,
              Harga_Satuan_Snapshot: 0,
              Subtotal: 0,
              'Created At': ts,
              'Created By': actor,
              'Updated At': ts,
              'Updated By': actor,
            });
            continue;
          }
          const master = pekRes.rows.find((p) => p['ID_Pekerjaan'] === item.idPekerjaan);
          if (!master) continue;
          const harga =
            prevPekSnapshots.get(item.idPekerjaan) ??
            Number(master['Harga_Satuan'] || 0);
          const subtotal = vol * harga;
          totalHargaPekerjaan += subtotal;
          detailPekRows.push({
            ID_Detail_Pekerjaan: `DPK-${Date.now()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`,
            ID_Work_Order: idWorkOrder,
            Tahap: 'REALISASI',
            ID_Pekerjaan: master['ID_Pekerjaan'],
            Nama_Jenis_Pekerjaan: master['Nama_Jenis_Pekerjaan'],
            Satuan: master['Satuan'],
            Volume: vol,
            Harga_Satuan_Snapshot: harga,
            Subtotal: subtotal,
            'Created At': ts,
            'Created By': actor,
            'Updated At': ts,
            'Updated By': actor,
          });
        }

        const detailMatRows: Array<Record<string, string | number>> = [];
        let totalHargaMaterial = 0;
        for (const item of matInput) {
          const master = matRes.rows.find((m) => m['ID_Material'] === item.idMaterial);
          const vol = Math.max(0, Number(item.volume || 0));
          if (!master || vol <= 0) continue;
          const harga =
            prevMatSnapshots.get(item.idMaterial) ??
            Number(master['Harga_Satuan'] || 0);
          const subtotal = vol * harga;
          totalHargaMaterial += subtotal;
          detailMatRows.push({
            ID_Detail_Material: `DMT-${Date.now()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`,
            ID_Work_Order: idWorkOrder,
            Tahap: 'REALISASI',
            ID_Material: master['ID_Material'],
            Nama_Material: master['Nama_Material'],
            Satuan: master['Satuan'],
            Volume: vol,
            Harga_Satuan_Snapshot: harga,
            Subtotal: subtotal,
            'Created At': ts,
            'Created By': actor,
            'Updated At': ts,
            'Updated By': actor,
          });
        }

        const totalRealisasi = totalHargaPekerjaan + totalHargaMaterial;

        // Preserve AWAL rows, replace only REALISASI rows
        await replaceWorkOrderDetailRows(
          'DETAIL_PEKERJAAN',
          idWorkOrder,
          'REALISASI',
          detailPekRows
        );
        await replaceWorkOrderDetailRows(
          'DETAIL_MATERIAL',
          idWorkOrder,
          'REALISASI',
          detailMatRows
        );

        const existingReal = realRes.rows.find(
          (r) => r['ID_Work_Order'] === idWorkOrder
        );
        if (existingReal) {
          await updateSheetRowById('REALISASI', 'ID_Work_Order', idWorkOrder, {
            Tanggal_Realisasi: toSheetPlainTextDate(tanggalRealisasi),
            Keterangan_Realisasi: keteranganRealisasi,
            Status_Pekerjaan: statusPekerjaan,
            Total_Harga_Pekerjaan: totalHargaPekerjaan,
            Total_Harga_Material: totalHargaMaterial,
            Total_Realisasi: totalRealisasi,
            'Updated At': ts,
            'Updated By': actor,
          });
        } else {
          await appendSheetRows('REALISASI', [
            {
              ID_Realisasi: `REL-${Date.now()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`,
              ID_Work_Order: idWorkOrder,
              Tanggal_Realisasi: toSheetPlainTextDate(tanggalRealisasi),
              Keterangan_Realisasi: keteranganRealisasi,
              Foto_Sebelum_Realisasi_URL: '',
              Foto_Sebelum_Realisasi_File_ID: '',
              Foto_Sesudah_Realisasi_URL: '',
              Foto_Sesudah_Realisasi_File_ID: '',
              Status_Pekerjaan: statusPekerjaan,
              Total_Harga_Pekerjaan: totalHargaPekerjaan,
              Total_Harga_Material: totalHargaMaterial,
              Total_Realisasi: totalRealisasi,
              'Created At': ts,
              'Created By': actor,
              'Updated At': ts,
              'Updated By': actor,
            },
          ]);
        }

        // Update WORK_ORDER summary status and totals (initial AWAL details remain untouched)
        await updateSheetRowById('WORK_ORDER', 'ID_Work_Order', idWorkOrder, {
          Status: statusPekerjaan,
          Total_Harga_Pekerjaan: totalHargaPekerjaan,
          Total_Harga_Material: totalHargaMaterial,
          Total_Realisasi: totalRealisasi,
          'Updated At': ts,
          'Updated By': actor,
        });

        await appendActivityLog({
          username: actor,
          role: req.authUser!.role,
          aksi: 'UPDATE_REALISASI',
          entitas: 'REALISASI',
          idEntitas: idWorkOrder,
          detail: `Memperbarui realisasi ${wo['Nomor_WO']} (Status: ${statusPekerjaan}, Total: Rp ${totalRealisasi})`,
        });

        res.json({
          message: `Realisasi ${wo['Nomor_WO']} berhasil disimpan.`,
          totalRealisasi,
        });
      } catch (err) {
        handleRouteError(res, err);
      }
    }
  );

  router.put(
    '/work-orders/:id',
    requireAuth,
    requireRole('Admin'),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const idWorkOrder = req.params.id;
        const actor = req.authUser!.username;
        const body = req.body || {};
        const ts = nowIso();

        const [timRes, ulpRes, pylRes] = await Promise.all([
          readSheetRows('MASTER_TIM'),
          readSheetRows('MASTER_ULP'),
          readSheetRows('MASTER_PENYULANG'),
        ]);

        const timRow = timRes.rows.find((t) => t['ID_Tim'] === body.idTim);
        const ulpRow = ulpRes.rows.find((u) => u['ID_ULP'] === body.idUlp);
        const pylRow = pylRes.rows.find((p) => p['ID_Penyulang'] === body.idPenyulang);

        const patch: Record<string, string | number> = {
          'Updated At': ts,
          'Updated By': actor,
        };
        if (body.judulWorkOrder) patch.Judul_Work_Order = String(body.judulWorkOrder).trim();
        if (body.hari) patch.Hari = String(body.hari).trim();
        if (body.tanggal) patch.Tanggal = toSheetPlainTextDate(String(body.tanggal).trim());
        if (body.lokasi !== undefined) patch.Lokasi = String(body.lokasi).trim();
        if (body.jenisPekerjaan !== undefined) {
          patch.Jenis_Pekerjaan = normalizeJenisPekerjaan(body.jenisPekerjaan);
        }
        if (body.keterangan !== undefined)
          patch.Keterangan = String(body.keterangan).trim();
        if (body.status) patch.Status = String(body.status);
        if (timRow) {
          patch.ID_Tim = timRow['ID_Tim'];
          patch.Nama_Tim = timRow['Nama_Tim'];
        }
        if (ulpRow) {
          patch.ID_ULP = ulpRow['ID_ULP'];
          patch.Nama_ULP = ulpRow['Nama_ULP'];
        }
        if (pylRow) {
          patch.ID_Penyulang = pylRow['ID_Penyulang'];
          patch.Nama_Penyulang = pylRow['Nama_Penyulang'];
        }

        const ok = await updateSheetRowById(
          'WORK_ORDER',
          'ID_Work_Order',
          idWorkOrder,
          patch
        );
        if (!ok) {
          res.status(404).json({ error: 'Work Order tidak ditemukan.' });
          return;
        }
        await appendActivityLog({
          username: actor,
          role: req.authUser!.role,
          aksi: 'UBAH_WORK_ORDER',
          entitas: 'WORK_ORDER',
          idEntitas: idWorkOrder,
          detail: `Admin memperbarui data Work Order ${idWorkOrder}`,
        });
        res.json({ message: 'Data Work Order berhasil diperbarui.' });
      } catch (err) {
        handleRouteError(res, err);
      }
    }
  );

  // ------------------------------------------------------------------
  // 6. DASHBOARD SUMMARY & ACTIVITY LOGS
  // ------------------------------------------------------------------
  router.get(
    '/dashboard',
    requireAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const startDate =
          typeof req.query.startDate === 'string' ? req.query.startDate : undefined;
        const endDate =
          typeof req.query.endDate === 'string' ? req.query.endDate : undefined;

        const [workOrders, timRes, matRes] = await Promise.all([
          loadAllWorkOrdersFull(req.authUser!, { startDate, endDate }),
          readSheetRows('MASTER_TIM'),
          readSheetRows('MASTER_MATERIAL'),
        ]);

        let totalDraft = 0;
        let totalDalamProses = 0;
        let totalSelesai = 0;
        let totalRealisasiBiaya = 0;

        const timMap = new Map<string, { jumlah: number; biaya: number }>();
        const monthMap = new Map<string, { jumlah: number; biaya: number }>();
        const ulpMap = new Map<string, { jumlah: number; biaya: number }>();

        for (const wo of workOrders) {
          if (wo.status === 'Draft') totalDraft += 1;
          else if (wo.status === 'Dalam Proses') totalDalamProses += 1;
          else if (wo.status === 'Selesai') totalSelesai += 1;

          const biaya = wo.totalRealisasi || 0;
          totalRealisasiBiaya += biaya;

          const timKey = wo.namaTim || wo.idTim || 'Lainnya';
          const tEntry = timMap.get(timKey) || { jumlah: 0, biaya: 0 };
          tEntry.jumlah += 1;
          tEntry.biaya += biaya;
          timMap.set(timKey, tEntry);

          const ulpKey = wo.namaUlp || wo.idUlp || 'Lainnya';
          const uEntry = ulpMap.get(ulpKey) || { jumlah: 0, biaya: 0 };
          uEntry.jumlah += 1;
          uEntry.biaya += biaya;
          ulpMap.set(ulpKey, uEntry);

          const parts = (wo.tanggal || '').split('-');
          const monthKey =
            parts.length === 3 ? `${parts[1]}-${parts[2]}` : 'Tidak Diketahui';
          const mEntry = monthMap.get(monthKey) || { jumlah: 0, biaya: 0 };
          mEntry.jumlah += 1;
          mEntry.biaya += biaya;
          monthMap.set(monthKey, mEntry);
        }

        const summary: DashboardSummary = {
          totalWorkOrder: workOrders.length,
          totalDraft,
          totalDalamProses,
          totalSelesai,
          totalTim: timRes.rows.filter((r) => r['Status_Aktif'] !== 'Nonaktif')
            .length,
          totalMaterialMaster: matRes.rows.filter(
            (r) => r['Status_Aktif'] !== 'Nonaktif'
          ).length,
          totalRealisasiBiaya,
          perTim: Array.from(timMap.entries()).map(([namaTim, v]) => ({
            namaTim,
            jumlah: v.jumlah,
            biaya: v.biaya,
          })),
          perBulan: Array.from(monthMap.entries())
            .sort((a, b) => a[0].localeCompare(b[0]))
            .map(([bulan, v]) => ({
              bulan,
              jumlah: v.jumlah,
              biaya: v.biaya,
            })),
          perUlp: Array.from(ulpMap.entries()).map(([namaUlp, v]) => ({
            namaUlp,
            jumlah: v.jumlah,
            biaya: v.biaya,
          })),
          perStatus: [
            { status: 'Draft', jumlah: totalDraft },
            { status: 'Dalam Proses', jumlah: totalDalamProses },
            { status: 'Selesai', jumlah: totalSelesai },
          ],
        };

        res.json({ summary });
      } catch (err) {
        handleRouteError(res, err);
      }
    }
  );

  router.get(
    '/logs',
    requireAuth,
    requireRole('Admin'),
    async (_req: Request, res: Response) => {
      try {
        const { rows } = await readSheetRows('LOG_AKTIVITAS');
        const logs: LogAktivitas[] = rows
          .slice(-150)
          .reverse()
          .map((r) => ({
            idLog: r['ID_Log'],
            waktu: r['Waktu'],
            username: r['Username'],
            role: r['Role'],
            aksi: r['Aksi'],
            entitas: r['Entitas'],
            idEntitas: r['ID_Entitas'],
            detail: r['Detail'],
            createdAt: r['Created At'],
            createdBy: r['Created By'],
            updatedAt: r['Updated At'],
            updatedBy: r['Updated By'],
          }));
        res.json({ logs });
      } catch (err) {
        handleRouteError(res, err);
      }
    }
  );

  return router;
}
