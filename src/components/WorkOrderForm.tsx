import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ChevronDown,
  Plus,
  RotateCcw,
  Save,
  Search,
  Send,
  Trash2,
  X,
} from 'lucide-react';
import { apiFetch } from '../lib/api.ts';
import {
  ddmmyyyyToIsoInput,
  formatRupiah,
  getIndonesianDayName,
  isoInputToDdmmyyyy,
  todayDdmmyyyy,
} from '../lib/format.ts';
import type {
  AuthUser,
  JenisPekerjaanKategori,
  MasterJenisPekerjaan,
  MasterMaterial,
  MasterPenyulang,
  MasterTim,
  MasterUlp,
  WorkOrderStatus,
} from '../types/sipeka.ts';

interface SelectedLineItem {
  id: string;
  volume: number;
}

function parseMaterialJobIds(raw?: string): string[] {
  return String(raw || '')
    .split(/[,;|]+/)
    .map((s) => s.trim().toUpperCase())
    .filter(Boolean);
}

function safeUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function WorkOrderForm({
  user,
  masters,
  onSaved,
  onNotify,
}: {
  user: AuthUser;
  masters: {
    tim: MasterTim[];
    ulp: MasterUlp[];
    penyulang: MasterPenyulang[];
    jenisPekerjaan: MasterJenisPekerjaan[];
    material: MasterMaterial[];
  };
  onSaved: () => Promise<void> | void;
  onNotify: (type: 'success' | 'error', msg: string) => void;
}) {
  const initialDate = todayDdmmyyyy();

  const [idTim, setIdTim] = useState(
    user.role === 'Users' ? user.idTim : masters.tim[0]?.idTim || 'TIM-01'
  );
  const [tanggal, setTanggal] = useState(initialDate);
  const [hari, setHari] = useState(getIndonesianDayName(initialDate));
  const [nomorWo, setNomorWo] = useState('');
  const [judulWorkOrder, setJudulWorkOrder] = useState('');
  const [idUlp, setIdUlp] = useState('');
  const [idPenyulang, setIdPenyulang] = useState('');
  const [lokasi, setLokasi] = useState('');
  const [pekerjaanManual, setPekerjaanManual] = useState('');
  const [manualPekerjaanList, setManualPekerjaanList] = useState<
    Array<{ id: string; nama: string; volume: number }>
  >([]);
  const [jenisPekerjaan, setJenisPekerjaan] =
    useState<JenisPekerjaanKategori>('Korektif');
  const [statusInput, setStatusInput] = useState<'Dalam Proses' | 'Selesai'>(
    'Dalam Proses'
  );
  const [keterangan, setKeterangan] = useState('');

  const [selectedPekerjaan, setSelectedPekerjaan] = useState<SelectedLineItem[]>([]);
  const [selectedMaterial, setSelectedMaterial] = useState<SelectedLineItem[]>([]);

  // Pencarian cepat untuk inputan PILIH JENIS PEKERJAAN & PILIH MATERIAL
  const [jenisPekQuery, setJenisPekQuery] = useState('');
  const [jenisPekOpen, setJenisPekOpen] = useState(false);
  const jenisPekBoxRef = useRef<HTMLDivElement>(null);

  const [materialQuery, setMaterialQuery] = useState('');
  const [materialOpen, setMaterialOpen] = useState(false);
  const materialBoxRef = useRef<HTMLDivElement>(null);

  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [requestId, setRequestId] = useState(() => safeUuid());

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

  const activeTimList = useMemo(
    () => masters.tim.filter((t) => t.statusAktif === 'Aktif'),
    [masters.tim]
  );
  const activeUlpList = useMemo(
    () => masters.ulp.filter((u) => u.statusAktif === 'Aktif'),
    [masters.ulp]
  );

  const selectedUlpObj = useMemo(
    () => activeUlpList.find((u) => u.idUlp === idUlp) || null,
    [activeUlpList, idUlp]
  );

  const filteredPenyulangList = useMemo(() => {
    if (!idUlp) return [];
    const targetId = idUlp.trim().toLowerCase();
    const targetName = (selectedUlpObj?.namaUlp || '').trim().toLowerCase();
    return masters.penyulang.filter((p) => {
      if (p.statusAktif !== 'Aktif') return false;
      const pUlpId = String(p.idUlp || '').trim().toLowerCase();
      const pUlpName = String(p.namaUlp || '').trim().toLowerCase();
      return (
        pUlpId === targetId ||
        (targetName !== '' && pUlpName === targetName)
      );
    });
  }, [masters.penyulang, idUlp, selectedUlpObj]);

  const activePekerjaanList = useMemo(
    () => masters.jenisPekerjaan.filter((p) => p.statusAktif === 'Aktif'),
    [masters.jenisPekerjaan]
  );
  const activeMaterialList = useMemo(
    () => masters.material.filter((m) => m.statusAktif === 'Aktif'),
    [masters.material]
  );

  const matchingJenisPekerjaan = useMemo(() => {
    const q = jenisPekQuery.trim().toLowerCase();
    if (!q) return activePekerjaanList;
    return activePekerjaanList.filter((p) =>
      `${p.idPekerjaan} ${p.namaJenisPekerjaan} ${p.satuan} ${p.keterangan}`
        .toLowerCase()
        .includes(q)
    );
  }, [activePekerjaanList, jenisPekQuery]);

  const filteredMaterialList = useMemo(() => {
    if (selectedPekerjaan.length === 0) return [];
    const selectedJobIds = new Set(
      selectedPekerjaan.map((p) => p.id.trim().toUpperCase())
    );
    return activeMaterialList.filter((m) =>
      parseMaterialJobIds(m.idPekerjaan).some((jid) => selectedJobIds.has(jid))
    );
  }, [activeMaterialList, selectedPekerjaan]);

  const matchingMaterials = useMemo(() => {
    const q = materialQuery.trim().toLowerCase();
    if (q) {
      return activeMaterialList.filter((m) =>
        `${m.idMaterial} ${m.namaMaterial} ${m.satuan}`
          .toLowerCase()
          .includes(q)
      );
    }
    if (selectedPekerjaan.length > 0) {
      return filteredMaterialList;
    }
    return activeMaterialList;
  }, [activeMaterialList, filteredMaterialList, selectedPekerjaan.length, materialQuery]);

  const handleDateChange = (isoVal: string) => {
    const ddmm = isoInputToDdmmyyyy(isoVal);
    if (ddmm) {
      setTanggal(ddmm);
      setHari(getIndonesianDayName(ddmm));
    }
  };

  const handleUlpChange = (nextUlpId: string) => {
    setIdUlp(nextUlpId);
    setIdPenyulang('');
  };

  const addPekerjaanLine = (id: string) => {
    if (!id) return;
    if (selectedPekerjaan.some((p) => p.id === id)) {
      onNotify('error', 'Jenis pekerjaan tersebut sudah ada di daftar.');
      return;
    }
    setSelectedPekerjaan((prev) => [...prev, { id, volume: 1 }]);
    setJenisPekQuery('');
    setJenisPekOpen(false);
  };

  const addManualPekerjaan = () => {
    const nama = pekerjaanManual.trim();
    if (!nama) return;
    setManualPekerjaanList((prev) => [
      ...prev,
      { id: safeUuid(), nama, volume: 1 },
    ]);
    setPekerjaanManual('');
  };

  const addMaterialLine = (id: string) => {
    if (!id) return;
    if (selectedMaterial.some((m) => m.id === id)) {
      onNotify('error', 'Material tersebut sudah ada di daftar.');
      return;
    }
    setSelectedMaterial((prev) => [...prev, { id, volume: 1 }]);
    setMaterialQuery('');
    setMaterialOpen(false);
  };

  const removePekerjaanLine = (idToRemove: string) => {
    setSelectedPekerjaan((prev) => prev.filter((x) => x.id !== idToRemove));
  };

  const handleReset = () => {
    const today = todayDdmmyyyy();
    setTanggal(today);
    setHari(getIndonesianDayName(today));
    setNomorWo('');
    setJudulWorkOrder('');
    setIdUlp('');
    setIdPenyulang('');
    setLokasi('');
    setPekerjaanManual('');
    setManualPekerjaanList([]);
    setJenisPekerjaan('Korektif');
    setStatusInput('Dalam Proses');
    setKeterangan('');
    setSelectedPekerjaan([]);
    setSelectedMaterial([]);
    setJenisPekQuery('');
    setJenisPekOpen(false);
    setMaterialQuery('');
    setMaterialOpen(false);
    setSubmitError(null);
    setRequestId(safeUuid());
  };

  const handleSubmit = async (status: WorkOrderStatus) => {
    if (submitting) return;
    setSubmitError(null);
    if (!judulWorkOrder.trim()) {
      const msg = 'Judul Work Order wajib diisi.';
      setSubmitError(msg);
      onNotify('error', msg);
      return;
    }
    if (!idUlp) {
      const msg = 'Silakan pilih ULP terlebih dahulu.';
      setSubmitError(msg);
      onNotify('error', msg);
      return;
    }
    if (!lokasi.trim()) {
      const msg = 'Lokasi pekerjaan wajib diisi.';
      setSubmitError(msg);
      onNotify('error', msg);
      return;
    }

    setSubmitting(true);
    try {
      const pekerjaanPayload: Array<{
        idPekerjaan: string;
        volume: number;
        isManual?: boolean;
        namaJenisPekerjaan?: string;
        satuan?: string;
      }> = selectedPekerjaan.map((p) => ({
        idPekerjaan: p.id,
        volume: p.volume,
      }));

      for (const mp of manualPekerjaanList) {
        if (mp.nama.trim() && mp.volume > 0) {
          pekerjaanPayload.push({
            idPekerjaan: 'MANUAL',
            isManual: true,
            namaJenisPekerjaan: mp.nama.trim(),
            satuan: 'Pekerjaan',
            volume: mp.volume,
          });
        }
      }

      if (pekerjaanManual.trim()) {
        pekerjaanPayload.push({
          idPekerjaan: 'MANUAL',
          isManual: true,
          namaJenisPekerjaan: pekerjaanManual.trim(),
          satuan: 'Pekerjaan',
          volume: 1,
        });
      }

      const fd = new FormData();
      fd.append('clientRequestId', requestId);
      fd.append('idTim', user.role === 'Users' ? user.idTim : idTim);
      fd.append('hari', hari);
      fd.append('tanggal', tanggal);
      fd.append('nomorWo', nomorWo.trim());
      fd.append('judulWorkOrder', judulWorkOrder.trim());
      fd.append('idUlp', idUlp);
      fd.append('idPenyulang', idPenyulang);
      fd.append('lokasi', lokasi.trim());
      fd.append('jenisPekerjaan', jenisPekerjaan);
      fd.append('keterangan', keterangan.trim());
      fd.append('status', status);
      fd.append('pekerjaan', JSON.stringify(pekerjaanPayload));
      fd.append(
        'material',
        JSON.stringify(
          selectedMaterial.map((m) => ({
            idMaterial: m.id,
            volume: m.volume,
          }))
        )
      );

      const resp = await apiFetch<{ nomorWo: string; message: string }>(
        '/api/work-orders',
        {
          method: 'POST',
          body: fd,
        }
      );

      onNotify('success', resp.message || `Work Order ${resp.nomorWo} tersimpan.`);
      handleReset();
      await onSaved();
    } catch (err) {
      const errMsg =
        err instanceof Error ? err.message : 'Gagal menyimpan Work Order.';
      setSubmitError(errMsg);
      onNotify('error', errMsg);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="max-w-4xl mx-auto space-y-5">
      <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-6 space-y-5">
        <div className="border-b border-slate-100 pb-3">
          <h2 className="text-lg font-bold text-[#0B1F3A]">
            Input Pekerjaan Lapangan (Work Order)
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Isi rincian pekerjaan dan pemakaian material lapangan.
          </p>
        </div>

        {/* Team, Tanggal, Hari */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              1. Team
            </label>
            {user.role === 'Users' ? (
              <input
                type="text"
                readOnly
                value={user.namaTim}
                className="w-full h-11 px-3.5 rounded-lg border border-slate-200 bg-slate-100 text-sm font-semibold text-slate-700 cursor-not-allowed"
              />
            ) : (
              <select
                value={idTim}
                onChange={(e) => setIdTim(e.target.value)}
                className="w-full h-11 px-3 rounded-lg border border-slate-300 text-sm bg-white"
              >
                {activeTimList.map((t) => (
                  <option key={t.idTim} value={t.idTim}>
                    {t.namaTim} ({t.username})
                  </option>
                ))}
              </select>
            )}
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              2. Tanggal (DD-MM-YYYY)
            </label>
            <input
              type="date"
              value={ddmmyyyyToIsoInput(tanggal)}
              onChange={(e) => handleDateChange(e.target.value)}
              className="w-full h-11 px-3 rounded-lg border border-slate-300 text-sm font-mono-tabular bg-white"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              3. Hari
            </label>
            <select
              value={hari}
              onChange={(e) => setHari(e.target.value)}
              className="w-full h-11 px-3 rounded-lg border border-slate-300 text-sm bg-white"
            >
              {['Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu', 'Minggu'].map(
                (h) => (
                  <option key={h} value={h}>
                    {h}
                  </option>
                )
              )}
            </select>
          </div>
        </div>

        {/* Nomor WO & Judul Work Order */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              4. Nomor Work Order
            </label>
            <input
              type="text"
              value={nomorWo}
              onChange={(e) => setNomorWo(e.target.value)}
              placeholder="Contoh: WO-20261205-001 (opsional)"
              className="w-full h-11 px-3.5 rounded-lg border border-slate-300 text-sm font-mono-tabular focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>

          <div className="sm:col-span-2">
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              5. Judul Work Order <span className="text-red-600">*</span>
            </label>
            <input
              type="text"
              required
              value={judulWorkOrder}
              onChange={(e) => setJudulWorkOrder(e.target.value)}
              placeholder="Contoh: Penggantian Isolator Tumpu & Travers TM Tiang GTT-14"
              className="w-full h-11 px-3.5 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>
        </div>

        {/* ULP & Feeder / Penyulang */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              6. ULP <span className="text-red-600">*</span>
            </label>
            <select
              value={idUlp}
              onChange={(e) => handleUlpChange(e.target.value)}
              className="w-full h-11 px-3 rounded-lg border border-slate-300 text-sm bg-white"
            >
              <option value="">-- Pilih ULP --</option>
              {activeUlpList.map((u) => (
                <option key={u.idUlp} value={u.idUlp}>
                  {u.namaUlp}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              7. Feeder / Penyulang
            </label>
            <select
              value={idPenyulang}
              disabled={!idUlp}
              onChange={(e) => setIdPenyulang(e.target.value)}
              className="w-full h-11 px-3 rounded-lg border border-slate-300 text-sm bg-white disabled:bg-slate-100 disabled:text-slate-500"
            >
              <option value="">
                {!idUlp
                  ? '-- Pilih ULP terlebih dahulu --'
                  : filteredPenyulangList.length === 0
                    ? '-- Tidak ada penyulang untuk ULP ini --'
                    : '-- Pilih Feeder / Penyulang --'}
              </option>
              {filteredPenyulangList.map((p) => (
                <option key={p.idPenyulang} value={p.idPenyulang}>
                  {p.namaPenyulang}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* 8. Lokasi */}
        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1.5">
            8. Lokasi (Alamat / Gardu / Nomor Tiang){' '}
            <span className="text-red-600">*</span>
          </label>
          <input
            type="text"
            required
            value={lokasi}
            onChange={(e) => setLokasi(e.target.value)}
            placeholder="Contoh: Jl. Soekarno Hatta, Gardu BKT-024, Tiang T.18"
            className="w-full h-11 px-3.5 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
          />
        </div>

        {/* 9. Pekerjaan (Input Manual - bisa lebih dari 1 pekerjaan) */}
        <div className="border-t border-slate-100 pt-4 space-y-3">
          <div>
            <label className="block text-xs font-bold text-[#0B1F3A]">
              9. Pekerjaan (Input Manual)
            </label>
            <span className="text-[11px] text-slate-500">
              Ketik nama pekerjaan lalu klik Tambah apabila pekerjaan lebih dari satu.
            </span>
          </div>

          <div className="flex gap-2">
            <input
              type="text"
              value={pekerjaanManual}
              onChange={(e) => setPekerjaanManual(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  addManualPekerjaan();
                }
              }}
              placeholder="Ketik pekerjaan secara manual..."
              className="flex-1 h-11 px-3.5 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600 min-w-0"
            />
            <button
              type="button"
              disabled={!pekerjaanManual.trim()}
              onClick={addManualPekerjaan}
              className="h-11 px-4 rounded-lg bg-[#0B1F3A] hover:bg-[#102A43] text-white text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 disabled:opacity-50"
            >
              <Plus className="w-4 h-4" />
              Tambah
            </button>
          </div>

          {manualPekerjaanList.length > 0 && (
            <div className="divide-y divide-slate-200 border border-slate-200 rounded-lg bg-slate-50">
              {manualPekerjaanList.map((item, idx) => (
                <div
                  key={item.id}
                  className="p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                >
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-slate-900">
                      {idx + 1}. {item.nama}
                    </div>
                    <div className="text-xs text-slate-500">
                      Pekerjaan Manual
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <label className="text-xs text-slate-600">Vol:</label>
                    <input
                      type="number"
                      min={0.1}
                      step="any"
                      value={item.volume}
                      onChange={(e) => {
                        const val = Math.max(0, Number(e.target.value));
                        setManualPekerjaanList((prev) =>
                          prev.map((x) =>
                            x.id === item.id ? { ...x, volume: val } : x
                          )
                        );
                      }}
                      className="w-20 h-10 px-2.5 rounded-lg border border-slate-300 text-sm font-mono-tabular bg-white text-right"
                    />
                    <span className="text-xs text-slate-600 w-16 truncate">
                      Pekerjaan
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setManualPekerjaanList((prev) =>
                          prev.filter((x) => x.id !== item.id)
                        )
                      }
                      className="w-10 h-10 flex items-center justify-center rounded-lg text-red-600 hover:bg-red-50"
                      aria-label="Hapus pekerjaan manual"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* 10. JASA (Pilih Jenis Pekerjaan dengan Pencarian Cepat) */}
        <div className="border-t border-slate-100 pt-4 space-y-3">
          <div>
            <label className="block text-xs font-bold text-[#0B1F3A]">
              10. JASA
            </label>
            <span className="text-[11px] text-slate-500">
              Pilih Jenis Pekerjaan — ketik pada kolom untuk memunculkan daftar yang sesuai.
            </span>
          </div>

          <div ref={jenisPekBoxRef} className="relative">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-3.5 pointer-events-none" />
              <input
                type="text"
                value={jenisPekQuery}
                onFocus={() => setJenisPekOpen(true)}
                onChange={(e) => {
                  setJenisPekQuery(e.target.value);
                  setJenisPekOpen(true);
                }}
                placeholder="-- Pilih Jenis Pekerjaan (ketik untuk mencari...) --"
                className="w-full h-11 pl-10 pr-16 rounded-lg border border-slate-300 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
              {jenisPekQuery ? (
                <button
                  type="button"
                  onClick={() => {
                    setJenisPekQuery('');
                    setJenisPekOpen(true);
                  }}
                  className="absolute right-8 top-2.5 w-6 h-6 rounded flex items-center justify-center text-slate-400 hover:text-slate-700"
                  aria-label="Hapus ketikan jenis pekerjaan"
                >
                  <X className="w-4 h-4" />
                </button>
              ) : null}
              <button
                type="button"
                onClick={() => setJenisPekOpen((v) => !v)}
                className="absolute right-2 top-2.5 w-6 h-6 rounded flex items-center justify-center text-slate-400 hover:text-slate-700"
                aria-label="Tampilkan daftar jenis pekerjaan"
              >
                <ChevronDown
                  className={`w-4 h-4 transition-transform ${
                    jenisPekOpen ? 'rotate-180' : ''
                  }`}
                />
              </button>
            </div>

            {jenisPekOpen && (
              <div className="absolute z-20 left-0 right-0 mt-1 bg-white border border-slate-300 rounded-lg shadow-xl max-h-60 overflow-y-auto divide-y divide-slate-100">
                {matchingJenisPekerjaan.length === 0 ? (
                  <div className="px-3.5 py-3 text-xs text-slate-500">
                    Tidak ada jenis pekerjaan yang cocok dengan &quot;{jenisPekQuery}&quot;.
                  </div>
                ) : (
                  matchingJenisPekerjaan.map((p) => {
                    const alreadyAdded = selectedPekerjaan.some(
                      (x) => x.id === p.idPekerjaan
                    );
                    return (
                      <button
                        key={p.idPekerjaan}
                        type="button"
                        disabled={alreadyAdded}
                        onClick={() => addPekerjaanLine(p.idPekerjaan)}
                        className="w-full text-left px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs hover:bg-blue-50 disabled:bg-slate-50 disabled:opacity-70"
                      >
                        <div className="min-w-0">
                          <div className="font-semibold text-slate-900 truncate">
                            {p.namaJenisPekerjaan}
                          </div>
                          <div className="text-[11px] text-slate-500 font-mono-tabular">
                            {p.idPekerjaan} · Satuan: {p.satuan}
                          </div>
                        </div>
                        <span
                          className={`text-[11px] font-semibold shrink-0 px-2 py-0.5 rounded ${
                            alreadyAdded
                              ? 'bg-emerald-100 text-emerald-700'
                              : 'bg-[#0B1F3A] text-white'
                          }`}
                        >
                          {alreadyAdded ? 'Dipilih' : 'Pilih'}
                        </span>
                      </button>
                    );
                  })
                )}
              </div>
            )}
          </div>

          {selectedPekerjaan.length > 0 && (
            <div className="divide-y divide-slate-200 border border-slate-200 rounded-lg bg-slate-50">
              {selectedPekerjaan.map((item) => {
                const master = masters.jenisPekerjaan.find(
                  (m) => m.idPekerjaan === item.id
                );
                if (!master) return null;
                return (
                  <div
                    key={item.id}
                    className="p-3 flex items-center justify-between gap-2.5"
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-slate-900">
                        {master.namaJenisPekerjaan}
                      </div>
                      <div className="text-xs text-slate-500 font-mono-tabular">
                        Kode: {master.idPekerjaan} · Satuan: {master.satuan}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => removePekerjaanLine(item.id)}
                      className="w-10 h-10 flex items-center justify-center rounded-lg text-red-600 hover:bg-red-50 shrink-0"
                      aria-label="Hapus jasa"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* 11. Material Terpakai */}
        <div className="border-t border-slate-100 pt-4 space-y-3">
          <div>
            <label className="block text-xs font-bold text-[#0B1F3A]">
              11. Material Terpakai
            </label>
            <span className="text-[11px] text-slate-500">
              Jika kosong, daftar mengikuti JASA yang dipilih. Saat mengetik pencarian cepat, pencarian mencakup seluruh material aktif.
            </span>
          </div>

          <div ref={materialBoxRef} className="relative">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-3.5 pointer-events-none" />
              <input
                type="text"
                value={materialQuery}
                onFocus={() => setMaterialOpen(true)}
                onChange={(e) => {
                  setMaterialQuery(e.target.value);
                  setMaterialOpen(true);
                }}
                placeholder="-- Pilih Material (ketik untuk mencari...) --"
                className="w-full h-11 pl-10 pr-16 rounded-lg border border-slate-300 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
              {materialQuery ? (
                <button
                  type="button"
                  onClick={() => {
                    setMaterialQuery('');
                    setMaterialOpen(true);
                  }}
                  className="absolute right-8 top-2.5 w-6 h-6 rounded flex items-center justify-center text-slate-400 hover:text-slate-700"
                  aria-label="Hapus ketikan material"
                >
                  <X className="w-4 h-4" />
                </button>
              ) : null}
              <button
                type="button"
                onClick={() => setMaterialOpen((v) => !v)}
                className="absolute right-2 top-2.5 w-6 h-6 rounded flex items-center justify-center text-slate-400 hover:text-slate-700"
                aria-label="Tampilkan daftar material"
              >
                <ChevronDown
                  className={`w-4 h-4 transition-transform ${
                    materialOpen ? 'rotate-180' : ''
                  }`}
                />
              </button>
            </div>

            {materialOpen && (
              <div className="absolute z-20 left-0 right-0 mt-1 bg-white border border-slate-300 rounded-lg shadow-xl max-h-60 overflow-y-auto divide-y divide-slate-100">
                {!materialQuery.trim() &&
                selectedPekerjaan.length > 0 &&
                filteredMaterialList.length === 0 ? (
                  <div className="px-3.5 py-3 text-xs text-slate-500">
                    Tidak ada material bawaan untuk JASA yang dipilih. Ketik kata
                    kunci untuk mencari dari seluruh daftar material.
                  </div>
                ) : matchingMaterials.length === 0 ? (
                  <div className="px-3.5 py-3 text-xs text-slate-500">
                    Tidak ada material yang cocok dengan &quot;{materialQuery}&quot;.
                  </div>
                ) : (
                  matchingMaterials.map((m) => {
                    const alreadyAdded = selectedMaterial.some(
                      (x) => x.id === m.idMaterial
                    );
                    return (
                      <button
                        key={m.idMaterial}
                        type="button"
                        disabled={alreadyAdded}
                        onClick={() => addMaterialLine(m.idMaterial)}
                        className="w-full text-left px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs hover:bg-blue-50 disabled:bg-slate-50 disabled:opacity-70"
                      >
                        <div className="min-w-0">
                          <div className="font-semibold text-slate-900 truncate">
                            {m.namaMaterial}
                          </div>
                          <div className="text-[11px] text-slate-500 font-mono-tabular">
                            {m.idMaterial} · Satuan: {m.satuan} ·{' '}
                            {formatRupiah(m.hargaSatuan)}
                          </div>
                        </div>
                        <span
                          className={`text-[11px] font-semibold shrink-0 px-2 py-0.5 rounded ${
                            alreadyAdded
                              ? 'bg-emerald-100 text-emerald-700'
                              : 'bg-[#0B1F3A] text-white'
                          }`}
                        >
                          {alreadyAdded ? 'Dipilih' : 'Pilih'}
                        </span>
                      </button>
                    );
                  })
                )}
              </div>
            )}
          </div>

          {selectedMaterial.length > 0 && (
            <div className="divide-y divide-slate-200 border border-slate-200 rounded-lg bg-slate-50">
              {selectedMaterial.map((item) => {
                const master = masters.material.find((m) => m.idMaterial === item.id);
                if (!master) return null;
                return (
                  <div
                    key={item.id}
                    className="p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-slate-900">
                        {master.namaMaterial}
                      </div>
                      <div className="text-xs text-slate-500 font-mono-tabular">
                        Harga Master: {formatRupiah(master.hargaSatuan)} / {master.satuan}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <label className="text-xs text-slate-600">Vol:</label>
                      <input
                        type="number"
                        min={0.1}
                        step="any"
                        value={item.volume}
                        onChange={(e) => {
                          const val = Math.max(0, Number(e.target.value));
                          setSelectedMaterial((prev) =>
                            prev.map((x) =>
                              x.id === item.id ? { ...x, volume: val } : x
                            )
                          );
                        }}
                        className="w-20 h-10 px-2.5 rounded-lg border border-slate-300 text-sm font-mono-tabular bg-white text-right"
                      />
                      <span className="text-xs text-slate-600 w-14 truncate">
                        {master.satuan}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setSelectedMaterial((prev) =>
                            prev.filter((x) => x.id !== item.id)
                          )
                        }
                        className="w-10 h-10 flex items-center justify-center rounded-lg text-red-600 hover:bg-red-50"
                        aria-label="Hapus material"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* 12. Jenis Pekerjaan & 13. STATUS */}
        <div className="border-t border-slate-100 pt-4 grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              12. Jenis Pekerjaan
            </label>
            <select
              value={jenisPekerjaan}
              onChange={(e) =>
                setJenisPekerjaan(e.target.value as JenisPekerjaanKategori)
              }
              className="w-full h-11 px-3 rounded-lg border border-slate-300 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
            >
              <option value="Korektif">Korektif</option>
              <option value="Preventive">Preventive</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              13. STATUS
            </label>
            <select
              value={statusInput}
              onChange={(e) =>
                setStatusInput(e.target.value as 'Dalam Proses' | 'Selesai')
              }
              className="w-full h-11 px-3 rounded-lg border border-slate-300 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
            >
              <option value="Dalam Proses">Dalam Proses</option>
              <option value="Selesai">Selesai</option>
            </select>
          </div>
        </div>

        {/* 14. Keterangan */}
        <div className="border-t border-slate-100 pt-4">
          <label className="block text-xs font-semibold text-slate-700 mb-1.5">
            14. Keterangan Tambahan
          </label>
          <textarea
            rows={3}
            value={keterangan}
            onChange={(e) => setKeterangan(e.target.value)}
            placeholder="Catatan kondisi lapangan, kendala cuaca, atau keterangan tambahan..."
            className="w-full p-3 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
          />
        </div>

        {submitError && (
          <div className="flex items-start gap-2.5 p-3.5 rounded-lg bg-red-50 border border-red-200 text-red-800 text-xs">
            <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
            <div className="flex-1 leading-relaxed font-medium">{submitError}</div>
            <button
              type="button"
              onClick={() => setSubmitError(null)}
              className="text-red-500 hover:text-red-700 p-0.5"
              aria-label="Tutup pesan error"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Action Buttons */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-end gap-3 pt-2 border-t border-slate-100">
          <button
            type="button"
            disabled={submitting}
            onClick={handleReset}
            className="h-12 px-5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-sm font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-60"
          >
            <RotateCcw className="w-4 h-4" />
            Reset
          </button>
          <button
            type="button"
            disabled={submitting}
            onClick={() => handleSubmit('Draft')}
            className="h-12 px-5 rounded-lg border border-blue-700 text-blue-700 hover:bg-blue-50 text-sm font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-60"
          >
            <Save className="w-4 h-4" />
            {submitting ? 'Menyimpan...' : 'Simpan Draft'}
          </button>
          <button
            type="button"
            disabled={submitting}
            onClick={() => handleSubmit(statusInput)}
            className="h-12 px-6 rounded-lg bg-[#1D4ED8] hover:bg-blue-800 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-60"
          >
            <Send className="w-4 h-4" />
            {submitting ? 'Menyimpan...' : 'Simpan Pekerjaan'}
          </button>
        </div>
      </div>
    </div>
  );
}
