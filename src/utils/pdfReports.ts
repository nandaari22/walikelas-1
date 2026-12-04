import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { deriveStudentMonthPaymentFromCash } from '../shared/duesCalculator';
import type {
  AttendanceRecord,
  CashTransaction,
  ClassSettings,
  Student,
} from '../shared/types';
import { formatDateId, formatMonthId, formatRupiah } from './formatters';

type AutoTableDoc = jsPDF & {
  lastAutoTable?: {
    finalY: number;
  };
};

function getFinalY(doc: AutoTableDoc, fallback: number): number {
  return doc.lastAutoTable?.finalY ?? fallback;
}

function drawReportHeader(
  doc: jsPDF,
  params: {
    title: string;
    subtitle: string;
    month: string;
    periodLabel?: string;
    settings: ClassSettings;
    printedDate?: string;
  }
): number {
  const {
    title,
    subtitle,
    month,
    periodLabel,
    settings,
    printedDate = new Date().toISOString().slice(0, 10),
  } = params;
  const pageWidth = doc.internal.pageSize.getWidth();

  // Top navy header accent
  doc.setFillColor(15, 23, 42); // slate-900
  doc.rect(0, 0, pageWidth, 8, 'F');

  doc.setTextColor(37, 99, 235); // blue-600
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.text(
    `${settings.schoolName.toUpperCase()}  ·  KELAS ${settings.className.toUpperCase()}  ·  TA ${settings.academicYear}`,
    14,
    18
  );

  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.text(title, 14, 26);

  doc.setTextColor(71, 85, 105); // slate-600
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.text(subtitle, 14, 32);

  doc.setFontSize(8.5);
  doc.text(
    `Periode: ${periodLabel || formatMonthId(month)}   |   Wali Kelas: ${settings.homeroomTeacher}   |   Dicetak: ${formatDateId(printedDate)}`,
    14,
    38
  );

  doc.setDrawColor(203, 213, 225); // slate-300
  doc.setLineWidth(0.4);
  doc.line(14, 42, pageWidth - 14, 42);

  return 48;
}

function drawSignatureBlock(
  doc: AutoTableDoc,
  startY: number,
  options: {
    leftTitle: string;
    leftSubtitle?: string;
    leftName: string;
    rightTitle: string;
    rightSubtitle?: string;
    rightName: string;
    dateLabel?: string;
  }
): void {
  const pageHeight = doc.internal.pageSize.getHeight();
  const pageWidth = doc.internal.pageSize.getWidth();
  let y = startY + 10;

  if (y + 38 > pageHeight - 14) {
    doc.addPage();
    y = 22;
  }

  const leftX = 24;
  const rightX = pageWidth - 82;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(71, 85, 105);

  if (options.dateLabel) {
    doc.text(options.dateLabel, rightX, y);
  }
  y += 5;

  doc.text(options.leftTitle, leftX, y);
  doc.text(options.rightTitle, rightX, y);

  if (options.leftSubtitle || options.rightSubtitle) {
    y += 4.5;
    if (options.leftSubtitle) doc.text(options.leftSubtitle, leftX, y);
    if (options.rightSubtitle) doc.text(options.rightSubtitle, rightX, y);
  }

  y += 22;
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(15, 23, 42);
  doc.text(options.leftName, leftX, y);
  doc.text(options.rightName, rightX, y);
}

function appendPageNumbers(doc: jsPDF): void {
  const totalPages = doc.getNumberOfPages();
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  for (let i = 1; i <= totalPages; i++) {
    doc.setPage(i);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(148, 163, 184);
    doc.text(
      `Dokumen Administrasi RuangKelas  ·  Halaman ${i} dari ${totalPages}`,
      pageWidth / 2,
      pageHeight - 8,
      { align: 'center' }
    );
  }
}

function renderFinancialSections(
  doc: AutoTableDoc,
  params: {
    month: string;
    settings: ClassSettings;
    students: Student[];
    transactions: CashTransaction[];
  }
): void {
  const { month, settings, students, transactions } = params;
  let y = drawReportHeader(doc, {
    title: 'LAPORAN KEUANGAN KAS KELAS BULANAN',
    subtitle: 'Rekapitulasi mutasi kas masuk/keluar, saldo akhir, dan status iuran siswa',
    month,
    settings,
  });

  // Sort chronologically to compute opening & closing balances accurately
  const sortedAsc = [...transactions].sort((a, b) => {
    if (a.date !== b.date) return a.date.localeCompare(b.date);
    return a.createdAt.localeCompare(b.createdAt);
  });

  let openingBalance = 0;
  let running = 0;
  const monthTxs: Array<CashTransaction & { runningBalance: number }> = [];
  let monthIn = 0;
  let monthOut = 0;

  for (const tx of sortedAsc) {
    const delta = tx.type === 'masuk' ? tx.amount : -tx.amount;
    if (tx.date.slice(0, 7) < month) {
      openingBalance += delta;
      running += delta;
    } else if (tx.date.startsWith(month)) {
      running += delta;
      if (tx.type === 'masuk') monthIn += tx.amount;
      else monthOut += tx.amount;
      monthTxs.push({ ...tx, runningBalance: running });
    }
  }
  const closingBalance = openingBalance + monthIn - monthOut;

  // Section 1: Summary KPI Table
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(15, 23, 42);
  doc.text('1. Ringkasan Keuangan Bulan Ini', 14, y);

  autoTable(doc, {
    startY: y + 3,
    head: [['Saldo Awal Bulan', 'Total Pemasukan', 'Total Pengeluaran', 'Selisih Bersih', 'Saldo Akhir Bulan']],
    body: [[
      formatRupiah(openingBalance),
      `+${formatRupiah(monthIn)}`,
      `-${formatRupiah(monthOut)}`,
      `${monthIn - monthOut >= 0 ? '+' : ''}${formatRupiah(monthIn - monthOut)}`,
      formatRupiah(closingBalance),
    ]],
    theme: 'grid',
    headStyles: {
      fillColor: [241, 245, 249],
      textColor: [51, 65, 85],
      fontStyle: 'bold',
      fontSize: 8.5,
      halign: 'right',
    },
    bodyStyles: {
      fontSize: 9.5,
      fontStyle: 'bold',
      textColor: [15, 23, 42],
      halign: 'right',
    },
    margin: { left: 14, right: 14 },
  });

  y = getFinalY(doc, y + 20) + 8;

  // Section 2: Category breakdown
  const catMap = new Map<string, { type: 'masuk' | 'keluar'; amount: number; count: number }>();
  for (const tx of monthTxs) {
    const key = `${tx.type}|${tx.category}`;
    const curr = catMap.get(key) || { type: tx.type, amount: 0, count: 0 };
    curr.amount += tx.amount;
    curr.count += 1;
    catMap.set(key, curr);
  }
  const catRows = Array.from(catMap.entries()).map(([key, val]) => {
    const [, category] = key.split('|');
    return [
      category,
      val.type === 'masuk' ? 'Pemasukan' : 'Pengeluaran',
      `${val.count} transaksi`,
      val.type === 'masuk' ? `+${formatRupiah(val.amount)}` : `-${formatRupiah(val.amount)}`,
    ];
  });

  if (catRows.length > 0) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(15, 23, 42);
    doc.text('2. Rekapitulasi per Pos / Kategori', 14, y);

    autoTable(doc, {
      startY: y + 3,
      head: [['Pos / Kategori', 'Jenis', 'Frekuensi', 'Total Nominal']],
      body: catRows,
      theme: 'striped',
      headStyles: { fillColor: [30, 41, 59], textColor: [255, 255, 255], fontSize: 8.5 },
      bodyStyles: { fontSize: 8.5, textColor: [30, 41, 59] },
      columnStyles: {
        2: { halign: 'center' },
        3: { halign: 'right', fontStyle: 'bold' },
      },
      margin: { left: 14, right: 14 },
    });

    y = getFinalY(doc, y + 24) + 8;
  }

  // Section 3: Detailed Ledger Table
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(15, 23, 42);
  doc.text(`3. Rincian Buku Kas (${monthTxs.length} Transaksi)`, 14, y);

  autoTable(doc, {
    startY: y + 3,
    head: [['No', 'Tanggal', 'Kategori', 'Keterangan', 'Masuk', 'Keluar', 'Saldo']],
    body:
      monthTxs.length > 0
        ? monthTxs.map((tx, idx) => [
            String(idx + 1),
            formatDateId(tx.date),
            tx.category,
            tx.description,
            tx.type === 'masuk' ? formatRupiah(tx.amount) : '-',
            tx.type === 'keluar' ? formatRupiah(tx.amount) : '-',
            formatRupiah(tx.runningBalance),
          ])
        : [['-', '-', '-', 'Belum ada transaksi pada bulan ini.', '-', '-', formatRupiah(openingBalance)]],
    foot:
      monthTxs.length > 0
        ? [['', '', '', 'TOTAL MUTASI PERIODE INI', `+${formatRupiah(monthIn)}`, `-${formatRupiah(monthOut)}`, formatRupiah(closingBalance)]]
        : undefined,
    theme: 'grid',
    headStyles: { fillColor: [30, 41, 59], textColor: [255, 255, 255], fontSize: 8 },
    bodyStyles: { fontSize: 7.8, textColor: [30, 41, 59] },
    footStyles: { fillColor: [241, 245, 249], textColor: [15, 23, 42], fontStyle: 'bold', fontSize: 8 },
    columnStyles: {
      0: { cellWidth: 9, halign: 'center' },
      1: { cellWidth: 25 },
      2: { cellWidth: 28 },
      4: { halign: 'right', cellWidth: 22 },
      5: { halign: 'right', cellWidth: 22 },
      6: { halign: 'right', cellWidth: 24, fontStyle: 'bold' },
    },
    margin: { left: 14, right: 14 },
  });

  y = getFinalY(doc, y + 30) + 8;

  // Section 4: Monthly Dues Status Recap per Student (derived from Kas Kelas)
  if (y + 30 > doc.internal.pageSize.getHeight() - 20) {
    doc.addPage();
    y = 20;
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(15, 23, 42);
  doc.text(`4. Rekap Status Iuran Kas Siswa (${formatMonthId(month)})`, 14, y);

  const sortedStudents = [...students].sort((a, b) => a.absenNo - b.absenNo);
  const duesRows = sortedStudents.map((s) => {
    const derived = deriveStudentMonthPaymentFromCash({
      studentId: s.id,
      month,
      monthlyDueAmount: settings.monthlyDueAmount,
      transactions,
    });
    return [
      String(s.absenNo).padStart(2, '0'),
      s.nis,
      s.name,
      `${derived.paidWeeks.length} minggu`,
      formatRupiah(derived.paidAmount),
      derived.status === 'lunas' ? 'Sudah Membayar' : 'Belum Membayar',
    ];
  });

  autoTable(doc, {
    startY: y + 3,
    head: [['No', 'NIS', 'Nama Siswa', 'Terbayar', 'Nominal Masuk', 'Status']],
    body: duesRows,
    theme: 'striped',
    headStyles: { fillColor: [30, 41, 59], textColor: [255, 255, 255], fontSize: 8 },
    bodyStyles: { fontSize: 8, textColor: [30, 41, 59] },
    columnStyles: {
      0: { cellWidth: 10, halign: 'center' },
      1: { cellWidth: 24 },
      3: { cellWidth: 22, halign: 'center' },
      4: { cellWidth: 28, halign: 'right' },
      5: { cellWidth: 32, fontStyle: 'bold' },
    },
    didParseCell(data) {
      if (data.section === 'body' && data.column.index === 5) {
        const val = String(data.cell.raw || '');
        data.cell.styles.textColor = val === 'Sudah Membayar' ? [4, 120, 87] : [185, 28, 28];
      }
    },
    margin: { left: 14, right: 14 },
  });

  const endY = getFinalY(doc, y + 40);
  drawSignatureBlock(doc, endY, {
    dateLabel: `Bandung, ${formatDateId('2026-11-29')}`,
    leftTitle: 'Bendahara Kelas,',
    leftName: settings.treasurerName,
    rightTitle: `Mengetahui, Wali Kelas ${settings.className},`,
    rightName: settings.homeroomTeacher,
  });
}

function renderAttendanceSections(
  doc: AutoTableDoc,
  params: {
    month: string;
    settings: ClassSettings;
    students: Student[];
    attendanceRecords: AttendanceRecord[];
  }
): void {
  const { month, settings, students, attendanceRecords } = params;
  let y = drawReportHeader(doc, {
    title: 'RINGKASAN KEHADIRAN SISWA BULANAN',
    subtitle: 'Rekapitulasi absensi harian, persentase kehadiran siswa, dan catatan ketidakhadiran',
    month,
    settings,
  });

  const monthRecords = attendanceRecords.filter((r) => r.date.startsWith(month));
  const schoolDaysSet = new Set(monthRecords.map((r) => r.date));
  const totalHadir = monthRecords.filter((r) => r.status === 'hadir').length;
  const totalSakit = monthRecords.filter((r) => r.status === 'sakit').length;
  const totalIzin = monthRecords.filter((r) => r.status === 'izin').length;
  const totalAlpha = monthRecords.filter((r) => r.status === 'alpha').length;
  const totalAll = monthRecords.length;
  const overallRate = totalAll > 0 ? ((totalHadir / totalAll) * 100).toFixed(1) : '100.0';

  // Section 1: Summary KPI Table
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(15, 23, 42);
  doc.text('1. Ringkasan Statistik Kehadiran Kelas', 14, y);

  autoTable(doc, {
    startY: y + 3,
    head: [['Hari Efektif Tercatat', 'Persentase Hadir', 'Hadir (H)', 'Sakit (S)', 'Izin (I)', 'Alpha (A)']],
    body: [[
      `${schoolDaysSet.size} Hari`,
      `${overallRate}%`,
      String(totalHadir),
      String(totalSakit),
      String(totalIzin),
      String(totalAlpha),
    ]],
    theme: 'grid',
    headStyles: {
      fillColor: [241, 245, 249],
      textColor: [51, 65, 85],
      fontStyle: 'bold',
      fontSize: 8.5,
      halign: 'center',
    },
    bodyStyles: {
      fontSize: 9.5,
      fontStyle: 'bold',
      textColor: [15, 23, 42],
      halign: 'center',
    },
    margin: { left: 14, right: 14 },
  });

  y = getFinalY(doc, y + 20) + 8;

  // Section 2: Per-Student Attendance Table
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(15, 23, 42);
  doc.text(`2. Rekapitulasi Kehadiran Per Siswa (${formatMonthId(month)})`, 14, y);

  const sortedStudents = [...students].sort((a, b) => a.absenNo - b.absenNo);
  const studentRows = sortedStudents.map((s) => {
    const recs = monthRecords.filter((r) => r.studentId === s.id);
    const h = recs.filter((r) => r.status === 'hadir').length;
    const sk = recs.filter((r) => r.status === 'sakit').length;
    const iz = recs.filter((r) => r.status === 'izin').length;
    const al = recs.filter((r) => r.status === 'alpha').length;
    const tot = recs.length;
    const pct = tot > 0 ? `${((h / tot) * 100).toFixed(1)}%` : '—';
    const note =
      al > 0
        ? `Perlu pembinaan (${al} Alpha)`
        : sk + iz >= 3
        ? 'Pantau ketidakhadiran'
        : 'Baik';
    return [
      String(s.absenNo).padStart(2, '0'),
      s.nis,
      s.name,
      s.gender,
      String(h),
      String(sk),
      String(iz),
      String(al),
      pct,
      note,
    ];
  });

  autoTable(doc, {
    startY: y + 3,
    head: [['No', 'NIS', 'Nama Siswa', 'L/P', 'H', 'S', 'I', 'A', '% Hadir', 'Catatan']],
    body: studentRows,
    theme: 'striped',
    headStyles: { fillColor: [30, 41, 59], textColor: [255, 255, 255], fontSize: 8 },
    bodyStyles: { fontSize: 7.8, textColor: [30, 41, 59] },
    columnStyles: {
      0: { cellWidth: 9, halign: 'center' },
      1: { cellWidth: 21 },
      3: { cellWidth: 10, halign: 'center' },
      4: { cellWidth: 10, halign: 'center' },
      5: { cellWidth: 10, halign: 'center' },
      6: { cellWidth: 10, halign: 'center' },
      7: { cellWidth: 10, halign: 'center', fontStyle: 'bold' },
      8: { cellWidth: 17, halign: 'right', fontStyle: 'bold' },
      9: { cellWidth: 34 },
    },
    didParseCell(data) {
      if (data.section === 'body' && data.column.index === 7) {
        const val = Number(data.cell.raw);
        if (val > 0) data.cell.styles.textColor = [185, 28, 28];
      }
      if (data.section === 'body' && data.column.index === 9) {
        const val = String(data.cell.raw || '');
        if (val.includes('Alpha')) data.cell.styles.textColor = [185, 28, 28];
      }
    },
    margin: { left: 14, right: 14 },
  });

  y = getFinalY(doc, y + 30) + 8;

  // Section 3: Detailed Absence Log & Supporting Proof
  const studentMap = new Map(students.map((s) => [s.id, s]));
  const absences = monthRecords
    .filter((r) => r.status !== 'hadir')
    .sort((a, b) => b.date.localeCompare(a.date));

  if (y + 30 > doc.internal.pageSize.getHeight() - 20) {
    doc.addPage();
    y = 20;
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(15, 23, 42);
  doc.text(`3. Daftar Rinci Ketidakhadiran & Bukti Surat (${absences.length} Kejadian)`, 14, y);

  const statusLabel: Record<string, string> = {
    sakit: 'Sakit',
    izin: 'Izin',
    alpha: 'Alpha',
  };

  autoTable(doc, {
    startY: y + 3,
    head: [['Tanggal', 'Nama Siswa', 'Status', 'Keterangan / Alasan', 'Bukti Surat / Foto']],
    body:
      absences.length > 0
        ? absences.map((rec) => [
            formatDateId(rec.date),
            studentMap.get(rec.studentId)?.name || 'Siswa',
            statusLabel[rec.status] || rec.status,
            rec.reason || '—',
            rec.proofUrl ? rec.proofFileName || 'Terlampir' : 'Tanpa lampiran',
          ])
        : [['—', 'Tidak ada siswa yang tercatat tidak masuk pada bulan ini.', '—', '—', '—']],
    theme: 'grid',
    headStyles: { fillColor: [30, 41, 59], textColor: [255, 255, 255], fontSize: 8 },
    bodyStyles: { fontSize: 7.8, textColor: [30, 41, 59] },
    columnStyles: {
      0: { cellWidth: 28 },
      1: { cellWidth: 40 },
      2: { cellWidth: 16, halign: 'center', fontStyle: 'bold' },
      4: { cellWidth: 34 },
    },
    didParseCell(data) {
      if (data.section === 'body' && data.column.index === 2) {
        const val = String(data.cell.raw || '');
        if (val === 'Alpha') data.cell.styles.textColor = [185, 28, 28];
        else if (val === 'Sakit') data.cell.styles.textColor = [3, 105, 161];
        else if (val === 'Izin') data.cell.styles.textColor = [180, 83, 9];
      }
    },
    margin: { left: 14, right: 14 },
  });

  const endY = getFinalY(doc, y + 40);
  drawSignatureBlock(doc, endY, {
    dateLabel: `Bandung, ${formatDateId('2026-11-29')}`,
    leftTitle: 'Mengetahui,',
    leftSubtitle: 'Kepala Sekolah / Wakasek Kesiswaan',
    leftName: '( ____________________________ )',
    rightTitle: `Wali Kelas ${settings.className},`,
    rightName: settings.homeroomTeacher,
  });
}

export function downloadMonthlyFinancialPdf(params: {
  month: string;
  settings: ClassSettings;
  students: Student[];
  transactions: CashTransaction[];
}): void {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' }) as AutoTableDoc;
  renderFinancialSections(doc, params);
  appendPageNumbers(doc);
  const safeClass = params.settings.className.replace(/\s+/g, '-');
  doc.save(`Laporan-Keuangan-${safeClass}-${params.month}.pdf`);
}

export function downloadMonthlyAttendancePdf(params: {
  month: string;
  settings: ClassSettings;
  students: Student[];
  attendanceRecords: AttendanceRecord[];
}): void {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' }) as AutoTableDoc;
  renderAttendanceSections(doc, params);
  appendPageNumbers(doc);
  const safeClass = params.settings.className.replace(/\s+/g, '-');
  doc.save(`Ringkasan-Kehadiran-${safeClass}-${params.month}.pdf`);
}

export function downloadAnnualAttendancePdf(params: {
  academicYearLabel: string;
  periodType: 'semester1' | 'semester2' | 'tahunan';
  periodLabel: string;
  months: string[];
  settings: ClassSettings;
  students: Student[];
  attendanceRecords: AttendanceRecord[];
}): void {
  const { academicYearLabel, periodType, periodLabel, months, settings, students, attendanceRecords } = params;
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' }) as AutoTableDoc;
  const monthSet = new Set(months);
  const periodRecords = attendanceRecords.filter((r) => monthSet.has(r.date.slice(0, 7)));

  let y = drawReportHeader(doc, {
    title: 'REKAPITULASI KEHADIRAN SISWA TAHUNAN',
    subtitle: `${periodLabel} · Tahun Ajaran ${academicYearLabel}`,
    month: months[0] || academicYearLabel,
    periodLabel: `${periodLabel} (TA ${academicYearLabel})`,
    settings,
  });

  const schoolDaysSet = new Set(periodRecords.map((r) => r.date));
  const totalHadir = periodRecords.filter((r) => r.status === 'hadir').length;
  const totalSakit = periodRecords.filter((r) => r.status === 'sakit').length;
  const totalIzin = periodRecords.filter((r) => r.status === 'izin').length;
  const totalAlpha = periodRecords.filter((r) => r.status === 'alpha').length;
  const totalAll = periodRecords.length;
  const overallRate = totalAll > 0 ? ((totalHadir / totalAll) * 100).toFixed(1) : '100.0';

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(15, 23, 42);
  doc.text('1. Ringkasan Statistik Kehadiran Periode', 14, y);

  autoTable(doc, {
    startY: y + 3,
    head: [['Hari Efektif Tercatat', 'Persentase Hadir', 'Hadir (H)', 'Sakit (S)', 'Izin (I)', 'Alpha (A)']],
    body: [[
      `${schoolDaysSet.size} Hari`,
      `${overallRate}%`,
      String(totalHadir),
      String(totalSakit),
      String(totalIzin),
      String(totalAlpha),
    ]],
    theme: 'grid',
    headStyles: {
      fillColor: [241, 245, 249],
      textColor: [51, 65, 85],
      fontStyle: 'bold',
      fontSize: 8.5,
      halign: 'center',
    },
    bodyStyles: {
      fontSize: 9.5,
      fontStyle: 'bold',
      textColor: [15, 23, 42],
      halign: 'center',
    },
    margin: { left: 14, right: 14 },
  });

  y = getFinalY(doc, y + 20) + 8;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(15, 23, 42);
  doc.text('2. Rekapitulasi Bulanan Kelas', 14, y);

  autoTable(doc, {
    startY: y + 3,
    head: [['Bulan', 'Hari Tercatat', 'Hadir', 'Sakit', 'Izin', 'Alpha', 'Total Tidak Masuk']],
    body: months.map((m) => {
      const mRecs = periodRecords.filter((r) => r.date.startsWith(m));
      const days = new Set(mRecs.map((r) => r.date)).size;
      const h = mRecs.filter((r) => r.status === 'hadir').length;
      const s = mRecs.filter((r) => r.status === 'sakit').length;
      const i = mRecs.filter((r) => r.status === 'izin').length;
      const a = mRecs.filter((r) => r.status === 'alpha').length;
      return [
        formatMonthId(m),
        `${days} hari`,
        String(h),
        String(s),
        String(i),
        String(a),
        String(s + i + a),
      ];
    }),
    theme: 'striped',
    headStyles: { fillColor: [30, 41, 59], textColor: [255, 255, 255], fontSize: 8 },
    bodyStyles: { fontSize: 8, textColor: [30, 41, 59] },
    columnStyles: {
      1: { halign: 'center' },
      2: { halign: 'center' },
      3: { halign: 'center' },
      4: { halign: 'center' },
      5: { halign: 'center', fontStyle: 'bold' },
      6: { halign: 'center', fontStyle: 'bold' },
    },
    margin: { left: 14, right: 14 },
  });

  y = getFinalY(doc, y + 30) + 8;
  if (y + 35 > doc.internal.pageSize.getHeight() - 20) {
    doc.addPage();
    y = 20;
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(15, 23, 42);
  doc.text(`3. Rekapitulasi Kehadiran Per Siswa (${periodLabel})`, 14, y);

  const sortedStudents = [...students].sort((a, b) => a.absenNo - b.absenNo);
  const studentRows = sortedStudents.map((st) => {
    const recs = periodRecords.filter((r) => r.studentId === st.id);
    const h = recs.filter((r) => r.status === 'hadir').length;
    const sk = recs.filter((r) => r.status === 'sakit').length;
    const iz = recs.filter((r) => r.status === 'izin').length;
    const al = recs.filter((r) => r.status === 'alpha').length;
    const totAbsent = sk + iz + al;
    const tot = recs.length;
    const pct = tot > 0 ? `${((h / tot) * 100).toFixed(1)}%` : '—';
    return [
      String(st.absenNo).padStart(2, '0'),
      st.nis,
      st.name,
      st.gender,
      String(h),
      String(sk),
      String(iz),
      String(al),
      String(totAbsent),
      pct,
    ];
  });

  autoTable(doc, {
    startY: y + 3,
    head: [['No', 'NIS', 'Nama Siswa', 'L/P', 'H', 'S', 'I', 'A', 'Total Absen', '% Hadir']],
    body: studentRows,
    theme: 'striped',
    headStyles: { fillColor: [30, 41, 59], textColor: [255, 255, 255], fontSize: 8 },
    bodyStyles: { fontSize: 7.8, textColor: [30, 41, 59] },
    columnStyles: {
      0: { cellWidth: 9, halign: 'center' },
      1: { cellWidth: 21 },
      3: { cellWidth: 10, halign: 'center' },
      4: { cellWidth: 10, halign: 'center' },
      5: { cellWidth: 10, halign: 'center' },
      6: { cellWidth: 10, halign: 'center' },
      7: { cellWidth: 10, halign: 'center', fontStyle: 'bold' },
      8: { cellWidth: 20, halign: 'center', fontStyle: 'bold' },
      9: { cellWidth: 18, halign: 'right', fontStyle: 'bold' },
    },
    didParseCell(data) {
      if (data.section === 'body' && data.column.index === 7) {
        const val = Number(data.cell.raw);
        if (val > 0) data.cell.styles.textColor = [185, 28, 28];
      }
    },
    margin: { left: 14, right: 14 },
  });

  const endY = getFinalY(doc, y + 40);
  drawSignatureBlock(doc, endY, {
    dateLabel: `Dicetak, ${formatDateId(new Date().toISOString().slice(0, 10))}`,
    leftTitle: 'Mengetahui,',
    leftSubtitle: 'Kepala Sekolah / Wakasek Kesiswaan',
    leftName: '( ____________________________ )',
    rightTitle: `Wali Kelas ${settings.className},`,
    rightName: settings.homeroomTeacher,
  });

  appendPageNumbers(doc);
  const safeClass = settings.className.replace(/\s+/g, '-');
  const safeYear = academicYearLabel.replace(/[^\d]+/g, '-');
  doc.save(`Rekap-Kehadiran-${periodType}-${safeClass}-${safeYear}.pdf`);
}

export function downloadCombinedAdminPdf(params: {
  month: string;
  settings: ClassSettings;
  students: Student[];
  transactions: CashTransaction[];
  attendanceRecords: AttendanceRecord[];
}): void {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' }) as AutoTableDoc;
  renderFinancialSections(doc, {
    month: params.month,
    settings: params.settings,
    students: params.students,
    transactions: params.transactions,
  });
  doc.addPage();
  renderAttendanceSections(doc, {
    month: params.month,
    settings: params.settings,
    students: params.students,
    attendanceRecords: params.attendanceRecords,
  });
  appendPageNumbers(doc);
  const safeClass = params.settings.className.replace(/\s+/g, '-');
  doc.save(`Laporan-Administrasi-Kelas-${safeClass}-${params.month}.pdf`);
}
