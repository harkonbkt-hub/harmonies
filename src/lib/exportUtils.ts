import * as XLSX from 'xlsx';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import type { WorkOrderFull } from '../types/sipeka.ts';
import { formatRupiah } from './format.ts';

function getActiveItems(wo: WorkOrderFull) {
  const pek =
    wo.detailPekerjaanRealisasi.length > 0
      ? wo.detailPekerjaanRealisasi
      : wo.detailPekerjaanAwal;
  const mat =
    wo.detailMaterialRealisasi.length > 0
      ? wo.detailMaterialRealisasi
      : wo.detailMaterialAwal;
  return { pek, mat };
}

export function exportWorkOrdersToExcel(
  workOrders: WorkOrderFull[],
  filenamePrefix = 'Rekap_Realisasi_HARKON'
): void {
  const rows = workOrders.map((wo, idx) => {
    const { pek, mat } = getActiveItems(wo);
    return {
      No: idx + 1,
      'ID Work Order': wo.idWorkOrder,
      'Nomor WO': wo.nomorWo,
      Team: wo.namaTim,
      Hari: wo.hari,
      Tanggal: wo.tanggal,
      'Judul Work Order': wo.judulWorkOrder,
      ULP: wo.namaUlp,
      Penyulang: wo.namaPenyulang || '-',
      Lokasi: wo.lokasi,
      'Jenis Pekerjaan': wo.jenisPekerjaan || '-',
      'Rincian Pekerjaan':
        pek.map((p) => `${p.namaJenisPekerjaan}`).join('; ') || '-',
      'Volume Pekerjaan':
        pek.map((p) => `${p.volume} ${p.satuan}`).join('; ') || '-',
      'Harga Satuan Pekerjaan':
        pek.map((p) => formatRupiah(p.hargaSatuanSnapshot)).join('; ') || '-',
      'Total Harga Pekerjaan': wo.totalHargaPekerjaan,
      Material: mat.map((m) => `${m.namaMaterial}`).join('; ') || '-',
      'Volume Material':
        mat.map((m) => `${m.volume} ${m.satuan}`).join('; ') || '-',
      'Harga Material':
        mat.map((m) => formatRupiah(m.hargaSatuanSnapshot)).join('; ') || '-',
      'Total Harga Material': wo.totalHargaMaterial,
      'Total Realisasi': wo.totalRealisasi,
      Status: wo.status,
      Keterangan: wo.realisasi?.keteranganRealisasi || wo.keterangan || '-',
    };
  });

  const ws = XLSX.utils.json_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Realisasi HARKON');
  const dateTag = new Date().toISOString().slice(0, 10);
  XLSX.writeFile(wb, `${filenamePrefix}_${dateTag}.xlsx`);
}

export function exportWorkOrdersToPdf(
  workOrders: WorkOrderFull[],
  title = 'HARMONI - LAPORAN REALISASI PEKERJAAN HARKON'
): void {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  doc.setFontSize(13);
  doc.setTextColor(11, 31, 58);
  doc.text(title, 14, 14);
  doc.setFontSize(9);
  doc.setTextColor(71, 85, 105);
  doc.text(
    `Dicetak pada: ${new Date().toLocaleString('id-ID')} | Total Data: ${
      workOrders.length
    } Work Order`,
    14,
    20
  );

  const totalAll = workOrders.reduce((acc, w) => acc + (w.totalRealisasi || 0), 0);

  const body = workOrders.map((wo, idx) => {
    const { pek, mat } = getActiveItems(wo);
    return [
      idx + 1,
      wo.nomorWo,
      wo.namaTim,
      `${wo.hari}, ${wo.tanggal}`,
      wo.judulWorkOrder,
      wo.namaPenyulang ? `${wo.namaUlp} / ${wo.namaPenyulang}` : wo.namaUlp,
      wo.lokasi,
      wo.jenisPekerjaan || '-',
      pek
        .map((p) => `${p.namaJenisPekerjaan} (${p.volume} ${p.satuan})`)
        .join('\n') || '-',
      mat
        .map((m) => `${m.namaMaterial} (${m.volume} ${m.satuan})`)
        .join('\n') || '-',
      formatRupiah(wo.totalHargaPekerjaan),
      formatRupiah(wo.totalHargaMaterial),
      formatRupiah(wo.totalRealisasi),
      wo.status,
    ];
  });

  autoTable(doc, {
    startY: 24,
    head: [
      [
        'No',
        'No. WO',
        'Team',
        'Hari/Tgl',
        'Judul Work Order',
        'ULP / Penyulang',
        'Lokasi',
        'Jenis Pek.',
        'Pekerjaan',
        'Material',
        'Total Pek.',
        'Total Mat.',
        'Total Realisasi',
        'Status',
      ],
    ],
    body,
    styles: { fontSize: 7, cellPadding: 1.8, overflow: 'linebreak' },
    headStyles: { fillColor: [11, 31, 58], textColor: 255, fontSize: 7 },
    columnStyles: {
      0: { cellWidth: 8, halign: 'center' },
      10: { halign: 'right' },
      11: { halign: 'right' },
      12: { halign: 'right', fontStyle: 'bold' },
    },
  });

  const finalY =
    (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable
      ?.finalY || 180;
  doc.setFontSize(10);
  doc.setTextColor(11, 31, 58);
  doc.text(
    `GRAND TOTAL REALISASI: ${formatRupiah(totalAll)}`,
    14,
    Math.min(finalY + 8, 198)
  );

  const dateTag = new Date().toISOString().slice(0, 10);
  doc.save(`Laporan_Realisasi_HARKON_${dateTag}.pdf`);
}
