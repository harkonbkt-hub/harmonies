import React, { useMemo, useRef, useState } from 'react';
import { FileText, Printer, Search } from 'lucide-react';
import { formatRupiah } from '../lib/format.ts';
import type { AuthUser, MasterUlp, WorkOrderFull } from '../types/sipeka.ts';

const BULAN_UPPER = [
  'JANUARI',
  'FEBRUARI',
  'MARET',
  'APRIL',
  'MEI',
  'JUNI',
  'JULI',
  'AGUSTUS',
  'SEPTEMBER',
  'OKTOBER',
  'NOVEMBER',
  'DESEMBER',
];

const BULAN_LIST = [
  { value: 0, label: 'Semua Bulan' },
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

function parseDateParts(raw: string): { dd: number; mm: number; yyyy: number; time: number } | null {
  const cleaned = String(raw || '').replace(/^'/, '').trim();
  const dmy = /^(\d{2})-(\d{2})-(\d{4})$/.exec(cleaned);
  if (dmy) {
    const dd = Number(dmy[1]);
    const mm = Number(dmy[2]);
    const yyyy = Number(dmy[3]);
    return { dd, mm, yyyy, time: new Date(yyyy, mm - 1, dd).getTime() };
  }
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(cleaned);
  if (iso) {
    const yyyy = Number(iso[1]);
    const mm = Number(iso[2]);
    const dd = Number(iso[3]);
    return { dd, mm, yyyy, time: new Date(yyyy, mm - 1, dd).getTime() };
  }
  return null;
}

function formatDateUpper(raw: string): string {
  const p = parseDateParts(raw);
  if (!p) return (raw || '-').toUpperCase();
  const ddStr = String(p.dd).padStart(2, '0');
  const monthName = BULAN_UPPER[Math.max(0, Math.min(11, p.mm - 1))];
  return `${ddStr}-${monthName}-${p.yyyy}`;
}

function formatNumId(val: number): string {
  return Math.round(val || 0).toLocaleString('id-ID');
}

export function LpkView({
  workOrders = [],
  masters,
}: {
  user: AuthUser;
  workOrders: WorkOrderFull[];
  masters: {
    ulp: MasterUlp[];
  };
}) {
  const [activeSubTab, setActiveSubTab] = useState<'Harkon01' | 'Harkon02'>('Harkon01');
  const [selectedMonth, setSelectedMonth] = useState<number>(0);
  const [selectedYear, setSelectedYear] = useState<number>(0);
  const [filterUlp, setFilterUlp] = useState<string>('ALL');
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

  const filteredWos = useMemo(() => {
    const compactSubTab = activeSubTab.toLowerCase();
    const targetTeamName = activeSubTab === 'Harkon01' ? 'tim harkon 01' : 'tim harkon 02';
    const targetTeamId = activeSubTab === 'Harkon01' ? 'TIM-01' : 'TIM-02';
    const q = searchQuery.trim().toLowerCase();

    return workOrders
      .filter((wo) => {
        const tName = (wo.namaTim || '').trim().toLowerCase();
        const tId = (wo.idTim || '').trim().toUpperCase();
        const matchTeam =
          tName.replace(/\s+/g, '').includes(compactSubTab) ||
          tName.includes(targetTeamName) ||
          tId === targetTeamId;
        if (!matchTeam) return false;

        if (filterUlp !== 'ALL' && wo.idUlp !== filterUlp) return false;

        const parts = parseDateParts(wo.tanggal);
        if (selectedMonth !== 0 && (!parts || parts.mm !== selectedMonth)) {
          return false;
        }
        if (selectedYear !== 0 && (!parts || parts.yyyy !== selectedYear)) {
          return false;
        }

        if (q) {
          const hay = `${wo.judulWorkOrder} ${wo.namaUlp} ${wo.lokasi} ${wo.nomorWo}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        const ta = parseDateParts(a.tanggal)?.time || 0;
        const tb = parseDateParts(b.tanggal)?.time || 0;
        if (ta !== tb) return ta - tb;
        return String(a.createdAt || '').localeCompare(String(b.createdAt || ''));
      });
  }, [workOrders, activeSubTab, filterUlp, selectedMonth, selectedYear, searchQuery]);

  const rowsWithItems = useMemo(() => {
    return filteredWos.map((wo) => {
      const pekList =
        wo.detailPekerjaanRealisasi.length > 0
          ? wo.detailPekerjaanRealisasi
          : wo.detailPekerjaanAwal;
      const matList =
        wo.detailMaterialRealisasi.length > 0
          ? wo.detailMaterialRealisasi
          : wo.detailMaterialAwal;

      const items: Array<{
        key: string;
        uraian: string;
        satuan: string;
        hargaSatuan: number;
        volume: number;
        realisasi: number;
      }> = [];

      pekList.forEach((p, i) => {
        const vol = Number(p.volume || 0);
        const harga = Number(p.hargaSatuanSnapshot || 0);
        const sub = Number(p.subtotal || vol * harga);
        items.push({
          key: `pek-${p.idDetailPekerjaan || i}`,
          uraian: p.namaJenisPekerjaan,
          satuan: p.satuan,
          hargaSatuan: harga,
          volume: vol,
          realisasi: sub,
        });
      });

      matList.forEach((m, i) => {
        const vol = Number(m.volume || 0);
        const harga = Number(m.hargaSatuanSnapshot || 0);
        const sub = Number(m.subtotal || vol * harga);
        items.push({
          key: `mat-${m.idDetailMaterial || i}`,
          uraian: m.namaMaterial,
          satuan: m.satuan,
          hargaSatuan: harga,
          volume: vol,
          realisasi: sub,
        });
      });

      const jumlahRealisasi = items.reduce((sum, it) => sum + it.realisasi, 0);

      return {
        wo,
        items,
        jumlahRealisasi,
      };
    });
  }, [filteredWos]);

  const grandTotalRealisasi = useMemo(
    () => rowsWithItems.reduce((sum, r) => sum + r.jumlahRealisasi, 0),
    [rowsWithItems]
  );

  return (
    <div className="space-y-4">
      {/* Control Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4 no-print">
        <div>
          <h2 className="text-lg font-bold text-[#0B1F3A] flex items-center gap-2">
            <FileText className="w-5 h-5 text-blue-700" />
            LPK (Laporan Pelaksanaan Kegiatan) — {activeSubTab}
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Rincian item pekerjaan dan realisasi biaya per kegiatan untuk {activeSubTab}.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="inline-flex rounded-lg bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => setActiveSubTab('Harkon01')}
              className={`px-4 py-2 rounded-md text-xs font-bold transition-colors ${
                activeSubTab === 'Harkon01'
                  ? 'bg-blue-600 text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Harkon01
            </button>
            <button
              type="button"
              onClick={() => setActiveSubTab('Harkon02')}
              className={`px-4 py-2 rounded-md text-xs font-bold transition-colors ${
                activeSubTab === 'Harkon02'
                  ? 'bg-blue-600 text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Harkon02
            </button>
          </div>

          <select
            aria-label="Filter ULP"
            value={filterUlp}
            onChange={(e) => setFilterUlp(e.target.value)}
            className="h-10 px-2.5 rounded-lg border border-slate-300 text-xs bg-white"
          >
            <option value="ALL">Semua ULP</option>
            {(masters.ulp || []).map((u) => (
              <option key={u.idUlp} value={u.idUlp}>
                {u.namaUlp}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter Bulan"
            value={selectedMonth}
            onChange={(e) => setSelectedMonth(Number(e.target.value))}
            className="h-10 px-2.5 rounded-lg border border-slate-300 text-xs bg-white"
          >
            {BULAN_LIST.map((b) => (
              <option key={b.value} value={b.value}>
                {b.label}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter Tahun"
            value={selectedYear}
            onChange={(e) => setSelectedYear(Number(e.target.value))}
            className="h-10 px-2.5 rounded-lg border border-slate-300 text-xs bg-white font-mono-tabular"
          >
            <option value={0}>Semua Tahun</option>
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
              placeholder="Cari kegiatan / lokasi..."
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

      {/* LPK Report Table */}
      <div className="bg-white border border-slate-300 rounded-xl overflow-hidden shadow-xs">
        <div className="px-4 py-3 bg-white border-b border-slate-300 text-center relative">
          <h3 className="text-base font-bold tracking-wide text-slate-900 uppercase">
            LAPORAN PELAKSANAAN KEGIATAN — {activeSubTab.toUpperCase()}
          </h3>
          <div className="text-xs text-slate-500 mt-0.5">
            {rowsWithItems.length} Kegiatan · Grand Total:{' '}
            <strong className="font-mono-tabular text-[#0B1F3A]">
              {formatRupiah(grandTotalRealisasi)}
            </strong>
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
              <tr className="bg-[#8FAADC] text-slate-900 font-bold text-center border-y border-slate-400">
                <th className="border-r border-slate-400 px-3 py-3 w-12 align-middle">
                  NO
                </th>
                <th className="border-r border-slate-400 px-3 py-3 min-w-[300px] align-middle">
                  URAIAN
                </th>
                <th className="border-r border-slate-400 px-3 py-3 w-24 align-middle">
                  SATUAN
                </th>
                <th className="border-r border-slate-400 px-3 py-3 w-32 align-middle">
                  HARGA SATUAN
                </th>
                <th className="border-r border-slate-400 px-3 py-3 w-24 align-middle">
                  VOLUME
                </th>
                <th className="px-3 py-3 w-36 align-middle">
                  Rp. REALISASI
                </th>
              </tr>
            </thead>

            <tbody>
              {rowsWithItems.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-12 text-center text-slate-500 text-sm">
                    Belum ada data Laporan Pelaksanaan Kegiatan untuk {activeSubTab}.
                  </td>
                </tr>
              ) : (
                rowsWithItems.map(({ wo, items, jumlahRealisasi }, woIdx) => {
                  const ulpLabel = (wo.namaUlp || '-').toUpperCase();
                  const lokasiSuffix =
                    wo.lokasi &&
                    !ulpLabel.includes(wo.lokasi.trim().toUpperCase())
                      ? ` (${wo.lokasi.trim().toUpperCase()})`
                      : '';
                  const tanggalLokasiText = `TANGGAL/LOKASI ULP : ${formatDateUpper(
                    wo.tanggal
                  )}/${ulpLabel}${lokasiSuffix}`;

                  return (
                    <React.Fragment key={wo.idWorkOrder}>
                      {/* Work Order Header Row */}
                      <tr className="bg-[#E7E6E6] text-slate-900 font-bold border-y border-slate-400">
                        <td className="border-r border-slate-400 px-3 py-2 text-center font-mono-tabular">
                          {woIdx + 1}
                        </td>
                        <td className="border-r border-slate-400 px-3 py-2 uppercase">
                          {wo.judulWorkOrder || '-'}
                        </td>
                        <td
                          colSpan={4}
                          className="px-3 py-2 text-left uppercase whitespace-nowrap"
                        >
                          {tanggalLokasiText}
                        </td>
                      </tr>

                      {/* Item Rows */}
                      {items.length === 0 ? (
                        <tr className="bg-white border-b border-slate-300">
                          <td className="border-r border-slate-300 px-3 py-2 text-center text-slate-400">
                            -
                          </td>
                          <td
                            colSpan={4}
                            className="border-r border-slate-300 px-3 py-2 text-slate-400 italic"
                          >
                            Belum ada rincian jasa atau material.
                          </td>
                          <td className="px-3 py-2 text-right font-mono-tabular font-bold">
                            0
                          </td>
                        </tr>
                      ) : (
                        items.map((item, itemIdx) => (
                          <tr
                            key={item.key}
                            className="bg-white hover:bg-slate-50 border-b border-slate-300"
                          >
                            <td className="border-r border-slate-300 px-3 py-1.5 text-center font-mono-tabular">
                              {itemIdx + 1}
                            </td>
                            <td className="border-r border-slate-300 px-3 py-1.5">
                              {item.uraian}
                            </td>
                            <td className="border-r border-slate-300 px-3 py-1.5 text-center">
                              {item.satuan}
                            </td>
                            <td className="border-r border-slate-300 px-3 py-1.5 text-right font-mono-tabular">
                              {formatNumId(item.hargaSatuan)}
                            </td>
                            <td className="border-r border-slate-300 px-3 py-1.5 text-right font-mono-tabular">
                              {item.volume}
                            </td>
                            <td className="px-3 py-1.5 text-right font-mono-tabular font-bold">
                              {formatNumId(item.realisasi)}
                            </td>
                          </tr>
                        ))
                      )}

                      {/* Subtotal JUMLAH Row (Yellow highlight matching image) */}
                      <tr className="bg-[#FFFF00] text-slate-900 font-bold border-b-2 border-slate-400">
                        <td
                          colSpan={5}
                          className="border-r border-slate-400 px-3 py-2 text-center tracking-wide"
                        >
                          JUMLAH
                        </td>
                        <td className="px-3 py-2 text-right font-mono-tabular">
                          {formatNumId(jumlahRealisasi)}
                        </td>
                      </tr>
                    </React.Fragment>
                  );
                })
              )}
            </tbody>

            {rowsWithItems.length > 0 && (
              <tfoot>
                <tr className="bg-[#8FAADC] text-slate-950 font-bold border-t-2 border-slate-500">
                  <td
                    colSpan={5}
                    className="border-r border-slate-400 px-3 py-2.5 text-center uppercase"
                  >
                    GRAND TOTAL REALISASI — {activeSubTab.toUpperCase()}
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono-tabular whitespace-nowrap">
                    {formatRupiah(grandTotalRealisasi)}
                  </td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </div>
    </div>
  );
}
