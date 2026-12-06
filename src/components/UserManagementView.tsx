import React, { useEffect, useState } from 'react';
import { Edit2, History, Plus, Shield, X } from 'lucide-react';
import { apiFetch } from '../lib/api.ts';
import type {
  LogAktivitas,
  ManagedUser,
  MasterTim,
  Role,
} from '../types/sipeka.ts';

export function UserManagementView({
  timList,
  onNotify,
}: {
  timList: MasterTim[];
  onNotify: (type: 'success' | 'error', msg: string) => void;
}) {
  const [subTab, setSubTab] = useState<'users' | 'logs'>('users');
  const [users, setUsers] = useState<ManagedUser[]>([]);
  const [logs, setLogs] = useState<LogAktivitas[]>([]);
  const [loading, setLoading] = useState(false);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<ManagedUser | null>(null);

  const [username, setUsername] = useState('');
  const [namaLengkap, setNamaLengkap] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<Role>('Users');
  const [idTim, setIdTim] = useState(timList[0]?.idTim || 'TIM-01');
  const [statusAktif, setStatusAktif] = useState<'Aktif' | 'Nonaktif'>('Aktif');
  const [mustChangePassword, setMustChangePassword] = useState(true);
  const [saving, setSaving] = useState(false);

  const loadUsers = async () => {
    setLoading(true);
    try {
      const res = await apiFetch<{ users: ManagedUser[] }>('/api/users');
      setUsers(res.users);
    } catch (err) {
      onNotify(
        'error',
        err instanceof Error ? err.message : 'Gagal memuat daftar user.'
      );
    } finally {
      setLoading(false);
    }
  };

  const loadLogs = async () => {
    setLoading(true);
    try {
      const res = await apiFetch<{ logs: LogAktivitas[] }>('/api/logs');
      setLogs(res.logs);
    } catch {
      // ignore if Google not connected yet
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (subTab === 'users') {
      loadUsers();
    } else {
      loadLogs();
    }
  }, [subTab]);

  const openAdd = () => {
    setEditingUser(null);
    setUsername('');
    setNamaLengkap('');
    setPassword('');
    setRole('Users');
    setIdTim(timList[0]?.idTim || 'TIM-01');
    setStatusAktif('Aktif');
    setMustChangePassword(true);
    setModalOpen(true);
  };

  const openEdit = (u: ManagedUser) => {
    setEditingUser(u);
    setUsername(u.username);
    setNamaLengkap(u.namaLengkap);
    setPassword('');
    setRole(u.role);
    setIdTim(u.idTim === 'ALL' ? timList[0]?.idTim || 'TIM-01' : u.idTim);
    setStatusAktif(u.statusAktif);
    setMustChangePassword(u.mustChangePassword);
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      if (editingUser) {
        await apiFetch(`/api/users/${encodeURIComponent(editingUser.idUser)}`, {
          method: 'PUT',
          body: JSON.stringify({
            namaLengkap,
            role,
            idTim: role === 'Users' ? idTim : 'ALL',
            statusAktif,
            mustChangePassword,
            newPassword: password.trim() || undefined,
          }),
        });
        onNotify('success', `User ${editingUser.username} berhasil diperbarui.`);
      } else {
        await apiFetch('/api/users', {
          method: 'POST',
          body: JSON.stringify({
            username,
            namaLengkap,
            password,
            role,
            idTim: role === 'Users' ? idTim : 'ALL',
            mustChangePassword,
          }),
        });
        onNotify('success', `User ${username} berhasil ditambahkan.`);
      }
      setModalOpen(false);
      await loadUsers();
    } catch (err) {
      onNotify(
        'error',
        err instanceof Error ? err.message : 'Gagal menyimpan data user.'
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setSubTab('users')}
            className={`h-10 px-4 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 ${
              subTab === 'users'
                ? 'bg-[#0B1F3A] text-white'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            <Shield className="w-4 h-4" />
            Manajemen User
          </button>
          <button
            type="button"
            onClick={() => setSubTab('logs')}
            className={`h-10 px-4 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 ${
              subTab === 'logs'
                ? 'bg-[#0B1F3A] text-white'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            <History className="w-4 h-4" />
            Log Aktivitas
          </button>
        </div>

        {subTab === 'users' && (
          <button
            type="button"
            onClick={openAdd}
            className="h-10 px-4 rounded-lg bg-[#1D4ED8] hover:bg-blue-800 text-white text-xs font-semibold inline-flex items-center gap-1.5"
          >
            <Plus className="w-4 h-4" />
            Tambah User
          </button>
        )}
      </div>

      {subTab === 'users' ? (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-[#0B1F3A] text-white font-semibold">
                  <th className="py-3 px-4">ID</th>
                  <th className="py-3 px-4">Username</th>
                  <th className="py-3 px-4">Nama Lengkap</th>
                  <th className="py-3 px-4">Role</th>
                  <th className="py-3 px-4">Tim</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {loading && users.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-8 text-center text-slate-400">
                      Memuat daftar pengguna...
                    </td>
                  </tr>
                ) : (
                  users.map((u) => {
                    const timName =
                      u.idTim === 'ALL'
                        ? 'Semua Tim'
                        : timList.find((t) => t.idTim === u.idTim)?.namaTim ||
                          u.idTim;
                    return (
                      <tr key={u.idUser} className="hover:bg-slate-50">
                        <td className="py-3 px-4 font-mono-tabular font-semibold">
                          {u.idUser}
                        </td>
                        <td className="py-3 px-4 font-mono-tabular font-bold text-[#0B1F3A]">
                          {u.username}
                        </td>
                        <td className="py-3 px-4">{u.namaLengkap}</td>
                        <td className="py-3 px-4 font-semibold">{u.role}</td>
                        <td className="py-3 px-4">{timName}</td>
                        <td className="py-3 px-4">
                          <span
                            className={`font-semibold ${
                              u.statusAktif === 'Aktif'
                                ? 'text-emerald-700'
                                : 'text-red-600'
                            }`}
                          >
                            {u.statusAktif}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-right">
                          <button
                            type="button"
                            onClick={() => openEdit(u)}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-300 hover:bg-slate-100 font-medium"
                          >
                            <Edit2 className="w-3.5 h-3.5" />
                            Edit
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-[#0B1F3A] text-white font-semibold">
                  <th className="py-3 px-4">Waktu</th>
                  <th className="py-3 px-4">Username</th>
                  <th className="py-3 px-4">Aksi</th>
                  <th className="py-3 px-4">Entitas</th>
                  <th className="py-3 px-4">Detail</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {logs.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-slate-400">
                      Belum ada catatan aktivitas atau Google Spreadsheet belum terhubung.
                    </td>
                  </tr>
                ) : (
                  logs.map((l) => (
                    <tr key={l.idLog} className="hover:bg-slate-50">
                      <td className="py-2.5 px-4 font-mono-tabular whitespace-nowrap text-slate-500">
                        {new Date(l.waktu).toLocaleString('id-ID')}
                      </td>
                      <td className="py-2.5 px-4 font-semibold">
                        {l.username} ({l.role})
                      </td>
                      <td className="py-2.5 px-4 font-mono-tabular text-blue-700 font-semibold">
                        {l.aksi}
                      </td>
                      <td className="py-2.5 px-4 font-mono-tabular">
                        {l.entitas} · {l.idEntitas}
                      </td>
                      <td className="py-2.5 px-4 text-slate-700">{l.detail}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* User Form Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 max-w-md w-full overflow-hidden shadow-2xl">
            <div className="px-5 py-4 bg-[#0B1F3A] text-white flex items-center justify-between">
              <h3 className="text-sm font-bold">
                {editingUser ? `Edit User: ${editingUser.username}` : 'Tambah User Baru'}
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
              {!editingUser && (
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Username
                  </label>
                  <input
                    type="text"
                    required
                    minLength={3}
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="Contoh: HARKON03"
                    className="w-full h-10 px-3 rounded-lg border border-slate-300"
                  />
                </div>
              )}

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Nama Lengkap
                </label>
                <input
                  type="text"
                  required
                  value={namaLengkap}
                  onChange={(e) => setNamaLengkap(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg border border-slate-300"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  {editingUser
                    ? 'Reset Password Baru (kosongkan jika tidak diubah)'
                    : 'Password Awal (min. 6 karakter)'}
                </label>
                <input
                  type="password"
                  required={!editingUser}
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg border border-slate-300"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Role
                  </label>
                  <select
                    value={role}
                    onChange={(e) => setRole(e.target.value as Role)}
                    className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white"
                  >
                    <option value="Users">Users</option>
                    <option value="Admin">Admin</option>
                    <option value="Adm">Adm</option>
                  </select>
                </div>

                {role === 'Users' && (
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      Hubungkan ke Tim
                    </label>
                    <select
                      value={idTim}
                      onChange={(e) => setIdTim(e.target.value)}
                      className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white"
                    >
                      {timList.map((t) => (
                        <option key={t.idTim} value={t.idTim}>
                          {t.namaTim}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              {editingUser && (
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Status Akun
                  </label>
                  <select
                    value={statusAktif}
                    onChange={(e) =>
                      setStatusAktif(e.target.value as 'Aktif' | 'Nonaktif')
                    }
                    className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white"
                  >
                    <option value="Aktif">Aktif</option>
                    <option value="Nonaktif">Nonaktif</option>
                  </select>
                </div>
              )}

              <label className="flex items-center gap-2 pt-1">
                <input
                  type="checkbox"
                  checked={mustChangePassword}
                  onChange={(e) => setMustChangePassword(e.target.checked)}
                  className="w-4 h-4 rounded"
                />
                <span>Wajib ganti password saat login berikutnya</span>
              </label>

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
                  {saving ? 'Menyimpan...' : 'Simpan User'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
