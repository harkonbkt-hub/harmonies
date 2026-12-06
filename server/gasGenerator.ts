import {
  SHEET_HEADERS,
  SHEET_NAMES,
  TARGET_DB_FOLDER_ID,
  TARGET_PHOTO_FOLDER_ID,
  TARGET_SPREADSHEET_NAME,
} from './schema.ts';

export function generateGoogleAppsScriptCode(params: {
  spreadsheetId?: string | null;
  sharedSecret?: string | null;
}): string {
  const ssIdLiteral = params.spreadsheetId ? `'${params.spreadsheetId}'` : `''`;
  const secretLiteral = params.sharedSecret
    ? `'${params.sharedSecret.replace(/'/g, "\\'")}'`
    : `'GANTI_DENGAN_SECRET_ANDA'`;
  const schemasJson = JSON.stringify(SHEET_HEADERS, null, 2);
  const sheetOrderJson = JSON.stringify(SHEET_NAMES);

  return `/**
 * ============================================================================
 * HARMONI - HARKON MONITORING DAN INFORMASI (GOOGLE APPS SCRIPT / GAS)
 * Terintegrasi • Terukur • Transparan • Akuntabel
 * ============================================================================
 * Dibentuk otomatis oleh HARMONI.
 * Folder Database Spreadsheet : ${TARGET_DB_FOLDER_ID}
 * Folder Penyimpanan Foto     : ${TARGET_PHOTO_FOLDER_ID}
 * Nama Database Spreadsheet   : ${TARGET_SPREADSHEET_NAME}
 *
 * CARA PENGGUNAAN (KONEKSI UTAMA HARMONI VIA GOOGLE APPS SCRIPT):
 * 1. Buka https://script.google.com dengan akun pemilik folder Drive.
 * 2. Buat Project Baru > tempel seluruh kode ini ke Code.gs > Simpan.
 * 3. Jalankan fungsi "setupDatabaseHarkon" (atau "recreateDatabaseHarkon" untuk database baru) satu kali.
 * 4. Klik Deploy > New deployment > Web app > Execute as: Me > Who has access: Anyone > Deploy.
 * 5. Salin URL Web App (/exec) ke menu "Koneksi GAS" di HARMONI.
 * ============================================================================
 */

var DB_FOLDER_ID = '${TARGET_DB_FOLDER_ID}';
var PHOTO_FOLDER_ID = '${TARGET_PHOTO_FOLDER_ID}';
var SPREADSHEET_NAME = '${TARGET_SPREADSHEET_NAME}';
var PINNED_SPREADSHEET_ID = ${ssIdLiteral};
var DEFAULT_SHARED_SECRET = ${secretLiteral};

var SHEET_NAMES_LIST = ${sheetOrderJson};
var SHEET_SCHEMAS = ${schemasJson};

var BULAN_ID = [
  '01-Januari', '02-Februari', '03-Maret', '04-April', '05-Mei', '06-Juni',
  '07-Juli', '08-Agustus', '09-September', '10-Oktober', '11-November', '12-Desember'
];

function getOrCreateDatabaseSpreadsheet(overrideId) {
  var props = PropertiesService.getScriptProperties();
  var explicitId = String(overrideId || PINNED_SPREADSHEET_ID || '').trim();

  if (explicitId) {
    try {
      var pinnedSs = SpreadsheetApp.openById(explicitId);
      props.setProperty('SIPEKA_SPREADSHEET_ID', pinnedSs.getId());
      return pinnedSs;
    } catch (e) {
      throw new Error('Tidak dapat membuka Spreadsheet ID (' + explicitId + '). Pastikan ID benar dan akun pemilik GAS memiliki akses Editor: ' + e);
    }
  }

  var ssId = props.getProperty('SIPEKA_SPREADSHEET_ID') || '';
  var ss = null;

  if (ssId) {
    try {
      ss = SpreadsheetApp.openById(ssId);
      return ss;
    } catch (e) {
      ssId = '';
    }
  }

  var dbFolder = DriveApp.getFolderById(DB_FOLDER_ID);
  var existing = dbFolder.getFilesByName(SPREADSHEET_NAME);
  while (existing.hasNext()) {
    var f = existing.next();
    if (f.getMimeType() === MimeType.GOOGLE_SHEETS && !f.isTrashed()) {
      ss = SpreadsheetApp.openById(f.getId());
      props.setProperty('SIPEKA_SPREADSHEET_ID', ss.getId());
      return ss;
    }
  }

  ss = SpreadsheetApp.create(SPREADSHEET_NAME);
  var file = DriveApp.getFileById(ss.getId());
  file.moveTo(dbFolder);
  props.setProperty('SIPEKA_SPREADSHEET_ID', ss.getId());
  return ss;
}

function createFreshDatabaseSpreadsheet_() {
  var props = PropertiesService.getScriptProperties();
  var dbFolder = DriveApp.getFolderById(DB_FOLDER_ID);
  var ss = SpreadsheetApp.create(SPREADSHEET_NAME);
  var file = DriveApp.getFileById(ss.getId());
  file.moveTo(dbFolder);
  props.setProperty('SIPEKA_SPREADSHEET_ID', ss.getId());
  return ss;
}

function setupDatabaseHarkon(forceNew, overrideId) {
  try {
    DriveApp.getFolderById(DB_FOLDER_ID);
  } catch (e) {
    if (!overrideId && !PINNED_SPREADSHEET_ID) {
      throw e;
    }
  }
  try {
    DriveApp.getFolderById(PHOTO_FOLDER_ID);
  } catch (e) {
    // Fallback to DB folder if separate photo folder is inaccessible
  }

  var props = PropertiesService.getScriptProperties();
  if (forceNew) {
    props.deleteProperty('SIPEKA_SPREADSHEET_ID');
  }

  var ss = forceNew ? createFreshDatabaseSpreadsheet_() : getOrCreateDatabaseSpreadsheet(overrideId);
  if (DEFAULT_SHARED_SECRET && DEFAULT_SHARED_SECRET !== 'GANTI_DENGAN_SECRET_ANDA') {
    props.setProperty('SIPEKA_GAS_SECRET', DEFAULT_SHARED_SECRET);
  } else if (!props.getProperty('SIPEKA_GAS_SECRET')) {
    props.setProperty('SIPEKA_GAS_SECRET', DEFAULT_SHARED_SECRET);
  }

  for (var i = 0; i < SHEET_NAMES_LIST.length; i++) {
    var name = SHEET_NAMES_LIST[i];
    var headers = SHEET_SCHEMAS[name];
    var sheet = ss.getSheetByName(name);
    if (!sheet) {
      sheet = ss.insertSheet(name);
    }
    var lastCol = sheet.getLastColumn();
    if (lastCol === 0) {
      sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
      sheet.getRange(1, 1, 1, headers.length)
        .setBackground('#0B1F3A')
        .setFontColor('#FFFFFF')
        .setFontWeight('bold');
      sheet.setFrozenRows(1);
    } else {
      var currentHeaders = sheet.getRange(1, 1, 1, lastCol).getValues()[0];
      var missing = [];
      for (var c = 0; c < headers.length; c++) {
        if (currentHeaders.indexOf(headers[c]) === -1) {
          missing.push(headers[c]);
        }
      }
      if (missing.length > 0) {
        sheet.getRange(1, lastCol + 1, 1, missing.length).setValues([missing]);
      }
    }
  }

  var sheet1 = ss.getSheetByName('Sheet1');
  if (sheet1 && ss.getSheets().length > 1) {
    ss.deleteSheet(sheet1);
  }

  seedMasterDataIfEmpty_(ss);
  return {
    ok: true,
    spreadsheetId: ss.getId(),
    spreadsheetUrl: ss.getUrl(),
    spreadsheetName: ss.getName(),
    dbFolderId: DB_FOLDER_ID,
    photoFolderId: PHOTO_FOLDER_ID
  };
}

function recreateDatabaseHarkon() {
  return setupDatabaseHarkon(true);
}

function seedMasterDataIfEmpty_(ss) {
  var now = new Date().toISOString();
  var actor = 'GAS_SETUP';

  var timSheet = ss.getSheetByName('MASTER_TIM');
  if (timSheet && timSheet.getLastRow() <= 1) {
    timSheet.getRange(2, 1, 2, 8).setValues([
      ['TIM-01', 'Tim HARKON 01', 'HARKON01', 'Aktif', now, actor, now, actor],
      ['TIM-02', 'Tim HARKON 02', 'HARKON02', 'Aktif', now, actor, now, actor]
    ]);
  }

  var ulpSheet = ss.getSheetByName('MASTER_ULP');
  if (ulpSheet && ulpSheet.getLastRow() <= 1) {
    ulpSheet.getRange(2, 1, 4, 8).setValues([
      ['ULP-01', 'ULP Bukittinggi', 'Wilayah Pelayanan Bukittinggi Kota', 'Aktif', now, actor, now, actor],
      ['ULP-02', 'ULP Padang Panjang', 'Wilayah Pelayanan Padang Panjang', 'Aktif', now, actor, now, actor],
      ['ULP-03', 'ULP Baso', 'Wilayah Pelayanan Baso & Sekitarnya', 'Aktif', now, actor, now, actor],
      ['ULP-04', 'ULP Lubuk Basung', 'Wilayah Pelayanan Agam Barat', 'Aktif', now, actor, now, actor]
    ]);
  }

  var pylSheet = ss.getSheetByName('MASTER_PENYULANG');
  if (pylSheet && pylSheet.getLastRow() <= 1) {
    pylSheet.getRange(2, 1, 5, 10).setValues([
      ['PYL-01', 'Penyulang Jam Gadang', 'ULP-01', 'ULP Bukittinggi', 'Jaringan TM 20kV Kota', 'Aktif', now, actor, now, actor],
      ['PYL-02', 'Penyulang Garegeh', 'ULP-01', 'ULP Bukittinggi', 'Jaringan TM 20kV Timur', 'Aktif', now, actor, now, actor],
      ['PYL-03', 'Penyulang Lembah Anai', 'ULP-02', 'ULP Padang Panjang', 'Jaringan TM 20kV Selatan', 'Aktif', now, actor, now, actor],
      ['PYL-04', 'Penyulang Canduang', 'ULP-03', 'ULP Baso', 'Jaringan TM 20kV Agam Timur', 'Aktif', now, actor, now, actor],
      ['PYL-05', 'Penyulang Maninjau', 'ULP-04', 'ULP Lubuk Basung', 'Jaringan TM 20kV Barat', 'Aktif', now, actor, now, actor]
    ]);
  }

  var pekSheet = ss.getSheetByName('MASTER_JENIS_PEKERJAAN');
  if (pekSheet && pekSheet.getLastRow() <= 1) {
    pekSheet.getRange(2, 1, 6, 10).setValues([
      ['PKJ-01', 'Perbaikan / Penggantian Cross Arm TM', 'Set', 450000, 'Pekerjaan konstruksi penggantian travers TM 20kV', 'Aktif', now, actor, now, actor],
      ['PKJ-02', 'Penggantian Isolator Tumpu / Tarik 20kV', 'Buah', 275000, 'Penggantian isolator keramik/polimer rusak', 'Aktif', now, actor, now, actor],
      ['PKJ-03', 'Penarikan & Pengencangan Konduktor A3CS', 'Gawang', 650000, 'Perbaikan andongan dan pengencangan jaringan', 'Aktif', now, actor, now, actor],
      ['PKJ-04', 'Pemasangan / Perbaikan Arrester & FCO', 'Set', 380000, 'Pengamanan gardu distribusi', 'Aktif', now, actor, now, actor],
      ['PKJ-05', 'Perbaikan Pentanahan (Grounding) Tiang & Gardu', 'Titik', 320000, 'Normalisasi nilai tahanan pentanahan', 'Aktif', now, actor, now, actor],
      ['PKJ-06', 'Pemangkasan Pohon & ROW Jaringan 20kV', 'Titik', 185000, 'Pembersihan jarak bebas jaringan', 'Aktif', now, actor, now, actor]
    ]);
  }

  var matSheet = ss.getSheetByName('MASTER_MATERIAL');
  if (matSheet && matSheet.getLastRow() <= 1) {
    matSheet.getRange(2, 1, 8, 10).setValues([
      ['MAT-01', 'Isolator Tumpu 20kV Polimer', 'Buah', 310000, 'Isolator pin post 20kV standar SPLN', 'Aktif', now, actor, now, actor],
      ['MAT-02', 'Isolator Tarik 20kV Polimer', 'Buah', 425000, 'Isolator suspension 20kV', 'Aktif', now, actor, now, actor],
      ['MAT-03', 'Cross Arm UNP 10x2000mm Galvanis', 'Batang', 540000, 'Travers besi siku/UNP hot-dip galvanis', 'Aktif', now, actor, now, actor],
      ['MAT-04', 'Lightning Arrester 20kV 10kA', 'Buah', 780000, 'Pelindung surja petir 20kV', 'Aktif', now, actor, now, actor],
      ['MAT-05', 'Fuse Cut Out (FCO) 20kV', 'Set', 890000, 'Pengaman pelebur TM 20kV', 'Aktif', now, actor, now, actor],
      ['MAT-06', 'Konduktor A3CS 150 mm2', 'Meter', 48000, 'Kabel berisolasi XLPE 20kV', 'Aktif', now, actor, now, actor],
      ['MAT-07', 'Konektor Press Al-Al / Bimetal', 'Buah', 45000, 'Sambungan press konduktor', 'Aktif', now, actor, now, actor],
      ['MAT-08', 'Ground Rod Copper Bonded 5/8 x 2.4m', 'Batang', 215000, 'Elektroda pembumian', 'Aktif', now, actor, now, actor]
    ]);
  }

  var cfgSheet = ss.getSheetByName('KONFIGURASI');
  if (cfgSheet && cfgSheet.getLastRow() <= 1) {
    cfgSheet.getRange(2, 1, 5, 7).setValues([
      ['APP_NAME', 'HARMONI - HARKON Monitoring dan Informasi', 'Nama Sistem', now, actor, now, actor],
      ['APP_TAGLINE', 'Terintegrasi • Terukur • Transparan • Akuntabel', 'Tagline Sistem', now, actor, now, actor],
      ['SPREADSHEET_ID', ss.getId(), 'ID Spreadsheet Database Utama', now, actor, now, actor],
      ['FOLDER_DB_ID', DB_FOLDER_ID, 'ID Folder Google Drive Database', now, actor, now, actor],
      ['FOLDER_FOTO_ID', PHOTO_FOLDER_ID, 'ID Folder Google Drive Foto', now, actor, now, actor]
    ]);
  }
}

function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('HARKON HARMONI')
    .addItem('Verifikasi 12 Sheet Database', 'setupDatabaseHarkon')
    .addItem('Bentuk Database Baru', 'recreateDatabaseHarkon')
    .addToUi();
}

function ensureSubfolder_(parentFolder, name) {
  var it = parentFolder.getFoldersByName(name);
  while (it.hasNext()) {
    var f = it.next();
    if (!f.isTrashed()) return f;
  }
  return parentFolder.createFolder(name);
}

function getWorkOrderPhotoFolder_(tanggalDDMMYYYY, nomorWo) {
  var parts = String(tanggalDDMMYYYY || '').split('-');
  var now = new Date();
  var dd = ('0' + (parts[0] || now.getDate())).slice(-2);
  var mmNum = parseInt(parts[1] || String(now.getMonth() + 1), 10);
  var yyyy = parts[2] || String(now.getFullYear());
  var monthLabel = BULAN_ID[Math.max(0, Math.min(11, mmNum - 1))];
  var dateFolder = dd + '-' + ('0' + mmNum).slice(-2) + '-' + yyyy;

  var root;
  try {
    root = DriveApp.getFolderById(PHOTO_FOLDER_ID);
  } catch (e) {
    root = ensureSubfolder_(DriveApp.getFolderById(DB_FOLDER_ID), 'FOTO_WORK_ORDER');
  }
  var yF = ensureSubfolder_(root, yyyy);
  var mF = ensureSubfolder_(yF, monthLabel);
  var dF = ensureSubfolder_(mF, dateFolder);
  return ensureSubfolder_(dF, nomorWo);
}

function jsonResponse_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function verifySecret_(secret) {
  if (!secret) return false;
  if (
    DEFAULT_SHARED_SECRET &&
    DEFAULT_SHARED_SECRET !== 'GANTI_DENGAN_SECRET_ANDA' &&
    secret === DEFAULT_SHARED_SECRET
  ) {
    return true;
  }
  var expected = PropertiesService.getScriptProperties().getProperty('SIPEKA_GAS_SECRET');
  return Boolean(expected && secret === expected);
}

function doGet(e) {
  return jsonResponse_({ ok: true, service: 'HARMONI-GAS-BRIDGE' });
}

function doPost(e) {
  try {
    var req = JSON.parse(e.postData.contents || '{}');
    if (!verifySecret_(req.secret)) {
      return jsonResponse_({ ok: false, error: 'Unauthorized GAS secret' });
    }

    var action = req.action;
    if (action === 'ensureDatabase') {
      var info = setupDatabaseHarkon(false, req.spreadsheetId || '');
      return jsonResponse_(info);
    }
    if (action === 'recreateDatabase') {
      var freshInfo = recreateDatabaseHarkon();
      return jsonResponse_(freshInfo);
    }

    var ss = getOrCreateDatabaseSpreadsheet(req.spreadsheetId || '');

    function findSheet_(targetName) {
      var exact = ss.getSheetByName(targetName);
      if (exact) return exact;
      var needle = String(targetName || '').trim().toLowerCase();
      var sheets = ss.getSheets();
      for (var sIdx = 0; sIdx < sheets.length; sIdx++) {
        if (String(sheets[sIdx].getName()).trim().toLowerCase() === needle) {
          return sheets[sIdx];
        }
      }
      return null;
    }

    if (action === 'readSheet') {
      var sh = findSheet_(req.sheetName);
      if (!sh) return jsonResponse_({ ok: true, exists: false, sheetName: req.sheetName, headers: SHEET_SCHEMAS[req.sheetName] || [], rows: [] });
      var values = sh.getDataRange().getValues();
      if (values.length === 0) return jsonResponse_({ ok: true, exists: true, sheetName: sh.getName(), headers: SHEET_SCHEMAS[req.sheetName] || [], rows: [] });
      var headers = values[0];
      var rows = [];
      for (var r = 1; r < values.length; r++) {
        var rowVals = values[r];
        var hasData = false;
        var obj = {};
        var maxCols = Math.max(headers.length, rowVals.length);
        for (var c = 0; c < maxCols; c++) {
          var cellVal = rowVals[c] === undefined || rowVals[c] === null ? '' : String(rowVals[c]);
          if (cellVal.trim() !== '') hasData = true;
          obj['col_' + c] = cellVal;
          var hdrName = c < headers.length ? String(headers[c]).trim() : '';
          if (hdrName) {
            obj[hdrName] = cellVal;
          }
        }
        if (hasData) {
          rows.push(obj);
        }
      }
      return jsonResponse_({ ok: true, exists: true, sheetName: sh.getName(), headers: headers, rows: rows });
    }

    if (action === 'appendRows') {
      var shA = findSheet_(req.sheetName);
      if (!shA) return jsonResponse_({ ok: false, error: 'Sheet tidak ditemukan: ' + req.sheetName });
      var lastColA = Math.max(shA.getLastColumn(), 1);
      var hdrA = shA.getRange(1, 1, 1, lastColA).getValues()[0];
      var itemsA = req.rows || [];
      if (itemsA.length > 0) {
        var mat = itemsA.map(function (obj) {
          return hdrA.map(function (h, idx) {
            var key = String(h).trim();
            if (key && obj[key] !== undefined && obj[key] !== null) return obj[key];
            var colKey = 'col_' + idx;
            if (obj[colKey] !== undefined && obj[colKey] !== null) return obj[colKey];
            return '';
          });
        });
        shA.getRange(shA.getLastRow() + 1, 1, mat.length, hdrA.length).setValues(mat);
      }
      return jsonResponse_({ ok: true });
    }

    if (action === 'updateRowById') {
      var shU = findSheet_(req.sheetName);
      if (!shU) return jsonResponse_({ ok: true, updated: false });
      var valsU = shU.getDataRange().getValues();
      if (valsU.length < 2) return jsonResponse_({ ok: true, updated: false });
      var hdrU = valsU[0];
      var idIdx = -1;
      for (var hU = 0; hU < hdrU.length; hU++) {
        if (String(hdrU[hU]).trim() === String(req.idColumn)) {
          idIdx = hU;
          break;
        }
      }
      if (idIdx === -1) {
        for (var hU2 = 0; hU2 < hdrU.length; hU2++) {
          if (String(hdrU[hU2]).trim().toLowerCase() === String(req.idColumn).toLowerCase()) {
            idIdx = hU2;
            break;
          }
        }
      }
      if (idIdx === -1 && String(req.sheetName).toUpperCase() === 'USER' && hdrU.length > 0) {
        idIdx = 0;
      }
      if (idIdx === -1) return jsonResponse_({ ok: true, updated: false });
      for (var rU = 1; rU < valsU.length; rU++) {
        if (String(valsU[rU][idIdx]).trim() === String(req.idValue).trim()) {
          var maxColsU = Math.max(hdrU.length, valsU[rU].length);
          var rowArr = [];
          for (var cU = 0; cU < maxColsU; cU++) {
            var key = cU < hdrU.length ? String(hdrU[cU]).trim() : '';
            var colKey = 'col_' + cU;
            if (key && Object.prototype.hasOwnProperty.call(req.patch, key)) {
              rowArr.push(req.patch[key]);
            } else if (Object.prototype.hasOwnProperty.call(req.patch, colKey)) {
              rowArr.push(req.patch[colKey]);
            } else {
              rowArr.push(valsU[rU][cU] !== undefined ? valsU[rU][cU] : '');
            }
          }
          shU.getRange(rU + 1, 1, 1, rowArr.length).setValues([rowArr]);
          return jsonResponse_({ ok: true, updated: true });
        }
      }
      return jsonResponse_({ ok: true, updated: false });
    }

    if (action === 'replaceDetailRows') {
      var shR = findSheet_(req.sheetName);
      var valsR = shR.getDataRange().getValues();
      var hdrR = valsR[0];
      var woIdx = hdrR.indexOf('ID_Work_Order');
      var thpIdx = hdrR.indexOf('Tahap');
      for (var rR = valsR.length - 1; rR >= 1; rR--) {
        if (String(valsR[rR][woIdx]) === String(req.idWorkOrder) && String(valsR[rR][thpIdx]) === String(req.tahap)) {
          shR.deleteRow(rR + 1);
        }
      }
      var newItems = req.rows || [];
      if (newItems.length > 0) {
        var matR = newItems.map(function (obj) {
          return hdrR.map(function (h) {
            return obj[h] !== undefined && obj[h] !== null ? obj[h] : '';
          });
        });
        shR.getRange(shR.getLastRow() + 1, 1, matR.length, hdrR.length).setValues(matR);
      }
      return jsonResponse_({ ok: true });
    }

    if (action === 'deleteRowById') {
      var shD = findSheet_(req.sheetName);
      if (!shD) return jsonResponse_({ ok: true, deleted: false });
      var valsD = shD.getDataRange().getValues();
      if (valsD.length < 2) return jsonResponse_({ ok: true, deleted: false });
      var hdrD = valsD[0];
      var idIdxD = -1;
      for (var hD = 0; hD < hdrD.length; hD++) {
        if (String(hdrD[hD]).trim() === String(req.idColumn)) {
          idIdxD = hD;
          break;
        }
      }
      if (idIdxD === -1 && String(req.sheetName).toUpperCase() === 'USER' && hdrD.length > 0) {
        idIdxD = 0;
      }
      if (idIdxD === -1) return jsonResponse_({ ok: true, deleted: false });
      for (var rD = 1; rD < valsD.length; rD++) {
        if (String(valsD[rD][idIdxD]).trim() === String(req.idValue).trim()) {
          shD.deleteRow(rD + 1);
          return jsonResponse_({ ok: true, deleted: true });
        }
      }
      return jsonResponse_({ ok: true, deleted: false });
    }

    if (action === 'ensurePhotoFolder') {
      var folder = getWorkOrderPhotoFolder_(req.tanggal, req.nomorWo);
      return jsonResponse_({ ok: true, folderId: folder.getId() });
    }

    if (action === 'uploadPhoto') {
      var targetFolder = DriveApp.getFolderById(req.folderId);
      var bytes = Utilities.base64Decode(req.base64);
      var blob = Utilities.newBlob(bytes, req.mimeType, req.fileName);
      var uploadedFile = targetFolder.createFile(blob);
      return jsonResponse_({
        ok: true,
        fileId: uploadedFile.getId(),
        webViewLink: uploadedFile.getUrl()
      });
    }

    if (action === 'fetchPhoto') {
      var driveFile = DriveApp.getFileById(req.fileId);
      var fileBlob = driveFile.getBlob();
      return jsonResponse_({
        ok: true,
        base64: Utilities.base64Encode(fileBlob.getBytes()),
        contentType: fileBlob.getContentType(),
        fileName: driveFile.getName()
      });
    }

    return jsonResponse_({ ok: false, error: 'Unknown action: ' + action });
  } catch (err) {
    return jsonResponse_({ ok: false, error: String(err) });
  }
}
`;
}
