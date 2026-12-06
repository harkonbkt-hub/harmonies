import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckSquare,
  ChevronDown,
  Save,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { apiFetch } from '../lib/api.ts';
import {
  ddmmyyyyToIsoInput,
  formatIndonesianDate,
  formatRupiah,
  isoInputToDdmmyyyy,
  todayDdmmyyyy,
} from '../lib/format.ts';
import type {
  AuthUser,
  MasterJenisPekerjaan,
  MasterMaterial,
  WorkOrderFull,
  WorkOrderStatus,
} from '../types/sipeka.ts';
import { StatusLabel } from './CommonUI.tsx';

function safeUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function WorkOrderDetailModal({
  workOrder,
  user,
  masters,
  initialMode = 'detail',
  onClose,
  onSaved,
  onNotify,
}: {
  workOrder: WorkOrderFull;
  user: AuthUser;
  masters: {
    jenisPekerjaan: MasterJenisPekerjaan[];
    material: MasterMaterial[];
  };
  initialMode?: 'detail' | 'realisasi';
  onClose: () => void;
  onSaved: () => Promise<void> | void;
  onNotify: (type: 'success' | 'error', msg: string) => void;
}) {
  const canEditRealisasi =
    user.role === 'Admin' ||
    (user.role === 'Users' && workOrder.idTim === user.idTim);
  const showPrices = user.role === 'Admin' || user.role === 'Adm';

  const [tab, setTab] = useState<'detail' | 'realisasi'>(
    canEditRealisasi && initialMode === 'realisasi' ? 'realisasi' : 'detail'
  );

  // Edit Realisasi State (seed from existing realization or initial input without modifying AWAL rows)
  const [tanggalRealisasi, setTanggalRealisasi] = useState(
    workOrder.realisasi?.tanggalRealisasi || workOrder.tanggal || todayDdmmyyyy()
  );
  const [statusPekerjaan, setStatusPekerjaan] = useState<WorkOrderStatus>(
    workOrder.realisasi?.statusPekerjaan || workOrder.status
  );
  const [keteranganRealisasi, setKeteranganRealisasi] = useState(
    workOrder.realisasi?.keteranganRealisasi || workOrder.keterangan || ''
  );

  const seedPekSource =
    workOrder.detailPekerjaanRealisasi.length > 0
      ? workOrder.detailPekerjaanRealisasi
      : workOrder.detailPekerjaanAwal;

  const initialPekLines = seedPekSource.map((p, idx) => {
    const isManual =
      p.idPekerjaan === 'MANUAL' ||
      !masters.jenisPekerjaan.some((m) => m.idPekerjaan === p.idPekerjaan);
    return {
      id: isManual ? `MANUAL-${idx}-${p.idDetailPekerjaan || idx}` : p.idPekerjaan,
      volume: p.volume,
      isManual,
      namaJenisPekerjaan: p.namaJenisPekerjaan,
      satuan: p.satuan,
    };
  });

  const initialMatLines =
    workOrder.detailMaterialRealisasi.length > 0
      ? workOrder.detailMaterialRealisasi.map((m) => ({
          id: m.idMaterial,
          volume: m.volume,
        }))
      : workOrder.detailMaterialAwal.map((m) => ({
          id: m.idMaterial,
          volume: m.volume,
        }));

  const [pekLines, setPekLines] = useState<
    Array<{
      id: string;
      volume: number;
      isManual?: boolean;
      namaJenisPekerjaan?: string;
      satuan?: string;
    }>
  >(initialPekLines);
  const [matLines, setMatLines] = useState(initialMatLines);
  const [jenisPekQuery, setJenisPekQuery] = useState('');
  const [jenisPekOpen, setJenisPekOpen] = useState(false);
  const jenisPekBoxRef = useRef<HTMLDivElement>(null);
  const [materialQuery, setMaterialQuery] = useState('');
  const [materialOpen, setMaterialOpen] = useState(false);
  const materialBoxRef = useRef<HTMLDivElement>(null);
  const [manualPekNama, setManualPekNama] = useState('');

  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  useEffect(() => {
    const onDocMouseDown = (e: MouseEvent) => {
      if (
        jenisPekBoxRef.current &&
        !jenisPekBoxRef.current.contains(e.target as Node)
      ) {
        setJenisPekOpen(false);
      }
      if (
        materialBoxRef.current &&
        !materialBoxRef.current.contains(e.target as Node)
      ) {
        setMaterialOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocMouseDown);
    return () => document.removeEventListener('mousedown', onDocMouseDown);
  }, []);

  const activePekMaster = useMemo(
    () => masters.jenisPekerjaan.filter((p) => p.statusAktif === 'Aktif'),
    [masters.jenisPekerjaan]
  );
  const searchedPekMaster = useMemo(() => {
    const q = jenisPekQuery.trim().toLowerCase();
    if (!q) return activePekMaster;
    return activePekMaster.filter((p) =>
      `${p.idPekerjaan} ${p.namaJenisPekerjaan} ${p.satuan}`
        .toLowerCase()
        .includes(q)
    );
  }, [activePekMaster, jenisPekQuery]);

  const activeMatMaster = useMemo(
    () => masters.material.filter((m) => m.statusAktif === 'Aktif'),
    [masters.material]
  );
  const filteredMatMaster = useMemo(() => {
    const masterPek = pekLines.filter((p) => !p.isManual);
    if (masterPek.length === 0) return [];
    const jobIds = new Set(masterPek.map((p) => p.id.trim().toUpperCase()));
    return activeMatMaster.filter((m) =>
      String(m.idPekerjaan || '')
        .split(/[,;|]+/)
        .map((s) => s.trim().toUpperCase())
        .filter(Boolean)
        .some((jid) => jobIds.has(jid))
    );
  }, [activeMatMaster, pekLines]);

  const searchedMatMaster = useMemo(() => {
    const q = materialQuery.trim().toLowerCase();
    if (q) {
      return activeMatMaster.filter((m) =>
        `${m.idMaterial} ${m.namaMaterial} ${m.satuan}`
          .toLowerCase()
          .includes(q)
      );
    }
    if (pekLines.some((p) => !p.isManual)) {
      return filteredMatMaster;
    }
    return activeMatMaster;
  }, [activeMatMaster, filteredMatMaster, pekLines, materialQuery]);

  const handleSaveRealisasi = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setSaveError(null);
    setSaving(true);
    try {
      const fd = new FormData();
      fd.append('tanggalRealisasi', tanggalRealisasi);
      fd.append('statusPekerjaan', statusPekerjaan);
      fd.append('keteranganRealisasi', keteranganRealisasi.trim());
      fd.append(
        'pekerjaanRealisasi',
        JSON.stringify(
          pekLines.map((p) =>
            p.isManual
              ? {
                  idPekerjaan: 'MANUAL',
                  isManual: true,
                  namaJenisPekerjaan: p.namaJenisPekerjaan,
                  satuan: p.satuan,
                  volume: p.volume,
                }
              : { idPekerjaan: p.id, volume: p.volume }
          )
        )
      );
      fd.append(
        'materialRealisasi',
        JSON.stringify(matLines.map((m) => ({ idMaterial: m.id, volume: m.volume })))
      );

      const resp = await apiFetch<{ message: string }>(
        `/api/work-orders/${encodeURIComponent(workOrder.idWorkOrder)}/realisasi`,
        { method: 'PUT', body: fd }
      );
      onNotify('success', resp.message || 'Realisasi pekerjaan berhasil diperbarui.');
      await onSaved();
      onClose();
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Gagal menyimpan realisasi.';
      setSaveError(msg);
      onNotify('error', msg);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-40 bg-slate-950/60 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-4">
      <div className="bg-white w-full sm:max-w-3xl max-h-[92vh] rounded-t-2xl sm:rounded-2xl border border-slate-200 shadow-2xl flex flex-col overflow-hidden">
        {/* Modal Header */}
        <div className="px-5 py-4 bg-[#0B1F3A] text-white flex items-start justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-xs text-blue-200 font-mono-tabular">
              <span>{workOrder.nomorWo}</span>
              <span>·</span>
              <span>{workOrder.namaTim}</span>
            </div>
            <h3 className="text-base font-bold truncate mt-0.5">
              {workOrder.judulWorkOrder}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-10 h-10 rounded-lg bg-white/10 hover:bg-white/20 flex items-center justify-center shrink-0"
            aria-label="Tutup modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Tabs */}
        <div className="px-5 pt-3 border-b border-slate-200 flex items-center gap-2 bg-slate-50 shrink-0">
          <button
            type="button"
            onClick={() => setTab('detail')}
            className={`px-4 py-2.5 text-xs font-semibold rounded-t-lg border-b-2 transition-colors ${
              tab === 'detail'
                ? 'border-blue-700 text-blue-700 bg-white'
                : 'border-transparent text-slate-600 hover:text-slate-900'
            }`}
          >
            Detail Pekerjaan
          </button>
          {canEditRealisasi && (
            <button
              type="button"
              onClick={() => setTab('realisasi')}
              className={`px-4 py-2.5 text-xs font-semibold rounded-t-lg border-b-2 transition-colors inline-flex items-center gap-1.5 ${
                tab === 'realisasi'
                  ? 'border-blue-700 text-blue-700 bg-white'
                  : 'border-transparent text-slate-600 hover:text-slate-900'
              }`}
            >
              <CheckSquare className="w-3.5 h-3.5" />
              Edit Realisasi
            </button>
          )}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {tab === 'detail' ? (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs border border-slate-200 rounded-xl p-4 bg-slate-50/70">
                <div>
                  <span className="text-slate-500">Status Saat Ini</span>
                  <div className="mt-1">
                    <StatusLabel status={workOrder.status} />
                  </div>
                </div>
                <div>
                  <span className="text-slate-500">Hari &amp; Tanggal Input</span>
                  <div className="mt-1 font-semibold text-slate-900 font-mono-tabular">
                    {workOrder.hari}, {formatIndonesianDate(workOrder.tanggal)} (
                    {workOrder.tanggal})
                  </div>
                </div>
                <div>
                  <span className="text-slate-500">
                    {workOrder.namaPenyulang ? 'ULP / Penyulang' : 'ULP'}
                  </span>
                  <div className="mt-1 font-semibold text-slate-900">
                    {workOrder.namaPenyulang
                      ? `${workOrder.namaUlp} · ${workOrder.namaPenyulang}`
                      : workOrder.namaUlp}
                  </div>
                </div>
                <div>
                  <span className="text-slate-500">Lokasi</span>
                  <div className="mt-1 font-semibold text-slate-900">
                    {workOrder.lokasi}
                  </div>
                </div>
                <div>
                  <span className="text-slate-500">Jenis Pekerjaan</span>
                  <div className="mt-1 font-semibold text-slate-900">
                    {workOrder.jenisPekerjaan || '-'}
                  </div>
                </div>
                <div className="sm:col-span-2">
                  <span className="text-slate-500">Keterangan</span>
                  <div className="mt-1 text-slate-800">
                    {workOrder.realisasi?.keteranganRealisasi ||
                      workOrder.keterangan ||
                      '-'}
                  </div>
                </div>
              </div>

              {/* Realisasi vs Awal */}
              <div className="space-y-4">
                <ItemsSection
                  title="Rincian Pekerjaan (Data Awal)"
                  items={workOrder.detailPekerjaanAwal.map((p) => ({
                    name: p.namaJenisPekerjaan,
                    vol: `${p.volume} ${p.satuan}`,
                    harga: p.hargaSatuanSnapshot,
                    subtotal: p.subtotal,
                  }))}
                  showPrices={showPrices}
                />

                {workOrder.detailPekerjaanRealisasi.length > 0 && (
                  <ItemsSection
                    title="Rincian Pekerjaan (Realisasi Lapangan)"
                    items={workOrder.detailPekerjaanRealisasi.map((p) => ({
                      name: p.namaJenisPekerjaan,
                      vol: `${p.volume} ${p.satuan}`,
                      harga: p.hargaSatuanSnapshot,
                      subtotal: p.subtotal,
                    }))}
                    showPrices={showPrices}
                  />
                )}

                <ItemsSection
                  title="Material (Data Awal)"
                  items={workOrder.detailMaterialAwal.map((m) => ({
                    name: m.namaMaterial,
                    vol: `${m.volume} ${m.satuan}`,
                    harga: m.hargaSatuanSnapshot,
                    subtotal: m.subtotal,
                  }))}
                  showPrices={showPrices}
                />

                {workOrder.detailMaterialRealisasi.length > 0 && (
                  <ItemsSection
                    title="Material (Realisasi Lapangan)"
                    items={workOrder.detailMaterialRealisasi.map((m) => ({
                      name: m.namaMaterial,
                      vol: `${m.volume} ${m.satuan}`,
                      harga: m.hargaSatuanSnapshot,
                      subtotal: m.subtotal,
                    }))}
                    showPrices={showPrices}
                  />
                )}
              </div>

              {showPrices && (
                <div className="border border-slate-200 rounded-xl p-4 bg-[#0B1F3A] text-white grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                  <div>
                    <div className="text-slate-300">Total Harga Pekerjaan</div>
                    <div className="text-base font-bold font-mono-tabular mt-0.5">
                      {formatRupiah(workOrder.totalHargaPekerjaan)}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-300">Total Harga Material</div>
                    <div className="text-base font-bold font-mono-tabular mt-0.5">
                      {formatRupiah(workOrder.totalHargaMaterial)}
                    </div>
                  </div>
                  <div>
                    <div className="text-blue-200">Total Realisasi</div>
                    <div className="text-lg font-bold font-mono-tabular text-blue-300 mt-0.5">
                      {formatRupiah(workOrder.totalRealisasi)}
                    </div>
                  </div>
                </div>
              )}
            </>
          ) : (
            <form onSubmit={handleSaveRealisasi} className="space-y-4">
              <div className="p-3 rounded-lg bg-blue-50 border border-blue-200 text-xs text-slate-700">
                Data input awal tetap tersimpan aman. Perubahan pada tab ini akan
                memperbarui catatan <strong>Realisasi Pekerjaan</strong>.
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Tanggal Realisasi
                  </label>
                  <input
                    type="date"
                    value={ddmmyyyyToIsoInput(tanggalRealisasi)}
                    onChange={(e) => {
                      const d = isoInputToDdmmyyyy(e.target.value);
                      if (d) setTanggalRealisasi(d);
                    }}
                    className="w-full h-11 px-3 rounded-lg border border-slate-300 text-sm font-mono-tabular"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Status Pekerjaan
                  </label>
                  <select
                    value={statusPekerjaan}
                    onChange={(e) =>
                      setStatusPekerjaan(e.target.value as WorkOrderStatus)
                    }
                    className="w-full h-11 px-3 rounded-lg border border-slate-300 text-sm bg-white"
                  >
                    <option value="Draft">Draft</option>
                    <option value="Dalam Proses">Dalam Proses</option>
                    <option value="Selesai">Selesai</option>
                  </select>
                </div>
              </div>

              {/* Pekerjaan Manual */}
              <div className="space-y-1.5">
                <label className="block text-xs font-bold text-[#0B1F3A]">
                  Pekerjaan (Input Manual)
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={manualPekNama}
                    onChange={(e) => setManualPekNama(e.target.value)}
                    placeholder="Ketik pekerjaan secara manual..."
                    className="flex-1 h-10 px-3 rounded-lg border border-slate-300 text-xs bg-white"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const nama = manualPekNama.trim();
                      if (!nama) return;
                      setPekLines((prev) => [
                        ...prev,
                        {
                          id: `MANUAL-${safeUuid()}`,
                          volume: 1,
                          isManual: true,
                          namaJenisPekerjaan: nama,
                          satuan: 'Pekerjaan',
                        },
                      ]);
                      setManualPekNama('');
                    }}
                    className="h-10 px-3 rounded-lg bg-[#1D4ED8] text-white text-xs font-semibold shrink-0"
                  >
                    + Tambah
                  </button>
                </div>
              </div>

              {/* Pekerjaan Realisasi (Pilih Jenis Pekerjaan dengan Pencarian Cepat) */}
              <div className="space-y-2">
                <label className="block text-xs font-bold text-[#0B1F3A]">
                  JASA Realisasi (Pilih Jenis Pekerjaan)
                </label>
                <div ref={jenisPekBoxRef} className="relative">
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-3.5 pointer-events-none" />
                    <input
                      type="text"
                      value={jenisPekQuery}
                      onFocus={() => setJenisPekOpen(true)}
                      onChange={(e) => {
                        setJenisPekQuery(e.target.value);
                        setJenisPekOpen(true);
                      }}
                      placeholder="-- Pilih Jenis Pekerjaan (ketik untuk mencari...) --"
                      className="w-full h-11 pl-9 pr-14 rounded-lg border border-slate-300 text-xs bg-white"
                    />
                    {jenisPekQuery && (
                      <button
                        type="button"
                        onClick={() => {
                          setJenisPekQuery('');
                          setJenisPekOpen(true);
                        }}
                        className="absolute right-8 top-2.5 w-6 h-6 flex items-center justify-center text-slate-400 hover:text-slate-700"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setJenisPekOpen((v) => !v)}
                      className="absolute right-2 top-2.5 w-6 h-6 flex items-center justify-center text-slate-400 hover:text-slate-700"
                    >
                      <ChevronDown
                        className={`w-4 h-4 transition-transform ${
                          jenisPekOpen ? 'rotate-180' : ''
                        }`}
                      />
                    </button>
                  </div>
                  {jenisPekOpen && (
                    <div className="absolute z-20 left-0 right-0 mt-1 bg-white border border-slate-300 rounded-lg shadow-xl max-h-52 overflow-y-auto divide-y divide-slate-100">
                      {searchedPekMaster.length === 0 ? (
                        <div className="px-3 py-2.5 text-xs text-slate-500">
                          Tidak ada jenis pekerjaan yang cocok.
                        </div>
                      ) : (
                        searchedPekMaster.map((p) => {
                          const added = pekLines.some(
                            (x) => !x.isManual && x.id === p.idPekerjaan
                          );
                          return (
                            <button
                              key={p.idPekerjaan}
                              type="button"
                              disabled={added}
                              onClick={() => {
                                setPekLines((prev) => [
                                  ...prev,
                                  { id: p.idPekerjaan, volume: 1 },
                                ]);
                                setJenisPekQuery('');
                                setJenisPekOpen(false);
                              }}
                              className="w-full text-left px-3 py-2 flex items-center justify-between gap-2 text-xs hover:bg-blue-50 disabled:bg-slate-50 disabled:opacity-70"
                            >
                              <div className="min-w-0">
                                <div className="font-semibold text-slate-900 truncate">
                                  {p.namaJenisPekerjaan}
                                </div>
                                <div className="text-[11px] text-slate-500 font-mono-tabular">
                                  {p.idPekerjaan} · {p.satuan}
                                </div>
                              </div>
                              <span
                                className={`text-[11px] font-semibold px-2 py-0.5 rounded shrink-0 ${
                                  added
                                    ? 'bg-emerald-100 text-emerald-700'
                                    : 'bg-[#0B1F3A] text-white'
                                }`}
                              >
                                {added ? 'Dipilih' : 'Pilih'}
                              </span>
                            </button>
                          );
                        })
                      )}
                    </div>
                  )}
                </div>

                {pekLines.map((line) => {
                  const m = line.isManual
                    ? null
                    : masters.jenisPekerjaan.find((x) => x.idPekerjaan === line.id);
                  if (!line.isManual && !m) return null;
                  const labelName = line.isManual
                    ? line.namaJenisPekerjaan || '-'
                    : m!.namaJenisPekerjaan;
                  const labelSatuan = line.isManual
                    ? line.satuan || 'Pekerjaan'
                    : m!.satuan;
                  return (
                    <div
                      key={line.id}
                      className="flex items-center justify-between gap-2 p-2.5 border border-slate-200 rounded-lg bg-slate-50 text-xs"
                    >
                      <span className="font-medium text-slate-900 truncate flex-1">
                        {labelName}
                        {line.isManual && (
                          <span className="ml-1.5 text-[10px] text-blue-700 font-semibold">
                            (Manual)
                          </span>
                        )}
                      </span>
                      <input
                        type="number"
                        min={0.1}
                        step="any"
                        value={line.volume}
                        onChange={(e) =>
                          setPekLines((prev) =>
                            prev.map((x) =>
                              x.id === line.id
                                ? { ...x, volume: Math.max(0, Number(e.target.value)) }
                                : x
                            )
                          )
                        }
                        className="w-20 h-9 px-2 rounded border border-slate-300 text-right font-mono-tabular bg-white"
                      />
                      <span className="text-slate-500 w-14 truncate">{labelSatuan}</span>
                      <button
                        type="button"
                        onClick={() =>
                          setPekLines((prev) => prev.filter((x) => x.id !== line.id))
                        }
                        className="p-2 text-red-600 hover:bg-red-50 rounded"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  );
                })}
              </div>

              {/* Material Realisasi */}
              <div className="space-y-2">
                <label className="block text-xs font-bold text-[#0B1F3A]">
                  Material Realisasi
                </label>
                <div ref={materialBoxRef} className="relative">
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-3.5 pointer-events-none" />
                    <input
                      type="text"
                      value={materialQuery}
                      onFocus={() => setMaterialOpen(true)}
                      onChange={(e) => {
                        setMaterialQuery(e.target.value);
                        setMaterialOpen(true);
                      }}
                      placeholder="-- Pilih Material (ketik untuk mencari...) --"
                      className="w-full h-11 pl-9 pr-14 rounded-lg border border-slate-300 text-xs bg-white"
                    />
                    {materialQuery && (
                      <button
                        type="button"
                        onClick={() => {
                          setMaterialQuery('');
                          setMaterialOpen(true);
                        }}
                        className="absolute right-8 top-2.5 w-6 h-6 flex items-center justify-center text-slate-400 hover:text-slate-700"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setMaterialOpen((v) => !v)}
                      className="absolute right-2 top-2.5 w-6 h-6 flex items-center justify-center text-slate-400 hover:text-slate-700"
                    >
                      <ChevronDown
                        className={`w-4 h-4 transition-transform ${
                          materialOpen ? 'rotate-180' : ''
                        }`}
                      />
                    </button>
                  </div>
                  {materialOpen && (
                    <div className="absolute z-20 left-0 right-0 mt-1 bg-white border border-slate-300 rounded-lg shadow-xl max-h-52 overflow-y-auto divide-y divide-slate-100">
                      {!materialQuery.trim() &&
                      pekLines.some((p) => !p.isManual) &&
                      filteredMatMaster.length === 0 ? (
                        <div className="px-3 py-2.5 text-xs text-slate-500">
                          Tidak ada material bawaan untuk JASA yang dipilih. Ketik kata
                          kunci untuk mencari dari seluruh daftar material.
                        </div>
                      ) : searchedMatMaster.length === 0 ? (
                        <div className="px-3 py-2.5 text-xs text-slate-500">
                          Tidak ada material yang cocok.
                        </div>
                      ) : (
                        searchedMatMaster.map((m) => {
                          const added = matLines.some((x) => x.id === m.idMaterial);
                          return (
                            <button
                              key={m.idMaterial}
                              type="button"
                              disabled={added}
                              onClick={() => {
                                setMatLines((prev) => [
                                  ...prev,
                                  { id: m.idMaterial, volume: 1 },
                                ]);
                                setMaterialQuery('');
                                setMaterialOpen(false);
                              }}
                              className="w-full text-left px-3 py-2 flex items-center justify-between gap-2 text-xs hover:bg-blue-50 disabled:bg-slate-50 disabled:opacity-70"
                            >
                              <div className="min-w-0">
                                <div className="font-semibold text-slate-900 truncate">
                                  {m.namaMaterial}
                                </div>
                                <div className="text-[11px] text-slate-500 font-mono-tabular">
                                  {m.idMaterial} · {m.satuan}
                                </div>
                              </div>
                              <span
                                className={`text-[11px] font-semibold px-2 py-0.5 rounded shrink-0 ${
                                  added
                                    ? 'bg-emerald-100 text-emerald-700'
                                    : 'bg-[#0B1F3A] text-white'
                                }`}
                              >
                                {added ? 'Dipilih' : 'Pilih'}
                              </span>
                            </button>
                          );
                        })
                      )}
                    </div>
                  )}
                </div>
                {matLines.map((line) => {
                  const m = masters.material.find((x) => x.idMaterial === line.id);
                  if (!m) return null;
                  return (
                    <div
                      key={line.id}
                      className="flex items-center justify-between gap-2 p-2.5 border border-slate-200 rounded-lg bg-slate-50 text-xs"
                    >
                      <span className="font-medium text-slate-900 truncate flex-1">
                        {m.namaMaterial}
                      </span>
                      <input
                        type="number"
                        min={0.1}
                        step="any"
                        value={line.volume}
                        onChange={(e) =>
                          setMatLines((prev) =>
                            prev.map((x) =>
                              x.id === line.id
                                ? { ...x, volume: Math.max(0, Number(e.target.value)) }
                                : x
                            )
                          )
                        }
                        className="w-20 h-9 px-2 rounded border border-slate-300 text-right font-mono-tabular bg-white"
                      />
                      <span className="text-slate-500 w-12 truncate">{m.satuan}</span>
                      <button
                        type="button"
                        onClick={() =>
                          setMatLines((prev) => prev.filter((x) => x.id !== line.id))
                        }
                        className="p-2 text-red-600 hover:bg-red-50 rounded"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  );
                })}
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Keterangan Realisasi
                </label>
                <textarea
                  rows={3}
                  value={keteranganRealisasi}
                  onChange={(e) => setKeteranganRealisasi(e.target.value)}
                  className="w-full p-3 rounded-lg border border-slate-300 text-sm"
                  placeholder="Catatan hasil realisasi pekerjaan..."
                />
              </div>

              {saveError && (
                <div className="flex items-start gap-2.5 p-3 rounded-lg bg-red-50 border border-red-200 text-red-800 text-xs">
                  <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                  <div className="flex-1 leading-relaxed font-medium">{saveError}</div>
                  <button
                    type="button"
                    onClick={() => setSaveError(null)}
                    className="text-red-500 hover:text-red-700 p-0.5"
                    aria-label="Tutup pesan error"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              )}

              <div className="flex justify-end gap-2.5 pt-2 border-t border-slate-200">
                <button
                  type="button"
                  onClick={onClose}
                  className="h-11 px-4 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-sm font-medium"
                >
                  Tutup
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="h-11 px-5 rounded-lg bg-[#1D4ED8] hover:bg-blue-800 text-white text-sm font-semibold inline-flex items-center gap-2 disabled:opacity-60"
                >
                  <Save className="w-4 h-4" />
                  {saving ? 'Menyimpan Realisasi...' : 'Simpan Realisasi'}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}

function ItemsSection({
  title,
  items,
  showPrices,
}: {
  title: string;
  items: Array<{
    name: string;
    vol: string;
    harga: number;
    subtotal: number;
  }>;
  showPrices: boolean;
}) {
  return (
    <div className="border border-slate-200 rounded-xl overflow-hidden">
      <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 text-xs font-bold text-[#0B1F3A]">
        {title}
      </div>
      {items.length === 0 ? (
        <div className="p-3 text-xs text-slate-400">Tidak ada item.</div>
      ) : (
        <div className="divide-y divide-slate-100">
          {items.map((it, idx) => (
            <div
              key={`${it.name}-${idx}`}
              className="px-4 py-2.5 flex items-center justify-between gap-3 text-xs"
            >
              <div className="min-w-0">
                <div className="font-medium text-slate-900">{it.name}</div>
                {showPrices && (
                  <div className="text-slate-500 font-mono-tabular">
                    {it.vol} × {formatRupiah(it.harga)}
                  </div>
                )}
              </div>
              <div className="text-right font-mono-tabular shrink-0">
                {showPrices ? (
                  <span className="font-semibold text-slate-900">
                    {formatRupiah(it.subtotal)}
                  </span>
                ) : (
                  <span className="font-semibold text-slate-700">{it.vol}</span>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
