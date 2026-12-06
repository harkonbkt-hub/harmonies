import React, { useEffect, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Code2,
  Copy,
  Database,
  Download,
  ExternalLink,
  FolderOpen,
  FolderPlus,
  Link2,
  RefreshCw,
  ShieldAlert,
  Terminal,
  Trash2,
} from 'lucide-react';
import { apiFetch } from '../lib/api.ts';
import type { GoogleConnectionStatus, Role } from '../types/sipeka.ts';
import { ConfirmModal } from './CommonUI.tsx';

interface GasScriptResponse {
  code: string;
  filename: string;
  secret: string;
  dbFolderId: string;
  photoFolderId: string;
  spreadsheetId: string | null;
  defaultGasUrl?: string;
  defaultSpreadsheetId?: string;
}

export function GoogleGuidePage({
  role,
  status,
  onStatusUpdated,
  onNotify,
}: {
  role: Role;
  status: GoogleConnectionStatus | null;
  onStatusUpdated: (s: GoogleConnectionStatus) => void;
  onNotify: (type: 'success' | 'error', msg: string) => void;
}) {
  const [syncing, setSyncing] = useState(false);
  const [recreating, setRecreating] = useState(false);
  const [confirmDisconnect, setConfirmDisconnect] = useState(false);
  const [confirmRecreateDb, setConfirmRecreateDb] = useState(false);

  // GAS state
  const [gasData, setGasData] = useState<GasScriptResponse | null>(null);
  const [loadingGas, setLoadingGas] = useState(false);
  const [showGasCode, setShowGasCode] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [gasUrl, setGasUrl] = useState('');
  const [gasSecret, setGasSecret] = useState('');
  const [spreadsheetTarget, setSpreadsheetTarget] = useState('');
  const [forceNewOnConnect, setForceNewOnConnect] = useState(false);
  const [connectingGas, setConnectingGas] = useState(false);
  const [updatingTarget, setUpdatingTarget] = useState(false);

  const loadGasScript = async (silent = false, overrideTarget?: string) => {
    if (role !== 'Admin') return;
    setLoadingGas(true);
    try {
      const target = (overrideTarget ?? spreadsheetTarget).trim();
      const qs = target ? `?spreadsheetId=${encodeURIComponent(target)}` : '';
      const res = await apiFetch<GasScriptResponse>(`/api/google/gas-script${qs}`);
      setGasData(res);
      setGasSecret((prev) => prev || res.secret);
      setGasUrl((prev) => prev || res.defaultGasUrl || '');
      setSpreadsheetTarget(
        (prev) => prev || res.spreadsheetId || res.defaultSpreadsheetId || ''
      );
    } catch (err) {
      if (!silent) {
        onNotify(
          'error',
          err instanceof Error
            ? err.message
            : 'Gagal membuat script Google Apps Script.'
        );
      }
    } finally {
      setLoadingGas(false);
    }
  };

  useEffect(() => {
    if (role === 'Admin') {
      void loadGasScript(true);
    }
  }, [role, status?.spreadsheetId]);

  const handleConnectGas = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!gasUrl.trim()) {
      onNotify('error', 'Masukkan URL Web App Google Apps Script (/exec).');
      return;
    }
    setConnectingGas(true);
    try {
      const updated = await apiFetch<GoogleConnectionStatus>('/api/google/connect-gas', {
        method: 'POST',
        body: JSON.stringify({
          webAppUrl: gasUrl.trim(),
          secret: gasSecret.trim() || undefined,
          forceNew: forceNewOnConnect,
          spreadsheetTarget:
            !forceNewOnConnect && spreadsheetTarget.trim()
              ? spreadsheetTarget.trim()
              : undefined,
        }),
      });
      onStatusUpdated(updated);
      await loadGasScript(true);
      onNotify(
        'success',
        forceNewOnConnect
          ? 'Terhubung via Google Apps Script dan Spreadsheet database baru berhasil dibentuk.'
          : 'Berhasil terhubung ke Google Drive & Spreadsheet melalui Google Apps Script.'
      );
    } catch (err) {
      onNotify(
        'error',
        err instanceof Error ? err.message : 'Gagal menghubungkan GAS Web App.'
      );
      try {
        const latest = await apiFetch<GoogleConnectionStatus>('/api/google/status');
        onStatusUpdated(latest);
      } catch {
        // ignore secondary status fetch failure
      }
    } finally {
      setConnectingGas(false);
    }
  };

  const handleApplySpreadsheetTarget = async () => {
    if (!spreadsheetTarget.trim()) {
      onNotify('error', 'Masukkan Link atau ID Google Spreadsheet terlebih dahulu.');
      return;
    }
    setUpdatingTarget(true);
    try {
      const updated = await apiFetch<GoogleConnectionStatus>(
        '/api/google/spreadsheet-target',
        {
          method: 'POST',
          body: JSON.stringify({ spreadsheetTarget: spreadsheetTarget.trim() }),
        }
      );
      onStatusUpdated(updated);
      await loadGasScript(false, spreadsheetTarget.trim());
      onNotify(
        'success',
        updated.mode === 'gas'
          ? 'Target Spreadsheet berhasil diganti dan 12 sheet telah diverifikasi.'
          : 'ID Spreadsheet target disematkan ke script GAS. Unduh/salin ulang kode GAS lalu deploy.'
      );
    } catch (err) {
      onNotify(
        'error',
        err instanceof Error ? err.message : 'Gagal mengganti target Spreadsheet.'
      );
    } finally {
      setUpdatingTarget(false);
    }
  };

  const handleCopyGasCode = async () => {
    if (!gasData?.code) return;
    try {
      await navigator.clipboard.writeText(gasData.code);
      setCopiedCode(true);
      onNotify('success', 'Kode Google Apps Script berhasil disalin ke clipboard.');
      setTimeout(() => setCopiedCode(false), 2500);
    } catch {
      onNotify('error', 'Browser menolak akses clipboard. Gunakan tombol Unduh .gs.');
    }
  };

  const handleDownloadGasCode = () => {
    if (!gasData?.code) return;
    const blob = new Blob([gasData.code], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = gasData.filename || 'HARMONI_HARKON_GAS.gs';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    onNotify('success', 'File HARMONI_HARKON_GAS.gs berhasil diunduh.');
  };

  const handleSyncSchema = async () => {
    setSyncing(true);
    try {
      const updated = await apiFetch<GoogleConnectionStatus>('/api/google/sync', {
        method: 'POST',
      });
      onStatusUpdated(updated);
      onNotify(
        'success',
        'Struktur 12 sheet & folder Google Drive berhasil diverifikasi melalui GAS.'
      );
    } catch (err) {
      onNotify(
        'error',
        err instanceof Error ? err.message : 'Gagal memverifikasi Spreadsheet via GAS.'
      );
      try {
        const latest = await apiFetch<GoogleConnectionStatus>('/api/google/status');
        onStatusUpdated(latest);
      } catch {
        // ignore secondary status fetch failure
      }
    } finally {
      setSyncing(false);
    }
  };

  const handleDisconnect = async () => {
    setConfirmDisconnect(false);
    try {
      const updated = await apiFetch<GoogleConnectionStatus>(
        '/api/google/reset-connections',
        { method: 'POST' }
      );
      setGasUrl('');
      onStatusUpdated(updated);
      await loadGasScript(true);
      onNotify(
        'success',
        'Semua koneksi database GAS & cache ID Spreadsheet berhasil dihapus.'
      );
    } catch (err) {
      onNotify(
        'error',
        err instanceof Error ? err.message : 'Gagal menghapus koneksi database.'
      );
    }
  };

  const handleRecreateFreshDatabase = async () => {
    setConfirmRecreateDb(false);
    if (status?.mode !== 'gas' && !gasUrl.trim()) {
      onNotify(
        'error',
        'Hubungkan URL Web App GAS (/exec) terlebih dahulu di formulir bawah sebelum membentuk database baru.'
      );
      return;
    }
    setRecreating(true);
    try {
      const body =
        status?.mode !== 'gas' && gasUrl.trim()
          ? { webAppUrl: gasUrl.trim(), secret: gasSecret.trim() || undefined }
          : {};
      const updated = await apiFetch<GoogleConnectionStatus>(
        '/api/google/recreate-database',
        {
          method: 'POST',
          body: JSON.stringify(body),
        }
      );
      onStatusUpdated(updated);
      await loadGasScript(true);
      onNotify(
        'success',
        'Database baru harmoni_data berhasil dibentuk melalui GAS di Folder Database & Folder Foto terverifikasi.'
      );
    } catch (err) {
      onNotify(
        'error',
        err instanceof Error ? err.message : 'Gagal membentuk database baru melalui GAS.'
      );
      try {
        const latest = await apiFetch<GoogleConnectionStatus>('/api/google/status');
        onStatusUpdated(latest);
      } catch {
        // ignore secondary status fetch failure
      }
    } finally {
      setRecreating(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Status Koneksi GAS */}
      <div className="bg-white border border-slate-200 rounded-xl p-5">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
          <div>
            <h2 className="text-lg font-bold text-[#0B1F3A]">
              Koneksi Database &amp; Folder Foto via Google Apps Script (GAS)
            </h2>
            <p className="text-xs text-slate-500 mt-1">
              Seluruh akses ke Spreadsheet Database dan Folder Penyimpanan Foto Google Drive
              dijalankan secara eksklusif melalui Google Apps Script Web App yang dibuat
              otomatis oleh HARMONI.
            </p>
          </div>
          {role === 'Admin' && (
            <div className="flex flex-wrap items-center gap-2.5">
              {status?.mode === 'gas' && (
                <button
                  type="button"
                  disabled={syncing || recreating}
                  onClick={handleSyncSchema}
                  className="inline-flex items-center gap-2 h-11 px-4 rounded-lg bg-[#0B1F3A] hover:bg-[#102A43] text-white text-xs font-semibold disabled:opacity-60"
                >
                  <RefreshCw className={`w-4 h-4 ${syncing ? 'animate-spin' : ''}`} />
                  Verifikasi Schema Sheet
                </button>
              )}
              <button
                type="button"
                disabled={recreating || syncing || connectingGas}
                onClick={() => setConfirmRecreateDb(true)}
                className="inline-flex items-center gap-1.5 h-11 px-4 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold disabled:opacity-60"
              >
                <FolderPlus className="w-4 h-4" />
                {recreating ? 'Membentuk Database...' : 'Bentuk Database Baru'}
              </button>
              <button
                type="button"
                disabled={recreating || syncing}
                onClick={() => setConfirmDisconnect(true)}
                className="inline-flex items-center gap-1.5 h-11 px-3.5 rounded-lg border border-red-300 bg-red-50 hover:bg-red-100 text-xs font-semibold text-red-700 disabled:opacity-60"
              >
                <Trash2 className="w-4 h-4" />
                Hapus Semua Koneksi
              </button>
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-5">
          <div className="border border-slate-200 rounded-lg p-4 bg-slate-50/70">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-bold text-[#0B1F3A]">
                <Database className="w-4 h-4 text-blue-700" />
                Google Spreadsheet Database
              </div>
              {status?.connected && status.sheetsReady ? (
                <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700">
                  <CheckCircle2 className="w-4 h-4" />
                  Terhubung via GAS
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-700">
                  <ShieldAlert className="w-4 h-4" />
                  Belum Aktif
                </span>
              )}
            </div>
            <dl className="mt-3 space-y-1.5 text-xs">
              <div className="flex justify-between gap-2">
                <dt className="text-slate-500">Nama Database</dt>
                <dd className="font-mono-tabular font-semibold text-slate-800">
                  {status?.spreadsheetName || 'harmoni_data'}
                </dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-slate-500">Jalur Koneksi</dt>
                <dd className="font-semibold text-slate-800">
                  {status?.mode === 'gas'
                    ? status.connectedLabel || 'Google Apps Script (Web App)'
                    : 'Menunggu URL Web App GAS'}
                </dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-slate-500">Spreadsheet ID</dt>
                <dd className="font-mono-tabular text-slate-700 truncate max-w-[230px]">
                  {status?.spreadsheetId || 'Otomatis dibentuk oleh GAS'}
                </dd>
              </div>
              {status?.spreadsheetUrl && (
                <div className="pt-1">
                  <a
                    href={status.spreadsheetUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-blue-700 hover:underline font-semibold"
                  >
                    Buka Spreadsheet di Google Sheets
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                </div>
              )}
            </dl>
          </div>

          <div className="border border-slate-200 rounded-lg p-4 bg-slate-50/70">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-bold text-[#0B1F3A]">
                <FolderOpen className="w-4 h-4 text-blue-700" />
                Google Drive Folder Target (Terikat di GAS)
              </div>
              {status?.connected ? (
                <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700">
                  <CheckCircle2 className="w-4 h-4" />
                  Terverifikasi via GAS
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500">
                  Menunggu Koneksi GAS
                </span>
              )}
            </div>
            <dl className="mt-3 space-y-1.5 text-xs">
              <div>
                <dt className="text-slate-500">Folder Database Spreadsheet</dt>
                <dd className="font-mono-tabular text-slate-800 break-all">
                  {status?.dbFolderId || '1VaOgwLZqbMEXdf_QlU5oaPB-KCwaY1JU'}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Folder Penyimpanan Foto</dt>
                <dd className="font-mono-tabular text-slate-800 break-all">
                  {status?.photoFolderId || '1hxYVarLFS5-Aysz0Zksj-zumLMtTYvVn'}
                </dd>
              </div>
              <div className="text-slate-500 pt-1">
                Struktur folder foto otomatis:{' '}
                <span className="font-mono-tabular text-slate-700">
                  Tahun / Bulan / DD-MM-YYYY / Nomor_WO
                </span>
              </div>
            </dl>
          </div>
        </div>

        {status?.errorMessage && (
          <div className="mt-4 p-4 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
            <strong>Detail Kendala Koneksi GAS:</strong> {status.errorMessage}
          </div>
        )}
      </div>

      {/* Google Apps Script (GAS) Otomatis */}
      {role === 'Admin' && (
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <Code2 className="w-5 h-5 text-blue-700" />
                <h3 className="text-base font-bold text-[#0B1F3A]">
                  Google Apps Script (GAS) Otomatis — HARMONI Bridge
                </h3>
              </div>
              <p className="text-xs text-slate-500 mt-1">
                Script GAS dihasilkan otomatis dengan Folder Database{' '}
                <code className="bg-slate-100 px-1 rounded">
                  1VaOgwLZqbMEXdf_QlU5oaPB-KCwaY1JU
                </code>{' '}
                dan Folder Foto{' '}
                <code className="bg-slate-100 px-1 rounded">
                  1hxYVarLFS5-Aysz0Zksj-zumLMtTYvVn
                </code>
                .
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={loadingGas || !gasData}
                onClick={handleCopyGasCode}
                className="inline-flex items-center gap-1.5 h-11 px-3.5 rounded-lg border border-slate-300 hover:bg-slate-50 text-xs font-semibold text-slate-700 disabled:opacity-50"
              >
                {copiedCode ? (
                  <Check className="w-4 h-4 text-emerald-600" />
                ) : (
                  <Copy className="w-4 h-4" />
                )}
                {copiedCode ? 'Tersalin' : 'Salin Kode GAS'}
              </button>
              <button
                type="button"
                disabled={loadingGas || !gasData}
                onClick={handleDownloadGasCode}
                className="inline-flex items-center gap-1.5 h-11 px-3.5 rounded-lg bg-[#0B1F3A] hover:bg-[#102A43] text-white text-xs font-semibold disabled:opacity-50"
              >
                <Download className="w-4 h-4" />
                Unduh HARMONI_HARKON_GAS.gs
              </button>
              <a
                href="https://script.google.com/home/start"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 h-11 px-3.5 rounded-lg border border-blue-200 bg-blue-50 hover:bg-blue-100 text-xs font-semibold text-blue-800"
              >
                Buka script.google.com
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="border border-slate-200 rounded-lg p-4 bg-slate-50/70 space-y-2.5">
              <div className="text-xs font-bold text-[#0B1F3A]">
                Langkah Pemasangan GAS di Akun Google Pemilik Drive:
              </div>
              <ol className="text-xs text-slate-700 space-y-1.5 list-decimal pl-4 leading-relaxed">
                <li>
                  Klik <strong>Salin Kode GAS</strong> atau{' '}
                  <strong>Unduh HARMONI_HARKON_GAS.gs</strong> di atas, lalu buka{' '}
                  <span className="font-semibold">script.google.com</span> menggunakan akun
                  pemilik folder Google Drive.
                </li>
                <li>
                  Buat project baru, tempel seluruh kode ke{' '}
                  <code className="bg-white px-1 rounded border border-slate-200">
                    Code.gs
                  </code>
                  , lalu simpan.
                </li>
                <li>
                  Jalankan fungsi{' '}
                  <code className="bg-white px-1 rounded border border-slate-200 font-semibold">
                    setupDatabaseHarkon
                  </code>{' '}
                  (atau{' '}
                  <code className="bg-white px-1 rounded border border-slate-200 font-semibold">
                    recreateDatabaseHarkon
                  </code>
                  ) satu kali dan berikan izin akses Drive &amp; Sheets pada akun Anda.
                </li>
                <li>
                  Klik <strong>Deploy &rarr; New deployment &rarr; Web app</strong>, pilih{' '}
                  <em>Execute as: Me</em> dan <em>Who has access: Anyone</em>, lalu salin URL
                  Web App (<code className="bg-white px-1 rounded border border-slate-200">/exec</code>) ke formulir di samping.
                </li>
              </ol>
              {gasData?.secret && (
                <div className="pt-1 flex items-center justify-between gap-2 text-xs bg-white border border-slate-200 rounded-lg px-3 py-2">
                  <span className="text-slate-500">GAS Shared Secret:</span>
                  <code className="font-mono-tabular font-semibold text-[#0B1F3A] select-all">
                    {gasData.secret}
                  </code>
                </div>
              )}
            </div>

            <form
              onSubmit={handleConnectGas}
              className="border border-slate-200 rounded-lg p-4 space-y-3 bg-white"
            >
              <div className="flex items-center gap-2 text-xs font-bold text-[#0B1F3A]">
                <Link2 className="w-4 h-4 text-blue-700" />
                Hubungkan Web App Google Apps Script
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  URL Web App Deployment (<span className="font-mono-tabular">/exec</span>)
                </label>
                <input
                  type="url"
                  required
                  value={gasUrl}
                  onChange={(e) => setGasUrl(e.target.value)}
                  placeholder="https://script.google.com/macros/s/.../exec"
                  className="w-full h-11 px-3 rounded-lg border border-slate-300 text-xs font-mono-tabular focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  GAS Shared Secret (sesuai DEFAULT_SHARED_SECRET di script)
                </label>
                <input
                  type="text"
                  value={gasSecret}
                  onChange={(e) => setGasSecret(e.target.value)}
                  placeholder="Otomatis terisi dari script"
                  className="w-full h-11 px-3 rounded-lg border border-slate-300 text-xs font-mono-tabular focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Link atau ID Google Spreadsheet Target (Opsional)
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={spreadsheetTarget}
                    onChange={(e) => setSpreadsheetTarget(e.target.value)}
                    disabled={forceNewOnConnect}
                    placeholder="https://docs.google.com/spreadsheets/d/... atau ID"
                    className="flex-1 h-11 px-3 rounded-lg border border-slate-300 text-xs font-mono-tabular focus:outline-none focus:ring-2 focus:ring-blue-600 disabled:bg-slate-100"
                  />
                  <button
                    type="button"
                    disabled={updatingTarget || forceNewOnConnect || !spreadsheetTarget.trim()}
                    onClick={handleApplySpreadsheetTarget}
                    className="h-11 px-3 rounded-lg border border-slate-300 hover:bg-slate-50 text-xs font-semibold text-slate-700 whitespace-nowrap disabled:opacity-50"
                  >
                    {updatingTarget ? 'Menyimpan...' : 'Pakai ID Ini'}
                  </button>
                </div>
              </div>
              <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={forceNewOnConnect}
                  onChange={(e) => setForceNewOnConnect(e.target.checked)}
                  className="w-4 h-4 rounded border-slate-300 text-blue-700 focus:ring-blue-600"
                />
                <span>Langsung bentuk Spreadsheet database baru saat terhubung</span>
              </label>
              <div className="flex items-center justify-between gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setShowGasCode((v) => !v)}
                  className="text-xs font-semibold text-blue-700 hover:underline"
                >
                  {showGasCode ? 'Sembunyikan Pratinjau Kode' : 'Lihat Pratinjau Kode GAS'}
                </button>
                <button
                  type="submit"
                  disabled={connectingGas}
                  className="inline-flex items-center gap-2 h-11 px-4 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold disabled:opacity-60"
                >
                  <Link2 className="w-4 h-4" />
                  {connectingGas ? 'Menghubungkan GAS...' : 'Hubungkan via GAS'}
                </button>
              </div>
            </form>
          </div>

          {showGasCode && gasData?.code && (
            <div className="border border-slate-200 rounded-lg overflow-hidden">
              <div className="bg-slate-900 text-slate-300 px-3.5 py-2 text-xs font-mono-tabular flex items-center justify-between">
                <span>{gasData.filename}</span>
                <span>{gasData.code.split('\n').length} baris</span>
              </div>
              <pre className="bg-slate-950 text-slate-100 p-4 text-[11px] font-mono-tabular overflow-x-auto max-h-80 leading-relaxed">
                {gasData.code}
              </pre>
            </div>
          )}
        </div>
      )}

      {/* Panduan Konfigurasi Produksi */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex items-center gap-2 text-sm font-bold text-[#0B1F3A]">
          <Terminal className="w-4 h-4 text-blue-700" />
          Konfigurasi Permanen Environment Variables (Opsional untuk Server Produksi)
        </div>
        <p className="text-xs text-slate-600">
          Agar koneksi GAS otomatis aktif setiap kali server dinyalakan ulang, simpan URL dan
          Secret GAS pada Environment Variables server:
        </p>
        <div className="bg-slate-900 text-slate-100 rounded-lg p-3.5 text-xs font-mono-tabular overflow-x-auto space-y-1">
          <div>
            GAS_WEBAPP_URL=
            {gasData?.defaultGasUrl ||
              'https://script.google.com/macros/s/AKfycbwa7ZtDorYkV84fz6D0YWsV235umId_ZWcFZ6h4Fx9MZoYGOk0m1t5UnDsSPxa9pqPkYA/exec'}
          </div>
          <div>GAS_SHARED_SECRET=SecretGASAnda</div>
          <div>
            GOOGLE_DRIVE_DB_FOLDER_ID=
            {gasData?.dbFolderId || '1VaOgwLZqbMEXdf_QlU5oaPB-KCwaY1JU'}
          </div>
          <div>GOOGLE_SPREADSHEET_NAME=harmoni_data</div>
          <div>
            GOOGLE_SPREADSHEET_ID=
            {gasData?.defaultSpreadsheetId || '1inPMU8qnkhJ-CD0dbOxNoYyO3BQzpa4a55AdTXgOgrA'}
          </div>
          <div>GOOGLE_DRIVE_PHOTO_FOLDER_ID=1hxYVarLFS5-Aysz0Zksj-zumLMtTYvVn</div>
          <div>INITIAL_ADMIN_PASSWORD=PasswordAdminKuatAnda</div>
          <div>INITIAL_USER_PASSWORD=PasswordAwalTimAnda</div>
          <div className="pt-1">
            # Build frontend &amp; jalankan server produksi di port 3000:
          </div>
          <div>npm install &amp;&amp; npm run build &amp;&amp; NODE_ENV=production npm start</div>
        </div>
      </div>

      <ConfirmModal
        open={confirmDisconnect}
        title="Hapus Semua Koneksi Database GAS?"
        message="URL Web App GAS dan cache ID Spreadsheet di server akan dihapus bersih tanpa menyentuh file yang sudah ada di Google Drive. Anda dapat menghubungkan URL GAS baru atau membentuk database baru setelahnya."
        confirmLabel="Hapus Semua Koneksi"
        danger
        onConfirm={handleDisconnect}
        onCancel={() => setConfirmDisconnect(false)}
      />

      <ConfirmModal
        open={confirmRecreateDb}
        title="Bentuk Database Spreadsheet Baru via GAS?"
        message="Google Apps Script akan membuat file Spreadsheet baru bernama harmoni_data dengan 12 sheet lengkap di Folder Database (1VaOgwLZqbMEXdf_QlU5oaPB-KCwaY1JU) dan memverifikasi Folder Penyimpanan Foto (1hxYVarLFS5-Aysz0Zksj-zumLMtTYvVn)."
        confirmLabel="Bentuk Database Baru"
        onConfirm={handleRecreateFreshDatabase}
        onCancel={() => setConfirmRecreateDb(false)}
      />
    </div>
  );
}
