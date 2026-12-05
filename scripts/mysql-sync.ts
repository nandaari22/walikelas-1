import 'dotenv/config';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { appConfig } from '../src/config/app.ts';
import { databaseConfig } from '../src/config/database.ts';
import { getActiveDatabaseDriver, getLastMysqlError, getMysqlPool } from '../src/db/index.ts';
import { ensureDatabaseSeeded, loadInitialDataset } from '../src/db/repository.ts';

function sqlValue(val: unknown): string {
  if (val === null || val === undefined) return 'NULL';
  if (typeof val === 'number') {
    return Number.isFinite(val) ? String(val) : 'NULL';
  }
  if (typeof val === 'boolean') {
    return val ? '1' : '0';
  }
  const str = String(val)
    .replace(/\\/g, '\\\\')
    .replace(/\0/g, '\\0')
    .replace(/\n/g, '\\n')
    .replace(/\r/g, '\\r')
    .replace(/\x1a/g, '\\Z')
    .replace(/'/g, "\\'");
  return `'${str}'`;
}

function readJsonSafe<T>(filePath: string): T | null {
  if (!fs.existsSync(filePath)) return null;
  try {
    const raw = fs.readFileSync(filePath, 'utf-8');
    if (!raw.trim()) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

function buildInsertBatches(
  table: string,
  columns: string[],
  rows: unknown[][],
  batchSize = 100
): string[] {
  if (rows.length === 0) return [];
  const colList = columns.map((c) => `\`${c}\``).join(', ');
  const statements: string[] = [];
  for (let i = 0; i < rows.length; i += batchSize) {
    const batch = rows.slice(i, i + batchSize);
    const valuesSql = batch
      .map((row) => `(${row.map((v) => sqlValue(v)).join(', ')})`)
      .join(',\n  ');
    statements.push(`INSERT INTO \`${table}\` (${colList}) VALUES\n  ${valuesSql};`);
  }
  return statements;
}

interface ExportableSnapshot {
  sourceLabel: string;
  settingsRow: {
    className: string;
    schoolName: string;
    academicYear: string;
    homeroomTeacher: string;
    homeroomAvatarUrl: string | null;
    treasurerName: string;
    monthlyDueAmount: number;
    dueDayOfMonth: number;
    reminderTemplate: string;
    adminPasswordHash: string | null;
    schoolLogoUrl: string | null;
    websiteIconUrl: string | null;
  };
  students: Array<{
    id: string;
    absenNo: number;
    nis: string;
    name: string;
    gender: string;
    phone: string;
    parentPhone: string;
    role: string | null;
    avatarUrl: string | null;
    passwordHash: string | null;
  }>;
  masukList: Array<{
    id: string;
    date: string;
    category: string;
    description: string;
    amount: number;
    studentId: string | null;
    dueMonth: string | null;
    dueWeek: number | null;
    recordedBy: string;
    createdAt: string;
  }>;
  keluarList: Array<{
    id: string;
    date: string;
    category: string;
    description: string;
    amount: number;
    studentId: string | null;
    dueMonth: string | null;
    dueWeek: number | null;
    recordedBy: string;
    createdAt: string;
  }>;
  monthlyDues: Array<{
    id: string;
    month: string;
    studentId: string;
    amount: number;
    status: string;
    paidWeeksJson: string;
    paidAt: string | null;
    lastRemindedAt: string | null;
    reminderCount: number;
    note: string | null;
  }>;
  attendanceRecords: Array<{
    id: string;
    date: string;
    studentId: string;
    status: string;
    reason: string | null;
    proofUrl: string | null;
    proofFileName: string | null;
    proofMimeType: string | null;
    recordedAt: string;
  }>;
  detailBulanRows: Array<[string, string, string]>;
  archiveRows: Record<'hapus_pemasukan' | 'hapus_pengeluaran' | 'hapus_siswa' | 'hapus_user', Array<[string, string, string]>>;
  sessionRows: Array<[number, string, string, string]>;
}

function buildSnapshotFromLocalJson(): ExportableSnapshot {
  const dataset = loadInitialDataset();
  const studentHashes = dataset.auth?.studentPasswordHashes || {};
  const nowIso = new Date().toISOString();

  const detailBulanRaw = readJsonSafe<Record<string, unknown>>(databaseConfig.localhost.detailBulanPath);
  const detailBulanRows: Array<[string, string, string]> =
    detailBulanRaw && typeof detailBulanRaw === 'object' && !Array.isArray(detailBulanRaw)
      ? Object.entries(detailBulanRaw).map(([monthKey, obj]) => [
          monthKey,
          JSON.stringify(obj ?? {}),
          nowIso,
        ])
      : [];

  const archiveDefs: Array<{
    filePath: string;
    listKey: string;
    table: 'hapus_pemasukan' | 'hapus_pengeluaran' | 'hapus_siswa' | 'hapus_user';
  }> = [
    { filePath: databaseConfig.localhost.hapusPemasukanPath, listKey: 'deletedTransactions', table: 'hapus_pemasukan' },
    { filePath: databaseConfig.localhost.hapusPengeluaranPath, listKey: 'deletedTransactions', table: 'hapus_pengeluaran' },
    { filePath: databaseConfig.localhost.hapusSiswaPath, listKey: 'deletedStudents', table: 'hapus_siswa' },
    { filePath: databaseConfig.localhost.hapusUserPath, listKey: 'deletedUsers', table: 'hapus_user' },
  ];
  const archiveRows: ExportableSnapshot['archiveRows'] = {
    hapus_pemasukan: [],
    hapus_pengeluaran: [],
    hapus_siswa: [],
    hapus_user: [],
  };
  for (const arc of archiveDefs) {
    const raw = readJsonSafe<Record<string, unknown> | unknown[]>(arc.filePath);
    const list = Array.isArray(raw)
      ? raw
      : raw && Array.isArray(raw[arc.listKey])
      ? (raw[arc.listKey] as unknown[])
      : [];
    const dedupMap = new Map<string, [string, string, string]>();
    for (const item of list) {
      if (!item || typeof item !== 'object') continue;
      const rec = item as Record<string, unknown>;
      const rowId = String(rec.id || crypto.randomUUID());
      dedupMap.set(rowId, [
        rowId,
        JSON.stringify(rec),
        String(rec.deletedAt || nowIso),
      ]);
    }
    archiveRows[arc.table] = Array.from(dedupMap.values());
  }

  const sessionsRaw = readJsonSafe<{ sessions?: Array<Record<string, unknown>> } | Array<Record<string, unknown>>>(
    databaseConfig.localhost.authSessionsPath
  );
  const sessionsList = Array.isArray(sessionsRaw)
    ? sessionsRaw
    : Array.isArray(sessionsRaw?.sessions)
    ? sessionsRaw.sessions
    : [];
  const sessionRows: Array<[number, string, string, string]> = sessionsList
    .filter((s): s is Record<string, unknown> => Boolean(s && typeof s === 'object'))
    .map((s, idx) => [
      Number.isInteger(Number(s.id)) && Number(s.id) > 0 ? Number(s.id) : idx + 1,
      String(s.action || 'login'),
      JSON.stringify(s.user ?? {}),
      String(s.loggedAt || nowIso),
    ]);

  return {
    sourceLabel: 'local-json (data/)',
    settingsRow: {
      className: dataset.settings.className,
      schoolName: dataset.settings.schoolName,
      academicYear: dataset.settings.academicYear,
      homeroomTeacher: dataset.settings.homeroomTeacher,
      homeroomAvatarUrl: dataset.settings.homeroomAvatarUrl ?? null,
      treasurerName: dataset.settings.treasurerName,
      monthlyDueAmount: dataset.settings.monthlyDueAmount,
      dueDayOfMonth: dataset.settings.dueDayOfMonth,
      reminderTemplate: dataset.settings.reminderTemplate,
      adminPasswordHash: dataset.auth?.adminPasswordHash ?? null,
      schoolLogoUrl: dataset.settings.schoolLogoUrl ?? null,
      websiteIconUrl: dataset.settings.websiteIconUrl ?? null,
    },
    students: dataset.students.map((s) => ({
      id: s.id,
      absenNo: s.absenNo,
      nis: s.nis,
      name: s.name,
      gender: s.gender,
      phone: s.phone || '',
      parentPhone: s.parentPhone || '',
      role: s.role ?? null,
      avatarUrl: s.avatarUrl ?? null,
      passwordHash: studentHashes[s.id] ?? null,
    })),
    masukList: dataset.cashTransactions
      .filter((t) => t.type === 'masuk')
      .map((tx) => ({
        id: tx.id,
        date: tx.date,
        category: tx.category,
        description: tx.description,
        amount: tx.amount,
        studentId: tx.studentId ?? null,
        dueMonth: tx.dueMonth ?? null,
        dueWeek: tx.dueWeek ?? null,
        recordedBy: tx.recordedBy,
        createdAt: tx.createdAt,
      })),
    keluarList: dataset.cashTransactions
      .filter((t) => t.type === 'keluar')
      .map((tx) => ({
        id: tx.id,
        date: tx.date,
        category: tx.category,
        description: tx.description,
        amount: tx.amount,
        studentId: tx.studentId ?? null,
        dueMonth: tx.dueMonth ?? null,
        dueWeek: tx.dueWeek ?? null,
        recordedBy: tx.recordedBy,
        createdAt: tx.createdAt,
      })),
    monthlyDues: dataset.monthlyDues.map((d) => ({
      id: d.id,
      month: d.month,
      studentId: d.studentId,
      amount: d.amount,
      status: d.status,
      paidWeeksJson: JSON.stringify(Array.isArray(d.paidWeeks) ? d.paidWeeks : []),
      paidAt: d.paidAt ?? null,
      lastRemindedAt: d.lastRemindedAt ?? null,
      reminderCount: d.reminderCount ?? 0,
      note: d.note ?? null,
    })),
    attendanceRecords: dataset.attendanceRecords.map((r) => ({
      id: r.id,
      date: r.date,
      studentId: r.studentId,
      status: r.status,
      reason: r.reason ?? null,
      proofUrl: r.proofUrl ?? null,
      proofFileName: r.proofFileName ?? null,
      proofMimeType: r.proofMimeType ?? null,
      recordedAt: r.recordedAt,
    })),
    detailBulanRows,
    archiveRows,
    sessionRows,
  };
}

async function buildSnapshotFromLiveMysql(): Promise<ExportableSnapshot | null> {
  if (getActiveDatabaseDriver() !== 'mysql') return null;
  const pool = getMysqlPool(true);
  const [settingsRows] = await pool.query('SELECT * FROM `class_settings` LIMIT 1');
  const sRow = Array.isArray(settingsRows) && settingsRows.length > 0 ? (settingsRows[0] as Record<string, unknown>) : null;
  if (!sRow) return null;

  const [studentRows] = await pool.query('SELECT * FROM `students` ORDER BY `absen_no` ASC');
  const [masukRows] = await pool.query('SELECT * FROM `memasukan` ORDER BY `date` ASC, `id` ASC');
  const [keluarRows] = await pool.query('SELECT * FROM `pengeluaran` ORDER BY `date` ASC, `id` ASC');
  const [dueRows] = await pool.query('SELECT * FROM `monthly_dues` ORDER BY `month` ASC, `id` ASC');
  const [attRows] = await pool.query('SELECT * FROM `attendance_records` ORDER BY `date` ASC, `id` ASC');
  const [detailRows] = await pool.query('SELECT `month`, `details_json`, `updated_at` FROM `detail_bulan`');
  const [hpRows] = await pool.query('SELECT `id`, `payload_json`, `deleted_at` FROM `hapus_pemasukan`');
  const [hkRows] = await pool.query('SELECT `id`, `payload_json`, `deleted_at` FROM `hapus_pengeluaran`');
  const [hsRows] = await pool.query('SELECT `id`, `payload_json`, `deleted_at` FROM `hapus_siswa`');
  const [huRows] = await pool.query('SELECT `id`, `payload_json`, `deleted_at` FROM `hapus_user`');
  const [sessRows] = await pool.query('SELECT `id`, `action`, `user_json`, `logged_at` FROM `auth_sessions` ORDER BY `id` ASC');

  const toArr = (v: unknown): Array<Record<string, unknown>> => (Array.isArray(v) ? (v as Array<Record<string, unknown>>) : []);

  return {
    sourceLabel: `mysql (${databaseConfig.mysql.host}/${databaseConfig.mysql.database})`,
    settingsRow: {
      className: String(sRow.class_name ?? 'XI IPA 2'),
      schoolName: String(sRow.school_name ?? 'SMA Negeri 3 Bandung'),
      academicYear: String(sRow.academic_year ?? '2026/2027'),
      homeroomTeacher: String(sRow.homeroom_teacher ?? 'Wali Kelas'),
      homeroomAvatarUrl: (sRow.homeroom_avatar_url as string | null) ?? null,
      treasurerName: String(sRow.treasurer_name ?? 'Bendahara Kelas'),
      monthlyDueAmount: Number(sRow.monthly_due_amount ?? 20000),
      dueDayOfMonth: Number(sRow.due_day_of_month ?? 10),
      reminderTemplate: String(sRow.reminder_template ?? ''),
      adminPasswordHash: (sRow.admin_password_hash as string | null) ?? null,
      schoolLogoUrl: (sRow.school_logo_url as string | null) ?? null,
      websiteIconUrl: (sRow.website_icon_url as string | null) ?? null,
    },
    students: toArr(studentRows).map((r) => ({
      id: String(r.id),
      absenNo: Number(r.absen_no ?? 0),
      nis: String(r.nis ?? ''),
      name: String(r.name ?? ''),
      gender: String(r.gender ?? 'L'),
      phone: String(r.phone ?? ''),
      parentPhone: String(r.parent_phone ?? ''),
      role: (r.role as string | null) ?? null,
      avatarUrl: (r.avatar_url as string | null) ?? null,
      passwordHash: (r.password_hash as string | null) ?? null,
    })),
    masukList: toArr(masukRows).map((r) => ({
      id: String(r.id),
      date: String(r.date),
      category: String(r.category ?? 'Umum'),
      description: String(r.description ?? ''),
      amount: Number(r.amount ?? 0),
      studentId: (r.student_id as string | null) ?? null,
      dueMonth: r.due_month != null ? String(r.due_month) : null,
      dueWeek: r.due_week != null ? Number(r.due_week) : null,
      recordedBy: String(r.recorded_by ?? ''),
      createdAt: String(r.created_at ?? ''),
    })),
    keluarList: toArr(keluarRows).map((r) => ({
      id: String(r.id),
      date: String(r.date),
      category: String(r.category ?? 'Umum'),
      description: String(r.description ?? ''),
      amount: Number(r.amount ?? 0),
      studentId: (r.student_id as string | null) ?? null,
      dueMonth: r.due_month != null ? String(r.due_month) : null,
      dueWeek: r.due_week != null ? Number(r.due_week) : null,
      recordedBy: String(r.recorded_by ?? ''),
      createdAt: String(r.created_at ?? ''),
    })),
    monthlyDues: toArr(dueRows).map((r) => ({
      id: String(r.id),
      month: String(r.month),
      studentId: String(r.student_id),
      amount: Number(r.amount ?? 20000),
      status: String(r.status ?? 'belum_lunas'),
      paidWeeksJson: String(r.paid_weeks ?? '[]'),
      paidAt: (r.paid_at as string | null) ?? null,
      lastRemindedAt: (r.last_reminded_at as string | null) ?? null,
      reminderCount: Number(r.reminder_count ?? 0),
      note: (r.note as string | null) ?? null,
    })),
    attendanceRecords: toArr(attRows).map((r) => ({
      id: String(r.id),
      date: String(r.date),
      studentId: String(r.student_id),
      status: String(r.status ?? 'hadir'),
      reason: (r.reason as string | null) ?? null,
      proofUrl: (r.proof_url as string | null) ?? null,
      proofFileName: (r.proof_file_name as string | null) ?? null,
      proofMimeType: (r.proof_mime_type as string | null) ?? null,
      recordedAt: String(r.recorded_at ?? ''),
    })),
    detailBulanRows: toArr(detailRows).map((r) => [
      String(r.month),
      String(r.details_json ?? '{}'),
      String(r.updated_at ?? ''),
    ]),
    archiveRows: {
      hapus_pemasukan: toArr(hpRows).map((r) => [String(r.id), String(r.payload_json ?? '{}'), String(r.deleted_at ?? '')]),
      hapus_pengeluaran: toArr(hkRows).map((r) => [String(r.id), String(r.payload_json ?? '{}'), String(r.deleted_at ?? '')]),
      hapus_siswa: toArr(hsRows).map((r) => [String(r.id), String(r.payload_json ?? '{}'), String(r.deleted_at ?? '')]),
      hapus_user: toArr(huRows).map((r) => [String(r.id), String(r.payload_json ?? '{}'), String(r.deleted_at ?? '')]),
    },
    sessionRows: toArr(sessRows).map((r, idx) => [
      Number.isInteger(Number(r.id)) && Number(r.id) > 0 ? Number(r.id) : idx + 1,
      String(r.action ?? 'login'),
      String(r.user_json ?? '{}'),
      String(r.logged_at ?? ''),
    ]),
  };
}

function writeMysqlDumpFromSnapshot(snapshot: ExportableSnapshot): void {
  const lines: string[] = [];

  lines.push('-- ============================================================');
  lines.push(`-- RuangKelas — Complete MySQL Dump (Source: ${snapshot.sourceLabel})`);
  lines.push(`-- Generated: ${new Date().toISOString()}`);
  lines.push('-- ============================================================');
  lines.push('');
  lines.push('SET SQL_MODE = "NO_AUTO_VALUE_ON_ZERO";');
  lines.push('SET time_zone = "+00:00";');
  lines.push('SET NAMES utf8mb4;');
  lines.push('SET FOREIGN_KEY_CHECKS = 0;');
  lines.push('');

  lines.push('-- Hapus & buat ulang tabel agar struktur kolom & data sinkron 100% saat diimpor');
  for (const tbl of [
    'attendance_records',
    'monthly_dues',
    'memasukan',
    'pengeluaran',
    'detail_bulan',
    'hapus_pemasukan',
    'hapus_pengeluaran',
    'hapus_siswa',
    'hapus_user',
    'auth_sessions',
    'students',
    'class_settings',
  ]) {
    lines.push(`DROP TABLE IF EXISTS \`${tbl}\`;`);
  }
  lines.push('');

  lines.push(`CREATE TABLE \`class_settings\` (
  \`id\` INT NOT NULL PRIMARY KEY,
  \`class_name\` VARCHAR(80) NOT NULL,
  \`school_name\` VARCHAR(160) NOT NULL,
  \`academic_year\` VARCHAR(40) NOT NULL,
  \`homeroom_teacher\` VARCHAR(120) NOT NULL,
  \`homeroom_avatar_url\` LONGTEXT NULL,
  \`treasurer_name\` VARCHAR(120) NOT NULL,
  \`monthly_due_amount\` INT NOT NULL,
  \`due_day_of_month\` INT NOT NULL,
  \`reminder_template\` LONGTEXT NOT NULL,
  \`admin_password_hash\` VARCHAR(255) NULL,
  \`school_logo_url\` LONGTEXT NULL,
  \`website_icon_url\` LONGTEXT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;`);
  lines.push('');

  lines.push(`CREATE TABLE \`students\` (
  \`id\` VARCHAR(64) NOT NULL PRIMARY KEY,
  \`absen_no\` INT NOT NULL,
  \`nis\` VARCHAR(64) NOT NULL,
  \`name\` VARCHAR(160) NOT NULL,
  \`gender\` VARCHAR(8) NOT NULL,
  \`phone\` VARCHAR(64) NOT NULL DEFAULT '',
  \`parent_phone\` VARCHAR(64) NOT NULL DEFAULT '',
  \`role\` VARCHAR(80) NULL,
  \`avatar_url\` LONGTEXT NULL,
  \`password_hash\` VARCHAR(255) NULL,
  INDEX \`idx_students_nis\` (\`nis\`),
  INDEX \`idx_students_absen\` (\`absen_no\`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;`);
  lines.push('');

  lines.push(`CREATE TABLE \`memasukan\` (
  \`id\` VARCHAR(80) NOT NULL PRIMARY KEY,
  \`date\` VARCHAR(16) NOT NULL,
  \`type\` VARCHAR(16) NOT NULL DEFAULT 'masuk',
  \`category\` VARCHAR(80) NOT NULL,
  \`description\` LONGTEXT NOT NULL,
  \`amount\` INT NOT NULL,
  \`student_id\` VARCHAR(64) NULL,
  \`due_month\` VARCHAR(16) NULL,
  \`due_week\` INT NULL,
  \`recorded_by\` VARCHAR(120) NOT NULL,
  \`created_at\` VARCHAR(64) NOT NULL,
  INDEX \`idx_memasukan_date\` (\`date\`),
  INDEX \`idx_memasukan_student\` (\`student_id\`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;`);
  lines.push('');

  lines.push(`CREATE TABLE \`pengeluaran\` (
  \`id\` VARCHAR(80) NOT NULL PRIMARY KEY,
  \`date\` VARCHAR(16) NOT NULL,
  \`type\` VARCHAR(16) NOT NULL DEFAULT 'keluar',
  \`category\` VARCHAR(80) NOT NULL,
  \`description\` LONGTEXT NOT NULL,
  \`amount\` INT NOT NULL,
  \`student_id\` VARCHAR(64) NULL,
  \`due_month\` VARCHAR(16) NULL,
  \`due_week\` INT NULL,
  \`recorded_by\` VARCHAR(120) NOT NULL,
  \`created_at\` VARCHAR(64) NOT NULL,
  INDEX \`idx_pengeluaran_date\` (\`date\`),
  INDEX \`idx_pengeluaran_student\` (\`student_id\`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;`);
  lines.push('');

  lines.push(`CREATE TABLE \`monthly_dues\` (
  \`id\` VARCHAR(96) NOT NULL PRIMARY KEY,
  \`month\` VARCHAR(16) NOT NULL,
  \`student_id\` VARCHAR(64) NOT NULL,
  \`amount\` INT NOT NULL,
  \`status\` VARCHAR(32) NOT NULL,
  \`paid_weeks\` LONGTEXT NOT NULL,
  \`paid_at\` VARCHAR(64) NULL,
  \`last_reminded_at\` VARCHAR(64) NULL,
  \`reminder_count\` INT NOT NULL DEFAULT 0,
  \`note\` LONGTEXT NULL,
  INDEX \`idx_dues_month\` (\`month\`),
  CONSTRAINT \`fk_dues_student\` FOREIGN KEY (\`student_id\`) REFERENCES \`students\`(\`id\`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;`);
  lines.push('');

  lines.push(`CREATE TABLE \`attendance_records\` (
  \`id\` VARCHAR(96) NOT NULL PRIMARY KEY,
  \`date\` VARCHAR(16) NOT NULL,
  \`student_id\` VARCHAR(64) NOT NULL,
  \`status\` VARCHAR(24) NOT NULL,
  \`reason\` LONGTEXT NULL,
  \`proof_url\` LONGTEXT NULL,
  \`proof_file_name\` VARCHAR(255) NULL,
  \`proof_mime_type\` VARCHAR(120) NULL,
  \`recorded_at\` VARCHAR(64) NOT NULL,
  INDEX \`idx_att_date\` (\`date\`),
  CONSTRAINT \`fk_att_student\` FOREIGN KEY (\`student_id\`) REFERENCES \`students\`(\`id\`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;`);
  lines.push('');

  for (const tbl of ['detail_bulan', 'hapus_pemasukan', 'hapus_pengeluaran', 'hapus_siswa', 'hapus_user'] as const) {
    if (tbl === 'detail_bulan') {
      lines.push(`CREATE TABLE \`detail_bulan\` (
  \`month\` VARCHAR(16) NOT NULL PRIMARY KEY,
  \`details_json\` LONGTEXT NOT NULL,
  \`updated_at\` VARCHAR(64) NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;`);
    } else {
      lines.push(`CREATE TABLE \`${tbl}\` (
  \`id\` VARCHAR(80) NOT NULL PRIMARY KEY,
  \`payload_json\` LONGTEXT NOT NULL,
  \`deleted_at\` VARCHAR(64) NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;`);
    }
    lines.push('');
  }

  lines.push(`CREATE TABLE \`auth_sessions\` (
  \`id\` INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  \`action\` VARCHAR(32) NOT NULL,
  \`user_json\` LONGTEXT NOT NULL,
  \`logged_at\` VARCHAR(64) NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;`);
  lines.push('');

  const s = snapshot.settingsRow;
  lines.push(
    ...buildInsertBatches(
      'class_settings',
      [
        'id',
        'class_name',
        'school_name',
        'academic_year',
        'homeroom_teacher',
        'homeroom_avatar_url',
        'treasurer_name',
        'monthly_due_amount',
        'due_day_of_month',
        'reminder_template',
        'admin_password_hash',
        'school_logo_url',
        'website_icon_url',
      ],
      [
        [
          1,
          s.className,
          s.schoolName,
          s.academicYear,
          s.homeroomTeacher,
          s.homeroomAvatarUrl,
          s.treasurerName,
          s.monthlyDueAmount,
          s.dueDayOfMonth,
          s.reminderTemplate,
          s.adminPasswordHash,
          s.schoolLogoUrl,
          s.websiteIconUrl,
        ],
      ]
    )
  );
  lines.push('');

  lines.push(
    ...buildInsertBatches(
      'students',
      ['id', 'absen_no', 'nis', 'name', 'gender', 'phone', 'parent_phone', 'role', 'avatar_url', 'password_hash'],
      snapshot.students.map((st) => [
        st.id,
        st.absenNo,
        st.nis,
        st.name,
        st.gender,
        st.phone,
        st.parentPhone,
        st.role,
        st.avatarUrl,
        st.passwordHash,
      ])
    )
  );
  lines.push('');

  lines.push(
    ...buildInsertBatches(
      'memasukan',
      ['id', 'date', 'type', 'category', 'description', 'amount', 'student_id', 'due_month', 'due_week', 'recorded_by', 'created_at'],
      snapshot.masukList.map((tx) => [
        tx.id,
        tx.date,
        'masuk',
        tx.category,
        tx.description,
        tx.amount,
        tx.studentId,
        tx.dueMonth,
        tx.dueWeek,
        tx.recordedBy,
        tx.createdAt,
      ])
    )
  );
  lines.push('');

  lines.push(
    ...buildInsertBatches(
      'pengeluaran',
      ['id', 'date', 'type', 'category', 'description', 'amount', 'student_id', 'due_month', 'due_week', 'recorded_by', 'created_at'],
      snapshot.keluarList.map((tx) => [
        tx.id,
        tx.date,
        'keluar',
        tx.category,
        tx.description,
        tx.amount,
        tx.studentId,
        tx.dueMonth,
        tx.dueWeek,
        tx.recordedBy,
        tx.createdAt,
      ])
    )
  );
  lines.push('');

  lines.push(
    ...buildInsertBatches(
      'monthly_dues',
      ['id', 'month', 'student_id', 'amount', 'status', 'paid_weeks', 'paid_at', 'last_reminded_at', 'reminder_count', 'note'],
      snapshot.monthlyDues.map((d) => [
        d.id,
        d.month,
        d.studentId,
        d.amount,
        d.status,
        d.paidWeeksJson,
        d.paidAt,
        d.lastRemindedAt,
        d.reminderCount,
        d.note,
      ])
    )
  );
  lines.push('');

  lines.push(
    ...buildInsertBatches(
      'attendance_records',
      ['id', 'date', 'student_id', 'status', 'reason', 'proof_url', 'proof_file_name', 'proof_mime_type', 'recorded_at'],
      snapshot.attendanceRecords.map((r) => [
        r.id,
        r.date,
        r.studentId,
        r.status,
        r.reason,
        r.proofUrl,
        r.proofFileName,
        r.proofMimeType,
        r.recordedAt,
      ])
    )
  );
  lines.push('');

  lines.push(...buildInsertBatches('detail_bulan', ['month', 'details_json', 'updated_at'], snapshot.detailBulanRows));
  if (snapshot.detailBulanRows.length > 0) lines.push('');

  for (const tbl of ['hapus_pemasukan', 'hapus_pengeluaran', 'hapus_siswa', 'hapus_user'] as const) {
    lines.push(...buildInsertBatches(tbl, ['id', 'payload_json', 'deleted_at'], snapshot.archiveRows[tbl]));
    if (snapshot.archiveRows[tbl].length > 0) lines.push('');
  }

  lines.push(...buildInsertBatches('auth_sessions', ['id', 'action', 'user_json', 'logged_at'], snapshot.sessionRows));
  const maxSessionId = snapshot.sessionRows.reduce((maxVal, row) => Math.max(maxVal, Number(row[0]) || 0), 0);
  lines.push(`ALTER TABLE \`auth_sessions\` AUTO_INCREMENT = ${maxSessionId + 1};`);

  lines.push('');
  lines.push('SET FOREIGN_KEY_CHECKS = 1;');
  lines.push('');

  const outputPath = path.resolve(appConfig.dataDir, '..', 'ruangkelas.sql');
  fs.writeFileSync(outputPath, lines.join('\n'), 'utf-8');
  console.log(
    `[RuangKelas DB Sync] Exported ${outputPath} (${snapshot.sourceLabel}): ${snapshot.students.length} siswa, ${snapshot.masukList.length} pemasukan, ${snapshot.keluarList.length} pengeluaran, ${snapshot.monthlyDues.length} tagihan, ${snapshot.attendanceRecords.length} absensi.`
  );
}

function exportMysqlDump(): void {
  writeMysqlDumpFromSnapshot(buildSnapshotFromLocalJson());
}

async function closeActivePools(): Promise<void> {
  if (global._mysqlPool) {
    try {
      await global._mysqlPool.end();
    } catch {
      // Ignore close error
    }
    global._mysqlPool = undefined;
  }
  if (global._postgresPool) {
    try {
      await global._postgresPool.end();
    } catch {
      // Ignore close error
    }
    global._postgresPool = undefined;
  }
}

async function pushToMysql(): Promise<void> {
  if (!databaseConfig.hasMysqlConfig) {
    console.error('MySQL belum dikonfigurasi. Atur DB_DRIVER=mysql dan DB_HOST/DB_NAME/DB_USER/DB_PASS atau database.php.');
    process.exit(1);
  }
  await ensureDatabaseSeeded();
  if (getActiveDatabaseDriver() !== 'mysql') {
    console.error('Gagal terhubung ke MySQL:', getLastMysqlError() || 'Koneksi ditolak / tidak terjangkau');
    process.exit(1);
  }

  const snapshot = buildSnapshotFromLocalJson();
  const pool = getMysqlPool(true);
  const conn = await pool.getConnection();
  try {
    await conn.query('SET FOREIGN_KEY_CHECKS = 0');
    for (const tbl of [
      'attendance_records',
      'monthly_dues',
      'memasukan',
      'pengeluaran',
      'detail_bulan',
      'hapus_pemasukan',
      'hapus_pengeluaran',
      'hapus_siswa',
      'hapus_user',
      'auth_sessions',
      'students',
      'class_settings',
    ]) {
      await conn.query(`DELETE FROM \`${tbl}\``);
    }

    const s = snapshot.settingsRow;
    await conn.query(
      `INSERT INTO \`class_settings\` (id, class_name, school_name, academic_year, homeroom_teacher, homeroom_avatar_url, treasurer_name, monthly_due_amount, due_day_of_month, reminder_template, admin_password_hash, school_logo_url, website_icon_url) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        1,
        s.className,
        s.schoolName,
        s.academicYear,
        s.homeroomTeacher,
        s.homeroomAvatarUrl,
        s.treasurerName,
        s.monthlyDueAmount,
        s.dueDayOfMonth,
        s.reminderTemplate,
        s.adminPasswordHash,
        s.schoolLogoUrl,
        s.websiteIconUrl,
      ]
    );

    const insertChunked = async (table: string, cols: string[], rows: unknown[][], chunkSize = 100) => {
      if (rows.length === 0) return;
      const colList = cols.map((c) => `\`${c}\``).join(', ');
      const rowPlaceholder = `(${cols.map(() => '?').join(', ')})`;
      for (let i = 0; i < rows.length; i += chunkSize) {
        const batch = rows.slice(i, i + chunkSize);
        const placeholders = batch.map(() => rowPlaceholder).join(', ');
        await conn.query(`INSERT INTO \`${table}\` (${colList}) VALUES ${placeholders}`, batch.flat());
      }
    };

    await insertChunked(
      'students',
      ['id', 'absen_no', 'nis', 'name', 'gender', 'phone', 'parent_phone', 'role', 'avatar_url', 'password_hash'],
      snapshot.students.map((st) => [
        st.id,
        st.absenNo,
        st.nis,
        st.name,
        st.gender,
        st.phone,
        st.parentPhone,
        st.role,
        st.avatarUrl,
        st.passwordHash,
      ])
    );

    await insertChunked(
      'memasukan',
      ['id', 'date', 'type', 'category', 'description', 'amount', 'student_id', 'due_month', 'due_week', 'recorded_by', 'created_at'],
      snapshot.masukList.map((tx) => [
        tx.id,
        tx.date,
        'masuk',
        tx.category,
        tx.description,
        tx.amount,
        tx.studentId,
        tx.dueMonth,
        tx.dueWeek,
        tx.recordedBy,
        tx.createdAt,
      ])
    );

    await insertChunked(
      'pengeluaran',
      ['id', 'date', 'type', 'category', 'description', 'amount', 'student_id', 'due_month', 'due_week', 'recorded_by', 'created_at'],
      snapshot.keluarList.map((tx) => [
        tx.id,
        tx.date,
        'keluar',
        tx.category,
        tx.description,
        tx.amount,
        tx.studentId,
        tx.dueMonth,
        tx.dueWeek,
        tx.recordedBy,
        tx.createdAt,
      ])
    );

    await insertChunked(
      'monthly_dues',
      ['id', 'month', 'student_id', 'amount', 'status', 'paid_weeks', 'paid_at', 'last_reminded_at', 'reminder_count', 'note'],
      snapshot.monthlyDues.map((d) => [
        d.id,
        d.month,
        d.studentId,
        d.amount,
        d.status,
        d.paidWeeksJson,
        d.paidAt,
        d.lastRemindedAt,
        d.reminderCount,
        d.note,
      ])
    );

    await insertChunked(
      'attendance_records',
      ['id', 'date', 'student_id', 'status', 'reason', 'proof_url', 'proof_file_name', 'proof_mime_type', 'recorded_at'],
      snapshot.attendanceRecords.map((r) => [
        r.id,
        r.date,
        r.studentId,
        r.status,
        r.reason,
        r.proofUrl,
        r.proofFileName,
        r.proofMimeType,
        r.recordedAt,
      ])
    );

    await insertChunked('detail_bulan', ['month', 'details_json', 'updated_at'], snapshot.detailBulanRows);
    for (const tbl of ['hapus_pemasukan', 'hapus_pengeluaran', 'hapus_siswa', 'hapus_user'] as const) {
      await insertChunked(tbl, ['id', 'payload_json', 'deleted_at'], snapshot.archiveRows[tbl]);
    }
    await insertChunked('auth_sessions', ['id', 'action', 'user_json', 'logged_at'], snapshot.sessionRows);

    const maxSessionId = snapshot.sessionRows.reduce((maxVal, row) => Math.max(maxVal, Number(row[0]) || 0), 0);
    await conn.query('ALTER TABLE `auth_sessions` AUTO_INCREMENT = ?', [maxSessionId + 1]);
  } finally {
    await conn.query('SET FOREIGN_KEY_CHECKS = 1').catch(() => undefined);
    conn.release();
  }

  const counts: Record<string, number> = {};
  for (const tbl of [
    'class_settings',
    'students',
    'memasukan',
    'pengeluaran',
    'monthly_dues',
    'attendance_records',
    'detail_bulan',
    'hapus_pemasukan',
    'hapus_pengeluaran',
    'hapus_siswa',
    'hapus_user',
    'auth_sessions',
  ]) {
    const [rows] = await pool.query(`SELECT COUNT(*) AS cnt FROM \`${tbl}\``);
    const first = Array.isArray(rows) ? (rows[0] as { cnt?: number }) : undefined;
    counts[tbl] = Number(first?.cnt ?? 0);
  }
  console.log('Sinkronisasi MySQL selesai (1:1 dengan data/*.json). Jumlah baris:', counts);
  await closeActivePools();
}

async function syncForBuild(): Promise<void> {
  try {
    if (databaseConfig.hasMysqlConfig || databaseConfig.hasPostgresConfig) {
      try {
        await ensureDatabaseSeeded();
      } catch (err) {
        if (databaseConfig.strict && databaseConfig.explicitDriver !== 'auto') {
          await closeActivePools();
          throw err;
        }
        console.warn('[RuangKelas DB Sync] Database SQL belum terjangkau saat build, menggunakan data/*.json:', err instanceof Error ? err.message : err);
      }
    }

    const activeDriver = getActiveDatabaseDriver();
    if (activeDriver === 'mysql') {
      const liveSnapshot = await buildSnapshotFromLiveMysql();
      if (liveSnapshot) {
        writeMysqlDumpFromSnapshot(liveSnapshot);
        await closeActivePools();
        return;
      }
    }

    writeMysqlDumpFromSnapshot(buildSnapshotFromLocalJson());
    await closeActivePools();
  } catch (err) {
    await closeActivePools();
    throw err;
  }
}

const cmd = process.argv[2] || 'export';
if (cmd === 'push') {
  pushToMysql().catch((err) => {
    console.error(err);
    process.exit(1);
  });
} else if (cmd === 'sync') {
  syncForBuild().catch((err) => {
    console.error('[RuangKelas DB Sync] Gagal:', err);
    process.exit(1);
  });
} else {
  exportMysqlDump();
}
