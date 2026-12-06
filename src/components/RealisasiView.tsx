import React, { useMemo, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Edit3,
  Eye,
  FileSpreadsheet,
  FileText,
  Printer,
  RotateCcw,
  Search,
} from 'lucide-react';
import {
  exportWorkOrdersToExcel,
  exportWorkOrdersToPdf,
} from '../lib/exportUtils.ts';
import { formatRupiah, isoInputToDdmmyyyy } from '../lib/format.ts';
import type {
  AuthUser,
  MasterPenyulang,
  MasterTim,
  MasterUlp,
  WorkOrderFull,
} from '../types/sipeka.ts';
import { StatusLabel } from './CommonUI.tsx';

function parseWoDateTime(ddmmyyyy: string): number {
  const m = /^(\d{2})-(\d{2})-(\d{4})$/.exec((ddmmyyyy || '').trim());
  if (!m) return 0;
  return new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1])).getTime();
}

export function RealisasiView({
  user,
  workOrders,
  masters,
  onOpenDetail,
}: {
  user: AuthUser;
  workOrders: WorkOrderFull[];
  masters: {
    tim: MasterTim[];
    ulp: MasterUlp[];
    penyulang: MasterPenyulang[];
  };
  onOpenDetail: (wo: WorkOrderFull, mode: 'detail' | 'realisasi') => void;
}) {
  const isUserRole = user.role === 'Users';
  const showFullFinancialTable = user.role === 'Admin' || user.role === 'Adm';
  const canEdit = user.role === 'Admin' || user.role === 'Users';

  const [filterTim, setFilterTim] = useState('ALL');
  const [filterUlp, setFilterUlp] = useState('ALL');
  const [filterPenyulang, setFilterPenyulang] = useState('ALL');
  const [startIso, setStartIso] = useState('');
  const [endIso, setEndIso] = useState('');
  const [filterStatus, setFilterStatus] = useState('ALL');
  const [searchQuery, setSearchQuery] = useState('');

  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const filteredPenyulangOptions = useMemo(() => {
    if (filterUlp === 'ALL') return masters.penyulang;
    return masters.penyulang.filter((p) => p.idUlp === filterUlp);
  }, [masters.penyulang, filterUlp]);

  const filteredList = useMemo(() => {
    const startMs = startIso ? new Date(startIso).setHours(0, 0, 0, 0) : null;
    const endMs = endIso ? new Date(endIso).setHours(23, 59, 59, 999) : null;
    const q = searchQuery.trim().toLowerCase();

    return workOrders.filter((wo) => {
      if (!isUserRole && filterTim !== 'ALL' && wo.idTim !== filterTim) {
        return false;
      }
      if (!isUserRole && filterUlp !== 'ALL' && wo.idUlp !== filterUlp) {
        return false;
      }
      if (
        !isUserRole &&
        filterPenyulang !== 'ALL' &&
        wo.idPenyulang !== filterPenyulang
      ) {
        return false;
      }
      if (filterStatus !== 'ALL' && wo.status !== filterStatus) {
        return false;
      }
      if (startMs !== null || endMs !== null) {
        const t = parseWoDateTime(wo.tanggal);
        if (t > 0) {
          if (startMs !== null && t < startMs) return false;
          if (endMs !== null && t > endMs) return false;
        }
      }
      if (q) {
        const hay = `${wo.nomorWo} ${wo.idWorkOrder} ${wo.judulWorkOrder} ${wo.lokasi} ${wo.jenisPekerjaan || ''} ${wo.namaTim} ${wo.namaUlp} ${wo.namaPenyulang}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [
    workOrders,
    isUserRole,
    filterTim,
    filterUlp,
    filterPenyulang,
    filterStatus,
    startIso,
    endIso,
    searchQuery,
  ]);

  const totalPages = Math.max(1, Math.ceil(filteredList.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const paginated = useMemo(
    () =>
      filteredList.slice((safePage - 1) * pageSize, safePage * pageSize),
    [filteredList, safePage, pageSize]
  );

  const grandTotalRealisasi = useMemo(
    () => filteredList.reduce((sum, wo) => sum + (wo.totalRealisasi || 0), 0),
    [filteredList]
  );

  const handleResetFilters = () => {
    setFilterTim('ALL');
    setFilterUlp('ALL');
    setFilterPenyulang('ALL');
    setStartIso('');
    setEndIso('');
    setFilterStatus('ALL');
    setSearchQuery('');
    setPage(1);
  };

  return (
    <div className="space-y-4">
      {/* Print Header */}
      <div className="hidden print-only mb-4 border-b-2 border-slate-900 pb-3">
        <div className="text-lg font-bold">
          HARMONI · HARKON MONITORING DAN INFORMASI — LAPORAN REALISASI
        </div>
        <div className="text-xs text-slate-600 mt-1">
          Periode: {startIso ? isoInputToDdmmyyyy(startIso) : 'Semua'} s/d{' '}
          {endIso ? isoInputToDdmmyyyy(endIso) : 'Semua'} | Jumlah Work Order:{' '}
          {filteredList.length} | Grand Total: {formatRupiah(grandTotalRealisasi)}
        </div>
      </div>

      {/* Filters & Export Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3 no-print">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-[#0B1F3A]">
              {isUserRole
                ? `Realisasi Pekerjaan · ${user.namaTim}`
                : 'Realisasi Lengkap Pekerjaan HARKON'}
            </h2>
            <p className="text-xs text-slate-500">
              Menampilkan {filteredList.length} Work Order
              {showFullFinancialTable && (
                <>
                  {' '}
                  · Total Nilai:{' '}
                  <strong className="font-mono-tabular text-[#0B1F3A]">
                    {formatRupiah(grandTotalRealisasi)}
                  </strong>
                </>
              )}
            </p>
          </div>

          {showFullFinancialTable && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => window.print()}
                className="h-10 px-3.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5"
              >
                <Printer className="w-4 h-4" />
                Cetak
              </button>
              <button
                type="button"
                onClick={() => exportWorkOrdersToExcel(filteredList)}
                className="h-10 px-3.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <FileSpreadsheet className="w-4 h-4" />
                Export Excel
              </button>
              <button
                type="button"
                onClick={() => exportWorkOrdersToPdf(filteredList)}
                className="h-10 px-3.5 rounded-lg bg-[#0B1F3A] hover:bg-[#102A43] text-white text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <FileText className="w-4 h-4" />
                Export PDF
              </button>
            </div>
          )}
        </div>

        {/* Filter Inputs */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 pt-2 border-t border-slate-100">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setPage(1);
              }}
              placeholder="Cari No. WO / Judul / Lokasi..."
              className="w-full h-10 pl-9 pr-3 rounded-lg border border-slate-300 text-xs focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>

          {!isUserRole && (
            <>
              <select
                value={filterTim}
                onChange={(e) => {
                  setFilterTim(e.target.value);
                  setPage(1);
                }}
                className="h-10 px-2.5 rounded-lg border border-slate-300 text-xs bg-white"
              >
                <option value="ALL">Semua Tim</option>
                {masters.tim.map((t) => (
                  <option key={t.idTim} value={t.idTim}>
                    {t.namaTim}
                  </option>
                ))}
              </select>

              <select
                value={filterUlp}
                onChange={(e) => {
                  setFilterUlp(e.target.value);
                  setFilterPenyulang('ALL');
                  setPage(1);
                }}
                className="h-10 px-2.5 rounded-lg border border-slate-300 text-xs bg-white"
              >
                <option value="ALL">Semua ULP</option>
                {masters.ulp.map((u) => (
                  <option key={u.idUlp} value={u.idUlp}>
                    {u.namaUlp}
                  </option>
                ))}
              </select>

              <select
                value={filterPenyulang}
                onChange={(e) => {
                  setFilterPenyulang(e.target.value);
                  setPage(1);
                }}
                className="h-10 px-2.5 rounded-lg border border-slate-300 text-xs bg-white"
              >
                <option value="ALL">Semua Penyulang</option>
                {filteredPenyulangOptions.map((p) => (
                  <option key={p.idPenyulang} value={p.idPenyulang}>
                    {p.namaPenyulang}
                  </option>
                ))}
              </select>
            </>
          )}

          <input
            type="date"
            aria-label="Tanggal Awal"
            value={startIso}
            onChange={(e) => {
              setStartIso(e.target.value);
              setPage(1);
            }}
            className="h-10 px-2.5 rounded-lg border border-slate-300 text-xs font-mono-tabular bg-white"
          />

          <input
            type="date"
            aria-label="Tanggal Akhir"
            value={endIso}
            onChange={(e) => {
              setEndIso(e.target.value);
              setPage(1);
            }}
            className="h-10 px-2.5 rounded-lg border border-slate-300 text-xs font-mono-tabular bg-white"
          />

          <select
            value={filterStatus}
            onChange={(e) => {
              setFilterStatus(e.target.value);
              setPage(1);
            }}
            className="h-10 px-2.5 rounded-lg border border-slate-300 text-xs bg-white"
          >
            <option value="ALL">Semua Status</option>
            <option value="Draft">Draft</option>
            <option value="Dalam Proses">Dalam Proses</option>
            <option value="Selesai">Selesai</option>
          </select>

          <button
            type="button"
            onClick={handleResetFilters}
            className="h-10 px-3 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-semibold text-slate-700 inline-flex items-center justify-center gap-1.5"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset Filter
          </button>
        </div>
      </div>

      {/* Empty State */}
      {filteredList.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-500">
          Tidak ada data Work Order yang sesuai dengan filter.
        </div>
      ) : (
        <>
          {/* Mobile Cards View (< md) */}
          <div className="space-y-3 md:hidden no-print">
            {paginated.map((wo) => (
              <div
                key={wo.idWorkOrder}
                className="bg-white border border-slate-200 rounded-xl p-4 space-y-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-xs font-mono-tabular font-semibold text-blue-700">
                      {wo.nomorWo} · {wo.tanggal}
                    </div>
                    <h3 className="text-sm font-bold text-[#0B1F3A] mt-0.5">
                      {wo.judulWorkOrder}
                    </h3>
                  </div>
                  <StatusLabel status={wo.status} />
                </div>

                <div className="text-xs text-slate-600 space-y-0.5">
                  <div>
                    <strong>Tim:</strong> {wo.namaTim}
                  </div>
                  <div>
                    <strong>{wo.namaPenyulang ? 'ULP / Penyulang' : 'ULP'}:</strong>{' '}
                    {wo.namaPenyulang ? `${wo.namaUlp} · ${wo.namaPenyulang}` : wo.namaUlp}
                  </div>
                  <div>
                    <strong>Lokasi:</strong> {wo.lokasi}
                  </div>
                  {wo.jenisPekerjaan && (
                    <div>
                      <strong>Jenis Pekerjaan:</strong> {wo.jenisPekerjaan}
                    </div>
                  )}
                  {showFullFinancialTable && (
                    <div className="pt-1 font-mono-tabular font-bold text-[#0B1F3A]">
                      Total Realisasi: {formatRupiah(wo.totalRealisasi)}
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-2 pt-1 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => onOpenDetail(wo, 'detail')}
                    className="flex-1 h-11 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 inline-flex items-center justify-center gap-1.5"
                  >
                    <Eye className="w-4 h-4" />
                    Detail
                  </button>
                  {canEdit && (
                    <button
                      type="button"
                      onClick={() => onOpenDetail(wo, 'realisasi')}
                      className="flex-1 h-11 rounded-lg bg-[#1D4ED8] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5"
                    >
                      <Edit3 className="w-4 h-4" />
                      Edit Realisasi
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>

          {/* Desktop / Print Table */}
          <div className="hidden md:block print-only bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse print-table">
                <thead>
                  <tr className="bg-[#0B1F3A] text-white text-[11px] font-semibold">
                    <th className="py-3 px-3">No</th>
                    <th className="py-3 px-3 whitespace-nowrap">ID / No. WO</th>
                    <th className="py-3 px-3">Team</th>
                    {showFullFinancialTable && <th className="py-3 px-3">Hari</th>}
                    <th className="py-3 px-3">Tanggal</th>
                    <th className="py-3 px-3 min-w-[180px]">Judul Work Order</th>
                    <th className="py-3 px-3">ULP</th>
                    <th className="py-3 px-3">Penyulang</th>
                    <th className="py-3 px-3 min-w-[140px]">Lokasi</th>
                    <th className="py-3 px-3 whitespace-nowrap">Jenis Pekerjaan</th>
                    {showFullFinancialTable && (
                      <>
                        <th className="py-3 px-3 min-w-[160px]">Rincian Pekerjaan</th>
                        <th className="py-3 px-3">Vol. Pek</th>
                        <th className="py-3 px-3 text-right">Harga Satuan Pek</th>
                        <th className="py-3 px-3 text-right">Total Pek</th>
                        <th className="py-3 px-3 min-w-[150px]">Material</th>
                        <th className="py-3 px-3">Vol. Mat</th>
                        <th className="py-3 px-3 text-right">Harga Mat</th>
                        <th className="py-3 px-3 text-right">Total Mat</th>
                        <th className="py-3 px-3 text-right">Total Realisasi</th>
                      </>
                    )}
                    <th className="py-3 px-3">Status</th>
                    {showFullFinancialTable && (
                      <th className="py-3 px-3 min-w-[140px]">Keterangan</th>
                    )}
                    <th className="py-3 px-3 text-right no-print">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-xs text-slate-800">
                  {paginated.map((wo, idx) => {
                    const rowNo = (safePage - 1) * pageSize + idx + 1;
                    const pek =
                      wo.detailPekerjaanRealisasi.length > 0
                        ? wo.detailPekerjaanRealisasi
                        : wo.detailPekerjaanAwal;
                    const mat =
                      wo.detailMaterialRealisasi.length > 0
                        ? wo.detailMaterialRealisasi
                        : wo.detailMaterialAwal;
                    return (
                      <tr key={wo.idWorkOrder} className="hover:bg-slate-50 align-top">
                        <td className="py-2.5 px-3 font-mono-tabular text-slate-500">
                          {rowNo}
                        </td>
                        <td className="py-2.5 px-3 font-mono-tabular whitespace-nowrap">
                          <div className="font-semibold text-[#0B1F3A]">
                            {wo.nomorWo}
                          </div>
                          <div className="text-[10px] text-slate-400">
                            {wo.idWorkOrder}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap">{wo.namaTim}</td>
                        {showFullFinancialTable && (
                          <td className="py-2.5 px-3 whitespace-nowrap">{wo.hari}</td>
                        )}
                        <td className="py-2.5 px-3 font-mono-tabular whitespace-nowrap">
                          {wo.tanggal}
                        </td>
                        <td className="py-2.5 px-3 font-semibold text-slate-900">
                          {wo.judulWorkOrder}
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap">{wo.namaUlp}</td>
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          {wo.namaPenyulang || '-'}
                        </td>
                        <td className="py-2.5 px-3">{wo.lokasi}</td>
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          {wo.jenisPekerjaan || '-'}
                        </td>

                        {showFullFinancialTable && (
                          <>
                            <td className="py-2.5 px-3">
                              {pek.length === 0
                                ? '-'
                                : pek.map((p, i) => (
                                    <div key={i} className="truncate max-w-[190px]">
                                      · {p.namaJenisPekerjaan}
                                    </div>
                                  ))}
                            </td>
                            <td className="py-2.5 px-3 font-mono-tabular whitespace-nowrap">
                              {pek.length === 0
                                ? '-'
                                : pek.map((p, i) => (
                                    <div key={i}>
                                      {p.volume} {p.satuan}
                                    </div>
                                  ))}
                            </td>
                            <td className="py-2.5 px-3 font-mono-tabular text-right whitespace-nowrap">
                              {pek.length === 0
                                ? '-'
                                : pek.map((p, i) => (
                                    <div key={i}>
                                      {formatRupiah(p.hargaSatuanSnapshot)}
                                    </div>
                                  ))}
                            </td>
                            <td className="py-2.5 px-3 font-mono-tabular text-right font-semibold whitespace-nowrap">
                              {formatRupiah(wo.totalHargaPekerjaan)}
                            </td>
                            <td className="py-2.5 px-3">
                              {mat.length === 0
                                ? '-'
                                : mat.map((m, i) => (
                                    <div key={i} className="truncate max-w-[170px]">
                                      · {m.namaMaterial}
                                    </div>
                                  ))}
                            </td>
                            <td className="py-2.5 px-3 font-mono-tabular whitespace-nowrap">
                              {mat.length === 0
                                ? '-'
                                : mat.map((m, i) => (
                                    <div key={i}>
                                      {m.volume} {m.satuan}
                                    </div>
                                  ))}
                            </td>
                            <td className="py-2.5 px-3 font-mono-tabular text-right whitespace-nowrap">
                              {mat.length === 0
                                ? '-'
                                : mat.map((m, i) => (
                                    <div key={i}>
                                      {formatRupiah(m.hargaSatuanSnapshot)}
                                    </div>
                                  ))}
                            </td>
                            <td className="py-2.5 px-3 font-mono-tabular text-right font-semibold whitespace-nowrap">
                              {formatRupiah(wo.totalHargaMaterial)}
                            </td>
                            <td className="py-2.5 px-3 font-mono-tabular text-right font-bold text-[#0B1F3A] whitespace-nowrap">
                              {formatRupiah(wo.totalRealisasi)}
                            </td>
                          </>
                        )}

                        <td className="py-2.5 px-3 whitespace-nowrap">
                          <StatusLabel status={wo.status} />
                        </td>
                        {showFullFinancialTable && (
                          <td className="py-2.5 px-3 text-slate-600">
                            {wo.realisasi?.keteranganRealisasi || wo.keterangan || '-'}
                          </td>
                        )}
                        <td className="py-2.5 px-3 text-right whitespace-nowrap no-print">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => onOpenDetail(wo, 'detail')}
                              className="px-2.5 py-1.5 rounded border border-slate-300 hover:bg-slate-100 text-xs font-medium text-slate-700"
                            >
                              Detail
                            </button>
                            {canEdit && (
                              <button
                                type="button"
                                onClick={() => onOpenDetail(wo, 'realisasi')}
                                className="px-2.5 py-1.5 rounded bg-blue-700 hover:bg-blue-800 text-xs font-semibold text-white"
                              >
                                Edit
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Pagination */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white border border-slate-200 rounded-xl px-4 py-3 text-xs no-print">
            <div className="flex items-center gap-2 text-slate-600">
              <span>Baris per halaman:</span>
              <select
                value={pageSize}
                onChange={(e) => {
                  setPageSize(Number(e.target.value));
                  setPage(1);
                }}
                className="h-8 px-2 rounded border border-slate-300 bg-white font-mono-tabular"
              >
                <option value={10}>10</option>
                <option value={25}>25</option>
                <option value={50}>50</option>
              </select>
              <span className="font-mono-tabular">
                Halaman {safePage} dari {totalPages}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="h-9 px-3 rounded-lg border border-slate-300 disabled:opacity-40 inline-flex items-center gap-1"
              >
                <ChevronLeft className="w-4 h-4" />
                Sebelumnya
              </button>
              <button
                type="button"
                disabled={safePage >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="h-9 px-3 rounded-lg border border-slate-300 disabled:opacity-40 inline-flex items-center gap-1"
              >
                Berikutnya
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
