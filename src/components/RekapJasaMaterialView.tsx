import React, { useMemo, useRef, useState } from 'react';
import { Layers, Printer, Search } from 'lucide-react';
import { formatRupiah } from '../lib/format.ts';
import type {
  AuthUser,
  MasterJenisPekerjaan,
  MasterMaterial,
  WorkOrderFull,
} from '../types/sipeka.ts';

function toAlphaLabel(index: number): string {
  let n = index;
  let result = '';
  while (n >= 0) {
    result = String.fromCharCode(65 + (n % 26)) + result;
    n = Math.floor(n / 26) - 1;
  }
  return `${result}.`;
}

function parseMaterialJobIds(raw?: string): string[] {
  return String(raw || '')
    .split(/[,;|]+/)
    .map((s) => s.trim().toUpperCase())
    .filter(Boolean);
}

const BULAN_LIST = [
  { value: 1, label: 'Januari' },
  { value: 2, label: 'Februari' },
  { value: 3, label: 'Maret' },
  { value: 4, label: 'April' },
  { value: 5, label: 'Mei' },
  { value: 6, label: 'Juni' },
  { value: 7, label: 'Juli' },
  { value: 8, label: 'Agustus' },
  { value: 9, label: 'September' },
  { value: 10, label: 'Oktober' },
  { value: 11, label: 'November' },
  { value: 12, label: 'Desember' },
];

export function RekapJasaMaterialView({
  workOrders = [],
  masters,
}: {
  user: AuthUser;
  workOrders: WorkOrderFull[];
  masters: {
    jenisPekerjaan: MasterJenisPekerjaan[];
    material: MasterMaterial[];
  };
}) {
  const [activeSubTab, setActiveSubTab] = useState<'HARKON01' | 'HARKON02'>('HARKON01');
  const [selectedMonth, setSelectedMonth] = useState<number>(12);
  const [selectedYear, setSelectedYear] = useState<number>(2026);
  const [searchQuery, setSearchQuery] = useState<string>('');

  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const dragStateRef = useRef<{
    isDown: boolean;
    startX: number;
    scrollLeft: number;
  }>({ isDown: false, startX: 0, scrollLeft: 0 });
  const [isDragging, setIsDragging] = useState(false);

  const handleMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const el = scrollContainerRef.current;
    if (!el) return;
    dragStateRef.current = {
      isDown: true,
      startX: e.pageX - el.offsetLeft,
      scrollLeft: el.scrollLeft,
    };
    setIsDragging(true);
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!dragStateRef.current.isDown) return;
    const el = scrollContainerRef.current;
    if (!el) return;
    e.preventDefault();
    const x = e.pageX - el.offsetLeft;
    const walk = x - dragStateRef.current.startX;
    el.scrollLeft = dragStateRef.current.scrollLeft - walk;
  };

  const stopDragging = () => {
    if (dragStateRef.current.isDown) {
      dragStateRef.current.isDown = false;
      setIsDragging(false);
    }
  };

  const daysInMonth = useMemo(() => {
    return new Date(selectedYear, selectedMonth, 0).getDate();
  }, [selectedYear, selectedMonth]);

  const days = useMemo(
    () => Array.from({ length: daysInMonth }, (_, i) => i + 1),
    [daysInMonth]
  );

  const selectedMonthLabel =
    BULAN_LIST.find((b) => b.value === selectedMonth)?.label.toUpperCase() || 'DESEMBER';

  const getDayFromDateStr = (dateStr: string): number | null => {
    if (!dateStr) return null;
    const cleaned = dateStr.replace(/^'/, '').trim();
    const m = /^(\d{2})-(\d{2})-(\d{4})$/.exec(cleaned);
    if (m && Number(m[2]) === selectedMonth && Number(m[3]) === selectedYear) {
      return Number(m[1]);
    }
    const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(cleaned);
    if (iso && Number(iso[2]) === selectedMonth && Number(iso[1]) === selectedYear) {
      return Number(iso[3]);
    }
    return null;
  };

  const filteredWos = useMemo(() => {
    const targetTeamName = activeSubTab === 'HARKON01' ? 'tim harkon 01' : 'tim harkon 02';
    const targetTeamId = activeSubTab === 'HARKON01' ? 'TIM-01' : 'TIM-02';
    const compactSubTab = activeSubTab.toLowerCase();

    return workOrders.filter((wo) => {
      const tName = (wo.namaTim || '').trim().toLowerCase();
      const tId = (wo.idTim || '').trim().toUpperCase();
      const matchTeam =
        tName.replace(/\s+/g, '').includes(compactSubTab) ||
        tName.includes(targetTeamName) ||
        tId === targetTeamId;
      if (!matchTeam) return false;

      const day = getDayFromDateStr(wo.tanggal);
      return day !== null;
    });
  }, [workOrders, activeSubTab, selectedMonth, selectedYear]);

  const jasaMasterList = useMemo(() => {
    return (masters.jenisPekerjaan || []).filter((j) => j.statusAktif !== 'Nonaktif');
  }, [masters.jenisPekerjaan]);

  const materialMasterList = useMemo(() => {
    return (masters.material || []).filter((m) => m.statusAktif !== 'Nonaktif');
  }, [masters.material]);

  // Daily volume & rupiah per idPekerjaan
  const jasaMatrix = useMemo(() => {
    const map: Record<string, Record<number, { vol: number; rupiah: number }>> = {};
    for (const j of jasaMasterList) {
      map[j.idPekerjaan.trim().toUpperCase()] = {};
      for (const d of days) {
        map[j.idPekerjaan.trim().toUpperCase()][d] = { vol: 0, rupiah: 0 };
      }
    }

    for (const wo of filteredWos) {
      const day = getDayFromDateStr(wo.tanggal);
      if (day === null || day < 1 || day > daysInMonth) continue;
      const details =
        wo.detailPekerjaanRealisasi.length > 0
          ? wo.detailPekerjaanRealisasi
          : wo.detailPekerjaanAwal;
      for (const det of details) {
        const pKey = String(det.idPekerjaan || '').trim().toUpperCase();
        if (!pKey) continue;
        if (!map[pKey]) {
          map[pKey] = {};
          for (const d of days) map[pKey][d] = { vol: 0, rupiah: 0 };
        }
        const vol = Number(det.volume || 0);
        const rp = Number(det.subtotal || vol * Number(det.hargaSatuanSnapshot || 0));
        map[pKey][day].vol += vol;
        map[pKey][day].rupiah += rp;
      }
    }
    return map;
  }, [jasaMasterList, filteredWos, days, daysInMonth, selectedMonth, selectedYear]);

  // Daily volume & rupiah per idMaterial
  const materialMatrix = useMemo(() => {
    const map: Record<string, Record<number, { vol: number; rupiah: number }>> = {};
    for (const mat of materialMasterList) {
      map[mat.idMaterial.trim().toUpperCase()] = {};
      for (const d of days) {
        map[mat.idMaterial.trim().toUpperCase()][d] = { vol: 0, rupiah: 0 };
      }
    }

    for (const wo of filteredWos) {
      const day = getDayFromDateStr(wo.tanggal);
      if (day === null || day < 1 || day > daysInMonth) continue;
      const details =
        wo.detailMaterialRealisasi.length > 0
          ? wo.detailMaterialRealisasi
          : wo.detailMaterialAwal;
      for (const det of details) {
        const mKey = String(det.idMaterial || '').trim().toUpperCase();
        if (!mKey) continue;
        if (!map[mKey]) {
          map[mKey] = {};
          for (const d of days) map[mKey][d] = { vol: 0, rupiah: 0 };
        }
        const vol = Number(det.volume || 0);
        const rp = Number(det.subtotal || vol * Number(det.hargaSatuanSnapshot || 0));
        map[mKey][day].vol += vol;
        map[mKey][day].rupiah += rp;
      }
    }
    return map;
  }, [materialMasterList, filteredWos, days, daysInMonth, selectedMonth, selectedYear]);

  // Group Master_Material under Master_Jenis_Pekerjaan sub-headers
  const groupedSections = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const assignedMaterialIds = new Set<string>();

    const sections: Array<{
      alphaNo: string;
      job: MasterJenisPekerjaan | null;
      materials: Array<{ seqNo: number; material: MasterMaterial }>;
    }> = [];

    let materialCounter = 1;

    jasaMasterList.forEach((job, jobIdx) => {
      const jobIdUpper = job.idPekerjaan.trim().toUpperCase();
      const linkedMaterials = materialMasterList.filter((m) => {
        const matKey = m.idMaterial.trim().toUpperCase();
        if (assignedMaterialIds.has(matKey)) return false;
        const jobIds = parseMaterialJobIds(m.idPekerjaan);
        if (jobIds.includes(jobIdUpper)) {
          assignedMaterialIds.add(matKey);
          return true;
        }
        return false;
      });

      const jobMatches =
        !q ||
        job.namaJenisPekerjaan.toLowerCase().includes(q) ||
        job.idPekerjaan.toLowerCase().includes(q);

      const visibleMaterials = linkedMaterials.filter(
        (m) =>
          !q ||
          jobMatches ||
          m.namaMaterial.toLowerCase().includes(q) ||
          m.idMaterial.toLowerCase().includes(q)
      );

      if (q && !jobMatches && visibleMaterials.length === 0) {
        return;
      }

      const numberedMaterials = visibleMaterials.map((m) => ({
        seqNo: materialCounter++,
        material: m,
      }));

      sections.push({
        alphaNo: toAlphaLabel(jobIdx),
        job,
        materials: numberedMaterials,
      });
    });

    // Any remaining materials whose ID_Pekerjaan didn't match an active Master_Jenis_Pekerjaan
    const unlinkedMaterials = materialMasterList.filter((m) => {
      const matKey = m.idMaterial.trim().toUpperCase();
      if (assignedMaterialIds.has(matKey)) return false;
      if (!q) return true;
      return (
        m.namaMaterial.toLowerCase().includes(q) ||
        m.idMaterial.toLowerCase().includes(q)
      );
    });

    if (unlinkedMaterials.length > 0) {
      sections.push({
        alphaNo: toAlphaLabel(jasaMasterList.length),
        job: null,
        materials: unlinkedMaterials.map((m) => ({
          seqNo: materialCounter++,
          material: m,
        })),
      });
    }

    return sections;
  }, [jasaMasterList, materialMasterList, searchQuery]);

  // Footer aggregations
  const totals = useMemo(() => {
    const jasaDailyVol: Record<number, number> = {};
    const jasaDailyRp: Record<number, number> = {};
    const matDailyVol: Record<number, number> = {};
    const matDailyRp: Record<number, number> = {};
    const allDailyVol: Record<number, number> = {};
    const allDailyRp: Record<number, number> = {};

    for (const d of days) {
      jasaDailyVol[d] = 0;
      jasaDailyRp[d] = 0;
      matDailyVol[d] = 0;
      matDailyRp[d] = 0;
      allDailyVol[d] = 0;
      allDailyRp[d] = 0;
    }

    let totalJasaVol = 0;
    let totalJasaRp = 0;
    let totalMatVol = 0;
    let totalMatRp = 0;

    for (const job of jasaMasterList) {
      const rowMap = jasaMatrix[job.idPekerjaan.trim().toUpperCase()] || {};
      for (const d of days) {
        const v = rowMap[d]?.vol || 0;
        const rp = rowMap[d]?.rupiah || 0;
        jasaDailyVol[d] += v;
        jasaDailyRp[d] += rp;
        allDailyVol[d] += v;
        allDailyRp[d] += rp;
        totalJasaVol += v;
        totalJasaRp += rp;
      }
    }

    for (const mat of materialMasterList) {
      const rowMap = materialMatrix[mat.idMaterial.trim().toUpperCase()] || {};
      for (const d of days) {
        const v = rowMap[d]?.vol || 0;
        const rp = rowMap[d]?.rupiah || 0;
        matDailyVol[d] += v;
        matDailyRp[d] += rp;
        allDailyVol[d] += v;
        allDailyRp[d] += rp;
        totalMatVol += v;
        totalMatRp += rp;
      }
    }

    return {
      jasaDailyVol,
      jasaDailyRp,
      matDailyVol,
      matDailyRp,
      allDailyVol,
      allDailyRp,
      totalJasaVol,
      totalJasaRp,
      totalMatVol,
      totalMatRp,
      grandTotalVol: totalJasaVol + totalMatVol,
      grandTotalRp: totalJasaRp + totalMatRp,
    };
  }, [days, jasaMasterList, materialMasterList, jasaMatrix, materialMatrix]);

  const totalColumns = 4 + days.length + 2;

  return (
    <div className="space-y-4">
      {/* Control Header */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4 no-print">
        <div>
          <h2 className="text-lg font-bold text-[#0B1F3A] flex items-center gap-2">
            <Layers className="w-5 h-5 text-blue-700" />
            Rekap Jasa dan Material — {activeSubTab}
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Matriks pemakaian Jasa (Master Jenis Pekerjaan) dan Material harian per Tim ({selectedMonthLabel} {selectedYear}).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {/* Subhalaman HARKON 01 / HARKON 02 */}
          <div className="inline-flex rounded-lg bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => setActiveSubTab('HARKON01')}
              className={`px-4 py-2 rounded-md text-xs font-bold transition-colors ${
                activeSubTab === 'HARKON01'
                  ? 'bg-blue-600 text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              HARKON 01
            </button>
            <button
              type="button"
              onClick={() => setActiveSubTab('HARKON02')}
              className={`px-4 py-2 rounded-md text-xs font-bold transition-colors ${
                activeSubTab === 'HARKON02'
                  ? 'bg-blue-600 text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              HARKON 02
            </button>
          </div>

          <select
            aria-label="Bulan"
            value={selectedMonth}
            onChange={(e) => setSelectedMonth(Number(e.target.value))}
            className="h-10 px-2.5 rounded-lg border border-slate-300 text-xs bg-white font-medium"
          >
            {BULAN_LIST.map((b) => (
              <option key={b.value} value={b.value}>
                {b.label}
              </option>
            ))}
          </select>

          <select
            aria-label="Tahun"
            value={selectedYear}
            onChange={(e) => setSelectedYear(Number(e.target.value))}
            className="h-10 px-2.5 rounded-lg border border-slate-300 text-xs bg-white font-mono-tabular font-medium"
          >
            {[2025, 2026, 2027].map((yr) => (
              <option key={yr} value={yr}>
                {yr}
              </option>
            ))}
          </select>

          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-2.5 top-3" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari uraian..."
              className="h-10 w-44 pl-8 pr-3 rounded-lg border border-slate-300 text-xs focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>

          <button
            type="button"
            onClick={() => window.print()}
            className="h-10 px-3.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5"
          >
            <Printer className="w-4 h-4" />
            Cetak
          </button>
        </div>
      </div>

      {/* Unified Single Matrix Table */}
      <div className="bg-white border border-slate-300 rounded-xl overflow-hidden shadow-xs">
        <div className="px-4 py-3 bg-[#0B1F3A] text-white flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-bold tracking-wide">
            REKAP JASA DAN MATERIAL — {activeSubTab} ({selectedMonthLabel} {selectedYear})
          </h3>
          <div className="flex items-center gap-4 text-xs text-blue-100">
            <span>{filteredWos.length} Work Order</span>
            <span className="font-mono-tabular font-bold text-white">
              Total: {formatRupiah(totals.grandTotalRp)}
            </span>
          </div>
        </div>

        <div
          ref={scrollContainerRef}
          onMouseDown={handleMouseDown}
          onMouseMove={handleMouseMove}
          onMouseUp={stopDragging}
          onMouseLeave={stopDragging}
          className={`overflow-x-auto ${
            isDragging ? 'cursor-grabbing select-none' : 'cursor-grab'
          }`}
          title="Klik dan tarik kursor untuk menggulir tabel ke kiri/kanan"
        >
          <table className="w-full border-collapse text-xs text-slate-900">
            <thead>
              {/* Header Baris 1: NO | URAIAN PEKERJAAN | SAT | SUB TOTAL | 1..31 | JUMLAH ITEM PEKERJAAN | TOTAL HARGA */}
              <tr className="bg-[#9BC2E6] text-[#0B1F3A] font-bold text-center border-b border-slate-400">
                <th className="border-r border-slate-400 px-2.5 py-3 w-12 align-middle">
                  NO
                </th>
                <th className="border-r border-slate-400 px-3 py-3 min-w-[290px] text-center align-middle">
                  URAIAN PEKERJAAN
                </th>
                <th className="border-r border-slate-400 px-2.5 py-3 w-20 align-middle">
                  SAT
                </th>
                <th className="border-r border-slate-400 px-3 py-3 w-32 align-middle whitespace-nowrap">
                  <div>SUB TOTAL</div>
                  <div className="text-[10px] font-semibold text-slate-700">(Harga Baku)</div>
                </th>
                {days.map((d) => (
                  <th
                    key={d}
                    className="border-r border-slate-400 px-2 py-3 min-w-[40px] font-mono-tabular align-middle"
                  >
                    {d}
                  </th>
                ))}
                <th className="border-r border-slate-400 px-3 py-3 w-24 align-middle">
                  JUMLAH ITEM PEKERJAAN
                </th>
                <th className="px-3 py-3 w-32 align-middle whitespace-nowrap">
                  TOTAL HARGA
                </th>
              </tr>

              {/* Baris Sub-Banner Abu-abu seperti di Gambar */}
              <tr className="bg-[#D9D9D9] text-[#0B1F3A] font-bold border-b border-slate-400 text-[11px]">
                <th className="border-r border-slate-400 py-1.5"></th>
                <th
                  className="px-3 py-1.5 text-left tracking-wide"
                  colSpan={totalColumns - 1}
                >
                  JASA &amp; MATERIAL — {selectedMonthLabel} {selectedYear}
                </th>
              </tr>
            </thead>

            <tbody>
              {groupedSections.length === 0 ? (
                <tr>
                  <td
                    colSpan={totalColumns}
                    className="py-10 text-center text-slate-500 text-sm"
                  >
                    Tidak ada data master pekerjaan atau material yang cocok.
                  </td>
                </tr>
              ) : (
                groupedSections.map((section) => {
                  const job = section.job;
                  const jobKey = job ? job.idPekerjaan.trim().toUpperCase() : '';
                  const jobDayMap = jobKey ? jasaMatrix[jobKey] || {} : {};
                  let jobTotalVol = 0;
                  let jobTotalRp = 0;
                  if (job) {
                    for (const d of days) {
                      jobTotalVol += jobDayMap[d]?.vol || 0;
                      jobTotalRp += jobDayMap[d]?.rupiah || 0;
                    }
                  }

                  return (
                    <React.Fragment key={job ? job.idPekerjaan : 'UNLINKED'}>
                      {/* Sub Header Row: Master_Jenis_Pekerjaan (Amber/Gold row matching screenshot) */}
                      <tr className="bg-[#FFC000] text-[#0B1F3A] font-bold border-b border-slate-400">
                        <td className="border-r border-slate-400 px-2.5 py-2 text-center">
                          {section.alphaNo}
                        </td>
                        <td className="border-r border-slate-400 px-3 py-2 text-left">
                          {job ? job.namaJenisPekerjaan : 'MATERIAL LAINNYA'}
                        </td>
                        <td className="border-r border-slate-400 px-2.5 py-2 text-center">
                          {job ? job.satuan : '-'}
                        </td>
                        <td className="border-r border-slate-400 px-3 py-2 text-right font-mono-tabular whitespace-nowrap">
                          {job ? formatRupiah(job.hargaSatuan) : '-'}
                        </td>
                        {days.map((d) => {
                          const v = job ? jobDayMap[d]?.vol || 0 : 0;
                          return (
                            <td
                              key={d}
                              className="border-r border-slate-400 px-1.5 py-2 text-center font-mono-tabular"
                            >
                              {v > 0 ? v : ''}
                            </td>
                          );
                        })}
                        <td className="border-r border-slate-400 px-2.5 py-2 text-center font-mono-tabular">
                          {job ? jobTotalVol || 0 : ''}
                        </td>
                        <td className="px-3 py-2 text-right font-mono-tabular whitespace-nowrap">
                          {job ? (jobTotalRp > 0 ? formatRupiah(jobTotalRp) : '-') : ''}
                        </td>
                      </tr>

                      {/* Child Rows: Master_Material linked to this Master_Jenis_Pekerjaan */}
                      {section.materials.map(({ seqNo, material }) => {
                        const matKey = material.idMaterial.trim().toUpperCase();
                        const matDayMap = materialMatrix[matKey] || {};
                        let matTotalVol = 0;
                        let matTotalRp = 0;
                        for (const d of days) {
                          matTotalVol += matDayMap[d]?.vol || 0;
                          matTotalRp += matDayMap[d]?.rupiah || 0;
                        }

                        return (
                          <tr
                            key={material.idMaterial}
                            className="bg-white hover:bg-blue-50/40 border-b border-slate-300"
                          >
                            <td className="border-r border-slate-300 px-2.5 py-1.5 text-center font-mono-tabular text-slate-600">
                              {seqNo}
                            </td>
                            <td className="border-r border-slate-300 px-3 py-1.5 pl-5 text-slate-900">
                              {material.namaMaterial}
                            </td>
                            <td className="border-r border-slate-300 px-2.5 py-1.5 text-center text-slate-700">
                              {material.satuan}
                            </td>
                            <td className="border-r border-slate-300 px-3 py-1.5 text-right font-mono-tabular text-slate-800 whitespace-nowrap">
                              {formatRupiah(material.hargaSatuan)}
                            </td>
                            {days.map((d) => {
                              const v = matDayMap[d]?.vol || 0;
                              return (
                                <td
                                  key={d}
                                  className="border-r border-slate-300 px-1.5 py-1.5 text-center font-mono-tabular text-slate-800"
                                >
                                  {v > 0 ? v : ''}
                                </td>
                              );
                            })}
                            <td className="border-r border-slate-300 px-2.5 py-1.5 text-center font-mono-tabular font-semibold text-[#0B1F3A]">
                              {matTotalVol}
                            </td>
                            <td className="px-3 py-1.5 text-right font-mono-tabular font-semibold text-emerald-800 whitespace-nowrap">
                              {matTotalRp > 0 ? formatRupiah(matTotalRp) : '-'}
                            </td>
                          </tr>
                        );
                      })}
                    </React.Fragment>
                  );
                })
              )}
            </tbody>

            <tfoot>
              {/* Row Total Jasa */}
              <tr className="bg-[#DCE6F1] font-semibold text-[#0B1F3A] border-t-2 border-slate-400">
                <td
                  colSpan={4}
                  className="border-r border-slate-400 px-3 py-2 text-right"
                >
                  TOTAL JASA PERTANGGAL
                </td>
                {days.map((d) => (
                  <td
                    key={d}
                    className="border-r border-slate-400 px-1.5 py-2 text-center font-mono-tabular"
                  >
                    {totals.jasaDailyVol[d] > 0 ? totals.jasaDailyVol[d] : ''}
                  </td>
                ))}
                <td className="border-r border-slate-400 px-2.5 py-2 text-center font-mono-tabular">
                  {totals.totalJasaVol}
                </td>
                <td className="px-3 py-2 text-right font-mono-tabular whitespace-nowrap">
                  {formatRupiah(totals.totalJasaRp)}
                </td>
              </tr>

              {/* Row Total Material */}
              <tr className="bg-[#DCE6F1] font-semibold text-[#0B1F3A] border-t border-slate-300">
                <td
                  colSpan={4}
                  className="border-r border-slate-400 px-3 py-2 text-right"
                >
                  TOTAL MATERIAL PERTANGGAL
                </td>
                {days.map((d) => (
                  <td
                    key={d}
                    className="border-r border-slate-400 px-1.5 py-2 text-center font-mono-tabular"
                  >
                    {totals.matDailyVol[d] > 0 ? totals.matDailyVol[d] : ''}
                  </td>
                ))}
                <td className="border-r border-slate-400 px-2.5 py-2 text-center font-mono-tabular">
                  {totals.totalMatVol}
                </td>
                <td className="px-3 py-2 text-right font-mono-tabular whitespace-nowrap">
                  {formatRupiah(totals.totalMatRp)}
                </td>
              </tr>

              {/* Grand Total Row */}
              <tr className="bg-[#9BC2E6] font-bold text-[#0B1F3A] border-t-2 border-slate-500">
                <td
                  colSpan={4}
                  className="border-r border-slate-400 px-3 py-2.5 text-right"
                >
                  GRAND TOTAL (JASA + MATERIAL)
                </td>
                {days.map((d) => (
                  <td
                    key={d}
                    className="border-r border-slate-400 px-1.5 py-2.5 text-center font-mono-tabular"
                  >
                    {totals.allDailyVol[d] > 0 ? totals.allDailyVol[d] : ''}
                  </td>
                ))}
                <td className="border-r border-slate-400 px-2.5 py-2.5 text-center font-mono-tabular">
                  {totals.grandTotalVol}
                </td>
                <td className="px-3 py-2.5 text-right font-mono-tabular text-emerald-950 whitespace-nowrap">
                  {formatRupiah(totals.grandTotalRp)}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>
    </div>
  );
}
