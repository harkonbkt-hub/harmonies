import React, { useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  RefreshCw,
  UserCheck,
} from 'lucide-react';
import { apiFetch, setSessionToken } from '../lib/api.ts';
import type { AuthUser, BootstrapStatus } from '../types/sipeka.ts';
import { HarkonLogo } from './CommonUI.tsx';

export function LoginView({
  bootstrapStatus,
  onBootstrapComplete,
  onLoginSuccess,
}: {
  bootstrapStatus: BootstrapStatus;
  onBootstrapComplete: () => Promise<void> | void;
  onLoginSuccess: (user: AuthUser) => void;
}) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPass, setShowPass] = useState(false);

  const [loading, setLoading] = useState(false);
  const [reconnecting, setReconnecting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleRetryConnection = async () => {
    setReconnecting(true);
    setError(null);
    try {
      await onBootstrapComplete();
    } finally {
      setReconnecting(false);
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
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

          {bootstrapStatus.gasConnected ? (
            <div className="mb-4 px-3 py-2 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>
                Database Spreadsheet tersambung otomatis · Sheet{' '}
                <strong>{bootstrapStatus.authSheetName || 'USER'}</strong> (
                {bootstrapStatus.registeredUsersCount ?? 0} akun)
              </span>
            </div>
          ) : (
            <div className="mb-4 px-3 py-2.5 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-start justify-between gap-2">
              <div className="flex items-start gap-2 min-w-0">
                <AlertCircle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <div className="font-semibold">
                    Menyambungkan ke Database Spreadsheet...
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
                disabled={reconnecting}
                onClick={handleRetryConnection}
                className="inline-flex items-center gap-1 text-blue-700 font-semibold hover:underline whitespace-nowrap shrink-0 disabled:opacity-50"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${reconnecting ? 'animate-spin' : ''}`}
                />
                Coba Lagi
              </button>
            </div>
          )}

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

            <div className="pt-3 border-t border-slate-100 text-xs text-slate-500">
              <div className="font-semibold text-slate-700">Autentikasi Akun:</div>
              <p className="mt-0.5 leading-relaxed">
                Koneksi Database Spreadsheet dan GAS sudah tersimpan otomatis di sistem.
                Username dan password diverifikasi langsung dari sheet{' '}
                <span className="font-mono-tabular font-semibold text-slate-700">
                  {bootstrapStatus.authSheetName || 'USER'}
                </span>
                .
              </p>
            </div>
          </form>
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
