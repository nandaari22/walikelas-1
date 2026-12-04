import type {
  AttendanceRecord,
  CashTransaction,
  ClassDatabase,
  MonthlyDueRecord,
  Student,
} from '../src/shared/types.ts';

const SAMPLE_PROOF_URL = '/src/assets/images/sample_surat_sakit_1795949500945.jpg';

const STUDENTS: Student[] = [
  { id: 'std-01', absenNo: 1, nis: '25261001', name: 'Aditya Pratama Wijaya', gender: 'L', phone: '6281223401001', parentPhone: '628112201001', role: 'Ketua Kelas' },
  { id: 'std-02', absenNo: 2, nis: '25261002', name: 'Aisyah Nurul Hidayah', gender: 'P', phone: '6281223401002', parentPhone: '628112201002' },
  { id: 'std-03', absenNo: 3, nis: '25261003', name: 'Bagas Maulana Saputra', gender: 'L', phone: '6281223401003', parentPhone: '628112201003' },
  { id: 'std-04', absenNo: 4, nis: '25261004', name: 'Bintang Ramadhan Kusuma', gender: 'L', phone: '6281223401004', parentPhone: '628112201004' },
  { id: 'std-05', absenNo: 5, nis: '25261005', name: 'Citra Dewi Lestari', gender: 'P', phone: '6281223401005', parentPhone: '628112201005', role: 'Sekretaris' },
  { id: 'std-06', absenNo: 6, nis: '25261006', name: 'Dimas Arya Nugroho', gender: 'L', phone: '6281223401006', parentPhone: '628112201006' },
  { id: 'std-07', absenNo: 7, nis: '25261007', name: 'Dina Amelia Putri', gender: 'P', phone: '6281223401007', parentPhone: '628112201007' },
  { id: 'std-08', absenNo: 8, nis: '25261008', name: 'Eka Prasetya Utama', gender: 'L', phone: '6281223401008', parentPhone: '628112201008' },
  { id: 'std-09', absenNo: 9, nis: '25261009', name: 'Farah Nabila Azzahra', gender: 'P', phone: '6281223401009', parentPhone: '628112201009' },
  { id: 'std-10', absenNo: 10, nis: '25261010', name: 'GalihPermana Putra', gender: 'L', phone: '6281223401010', parentPhone: '628112201010' },
  { id: 'std-11', absenNo: 11, nis: '25261011', name: 'Hana Kartika Sari', gender: 'P', phone: '6281223401011', parentPhone: '628112201011' },
  { id: 'std-12', absenNo: 12, nis: '25261012', name: 'Ilham Fajar Setiawan', gender: 'L', phone: '6281223401012', parentPhone: '628112201012' },
  { id: 'std-13', absenNo: 13, nis: '25261013', name: 'Intan Permata Salsabila', gender: 'P', phone: '6281223401013', parentPhone: '628112201013' },
  { id: 'std-14', absenNo: 14, nis: '25261014', name: 'Kevin Anggara Pratama', gender: 'L', phone: '6281223401014', parentPhone: '628112201014' },
  { id: 'std-15', absenNo: 15, nis: '25261015', name: 'Larasati Puspita Ningrum', gender: 'P', phone: '6281223401015', parentPhone: '628112201015' },
  { id: 'std-16', absenNo: 16, nis: '25261016', name: 'Muhammad Rizky Fauzan', gender: 'L', phone: '6281223401016', parentPhone: '628112201016' },
  { id: 'std-17', absenNo: 17, nis: '25261017', name: 'Nadia Putri Azzahra', gender: 'P', phone: '6281223401017', parentPhone: '628112201017', role: 'Bendahara' },
  { id: 'std-18', absenNo: 18, nis: '25261018', name: 'Naufal Hakim Alamsyah', gender: 'L', phone: '6281223401018', parentPhone: '628112201018' },
  { id: 'std-19', absenNo: 19, nis: '25261019', name: 'Putri Maharani Oktavia', gender: 'P', phone: '6281223401019', parentPhone: '628112201019' },
  { id: 'std-20', absenNo: 20, nis: '25261020', name: 'Rafi Akbar Hermawan', gender: 'L', phone: '6281223401020', parentPhone: '628112201020' },
  { id: 'std-21', absenNo: 21, nis: '25261021', name: 'Salsa Bila Khairunnisa', gender: 'P', phone: '6281223401021', parentPhone: '628112201021' },
  { id: 'std-22', absenNo: 22, nis: '25261022', name: 'Tegar Wahyu Kurniawan', gender: 'L', phone: '6281223401022', parentPhone: '628112201022' },
  { id: 'std-23', absenNo: 23, nis: '25261023', name: 'Vina Safitri Wulandari', gender: 'P', phone: '6281223401023', parentPhone: '628112201023' },
  { id: 'std-24', absenNo: 24, nis: '25261024', name: 'Zahra Alifia Rahmawati', gender: 'P', phone: '6281223401024', parentPhone: '628112201024' },
];

// Fix minor spacing typo in Galih Permana Putra
STUDENTS[9].name = 'Galih Permana Putra';

function buildMonthlyDues(): MonthlyDueRecord[] {
  const records: MonthlyDueRecord[] = [];
  const unpaidNovWeeks: Record<string, number[]> = {
    'std-03': [1, 2, 3],
    'std-06': [1, 2],
    'std-10': [1, 2, 3, 4],
    'std-12': [1, 2],
    'std-16': [1],
    'std-20': [1, 2, 3],
    'std-22': [],
  };
  const unpaidOctWeeks: Record<string, number[]> = {
    'std-06': [1, 2, 3],
    'std-16': [1, 2],
  };

  // September 2026 (30 hari -> 5 minggu): all paid
  for (const s of STUDENTS) {
    records.push({
      id: `due-2026-09-${s.id}`,
      month: '2026-09',
      studentId: s.id,
      amount: 20000,
      status: 'lunas',
      paidWeeks: [1, 2, 3, 4, 5],
      paidAt: `2026-09-${String(Math.min(10, (s.absenNo % 9) + 2)).padStart(2, '0')}`,
      reminderCount: 0,
    });
  }

  // Oktober 2026 (31 hari -> 5 minggu)
  for (const s of STUDENTS) {
    const isUnpaid = s.id in unpaidOctWeeks;
    records.push({
      id: `due-2026-10-${s.id}`,
      month: '2026-10',
      studentId: s.id,
      amount: 20000,
      status: isUnpaid ? 'belum_lunas' : 'lunas',
      paidWeeks: isUnpaid ? unpaidOctWeeks[s.id] : [1, 2, 3, 4, 5],
      paidAt: isUnpaid ? undefined : `2026-10-${String(Math.min(12, (s.absenNo % 10) + 2)).padStart(2, '0')}`,
      lastRemindedAt: isUnpaid ? '2026-11-02T09:15:00+07:00' : undefined,
      reminderCount: isUnpaid ? 2 : 0,
    });
  }

  // November 2026 (30 hari -> 5 minggu, current month)
  for (const s of STUDENTS) {
    const isUnpaid = s.id in unpaidNovWeeks;
    records.push({
      id: `due-2026-11-${s.id}`,
      month: '2026-11',
      studentId: s.id,
      amount: 20000,
      status: isUnpaid ? 'belum_lunas' : 'lunas',
      paidWeeks: isUnpaid ? unpaidNovWeeks[s.id] : [1, 2, 3, 4, 5],
      paidAt: isUnpaid ? undefined : `2026-11-${String(Math.min(18, (s.absenNo % 14) + 2)).padStart(2, '0')}`,
      lastRemindedAt: isUnpaid && (s.absenNo % 2 === 0) ? '2026-11-24T08:30:00+07:00' : undefined,
      reminderCount: isUnpaid && (s.absenNo % 2 === 0) ? 1 : 0,
    });
  }

  return records;
}

export const HISTORICAL_6M_CASH_TRANSACTIONS: CashTransaction[] = [
  {
    id: 'kas-h1',
    date: '2026-06-08',
    type: 'masuk',
    category: 'Iuran Kas Bulanan',
    description: 'Setoran kas penutupan semester genap (24 siswa)',
    amount: 420000,
    recordedBy: 'Nadia Putri Azzahra',
    createdAt: '2026-06-08T12:20:00+07:00',
  },
  {
    id: 'kas-h2',
    date: '2026-06-19',
    type: 'keluar',
    category: 'Kegiatan Kelas',
    description: 'Konsumsi rapat pembagian rapor & syukuran kenaikan kelas',
    amount: 215000,
    recordedBy: 'Nadia Putri Azzahra',
    createdAt: '2026-06-19T11:30:00+07:00',
  },
  {
    id: 'kas-h3',
    date: '2026-07-15',
    type: 'masuk',
    category: 'Iuran Kas Bulanan',
    description: 'Iuran kas awal tahun ajaran baru Juli (22 siswa)',
    amount: 440000,
    recordedBy: 'Nadia Putri Azzahra',
    createdAt: '2026-07-15T13:00:00+07:00',
  },
  {
    id: 'kas-h4',
    date: '2026-07-24',
    type: 'keluar',
    category: 'Perlengkapan Kelas',
    description: 'Pembelian taplak meja guru, vas bunga, dan struktur organisasi kelas',
    amount: 165000,
    recordedBy: 'Citra Dewi Lestari',
    createdAt: '2026-07-24T14:10:00+07:00',
  },
  {
    id: 'kas-h5',
    date: '2026-08-07',
    type: 'masuk',
    category: 'Iuran Kas Bulanan',
    description: 'Setoran kas wajib bulan Agustus (24 siswa)',
    amount: 480000,
    recordedBy: 'Nadia Putri Azzahra',
    createdAt: '2026-08-07T12:40:00+07:00',
  },
  {
    id: 'kas-h6',
    date: '2026-08-15',
    type: 'keluar',
    category: 'Kegiatan Kelas',
    description: 'Perlengkapan lomba HUT RI ke-81 antar kelas',
    amount: 270000,
    recordedBy: 'Aditya Pratama Wijaya',
    createdAt: '2026-08-15T15:20:00+07:00',
  },
];

export function buildDuesCashTransactionsFromRecords(
  students: Student[],
  dues: MonthlyDueRecord[],
  treasurerName: string
): CashTransaction[] {
  const studentMap = new Map(students.map((s) => [s.id, s]));
  const monthShort: Record<string, string> = {
    '2026-09': 'September 2026',
    '2026-10': 'Oktober 2026',
    '2026-11': 'November 2026',
  };
  const txs: CashTransaction[] = [];

  for (const d of dues) {
    const student = studentMap.get(d.studentId);
    if (!student) continue;
    const monthLabel = monthShort[d.month] || d.month;
    const paidWeeks = d.paidWeeks || [];

    if (d.status === 'lunas') {
      const txDate = d.paidAt || `${d.month}-06`;
      txs.push({
        id: `kas-due-${d.month}-${student.id}`,
        date: txDate,
        type: 'masuk',
        category: 'Iuran Kas Bulanan',
        description: `Iuran kas ${monthLabel} — ${student.name}`,
        amount: d.amount,
        studentId: student.id,
        dueMonth: d.month,
        recordedBy: treasurerName,
        createdAt: `${txDate}T12:15:00+07:00`,
      });
    } else if (paidWeeks.length > 0) {
      for (const wk of paidWeeks) {
        const day = Math.min(28, (wk - 1) * 7 + 3);
        const txDate = `${d.month}-${String(day).padStart(2, '0')}`;
        txs.push({
          id: `kas-due-${d.month}-${student.id}-w${wk}`,
          date: txDate,
          type: 'masuk',
          category: 'Iuran Kas Bulanan',
          description: `Iuran kas ${monthLabel} Minggu ${wk} — ${student.name}`,
          amount: Math.max(1000, Math.round(d.amount / 5)),
          studentId: student.id,
          dueMonth: d.month,
          dueWeek: wk,
          recordedBy: treasurerName,
          createdAt: `${txDate}T12:15:00+07:00`,
        });
      }
    }
  }
  return txs;
}

const INITIAL_DUES = buildMonthlyDues();

const CASH_TRANSACTIONS: CashTransaction[] = [
  ...HISTORICAL_6M_CASH_TRANSACTIONS,
  ...buildDuesCashTransactionsFromRecords(STUDENTS, INITIAL_DUES, 'Nadia Putri Azzahra'),
  {
    id: 'kas-02',
    date: '2026-09-12',
    type: 'keluar',
    category: 'Perlengkapan Kelas',
    description: 'Pembelian spidol whiteboard 1 pack & penghapus papan',
    amount: 68000,
    recordedBy: 'Nadia Putri Azzahra',
    createdAt: '2026-09-12T10:20:00+07:00',
  },
  {
    id: 'kas-03',
    date: '2026-09-21',
    type: 'keluar',
    category: 'Kebersihan',
    description: 'Beli sapu lantai, cairan pembersih kaca, dan tisu meja guru',
    amount: 85000,
    recordedBy: 'Nadia Putri Azzahra',
    createdAt: '2026-09-21T14:00:00+07:00',
  },
  {
    id: 'kas-06',
    date: '2026-10-18',
    type: 'keluar',
    category: 'Fotokopi & Modul',
    description: 'Fotokopi lembar latihan soal UTS Fisika & Kimia (24 rangkap)',
    amount: 96000,
    recordedBy: 'Citra Dewi Lestari',
    createdAt: '2026-10-18T09:40:00+07:00',
  },
  {
    id: 'kas-07',
    date: '2026-10-27',
    type: 'keluar',
    category: 'Kegiatan Kelas',
    description: 'Dekorasi mading kelas & perlengkapan lomba Bulan Bahasa',
    amount: 145000,
    recordedBy: 'Aditya Pratama Wijaya',
    createdAt: '2026-10-27T15:30:00+07:00',
  },
  {
    id: 'kas-10',
    date: '2026-11-14',
    type: 'keluar',
    category: 'Perlengkapan Kelas',
    description: 'Isi ulang galon air minum kelas & gelas kertas',
    amount: 38000,
    recordedBy: 'Nadia Putri Azzahra',
    createdAt: '2026-11-14T08:15:00+07:00',
  },
  {
    id: 'kas-11',
    date: '2026-11-19',
    type: 'masuk',
    category: 'Kas Harian',
    description: 'Kas sukarela Jumat Berkah & denda piket kebersihan',
    amount: 55000,
    recordedBy: 'Nadia Putri Azzahra',
    createdAt: '2026-11-19T11:50:00+07:00',
  },
  {
    id: 'kas-12',
    date: '2026-11-23',
    type: 'keluar',
    category: 'Fotokopi & Modul',
    description: 'Cetak kisi-kisi PAS Matematika Peminatan',
    amount: 64000,
    recordedBy: 'Citra Dewi Lestari',
    createdAt: '2026-11-23T10:10:00+07:00',
  },
  {
    id: 'kas-13',
    date: '2026-11-26',
    type: 'masuk',
    category: 'Sumbangan',
    description: 'Dana apresiasi juara 2 kebersihan kelas dari sekolah',
    amount: 150000,
    recordedBy: 'Dra. Ratna Kusumawati',
    createdAt: '2026-11-26T14:20:00+07:00',
  },
  {
    id: 'kas-14',
    date: '2026-11-27',
    type: 'keluar',
    category: 'Kegiatan Kelas',
    description: 'Bingkisan jenguk siswa sakit (Dimas Arya)',
    amount: 75000,
    recordedBy: 'Nadia Putri Azzahra',
    createdAt: '2026-11-27T15:05:00+07:00',
  },
  {
    id: 'kas-15',
    date: '2026-11-28',
    type: 'masuk',
    category: 'Kas Harian',
    description: 'Setoran kas harian piket & tabungan kas Sabtu',
    amount: 45000,
    recordedBy: 'Nadia Putri Azzahra',
    createdAt: '2026-11-28T11:40:00+07:00',
  },
];

// Generate 6 weeks of realistic school days (Mon-Sat) from 2026-10-19 to 2026-11-28
function buildAttendanceRecords(): AttendanceRecord[] {
  const records: AttendanceRecord[] = [];

  // Specific realistic absence events (all Sakit/Izin include proofUrl!)
  const specialEvents = new Map<string, Omit<AttendanceRecord, 'id' | 'recordedAt'>>([
    // Week 1: Oct 19-24
    ['2026-10-20|std-06', { date: '2026-10-20', studentId: 'std-06', status: 'alpha', reason: 'Tanpa keterangan hingga jam pelajaran ke-4' }],
    ['2026-10-22|std-13', { date: '2026-10-22', studentId: 'std-13', status: 'sakit', reason: 'Demam dan flu berat, surat dokter terlampir', proofUrl: SAMPLE_PROOF_URL, proofFileName: 'surat_dokter_intan_22okt.jpg', proofMimeType: 'image/jpeg' }],
    // Week 2: Oct 26-31
    ['2026-10-27|std-03', { date: '2026-10-27', studentId: 'std-03', status: 'izin', reason: 'Mengurus perpanjangan paspor bersama orang tua', proofUrl: SAMPLE_PROOF_URL, proofFileName: 'surat_izin_bagas_27okt.jpg', proofMimeType: 'image/jpeg' }],
    ['2026-10-29|std-16', { date: '2026-10-29', studentId: 'std-16', status: 'alpha', reason: 'Tidak masuk tanpa konfirmasi wali' }],
    ['2026-10-30|std-19', { date: '2026-10-30', studentId: 'std-19', status: 'sakit', reason: 'Migrain sejak pagi', proofUrl: SAMPLE_PROOF_URL, proofFileName: 'surat_klinik_putri_30okt.jpg', proofMimeType: 'image/jpeg' }],
    // Week 3: Nov 2-7
    ['2026-11-03|std-12', { date: '2026-11-03', studentId: 'std-12', status: 'sakit', reason: 'Radang tenggorokan, istirahat 1 hari', proofUrl: SAMPLE_PROOF_URL, proofFileName: 'surat_sakit_ilham_03nov.jpg', proofMimeType: 'image/jpeg' }],
    ['2026-11-05|std-06', { date: '2026-11-05', studentId: 'std-06', status: 'alpha', reason: 'Terlambat melewati batas & tidak hadir' }],
    ['2026-11-06|std-21', { date: '2026-11-06', studentId: 'std-21', status: 'izin', reason: 'Mengikuti lomba olimpiade sains tingkat provinsi', proofUrl: SAMPLE_PROOF_URL, proofFileName: 'surat_tugas_salsa_06nov.jpg', proofMimeType: 'image/jpeg' }],
    // Week 4: Nov 9-14
    ['2026-11-10|std-09', { date: '2026-11-10', studentId: 'std-09', status: 'sakit', reason: 'Sakit perut akut, surat klinik terlampir', proofUrl: SAMPLE_PROOF_URL, proofFileName: 'surat_dokter_farah_10nov.jpg', proofMimeType: 'image/jpeg' }],
    ['2026-11-12|std-22', { date: '2026-11-12', studentId: 'std-22', status: 'izin', reason: 'Acara pernikahan kakak kandung di luar kota', proofUrl: SAMPLE_PROOF_URL, proofFileName: 'surat_ortu_tegar_12nov.jpg', proofMimeType: 'image/jpeg' }],
    ['2026-11-14|std-16', { date: '2026-11-14', studentId: 'std-16', status: 'alpha', reason: 'Tidak hadir tanpa surat pemberitahuan' }],
    // Week 5: Nov 16-21
    ['2026-11-17|std-04', { date: '2026-11-17', studentId: 'std-04', status: 'sakit', reason: 'Tipes ringan, disarankan dokter istirahat 2 hari', proofUrl: SAMPLE_PROOF_URL, proofFileName: 'surat_dokter_bintang_17nov.jpg', proofMimeType: 'image/jpeg' }],
    ['2026-11-18|std-04', { date: '2026-11-18', studentId: 'std-04', status: 'sakit', reason: 'Lanjutan pemulihan tipes hari ke-2', proofUrl: SAMPLE_PROOF_URL, proofFileName: 'surat_dokter_bintang_17nov.jpg', proofMimeType: 'image/jpeg' }],
    ['2026-11-20|std-11', { date: '2026-11-20', studentId: 'std-11', status: 'izin', reason: 'Menghadiri pemakaman keluarga', proofUrl: SAMPLE_PROOF_URL, proofFileName: 'surat_izin_hana_20nov.jpg', proofMimeType: 'image/jpeg' }],
    // Week 6 (Latest School Week): Nov 23-28
    ['2026-11-24|std-10', { date: '2026-11-24', studentId: 'std-10', status: 'izin', reason: 'Kontrol behel gigi di RS Hasan Sadikin', proofUrl: SAMPLE_PROOF_URL, proofFileName: 'surat_kontrol_galih_24nov.jpg', proofMimeType: 'image/jpeg' }],
    ['2026-11-25|std-16', { date: '2026-11-25', studentId: 'std-16', status: 'alpha', reason: 'Tidak masuk kelas tanpa konfirmasi orang tua' }],
    ['2026-11-26|std-06', { date: '2026-11-26', studentId: 'std-06', status: 'sakit', reason: 'Demam berdarah ringan, rawat jalan', proofUrl: SAMPLE_PROOF_URL, proofFileName: 'surat_klinik_dimas_26nov.jpg', proofMimeType: 'image/jpeg' }],
    ['2026-11-27|std-06', { date: '2026-11-27', studentId: 'std-06', status: 'sakit', reason: 'Masih pemulihan di rumah', proofUrl: SAMPLE_PROOF_URL, proofFileName: 'surat_klinik_dimas_26nov.jpg', proofMimeType: 'image/jpeg' }],
    ['2026-11-28|std-06', { date: '2026-11-28', studentId: 'std-06', status: 'sakit', reason: 'Istirahat hari ke-3 sesuai rekomendasi dokter', proofUrl: SAMPLE_PROOF_URL, proofFileName: 'surat_klinik_dimas_26nov.jpg', proofMimeType: 'image/jpeg' }],
    ['2026-11-28|std-15', { date: '2026-11-28', studentId: 'std-15', status: 'izin', reason: 'Mewakili sekolah dalam seminar OSIS', proofUrl: SAMPLE_PROOF_URL, proofFileName: 'surat_dispensasi_laras_28nov.jpg', proofMimeType: 'image/jpeg' }],
  ]);

  const startDate = new Date('2026-10-19T00:00:00Z');
  const endDate = new Date('2026-11-28T00:00:00Z');

  for (let d = new Date(startDate); d <= endDate; d.setUTCDate(d.getUTCDate() + 1)) {
    const day = d.getUTCDay();
    if (day === 0) continue; // Skip Sunday
    const dateStr = d.toISOString().slice(0, 10);

    for (const student of STUDENTS) {
      const key = `${dateStr}|${student.id}`;
      const special = specialEvents.get(key);
      if (special) {
        records.push({
          id: `att-${dateStr}-${student.id}`,
          ...special,
          recordedAt: `${dateStr}T07:45:00+07:00`,
        });
      } else {
        records.push({
          id: `att-${dateStr}-${student.id}`,
          date: dateStr,
          studentId: student.id,
          status: 'hadir',
          recordedAt: `${dateStr}T07:30:00+07:00`,
        });
      }
    }
  }

  return records;
}

export function createSeedDatabase(): ClassDatabase {
  return {
    settings: {
      className: 'XI IPA 2',
      schoolName: 'SMA Negeri 3 Bandung',
      academicYear: '2026/2027',
      homeroomTeacher: 'Dra. Ratna Kusumawati, M.Pd.',
      homeroomAvatarUrl: '/src/assets/images/avatar_wali_kelas_1795949500650.jpg',
      treasurerName: 'Nadia Putri Azzahra',
      monthlyDueAmount: 20000,
      dueDayOfMonth: 10,
      reminderTemplate:
        'Halo {nama}, pengingat ramah dari Bendahara Kelas XI IPA 2. Tagihan kas kelas bulan {bulan} sebesar {nominal} (jatuh tempo tgl {jatuh_tempo}) tercatat belum lunas. Mohon segera diselesaikan ya. Terima kasih!',
    },
    students: STUDENTS,
    cashTransactions: CASH_TRANSACTIONS,
    monthlyDues: buildMonthlyDues(),
    attendanceRecords: buildAttendanceRecords(),
  };
}
