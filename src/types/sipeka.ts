export type Role = 'Users' | 'Admin' | 'Adm';

export type WorkOrderStatus = 'Draft' | 'Dalam Proses' | 'Selesai';

export type JenisPekerjaanKategori = 'Korektif' | 'Preventive';

export interface AuthUser {
  idUser: string;
  username: string;
  role: Role;
  idTim: string;
  namaTim: string;
  namaLengkap: string;
  mustChangePassword: boolean;
}

export interface BootstrapStatus {
  needsBootstrap: boolean;
  hasEnvAdminPassword: boolean;
  gasMode?: 'gas' | 'none';
  gasConnected?: boolean;
  authSheetName?: 'USER' | 'USERS';
  registeredUsersCount?: number;
  spreadsheetId?: string | null;
  gasErrorMessage?: string | null;
}

export interface GoogleConnectionStatus {
  connected: boolean;
  mode: 'gas' | 'none';
  spreadsheetId: string | null;
  spreadsheetName: string;
  spreadsheetUrl: string | null;
  dbFolderId: string;
  photoFolderId: string;
  connectedLabel: string | null;
  sheetsReady: boolean;
  missingSheets: string[];
  lastCheckedAt: string | null;
  errorMessage: string | null;
}

export interface MasterTim {
  idTim: string;
  namaTim: string;
  username: string;
  statusAktif: 'Aktif' | 'Nonaktif';
  createdAt: string;
  createdBy: string;
  updatedAt: string;
  updatedBy: string;
}

export interface MasterUlp {
  idUlp: string;
  namaUlp: string;
  keterangan: string;
  statusAktif: 'Aktif' | 'Nonaktif';
  createdAt: string;
  createdBy: string;
  updatedAt: string;
  updatedBy: string;
}

export interface MasterPenyulang {
  idPenyulang: string;
  namaPenyulang: string;
  idUlp: string;
  namaUlp: string;
  keterangan: string;
  statusAktif: 'Aktif' | 'Nonaktif';
  createdAt: string;
  createdBy: string;
  updatedAt: string;
  updatedBy: string;
}

export interface MasterJenisPekerjaan {
  idPekerjaan: string;
  namaJenisPekerjaan: string;
  satuan: string;
  hargaSatuan: number;
  keterangan: string;
  statusAktif: 'Aktif' | 'Nonaktif';
  createdAt: string;
  createdBy: string;
  updatedAt: string;
  updatedBy: string;
}

export interface MasterMaterial {
  idMaterial: string;
  idPekerjaan: string;
  namaMaterial: string;
  satuan: string;
  hargaSatuan: number;
  keterangan: string;
  statusAktif: 'Aktif' | 'Nonaktif';
  createdAt: string;
  createdBy: string;
  updatedAt: string;
  updatedBy: string;
}

export interface ManagedUser {
  idUser: string;
  username: string;
  role: Role;
  idTim: string;
  namaLengkap: string;
  mustChangePassword: boolean;
  statusAktif: 'Aktif' | 'Nonaktif';
  createdAt: string;
  createdBy: string;
  updatedAt: string;
  updatedBy: string;
}

export interface DetailPekerjaanItem {
  idDetailPekerjaan: string;
  idWorkOrder: string;
  tahap: 'AWAL' | 'REALISASI';
  idPekerjaan: string;
  namaJenisPekerjaan: string;
  satuan: string;
  volume: number;
  hargaSatuanSnapshot: number;
  subtotal: number;
  createdAt: string;
  createdBy: string;
  updatedAt: string;
  updatedBy: string;
}

export interface DetailMaterialItem {
  idDetailMaterial: string;
  idWorkOrder: string;
  tahap: 'AWAL' | 'REALISASI';
  idMaterial: string;
  namaMaterial: string;
  satuan: string;
  volume: number;
  hargaSatuanSnapshot: number;
  subtotal: number;
  createdAt: string;
  createdBy: string;
  updatedAt: string;
  updatedBy: string;
}

export interface RealisasiRecord {
  idRealisasi: string;
  idWorkOrder: string;
  tanggalRealisasi: string;
  keteranganRealisasi: string;
  fotoSebelumRealisasiUrl: string;
  fotoSebelumRealisasiFileId: string;
  fotoSesudahRealisasiUrl: string;
  fotoSesudahRealisasiFileId: string;
  statusPekerjaan: WorkOrderStatus;
  totalHargaPekerjaan: number;
  totalHargaMaterial: number;
  totalRealisasi: number;
  createdAt: string;
  createdBy: string;
  updatedAt: string;
  updatedBy: string;
}

export interface WorkOrder {
  idWorkOrder: string;
  nomorWo: string;
  idTim: string;
  namaTim: string;
  hari: string;
  tanggal: string; // DD-MM-YYYY
  judulWorkOrder: string;
  idUlp: string;
  namaUlp: string;
  idPenyulang: string;
  namaPenyulang: string;
  lokasi: string;
  fotoSebelumUrl: string;
  fotoSebelumFileId: string;
  fotoSesudahUrl: string;
  fotoSesudahFileId: string;
  jenisPekerjaan: string;
  keterangan: string;
  status: WorkOrderStatus;
  totalHargaPekerjaan: number;
  totalHargaMaterial: number;
  totalRealisasi: number;
  createdAt: string;
  createdBy: string;
  updatedAt: string;
  updatedBy: string;
}

export interface WorkOrderFull extends WorkOrder {
  detailPekerjaanAwal: DetailPekerjaanItem[];
  detailMaterialAwal: DetailMaterialItem[];
  detailPekerjaanRealisasi: DetailPekerjaanItem[];
  detailMaterialRealisasi: DetailMaterialItem[];
  realisasi: RealisasiRecord | null;
}

export interface LogAktivitas {
  idLog: string;
  waktu: string;
  username: string;
  role: string;
  aksi: string;
  entitas: string;
  idEntitas: string;
  detail: string;
  createdAt: string;
  createdBy: string;
  updatedAt: string;
  updatedBy: string;
}

export interface DashboardSummary {
  totalWorkOrder: number;
  totalDraft: number;
  totalDalamProses: number;
  totalSelesai: number;
  totalTim: number;
  totalMaterialMaster: number;
  totalRealisasiBiaya: number;
  perTim: Array<{ namaTim: string; jumlah: number; biaya: number }>;
  perBulan: Array<{ bulan: string; jumlah: number; biaya: number }>;
  perUlp: Array<{ namaUlp: string; jumlah: number; biaya: number }>;
  perStatus: Array<{ status: string; jumlah: number }>;
}
