import React, { useMemo, useState } from 'react';
import { Edit2, Plus, Search, Trash2, X } from 'lucide-react';
import { apiFetch } from '../lib/api.ts';
import { formatRupiah } from '../lib/format.ts';
import type {
  MasterJenisPekerjaan,
  MasterMaterial,
  MasterPenyulang,
  MasterTim,
  MasterUlp,
} from '../types/sipeka.ts';
import { ConfirmModal } from './CommonUI.tsx';

type MasterTab = 'tim' | 'ulp' | 'penyulang' | 'pekerjaan' | 'material';

export function MasterDataView({
  masters,
  onReload,
  onNotify,
}: {
  masters: {
    tim: MasterTim[];
    ulp: MasterUlp[];
    penyulang: MasterPenyulang[];
    jenisPekerjaan: MasterJenisPekerjaan[];
    material: MasterMaterial[];
  };
  onReload: () => Promise<void>;
  onNotify: (type: 'success' | 'error', msg: string) => void;
}) {
  const [activeTab, setActiveTab] = useState<MasterTab>('tim');
  const [search, setSearch] = useState('');

  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formState, setFormState] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<{
    id: string;
    label: string;
  } | null>(null);
  const [deleting, setDeleting] = useState(false);

  const tabs: Array<{ key: MasterTab; label: string }> = [
    { key: 'tim', label: 'Master Tim' },
    { key: 'ulp', label: 'Master ULP' },
    { key: 'penyulang', label: 'Master Penyulang' },
    { key: 'pekerjaan', label: 'Jenis Pekerjaan' },
    { key: 'material', label: 'Master Material' },
  ];

  const openAdd = () => {
    setEditingId(null);
    if (activeTab === 'tim') {
      setFormState({ namaTim: '', username: '', statusAktif: 'Aktif' });
    } else if (activeTab === 'ulp') {
      setFormState({ namaUlp: '', keterangan: '', statusAktif: 'Aktif' });
    } else if (activeTab === 'penyulang') {
      setFormState({
        namaPenyulang: '',
        idUlp: masters.ulp[0]?.idUlp || '',
        keterangan: '',
        statusAktif: 'Aktif',
      });
    } else if (activeTab === 'pekerjaan') {
      setFormState({
        namaJenisPekerjaan: '',
        satuan: 'Set',
        hargaSatuan: '0',
        keterangan: '',
        statusAktif: 'Aktif',
      });
    } else {
      setFormState({
        idPekerjaan: masters.jenisPekerjaan[0]?.idPekerjaan || '',
        namaMaterial: '',
        satuan: 'Buah',
        hargaSatuan: '0',
        keterangan: '',
        statusAktif: 'Aktif',
      });
    }
    setModalOpen(true);
  };

  const openEdit = (row: Record<string, unknown>, id: string) => {
    setEditingId(id);
    const next: Record<string, string> = {};
    for (const [k, v] of Object.entries(row)) {
      next[k] = String(v ?? '');
    }
    setFormState(next);
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        ...formState,
        hargaSatuan: formState.hargaSatuan
          ? Number(formState.hargaSatuan)
          : undefined,
      };
      if (editingId) {
        await apiFetch(`/api/masters/${activeTab}/${encodeURIComponent(editingId)}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        onNotify('success', 'Data master berhasil diperbarui.');
      } else {
        await apiFetch(`/api/masters/${activeTab}`, {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        onNotify('success', 'Data master baru berhasil ditambahkan.');
      }
      setModalOpen(false);
      await onReload();
    } catch (err) {
      onNotify(
        'error',
        err instanceof Error ? err.message : 'Gagal menyimpan data master.'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const res = await apiFetch<{ deactivated: boolean; message: string }>(
        `/api/masters/${activeTab}/${encodeURIComponent(deleteTarget.id)}`,
        { method: 'DELETE' }
      );
      onNotify('success', res.message);
      setDeleteTarget(null);
      await onReload();
    } catch (err) {
      onNotify(
        'error',
        err instanceof Error ? err.message : 'Gagal menghapus data master.'
      );
    } finally {
      setDeleting(false);
    }
  };

  const q = search.trim().toLowerCase();

  const rowsToRender = useMemo(() => {
    if (activeTab === 'tim') {
      return masters.tim.filter(
        (t) =>
          !q ||
          `${t.idTim} ${t.namaTim} ${t.username}`.toLowerCase().includes(q)
      );
    }
    if (activeTab === 'ulp') {
      return masters.ulp.filter(
        (u) =>
          !q || `${u.idUlp} ${u.namaUlp} ${u.keterangan}`.toLowerCase().includes(q)
      );
    }
    if (activeTab === 'penyulang') {
      return masters.penyulang.filter(
        (p) =>
          !q ||
          `${p.idPenyulang} ${p.namaPenyulang} ${p.namaUlp}`
            .toLowerCase()
            .includes(q)
      );
    }
    if (activeTab === 'pekerjaan') {
      return masters.jenisPekerjaan.filter(
        (p) =>
          !q ||
          `${p.idPekerjaan} ${p.namaJenisPekerjaan} ${p.satuan}`
            .toLowerCase()
            .includes(q)
      );
    }
    return masters.material.filter(
      (m) =>
        !q ||
        `${m.idMaterial} ${m.idPekerjaan} ${m.namaMaterial} ${m.satuan}`
          .toLowerCase()
          .includes(q)
    );
  }, [activeTab, masters, q]);

  return (
    <div className="space-y-4">
      <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-[#0B1F3A]">
              Setting Master Data
            </h2>
            <p className="text-xs text-slate-500">
              Data yang sudah digunakan dalam transaksi tidak dihapus permanen melainkan
              dinonaktifkan agar riwayat harga tetap terjaga.
            </p>
          </div>
          <button
            type="button"
            onClick={openAdd}
            className="h-11 px-4 rounded-lg bg-[#1D4ED8] hover:bg-blue-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 shrink-0"
          >
            <Plus className="w-4 h-4" />
            Tambah Data
          </button>
        </div>

        {/* Sub Tabs */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          {tabs.map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => {
                setActiveTab(t.key);
                setSearch('');
              }}
              className={`h-10 px-3.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                activeTab === t.key
                  ? 'bg-[#0B1F3A] text-white'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {/* Search */}
        <div className="relative max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari data master..."
            className="w-full h-10 pl-9 pr-3 rounded-lg border border-slate-300 text-xs focus:outline-none focus:ring-2 focus:ring-blue-600"
          />
        </div>
      </div>

      {/* Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-[#0B1F3A] text-white font-semibold">
                <th className="py-3 px-4">ID</th>
                <th className="py-3 px-4">Nama</th>
                {activeTab === 'tim' && <th className="py-3 px-4">Username</th>}
                {activeTab === 'penyulang' && <th className="py-3 px-4">ULP</th>}
                {activeTab === 'material' && (
                  <th className="py-3 px-4">ID Pekerjaan</th>
                )}
                {(activeTab === 'pekerjaan' || activeTab === 'material') && (
                  <>
                    <th className="py-3 px-4">Satuan</th>
                    <th className="py-3 px-4 text-right">Harga Satuan</th>
                  </>
                )}
                {activeTab !== 'tim' && <th className="py-3 px-4">Keterangan</th>}
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {rowsToRender.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-8 text-center text-slate-500">
                    Tidak ada data master ditemukan.
                  </td>
                </tr>
              ) : (
                rowsToRender.map((item, idx) => {
                  const rec = item as unknown as Record<string, string | number>;
                  const id =
                    activeTab === 'tim'
                      ? String(rec.idTim || '')
                      : activeTab === 'ulp'
                        ? String(rec.idUlp || '')
                        : activeTab === 'penyulang'
                          ? String(rec.idPenyulang || '')
                          : activeTab === 'pekerjaan'
                            ? String(rec.idPekerjaan || '')
                            : String(rec.idMaterial || '');
                  const nama =
                    activeTab === 'tim'
                      ? String(rec.namaTim || '')
                      : activeTab === 'ulp'
                        ? String(rec.namaUlp || '')
                        : activeTab === 'penyulang'
                          ? String(rec.namaPenyulang || '')
                          : activeTab === 'pekerjaan'
                            ? String(rec.namaJenisPekerjaan || '')
                            : String(rec.namaMaterial || '');
                  const aktif = rec.statusAktif === 'Aktif';
                  return (
                    <tr key={`${activeTab}-${id || idx}`} className="hover:bg-slate-50">
                      <td className="py-3 px-4 font-mono-tabular font-semibold text-[#0B1F3A]">
                        {id}
                      </td>
                      <td className="py-3 px-4 font-semibold text-slate-900">
                        {nama}
                      </td>
                      {activeTab === 'tim' && (
                        <td className="py-3 px-4 font-mono-tabular">
                          {rec.username || '-'}
                        </td>
                      )}
                      {activeTab === 'penyulang' && (
                        <td className="py-3 px-4">{rec.namaUlp}</td>
                      )}
                      {activeTab === 'material' && (
                        <td className="py-3 px-4 font-mono-tabular text-slate-700">
                          {rec.idPekerjaan || '-'}
                        </td>
                      )}
                      {(activeTab === 'pekerjaan' || activeTab === 'material') && (
                        <>
                          <td className="py-3 px-4">{rec.satuan}</td>
                          <td className="py-3 px-4 text-right font-mono-tabular font-semibold">
                            {formatRupiah(rec.hargaSatuan)}
                          </td>
                        </>
                      )}
                      {activeTab !== 'tim' && (
                        <td className="py-3 px-4 text-slate-600">
                          {rec.keterangan || '-'}
                        </td>
                      )}
                      <td className="py-3 px-4">
                        <span
                          className={`text-xs font-semibold ${
                            aktif ? 'text-emerald-700' : 'text-slate-500'
                          }`}
                        >
                          {String(rec.statusAktif)}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openEdit(rec, id)}
                            className="p-2 rounded-lg border border-slate-200 hover:bg-slate-100 text-slate-700"
                            aria-label="Edit"
                          >
                            <Edit2 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteTarget({ id, label: nama })}
                            className="p-2 rounded-lg border border-red-200 hover:bg-red-50 text-red-600"
                            aria-label="Hapus"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add / Edit Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 max-w-md w-full overflow-hidden shadow-2xl">
            <div className="px-5 py-4 bg-[#0B1F3A] text-white flex items-center justify-between">
              <h3 className="text-sm font-bold">
                {editingId ? `Edit Data (${editingId})` : 'Tambah Data Master'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1.5 rounded-lg hover:bg-white/10"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSave} className="p-5 space-y-3.5 text-xs">
              {activeTab === 'tim' && (
                <>
                  <Field
                    label="Nama Tim"
                    value={formState.namaTim || ''}
                    onChange={(v) => setFormState({ ...formState, namaTim: v })}
                    required
                  />
                  <Field
                    label="Username Terhubung"
                    value={formState.username || ''}
                    onChange={(v) => setFormState({ ...formState, username: v })}
                  />
                </>
              )}
              {activeTab === 'ulp' && (
                <>
                  <Field
                    label="Nama ULP"
                    value={formState.namaUlp || ''}
                    onChange={(v) => setFormState({ ...formState, namaUlp: v })}
                    required
                  />
                  <Field
                    label="Keterangan"
                    value={formState.keterangan || ''}
                    onChange={(v) =>
                      setFormState({ ...formState, keterangan: v })
                    }
                  />
                </>
              )}
              {activeTab === 'penyulang' && (
                <>
                  <Field
                    label="Nama Penyulang"
                    value={formState.namaPenyulang || ''}
                    onChange={(v) =>
                      setFormState({ ...formState, namaPenyulang: v })
                    }
                    required
                  />
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      ULP Induk
                    </label>
                    <select
                      value={formState.idUlp || ''}
                      onChange={(e) =>
                        setFormState({ ...formState, idUlp: e.target.value })
                      }
                      className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white"
                      required
                    >
                      <option value="">-- Pilih ULP --</option>
                      {masters.ulp.map((u) => (
                        <option key={u.idUlp} value={u.idUlp}>
                          {u.namaUlp}
                        </option>
                      ))}
                    </select>
                  </div>
                  <Field
                    label="Keterangan"
                    value={formState.keterangan || ''}
                    onChange={(v) =>
                      setFormState({ ...formState, keterangan: v })
                    }
                  />
                </>
              )}
              {activeTab === 'pekerjaan' && (
                <>
                  <Field
                    label="Nama Jenis Pekerjaan"
                    value={formState.namaJenisPekerjaan || ''}
                    onChange={(v) =>
                      setFormState({ ...formState, namaJenisPekerjaan: v })
                    }
                    required
                  />
                  <div className="grid grid-cols-2 gap-3">
                    <Field
                      label="Satuan"
                      value={formState.satuan || ''}
                      onChange={(v) => setFormState({ ...formState, satuan: v })}
                      required
                    />
                    <Field
                      label="Harga Satuan (Rp)"
                      type="number"
                      value={formState.hargaSatuan || '0'}
                      onChange={(v) =>
                        setFormState({ ...formState, hargaSatuan: v })
                      }
                      required
                    />
                  </div>
                  <Field
                    label="Keterangan"
                    value={formState.keterangan || ''}
                    onChange={(v) =>
                      setFormState({ ...formState, keterangan: v })
                    }
                  />
                </>
              )}
              {activeTab === 'material' && (
                <>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      ID Pekerjaan (Relasi Rincian Pekerjaan)
                    </label>
                    <input
                      type="text"
                      value={formState.idPekerjaan || ''}
                      onChange={(e) =>
                        setFormState({ ...formState, idPekerjaan: e.target.value })
                      }
                      placeholder="Contoh: PKJ-01 (pisahkan koma jika lebih dari satu)"
                      className="w-full h-10 px-3 rounded-lg border border-slate-300 text-xs font-mono-tabular focus:outline-none focus:ring-2 focus:ring-blue-600 mb-1.5"
                    />
                    <select
                      value=""
                      onChange={(e) => {
                        const chosen = e.target.value;
                        if (!chosen) return;
                        const existing = String(formState.idPekerjaan || '')
                          .split(/[,;|]+/)
                          .map((s) => s.trim())
                          .filter(Boolean);
                        if (!existing.includes(chosen)) {
                          setFormState({
                            ...formState,
                            idPekerjaan: [...existing, chosen].join(', '),
                          });
                        }
                      }}
                      className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-slate-50 text-xs"
                    >
                      <option value="">+ Tambahkan dari Daftar Jenis Pekerjaan...</option>
                      {masters.jenisPekerjaan.map((p) => (
                        <option key={p.idPekerjaan} value={p.idPekerjaan}>
                          {p.idPekerjaan} — {p.namaJenisPekerjaan}
                        </option>
                      ))}
                    </select>
                  </div>
                  <Field
                    label="Nama Material"
                    value={formState.namaMaterial || ''}
                    onChange={(v) =>
                      setFormState({ ...formState, namaMaterial: v })
                    }
                    required
                  />
                  <div className="grid grid-cols-2 gap-3">
                    <Field
                      label="Satuan"
                      value={formState.satuan || ''}
                      onChange={(v) => setFormState({ ...formState, satuan: v })}
                      required
                    />
                    <Field
                      label="Harga Satuan (Rp)"
                      type="number"
                      value={formState.hargaSatuan || '0'}
                      onChange={(v) =>
                        setFormState({ ...formState, hargaSatuan: v })
                      }
                      required
                    />
                  </div>
                  <Field
                    label="Keterangan"
                    value={formState.keterangan || ''}
                    onChange={(v) =>
                      setFormState({ ...formState, keterangan: v })
                    }
                  />
                </>
              )}

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Status Aktif
                </label>
                <select
                  value={formState.statusAktif || 'Aktif'}
                  onChange={(e) =>
                    setFormState({ ...formState, statusAktif: e.target.value })
                  }
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white"
                >
                  <option value="Aktif">Aktif</option>
                  <option value="Nonaktif">Nonaktif</option>
                </select>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="h-10 px-4 rounded-lg bg-slate-100 text-slate-700 font-medium"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="h-10 px-4 rounded-lg bg-[#1D4ED8] text-white font-semibold disabled:opacity-60"
                >
                  {saving ? 'Menyimpan...' : 'Simpan'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title={`Hapus / Nonaktifkan "${deleteTarget?.label}"?`}
        message="Jika data ini sudah digunakan pada transaksi Work Order, sistem otomatis mengubah statusnya menjadi Nonaktif agar riwayat transaksi tetap aman."
        confirmLabel="Ya, Proses"
        danger
        loading={deleting}
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}

function Field({
  label,
  value,
  onChange,
  type = 'text',
  required = false,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  type?: string;
  required?: boolean;
}) {
  return (
    <div>
      <label className="block font-semibold text-slate-700 mb-1">{label}</label>
      <input
        type={type}
        required={required}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="w-full h-10 px-3 rounded-lg border border-slate-300 text-xs focus:outline-none focus:ring-2 focus:ring-blue-600"
      />
    </div>
  );
}
