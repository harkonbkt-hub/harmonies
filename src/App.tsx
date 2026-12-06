import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ClipboardList,
  Database,
  FilePlus2,
  FileText,
  Layers,
  LayoutDashboard,
  LogOut,
  Menu,
  RefreshCw,
  Settings2,
  Users as UsersIcon,
  X,
} from 'lucide-react';
import {
  apiFetch,
  getSessionToken,
  registerSessionExpiredHandler,
  setSessionToken,
} from './lib/api.ts';
import { isoInputToDdmmyyyy } from './lib/format.ts';
import type {
  AuthUser,
  BootstrapStatus,
  DashboardSummary,
  GoogleConnectionStatus,
  MasterJenisPekerjaan,
  MasterMaterial,
  MasterPenyulang,
  MasterTim,
  MasterUlp,
  WorkOrderFull,
} from './types/sipeka.ts';
import { ConfirmModal, HarkonLogo, ToastBanner } from './components/CommonUI.tsx';
import { DashboardView } from './components/DashboardView.tsx';
import { GoogleGuidePage } from './components/GoogleGuidePage.tsx';
import { ForcePasswordChangeView, LoginView } from './components/LoginView.tsx';
import { LpkView } from './components/LpkView.tsx';
import { MasterDataView } from './components/MasterDataView.tsx';
import { RealisasiView } from './components/RealisasiView.tsx';
import { RekapJasaMaterialView } from './components/RekapJasaMaterialView.tsx';
import { UserManagementView } from './components/UserManagementView.tsx';
import { WorkOrderDetailModal } from './components/WorkOrderDetailModal.tsx';
import { WorkOrderForm } from './components/WorkOrderForm.tsx';

type NavTab =
  | 'dashboard'
  | 'input'
  | 'realisasi'
  | 'rekap'
  | 'lpk'
  | 'master'
  | 'users'
  | 'google';

export default function App() {
  const [bootstrapStatus, setBootstrapStatus] = useState<BootstrapStatus | null>(
    null
  );
  const [user, setUser] = useState<AuthUser | null>(null);
  const [activeTab, setActiveTab] = useState<NavTab>('dashboard');
  const [mobileMoreOpen, setMobileMoreOpen] = useState(false);

  const [googleStatus, setGoogleStatus] =
    useState<GoogleConnectionStatus | null>(null);
  const [masters, setMasters] = useState<{
    tim: MasterTim[];
    ulp: MasterUlp[];
    penyulang: MasterPenyulang[];
    jenisPekerjaan: MasterJenisPekerjaan[];
    material: MasterMaterial[];
  }>({
    tim: [],
    ulp: [],
    penyulang: [],
    jenisPekerjaan: [],
    material: [],
  });
  const [workOrders, setWorkOrders] = useState<WorkOrderFull[]>([]);
  const [dashboardSummary, setDashboardSummary] =
    useState<DashboardSummary | null>(null);
  const [dateFilter, setDateFilter] = useState({ startIso: '', endIso: '' });

  const [loadingData, setLoadingData] = useState(false);
  const [detailModal, setDetailModal] = useState<{
    wo: WorkOrderFull;
    mode: 'detail' | 'realisasi';
  } | null>(null);
  const [confirmLogout, setConfirmLogout] = useState(false);
  const [toast, setToast] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  const notify = useCallback((type: 'success' | 'error', message: string) => {
    setToast({ type, message });
    setTimeout(() => {
      setToast((prev) => (prev?.message === message ? null : prev));
    }, 5000);
  }, []);

  const loadBootstrap = useCallback(async () => {
    try {
      const st = await apiFetch<BootstrapStatus>('/api/auth/bootstrap-status');
      setBootstrapStatus(st);
    } catch {
      setBootstrapStatus({ needsBootstrap: false, hasEnvAdminPassword: false });
    }
  }, []);

  useEffect(() => {
    loadBootstrap();
  }, [loadBootstrap]);

  useEffect(() => {
    registerSessionExpiredHandler((msg) => {
      setUser(null);
      setDetailModal(null);
      setWorkOrders([]);
      setDashboardSummary(null);
      notify(
        'error',
        msg || 'Sesi login Anda telah berakhir. Silakan masuk kembali.'
      );
    });
    return () => registerSessionExpiredHandler(null);
  }, [notify]);

  const loadWorkspaceData = useCallback(async () => {
    if (!getSessionToken()) return;
    setLoadingData(true);
    try {
      const gStatus = await apiFetch<GoogleConnectionStatus>('/api/google/status');
      setGoogleStatus(gStatus);

      if (!gStatus.connected) {
        setLoadingData(false);
        return;
      }

      const params = new URLSearchParams();
      if (dateFilter.startIso) {
        params.set('startDate', isoInputToDdmmyyyy(dateFilter.startIso));
      }
      if (dateFilter.endIso) {
        params.set('endDate', isoInputToDdmmyyyy(dateFilter.endIso));
      }
      const qs = params.toString() ? `?${params.toString()}` : '';

      const [mRes, woRes, dashRes] = await Promise.all([
        apiFetch<typeof masters>('/api/masters/all'),
        apiFetch<{ workOrders: WorkOrderFull[] }>('/api/work-orders'),
        apiFetch<{ summary: DashboardSummary }>(`/api/dashboard${qs}`),
      ]);

      setMasters(mRes);
      setWorkOrders(woRes.workOrders);
      setDashboardSummary(dashRes.summary);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal memuat data.';
      if (msg.includes('Sesi')) {
        setSessionToken(null);
        setUser(null);
      } else {
        notify('error', msg);
      }
    } finally {
      setLoadingData(false);
    }
  }, [dateFilter, notify]);

  useEffect(() => {
    if (user && !user.mustChangePassword) {
      loadWorkspaceData();
    }
  }, [user, loadWorkspaceData]);

  const handleLogout = async () => {
    setConfirmLogout(false);
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore
    }
    setSessionToken(null);
    setUser(null);
    setActiveTab('dashboard');
    setWorkOrders([]);
    setDashboardSummary(null);
    void loadBootstrap();
  };

  if (!bootstrapStatus) {
    return (
      <div className="min-h-screen bg-[#0B1F3A] flex items-center justify-center text-white text-sm">
        Memuat HARMONI...
      </div>
    );
  }

  if (!user) {
    return (
      <>
        <LoginView
          bootstrapStatus={bootstrapStatus}
          onBootstrapComplete={loadBootstrap}
          onLoginSuccess={(u) => {
            setUser(u);
            setActiveTab('dashboard');
          }}
        />
        <ToastBanner toast={toast} onDismiss={() => setToast(null)} />
      </>
    );
  }

  if (user.mustChangePassword) {
    return (
      <>
        <ForcePasswordChangeView
          user={user}
          onPasswordChanged={() => {
            setUser({ ...user, mustChangePassword: false });
            notify('success', 'Password berhasil diperbarui.');
          }}
          onLogout={handleLogout}
        />
        <ToastBanner toast={toast} onDismiss={() => setToast(null)} />
      </>
    );
  }

  const navItems: Array<{
    key: NavTab;
    label: string;
    mobileLabel: string;
    icon: React.ReactNode;
  }> =
    user.role === 'Users'
      ? [
          {
            key: 'dashboard',
            label: 'Dashboard',
            mobileLabel: 'Dashboard',
            icon: <LayoutDashboard className="w-5 h-5" />,
          },
          {
            key: 'input',
            label: 'Input Pekerjaan',
            mobileLabel: 'Input',
            icon: <FilePlus2 className="w-5 h-5" />,
          },
          {
            key: 'realisasi',
            label: 'Realisasi',
            mobileLabel: 'Realisasi',
            icon: <ClipboardList className="w-5 h-5" />,
          },
        ]
      : user.role === 'Adm'
      ? [
          {
            key: 'dashboard',
            label: 'Dashboard Ringkas',
            mobileLabel: 'Dashboard',
            icon: <LayoutDashboard className="w-5 h-5" />,
          },
          {
            key: 'realisasi',
            label: 'Realisasi Lengkap',
            mobileLabel: 'Realisasi',
            icon: <ClipboardList className="w-5 h-5" />,
          },
          {
            key: 'rekap',
            label: 'Rekap Jasa & Material',
            mobileLabel: 'Rekap',
            icon: <Layers className="w-5 h-5" />,
          },
          {
            key: 'lpk',
            label: 'LPK',
            mobileLabel: 'LPK',
            icon: <FileText className="w-5 h-5" />,
          },
        ]
      : [
          {
            key: 'dashboard',
            label: 'Dashboard',
            mobileLabel: 'Dashboard',
            icon: <LayoutDashboard className="w-5 h-5" />,
          },
          {
            key: 'input',
            label: 'Data Pekerjaan',
            mobileLabel: 'Input',
            icon: <FilePlus2 className="w-5 h-5" />,
          },
          {
            key: 'realisasi',
            label: 'Realisasi Lengkap',
            mobileLabel: 'Realisasi',
            icon: <ClipboardList className="w-5 h-5" />,
          },
          {
            key: 'rekap',
            label: 'Rekap Jasa & Material',
            mobileLabel: 'Rekap',
            icon: <Layers className="w-5 h-5" />,
          },
          {
            key: 'lpk',
            label: 'LPK',
            mobileLabel: 'LPK',
            icon: <FileText className="w-5 h-5" />,
          },
          {
            key: 'master',
            label: 'Setting Master Data',
            mobileLabel: 'Master',
            icon: <Settings2 className="w-5 h-5" />,
          },
          {
            key: 'users',
            label: 'Manajemen User',
            mobileLabel: 'User',
            icon: <UsersIcon className="w-5 h-5" />,
          },
          {
            key: 'google',
            label: 'Koneksi GAS',
            mobileLabel: 'GAS',
            icon: <Database className="w-5 h-5" />,
          },
        ];

  const primaryMobileTabs =
    user.role === 'Admin' ? navItems.slice(0, 4) : navItems;

  return (
    <div className="min-h-screen bg-[#F4F6F9] text-[#0F172A] flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:fixed lg:inset-y-0 bg-[#0B1F3A] text-white border-r border-slate-800 no-print">
        <div className="px-5 py-5 border-b border-white/10">
          <HarkonLogo light />
        </div>

        <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
          {navItems.map((item) => {
            const active = activeTab === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => setActiveTab(item.key)}
                className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-blue-600 text-white font-semibold'
                    : 'text-slate-300 hover:bg-white/10 hover:text-white'
                }`}
              >
                {item.icon}
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-white/10 space-y-3">
          <div className="text-xs">
            <div className="font-bold text-white truncate">{user.namaLengkap}</div>
            <div className="text-slate-300 mt-0.5">
              {user.username} · {user.role}
              {user.role === 'Users' ? ` · ${user.namaTim}` : ''}
            </div>
          </div>
          <button
            type="button"
            onClick={() => setConfirmLogout(true)}
            className="w-full h-10 px-3 rounded-lg bg-white/10 hover:bg-red-600/80 text-white text-xs font-semibold inline-flex items-center justify-center gap-2 transition-colors"
          >
            <LogOut className="w-4 h-4" />
            Logout
          </button>
          <div className="text-[10px] text-blue-200/80 text-center tracking-wide pt-1">
            Terintegrasi • Terukur • Transparan • Akuntabel
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 lg:pl-64 flex flex-col min-w-0">
        {/* Top Header */}
        <header className="sticky top-0 z-30 h-[52px] bg-white/95 backdrop-blur-md border-b border-slate-200 px-4 lg:px-6 flex items-center justify-between gap-4 no-print">
          <div className="flex items-center gap-3 min-w-0">
            <div className="lg:hidden">
              <HarkonLogo compact />
            </div>
            <h1 className="hidden lg:block text-sm font-bold text-[#0B1F3A] truncate">
              {navItems.find((n) => n.key === activeTab)?.label || 'HARMONI'}
            </h1>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            {/* Google Drive & Sheets Connection Indicator */}
            {googleStatus && (
              <button
                type="button"
                onClick={() => {
                  if (user.role === 'Admin') setActiveTab('google');
                }}
                className={`h-8 px-2.5 rounded-lg border text-[11px] font-semibold inline-flex items-center gap-1.5 whitespace-nowrap ${
                  googleStatus.connected
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                    : 'bg-amber-50 border-amber-200 text-amber-800'
                }`}
              >
                {googleStatus.connected ? (
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                ) : (
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                )}
                <span className="hidden sm:inline">
                  {googleStatus.connected
                    ? 'Google Apps Script Aktif'
                    : 'GAS Belum Terhubung'}
                </span>
                <span className="sm:hidden">
                  {googleStatus.connected ? 'GAS Aktif' : 'GAS Off'}
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={loadWorkspaceData}
              disabled={loadingData}
              className="w-9 h-9 rounded-lg border border-slate-200 hover:bg-slate-100 flex items-center justify-center text-slate-600"
              aria-label="Segarkan data"
            >
              <RefreshCw
                className={`w-4 h-4 ${loadingData ? 'animate-spin' : ''}`}
              />
            </button>
          </div>
        </header>

        {/* Main Viewport */}
        <main className="flex-1 p-4 lg:p-6 pb-24 lg:pb-8 max-w-7xl w-full mx-auto">
          {/* Google Not Connected Banner */}
          {googleStatus && !googleStatus.connected && activeTab !== 'google' && (
            <div className="mb-5 bg-white border border-amber-300 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 no-print">
              <div className="flex items-start gap-3">
                <AlertCircle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
                <div className="text-xs">
                  <div className="font-bold text-[#0B1F3A] text-sm">
                    Koneksi Google Apps Script (GAS) Belum Terhubung
                  </div>
                  <p className="text-slate-600 mt-0.5 leading-relaxed">
                    {user.role === 'Admin'
                      ? 'Silakan salin script GAS otomatis dari menu Koneksi GAS, deploy sebagai Web App di script.google.com, lalu hubungkan URL (/exec) agar HARMONI terhubung ke harmoni_data.'
                      : 'Koneksi Google Apps Script (GAS) belum diaktifkan oleh Administrator. Hubungi Admin untuk mengaktifkan integrasi.'}
                  </p>
                </div>
              </div>
              {user.role === 'Admin' && (
                <button
                  type="button"
                  onClick={() => setActiveTab('google')}
                  className="h-10 px-4 rounded-lg bg-[#1D4ED8] hover:bg-blue-800 text-white text-xs font-semibold whitespace-nowrap shrink-0"
                >
                  Buka Konfigurasi GAS
                </button>
              )}
            </div>
          )}

          {activeTab === 'dashboard' && (
            <DashboardView
              user={user}
              summary={dashboardSummary}
              recentWorkOrders={workOrders}
              workOrders={workOrders}
              masters={masters}
              loading={loadingData}
              dateFilter={dateFilter}
              onDateFilterChange={setDateFilter}
              onNavigate={(tab) => setActiveTab(tab as NavTab)}
              onOpenWorkOrder={(wo) =>
                setDetailModal({ wo, mode: 'detail' })
              }
            />
          )}

          {activeTab === 'input' &&
            (user.role === 'Users' || user.role === 'Admin') && (
              <WorkOrderForm
                user={user}
                masters={masters}
                onSaved={async () => {
                  await loadWorkspaceData();
                  setActiveTab('realisasi');
                }}
                onNotify={notify}
              />
            )}

          {activeTab === 'realisasi' && (
            <RealisasiView
              user={user}
              workOrders={workOrders}
              masters={masters}
              onOpenDetail={(wo, mode) => setDetailModal({ wo, mode })}
            />
          )}

          {activeTab === 'rekap' && (user.role === 'Admin' || user.role === 'Adm') && (
            <RekapJasaMaterialView
              user={user}
              workOrders={workOrders}
              masters={masters}
            />
          )}

          {activeTab === 'lpk' && (user.role === 'Admin' || user.role === 'Adm') && (
            <LpkView
              user={user}
              workOrders={workOrders}
              masters={masters}
            />
          )}

          {activeTab === 'master' && user.role === 'Admin' && (
            <MasterDataView
              masters={masters}
              onReload={loadWorkspaceData}
              onNotify={notify}
            />
          )}

          {activeTab === 'users' && user.role === 'Admin' && (
            <UserManagementView timList={masters.tim} onNotify={notify} />
          )}

          {activeTab === 'google' && user.role === 'Admin' && (
            <GoogleGuidePage
              role={user.role}
              status={googleStatus}
              onStatusUpdated={(s) => {
                setGoogleStatus(s);
                if (s.connected) loadWorkspaceData();
              }}
              onNotify={notify}
            />
          )}
        </main>
      </div>

      {/* Mobile Fixed Bottom Navigation */}
      <nav className="lg:hidden fixed bottom-0 left-0 right-0 z-30 bg-white/95 backdrop-blur-md border-t border-slate-200 pb-safe no-print">
        <div
          className="grid items-center h-16"
          style={{
            gridTemplateColumns: `repeat(${
              primaryMobileTabs.length + 1
            }, minmax(0, 1fr))`,
          }}
        >
          {primaryMobileTabs.map((item) => {
            const active = activeTab === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => setActiveTab(item.key)}
                className={`flex flex-col items-center justify-center min-h-[44px] text-[11px] font-medium ${
                  active ? 'text-[#1D4ED8] font-bold' : 'text-slate-500'
                }`}
              >
                {item.icon}
                <span className="mt-0.5 truncate max-w-[72px]">
                  {item.mobileLabel}
                </span>
              </button>
            );
          })}

          {user.role === 'Admin' ? (
            <button
              type="button"
              onClick={() => setMobileMoreOpen(true)}
              className={`flex flex-col items-center justify-center min-h-[44px] text-[11px] font-medium ${
                activeTab === 'lpk' ||
                activeTab === 'master' ||
                activeTab === 'users' ||
                activeTab === 'google'
                  ? 'text-[#1D4ED8] font-bold'
                  : 'text-slate-500'
              }`}
            >
              <Menu className="w-5 h-5" />
              <span className="mt-0.5">Lainnya</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmLogout(true)}
              className="flex flex-col items-center justify-center min-h-[44px] text-[11px] font-medium text-slate-500"
            >
              <LogOut className="w-5 h-5" />
              <span className="mt-0.5">Logout</span>
            </button>
          )}
        </div>
      </nav>

      {/* Mobile Admin More Sheet */}
      {mobileMoreOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-end lg:hidden"
          onClick={() => setMobileMoreOpen(false)}
        >
          <div
            className="bg-white w-full rounded-t-2xl p-5 pb-8 space-y-2"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-2 border-b border-slate-100">
              <span className="text-sm font-bold text-[#0B1F3A]">
                Menu Lainnya · {user.username}
              </span>
              <button
                type="button"
                onClick={() => setMobileMoreOpen(false)}
                className="p-2 text-slate-500"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <button
              type="button"
              onClick={() => {
                setActiveTab('lpk');
                setMobileMoreOpen(false);
              }}
              className="w-full h-12 px-4 rounded-xl bg-slate-50 hover:bg-slate-100 flex items-center gap-3 text-sm font-semibold text-[#0B1F3A]"
            >
              <FileText className="w-5 h-5 text-blue-700" />
              LPK (Laporan Pelaksanaan Kegiatan)
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveTab('master');
                setMobileMoreOpen(false);
              }}
              className="w-full h-12 px-4 rounded-xl bg-slate-50 hover:bg-slate-100 flex items-center gap-3 text-sm font-semibold text-[#0B1F3A]"
            >
              <Settings2 className="w-5 h-5 text-blue-700" />
              Setting Master Data
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveTab('users');
                setMobileMoreOpen(false);
              }}
              className="w-full h-12 px-4 rounded-xl bg-slate-50 hover:bg-slate-100 flex items-center gap-3 text-sm font-semibold text-[#0B1F3A]"
            >
              <UsersIcon className="w-5 h-5 text-blue-700" />
              Manajemen User &amp; Log
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveTab('google');
                setMobileMoreOpen(false);
              }}
              className="w-full h-12 px-4 rounded-xl bg-slate-50 hover:bg-slate-100 flex items-center gap-3 text-sm font-semibold text-[#0B1F3A]"
            >
              <Database className="w-5 h-5 text-blue-700" />
              Koneksi Google Apps Script (GAS)
            </button>
            <button
              type="button"
              onClick={() => {
                setMobileMoreOpen(false);
                setConfirmLogout(true);
              }}
              className="w-full h-12 px-4 rounded-xl bg-red-50 hover:bg-red-100 flex items-center gap-3 text-sm font-semibold text-red-700"
            >
              <LogOut className="w-5 h-5" />
              Logout
            </button>
          </div>
        </div>
      )}

      {/* Detail & Edit Realisasi Modal */}
      {detailModal && (
        <WorkOrderDetailModal
          workOrder={detailModal.wo}
          user={user}
          masters={masters}
          initialMode={detailModal.mode}
          onClose={() => setDetailModal(null)}
          onSaved={loadWorkspaceData}
          onNotify={notify}
        />
      )}

      {/* Logout Confirmation */}
      <ConfirmModal
        open={confirmLogout}
        title="Keluar dari HARMONI?"
        message="Sesi login Anda akan diakhiri dengan aman."
        confirmLabel="Ya, Logout"
        onConfirm={handleLogout}
        onCancel={() => setConfirmLogout(false)}
      />

      <ToastBanner toast={toast} onDismiss={() => setToast(null)} />
    </div>
  );
}
