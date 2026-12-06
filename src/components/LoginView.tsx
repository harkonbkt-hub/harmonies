import React, { useEffect, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  Database,
  Download,
  Eye,
  EyeOff,
  KeyRound,
  Link2,
  Lock,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import { apiFetch, setSessionToken } from '../lib/api.ts';
import type { AuthUser, BootstrapStatus } from '../types/sipeka.ts';
import { HarkonLogo } from './CommonUI.tsx';

interface InitialGasScriptResponse {
  code: string;
  filename: string;
  secret: string;
  spreadsheetId: string | null;
  defaultGasUrl?: string;
  defaultSpreadsheetId?: string;
}

export function LoginView({
  bootstrapStatus,
  onBootstrapComplete,
  onLoginSuccess,
}: {
  bootstrapStatus: BootstrapStatus;
  onBootstrapComplete: () => void;
  onLoginSuccess: (user: AuthUser) => void;
}) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPass, setShowPass] = useState(false);

  const [adminPassword, setAdminPassword] = useState('');
  const [defaultUserPassword, setDefaultUserPassword] = useState('');

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [showBootstrapForm, setShowBootstrapForm] = useState(false);

  // Initial GAS setup state (when Spreadsheet & GAS not yet connected)
  const [showGasSetupPanel, setShowGasSetupPanel] = useState(
    Boolean(!bootstrapStatus.gasConnected && bootstrapStatus.gasErrorMessage)
  );
  const [dismissedAutoGasPanel, setDismissedAutoGasPanel] = useState(false);
  const [spreadsheetTarget, setSpreadsheetTarget] = useState('');
  const [gasUrl, setGasUrl] = useState('');
  const [gasSecret, setGasSecret] = useState('');
  const [gasScript, setGasScript] = useState<InitialGasScriptResponse | null>(null);
  const [loadingScript, setLoadingScript] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);

  useEffect(() => {
    if (
      !bootstrapStatus.gasConnected &&
      bootstrapStatus.gasErrorMessage &&
      !dismissedAutoGasPanel
    ) {
      setShowGasSetupPanel(true);
    }
  }, [
    bootstrapStatus.gasConnected,
    bootstrapStatus.gasErrorMessage,
    dismissedAutoGasPanel,
  ]);

  const loadInitialGasScript = async (targetOverride?: string) => {
    setLoadingScript(true);
    try {
      const target = (targetOverride ?? spreadsheetTarget).trim();
      const qs = target ? `?spreadsheetId=${encodeURIComponent(target)}` : '';
      const res = await apiFetch<InitialGasScriptResponse>(
        `/api/auth/initial-gas-script${qs}`
      );
      setGasScript(res);
      setSpreadsheetTarget(
        (prev) => prev || res.spreadsheetId || res.defaultSpreadsheetId || ''
      );
      setGasUrl((prev) => prev || res.defaultGasUrl || '');
      setGasSecret((prev) => prev || res.secret);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Gagal membuat script Google Apps Script.'
      );
    } finally {
      setLoadingScript(false);
    }
  };

  useEffect(() => {
    if (showGasSetupPanel && !bootstrapStatus.gasConnected) {
      void loadInitialGasScript();
    }
  }, [showGasSetupPanel, bootstrapStatus.gasConnected]);

  const handleCopyGasCode = async () => {
    if (!gasScript?.code) return;
    try {
      await navigator.clipboard.writeText(gasScript.code);
      setCopiedCode(true);
      setInfo('Kode HARMONI_HARKON_GAS.gs berhasil disalin.');
      setTimeout(() => setCopiedCode(false), 2500);
    } catch {
      setError('Clipboard ditolak browser. Gunakan tombol Unduh .gs.');
    }
  };

  const handleDownloadGasCode = () => {
    if (!gasScript?.code) return;
    const blob = new Blob([gasScript.code], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = gasScript.filename || 'HARMONI_HARKON_GAS.gs';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    setInfo('File HARMONI_HARKON_GAS.gs berhasil diunduh.');
  };

  const handleConnectInitialGas = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfo(null);
    if (!gasUrl.trim()) {
      setError('Masukkan URL Web App Google Apps Script (/exec).');
      return;
    }
    setLoading(true);
    try {
      const res = await apiFetch<{
        authSheetName?: 'USER' | 'USERS';
        registeredUsersCount?: number;
      }>('/api/auth/connect-initial-gas', {
        method: 'POST',
        body: JSON.stringify({
          webAppUrl: gasUrl.trim(),
          secret: gasSecret.trim() || undefined,
          spreadsheetTarget: spreadsheetTarget.trim() || undefined,
        }),
      });
      setShowGasSetupPanel(false);
      setInfo(
        `Spreadsheet terhubung via GAS. ${res.registeredUsersCount ?? 0} akun dari sheet ${
          res.authSheetName || 'USER'
        } siap digunakan untuk login.`
      );
      onBootstrapComplete();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Gagal menghubungkan Spreadsheet via GAS.'
      );
    } finally {
      setLoading(false);
    }
  };

  const handleBootstrap = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (adminPassword.length < 6 || defaultUserPassword.length < 6) {
      setError('Password minimal 6 karakter untuk Admin dan akun tim.');
      return;
    }
    setLoading(true);
    try {
      await apiFetch('/api/auth/bootstrap', {
        method: 'POST',
        body: JSON.stringify({ adminPassword, defaultUserPassword }),
      });
      setInfo(
        'Konfigurasi awal selesai. Silakan login dengan Admin atau akun tim.'
      );
      setShowBootstrapForm(false);
      onBootstrapComplete();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan konfigurasi awal.');
    } finally {
      setLoading(false);
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfo(null);
    if (!username.trim() || !password) {
      setError('Masukkan username dan password.');
      return;
    }
    setLoading(true);
    try {
      const resp = await apiFetch<{ token: string; user: AuthUser }>(
        '/api/auth/login',
        {
          method: 'POST',
          body: JSON.stringify({ username: username.trim(), password }),
        }
      );
      setSessionToken(resp.token);
      onLoginSuccess(resp.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Login gagal.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#0B1F3A] flex flex-col justify-center items-center p-4 sm:p-6">
      <div className="w-full max-w-md bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden">
        <div className="bg-[#102A43] px-6 py-6 text-white border-b border-slate-700/60">
          <HarkonLogo light />
          <h1 className="text-xl font-bold mt-4 tracking-tight text-white">
            HARKON Monitoring dan Informasi
          </h1>
          <p className="text-xs text-blue-200 font-medium mt-1 tracking-wide">
            Terintegrasi • Terukur • Transparan • Akuntabel
          </p>
        </div>

        <div className="p-6">
          {error && (
            <div className="mb-4 p-3 rounded-lg bg-red-50 border border-red-200 text-xs font-medium text-red-700">
              {error}
            </div>
          )}
          {info && (
            <div className="mb-4 p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs font-medium text-emerald-700">
              {info}
            </div>
          )}

          {bootstrapStatus.gasConnected ? (
            <div className="mb-4 px-3 py-2 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>
                Terhubung ke Spreadsheet · Akun aktif dari sheet{' '}
                <strong>{bootstrapStatus.authSheetName || 'USER'}</strong> (
                {bootstrapStatus.registeredUsersCount ?? 0} akun)
              </span>
            </div>
          ) : (
            !showGasSetupPanel && (
              <div className="mb-4 px-3 py-2.5 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-center justify-between gap-2">
                <div className="flex items-start gap-2">
                  <Database className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                  <div>
                    <div className="font-semibold">
                      {bootstrapStatus.gasErrorMessage
                        ? 'Koneksi GAS membutuhkan penyesuaian:'
                        : 'Spreadsheet & GAS belum terhubung ke server.'}
                    </div>
                    {bootstrapStatus.gasErrorMessage && (
                      <div className="text-[11px] text-amber-800 mt-0.5 break-words">
                        {bootstrapStatus.gasErrorMessage}
                      </div>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setShowBootstrapForm(false);
                    setDismissedAutoGasPanel(false);
                    setShowGasSetupPanel(true);
                  }}
                  className="text-blue-700 font-semibold hover:underline whitespace-nowrap shrink-0"
                >
                  Hubungkan
                </button>
              </div>
            )
          )}

          {showGasSetupPanel && !bootstrapStatus.gasConnected ? (
            <form onSubmit={handleConnectInitialGas} className="space-y-3.5">
              <div className="p-3 rounded-lg bg-blue-50 border border-blue-200">
                <div className="flex items-center gap-2 text-xs font-bold text-[#0B1F3A]">
                  <Link2 className="w-4 h-4 text-blue-700" />
                  Hubungkan Spreadsheet &amp; GAS (Aktifkan Sheet USER)
                </div>
                <p className="text-[11px] text-slate-600 mt-1 leading-relaxed">
                  URL Web App GAS dan ID Spreadsheet sudah terisi otomatis. Pastikan{' '}
                  <strong>GAS Shared Secret</strong> sama dengan{' '}
                  <code className="bg-white px-1 rounded">DEFAULT_SHARED_SECRET</code> di{' '}
                  <code className="bg-white px-1 rounded">Code.gs</code> Anda, atau salin ulang
                  kode GAS terbaru lalu deploy ulang di <strong>script.google.com</strong>.
                </p>
                {bootstrapStatus.gasErrorMessage && !error && (
                  <div className="mt-2 p-2 rounded bg-amber-50 border border-amber-200 text-[11px] text-amber-900">
                    <strong>Respons Web App GAS saat ini:</strong>{' '}
                    {bootstrapStatus.gasErrorMessage}
                  </div>
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Link atau ID Google Spreadsheet (Opsional jika sudah di GAS)
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={spreadsheetTarget}
                    onChange={(e) => setSpreadsheetTarget(e.target.value)}
                    placeholder="https://docs.google.com/spreadsheets/d/... atau ID"
                    className="flex-1 h-10 px-3 rounded-lg border border-slate-300 text-xs font-mono-tabular focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                  <button
                    type="button"
                    disabled={loadingScript}
                    onClick={() => void loadInitialGasScript(spreadsheetTarget)}
                    className="h-10 px-2.5 rounded-lg border border-slate-300 hover:bg-slate-50 text-[11px] font-semibold text-slate-700 whitespace-nowrap"
                  >
                    Perbarui Script
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={loadingScript || !gasScript}
                  onClick={handleCopyGasCode}
                  className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-slate-300 hover:bg-slate-50 text-xs font-semibold text-slate-700 disabled:opacity-50"
                >
                  {copiedCode ? (
                    <Check className="w-3.5 h-3.5 text-emerald-600" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  {copiedCode ? 'Tersalin' : 'Salin Kode GAS'}
                </button>
                <button
                  type="button"
                  disabled={loadingScript || !gasScript}
                  onClick={handleDownloadGasCode}
                  className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg bg-[#0B1F3A] hover:bg-[#102A43] text-white text-xs font-semibold disabled:opacity-50"
                >
                  <Download className="w-3.5 h-3.5" />
                  Unduh .gs
                </button>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  URL Web App Google Apps Script (/exec)
                </label>
                <input
                  type="url"
                  required
                  value={gasUrl}
                  onChange={(e) => setGasUrl(e.target.value)}
                  placeholder="https://script.google.com/macros/s/.../exec"
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 text-xs font-mono-tabular focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  GAS Shared Secret
                </label>
                <input
                  type="text"
                  value={gasSecret}
                  onChange={(e) => setGasSecret(e.target.value)}
                  placeholder="Sesuai DEFAULT_SHARED_SECRET di script GAS"
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 text-xs font-mono-tabular focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
                <p className="text-[11px] text-slate-500 mt-1 leading-relaxed">
                  Jika Web App GAS sudah dideploy sebelumnya, samakan nilai ini dengan{' '}
                  <code className="bg-slate-100 px-1 rounded">DEFAULT_SHARED_SECRET</code> di{' '}
                  <code className="bg-slate-100 px-1 rounded">Code.gs</code>, atau salin ulang
                  script baru di atas lalu deploy ulang.
                </p>
              </div>

              <div className="flex items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setDismissedAutoGasPanel(true);
                    setShowGasSetupPanel(false);
                  }}
                  className="h-11 px-4 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold"
                >
                  Kembali
                </button>
                <button
                  type="submit"
                  disabled={loading}
                  className="flex-1 h-11 rounded-lg bg-[#1D4ED8] hover:bg-blue-800 text-white text-xs font-semibold transition-colors disabled:opacity-60"
                >
                  {loading ? 'Menghubungkan...' : 'Hubungkan & Aktifkan Sheet USER'}
                </button>
              </div>
            </form>
          ) : bootstrapStatus.needsBootstrap && showBootstrapForm ? (
            <form onSubmit={handleBootstrap} className="space-y-4">
              <div className="p-3.5 rounded-lg bg-blue-50 border border-blue-200">
                <div className="flex items-center gap-2 text-sm font-bold text-[#0B1F3A]">
                  <ShieldCheck className="w-4 h-4 text-blue-700" />
                  Konfigurasi Keamanan Awal
                </div>
                <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                  Tentukan password awal untuk akun <strong>Admin</strong> serta password awal
                  standar untuk akun <strong>HARKON01</strong>, <strong>HARKON02</strong>, dan{' '}
                  <strong>Adm</strong> (wajib ganti password saat login pertama).
                </p>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Password Awal Admin (min. 6 karakter)
                </label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={adminPassword}
                  onChange={(e) => setAdminPassword(e.target.value)}
                  placeholder="Masukkan password kuat untuk Admin"
                  className="w-full h-11 px-3.5 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Password Awal Tim & Adm (HARKON01, HARKON02, Adm)
                </label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={defaultUserPassword}
                  onChange={(e) => setDefaultUserPassword(e.target.value)}
                  placeholder="Minimal 6 karakter"
                  className="w-full h-11 px-3.5 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setShowBootstrapForm(false);
                  }}
                  className="h-12 px-4 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold"
                >
                  Kembali
                </button>
                <button
                  type="submit"
                  disabled={loading}
                  className="flex-1 h-12 rounded-lg bg-[#1D4ED8] hover:bg-blue-800 text-white text-sm font-semibold transition-colors disabled:opacity-60"
                >
                  {loading ? 'Menyimpan...' : 'Simpan Password Awal'}
                </button>
              </div>
            </form>
          ) : (
            <form onSubmit={handleLogin} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Username
                </label>
                <div className="relative">
                  <UserCheck className="w-4 h-4 text-slate-400 absolute left-3.5 top-3.5" />
                  <input
                    type="text"
                    required
                    autoComplete="username"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="Contoh: Admin, harkon01, harkon02"
                    className="w-full h-11 pl-10 pr-3.5 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Password
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-3.5" />
                  <input
                    type={showPass ? 'text' : 'password'}
                    required
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Masukkan password Anda"
                    className="w-full h-11 pl-10 pr-11 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPass(!showPass)}
                    className="absolute right-1.5 top-1.5 w-8 h-8 flex items-center justify-center text-slate-400 hover:text-slate-600"
                    aria-label="Tampilkan password"
                  >
                    {showPass ? (
                      <EyeOff className="w-4 h-4" />
                    ) : (
                      <Eye className="w-4 h-4" />
                    )}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full h-12 rounded-lg bg-[#0B1F3A] hover:bg-[#102A43] text-white text-sm font-semibold transition-colors disabled:opacity-60"
              >
                {loading ? 'Memverifikasi...' : 'Masuk ke HARMONI'}
              </button>

              {!bootstrapStatus.gasConnected && (
                <div className="flex flex-col items-center gap-1.5 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setError(null);
                      setShowBootstrapForm(false);
                      setShowGasSetupPanel(true);
                    }}
                    className="text-xs font-semibold text-blue-700 hover:underline"
                  >
                    Hubungkan Spreadsheet &amp; GAS (Aktifkan Sheet USER)
                  </button>
                  {bootstrapStatus.needsBootstrap && (
                    <button
                      type="button"
                      onClick={() => {
                        setError(null);
                        setShowGasSetupPanel(false);
                        setShowBootstrapForm(true);
                      }}
                      className="text-[11px] font-medium text-slate-500 hover:underline"
                    >
                      Atau aktifkan Konfigurasi Keamanan Awal manual
                    </button>
                  )}
                </div>
              )}

              <div className="pt-3 border-t border-slate-100 text-xs text-slate-500">
                <div className="font-semibold text-slate-700">Autentikasi Akun:</div>
                <p className="mt-0.5 leading-relaxed">
                  Username dan password dibaca langsung dari sheet{' '}
                  <span className="font-mono-tabular font-semibold text-slate-700">
                    {bootstrapStatus.authSheetName || 'USER'}
                  </span>{' '}
                  pada Google Spreadsheet database.
                </p>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}

export function ForcePasswordChangeView({
  user,
  onPasswordChanged,
  onLogout,
}: {
  user: AuthUser;
  onPasswordChanged: () => void;
  onLogout: () => void;
}) {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (newPassword.length < 6) {
      setError('Password baru minimal harus 6 karakter.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('Konfirmasi password baru tidak cocok.');
      return;
    }
    setLoading(true);
    try {
      await apiFetch('/api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      onPasswordChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mengubah password.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#0B1F3A] flex flex-col justify-center items-center p-4">
      <div className="w-full max-w-md bg-white rounded-2xl border border-slate-200 shadow-2xl p-6">
        <div className="flex items-center gap-3 mb-4">
          <div className="w-10 h-10 rounded-lg bg-amber-50 text-amber-700 flex items-center justify-center shrink-0">
            <KeyRound className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-lg font-bold text-[#0B1F3A]">
              Wajib Ganti Password Awal
            </h1>
            <p className="text-xs text-slate-500">
              Akun: <span className="font-semibold text-slate-800">{user.username}</span> (
              {user.role})
            </p>
          </div>
        </div>

        <p className="text-xs text-slate-600 mb-4 leading-relaxed">
          Demi keamanan operasional, Anda diwajibkan mengganti password bawaan sebelum
          mengakses dashboard dan data Work Order.
        </p>

        {error && (
          <div className="mb-4 p-3 rounded-lg bg-red-50 border border-red-200 text-xs font-medium text-red-700">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3.5">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Password Saat Ini
            </label>
            <input
              type="password"
              required
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              className="w-full h-11 px-3.5 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Password Baru (min. 6 karakter)
            </label>
            <input
              type="password"
              required
              minLength={6}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="w-full h-11 px-3.5 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Konfirmasi Password Baru
            </label>
            <input
              type="password"
              required
              minLength={6}
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              className="w-full h-11 px-3.5 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>
          <div className="flex items-center gap-2 pt-2">
            <button
              type="button"
              onClick={onLogout}
              className="h-11 px-4 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-sm font-medium"
            >
              Keluar
            </button>
            <button
              type="submit"
              disabled={loading}
              className="flex-1 h-11 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold disabled:opacity-60"
            >
              {loading ? 'Menyimpan...' : 'Simpan Password Baru'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
