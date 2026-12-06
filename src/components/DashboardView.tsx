import React, { useMemo, useState } from 'react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  AreaChart,
  Area,
  CartesianGrid,
} from 'recharts';
import {
  Briefcase,
  CheckCircle2,
  Clock,
  FileEdit,
  Layers,
  Package,
  PlusCircle,
  Users,
  Wallet,
} from 'lucide-react';
import { formatRupiah, isoInputToDdmmyyyy } from '../lib/format.ts';
import type { AuthUser, DashboardSummary, MasterUlp, WorkOrderFull } from '../types/sipeka.ts';
import { StatusLabel } from './CommonUI.tsx';

const PIE_COLORS = ['#D97706', '#2563EB', '#16A34A'];

export function DashboardView({
  user,
  summary,
  recentWorkOrders,
  workOrders = [],
  masters,
  loading,
  dateFilter,
  onDateFilterChange,
  onNavigate,
  onOpenWorkOrder,
}: {
  user: AuthUser;
  summary: DashboardSummary | null;
  recentWorkOrders: WorkOrderFull[];
  workOrders?: WorkOrderFull[];
  masters?: {
    ulp: MasterUlp[];
  };
  loading: boolean;
  dateFilter: { startIso: string; endIso: string };
  onDateFilterChange: (next: { startIso: string; endIso: string }) => void;
  onNavigate: (tab: string) => void;
  onOpenWorkOrder: (wo: WorkOrderFull) => void;
}) {
  const [hoveredChart, setHoveredChart] = useState<string | null>(null);

  const isUserRole = user.role === 'Users';
  const showFinancials = user.role === 'Admin' || user.role === 'Adm';

  const topPerTim = useMemo(() => summary?.perTim || [], [summary]);

  if (loading && !summary) {
    return (
      <div className="space-y-4">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
          {[1, 2, 3, 4].map((i) => (
            <div
              key={i}
              className="h-24 bg-white border border-slate-200 rounded-xl animate-pulse"
            />
          ))}
        </div>
        <div className="h-72 bg-white border border-slate-200 rounded-xl animate-pulse" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header & Period Filter */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 bg-white border border-slate-200 rounded-xl p-4">
        <div>
          <h2 className="text-lg font-bold text-[#0B1F3A]">
            {isUserRole
              ? `Dashboard Tim · ${user.namaTim}`
              : user.role === 'Adm'
              ? 'Dashboard Ringkas Pengawasan & Realisasi'
              : 'Dashboard Eksekutif HARKON'}
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            {isUserRole
              ? `Selamat bertugas, ${user.namaLengkap}. Pantau progres Work Order tim Anda.`
              : 'Statistik aktual langsung dari Google Spreadsheet harmoni_data.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isUserRole ? (
            <button
              type="button"
              onClick={() => onNavigate('input')}
              className="inline-flex items-center gap-2 h-11 px-4 rounded-lg bg-[#1D4ED8] hover:bg-blue-800 text-white text-sm font-semibold"
            >
              <PlusCircle className="w-4 h-4" />
              Input Pekerjaan Baru
            </button>
          ) : (
            <>
              <input
                type="date"
                aria-label="Tanggal Awal"
                value={dateFilter.startIso}
                onChange={(e) =>
                  onDateFilterChange({ ...dateFilter, startIso: e.target.value })
                }
                className="h-10 px-2.5 rounded-lg border border-slate-300 text-xs font-mono-tabular bg-white"
              />
              <span className="text-xs text-slate-400">s/d</span>
              <input
                type="date"
                aria-label="Tanggal Akhir"
                value={dateFilter.endIso}
                onChange={(e) =>
                  onDateFilterChange({ ...dateFilter, endIso: e.target.value })
                }
                className="h-10 px-2.5 rounded-lg border border-slate-300 text-xs font-mono-tabular bg-white"
              />
              {(dateFilter.startIso || dateFilter.endIso) && (
                <button
                  type="button"
                  onClick={() => onDateFilterChange({ startIso: '', endIso: '' })}
                  className="h-10 px-3 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-medium text-slate-700"
                >
                  Reset
                </button>
              )}
            </>
          )}
        </div>
      </div>

      {/* KPI Stat Cards (Grouped 2 per baris for Admin/Adm, standard for Users) */}
      {showFinancials ? (
        <div className="space-y-4">
          {/* Baris 1: UP3 */}
          <div>
            <div className="text-xs font-bold text-slate-500 uppercase tracking-wider mb-2">
              Ringkasan UP3
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <StatCard
                label="Total Pekerjaan UP3"
                value={String(summary?.totalWorkOrder ?? 0)}
                icon={<Briefcase className="w-5 h-5 text-blue-700" />}
              />
              <StatCard
                label="Total Rupiah UP3"
                value={formatRupiah(summary?.totalRealisasiBiaya ?? 0)}
                icon={<Wallet className="w-5 h-5 text-emerald-700" />}
                mono
              />
            </div>
          </div>

          {/* Baris 2: Tim Harkon 01 */}
          <div>
            <div className="text-xs font-bold text-[#0B1F3A] uppercase tracking-wider mb-2">
              Tim Harkon 01
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              {(() => {
                const tim1 = summary?.perTim?.find(
                  (t) =>
                    String(t.namaTim || '').trim().toLowerCase() === 'tim harkon 01' ||
                    String(t.namaTim || '').trim().toLowerCase() === 'tim-01'
                );
                const jumlah = tim1 ? tim1.jumlah : 0;
                const biaya = tim1 ? tim1.biaya : 0;
                return (
                  <>
                    <StatCard
                      label="Total Pekerjaan Harkon01"
                      value={String(jumlah)}
                      icon={<Users className="w-5 h-5 text-blue-600" />}
                    />
                    <StatCard
                      label="Total Rupiah Harkon01"
                      value={formatRupiah(biaya)}
                      icon={<Wallet className="w-5 h-5 text-emerald-600" />}
                      mono
                    />
                  </>
                );
              })()}
            </div>
          </div>

          {/* Baris 3: Tim Harkon 02 */}
          <div>
            <div className="text-xs font-bold text-[#0B1F3A] uppercase tracking-wider mb-2">
              Tim Harkon 02
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              {(() => {
                const tim2 = summary?.perTim?.find(
                  (t) =>
                    String(t.namaTim || '').trim().toLowerCase() === 'tim harkon 02' ||
                    String(t.namaTim || '').trim().toLowerCase() === 'tim-02'
                );
                const jumlah = tim2 ? tim2.jumlah : 0;
                const biaya = tim2 ? tim2.biaya : 0;
                return (
                  <>
                    <StatCard
                      label="Total Pekerjaan Harkon02"
                      value={String(jumlah)}
                      icon={<Users className="w-5 h-5 text-indigo-600" />}
                    />
                    <StatCard
                      label="Total Rupiah Harkon02"
                      value={formatRupiah(biaya)}
                      icon={<Wallet className="w-5 h-5 text-emerald-600" />}
                      mono
                    />
                  </>
                );
              })()}
            </div>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
          <StatCard
            label="Total Work Order"
            value={String(summary?.totalWorkOrder ?? 0)}
            icon={<Briefcase className="w-5 h-5 text-blue-700" />}
          />
          <StatCard
            label="Pekerjaan Draft"
            value={String(summary?.totalDraft ?? 0)}
            icon={<FileEdit className="w-5 h-5 text-amber-600" />}
          />
          <StatCard
            label="Dalam Proses"
            value={String(summary?.totalDalamProses ?? 0)}
            icon={<Clock className="w-5 h-5 text-blue-600" />}
          />
          <StatCard
            label="Pekerjaan Selesai"
            value={String(summary?.totalSelesai ?? 0)}
            icon={<CheckCircle2 className="w-5 h-5 text-emerald-600" />}
          />
        </div>
      )}

      {/* Tabel Realisasi Harian (Desember 2026) */}
      {showFinancials && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-xs space-y-6">
          {/* 1. TABEL REALISASI HARIAN */}
          <div>
            <div className="px-4 py-3 bg-[#0B1F3A] text-white flex items-center justify-between">
              <h3 className="text-sm font-bold">
                TABEL REALISASI HARIAN — DESEMBER 2026
              </h3>
              <span className="text-xs text-blue-200">
                Akumulasi Pekerjaan &amp; Rupiah per Tanggal
              </span>
            </div>
            <div className="overflow-x-auto">
              {(() => {
                const daysInMonth = 31;
                const days = Array.from({ length: daysInMonth }, (_, i) => i + 1);

                const getDayFromDateStr = (dateStr: string): number | null => {
                  if (!dateStr) return null;
                  const m = /^(\d{2})-(\d{2})-(\d{4})$/.exec(dateStr.trim());
                  if (m) {
                    const dd = Number(m[1]);
                    const mm = Number(m[2]);
                    const yyyy = Number(m[3]);
                    if (mm === 12 && yyyy === 2026) return dd;
                  }
                  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(dateStr.trim());
                  if (iso) {
                    const yyyy = Number(iso[1]);
                    const mm = Number(iso[2]);
                    const dd = Number(iso[3]);
                    if (mm === 12 && yyyy === 2026) return dd;
                  }
                  return null;
                };

                const teams = [
                  { key: 'HARKON01', label: 'HARKON01', idTims: ['TIM-01'] },
                  { key: 'HARKON02', label: 'HARKON02', idTims: ['TIM-02'] },
                ];

                const listToProcess = workOrders.length > 0 ? workOrders : recentWorkOrders;

                const dailyStats: Record<string, Record<number, { count: number; rupiah: number }>> = {
                  HARKON01: {},
                  HARKON02: {},
                };

                for (const t of teams) {
                  dailyStats[t.key] = {};
                  for (const d of days) {
                    dailyStats[t.key][d] = { count: 0, rupiah: 0 };
                  }
                }

                for (const wo of listToProcess) {
                  const dayNum = getDayFromDateStr(wo.tanggal);
                  if (dayNum === null || dayNum < 1 || dayNum > 31) continue;

                  let teamKey = '';
                  const tName = (wo.namaTim || '').trim().toLowerCase();
                  const tId = (wo.idTim || '').trim().toUpperCase();
                  if (tName.includes('01') || tId === 'TIM-01') {
                    teamKey = 'HARKON01';
                  } else if (tName.includes('02') || tId === 'TIM-02') {
                    teamKey = 'HARKON02';
                  }
                  if (!teamKey) continue;

                  dailyStats[teamKey][dayNum].count += 1;
                  dailyStats[teamKey][dayNum].rupiah += wo.totalRealisasi || 0;
                }

                const teamTotals: Record<string, { count: number; rupiah: number }> = {
                  HARKON01: { count: 0, rupiah: 0 },
                  HARKON02: { count: 0, rupiah: 0 },
                };

                const dayTotals: Record<number, { count: number; rupiah: number }> = {};
                for (const d of days) {
                  dayTotals[d] = { count: 0, rupiah: 0 };
                }

                for (const t of teams) {
                  for (const d of days) {
                    const st = dailyStats[t.key][d];
                    teamTotals[t.key].count += st.count;
                    teamTotals[t.key].rupiah += st.rupiah;
                    dayTotals[d].count += st.count;
                    dayTotals[d].rupiah += st.rupiah;
                  }
                }

                const grandTotalCount = teamTotals.HARKON01.count + teamTotals.HARKON02.count;
                const grandTotalRupiah = teamTotals.HARKON01.rupiah + teamTotals.HARKON02.rupiah;

                return (
                  <table className="w-full border-collapse text-xs text-slate-800">
                    <thead>
                      <tr className="bg-[#B9D2E8] text-[#0B1F3A] font-bold text-center border-b border-slate-300">
                        <th className="border-r border-slate-300 px-3 py-2.5 w-28 align-middle" rowSpan={2}>
                          TIM HARKON
                        </th>
                        <th className="border-r border-slate-300 px-3 py-2.5 w-24 align-middle" rowSpan={2}>
                          Total Pekerjaan
                        </th>
                        <th className="border-r border-slate-300 px-3 py-2.5 w-32 align-middle" rowSpan={2}>
                          Total Rupiah
                        </th>
                        <th className="bg-[#A4C4E1] px-2 py-1.5 border-b border-slate-300" colSpan={62}>
                          DESEMBER 2026
                        </th>
                      </tr>
                      <tr className="bg-[#B9D2E8] text-[#0B1F3A] font-semibold text-center border-b border-slate-300">
                        {days.map((d) => (
                          <th key={d} className="border-r border-slate-300 px-2 py-1.5" colSpan={2}>
                            {d}
                          </th>
                        ))}
                      </tr>
                      <tr className="bg-[#C5D9ED] text-[#0B1F3A] font-semibold text-center border-b border-slate-300 text-[11px]">
                        <th className="border-r border-slate-300 py-1"></th>
                        <th className="border-r border-slate-300 py-1"></th>
                        <th className="border-r border-slate-300 py-1"></th>
                        {days.map((d) => (
                          <React.Fragment key={d}>
                            <th className="border-r border-slate-300 py-1 text-[10px] text-slate-600">
                              Pekerjaan
                            </th>
                            <th className="border-r border-slate-300 py-1 text-[10px] text-slate-600">
                              Rupiah
                            </th>
                          </React.Fragment>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {teams.map((t) => {
                        const tStat = teamTotals[t.key];
                        return (
                          <tr key={t.key} className="hover:bg-slate-50">
                            <td className="border-r border-slate-300 px-3 py-2 font-bold bg-slate-50 text-slate-900 whitespace-nowrap">
                              {t.label}
                            </td>
                            <td className="border-r border-slate-300 px-3 py-2 text-center font-mono-tabular font-semibold">
                              {tStat.count || '-'}
                            </td>
                            <td className="border-r border-slate-300 px-3 py-2 text-right font-mono-tabular font-semibold text-emerald-800">
                              {tStat.rupiah ? formatRupiah(tStat.rupiah) : '-'}
                            </td>
                            {days.map((d) => {
                              const st = dailyStats[t.key][d];
                              return (
                                <React.Fragment key={d}>
                                  <td className="border-r border-slate-200 px-1.5 py-2 text-center font-mono-tabular text-slate-700">
                                    {st.count || ''}
                                  </td>
                                  <td className="border-r border-slate-200 px-2 py-2 text-right font-mono-tabular text-slate-700 whitespace-nowrap">
                                    {st.rupiah ? formatRupiah(st.rupiah) : ''}
                                  </td>
                                </React.Fragment>
                              );
                            })}
                          </tr>
                        );
                      })}
                    </tbody>
                    <tfoot>
                      <tr className="bg-[#B9D2E8] font-bold text-[#0B1F3A] border-t-2 border-slate-400">
                        <td className="border-r border-slate-300 px-3 py-2.5 bg-[#A4C4E1]">
                          TOTAL
                        </td>
                        <td className="border-r border-slate-300 px-3 py-2.5 text-center font-mono-tabular">
                          {grandTotalCount}
                        </td>
                        <td className="border-r border-slate-300 px-3 py-2.5 text-right font-mono-tabular text-emerald-900">
                          {formatRupiah(grandTotalRupiah)}
                        </td>
                        {days.map((d) => {
                          const dStat = dayTotals[d];
                          return (
                            <React.Fragment key={d}>
                              <td className="border-r border-slate-300 px-1.5 py-2.5 text-center font-mono-tabular">
                                {dStat.count || ''}
                              </td>
                              <td className="border-r border-slate-300 px-2 py-2.5 text-right font-mono-tabular whitespace-nowrap">
                                {dStat.rupiah ? formatRupiah(dStat.rupiah) : ''}
                              </td>
                            </React.Fragment>
                          );
                        })}
                      </tr>
                    </tfoot>
                  </table>
                );
              })()}
            </div>
          </div>

          {/* 2. TABEL REALISASI PER ULP */}
          <div className="border-t-4 border-slate-200">
            <div className="px-4 py-3 bg-[#0B1F3A] text-white flex items-center justify-between">
              <h3 className="text-sm font-bold">
                TABEL REALISASI PER ULP — DESEMBER 2026
              </h3>
              <span className="text-xs text-blue-200">
                Akumulasi Pekerjaan &amp; Rupiah per ULP &amp; Tanggal
              </span>
            </div>
            <div className="overflow-x-auto">
              {(() => {
                const daysInMonth = 31;
                const days = Array.from({ length: daysInMonth }, (_, i) => i + 1);

                const getDayFromDateStr = (dateStr: string): number | null => {
                  if (!dateStr) return null;
                  const m = /^(\d{2})-(\d{2})-(\d{4})$/.exec(dateStr.trim());
                  if (m) {
                    const dd = Number(m[1]);
                    const mm = Number(m[2]);
                    const yyyy = Number(m[3]);
                    if (mm === 12 && yyyy === 2026) return dd;
                  }
                  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(dateStr.trim());
                  if (iso) {
                    const yyyy = Number(iso[1]);
                    const mm = Number(iso[2]);
                    const dd = Number(iso[3]);
                    if (mm === 12 && yyyy === 2026) return dd;
                  }
                  return null;
                };

                // Dynamic ULP list from Master ULP
                const activeMasterUlps =
                  masters?.ulp && masters.ulp.length > 0
                    ? masters.ulp.filter((u) => u.statusAktif !== 'Nonaktif')
                    : [
                        { idUlp: 'ULP-01', namaUlp: 'ULP Bukittinggi' },
                        { idUlp: 'ULP-02', namaUlp: 'ULP Padang Panjang' },
                        { idUlp: 'ULP-03', namaUlp: 'ULP Baso' },
                        { idUlp: 'ULP-04', namaUlp: 'ULP Lubuk Basung' },
                      ];

                const ulps = activeMasterUlps.map((u) => ({
                  key: u.idUlp,
                  label: u.namaUlp,
                }));

                const listToProcess = workOrders.length > 0 ? workOrders : recentWorkOrders;

                const ulpDailyStats: Record<string, Record<number, { count: number; rupiah: number }>> = {};
                for (const u of ulps) {
                  ulpDailyStats[u.key] = {};
                  for (const d of days) {
                    ulpDailyStats[u.key][d] = { count: 0, rupiah: 0 };
                  }
                }
                // Fallback for any other ULP
                ulpDailyStats['OTHER'] = {};
                for (const d of days) {
                  ulpDailyStats['OTHER'][d] = { count: 0, rupiah: 0 };
                }

                for (const wo of listToProcess) {
                  const dayNum = getDayFromDateStr(wo.tanggal);
                  if (dayNum === null || dayNum < 1 || dayNum > 31) continue;

                  let uKey = (wo.idUlp || '').trim();
                  if (!ulpDailyStats[uKey]) {
                    uKey = 'OTHER';
                  }

                  ulpDailyStats[uKey][dayNum].count += 1;
                  ulpDailyStats[uKey][dayNum].rupiah += wo.totalRealisasi || 0;
                }

                const activeUlps = [...ulps];
                // Check if OTHER has any data
                let otherHasData = false;
                for (const d of days) {
                  if (ulpDailyStats['OTHER'][d].count > 0 || ulpDailyStats['OTHER'][d].rupiah > 0) {
                    otherHasData = true;
                    break;
                  }
                }
                if (otherHasData) {
                  activeUlps.push({ key: 'OTHER', label: 'Lainnya' });
                }

                const ulpTotals: Record<string, { count: number; rupiah: number }> = {};
                for (const u of activeUlps) {
                  ulpTotals[u.key] = { count: 0, rupiah: 0 };
                  for (const d of days) {
                    ulpTotals[u.key].count += ulpDailyStats[u.key][d].count;
                    ulpTotals[u.key].rupiah += ulpDailyStats[u.key][d].rupiah;
                  }
                }

                const dayTotalsUlp: Record<number, { count: number; rupiah: number }> = {};
                for (const d of days) {
                  dayTotalsUlp[d] = { count: 0, rupiah: 0 };
                  for (const u of activeUlps) {
                    dayTotalsUlp[d].count += ulpDailyStats[u.key][d].count;
                    dayTotalsUlp[d].rupiah += ulpDailyStats[u.key][d].rupiah;
                  }
                }

                const grandTotalUlpCount = activeUlps.reduce((acc, u) => acc + ulpTotals[u.key].count, 0);
                const grandTotalUlpRupiah = activeUlps.reduce((acc, u) => acc + ulpTotals[u.key].rupiah, 0);

                return (
                  <table className="w-full border-collapse text-xs text-slate-800">
                    <thead>
                      <tr className="bg-[#B9D2E8] text-[#0B1F3A] font-bold text-center border-b border-slate-300">
                        <th className="border-r border-slate-300 px-3 py-2.5 w-36 align-middle" rowSpan={2}>
                          ULP
                        </th>
                        <th className="border-r border-slate-300 px-3 py-2.5 w-24 align-middle" rowSpan={2}>
                          Total Pekerjaan
                        </th>
                        <th className="border-r border-slate-300 px-3 py-2.5 w-32 align-middle" rowSpan={2}>
                          Total Rupiah
                        </th>
                        <th className="bg-[#A4C4E1] px-2 py-1.5 border-b border-slate-300" colSpan={62}>
                          DESEMBER 2026
                        </th>
                      </tr>
                      <tr className="bg-[#B9D2E8] text-[#0B1F3A] font-semibold text-center border-b border-slate-300">
                        {days.map((d) => (
                          <th key={d} className="border-r border-slate-300 px-2 py-1.5" colSpan={2}>
                            {d}
                          </th>
                        ))}
                      </tr>
                      <tr className="bg-[#C5D9ED] text-[#0B1F3A] font-semibold text-center border-b border-slate-300 text-[11px]">
                        <th className="border-r border-slate-300 py-1"></th>
                        <th className="border-r border-slate-300 py-1"></th>
                        <th className="border-r border-slate-300 py-1"></th>
                        {days.map((d) => (
                          <React.Fragment key={d}>
                            <th className="border-r border-slate-300 py-1 text-[10px] text-slate-600">
                              Pekerjaan
                            </th>
                            <th className="border-r border-slate-300 py-1 text-[10px] text-slate-600">
                              Rupiah
                            </th>
                          </React.Fragment>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {activeUlps.map((u) => {
                        const uStat = ulpTotals[u.key];
                        return (
                          <tr key={u.key} className="hover:bg-slate-50">
                            <td className="border-r border-slate-300 px-3 py-2 font-bold bg-slate-50 text-slate-900 whitespace-nowrap">
                              {u.label}
                            </td>
                            <td className="border-r border-slate-300 px-3 py-2 text-center font-mono-tabular font-semibold">
                              {uStat.count || '-'}
                            </td>
                            <td className="border-r border-slate-300 px-3 py-2 text-right font-mono-tabular font-semibold text-emerald-800">
                              {uStat.rupiah ? formatRupiah(uStat.rupiah) : '-'}
                            </td>
                            {days.map((d) => {
                              const st = ulpDailyStats[u.key][d];
                              return (
                                <React.Fragment key={d}>
                                  <td className="border-r border-slate-200 px-1.5 py-2 text-center font-mono-tabular text-slate-700">
                                    {st.count || ''}
                                  </td>
                                  <td className="border-r border-slate-200 px-2 py-2 text-right font-mono-tabular text-slate-700 whitespace-nowrap">
                                    {st.rupiah ? formatRupiah(st.rupiah) : ''}
                                  </td>
                                </React.Fragment>
                              );
                            })}
                          </tr>
                        );
                      })}
                    </tbody>
                    <tfoot>
                      <tr className="bg-[#B9D2E8] font-bold text-[#0B1F3A] border-t-2 border-slate-400">
                        <td className="border-r border-slate-300 px-3 py-2.5 bg-[#A4C4E1]">
                          TOTAL
                        </td>
                        <td className="border-r border-slate-300 px-3 py-2.5 text-center font-mono-tabular">
                          {grandTotalUlpCount}
                        </td>
                        <td className="border-r border-slate-300 px-3 py-2.5 text-right font-mono-tabular text-emerald-900">
                          {formatRupiah(grandTotalUlpRupiah)}
                        </td>
                        {days.map((d) => {
                          const dStat = dayTotalsUlp[d];
                          return (
                            <React.Fragment key={d}>
                              <td className="border-r border-slate-300 px-1.5 py-2.5 text-center font-mono-tabular">
                                {dStat.count || ''}
                              </td>
                              <td className="border-r border-slate-300 px-2 py-2.5 text-right font-mono-tabular whitespace-nowrap">
                                {dStat.rupiah ? formatRupiah(dStat.rupiah) : ''}
                              </td>
                            </React.Fragment>
                          );
                        })}
                      </tr>
                    </tfoot>
                  </table>
                );
              })()}
            </div>
          </div>
        </div>
      )}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-4 py-3.5 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h3 className="text-sm font-bold text-[#0B1F3A]">
              Pekerjaan Terbaru{' '}
              {dateFilter.startIso || dateFilter.endIso
                ? `(${isoInputToDdmmyyyy(dateFilter.startIso) || '...'} - ${
                    isoInputToDdmmyyyy(dateFilter.endIso) || '...'
                  })`
                : ''}
            </h3>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('realisasi')}
            className="text-xs font-semibold text-blue-700 hover:underline"
          >
            Lihat Semua
          </button>
        </div>

        {recentWorkOrders.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            Belum ada Work Order tercatat pada periode ini.
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {recentWorkOrders.slice(0, 6).map((wo) => (
              <button
                key={wo.idWorkOrder}
                type="button"
                onClick={() => onOpenWorkOrder(wo)}
                className="w-full text-left px-4 py-3.5 hover:bg-slate-50 flex flex-col sm:flex-row sm:items-center justify-between gap-2 transition-colors min-h-[56px]"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                    <span className="font-mono-tabular font-semibold text-[#0B1F3A]">
                      {wo.nomorWo}
                    </span>
                    <span>·</span>
                    <span className="font-mono-tabular">{wo.tanggal}</span>
                    <span>·</span>
                    <span>{wo.namaTim}</span>
                  </div>
                  <div className="text-sm font-semibold text-slate-900 truncate mt-0.5">
                    {wo.judulWorkOrder}
                  </div>
                  <div className="text-xs text-slate-500 truncate mt-0.5">
                    {[wo.namaUlp, wo.namaPenyulang, wo.lokasi]
                      .filter(Boolean)
                      .join(' · ')}
                  </div>
                </div>
                <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0">
                  {showFinancials && (
                    <span className="text-xs font-mono-tabular font-bold text-[#0B1F3A]">
                      {formatRupiah(wo.totalRealisasi)}
                    </span>
                  )}
                  <StatusLabel status={wo.status} />
                </div>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function StatCard({
  label,
  value,
  icon,
  mono = false,
}: {
  label: string;
  value: string;
  icon: React.ReactNode;
  mono?: boolean;
}) {
  return (
    <div className="bg-white border border-slate-200 rounded-xl p-4 flex items-start justify-between gap-2">
      <div className="min-w-0">
        <div className="text-xs font-medium text-slate-500 truncate">{label}</div>
        <div
          className={`mt-1.5 font-bold text-[#0B1F3A] truncate ${
            mono ? 'text-base sm:text-lg font-mono-tabular' : 'text-xl sm:text-2xl tabular-nums'
          }`}
        >
          {value}
        </div>
      </div>
      <div className="w-9 h-9 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-center shrink-0">
        {icon}
      </div>
    </div>
  );
}

function EmptyChartNote() {
  return (
    <div className="h-full flex items-center justify-center text-xs text-slate-400">
      Belum ada data grafik untuk ditampilkan.
    </div>
  );
}
