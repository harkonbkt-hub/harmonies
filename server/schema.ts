function extractGoogleId(raw: string): string {
  const trimmed = raw.trim();
  const folderMatch = trimmed.match(/\/folders\/([a-zA-Z0-9_-]+)/);
  if (folderMatch) return folderMatch[1];
  const docMatch = trimmed.match(/\/d\/([a-zA-Z0-9_-]+)/);
  if (docMatch) return docMatch[1];
  const queryMatch = trimmed.match(/[?&]id=([a-zA-Z0-9_-]+)/);
  if (queryMatch) return queryMatch[1];
  return trimmed;
}

export const TARGET_DB_FOLDER_ID = extractGoogleId(
  process.env.GOOGLE_DRIVE_DB_FOLDER_ID || '1VaOgwLZqbMEXdf_QlU5oaPB-KCwaY1JU'
);

export const TARGET_PHOTO_FOLDER_ID = extractGoogleId(
  process.env.GOOGLE_DRIVE_PHOTO_FOLDER_ID || '1hxYVarLFS5-Aysz0Zksj-zumLMtTYvVn'
);

export const TARGET_SPREADSHEET_NAME =
  (process.env.GOOGLE_SPREADSHEET_NAME || 'harmoni_data').trim();

export const DEFAULT_SPREADSHEET_ID = extractGoogleId(
  process.env.GOOGLE_SPREADSHEET_ID || '1inPMU8qnkhJ-CD0dbOxNoYyO3BQzpa4a55AdTXgOgrA'
);

export const DEFAULT_GAS_WEBAPP_URL = (
  process.env.GAS_WEBAPP_URL ||
  'https://script.google.com/macros/s/AKfycbwxbOgQ_-ZhliE8kIcUJDTyyuaTHLo179LjutrRu6P1IyJHLp_6bsITMLVLfp3zfNLIgA/exec'
).trim();

export const DEFAULT_GAS_SHARED_SECRET = (
  process.env.GAS_SHARED_SECRET ||
  '7b6ee68ffaf987a3996532c660e14270'
).trim();

export const SHEET_NAMES = [
  'USERS',
  'MASTER_TIM',
  'MASTER_ULP',
  'MASTER_PENYULANG',
  'MASTER_JENIS_PEKERJAAN',
  'MASTER_MATERIAL',
  'WORK_ORDER',
  'DETAIL_PEKERJAAN',
  'DETAIL_MATERIAL',
  'REALISASI',
  'LOG_AKTIVITAS',
  'KONFIGURASI',
] as const;

export type SheetName = (typeof SHEET_NAMES)[number];

export const SHEET_HEADERS: Record<SheetName, string[]> = {
  USERS: [
    'ID_User',
    'Username',
    'Password_Hash',
    'Role',
    'ID_Tim',
    'Nama_Lengkap',
    'Must_Change_Password',
    'Status_Aktif',
    'Created At',
    'Created By',
    'Updated At',
    'Updated By',
  ],
  MASTER_TIM: [
    'ID_Tim',
    'Nama_Tim',
    'Username',
    'Status_Aktif',
    'Created At',
    'Created By',
    'Updated At',
    'Updated By',
  ],
  MASTER_ULP: [
    'ID_ULP',
    'Nama_ULP',
    'Keterangan',
    'Status_Aktif',
    'Created At',
    'Created By',
    'Updated At',
    'Updated By',
  ],
  MASTER_PENYULANG: [
    'ID_Penyulang',
    'Nama_Penyulang',
    'ID_ULP',
    'Nama_ULP',
    'Keterangan',
    'Status_Aktif',
    'Created At',
    'Created By',
    'Updated At',
    'Updated By',
  ],
  MASTER_JENIS_PEKERJAAN: [
    'ID_Pekerjaan',
    'Nama_Jenis_Pekerjaan',
    'Satuan',
    'Harga_Satuan',
    'Keterangan',
    'Status_Aktif',
    'Created At',
    'Created By',
    'Updated At',
    'Updated By',
  ],
  MASTER_MATERIAL: [
    'ID_Material',
    'ID_Pekerjaan',
    'Nama_Material',
    'Satuan',
    'Harga_Satuan',
    'Keterangan',
    'Status_Aktif',
    'Created At',
    'Created By',
    'Updated At',
    'Updated By',
  ],
  WORK_ORDER: [
    'ID_Work_Order',
    'Nomor_WO',
    'ID_Tim',
    'Nama_Tim',
    'Hari',
    'Tanggal',
    'Judul_Work_Order',
    'ID_ULP',
    'Nama_ULP',
    'ID_Penyulang',
    'Nama_Penyulang',
    'Lokasi',
    'Foto_Sebelum_URL',
    'Foto_Sebelum_File_ID',
    'Foto_Sesudah_URL',
    'Foto_Sesudah_File_ID',
    'Jenis_Pekerjaan',
    'Keterangan',
    'Status',
    'Total_Harga_Pekerjaan',
    'Total_Harga_Material',
    'Total_Realisasi',
    'Created At',
    'Created By',
    'Updated At',
    'Updated By',
  ],
  DETAIL_PEKERJAAN: [
    'ID_Detail_Pekerjaan',
    'ID_Work_Order',
    'Tahap',
    'ID_Pekerjaan',
    'Nama_Jenis_Pekerjaan',
    'Satuan',
    'Volume',
    'Harga_Satuan_Snapshot',
    'Subtotal',
    'Created At',
    'Created By',
    'Updated At',
    'Updated By',
  ],
  DETAIL_MATERIAL: [
    'ID_Detail_Material',
    'ID_Work_Order',
    'Tahap',
    'ID_Material',
    'Nama_Material',
    'Satuan',
    'Volume',
    'Harga_Satuan_Snapshot',
    'Subtotal',
    'Created At',
    'Created By',
    'Updated At',
    'Updated By',
  ],
  REALISASI: [
    'ID_Realisasi',
    'ID_Work_Order',
    'Tanggal_Realisasi',
    'Keterangan_Realisasi',
    'Foto_Sebelum_Realisasi_URL',
    'Foto_Sebelum_Realisasi_File_ID',
    'Foto_Sesudah_Realisasi_URL',
    'Foto_Sesudah_Realisasi_File_ID',
    'Status_Pekerjaan',
    'Total_Harga_Pekerjaan',
    'Total_Harga_Material',
    'Total_Realisasi',
    'Created At',
    'Created By',
    'Updated At',
    'Updated By',
  ],
  LOG_AKTIVITAS: [
    'ID_Log',
    'Waktu',
    'Username',
    'Role',
    'Aksi',
    'Entitas',
    'ID_Entitas',
    'Detail',
    'Created At',
    'Created By',
    'Updated At',
    'Updated By',
  ],
  KONFIGURASI: [
    'Key',
    'Value',
    'Keterangan',
    'Created At',
    'Created By',
    'Updated At',
    'Updated By',
  ],
};

export function nowIso(): string {
  return new Date().toISOString();
}

export function buildDefaultMasterRows(actor: string) {
  const ts = nowIso();
  return {
    MASTER_TIM: [
      ['TIM-01', 'Tim HARKON 01', 'HARKON01', 'Aktif', ts, actor, ts, actor],
      ['TIM-02', 'Tim HARKON 02', 'HARKON02', 'Aktif', ts, actor, ts, actor],
    ],
    MASTER_ULP: [
      ['ULP-01', 'ULP Bukittinggi', 'Wilayah Pelayanan Bukittinggi Kota', 'Aktif', ts, actor, ts, actor],
      ['ULP-02', 'ULP Padang Panjang', 'Wilayah Pelayanan Padang Panjang', 'Aktif', ts, actor, ts, actor],
      ['ULP-03', 'ULP Baso', 'Wilayah Pelayanan Baso & Sekitarnya', 'Aktif', ts, actor, ts, actor],
      ['ULP-04', 'ULP Lubuk Basung', 'Wilayah Pelayanan Agam Barat', 'Aktif', ts, actor, ts, actor],
    ],
    MASTER_PENYULANG: [
      ['PYL-01', 'Penyulang Jam Gadang', 'ULP-01', 'ULP Bukittinggi', 'Jaringan TM 20kV Kota', 'Aktif', ts, actor, ts, actor],
      ['PYL-02', 'Penyulang Garegeh', 'ULP-01', 'ULP Bukittinggi', 'Jaringan TM 20kV Timur', 'Aktif', ts, actor, ts, actor],
      ['PYL-03', 'Penyulang Lembah Anai', 'ULP-02', 'ULP Padang Panjang', 'Jaringan TM 20kV Selatan', 'Aktif', ts, actor, ts, actor],
      ['PYL-04', 'Penyulang Canduang', 'ULP-03', 'ULP Baso', 'Jaringan TM 20kV Agam Timur', 'Aktif', ts, actor, ts, actor],
      ['PYL-05', 'Penyulang Maninjau', 'ULP-04', 'ULP Lubuk Basung', 'Jaringan TM 20kV Barat', 'Aktif', ts, actor, ts, actor],
    ],
    MASTER_JENIS_PEKERJAAN: [
      ['PKJ-01', 'Perbaikan / Penggantian Cross Arm TM', 'Set', '450000', 'Pekerjaan konstruksi penggantian travers TM 20kV', 'Aktif', ts, actor, ts, actor],
      ['PKJ-02', 'Penggantian Isolator Tumpu / Tarik 20kV', 'Buah', '275000', 'Penggantian isolator keramik/polimer rusak', 'Aktif', ts, actor, ts, actor],
      ['PKJ-03', 'Penarikan & Pengencangan Konduktor A3CS', 'Gawang', '650000', 'Perbaikan andongan dan pengencangan jaringan', 'Aktif', ts, actor, ts, actor],
      ['PKJ-04', 'Pemasangan / Perbaikan Arrester & FCO', 'Set', '380000', 'Pengamanan gardu distribusi', 'Aktif', ts, actor, ts, actor],
      ['PKJ-05', 'Perbaikan Pentanahan (Grounding) Tiang & Gardu', 'Titik', '320000', 'Normalisasi nilai tahanan pentanahan', 'Aktif', ts, actor, ts, actor],
      ['PKJ-06', 'Pemangkasan Pohon & ROW Jaringan 20kV', 'Titik', '185000', 'Pembersihan jarak bebas jaringan', 'Aktif', ts, actor, ts, actor],
    ],
    MASTER_MATERIAL: [
      ['MAT-01', 'PKJ-02', 'Isolator Tumpu 20kV Polimer', 'Buah', '310000', 'Isolator pin post 20kV standar SPLN', 'Aktif', ts, actor, ts, actor],
      ['MAT-02', 'PKJ-02', 'Isolator Tarik 20kV Polimer', 'Buah', '425000', 'Isolator suspension 20kV', 'Aktif', ts, actor, ts, actor],
      ['MAT-03', 'PKJ-01', 'Cross Arm UNP 10x2000mm Galvanis', 'Batang', '540000', 'Travers besi siku/UNP hot-dip galvanis', 'Aktif', ts, actor, ts, actor],
      ['MAT-04', 'PKJ-04', 'Lightning Arrester 20kV 10kA', 'Buah', '780000', 'Pelindung surja petir 20kV', 'Aktif', ts, actor, ts, actor],
      ['MAT-05', 'PKJ-04', 'Fuse Cut Out (FCO) 20kV', 'Set', '890000', 'Pengaman pelebur TM 20kV', 'Aktif', ts, actor, ts, actor],
      ['MAT-06', 'PKJ-03', 'Konduktor A3CS 150 mm2', 'Meter', '48000', 'Kabel berisolasi XLPE 20kV', 'Aktif', ts, actor, ts, actor],
      ['MAT-07', 'PKJ-03', 'Konektor Press Al-Al / Bimetal', 'Buah', '45000', 'Sambungan press konduktor', 'Aktif', ts, actor, ts, actor],
      ['MAT-08', 'PKJ-05', 'Ground Rod Copper Bonded 5/8 x 2.4m', 'Batang', '215000', 'Elektroda pembumian', 'Aktif', ts, actor, ts, actor],
    ],
  };
}
