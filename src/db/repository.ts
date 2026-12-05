import crypto from 'crypto';
import fs from 'fs';
import { asc, eq } from 'drizzle-orm';
import type { ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { createSeedDatabase } from '../../server/seedData.ts';
import {
  deriveStudentMonthPaymentFromCash,
  getDefaultDateForMonthWeek,
  getMonthWeeksShared,
} from '../shared/duesCalculator.ts';
import type {
  AttendanceRecord,
  AttendanceStatus,
  CashTransaction,
  ClassDatabase,
  ClassSettings,
  DueStatus,
  Gender,
  MonthlyDueRecord,
  Student,
} from '../shared/types.ts';
import { appConfig } from '../config/app.ts';
import { databaseConfig } from '../config/database.ts';
import {
  clearLastMysqlError,
  clearLastPostgresError,
  createMysqlPoolForTarget,
  createPool,
  db,
  getMysqlPool,
  getMysqlTargetCandidates,
  isMysqlActive,
  isPostgresActive,
  markMysqlUnavailable,
  markPostgresUnavailable,
  setResolvedMysqlTarget,
  withMysqlRetry,
  withPgRetry,
} from './index.ts';
import {
  attendanceRecords,
  authSessions,
  classSettings,
  detailBulan,
  hapusPemasukan,
  hapusPengeluaran,
  hapusSiswa,
  hapusUser,
  memasukan,
  monthlyDues,
  pengeluaran,
  students,
} from './schema.ts';

const SETTINGS_ROW_ID = 1;
const DATA_DIR = appConfig.dataDir;
const LEGACY_DB_JSON_PATH = databaseConfig.localhost.jsonPath;
const LEGACY_KELAS_SISWA_JSON_PATH = databaseConfig.localhost.kelasSiswaPath;
const PENGATURAN_JSON_PATH = databaseConfig.localhost.pengaturanPath;
const ADMIN_JSON_PATH = databaseConfig.localhost.adminPath;
const SISWA_JSON_PATH = databaseConfig.localhost.siswaPath;
const KAS_KELAS_JSON_PATH = databaseConfig.localhost.kasKelasPath;
const MEMASUKAN_JSON_PATH = databaseConfig.localhost.memasukanPath;
const PENGELUARAN_JSON_PATH = databaseConfig.localhost.pengeluaranPath;
const TAGIHAN_JSON_PATH = databaseConfig.localhost.tagihanPath;
const ABSENSI_JSON_PATH = databaseConfig.localhost.absensiPath;
const DETAIL_BULAN_JSON_PATH = databaseConfig.localhost.detailBulanPath;
const HAPUS_PEMASUKAN_JSON_PATH = databaseConfig.localhost.hapusPemasukanPath;
const HAPUS_PENGELUARAN_JSON_PATH = databaseConfig.localhost.hapusPengeluaranPath;
const HAPUS_SISWA_JSON_PATH = databaseConfig.localhost.hapusSiswaPath;
const HAPUS_USER_JSON_PATH = databaseConfig.localhost.hapusUserPath;
const AUTH_SESSIONS_JSON_PATH = databaseConfig.localhost.authSessionsPath;

type LocalDbScope =
  | 'pengaturan'
  | 'admin'
  | 'siswa'
  | 'memasukan'
  | 'pengeluaran'
  | 'tagihan'
  | 'absensi'
  | 'detail_bulan'
  | 'hapus_pemasukan'
  | 'hapus_pengeluaran'
  | 'hapus_siswa'
  | 'hapus_user'
  | 'auth_sessions';

const ALL_LOCAL_DB_SCOPES: LocalDbScope[] = [
  'pengaturan',
  'admin',
  'siswa',
  'memasukan',
  'pengeluaran',
  'tagihan',
  'absensi',
  'detail_bulan',
  'hapus_pemasukan',
  'hapus_pengeluaran',
  'hapus_siswa',
  'hapus_user',
  'auth_sessions',
];

let seedPromise: Promise<void> | null = null;
let seeded = false;

function chunkArray<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
}

function writeJsonAtomic(filePath: string, payload: unknown): void {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmpPath = `${filePath}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(payload, null, 2), 'utf-8');
  fs.renameSync(tmpPath, filePath);
}

function tryWriteJsonAtomic(filePath: string, payload: unknown): void {
  try {
    writeJsonAtomic(filePath, payload);
  } catch {
    // Abaikan jika direktori data/ bersifat read-only saat pembacaan awal
  }
}

function readJsonFileSafe<T>(filePath: string): T | null {
  if (!fs.existsSync(filePath)) return null;
  try {
    const raw = fs.readFileSync(filePath, 'utf-8');
    if (!raw.trim()) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

function extractCashList(
  raw: { cashTransactions?: CashTransaction[] } | CashTransaction[] | null
): CashTransaction[] | null {
  if (!raw) return null;
  if (Array.isArray(raw)) return raw;
  if (Array.isArray(raw.cashTransactions)) return raw.cashTransactions;
  return null;
}

function appendJsonArchive(filePath: string, listKey: string, entry: Record<string, unknown>): void {
  appendJsonArchiveBatch(filePath, listKey, [entry]);
}

function appendJsonArchiveBatch(
  filePath: string,
  listKey: string,
  entries: Record<string, unknown>[]
): void {
  if (entries.length === 0) return;
  try {
    const existing = readJsonFileSafe<Record<string, unknown> | unknown[]>(filePath);
    const list = Array.isArray(existing)
      ? existing
      : existing && Array.isArray(existing[listKey])
      ? (existing[listKey] as unknown[])
      : [];
    const byId = new Map<string, Record<string, unknown>>();
    const withoutId: unknown[] = [];
    for (const item of [...list, ...entries]) {
      if (item && typeof item === 'object' && !Array.isArray(item)) {
        const rec = item as Record<string, unknown>;
        if (typeof rec.id === 'string' && rec.id.trim() !== '') {
          byId.set(rec.id, rec);
          continue;
        }
      }
      withoutId.push(item);
    }
    writeJsonAtomic(filePath, { [listKey]: [...withoutId, ...Array.from(byId.values())] });
  } catch (err) {
    console.warn(`Failed to append archive to ${filePath}:`, err);
  }
}

function loadLegacyDataset(): ClassDatabase | null {
  const legacyKelas = readJsonFileSafe<{
    settings?: ClassSettings;
    students?: Student[];
    auth?: ClassDatabase['auth'];
  }>(LEGACY_KELAS_SISWA_JSON_PATH);
  const legacySingle = readJsonFileSafe<ClassDatabase>(LEGACY_DB_JSON_PATH);

  if (legacyKelas?.settings && Array.isArray(legacyKelas.students)) {
    const seed = createSeedDatabase();
    return {
      settings: legacyKelas.settings,
      students: legacyKelas.students,
      auth: legacyKelas.auth,
      cashTransactions: legacySingle?.cashTransactions ?? seed.cashTransactions,
      monthlyDues: legacySingle?.monthlyDues ?? seed.monthlyDues,
      attendanceRecords: legacySingle?.attendanceRecords ?? seed.attendanceRecords,
    };
  }
  if (legacySingle && legacySingle.settings && Array.isArray(legacySingle.students)) {
    return legacySingle;
  }
  return null;
}

export function loadInitialDataset(): ClassDatabase {
  const pengaturanRaw = readJsonFileSafe<{ settings?: ClassSettings }>(PENGATURAN_JSON_PATH);
  const siswaRaw = readJsonFileSafe<{
    students?: Student[];
    studentPasswordHashes?: Record<string, string>;
  }>(SISWA_JSON_PATH);

  if (pengaturanRaw?.settings && Array.isArray(siswaRaw?.students)) {
    const adminRaw = readJsonFileSafe<{ adminPasswordHash?: string | null }>(ADMIN_JSON_PATH);
    const pemasukanList = extractCashList(
      readJsonFileSafe<{ cashTransactions?: CashTransaction[] } | CashTransaction[]>(MEMASUKAN_JSON_PATH)
    );
    const pengeluaranList = extractCashList(
      readJsonFileSafe<{ cashTransactions?: CashTransaction[] } | CashTransaction[]>(PENGELUARAN_JSON_PATH)
    );
    const legacyKasList = extractCashList(
      readJsonFileSafe<{ cashTransactions?: CashTransaction[] } | CashTransaction[]>(KAS_KELAS_JSON_PATH)
    );
    const tagihanRaw = readJsonFileSafe<{ monthlyDues?: MonthlyDueRecord[] } | MonthlyDueRecord[]>(
      TAGIHAN_JSON_PATH
    );
    const absensiRaw = readJsonFileSafe<{ attendanceRecords?: AttendanceRecord[] } | AttendanceRecord[]>(
      ABSENSI_JSON_PATH
    );
    const seed = createSeedDatabase();

    let combinedCash: CashTransaction[];
    if (pemasukanList !== null || pengeluaranList !== null) {
      combinedCash = [...(pemasukanList || []), ...(pengeluaranList || [])];
    } else if (legacyKasList !== null) {
      combinedCash = legacyKasList;
    } else {
      combinedCash = seed.cashTransactions;
    }

    return {
      settings: pengaturanRaw.settings,
      students: siswaRaw.students,
      auth: {
        adminPasswordHash: adminRaw?.adminPasswordHash ?? undefined,
        studentPasswordHashes: siswaRaw.studentPasswordHashes || {},
      },
      cashTransactions: combinedCash,
      monthlyDues: Array.isArray(tagihanRaw)
        ? tagihanRaw
        : Array.isArray(tagihanRaw?.monthlyDues)
        ? tagihanRaw.monthlyDues
        : seed.monthlyDues,
      attendanceRecords: Array.isArray(absensiRaw)
        ? absensiRaw
        : Array.isArray(absensiRaw?.attendanceRecords)
        ? absensiRaw.attendanceRecords
        : seed.attendanceRecords,
    };
  }

  return loadLegacyDataset() ?? createSeedDatabase();
}

function readLocalDb(): ClassDatabase {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  } catch {
    // Abaikan jika filesystem hosting bersifat read-only; baca file yang sudah ada
  }

  let fallbackSource: ClassDatabase | null = null;
  const getFallback = (): ClassDatabase => {
    if (!fallbackSource) {
      fallbackSource = loadLegacyDataset() ?? createSeedDatabase();
    }
    return fallbackSource;
  };

  // 1. Pengaturan kelas (data/pengaturan.json)
  const pengaturanRaw = readJsonFileSafe<{ settings?: ClassSettings }>(PENGATURAN_JSON_PATH);
  let settings: ClassSettings;
  if (pengaturanRaw?.settings) {
    settings = pengaturanRaw.settings;
  } else {
    settings = getFallback().settings;
    tryWriteJsonAtomic(PENGATURAN_JSON_PATH, { settings });
  }

  // 2. Data Admin (data/admin.json)
  const adminRaw = readJsonFileSafe<{
    displayName?: string;
    treasurerName?: string;
    adminPasswordHash?: string | null;
  }>(ADMIN_JSON_PATH);
  let adminPasswordHash: string | undefined;
  if (adminRaw && Object.prototype.hasOwnProperty.call(adminRaw, 'adminPasswordHash')) {
    adminPasswordHash =
      typeof adminRaw.adminPasswordHash === 'string' && adminRaw.adminPasswordHash.length > 0
        ? adminRaw.adminPasswordHash
        : undefined;
  } else {
    adminPasswordHash = getFallback().auth?.adminPasswordHash;
    tryWriteJsonAtomic(ADMIN_JSON_PATH, {
      displayName: settings.homeroomTeacher,
      treasurerName: settings.treasurerName,
      adminPasswordHash: adminPasswordHash ?? null,
    });
  }

  // 3. Data Siswa & akun siswa (data/siswa.json)
  const siswaRaw = readJsonFileSafe<{
    students?: Student[];
    studentPasswordHashes?: Record<string, string>;
  }>(SISWA_JSON_PATH);
  let studentsList: Student[];
  let studentPasswordHashes: Record<string, string>;
  if (Array.isArray(siswaRaw?.students)) {
    studentsList = siswaRaw.students;
    studentPasswordHashes = siswaRaw.studentPasswordHashes || {};
  } else {
    const fb = getFallback();
    studentsList = fb.students;
    studentPasswordHashes = fb.auth?.studentPasswordHashes || {};
    tryWriteJsonAtomic(SISWA_JSON_PATH, {
      students: studentsList,
      studentPasswordHashes,
    });
  }

  // 4. Pemasukan (data/memasukan.json) & Pengeluaran (data/pengeluaran.json)
  const memasukanRaw = extractCashList(
    readJsonFileSafe<{ cashTransactions?: CashTransaction[] } | CashTransaction[]>(MEMASUKAN_JSON_PATH)
  );
  const pengeluaranRaw = extractCashList(
    readJsonFileSafe<{ cashTransactions?: CashTransaction[] } | CashTransaction[]>(PENGELUARAN_JSON_PATH)
  );
  const legacyKasRaw = extractCashList(
    readJsonFileSafe<{ cashTransactions?: CashTransaction[] } | CashTransaction[]>(KAS_KELAS_JSON_PATH)
  );

  let memasukanList: CashTransaction[];
  let pengeluaranList: CashTransaction[];

  if (memasukanRaw !== null || pengeluaranRaw !== null) {
    memasukanList = memasukanRaw || [];
    pengeluaranList = pengeluaranRaw || [];
  } else if (legacyKasRaw !== null) {
    memasukanList = legacyKasRaw.filter((t) => t.type === 'masuk');
    pengeluaranList = legacyKasRaw.filter((t) => t.type === 'keluar');
  } else {
    const fb = getFallback();
    memasukanList = fb.cashTransactions.filter((t) => t.type === 'masuk');
    pengeluaranList = fb.cashTransactions.filter((t) => t.type === 'keluar');
  }

  if (!fs.existsSync(MEMASUKAN_JSON_PATH)) {
    tryWriteJsonAtomic(MEMASUKAN_JSON_PATH, { cashTransactions: memasukanList });
  }
  if (!fs.existsSync(PENGELUARAN_JSON_PATH)) {
    tryWriteJsonAtomic(PENGELUARAN_JSON_PATH, { cashTransactions: pengeluaranList });
  }

  const cashTransactionsList = [...memasukanList, ...pengeluaranList];

  // 5. Data Tagihan (data/tagihan.json)
  const tagihanRaw = readJsonFileSafe<{ monthlyDues?: MonthlyDueRecord[] } | MonthlyDueRecord[]>(
    TAGIHAN_JSON_PATH
  );
  let monthlyDuesList: MonthlyDueRecord[];
  if (Array.isArray(tagihanRaw)) {
    monthlyDuesList = tagihanRaw;
  } else if (Array.isArray(tagihanRaw?.monthlyDues)) {
    monthlyDuesList = tagihanRaw.monthlyDues;
  } else {
    monthlyDuesList = getFallback().monthlyDues;
    tryWriteJsonAtomic(TAGIHAN_JSON_PATH, { monthlyDues: monthlyDuesList });
  }

  // 6. Data Absensi (data/absensi.json)
  const absensiRaw = readJsonFileSafe<{ attendanceRecords?: AttendanceRecord[] } | AttendanceRecord[]>(
    ABSENSI_JSON_PATH
  );
  let attendanceList: AttendanceRecord[];
  if (Array.isArray(absensiRaw)) {
    attendanceList = absensiRaw;
  } else if (Array.isArray(absensiRaw?.attendanceRecords)) {
    attendanceList = absensiRaw.attendanceRecords;
  } else {
    attendanceList = getFallback().attendanceRecords;
    tryWriteJsonAtomic(ABSENSI_JSON_PATH, { attendanceRecords: attendanceList });
  }

  return {
    settings,
    students: studentsList,
    auth: {
      adminPasswordHash,
      studentPasswordHashes,
    },
    cashTransactions: cashTransactionsList,
    monthlyDues: monthlyDuesList,
    attendanceRecords: attendanceList,
  };
}

function writeLocalDb(data: ClassDatabase, scopes: LocalDbScope[] = ALL_LOCAL_DB_SCOPES): void {
  const scopeSet = new Set<LocalDbScope>(scopes);
  if (scopeSet.has('pengaturan')) {
    writeJsonAtomic(PENGATURAN_JSON_PATH, {
      settings: data.settings,
    });
  }
  if (scopeSet.has('admin')) {
    writeJsonAtomic(ADMIN_JSON_PATH, {
      displayName: data.settings.homeroomTeacher,
      treasurerName: data.settings.treasurerName,
      adminPasswordHash: data.auth?.adminPasswordHash ?? null,
    });
  }
  if (scopeSet.has('siswa')) {
    writeJsonAtomic(SISWA_JSON_PATH, {
      students: data.students,
      studentPasswordHashes: data.auth?.studentPasswordHashes || {},
    });
  }
  if (scopeSet.has('memasukan')) {
    writeJsonAtomic(MEMASUKAN_JSON_PATH, {
      cashTransactions: data.cashTransactions.filter((t) => t.type === 'masuk'),
    });
  }
  if (scopeSet.has('pengeluaran')) {
    writeJsonAtomic(PENGELUARAN_JSON_PATH, {
      cashTransactions: data.cashTransactions.filter((t) => t.type === 'keluar'),
    });
  }
  if ((scopeSet.has('memasukan') || scopeSet.has('pengeluaran')) && fs.existsSync(KAS_KELAS_JSON_PATH)) {
    writeJsonAtomic(KAS_KELAS_JSON_PATH, {
      cashTransactions: data.cashTransactions,
    });
  }
  if (scopeSet.has('tagihan')) {
    writeJsonAtomic(TAGIHAN_JSON_PATH, {
      monthlyDues: data.monthlyDues,
    });
  }
  if (scopeSet.has('absensi')) {
    writeJsonAtomic(ABSENSI_JSON_PATH, {
      attendanceRecords: data.attendanceRecords,
    });
  }
}

function isUndefinedTableError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const errObj = error as { code?: unknown; cause?: { code?: unknown } };
  return errObj.code === '42P01' || errObj.cause?.code === '42P01';
}

function isUndefinedColumnError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const errObj = error as { code?: unknown; cause?: { code?: unknown } };
  return errObj.code === '42703' || errObj.cause?.code === '42703';
}

// =========================================================================
// MYSQL SCHEMA & SEEDING (SINKRON DENGAN /ruangkelas.sql & /api/index.php)
// =========================================================================

async function ensureMysqlDatabaseExists(): Promise<void> {
  const dbName = databaseConfig.mysql.database;
  const candidates = getMysqlTargetCandidates();
  let lastError: unknown;

  for (const target of candidates) {
    const testPool = createMysqlPoolForTarget(target, true, 2);
    try {
      await testPool.query('SELECT 1');
      await testPool.end().catch(() => undefined);
      setResolvedMysqlTarget(target);
      return;
    } catch (err) {
      await testPool.end().catch(() => undefined);
      const msg = err instanceof Error ? err.message : String(err);
      const code = err && typeof err === 'object' && 'code' in err ? String((err as { code: unknown }).code) : '';
      if (code === 'ER_BAD_DB_ERROR' || msg.includes('Unknown database')) {
        const rootPool = createMysqlPoolForTarget(target, false, 2);
        try {
          const safeDb = dbName.replace(/`/g, '``');
          await rootPool.query(
            `CREATE DATABASE IF NOT EXISTS \`${safeDb}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`
          );
          setResolvedMysqlTarget(target);
          return;
        } catch (createErr) {
          lastError = createErr;
        } finally {
          await rootPool.end().catch(() => undefined);
        }
      } else {
        lastError = err;
      }
    }
  }

  throw lastError ?? new Error('Gagal terhubung ke server MySQL.');
}

async function ensureMysqlColumnExists(table: string, column: string, definition: string): Promise<void> {
  const pool = getMysqlPool(true);
  const [rows] = await pool.query<RowDataPacket[]>(
    'SELECT DATA_TYPE, CHARACTER_MAXIMUM_LENGTH FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?',
    [table, column]
  );
  const safeTable = table.replace(/`/g, '``');
  const safeCol = column.replace(/`/g, '``');
  if (rows.length === 0) {
    await pool.query(`ALTER TABLE \`${safeTable}\` ADD COLUMN \`${safeCol}\` ${definition}`);
    return;
  }

  const currentType = String(rows[0]?.DATA_TYPE ?? '').toLowerCase();
  const currentMaxLen = Number(rows[0]?.CHARACTER_MAXIMUM_LENGTH ?? 0);
  const upperDef = definition.toUpperCase();
  const wantsLongtext = upperDef.includes('LONGTEXT');
  const varcharMatch = upperDef.match(/VARCHAR\((\d+)\)/);
  const targetVarcharLen = varcharMatch ? Number(varcharMatch[1]) : 0;

  if ((wantsLongtext && currentType === 'text') || (targetVarcharLen > 0 && currentType === 'varchar' && currentMaxLen > 0 && currentMaxLen < targetVarcharLen)) {
    try {
      await pool.query(`ALTER TABLE \`${safeTable}\` MODIFY COLUMN \`${safeCol}\` ${definition}`);
    } catch {
      // Ignore if DB user lacks ALTER privilege on existing table
    }
  }
}

async function ensureMysqlSchemaAndSeed(): Promise<void> {
  await ensureMysqlDatabaseExists();
  const pool = getMysqlPool(true);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS \`class_settings\` (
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
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);

  await ensureMysqlColumnExists('class_settings', 'homeroom_avatar_url', 'LONGTEXT NULL');
  await ensureMysqlColumnExists('class_settings', 'reminder_template', 'LONGTEXT NOT NULL');
  await ensureMysqlColumnExists('class_settings', 'school_logo_url', 'LONGTEXT NULL');
  await ensureMysqlColumnExists('class_settings', 'website_icon_url', 'LONGTEXT NULL');
  await ensureMysqlColumnExists('class_settings', 'admin_password_hash', 'VARCHAR(255) NULL');

  await pool.query(`
    CREATE TABLE IF NOT EXISTS \`students\` (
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
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);
  await ensureMysqlColumnExists('students', 'avatar_url', 'LONGTEXT NULL');
  await ensureMysqlColumnExists('students', 'password_hash', 'VARCHAR(255) NULL');

  await pool.query(`
    CREATE TABLE IF NOT EXISTS \`memasukan\` (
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
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);
  await ensureMysqlColumnExists('memasukan', 'description', 'LONGTEXT NOT NULL');
  await ensureMysqlColumnExists('memasukan', 'student_id', 'VARCHAR(64) NULL');
  await ensureMysqlColumnExists('memasukan', 'due_month', 'VARCHAR(16) NULL');
  await ensureMysqlColumnExists('memasukan', 'due_week', 'INT NULL');

  await pool.query(`
    CREATE TABLE IF NOT EXISTS \`pengeluaran\` (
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
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);
  await ensureMysqlColumnExists('pengeluaran', 'description', 'LONGTEXT NOT NULL');
  await ensureMysqlColumnExists('pengeluaran', 'student_id', 'VARCHAR(64) NULL');
  await ensureMysqlColumnExists('pengeluaran', 'due_month', 'VARCHAR(16) NULL');
  await ensureMysqlColumnExists('pengeluaran', 'due_week', 'INT NULL');

  await pool.query(`
    CREATE TABLE IF NOT EXISTS \`monthly_dues\` (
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
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);
  await ensureMysqlColumnExists('monthly_dues', 'paid_weeks', 'LONGTEXT NOT NULL');
  await ensureMysqlColumnExists('monthly_dues', 'paid_at', 'VARCHAR(64) NULL');
  await ensureMysqlColumnExists('monthly_dues', 'note', 'LONGTEXT NULL');

  await pool.query(`
    CREATE TABLE IF NOT EXISTS \`attendance_records\` (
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
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);
  await ensureMysqlColumnExists('attendance_records', 'reason', 'LONGTEXT NULL');
  await ensureMysqlColumnExists('attendance_records', 'proof_url', 'LONGTEXT NULL');
  await ensureMysqlColumnExists('attendance_records', 'proof_file_name', 'VARCHAR(255) NULL');
  await ensureMysqlColumnExists('attendance_records', 'proof_mime_type', 'VARCHAR(120) NULL');

  await pool.query(`
    CREATE TABLE IF NOT EXISTS \`detail_bulan\` (
      \`month\` VARCHAR(16) NOT NULL PRIMARY KEY,
      \`details_json\` LONGTEXT NOT NULL,
      \`updated_at\` VARCHAR(64) NOT NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);
  await ensureMysqlColumnExists('detail_bulan', 'details_json', 'LONGTEXT NOT NULL');

  await pool.query(`
    CREATE TABLE IF NOT EXISTS \`hapus_pemasukan\` (
      \`id\` VARCHAR(80) NOT NULL PRIMARY KEY,
      \`payload_json\` LONGTEXT NOT NULL,
      \`deleted_at\` VARCHAR(64) NOT NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);
  await ensureMysqlColumnExists('hapus_pemasukan', 'payload_json', 'LONGTEXT NOT NULL');

  await pool.query(`
    CREATE TABLE IF NOT EXISTS \`hapus_pengeluaran\` (
      \`id\` VARCHAR(80) NOT NULL PRIMARY KEY,
      \`payload_json\` LONGTEXT NOT NULL,
      \`deleted_at\` VARCHAR(64) NOT NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);
  await ensureMysqlColumnExists('hapus_pengeluaran', 'payload_json', 'LONGTEXT NOT NULL');

  await pool.query(`
    CREATE TABLE IF NOT EXISTS \`hapus_siswa\` (
      \`id\` VARCHAR(80) NOT NULL PRIMARY KEY,
      \`payload_json\` LONGTEXT NOT NULL,
      \`deleted_at\` VARCHAR(64) NOT NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);
  await ensureMysqlColumnExists('hapus_siswa', 'payload_json', 'LONGTEXT NOT NULL');

  await pool.query(`
    CREATE TABLE IF NOT EXISTS \`hapus_user\` (
      \`id\` VARCHAR(80) NOT NULL PRIMARY KEY,
      \`payload_json\` LONGTEXT NOT NULL,
      \`deleted_at\` VARCHAR(64) NOT NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);
  await ensureMysqlColumnExists('hapus_user', 'payload_json', 'LONGTEXT NOT NULL');

  await pool.query(`
    CREATE TABLE IF NOT EXISTS \`auth_sessions\` (
      \`id\` INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
      \`action\` VARCHAR(32) NOT NULL,
      \`user_json\` LONGTEXT NOT NULL,
      \`logged_at\` VARCHAR(64) NOT NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);
  await ensureMysqlColumnExists('auth_sessions', 'user_json', 'LONGTEXT NOT NULL');

  // Migrate legacy cash_transactions if present and split tables are empty
  try {
    const [legacyTables] = await pool.query<RowDataPacket[]>(
      "SELECT COUNT(*) AS cnt FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'cash_transactions'"
    );
    if (Number(legacyTables[0]?.cnt ?? 0) > 0) {
      const [masukCntRows] = await pool.query<RowDataPacket[]>('SELECT COUNT(*) AS cnt FROM memasukan');
      const [keluarCntRows] = await pool.query<RowDataPacket[]>('SELECT COUNT(*) AS cnt FROM pengeluaran');
      if (Number(masukCntRows[0]?.cnt ?? 0) === 0 && Number(keluarCntRows[0]?.cnt ?? 0) === 0) {
        await pool.query(
          "INSERT IGNORE INTO memasukan (id, date, type, category, description, amount, student_id, due_month, due_week, recorded_by, created_at) SELECT id, date, 'masuk', category, description, amount, student_id, due_month, due_week, recorded_by, created_at FROM cash_transactions WHERE type = 'masuk'"
        );
        await pool.query(
          "INSERT IGNORE INTO pengeluaran (id, date, type, category, description, amount, student_id, due_month, due_week, recorded_by, created_at) SELECT id, date, 'keluar', category, description, amount, student_id, due_month, due_week, recorded_by, created_at FROM cash_transactions WHERE type = 'keluar'"
        );
      }
    }
  } catch {
    // Ignore optional legacy table check
  }

  const [existingRows] = await pool.query<RowDataPacket[]>('SELECT COUNT(*) AS cnt FROM class_settings');
  if (Number(existingRows[0]?.cnt ?? 0) > 0) {
    return;
  }

  const initial = loadInitialDataset();
  await pool.query(
    `INSERT IGNORE INTO class_settings
      (id, class_name, school_name, academic_year, homeroom_teacher, homeroom_avatar_url, treasurer_name, monthly_due_amount, due_day_of_month, reminder_template, admin_password_hash, school_logo_url, website_icon_url)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      SETTINGS_ROW_ID,
      initial.settings.className,
      initial.settings.schoolName,
      initial.settings.academicYear,
      initial.settings.homeroomTeacher,
      initial.settings.homeroomAvatarUrl ?? null,
      initial.settings.treasurerName,
      initial.settings.monthlyDueAmount,
      initial.settings.dueDayOfMonth,
      initial.settings.reminderTemplate,
      initial.auth?.adminPasswordHash ?? null,
      initial.settings.schoolLogoUrl ?? null,
      initial.settings.websiteIconUrl ?? null,
    ]
  );

  if (initial.students.length > 0) {
    const studentHashes = initial.auth?.studentPasswordHashes || {};
    for (const batch of chunkArray(initial.students, 100)) {
      const placeholders = batch.map(() => '(?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').join(', ');
      const values = batch.flatMap((s) => [
        s.id,
        s.absenNo,
        s.nis,
        s.name,
        s.gender,
        s.phone || '',
        s.parentPhone || '',
        s.role ?? null,
        s.avatarUrl ?? null,
        studentHashes[s.id] ?? null,
      ]);
      await pool.query(
        `INSERT IGNORE INTO students (id, absen_no, nis, name, gender, phone, parent_phone, role, avatar_url, password_hash) VALUES ${placeholders}`,
        values
      );
    }
  }

  const masukList = initial.cashTransactions.filter((t) => t.type === 'masuk');
  for (const batch of chunkArray(masukList, 150)) {
    const placeholders = batch.map(() => '(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').join(', ');
    const values = batch.flatMap((tx) => [
      tx.id,
      tx.date,
      'masuk',
      tx.category,
      tx.description,
      tx.amount,
      tx.studentId ?? null,
      tx.dueMonth ?? null,
      tx.dueWeek ?? null,
      tx.recordedBy,
      tx.createdAt,
    ]);
    await pool.query(
      `INSERT IGNORE INTO memasukan (id, date, type, category, description, amount, student_id, due_month, due_week, recorded_by, created_at) VALUES ${placeholders}`,
      values
    );
  }

  const keluarList = initial.cashTransactions.filter((t) => t.type === 'keluar');
  for (const batch of chunkArray(keluarList, 150)) {
    const placeholders = batch.map(() => '(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').join(', ');
    const values = batch.flatMap((tx) => [
      tx.id,
      tx.date,
      'keluar',
      tx.category,
      tx.description,
      tx.amount,
      tx.studentId ?? null,
      tx.dueMonth ?? null,
      tx.dueWeek ?? null,
      tx.recordedBy,
      tx.createdAt,
    ]);
    await pool.query(
      `INSERT IGNORE INTO pengeluaran (id, date, type, category, description, amount, student_id, due_month, due_week, recorded_by, created_at) VALUES ${placeholders}`,
      values
    );
  }

  if (initial.monthlyDues.length > 0) {
    for (const batch of chunkArray(initial.monthlyDues, 150)) {
      const placeholders = batch.map(() => '(?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').join(', ');
      const values = batch.flatMap((d) => [
        d.id,
        d.month,
        d.studentId,
        d.amount,
        d.status,
        JSON.stringify(Array.isArray(d.paidWeeks) ? d.paidWeeks : []),
        d.paidAt ?? null,
        d.lastRemindedAt ?? null,
        d.reminderCount ?? 0,
        d.note ?? null,
      ]);
      await pool.query(
        `INSERT IGNORE INTO monthly_dues (id, month, student_id, amount, status, paid_weeks, paid_at, last_reminded_at, reminder_count, note) VALUES ${placeholders}`,
        values
      );
    }
  }

  if (initial.attendanceRecords.length > 0) {
    for (const batch of chunkArray(initial.attendanceRecords, 150)) {
      const placeholders = batch.map(() => '(?, ?, ?, ?, ?, ?, ?, ?, ?)').join(', ');
      const values = batch.flatMap((r) => [
        r.id,
        r.date,
        r.studentId,
        r.status,
        r.reason ?? null,
        r.proofUrl ?? null,
        r.proofFileName ?? null,
        r.proofMimeType ?? null,
        r.recordedAt,
      ]);
      await pool.query(
        `INSERT IGNORE INTO attendance_records (id, date, student_id, status, reason, proof_url, proof_file_name, proof_mime_type, recorded_at) VALUES ${placeholders}`,
        values
      );
    }
  }

  // Seed detail_bulan, archive tables (hapus_*), and auth_sessions if present in data/
  const detailBulanRaw = readJsonFileSafe<Record<string, unknown>>(DETAIL_BULAN_JSON_PATH);
  if (detailBulanRaw && typeof detailBulanRaw === 'object' && !Array.isArray(detailBulanRaw)) {
    const nowIso = new Date().toISOString();
    for (const [monthKey, detailObj] of Object.entries(detailBulanRaw)) {
      if (!monthKey) continue;
      await pool.query(
        'INSERT IGNORE INTO detail_bulan (month, details_json, updated_at) VALUES (?, ?, ?)',
        [monthKey, JSON.stringify(detailObj ?? {}), nowIso]
      );
    }
  }

  const archiveSeeds: Array<{ filePath: string; listKey: string; table: string }> = [
    { filePath: HAPUS_PEMASUKAN_JSON_PATH, listKey: 'deletedTransactions', table: 'hapus_pemasukan' },
    { filePath: HAPUS_PENGELUARAN_JSON_PATH, listKey: 'deletedTransactions', table: 'hapus_pengeluaran' },
    { filePath: HAPUS_SISWA_JSON_PATH, listKey: 'deletedStudents', table: 'hapus_siswa' },
    { filePath: HAPUS_USER_JSON_PATH, listKey: 'deletedUsers', table: 'hapus_user' },
  ];
  for (const arc of archiveSeeds) {
    const rawArc = readJsonFileSafe<Record<string, unknown> | unknown[]>(arc.filePath);
    const list = Array.isArray(rawArc)
      ? rawArc
      : rawArc && Array.isArray(rawArc[arc.listKey])
      ? (rawArc[arc.listKey] as unknown[])
      : [];
    for (const item of list) {
      if (!item || typeof item !== 'object') continue;
      const rec = item as Record<string, unknown>;
      const idVal = String(rec.id || crypto.randomUUID());
      const deletedAtVal = String(rec.deletedAt || new Date().toISOString());
      await pool.query(
        `INSERT IGNORE INTO \`${arc.table}\` (id, payload_json, deleted_at) VALUES (?, ?, ?)`,
        [idVal, JSON.stringify(rec), deletedAtVal]
      );
    }
  }

  const [sessionCntRows] = await pool.query<RowDataPacket[]>('SELECT COUNT(*) AS cnt FROM auth_sessions');
  if (Number(sessionCntRows[0]?.cnt ?? 0) === 0) {
    const sessionsRaw = readJsonFileSafe<{ sessions?: Array<Record<string, unknown>> } | Array<Record<string, unknown>>>(
      AUTH_SESSIONS_JSON_PATH
    );
    const sessionsList = Array.isArray(sessionsRaw)
      ? sessionsRaw
      : Array.isArray(sessionsRaw?.sessions)
      ? sessionsRaw.sessions
      : [];
    let sessionIdx = 0;
    for (const s of sessionsList) {
      if (!s || typeof s !== 'object') continue;
      sessionIdx += 1;
      const explicitId = Number.isInteger(Number(s.id)) && Number(s.id) > 0 ? Number(s.id) : sessionIdx;
      await pool.query(
        'INSERT IGNORE INTO auth_sessions (id, action, user_json, logged_at) VALUES (?, ?, ?, ?)',
        [
          explicitId,
          String(s.action || 'login'),
          JSON.stringify(s.user ?? {}),
          String(s.loggedAt || new Date().toISOString()),
        ]
      );
    }
  }
}

// =========================================================================
// POSTGRESQL SCHEMA & SEEDING (EXTERNAL POSTGRESQL)
// =========================================================================

async function ensurePostgresSchemaTables(): Promise<void> {
  const pool = createPool();
  await pool.query(`
    CREATE TABLE IF NOT EXISTS "class_settings" (
      "id" integer PRIMARY KEY NOT NULL,
      "class_name" text NOT NULL,
      "school_name" text NOT NULL,
      "academic_year" text NOT NULL,
      "homeroom_teacher" text NOT NULL,
      "homeroom_avatar_url" text,
      "treasurer_name" text NOT NULL,
      "monthly_due_amount" integer NOT NULL,
      "due_day_of_month" integer NOT NULL,
      "reminder_template" text NOT NULL,
      "admin_password_hash" text,
      "school_logo_url" text,
      "website_icon_url" text
    );
    ALTER TABLE "class_settings" ADD COLUMN IF NOT EXISTS "school_logo_url" text;
    ALTER TABLE "class_settings" ADD COLUMN IF NOT EXISTS "website_icon_url" text;
    CREATE TABLE IF NOT EXISTS "students" (
      "id" text PRIMARY KEY NOT NULL,
      "absen_no" integer NOT NULL,
      "nis" text NOT NULL,
      "name" text NOT NULL,
      "gender" text NOT NULL,
      "phone" text DEFAULT '' NOT NULL,
      "parent_phone" text DEFAULT '' NOT NULL,
      "role" text,
      "avatar_url" text,
      "password_hash" text
    );
    CREATE TABLE IF NOT EXISTS "memasukan" (
      "id" text PRIMARY KEY NOT NULL,
      "date" text NOT NULL,
      "type" text DEFAULT 'masuk' NOT NULL,
      "category" text NOT NULL,
      "description" text NOT NULL,
      "amount" integer NOT NULL,
      "student_id" text,
      "due_month" text,
      "due_week" integer,
      "recorded_by" text NOT NULL,
      "created_at" text NOT NULL
    );
    CREATE TABLE IF NOT EXISTS "pengeluaran" (
      "id" text PRIMARY KEY NOT NULL,
      "date" text NOT NULL,
      "type" text DEFAULT 'keluar' NOT NULL,
      "category" text NOT NULL,
      "description" text NOT NULL,
      "amount" integer NOT NULL,
      "student_id" text,
      "due_month" text,
      "due_week" integer,
      "recorded_by" text NOT NULL,
      "created_at" text NOT NULL
    );
    CREATE TABLE IF NOT EXISTS "monthly_dues" (
      "id" text PRIMARY KEY NOT NULL,
      "month" text NOT NULL,
      "student_id" text NOT NULL REFERENCES "students"("id") ON DELETE CASCADE,
      "amount" integer NOT NULL,
      "status" text NOT NULL,
      "paid_weeks" jsonb DEFAULT '[]'::jsonb NOT NULL,
      "paid_at" text,
      "last_reminded_at" text,
      "reminder_count" integer DEFAULT 0 NOT NULL,
      "note" text
    );
    CREATE TABLE IF NOT EXISTS "attendance_records" (
      "id" text PRIMARY KEY NOT NULL,
      "date" text NOT NULL,
      "student_id" text NOT NULL REFERENCES "students"("id") ON DELETE CASCADE,
      "status" text NOT NULL,
      "reason" text,
      "proof_url" text,
      "proof_file_name" text,
      "proof_mime_type" text,
      "recorded_at" text NOT NULL
    );
    CREATE TABLE IF NOT EXISTS "detail_bulan" (
      "month" text PRIMARY KEY NOT NULL,
      "details_json" text NOT NULL,
      "updated_at" text NOT NULL
    );
    CREATE TABLE IF NOT EXISTS "hapus_pemasukan" (
      "id" text PRIMARY KEY NOT NULL,
      "payload_json" text NOT NULL,
      "deleted_at" text NOT NULL
    );
    CREATE TABLE IF NOT EXISTS "hapus_pengeluaran" (
      "id" text PRIMARY KEY NOT NULL,
      "payload_json" text NOT NULL,
      "deleted_at" text NOT NULL
    );
    CREATE TABLE IF NOT EXISTS "hapus_siswa" (
      "id" text PRIMARY KEY NOT NULL,
      "payload_json" text NOT NULL,
      "deleted_at" text NOT NULL
    );
    CREATE TABLE IF NOT EXISTS "hapus_user" (
      "id" text PRIMARY KEY NOT NULL,
      "payload_json" text NOT NULL,
      "deleted_at" text NOT NULL
    );
    CREATE TABLE IF NOT EXISTS "auth_sessions" (
      "id" serial PRIMARY KEY NOT NULL,
      "action" text NOT NULL,
      "user_json" text NOT NULL,
      "logged_at" text NOT NULL
    );
  `);

  // Migrate legacy cash_transactions if present
  try {
    const legacyCheck = await pool.query(
      "SELECT to_regclass('public.cash_transactions') AS reg"
    );
    if (legacyCheck.rows[0]?.reg) {
      const mCnt = await pool.query('SELECT COUNT(*)::int AS cnt FROM "memasukan"');
      const pCnt = await pool.query('SELECT COUNT(*)::int AS cnt FROM "pengeluaran"');
      if (mCnt.rows[0]?.cnt === 0 && pCnt.rows[0]?.cnt === 0) {
        await pool.query(
          'INSERT INTO "memasukan" ("id","date","type","category","description","amount","student_id","due_month","due_week","recorded_by","created_at") SELECT "id","date",\'masuk\',"category","description","amount","student_id","due_month","due_week","recorded_by","created_at" FROM "cash_transactions" WHERE "type"=\'masuk\' ON CONFLICT DO NOTHING'
        );
        await pool.query(
          'INSERT INTO "pengeluaran" ("id","date","type","category","description","amount","student_id","due_month","due_week","recorded_by","created_at") SELECT "id","date",\'keluar\',"category","description","amount","student_id","due_month","due_week","recorded_by","created_at" FROM "cash_transactions" WHERE "type"=\'keluar\' ON CONFLICT DO NOTHING'
        );
      }
    }
  } catch {
    // Ignore legacy table check
  }
}

export async function ensureDatabaseSeeded(): Promise<void> {
  if (isMysqlActive()) {
    if (seeded) return;
    if (seedPromise) return seedPromise;

    seedPromise = (async () => {
      try {
        await withMysqlRetry(() => ensureMysqlSchemaAndSeed(), 2, 300);
        clearLastMysqlError();
        seeded = true;
      } catch (error) {
        markMysqlUnavailable(error);
        if (!isMysqlActive()) {
          readLocalDb();
          seeded = true;
        } else {
          throw new Error('Gagal terhubung ke database MySQL.', { cause: error });
        }
      } finally {
        seedPromise = null;
      }
    })();

    return seedPromise;
  }

  if (!isPostgresActive()) {
    readLocalDb();
    seeded = true;
    return;
  }

  if (seeded) return;
  if (seedPromise) return seedPromise;

  seedPromise = (async () => {
    try {
      await ensurePostgresSchemaTables();
      const existing = await withPgRetry(async () => {
        try {
          return await db
            .select({ id: classSettings.id })
            .from(classSettings)
            .limit(1);
        } catch (err) {
          if (isUndefinedTableError(err)) {
            await ensurePostgresSchemaTables();
            return await db
              .select({ id: classSettings.id })
              .from(classSettings)
              .limit(1);
          }
          throw err;
        }
      }, 3, 500);
      clearLastPostgresError();

      if (existing.length > 0) {
        seeded = true;
        return;
      }

      const initial = loadInitialDataset();

      await db
        .insert(classSettings)
        .values({
          id: SETTINGS_ROW_ID,
          className: initial.settings.className,
          schoolName: initial.settings.schoolName,
          academicYear: initial.settings.academicYear,
          homeroomTeacher: initial.settings.homeroomTeacher,
          homeroomAvatarUrl: initial.settings.homeroomAvatarUrl ?? null,
          treasurerName: initial.settings.treasurerName,
          monthlyDueAmount: initial.settings.monthlyDueAmount,
          dueDayOfMonth: initial.settings.dueDayOfMonth,
          reminderTemplate: initial.settings.reminderTemplate,
          adminPasswordHash: initial.auth?.adminPasswordHash ?? null,
          schoolLogoUrl: initial.settings.schoolLogoUrl ?? null,
          websiteIconUrl: initial.settings.websiteIconUrl ?? null,
        })
        .onConflictDoNothing();

      if (initial.students.length > 0) {
        const studentHashes = initial.auth?.studentPasswordHashes || {};
        for (const batch of chunkArray(initial.students, 100)) {
          await db
            .insert(students)
            .values(
              batch.map((s) => ({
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
              }))
            )
            .onConflictDoNothing();
        }
      }

      const masukList = initial.cashTransactions.filter((t) => t.type === 'masuk');
      for (const batch of chunkArray(masukList, 200)) {
        await db
          .insert(memasukan)
          .values(
            batch.map((tx) => ({
              id: tx.id,
              date: tx.date,
              type: 'masuk',
              category: tx.category,
              description: tx.description,
              amount: tx.amount,
              studentId: tx.studentId ?? null,
              dueMonth: tx.dueMonth ?? null,
              dueWeek: tx.dueWeek ?? null,
              recordedBy: tx.recordedBy,
              createdAt: tx.createdAt,
            }))
          )
          .onConflictDoNothing();
      }

      const keluarList = initial.cashTransactions.filter((t) => t.type === 'keluar');
      for (const batch of chunkArray(keluarList, 200)) {
        await db
          .insert(pengeluaran)
          .values(
            batch.map((tx) => ({
              id: tx.id,
              date: tx.date,
              type: 'keluar',
              category: tx.category,
              description: tx.description,
              amount: tx.amount,
              studentId: tx.studentId ?? null,
              dueMonth: tx.dueMonth ?? null,
              dueWeek: tx.dueWeek ?? null,
              recordedBy: tx.recordedBy,
              createdAt: tx.createdAt,
            }))
          )
          .onConflictDoNothing();
      }

      if (initial.monthlyDues.length > 0) {
        for (const batch of chunkArray(initial.monthlyDues, 200)) {
          await db
            .insert(monthlyDues)
            .values(
              batch.map((d) => ({
                id: d.id,
                month: d.month,
                studentId: d.studentId,
                amount: d.amount,
                status: d.status,
                paidWeeks: Array.isArray(d.paidWeeks) ? d.paidWeeks : [],
                paidAt: d.paidAt ?? null,
                lastRemindedAt: d.lastRemindedAt ?? null,
                reminderCount: d.reminderCount ?? 0,
                note: d.note ?? null,
              }))
            )
            .onConflictDoNothing();
        }
      }

      if (initial.attendanceRecords.length > 0) {
        for (const batch of chunkArray(initial.attendanceRecords, 200)) {
          await db
            .insert(attendanceRecords)
            .values(
              batch.map((r) => ({
                id: r.id,
                date: r.date,
                studentId: r.studentId,
                status: r.status,
                reason: r.reason ?? null,
                proofUrl: r.proofUrl ?? null,
                proofFileName: r.proofFileName ?? null,
                proofMimeType: r.proofMimeType ?? null,
                recordedAt: r.recordedAt,
              }))
            )
            .onConflictDoNothing();
        }
      }

      const detailBulanRaw = readJsonFileSafe<Record<string, unknown>>(DETAIL_BULAN_JSON_PATH);
      if (detailBulanRaw && typeof detailBulanRaw === 'object' && !Array.isArray(detailBulanRaw)) {
        const nowIso = new Date().toISOString();
        for (const [monthKey, detailObj] of Object.entries(detailBulanRaw)) {
          if (!monthKey) continue;
          await db
            .insert(detailBulan)
            .values({
              month: monthKey,
              detailsJson: JSON.stringify(detailObj ?? {}),
              updatedAt: nowIso,
            })
            .onConflictDoNothing();
        }
      }

      const pgArchives: Array<{
        filePath: string;
        listKey: string;
        table: typeof hapusPemasukan | typeof hapusPengeluaran | typeof hapusSiswa | typeof hapusUser;
      }> = [
        { filePath: HAPUS_PEMASUKAN_JSON_PATH, listKey: 'deletedTransactions', table: hapusPemasukan },
        { filePath: HAPUS_PENGELUARAN_JSON_PATH, listKey: 'deletedTransactions', table: hapusPengeluaran },
        { filePath: HAPUS_SISWA_JSON_PATH, listKey: 'deletedStudents', table: hapusSiswa },
        { filePath: HAPUS_USER_JSON_PATH, listKey: 'deletedUsers', table: hapusUser },
      ];
      for (const arc of pgArchives) {
        const rawArc = readJsonFileSafe<Record<string, unknown> | unknown[]>(arc.filePath);
        const list = Array.isArray(rawArc)
          ? rawArc
          : rawArc && Array.isArray(rawArc[arc.listKey])
          ? (rawArc[arc.listKey] as unknown[])
          : [];
        for (const item of list) {
          if (!item || typeof item !== 'object') continue;
          const rec = item as Record<string, unknown>;
          await db
            .insert(arc.table)
            .values({
              id: String(rec.id || crypto.randomUUID()),
              payloadJson: JSON.stringify(rec),
              deletedAt: String(rec.deletedAt || new Date().toISOString()),
            })
            .onConflictDoNothing();
        }
      }

      const existingSessions = await db.select({ id: authSessions.id }).from(authSessions).limit(1);
      if (existingSessions.length === 0) {
        const sessionsRaw = readJsonFileSafe<{ sessions?: Array<Record<string, unknown>> } | Array<Record<string, unknown>>>(
          AUTH_SESSIONS_JSON_PATH
        );
        const sessionsList = Array.isArray(sessionsRaw)
          ? sessionsRaw
          : Array.isArray(sessionsRaw?.sessions)
          ? sessionsRaw.sessions
          : [];
        for (const s of sessionsList) {
          if (!s || typeof s !== 'object') continue;
          await db.insert(authSessions).values({
            action: String(s.action || 'login'),
            userJson: JSON.stringify(s.user ?? {}),
            loggedAt: String(s.loggedAt || new Date().toISOString()),
          });
        }
      }

      seeded = true;
    } catch (error) {
      markPostgresUnavailable(error);
      if (!isPostgresActive()) {
        readLocalDb();
        seeded = true;
      } else {
        throw new Error('Gagal terhubung ke database PostgreSQL eksternal.', { cause: error });
      }
    } finally {
      seedPromise = null;
    }
  })();

  return seedPromise;
}

// =========================================================================
// MAPPERS
// =========================================================================

function mapSettingsRow(row: typeof classSettings.$inferSelect): ClassSettings {
  return {
    className: row.className,
    schoolName: row.schoolName,
    academicYear: row.academicYear,
    homeroomTeacher: row.homeroomTeacher,
    homeroomAvatarUrl: row.homeroomAvatarUrl ?? undefined,
    treasurerName: row.treasurerName,
    monthlyDueAmount: row.monthlyDueAmount,
    dueDayOfMonth: row.dueDayOfMonth,
    reminderTemplate: row.reminderTemplate,
    schoolLogoUrl: row.schoolLogoUrl ?? undefined,
    websiteIconUrl: row.websiteIconUrl ?? undefined,
  };
}

function mapMysqlSettingsRow(row: RowDataPacket): typeof classSettings.$inferSelect {
  return {
    id: Number(row.id),
    className: String(row.class_name),
    schoolName: String(row.school_name),
    academicYear: String(row.academic_year),
    homeroomTeacher: String(row.homeroom_teacher),
    homeroomAvatarUrl: row.homeroom_avatar_url ? String(row.homeroom_avatar_url) : null,
    treasurerName: String(row.treasurer_name),
    monthlyDueAmount: Number(row.monthly_due_amount),
    dueDayOfMonth: Number(row.due_day_of_month),
    reminderTemplate: String(row.reminder_template),
    adminPasswordHash: row.admin_password_hash ? String(row.admin_password_hash) : null,
    schoolLogoUrl: row.school_logo_url ? String(row.school_logo_url) : null,
    websiteIconUrl: row.website_icon_url ? String(row.website_icon_url) : null,
  };
}

function mapStudentRow(row: typeof students.$inferSelect): Student {
  return {
    id: row.id,
    absenNo: row.absenNo,
    nis: row.nis,
    name: row.name,
    gender: row.gender as Gender,
    phone: row.phone,
    parentPhone: row.parentPhone,
    role: row.role ?? undefined,
    avatarUrl: row.avatarUrl ?? undefined,
    hasPassword: Boolean(row.passwordHash),
  };
}

function mapMysqlStudentRow(row: RowDataPacket): typeof students.$inferSelect {
  return {
    id: String(row.id),
    absenNo: Number(row.absen_no),
    nis: String(row.nis),
    name: String(row.name),
    gender: String(row.gender),
    phone: String(row.phone ?? ''),
    parentPhone: String(row.parent_phone ?? ''),
    role: row.role ? String(row.role) : null,
    avatarUrl: row.avatar_url ? String(row.avatar_url) : null,
    passwordHash: row.password_hash ? String(row.password_hash) : null,
  };
}

function mapCashRow(row: typeof memasukan.$inferSelect | typeof pengeluaran.$inferSelect): CashTransaction {
  return {
    id: row.id,
    date: row.date,
    type: row.type as 'masuk' | 'keluar',
    category: row.category,
    description: row.description,
    amount: row.amount,
    studentId: row.studentId ?? undefined,
    dueMonth: row.dueMonth ?? undefined,
    dueWeek: row.dueWeek ?? undefined,
    recordedBy: row.recordedBy,
    createdAt: row.createdAt,
  };
}

function mapMysqlCashRow(row: RowDataPacket): CashTransaction {
  return {
    id: String(row.id),
    date: String(row.date),
    type: String(row.type) as 'masuk' | 'keluar',
    category: String(row.category),
    description: String(row.description),
    amount: Number(row.amount),
    studentId: row.student_id ? String(row.student_id) : undefined,
    dueMonth: row.due_month ? String(row.due_month) : undefined,
    dueWeek: row.due_week !== null && row.due_week !== undefined ? Number(row.due_week) : undefined,
    recordedBy: String(row.recorded_by),
    createdAt: String(row.created_at),
  };
}

function mapDueRow(row: typeof monthlyDues.$inferSelect): MonthlyDueRecord {
  return {
    id: row.id,
    month: row.month,
    studentId: row.studentId,
    amount: row.amount,
    status: row.status as DueStatus,
    paidWeeks: Array.isArray(row.paidWeeks) ? row.paidWeeks : [],
    paidAt: row.paidAt ?? undefined,
    lastRemindedAt: row.lastRemindedAt ?? undefined,
    reminderCount: row.reminderCount,
    note: row.note ?? undefined,
  };
}

function mapMysqlDueRow(row: RowDataPacket): MonthlyDueRecord {
  let paidWeeks: number[] = [];
  try {
    const parsed = typeof row.paid_weeks === 'string' ? JSON.parse(row.paid_weeks) : row.paid_weeks;
    if (Array.isArray(parsed)) {
      paidWeeks = parsed.map((n) => Number(n)).filter((n) => Number.isFinite(n));
    }
  } catch {
    paidWeeks = [];
  }
  return {
    id: String(row.id),
    month: String(row.month),
    studentId: String(row.student_id),
    amount: Number(row.amount),
    status: String(row.status) as DueStatus,
    paidWeeks,
    paidAt: row.paid_at ? String(row.paid_at) : undefined,
    lastRemindedAt: row.last_reminded_at ? String(row.last_reminded_at) : undefined,
    reminderCount: Number(row.reminder_count ?? 0),
    note: row.note ? String(row.note) : undefined,
  };
}

function mapAttendanceRow(row: typeof attendanceRecords.$inferSelect): AttendanceRecord {
  return {
    id: row.id,
    date: row.date,
    studentId: row.studentId,
    status: row.status as AttendanceStatus,
    reason: row.reason ?? undefined,
    proofUrl: row.proofUrl ?? undefined,
    proofFileName: row.proofFileName ?? undefined,
    proofMimeType: row.proofMimeType ?? undefined,
    recordedAt: row.recordedAt,
  };
}

function mapMysqlAttendanceRow(row: RowDataPacket): AttendanceRecord {
  return {
    id: String(row.id),
    date: String(row.date),
    studentId: String(row.student_id),
    status: String(row.status) as AttendanceStatus,
    reason: row.reason ? String(row.reason) : undefined,
    proofUrl: row.proof_url ? String(row.proof_url) : undefined,
    proofFileName: row.proof_file_name ? String(row.proof_file_name) : undefined,
    proofMimeType: row.proof_mime_type ? String(row.proof_mime_type) : undefined,
    recordedAt: String(row.recorded_at),
  };
}

// =========================================================================
// UNIFIED REPOSITORY OPERATIONS (MYSQL / POSTGRES / LOCAL JSON)
// =========================================================================

async function fetchAllCashMysql(): Promise<CashTransaction[]> {
  const pool = getMysqlPool(true);
  const [[masukRows], [keluarRows]] = await Promise.all([
    pool.query<RowDataPacket[]>('SELECT * FROM memasukan'),
    pool.query<RowDataPacket[]>('SELECT * FROM pengeluaran'),
  ]);
  return [...masukRows.map(mapMysqlCashRow), ...keluarRows.map(mapMysqlCashRow)];
}

async function fetchAllCashPostgres(): Promise<CashTransaction[]> {
  const [masukRows, keluarRows] = await Promise.all([
    db.select().from(memasukan),
    db.select().from(pengeluaran),
  ]);
  return [...masukRows.map(mapCashRow), ...keluarRows.map(mapCashRow)];
}

function getLocalSettingsRow(): typeof classSettings.$inferSelect {
  const local = readLocalDb();
  return {
    id: SETTINGS_ROW_ID,
    className: local.settings.className,
    schoolName: local.settings.schoolName,
    academicYear: local.settings.academicYear,
    homeroomTeacher: local.settings.homeroomTeacher,
    homeroomAvatarUrl: local.settings.homeroomAvatarUrl ?? null,
    treasurerName: local.settings.treasurerName,
    monthlyDueAmount: local.settings.monthlyDueAmount,
    dueDayOfMonth: local.settings.dueDayOfMonth,
    reminderTemplate: local.settings.reminderTemplate,
    adminPasswordHash: local.auth?.adminPasswordHash ?? null,
    schoolLogoUrl: local.settings.schoolLogoUrl ?? null,
    websiteIconUrl: local.settings.websiteIconUrl ?? null,
  };
}

export async function getSettingsRow(): Promise<typeof classSettings.$inferSelect> {
  await ensureDatabaseSeeded();

  if (isMysqlActive()) {
    try {
      const pool = getMysqlPool(true);
      const queryMysqlSettings = async () => {
        const [rows] = await pool.query<RowDataPacket[]>(
          'SELECT * FROM class_settings WHERE id = ? LIMIT 1',
          [SETTINGS_ROW_ID]
        );
        if (rows.length > 0) return mapMysqlSettingsRow(rows[0]);
        const [anyRows] = await pool.query<RowDataPacket[]>('SELECT * FROM class_settings LIMIT 1');
        if (anyRows.length > 0) return mapMysqlSettingsRow(anyRows[0]);
        return null;
      };

      const found = await withMysqlRetry(queryMysqlSettings);
      if (found) return found;

      seeded = false;
      await withMysqlRetry(() => ensureMysqlSchemaAndSeed(), 2, 300);
      seeded = true;
      const reseeded = await withMysqlRetry(queryMysqlSettings);
      if (reseeded) return reseeded;
      throw new Error('Pengaturan kelas tidak ditemukan di MySQL.');
    } catch (error) {
      markMysqlUnavailable(error);
      if (!isMysqlActive()) {
        return getLocalSettingsRow();
      }
      throw new Error('Gagal membaca pengaturan kelas dari database MySQL.', { cause: error });
    }
  }

  if (!isPostgresActive()) {
    return getLocalSettingsRow();
  }

  try {
    const querySettings = async () => {
      const byId = await db
        .select()
        .from(classSettings)
        .where(eq(classSettings.id, SETTINGS_ROW_ID))
        .limit(1);
      if (byId.length > 0) return byId[0];

      const anyRow = await db.select().from(classSettings).limit(1);
      if (anyRow.length > 0) return anyRow[0];
      return null;
    };

    const found = await withPgRetry(async () => {
      try {
        return await querySettings();
      } catch (err) {
        if (isUndefinedColumnError(err) || isUndefinedTableError(err)) {
          await ensurePostgresSchemaTables();
          return await querySettings();
        }
        throw err;
      }
    }, 3, 500);
    if (found) return found;

    seeded = false;
    await ensureDatabaseSeeded();
    const reseeded = await withPgRetry(querySettings, 2, 300);
    if (reseeded) return reseeded;
    throw new Error('Pengaturan kelas tidak ditemukan.');
  } catch (error) {
    markPostgresUnavailable(error);
    if (!isPostgresActive()) {
      return getLocalSettingsRow();
    }
    console.error('Failed to query class settings:', error);
    throw new Error('Gagal membaca pengaturan kelas dari database.', { cause: error });
  }
}

export async function setAdminPasswordHash(passwordHash: string): Promise<void> {
  await ensureDatabaseSeeded();

  const saveLocal = () => {
    const local = readLocalDb();
    local.auth = {
      studentPasswordHashes: local.auth?.studentPasswordHashes || {},
      adminPasswordHash: passwordHash,
    };
    writeLocalDb(local, ['admin']);
  };

  if (isMysqlActive()) {
    try {
      const current = await getSettingsRow();
      if (!isMysqlActive()) {
        saveLocal();
        return;
      }
      const pool = getMysqlPool(true);
      await withMysqlRetry(() =>
        pool.query('UPDATE class_settings SET admin_password_hash = ? WHERE id = ?', [
          passwordHash,
          current.id,
        ])
      );
      return;
    } catch (error) {
      markMysqlUnavailable(error);
      if (!isMysqlActive()) {
        saveLocal();
        return;
      }
      throw error;
    }
  }

  if (!isPostgresActive()) {
    saveLocal();
    return;
  }

  try {
    const current = await getSettingsRow();
    if (!isPostgresActive()) {
      saveLocal();
      return;
    }
    await withPgRetry(() =>
      db
        .update(classSettings)
        .set({ adminPasswordHash: passwordHash })
        .where(eq(classSettings.id, current.id))
    );
  } catch (error) {
    markPostgresUnavailable(error);
    if (!isPostgresActive()) {
      saveLocal();
      return;
    }
    throw error;
  }
}

function findLocalStudentRowByNis(nis: string) {
  const local = readLocalDb();
  const s = local.students.find((st) => st.nis === nis.trim());
  if (!s) return null;
  return {
    id: s.id,
    absenNo: s.absenNo,
    nis: s.nis,
    name: s.name,
    gender: s.gender,
    phone: s.phone,
    parentPhone: s.parentPhone,
    role: s.role ?? null,
    avatarUrl: s.avatarUrl ?? null,
    passwordHash: local.auth?.studentPasswordHashes?.[s.id] ?? null,
  };
}

export async function findStudentRowByNis(nis: string) {
  await ensureDatabaseSeeded();

  if (isMysqlActive()) {
    try {
      const pool = getMysqlPool(true);
      const [rows] = await withMysqlRetry(() =>
        pool.query<RowDataPacket[]>('SELECT * FROM students WHERE nis = ? LIMIT 1', [nis.trim()])
      );
      return rows[0] ? mapMysqlStudentRow(rows[0]) : null;
    } catch (error) {
      markMysqlUnavailable(error);
      if (!isMysqlActive()) {
        return findLocalStudentRowByNis(nis);
      }
      throw error;
    }
  }

  if (!isPostgresActive()) {
    return findLocalStudentRowByNis(nis);
  }

  try {
    const rows = await withPgRetry(() =>
      db.select().from(students).where(eq(students.nis, nis.trim())).limit(1)
    );
    return rows[0] ?? null;
  } catch (error) {
    markPostgresUnavailable(error);
    if (!isPostgresActive()) {
      return findLocalStudentRowByNis(nis);
    }
    throw error;
  }
}

export async function findStudentById(id: string): Promise<Student | null> {
  await ensureDatabaseSeeded();

  if (isMysqlActive()) {
    try {
      const pool = getMysqlPool(true);
      const [rows] = await withMysqlRetry(() =>
        pool.query<RowDataPacket[]>('SELECT * FROM students WHERE id = ? LIMIT 1', [id])
      );
      return rows[0] ? mapStudentRow(mapMysqlStudentRow(rows[0])) : null;
    } catch (error) {
      markMysqlUnavailable(error);
      if (!isMysqlActive()) {
        return readLocalDb().students.find((s) => s.id === id) ?? null;
      }
      throw error;
    }
  }

  if (!isPostgresActive()) {
    const local = readLocalDb();
    return local.students.find((s) => s.id === id) ?? null;
  }

  try {
    const rows = await withPgRetry(() =>
      db.select().from(students).where(eq(students.id, id)).limit(1)
    );
    return rows[0] ? mapStudentRow(rows[0]) : null;
  } catch (error) {
    markPostgresUnavailable(error);
    if (!isPostgresActive()) {
      return readLocalDb().students.find((s) => s.id === id) ?? null;
    }
    throw error;
  }
}

export async function setStudentPasswordHash(
  studentId: string,
  passwordHash: string | null
): Promise<void> {
  await ensureDatabaseSeeded();
  const now = new Date().toISOString();

  const saveLocal = () => {
    const local = readLocalDb();
    const hashes = { ...(local.auth?.studentPasswordHashes || {}) };
    if (passwordHash === null) {
      const student = local.students.find((s) => s.id === studentId);
      if (student) {
        appendJsonArchive(HAPUS_USER_JSON_PATH, 'deletedUsers', {
          id: `rst-${studentId}-${Date.now()}`,
          studentId,
          nis: student.nis,
          name: student.name,
          action: 'reset_password',
          deletedAt: now,
        });
      }
      delete hashes[studentId];
    } else {
      hashes[studentId] = passwordHash;
    }
    local.auth = {
      ...(local.auth || {}),
      studentPasswordHashes: hashes,
    };
    writeLocalDb(local, ['siswa']);
  };

  if (isMysqlActive()) {
    try {
      const pool = getMysqlPool(true);
      if (passwordHash === null) {
        const [rows] = await withMysqlRetry(() =>
          pool.query<RowDataPacket[]>('SELECT id, nis, name FROM students WHERE id = ? LIMIT 1', [studentId])
        );
        if (rows[0]) {
          const resetId = `rst-${studentId}-${Date.now()}`;
          const resetPayload = JSON.stringify({ studentId, nis: rows[0].nis, name: rows[0].name, action: 'reset_password' });
          await withMysqlRetry(() =>
            pool.query(
              'INSERT INTO hapus_user (id, payload_json, deleted_at) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE payload_json = ?, deleted_at = ?',
              [resetId, resetPayload, now, resetPayload, now]
            )
          );
        }
      }
      await withMysqlRetry(() =>
        pool.query('UPDATE students SET password_hash = ? WHERE id = ?', [passwordHash, studentId])
      );
      return;
    } catch (error) {
      markMysqlUnavailable(error);
      if (!isMysqlActive()) {
        saveLocal();
        return;
      }
      throw error;
    }
  }

  if (!isPostgresActive()) {
    saveLocal();
    return;
  }

  try {
    if (passwordHash === null) {
      const found = await findStudentById(studentId);
      if (!isPostgresActive()) {
        saveLocal();
        return;
      }
      if (found) {
        await withPgRetry(() =>
          db
            .insert(hapusUser)
            .values({
              id: `rst-${studentId}-${Date.now()}`,
              payloadJson: JSON.stringify({
                studentId,
                nis: found.nis,
                name: found.name,
                action: 'reset_password',
              }),
              deletedAt: now,
            })
            .onConflictDoNothing()
        );
      }
    }
    await withPgRetry(() =>
      db.update(students).set({ passwordHash }).where(eq(students.id, studentId))
    );
  } catch (error) {
    markPostgresUnavailable(error);
    if (!isPostgresActive()) {
      saveLocal();
      return;
    }
    throw error;
  }
}

export async function recordAuthSessionInDb(action: string, user: Record<string, unknown>): Promise<void> {
  const now = new Date().toISOString();
  try {
    if (isMysqlActive()) {
      const pool = getMysqlPool(true);
      await pool.query(
        'INSERT INTO auth_sessions (action, user_json, logged_at) VALUES (?, ?, ?)',
        [action, JSON.stringify(user), now]
      );
      return;
    }
    if (isPostgresActive()) {
      await db.insert(authSessions).values({
        action,
        userJson: JSON.stringify(user),
        loggedAt: now,
      });
      return;
    }
    appendJsonArchive(AUTH_SESSIONS_JSON_PATH, 'sessions', {
      action,
      user,
      loggedAt: now,
    });
  } catch {
    // Non-blocking audit log
  }
}

export async function getDetailBulanFromDb(): Promise<Record<string, unknown>> {
  await ensureDatabaseSeeded();
  if (isMysqlActive()) {
    try {
      const pool = getMysqlPool(true);
      const [rows] = await pool.query<RowDataPacket[]>('SELECT month, details_json FROM detail_bulan');
      const out: Record<string, unknown> = {};
      for (const r of rows) {
        try {
          out[String(r.month)] = JSON.parse(String(r.details_json));
        } catch {
          out[String(r.month)] = {};
        }
      }
      return out;
    } catch (error) {
      markMysqlUnavailable(error);
      if (!isMysqlActive()) {
        return readJsonFileSafe<Record<string, unknown>>(DETAIL_BULAN_JSON_PATH) ?? {};
      }
      throw error;
    }
  }
  if (isPostgresActive()) {
    try {
      const rows = await db.select().from(detailBulan);
      const out: Record<string, unknown> = {};
      for (const r of rows) {
        try {
          out[r.month] = JSON.parse(r.detailsJson);
        } catch {
          out[r.month] = {};
        }
      }
      return out;
    } catch (error) {
      markPostgresUnavailable(error);
      if (!isPostgresActive()) {
        return readJsonFileSafe<Record<string, unknown>>(DETAIL_BULAN_JSON_PATH) ?? {};
      }
      throw error;
    }
  }
  return readJsonFileSafe<Record<string, unknown>>(DETAIL_BULAN_JSON_PATH) ?? {};
}

function getLocalBootstrapData(): ClassDatabase {
  const local = readLocalDb();
  const hashes = local.auth?.studentPasswordHashes || {};
  return {
    settings: local.settings,
    students: [...local.students]
      .sort((a, b) => a.absenNo - b.absenNo)
      .map((s) => ({
        ...s,
        hasPassword: Boolean(hashes[s.id]),
      })),
    cashTransactions: local.cashTransactions,
    monthlyDues: local.monthlyDues,
    attendanceRecords: local.attendanceRecords,
  };
}

export async function getBootstrapData(): Promise<ClassDatabase> {
  await ensureDatabaseSeeded();

  if (isMysqlActive()) {
    try {
      const pool = getMysqlPool(true);
      const [settingsRow, [studentRows], cashTransactionsList, [dueRows], [attRows]] =
        await withMysqlRetry(() =>
          Promise.all([
            getSettingsRow(),
            pool.query<RowDataPacket[]>('SELECT * FROM students ORDER BY absen_no ASC'),
            fetchAllCashMysql(),
            pool.query<RowDataPacket[]>('SELECT * FROM monthly_dues'),
            pool.query<RowDataPacket[]>('SELECT * FROM attendance_records'),
          ])
        );

      return {
        settings: mapSettingsRow(settingsRow),
        students: studentRows.map((r) => mapStudentRow(mapMysqlStudentRow(r))),
        cashTransactions: cashTransactionsList,
        monthlyDues: dueRows.map(mapMysqlDueRow),
        attendanceRecords: attRows.map(mapMysqlAttendanceRow),
      };
    } catch (error) {
      markMysqlUnavailable(error);
      if (!isMysqlActive()) {
        return getLocalBootstrapData();
      }
      throw error;
    }
  }

  if (!isPostgresActive()) {
    return getLocalBootstrapData();
  }

  try {
    const [settingsRows, studentRows, cashList, dueRows, attRows] = await withPgRetry(() =>
      Promise.all([
        db
          .select()
          .from(classSettings)
          .where(eq(classSettings.id, SETTINGS_ROW_ID))
          .limit(1),
        db.select().from(students).orderBy(asc(students.absenNo)),
        fetchAllCashPostgres(),
        db.select().from(monthlyDues),
        db.select().from(attendanceRecords),
      ])
    );

    if (settingsRows.length === 0) {
      throw new Error('Data kelas belum tersedia.');
    }

    return {
      settings: mapSettingsRow(settingsRows[0]),
      students: studentRows.map(mapStudentRow),
      cashTransactions: cashList,
      monthlyDues: dueRows.map(mapDueRow),
      attendanceRecords: attRows.map(mapAttendanceRow),
    };
  } catch (error) {
    markPostgresUnavailable(error);
    if (!isPostgresActive()) {
      return getLocalBootstrapData();
    }
    throw error;
  }
}

export async function updateClassSettingsRecord(
  updated: ClassSettings
): Promise<ClassSettings> {
  await ensureDatabaseSeeded();

  const saveLocal = () => {
    const local = readLocalDb();
    local.settings = { ...updated };
    writeLocalDb(local, ['pengaturan', 'admin']);
    return local.settings;
  };

  if (isMysqlActive()) {
    try {
      const current = await getSettingsRow();
      if (!isMysqlActive()) return saveLocal();
      const pool = getMysqlPool(true);
      await withMysqlRetry(() =>
        pool.query(
          `UPDATE class_settings SET
            class_name = ?,
            school_name = ?,
            academic_year = ?,
            homeroom_teacher = ?,
            homeroom_avatar_url = ?,
            treasurer_name = ?,
            monthly_due_amount = ?,
            due_day_of_month = ?,
            reminder_template = ?,
            school_logo_url = ?,
            website_icon_url = ?
           WHERE id = ?`,
          [
            updated.className,
            updated.schoolName,
            updated.academicYear,
            updated.homeroomTeacher,
            updated.homeroomAvatarUrl ?? null,
            updated.treasurerName,
            updated.monthlyDueAmount,
            updated.dueDayOfMonth,
            updated.reminderTemplate,
            updated.schoolLogoUrl ?? null,
            updated.websiteIconUrl ?? null,
            current.id,
          ]
        )
      );
      return mapSettingsRow(await getSettingsRow());
    } catch (error) {
      markMysqlUnavailable(error);
      if (!isMysqlActive()) return saveLocal();
      throw error;
    }
  }

  if (!isPostgresActive()) {
    return saveLocal();
  }

  try {
    const current = await getSettingsRow();
    if (!isPostgresActive()) return saveLocal();
    const rows = await withPgRetry(() =>
      db
        .update(classSettings)
        .set({
          className: updated.className,
          schoolName: updated.schoolName,
          academicYear: updated.academicYear,
          homeroomTeacher: updated.homeroomTeacher,
          homeroomAvatarUrl: updated.homeroomAvatarUrl ?? null,
          treasurerName: updated.treasurerName,
          monthlyDueAmount: updated.monthlyDueAmount,
          dueDayOfMonth: updated.dueDayOfMonth,
          reminderTemplate: updated.reminderTemplate,
          schoolLogoUrl: updated.schoolLogoUrl ?? null,
          websiteIconUrl: updated.websiteIconUrl ?? null,
        })
        .where(eq(classSettings.id, current.id))
        .returning()
    );
    return rows[0] ? mapSettingsRow(rows[0]) : updated;
  } catch (error) {
    markPostgresUnavailable(error);
    if (!isPostgresActive()) return saveLocal();
    throw error;
  }
}

export async function insertCashTransaction(
  tx: CashTransaction
): Promise<CashTransaction> {
  await ensureDatabaseSeeded();

  const saveLocal = () => {
    const local = readLocalDb();
    local.cashTransactions.push(tx);
    writeLocalDb(local, [tx.type === 'masuk' ? 'memasukan' : 'pengeluaran']);
    return tx;
  };

  if (isMysqlActive()) {
    try {
      const pool = getMysqlPool(true);
      const table = tx.type === 'masuk' ? 'memasukan' : 'pengeluaran';
      await withMysqlRetry(() =>
        pool.query(
          `INSERT INTO ${table}
            (id, date, type, category, description, amount, student_id, due_month, due_week, recorded_by, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            tx.id,
            tx.date,
            tx.type,
            tx.category,
            tx.description,
            tx.amount,
            tx.studentId ?? null,
            tx.dueMonth ?? null,
            tx.dueWeek ?? null,
            tx.recordedBy,
            tx.createdAt,
          ]
        )
      );
      const [rows] = await pool.query<RowDataPacket[]>(`SELECT * FROM ${table} WHERE id = ? LIMIT 1`, [tx.id]);
      return rows[0] ? mapMysqlCashRow(rows[0]) : tx;
    } catch (error) {
      markMysqlUnavailable(error);
      if (!isMysqlActive()) return saveLocal();
      throw error;
    }
  }

  if (!isPostgresActive()) {
    return saveLocal();
  }

  try {
    const targetTable = tx.type === 'masuk' ? memasukan : pengeluaran;
    const rows = await withPgRetry(() =>
      db
        .insert(targetTable)
        .values({
          id: tx.id,
          date: tx.date,
          type: tx.type,
          category: tx.category,
          description: tx.description,
          amount: tx.amount,
          studentId: tx.studentId ?? null,
          dueMonth: tx.dueMonth ?? null,
          dueWeek: tx.dueWeek ?? null,
          recordedBy: tx.recordedBy,
          createdAt: tx.createdAt,
        })
        .returning()
    );
    return rows[0] ? mapCashRow(rows[0]) : tx;
  } catch (error) {
    markPostgresUnavailable(error);
    if (!isPostgresActive()) return saveLocal();
    throw error;
  }
}

export async function deleteCashTransactionById(id: string): Promise<boolean> {
  await ensureDatabaseSeeded();
  const now = new Date().toISOString();

  const deleteLocal = () => {
    const local = readLocalDb();
    let foundTx: CashTransaction | undefined;
    local.cashTransactions = local.cashTransactions.filter((t) => {
      if (t.id === id) {
        foundTx = t;
        return false;
      }
      return true;
    });
    if (!foundTx) return false;

    if (foundTx.type === 'masuk') {
      appendJsonArchive(HAPUS_PEMASUKAN_JSON_PATH, 'deletedTransactions', {
        ...foundTx,
        deletedAt: now,
      });
      writeLocalDb(local, ['memasukan']);
    } else {
      appendJsonArchive(HAPUS_PENGELUARAN_JSON_PATH, 'deletedTransactions', {
        ...foundTx,
        deletedAt: now,
      });
      writeLocalDb(local, ['pengeluaran']);
    }
    return true;
  };

  if (isMysqlActive()) {
    try {
      const pool = getMysqlPool(true);
      const [masukRows] = await withMysqlRetry(() =>
        pool.query<RowDataPacket[]>('SELECT * FROM memasukan WHERE id = ? LIMIT 1', [id])
      );
      if (masukRows[0]) {
        const tx = mapMysqlCashRow(masukRows[0]);
        const archivePayload = JSON.stringify({ ...tx, deletedAt: now });
        await withMysqlRetry(() =>
          pool.query(
            'INSERT INTO hapus_pemasukan (id, payload_json, deleted_at) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE payload_json = ?, deleted_at = ?',
            [id, archivePayload, now, archivePayload, now]
          )
        );
        const [res] = await withMysqlRetry(() =>
          pool.query<ResultSetHeader>('DELETE FROM memasukan WHERE id = ?', [id])
        );
        return res.affectedRows > 0;
      }

      const [keluarRows] = await withMysqlRetry(() =>
        pool.query<RowDataPacket[]>('SELECT * FROM pengeluaran WHERE id = ? LIMIT 1', [id])
      );
      if (keluarRows[0]) {
        const tx = mapMysqlCashRow(keluarRows[0]);
        const archivePayload = JSON.stringify({ ...tx, deletedAt: now });
        await withMysqlRetry(() =>
          pool.query(
            'INSERT INTO hapus_pengeluaran (id, payload_json, deleted_at) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE payload_json = ?, deleted_at = ?',
            [id, archivePayload, now, archivePayload, now]
          )
        );
        const [res] = await withMysqlRetry(() =>
          pool.query<ResultSetHeader>('DELETE FROM pengeluaran WHERE id = ?', [id])
        );
        return res.affectedRows > 0;
      }

      return false;
    } catch (error) {
      markMysqlUnavailable(error);
      if (!isMysqlActive()) return deleteLocal();
      throw error;
    }
  }

  if (!isPostgresActive()) {
    return deleteLocal();
  }

  try {
    const deletedMasuk = await withPgRetry(() =>
      db.delete(memasukan).where(eq(memasukan.id, id)).returning()
    );
    if (deletedMasuk.length > 0) {
      await withPgRetry(() =>
        db
          .insert(hapusPemasukan)
          .values({
            id,
            payloadJson: JSON.stringify({ ...mapCashRow(deletedMasuk[0]), deletedAt: now }),
            deletedAt: now,
          })
          .onConflictDoNothing()
      );
      return true;
    }

    const deletedKeluar = await withPgRetry(() =>
      db.delete(pengeluaran).where(eq(pengeluaran.id, id)).returning()
    );
    if (deletedKeluar.length > 0) {
      await withPgRetry(() =>
        db
          .insert(hapusPengeluaran)
          .values({
            id,
            payloadJson: JSON.stringify({ ...mapCashRow(deletedKeluar[0]), deletedAt: now }),
            deletedAt: now,
          })
          .onConflictDoNothing()
      );
      return true;
    }

    return false;
  } catch (error) {
    markPostgresUnavailable(error);
    if (!isPostgresActive()) return deleteLocal();
    throw error;
  }
}

export async function deleteAllCashTransactionsInDb(): Promise<{
  deletedCount: number;
  deletedMasukCount: number;
  deletedKeluarCount: number;
}> {
  await ensureDatabaseSeeded();
  const now = new Date().toISOString();

  const deleteAllLocal = () => {
    const local = readLocalDb();
    const masukItems = local.cashTransactions.filter((t) => t.type === 'masuk');
    const keluarItems = local.cashTransactions.filter((t) => t.type === 'keluar');
    if (masukItems.length > 0) {
      appendJsonArchiveBatch(
        HAPUS_PEMASUKAN_JSON_PATH,
        'deletedTransactions',
        masukItems.map((tx) => ({ ...tx, deletedAt: now }))
      );
    }
    if (keluarItems.length > 0) {
      appendJsonArchiveBatch(
        HAPUS_PENGELUARAN_JSON_PATH,
        'deletedTransactions',
        keluarItems.map((tx) => ({ ...tx, deletedAt: now }))
      );
    }
    local.cashTransactions = [];
    writeLocalDb(local, ['memasukan', 'pengeluaran']);
    return {
      deletedCount: masukItems.length + keluarItems.length,
      deletedMasukCount: masukItems.length,
      deletedKeluarCount: keluarItems.length,
    };
  };

  if (isMysqlActive()) {
    try {
      const pool = getMysqlPool(true);
      const [masukRows] = await withMysqlRetry(() =>
        pool.query<RowDataPacket[]>('SELECT * FROM memasukan')
      );
      const [keluarRows] = await withMysqlRetry(() =>
        pool.query<RowDataPacket[]>('SELECT * FROM pengeluaran')
      );

      const mappedMasuk = masukRows.map(mapMysqlCashRow);
      for (const batch of chunkArray(mappedMasuk, 150)) {
        const placeholders = batch.map(() => '(?, ?, ?)').join(', ');
        const values = batch.flatMap((tx) => [
          tx.id,
          JSON.stringify({ ...tx, deletedAt: now }),
          now,
        ]);
        await withMysqlRetry(() =>
          pool.query(
            `INSERT INTO hapus_pemasukan (id, payload_json, deleted_at) VALUES ${placeholders} ON DUPLICATE KEY UPDATE payload_json = VALUES(payload_json), deleted_at = VALUES(deleted_at)`,
            values
          )
        );
      }

      const mappedKeluar = keluarRows.map(mapMysqlCashRow);
      for (const batch of chunkArray(mappedKeluar, 150)) {
        const placeholders = batch.map(() => '(?, ?, ?)').join(', ');
        const values = batch.flatMap((tx) => [
          tx.id,
          JSON.stringify({ ...tx, deletedAt: now }),
          now,
        ]);
        await withMysqlRetry(() =>
          pool.query(
            `INSERT INTO hapus_pengeluaran (id, payload_json, deleted_at) VALUES ${placeholders} ON DUPLICATE KEY UPDATE payload_json = VALUES(payload_json), deleted_at = VALUES(deleted_at)`,
            values
          )
        );
      }

      await withMysqlRetry(() => pool.query('DELETE FROM memasukan'));
      await withMysqlRetry(() => pool.query('DELETE FROM pengeluaran'));

      return {
        deletedCount: mappedMasuk.length + mappedKeluar.length,
        deletedMasukCount: mappedMasuk.length,
        deletedKeluarCount: mappedKeluar.length,
      };
    } catch (error) {
      markMysqlUnavailable(error);
      if (!isMysqlActive()) return deleteAllLocal();
      throw error;
    }
  }

  if (!isPostgresActive()) {
    return deleteAllLocal();
  }

  try {
    const deletedMasuk = await withPgRetry(() => db.delete(memasukan).returning());
    if (deletedMasuk.length > 0) {
      for (const batch of chunkArray(deletedMasuk, 150)) {
        await withPgRetry(() =>
          db
            .insert(hapusPemasukan)
            .values(
              batch.map((row) => ({
                id: row.id,
                payloadJson: JSON.stringify({ ...mapCashRow(row), deletedAt: now }),
                deletedAt: now,
              }))
            )
            .onConflictDoNothing()
        );
      }
    }

    const deletedKeluar = await withPgRetry(() => db.delete(pengeluaran).returning());
    if (deletedKeluar.length > 0) {
      for (const batch of chunkArray(deletedKeluar, 150)) {
        await withPgRetry(() =>
          db
            .insert(hapusPengeluaran)
            .values(
              batch.map((row) => ({
                id: row.id,
                payloadJson: JSON.stringify({ ...mapCashRow(row), deletedAt: now }),
                deletedAt: now,
              }))
            )
            .onConflictDoNothing()
        );
      }
    }

    return {
      deletedCount: deletedMasuk.length + deletedKeluar.length,
      deletedMasukCount: deletedMasuk.length,
      deletedKeluarCount: deletedKeluar.length,
    };
  } catch (error) {
    markPostgresUnavailable(error);
    if (!isPostgresActive()) return deleteAllLocal();
    throw error;
  }
}

export async function ensureMonthDuesExistInDb(
  month: string
): Promise<MonthlyDueRecord[]> {
  await ensureDatabaseSeeded();

  const ensureLocal = () => {
    const local = readLocalDb();
    const existingIds = new Set(
      local.monthlyDues.filter((d) => d.month === month).map((d) => d.studentId)
    );
    let added = false;
    for (const s of local.students) {
      if (!existingIds.has(s.id)) {
        local.monthlyDues.push({
          id: `due-${month}-${s.id}`,
          month,
          studentId: s.id,
          amount: local.settings.monthlyDueAmount,
          status: 'belum_lunas',
          paidWeeks: [],
          reminderCount: 0,
        });
        added = true;
      }
    }
    if (added) {
      writeLocalDb(local, ['tagihan']);
    }
    return local.monthlyDues.filter((d) => d.month === month);
  };

  if (isMysqlActive()) {
    try {
      const pool = getMysqlPool(true);
      const settingsRow = await getSettingsRow();
      if (!isMysqlActive()) return ensureLocal();
      const [[studentRows], [existingRows]] = await withMysqlRetry(() =>
        Promise.all([
          pool.query<RowDataPacket[]>('SELECT id FROM students'),
          pool.query<RowDataPacket[]>('SELECT student_id FROM monthly_dues WHERE month = ?', [month]),
        ])
      );
      const existingSet = new Set(existingRows.map((r) => String(r.student_id)));
      const missing = studentRows.filter((s) => !existingSet.has(String(s.id)));
      if (missing.length > 0) {
        const placeholders = missing.map(() => '(?, ?, ?, ?, ?, ?, 0)').join(', ');
        const values = missing.flatMap((s) => [
          `due-${month}-${String(s.id)}`,
          month,
          String(s.id),
          settingsRow.monthlyDueAmount,
          'belum_lunas',
          '[]',
        ]);
        await withMysqlRetry(() =>
          pool.query(
            `INSERT IGNORE INTO monthly_dues (id, month, student_id, amount, status, paid_weeks, reminder_count) VALUES ${placeholders}`,
            values
          )
        );
      }
      const [updatedRows] = await withMysqlRetry(() =>
        pool.query<RowDataPacket[]>('SELECT * FROM monthly_dues WHERE month = ?', [month])
      );
      return updatedRows.map(mapMysqlDueRow);
    } catch (error) {
      markMysqlUnavailable(error);
      if (!isMysqlActive()) return ensureLocal();
      throw error;
    }
  }

  if (!isPostgresActive()) {
    return ensureLocal();
  }

  try {
    const settingsRow = await getSettingsRow();
    if (!isPostgresActive()) return ensureLocal();
    const [studentRows, existingMonthRows] = await withPgRetry(() =>
      Promise.all([
        db.select({ id: students.id }).from(students),
        db.select().from(monthlyDues).where(eq(monthlyDues.month, month)),
      ])
    );

    const existingStudentIds = new Set(existingMonthRows.map((d) => d.studentId));
    const missing = studentRows.filter((s) => !existingStudentIds.has(s.id));

    if (missing.length > 0) {
      await withPgRetry(() =>
        db
          .insert(monthlyDues)
          .values(
            missing.map((s) => ({
              id: `due-${month}-${s.id}`,
              month,
              studentId: s.id,
              amount: settingsRow.monthlyDueAmount,
              status: 'belum_lunas',
              paidWeeks: [],
              reminderCount: 0,
            }))
          )
          .onConflictDoNothing()
      );
    }

    const updatedRows = await withPgRetry(() =>
      db
        .select()
        .from(monthlyDues)
        .where(eq(monthlyDues.month, month))
    );
    return updatedRows.map(mapDueRow);
  } catch (error) {
    markPostgresUnavailable(error);
    if (!isPostgresActive()) return ensureLocal();
    throw error;
  }
}

function isRepositoryDomainError(error: unknown): boolean {
  return (
    error instanceof Error &&
    (error.message === 'STUDENT_NOT_FOUND' ||
      error.message === 'DUE_NOT_FOUND' ||
      error.message === 'OVERWRITE_FORBIDDEN')
  );
}

export async function toggleDueStatusInDb(params: {
  month: string;
  studentId: string;
  status: DueStatus;
  recordToCash: boolean;
  effectiveDate: string;
  weekCount: number;
}): Promise<{ due: MonthlyDueRecord; createdCashTx?: CashTransaction }> {
  const { month, studentId, status, recordToCash, effectiveDate, weekCount } = params;
  await ensureMonthDuesExistInDb(month);

  const toggleLocal = () => {
    const local = readLocalDb();
    const student = local.students.find((s) => s.id === studentId);
    if (!student) throw new Error('STUDENT_NOT_FOUND');
    const due = local.monthlyDues.find((d) => d.id === `due-${month}-${studentId}`);
    if (!due) throw new Error('DUE_NOT_FOUND');

    const wasUnpaid = due.status === 'belum_lunas';
    due.status = status;
    due.paidWeeks =
      status === 'lunas' ? Array.from({ length: weekCount }, (_, i) => i + 1) : [];
    due.paidAt = status === 'lunas' ? effectiveDate : undefined;

    let createdCashTx: CashTransaction | undefined;
    if (status === 'lunas' && wasUnpaid && recordToCash) {
      createdCashTx = {
        id: `kas-${crypto.randomUUID().slice(0, 8)}`,
        date: effectiveDate,
        type: 'masuk',
        category: 'Iuran Kas Bulanan',
        description: `Pembayaran kas bulan ${month} — ${student.name}`,
        amount: due.amount,
        studentId: student.id,
        dueMonth: month,
        recordedBy: local.settings.treasurerName,
        createdAt: new Date().toISOString(),
      };
      local.cashTransactions.push(createdCashTx);
    }

    writeLocalDb(local, createdCashTx ? ['tagihan', 'memasukan'] : ['tagihan']);
    return { due, createdCashTx };
  };

  if (isMysqlActive()) {
    try {
      const pool = getMysqlPool(true);
      const settingsRow = await getSettingsRow();
      const student = await findStudentById(studentId);
      if (!student) throw new Error('STUDENT_NOT_FOUND');
      if (!isMysqlActive()) return toggleLocal();

      const dueId = `due-${month}-${studentId}`;
      const [dueRows] = await withMysqlRetry(() =>
        pool.query<RowDataPacket[]>('SELECT * FROM monthly_dues WHERE id = ? LIMIT 1', [dueId])
      );
      if (dueRows.length === 0) throw new Error('DUE_NOT_FOUND');

      const currentDue = mapMysqlDueRow(dueRows[0]);
      const wasUnpaid = currentDue.status === 'belum_lunas';
      const nextPaidWeeks = status === 'lunas' ? Array.from({ length: weekCount }, (_, i) => i + 1) : [];
      const nextPaidAt = status === 'lunas' ? effectiveDate : null;

      await withMysqlRetry(() =>
        pool.query(
          'UPDATE monthly_dues SET status = ?, paid_weeks = ?, paid_at = ? WHERE id = ?',
          [status, JSON.stringify(nextPaidWeeks), nextPaidAt, dueId]
        )
      );
      const [updatedRows] = await withMysqlRetry(() =>
        pool.query<RowDataPacket[]>('SELECT * FROM monthly_dues WHERE id = ? LIMIT 1', [dueId])
      );

      let createdCashTx: CashTransaction | undefined;
      if (status === 'lunas' && wasUnpaid && recordToCash) {
        createdCashTx = await insertCashTransaction({
          id: `kas-${crypto.randomUUID().slice(0, 8)}`,
          date: effectiveDate,
          type: 'masuk',
          category: 'Iuran Kas Bulanan',
          description: `Pembayaran kas bulan ${month} — ${student.name}`,
          amount: currentDue.amount,
          studentId: student.id,
          dueMonth: month,
          recordedBy: settingsRow.treasurerName,
          createdAt: new Date().toISOString(),
        });
      }

      const mappedDue: MonthlyDueRecord = updatedRows[0]
        ? mapMysqlDueRow(updatedRows[0])
        : {
            ...currentDue,
            status,
            paidWeeks: nextPaidWeeks,
            paidAt: nextPaidAt ?? undefined,
          };
      return { due: mappedDue, createdCashTx };
    } catch (error) {
      if (isRepositoryDomainError(error)) throw error;
      markMysqlUnavailable(error);
      if (!isMysqlActive()) return toggleLocal();
      throw error;
    }
  }

  if (!isPostgresActive()) {
    return toggleLocal();
  }

  try {
    const settingsRow = await getSettingsRow();
    const student = await findStudentById(studentId);
    if (!student) throw new Error('STUDENT_NOT_FOUND');
    if (!isPostgresActive()) return toggleLocal();

    const dueRows = await withPgRetry(() =>
      db
        .select()
        .from(monthlyDues)
        .where(eq(monthlyDues.id, `due-${month}-${studentId}`))
        .limit(1)
    );
    if (dueRows.length === 0) throw new Error('DUE_NOT_FOUND');

    const currentDue = dueRows[0];
    const wasUnpaid = currentDue.status === 'belum_lunas';
    const nextPaidWeeks =
      status === 'lunas'
        ? Array.from({ length: weekCount }, (_, i) => i + 1)
        : [];
    const nextPaidAt = status === 'lunas' ? effectiveDate : null;

    const updatedRows = await withPgRetry(() =>
      db
        .update(monthlyDues)
        .set({
          status,
          paidWeeks: nextPaidWeeks,
          paidAt: nextPaidAt,
        })
        .where(eq(monthlyDues.id, currentDue.id))
        .returning()
    );

    let createdCashTx: CashTransaction | undefined;
    if (status === 'lunas' && wasUnpaid && recordToCash) {
      createdCashTx = await insertCashTransaction({
        id: `kas-${crypto.randomUUID().slice(0, 8)}`,
        date: effectiveDate,
        type: 'masuk',
        category: 'Iuran Kas Bulanan',
        description: `Pembayaran kas bulan ${month} — ${student.name}`,
        amount: currentDue.amount,
        studentId: student.id,
        dueMonth: month,
        recordedBy: settingsRow.treasurerName,
        createdAt: new Date().toISOString(),
      });
    }

    return {
      due: updatedRows[0]
        ? mapDueRow(updatedRows[0])
        : {
            ...mapDueRow(currentDue),
            status,
            paidWeeks: nextPaidWeeks,
            paidAt: nextPaidAt ?? undefined,
          },
      createdCashTx,
    };
  } catch (error) {
    if (isRepositoryDomainError(error)) throw error;
    markPostgresUnavailable(error);
    if (!isPostgresActive()) return toggleLocal();
    throw error;
  }
}

export async function toggleDueWeekInDb(params: {
  month: string;
  studentId: string;
  weekNumber: number;
  paid: boolean;
  effectiveDate: string;
}): Promise<{ due: MonthlyDueRecord; cashTransactions: CashTransaction[] }> {
  const { month, studentId, weekNumber, paid, effectiveDate } = params;
  await ensureMonthDuesExistInDb(month);

  const toggleWeekLocal = () => {
    const local = readLocalDb();
    const student = local.students.find((s) => s.id === studentId);
    if (!student) throw new Error('STUDENT_NOT_FOUND');
    const dueId = `due-${month}-${studentId}`;
    const due = local.monthlyDues.find((d) => d.id === dueId);
    if (!due) throw new Error('DUE_NOT_FOUND');

    const weeks = getMonthWeeksShared(month);
    const weekCount = weeks.length || 4;
    const monthlyAmount = local.settings.monthlyDueAmount;
    const weeklyAmount = Math.max(1000, Math.round(monthlyAmount / weekCount));
    const currentDerived = deriveStudentMonthPaymentFromCash({
      studentId,
      month,
      monthlyDueAmount: monthlyAmount,
      transactions: local.cashTransactions,
    });

    if (paid) {
      if (!currentDerived.paidWeeks.includes(weekNumber)) {
        const remainingNeed = Math.max(0, monthlyAmount - currentDerived.paidAmount);
        const amountToAdd =
          currentDerived.paidWeeks.length + 1 >= weekCount && remainingNeed > 0
            ? remainingNeed
            : weeklyAmount;

        local.cashTransactions.push({
          id: `kas-${crypto.randomUUID().slice(0, 8)}`,
          date: effectiveDate,
          type: 'masuk',
          category: 'Iuran Kas Bulanan',
          description: `Iuran kas ${month} Minggu ${weekNumber} — ${student.name}`,
          amount: Math.max(1000, amountToAdd),
          studentId: student.id,
          dueMonth: month,
          dueWeek: weekNumber,
          recordedBy: local.settings.treasurerName,
          createdAt: new Date().toISOString(),
        });
      }
    } else {
      const exactWeekIds = new Set(
        currentDerived.matchingTransactions
          .filter((tx) => tx.dueWeek === weekNumber)
          .map((tx) => tx.id)
      );
      if (exactWeekIds.size > 0) {
        local.cashTransactions = local.cashTransactions.filter(
          (tx) => !exactWeekIds.has(tx.id)
        );
      } else if (currentDerived.matchingTransactions.length > 0) {
        const sampleTx = currentDerived.matchingTransactions[0];
        const matchingIds = new Set(
          currentDerived.matchingTransactions.map((tx) => tx.id)
        );
        local.cashTransactions = local.cashTransactions.filter(
          (tx) => !matchingIds.has(tx.id)
        );
        const remainingWeeks = currentDerived.paidWeeks.filter(
          (w) => w !== weekNumber
        );
        for (const wk of remainingWeeks) {
          local.cashTransactions.push({
            id: `kas-${crypto.randomUUID().slice(0, 8)}`,
            date: sampleTx.date || getDefaultDateForMonthWeek(month, wk),
            type: 'masuk',
            category: 'Iuran Kas Bulanan',
            description: `Iuran kas ${month} Minggu ${wk} — ${student.name}`,
            amount: weeklyAmount,
            studentId: student.id,
            dueMonth: month,
            dueWeek: wk,
            recordedBy: sampleTx.recordedBy || local.settings.treasurerName,
            createdAt: new Date().toISOString(),
          });
        }
      }
    }

    const nextDerived = deriveStudentMonthPaymentFromCash({
      studentId,
      month,
      monthlyDueAmount: monthlyAmount,
      transactions: local.cashTransactions,
    });
    due.amount = monthlyAmount;
    due.paidWeeks = nextDerived.paidWeeks;
    due.status = nextDerived.status;
    due.paidAt = nextDerived.paidAt ?? undefined;

    writeLocalDb(local, ['tagihan', 'memasukan']);
    return { due, cashTransactions: local.cashTransactions };
  };

  if (isMysqlActive()) {
    try {
      const pool = getMysqlPool(true);
      const settingsRow = await getSettingsRow();
      const student = await findStudentById(studentId);
      if (!student) throw new Error('STUDENT_NOT_FOUND');
      if (!isMysqlActive()) throw new Error('MYSQL_FELL_BACK');

      const dueId = `due-${month}-${studentId}`;
      const [dueRows] = await pool.query<RowDataPacket[]>(
        'SELECT id FROM monthly_dues WHERE id = ? LIMIT 1',
        [dueId]
      );
      if (dueRows.length === 0) throw new Error('DUE_NOT_FOUND');

      const allCash = await fetchAllCashMysql();
      const weeks = getMonthWeeksShared(month);
      const weekCount = weeks.length || 4;
      const monthlyAmount = settingsRow.monthlyDueAmount;
      const weeklyAmount = Math.max(1000, Math.round(monthlyAmount / weekCount));
      const currentDerived = deriveStudentMonthPaymentFromCash({
        studentId,
        month,
        monthlyDueAmount: monthlyAmount,
        transactions: allCash,
      });

      if (paid) {
        if (!currentDerived.paidWeeks.includes(weekNumber)) {
          const remainingNeed = Math.max(0, monthlyAmount - currentDerived.paidAmount);
          const amountToAdd =
            currentDerived.paidWeeks.length + 1 >= weekCount && remainingNeed > 0
              ? remainingNeed
              : weeklyAmount;

          const newId = `kas-${crypto.randomUUID().slice(0, 8)}`;
          await pool.query(
            `INSERT INTO memasukan (id, date, type, category, description, amount, student_id, due_month, due_week, recorded_by, created_at)
             VALUES (?, ?, 'masuk', ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              newId,
              effectiveDate,
              'Iuran Kas Bulanan',
              `Iuran kas ${month} Minggu ${weekNumber} — ${student.name}`,
              Math.max(1000, amountToAdd),
              student.id,
              month,
              weekNumber,
              settingsRow.treasurerName,
              new Date().toISOString(),
            ]
          );
        }
      } else {
        const nowIso = new Date().toISOString();
        const archiveAndDeleteMysql = async (tx: CashTransaction) => {
          const archivePayload = JSON.stringify({ ...tx, deletedAt: nowIso });
          await pool.query(
            'INSERT INTO hapus_pemasukan (id, payload_json, deleted_at) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE payload_json = ?, deleted_at = ?',
            [tx.id, archivePayload, nowIso, archivePayload, nowIso]
          );
          await pool.query('DELETE FROM memasukan WHERE id = ?', [tx.id]);
        };

        const exactWeekTxs = currentDerived.matchingTransactions.filter(
          (tx) => tx.dueWeek === weekNumber
        );
        if (exactWeekTxs.length > 0) {
          for (const tx of exactWeekTxs) {
            await archiveAndDeleteMysql(tx);
          }
        } else if (currentDerived.matchingTransactions.length > 0) {
          const sampleTx = currentDerived.matchingTransactions[0];
          for (const tx of currentDerived.matchingTransactions) {
            await archiveAndDeleteMysql(tx);
          }
          const remainingWeeks = currentDerived.paidWeeks.filter((w) => w !== weekNumber);
          for (const wk of remainingWeeks) {
            await pool.query(
              `INSERT INTO memasukan (id, date, type, category, description, amount, student_id, due_month, due_week, recorded_by, created_at)
               VALUES (?, ?, 'masuk', ?, ?, ?, ?, ?, ?, ?, ?)`,
              [
                `kas-${crypto.randomUUID().slice(0, 8)}`,
                sampleTx.date || getDefaultDateForMonthWeek(month, wk),
                'Iuran Kas Bulanan',
                `Iuran kas ${month} Minggu ${wk} — ${student.name}`,
                weeklyAmount,
                student.id,
                month,
                wk,
                sampleTx.recordedBy || settingsRow.treasurerName,
                new Date().toISOString(),
              ]
            );
          }
        }
      }

      const refreshedCash = await fetchAllCashMysql();
      const nextDerived = deriveStudentMonthPaymentFromCash({
        studentId,
        month,
        monthlyDueAmount: monthlyAmount,
        transactions: refreshedCash,
      });

      await pool.query(
        'UPDATE monthly_dues SET amount = ?, paid_weeks = ?, status = ?, paid_at = ? WHERE id = ?',
        [
          monthlyAmount,
          JSON.stringify(nextDerived.paidWeeks),
          nextDerived.status,
          nextDerived.paidAt ?? null,
          dueId,
        ]
      );
      const [updatedRows] = await pool.query<RowDataPacket[]>(
        'SELECT * FROM monthly_dues WHERE id = ? LIMIT 1',
        [dueId]
      );
      const mappedDue: MonthlyDueRecord = updatedRows[0]
        ? mapMysqlDueRow(updatedRows[0])
        : {
            id: dueId,
            month,
            studentId,
            amount: monthlyAmount,
            status: nextDerived.status,
            paidWeeks: nextDerived.paidWeeks,
            paidAt: nextDerived.paidAt ?? undefined,
            reminderCount: 0,
          };
      return { due: mappedDue, cashTransactions: refreshedCash };
    } catch (error) {
      if (isRepositoryDomainError(error)) throw error;
      markMysqlUnavailable(error);
      if (!isMysqlActive()) return toggleWeekLocal();
      throw error;
    }
  }

  if (isPostgresActive()) {
    try {
      const settingsRow = await getSettingsRow();
      const student = await findStudentById(studentId);
      if (!student) throw new Error('STUDENT_NOT_FOUND');
      if (!isPostgresActive()) throw new Error('POSTGRES_FELL_BACK');

      const dueId = `due-${month}-${studentId}`;
      const dueRows = await db
        .select({ id: monthlyDues.id })
        .from(monthlyDues)
        .where(eq(monthlyDues.id, dueId))
        .limit(1);
      if (dueRows.length === 0) throw new Error('DUE_NOT_FOUND');

      const allCash = await fetchAllCashPostgres();
      const weeks = getMonthWeeksShared(month);
      const weekCount = weeks.length || 4;
      const monthlyAmount = settingsRow.monthlyDueAmount;
      const weeklyAmount = Math.max(1000, Math.round(monthlyAmount / weekCount));
      const currentDerived = deriveStudentMonthPaymentFromCash({
        studentId,
        month,
        monthlyDueAmount: monthlyAmount,
        transactions: allCash,
      });

      if (paid) {
        if (!currentDerived.paidWeeks.includes(weekNumber)) {
          const remainingNeed = Math.max(0, monthlyAmount - currentDerived.paidAmount);
          const amountToAdd =
            currentDerived.paidWeeks.length + 1 >= weekCount && remainingNeed > 0
              ? remainingNeed
              : weeklyAmount;

          await db.insert(memasukan).values({
            id: `kas-${crypto.randomUUID().slice(0, 8)}`,
            date: effectiveDate,
            type: 'masuk',
            category: 'Iuran Kas Bulanan',
            description: `Iuran kas ${month} Minggu ${weekNumber} — ${student.name}`,
            amount: Math.max(1000, amountToAdd),
            studentId: student.id,
            dueMonth: month,
            dueWeek: weekNumber,
            recordedBy: settingsRow.treasurerName,
            createdAt: new Date().toISOString(),
          });
        }
      } else {
        const nowIso = new Date().toISOString();
        const archiveAndDeletePg = async (tx: CashTransaction) => {
          const deleted = await db.delete(memasukan).where(eq(memasukan.id, tx.id)).returning();
          if (deleted.length > 0) {
            await db
              .insert(hapusPemasukan)
              .values({
                id: tx.id,
                payloadJson: JSON.stringify({ ...mapCashRow(deleted[0]), deletedAt: nowIso }),
                deletedAt: nowIso,
              })
              .onConflictDoNothing();
          }
        };

        const exactWeekTxs = currentDerived.matchingTransactions.filter(
          (tx) => tx.dueWeek === weekNumber
        );
        if (exactWeekTxs.length > 0) {
          for (const tx of exactWeekTxs) {
            await archiveAndDeletePg(tx);
          }
        } else if (currentDerived.matchingTransactions.length > 0) {
          const sampleTx = currentDerived.matchingTransactions[0];
          for (const tx of currentDerived.matchingTransactions) {
            await archiveAndDeletePg(tx);
          }
          const remainingWeeks = currentDerived.paidWeeks.filter((w) => w !== weekNumber);
          for (const wk of remainingWeeks) {
            await db.insert(memasukan).values({
              id: `kas-${crypto.randomUUID().slice(0, 8)}`,
              date: sampleTx.date || getDefaultDateForMonthWeek(month, wk),
              type: 'masuk',
              category: 'Iuran Kas Bulanan',
              description: `Iuran kas ${month} Minggu ${wk} — ${student.name}`,
              amount: weeklyAmount,
              studentId: student.id,
              dueMonth: month,
              dueWeek: wk,
              recordedBy: sampleTx.recordedBy || settingsRow.treasurerName,
              createdAt: new Date().toISOString(),
            });
          }
        }
      }

      const refreshedCash = await fetchAllCashPostgres();
      const nextDerived = deriveStudentMonthPaymentFromCash({
        studentId,
        month,
        monthlyDueAmount: monthlyAmount,
        transactions: refreshedCash,
      });

      const updatedRows = await db
        .update(monthlyDues)
        .set({
          amount: monthlyAmount,
          paidWeeks: nextDerived.paidWeeks,
          status: nextDerived.status,
          paidAt: nextDerived.paidAt ?? null,
        })
        .where(eq(monthlyDues.id, dueId))
        .returning();

      const mappedDue: MonthlyDueRecord = updatedRows[0]
        ? mapDueRow(updatedRows[0])
        : {
            id: dueId,
            month,
            studentId,
            amount: monthlyAmount,
            status: nextDerived.status,
            paidWeeks: nextDerived.paidWeeks,
            paidAt: nextDerived.paidAt ?? undefined,
            reminderCount: 0,
          };

      return { due: mappedDue, cashTransactions: refreshedCash };
    } catch (error) {
      if (isRepositoryDomainError(error)) throw error;
      markPostgresUnavailable(error);
      if (!isPostgresActive()) return toggleWeekLocal();
      throw error;
    }
  }

  return toggleWeekLocal();
}

export async function sendDueRemindersInDb(
  month: string,
  studentIds?: string[]
): Promise<MonthlyDueRecord[]> {
  await ensureMonthDuesExistInDb(month);
  const targetIds = studentIds ? new Set(studentIds) : null;
  const now = new Date().toISOString();

  const remindLocal = () => {
    const local = readLocalDb();
    const updatedList: MonthlyDueRecord[] = [];

    for (const due of local.monthlyDues) {
      if (due.month !== month) continue;
      if (targetIds && !targetIds.has(due.studentId)) continue;
      const derived = deriveStudentMonthPaymentFromCash({
        studentId: due.studentId,
        month,
        monthlyDueAmount: local.settings.monthlyDueAmount,
        transactions: local.cashTransactions,
      });
      if (derived.status !== 'belum_lunas') continue;
      due.lastRemindedAt = now;
      due.reminderCount = (due.reminderCount || 0) + 1;
      updatedList.push(due);
    }

    if (updatedList.length > 0) {
      writeLocalDb(local, ['tagihan']);
    }
    return updatedList;
  };

  if (isMysqlActive()) {
    try {
      const pool = getMysqlPool(true);
      const settingsRow = await getSettingsRow();
      if (!isMysqlActive()) return remindLocal();
      const [[dueRows], allCash] = await withMysqlRetry(() =>
        Promise.all([
          pool.query<RowDataPacket[]>('SELECT * FROM monthly_dues WHERE month = ?', [month]),
          fetchAllCashMysql(),
        ])
      );
      const updatedList: MonthlyDueRecord[] = [];
      for (const rawDue of dueRows) {
        const due = mapMysqlDueRow(rawDue);
        if (targetIds && !targetIds.has(due.studentId)) continue;
        const derived = deriveStudentMonthPaymentFromCash({
          studentId: due.studentId,
          month,
          monthlyDueAmount: settingsRow.monthlyDueAmount,
          transactions: allCash,
        });
        if (derived.status !== 'belum_lunas') continue;
        const nextCount = (due.reminderCount || 0) + 1;
        await withMysqlRetry(() =>
          pool.query(
            'UPDATE monthly_dues SET last_reminded_at = ?, reminder_count = ? WHERE id = ?',
            [now, nextCount, due.id]
          )
        );
        updatedList.push({ ...due, lastRemindedAt: now, reminderCount: nextCount });
      }
      return updatedList;
    } catch (error) {
      markMysqlUnavailable(error);
      if (!isMysqlActive()) return remindLocal();
      throw error;
    }
  }

  if (!isPostgresActive()) {
    return remindLocal();
  }

  try {
    const settingsRow = await getSettingsRow();
    if (!isPostgresActive()) return remindLocal();
    const [monthDues, allCash] = await withPgRetry(() =>
      Promise.all([
        db.select().from(monthlyDues).where(eq(monthlyDues.month, month)),
        fetchAllCashPostgres(),
      ])
    );
    const updatedList: MonthlyDueRecord[] = [];

    for (const due of monthDues) {
      if (targetIds && !targetIds.has(due.studentId)) continue;
      const derived = deriveStudentMonthPaymentFromCash({
        studentId: due.studentId,
        month,
        monthlyDueAmount: settingsRow.monthlyDueAmount,
        transactions: allCash,
      });
      if (derived.status !== 'belum_lunas') continue;

      const updatedRows = await withPgRetry(() =>
        db
          .update(monthlyDues)
          .set({
            lastRemindedAt: now,
            reminderCount: (due.reminderCount || 0) + 1,
          })
          .where(eq(monthlyDues.id, due.id))
          .returning()
      );
      if (updatedRows[0]) {
        updatedList.push(mapDueRow(updatedRows[0]));
      }
    }

    return updatedList;
  } catch (error) {
    markPostgresUnavailable(error);
    if (!isPostgresActive()) return remindLocal();
    throw error;
  }
}

export async function saveAttendanceInDb(params: {
  date: string;
  studentId: string;
  status: AttendanceStatus;
  reason?: string;
  proofUrl?: string;
  proofFileName?: string;
  proofMimeType?: string;
  allowOverwrite: boolean;
}): Promise<AttendanceRecord> {
  const {
    date,
    studentId,
    status,
    reason,
    proofUrl,
    proofFileName,
    proofMimeType,
    allowOverwrite,
  } = params;

  await ensureDatabaseSeeded();

  const saveLocal = () => {
    const local = readLocalDb();
    const student = local.students.find((s) => s.id === studentId);
    if (!student) throw new Error('STUDENT_NOT_FOUND');

    const recordId = `att-${date}-${studentId}`;
    const existingIdx = local.attendanceRecords.findIndex((r) => r.id === recordId);
    if (existingIdx !== -1 && !allowOverwrite) {
      throw new Error('OVERWRITE_FORBIDDEN');
    }

    const record: AttendanceRecord = {
      id: recordId,
      date,
      studentId,
      status,
      reason: status === 'hadir' ? undefined : reason,
      proofUrl: status === 'sakit' || status === 'izin' ? proofUrl : undefined,
      proofFileName:
        status === 'sakit' || status === 'izin' ? proofFileName : undefined,
      proofMimeType:
        status === 'sakit' || status === 'izin' ? proofMimeType : undefined,
      recordedAt: new Date().toISOString(),
    };

    if (existingIdx !== -1) {
      local.attendanceRecords[existingIdx] = record;
    } else {
      local.attendanceRecords.push(record);
    }
    writeLocalDb(local, ['absensi']);
    return record;
  };

  if (isMysqlActive()) {
    try {
      const pool = getMysqlPool(true);
      const student = await findStudentById(studentId);
      if (!student) throw new Error('STUDENT_NOT_FOUND');
      if (!isMysqlActive()) return saveLocal();

      const recordId = `att-${date}-${studentId}`;
      const [existing] = await withMysqlRetry(() =>
        pool.query<RowDataPacket[]>(
          'SELECT id FROM attendance_records WHERE id = ? LIMIT 1',
          [recordId]
        )
      );
      if (existing.length > 0 && !allowOverwrite) {
        throw new Error('OVERWRITE_FORBIDDEN');
      }

      const now = new Date().toISOString();
      const finalReason = status === 'hadir' ? null : reason ?? null;
      const finalProofUrl = status === 'sakit' || status === 'izin' ? proofUrl ?? null : null;
      const finalProofFileName =
        status === 'sakit' || status === 'izin' ? proofFileName ?? null : null;
      const finalProofMimeType =
        status === 'sakit' || status === 'izin' ? proofMimeType ?? null : null;

      await withMysqlRetry(() =>
        pool.query(
          `INSERT INTO attendance_records (id, date, student_id, status, reason, proof_url, proof_file_name, proof_mime_type, recorded_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON DUPLICATE KEY UPDATE
             date = ?,
             student_id = ?,
             status = ?,
             reason = ?,
             proof_url = ?,
             proof_file_name = ?,
             proof_mime_type = ?,
             recorded_at = ?`,
          [
            recordId,
            date,
            studentId,
            status,
            finalReason,
            finalProofUrl,
            finalProofFileName,
            finalProofMimeType,
            now,
            date,
            studentId,
            status,
            finalReason,
            finalProofUrl,
            finalProofFileName,
            finalProofMimeType,
            now,
          ]
        )
      );
      const [rows] = await withMysqlRetry(() =>
        pool.query<RowDataPacket[]>(
          'SELECT * FROM attendance_records WHERE id = ? LIMIT 1',
          [recordId]
        )
      );
      if (rows[0]) return mapMysqlAttendanceRow(rows[0]);
      return {
        id: recordId,
        date,
        studentId,
        status,
        reason: finalReason ?? undefined,
        proofUrl: finalProofUrl ?? undefined,
        proofFileName: finalProofFileName ?? undefined,
        proofMimeType: finalProofMimeType ?? undefined,
        recordedAt: now,
      };
    } catch (error) {
      if (isRepositoryDomainError(error)) throw error;
      markMysqlUnavailable(error);
      if (!isMysqlActive()) return saveLocal();
      throw error;
    }
  }

  if (!isPostgresActive()) {
    return saveLocal();
  }

  try {
    const student = await findStudentById(studentId);
    if (!student) throw new Error('STUDENT_NOT_FOUND');
    if (!isPostgresActive()) return saveLocal();

    const recordId = `att-${date}-${studentId}`;
    const existing = await withPgRetry(() =>
      db
        .select()
        .from(attendanceRecords)
        .where(eq(attendanceRecords.id, recordId))
        .limit(1)
    );

    if (existing.length > 0 && !allowOverwrite) {
      throw new Error('OVERWRITE_FORBIDDEN');
    }

    const now = new Date().toISOString();
    const values = {
      id: recordId,
      date,
      studentId,
      status,
      reason: status === 'hadir' ? null : reason ?? null,
      proofUrl: status === 'sakit' || status === 'izin' ? proofUrl ?? null : null,
      proofFileName:
        status === 'sakit' || status === 'izin' ? proofFileName ?? null : null,
      proofMimeType:
        status === 'sakit' || status === 'izin' ? proofMimeType ?? null : null,
      recordedAt: now,
    };

    const rows = await withPgRetry(() =>
      db
        .insert(attendanceRecords)
        .values(values)
        .onConflictDoUpdate({
          target: attendanceRecords.id,
          set: values,
        })
        .returning()
    );

    return rows[0]
      ? mapAttendanceRow(rows[0])
      : {
          id: recordId,
          date,
          studentId,
          status,
          reason: values.reason ?? undefined,
          proofUrl: values.proofUrl ?? undefined,
          proofFileName: values.proofFileName ?? undefined,
          proofMimeType: values.proofMimeType ?? undefined,
          recordedAt: now,
        };
  } catch (error) {
    if (isRepositoryDomainError(error)) throw error;
    markPostgresUnavailable(error);
    if (!isPostgresActive()) return saveLocal();
    throw error;
  }
}

export async function bulkMarkPresentInDb(
  date: string
): Promise<AttendanceRecord[]> {
  await ensureDatabaseSeeded();

  const bulkLocal = () => {
    const local = readLocalDb();
    const existingIds = new Set(
      local.attendanceRecords.filter((r) => r.date === date).map((r) => r.studentId)
    );
    const now = new Date().toISOString();
    const created: AttendanceRecord[] = [];

    for (const s of local.students) {
      if (!existingIds.has(s.id)) {
        const rec: AttendanceRecord = {
          id: `att-${date}-${s.id}`,
          date,
          studentId: s.id,
          status: 'hadir',
          recordedAt: now,
        };
        local.attendanceRecords.push(rec);
        created.push(rec);
      }
    }
    if (created.length > 0) {
      writeLocalDb(local, ['absensi']);
    }
    return created;
  };

  if (isMysqlActive()) {
    try {
      const pool = getMysqlPool(true);
      const [[studentRows], [existingDateRows]] = await withMysqlRetry(() =>
        Promise.all([
          pool.query<RowDataPacket[]>('SELECT id FROM students'),
          pool.query<RowDataPacket[]>('SELECT student_id FROM attendance_records WHERE date = ?', [date]),
        ])
      );
      const existingIds = new Set(existingDateRows.map((r) => String(r.student_id)));
      const missing = studentRows.filter((s) => !existingIds.has(String(s.id)));
      if (missing.length === 0) return [];

      const now = new Date().toISOString();
      const created: AttendanceRecord[] = missing.map((s) => ({
        id: `att-${date}-${String(s.id)}`,
        date,
        studentId: String(s.id),
        status: 'hadir',
        recordedAt: now,
      }));
      const placeholders = created.map(() => '(?, ?, ?, ?, ?)').join(', ');
      const values = created.flatMap((r) => [r.id, r.date, r.studentId, r.status, r.recordedAt]);
      await withMysqlRetry(() =>
        pool.query(
          `INSERT IGNORE INTO attendance_records (id, date, student_id, status, recorded_at) VALUES ${placeholders}`,
          values
        )
      );
      return created;
    } catch (error) {
      markMysqlUnavailable(error);
      if (!isMysqlActive()) return bulkLocal();
      throw error;
    }
  }

  if (!isPostgresActive()) {
    return bulkLocal();
  }

  try {
    const [studentRows, existingDateRows] = await withPgRetry(() =>
      Promise.all([
        db.select({ id: students.id }).from(students),
        db
          .select({ studentId: attendanceRecords.studentId })
          .from(attendanceRecords)
          .where(eq(attendanceRecords.date, date)),
      ])
    );

    const existingIds = new Set(existingDateRows.map((r) => r.studentId));
    const missing = studentRows.filter((s) => !existingIds.has(s.id));
    if (missing.length === 0) return [];

    const now = new Date().toISOString();
    const insertedRows = await withPgRetry(() =>
      db
        .insert(attendanceRecords)
        .values(
          missing.map((s) => ({
            id: `att-${date}-${s.id}`,
            date,
            studentId: s.id,
            status: 'hadir',
            recordedAt: now,
          }))
        )
        .onConflictDoNothing()
        .returning()
    );

    return insertedRows.map(mapAttendanceRow);
  } catch (error) {
    markPostgresUnavailable(error);
    if (!isPostgresActive()) return bulkLocal();
    throw error;
  }
}

export async function deleteAttendanceById(id: string): Promise<boolean> {
  await ensureDatabaseSeeded();

  const deleteLocal = () => {
    const local = readLocalDb();
    const before = local.attendanceRecords.length;
    local.attendanceRecords = local.attendanceRecords.filter((r) => r.id !== id);
    if (local.attendanceRecords.length === before) return false;
    writeLocalDb(local, ['absensi']);
    return true;
  };

  if (isMysqlActive()) {
    try {
      const pool = getMysqlPool(true);
      const [res] = await withMysqlRetry(() =>
        pool.query<ResultSetHeader>('DELETE FROM attendance_records WHERE id = ?', [id])
      );
      return res.affectedRows > 0;
    } catch (error) {
      markMysqlUnavailable(error);
      if (!isMysqlActive()) return deleteLocal();
      throw error;
    }
  }

  if (!isPostgresActive()) {
    return deleteLocal();
  }

  try {
    const deleted = await withPgRetry(() =>
      db
        .delete(attendanceRecords)
        .where(eq(attendanceRecords.id, id))
        .returning({ id: attendanceRecords.id })
    );
    return deleted.length > 0;
  } catch (error) {
    markPostgresUnavailable(error);
    if (!isPostgresActive()) return deleteLocal();
    throw error;
  }
}

export async function deleteAllAttendanceInDb(): Promise<{
  deletedCount: number;
  deletedAbsentCount: number;
}> {
  await ensureDatabaseSeeded();

  const deleteAllLocal = () => {
    const local = readLocalDb();
    const deletedCount = local.attendanceRecords.length;
    const deletedAbsentCount = local.attendanceRecords.filter(
      (r) => r.status !== 'hadir'
    ).length;
    local.attendanceRecords = [];
    writeLocalDb(local, ['absensi']);
    return { deletedCount, deletedAbsentCount };
  };

  if (isMysqlActive()) {
    try {
      const pool = getMysqlPool(true);
      const [rows] = await withMysqlRetry(() =>
        pool.query<RowDataPacket[]>('SELECT status FROM attendance_records')
      );
      const deletedCount = rows.length;
      const deletedAbsentCount = rows.filter(
        (r) => String(r.status || '') !== 'hadir'
      ).length;
      await withMysqlRetry(() => pool.query('DELETE FROM attendance_records'));
      return { deletedCount, deletedAbsentCount };
    } catch (error) {
      markMysqlUnavailable(error);
      if (!isMysqlActive()) return deleteAllLocal();
      throw error;
    }
  }

  if (!isPostgresActive()) {
    return deleteAllLocal();
  }

  try {
    const deleted = await withPgRetry(() =>
      db
        .delete(attendanceRecords)
        .returning({ status: attendanceRecords.status })
    );
    const deletedCount = deleted.length;
    const deletedAbsentCount = deleted.filter((r) => r.status !== 'hadir').length;
    return { deletedCount, deletedAbsentCount };
  } catch (error) {
    markPostgresUnavailable(error);
    if (!isPostgresActive()) return deleteAllLocal();
    throw error;
  }
}

export async function createStudentInDb(input: {
  name: string;
  absenNo?: number;
  nis?: string;
  gender: Gender;
  phone?: string;
  parentPhone?: string;
  role?: string;
  avatarUrl?: string;
}): Promise<Student> {
  await ensureDatabaseSeeded();

  const createLocal = () => {
    const local = readLocalDb();
    const maxAbsen = local.students.reduce((m, s) => Math.max(m, s.absenNo), 0);
    const resolvedAbsen =
      typeof input.absenNo === 'number' &&
      Number.isInteger(input.absenNo) &&
      input.absenNo >= 1
        ? input.absenNo
        : maxAbsen + 1;

    const newStudent: Student = {
      id: `std-${crypto.randomUUID().slice(0, 6)}`,
      absenNo: resolvedAbsen,
      nis:
        input.nis && input.nis.trim().length > 0
          ? input.nis.trim().slice(0, 20)
          : `2526${String(1001 + maxAbsen).padStart(4, '0')}`,
      name: input.name.trim().slice(0, 80),
      gender: input.gender,
      phone: input.phone ? input.phone.trim().slice(0, 20) : '',
      parentPhone: input.parentPhone ? input.parentPhone.trim().slice(0, 20) : '',
      role:
        input.role && input.role.trim().length > 0
          ? input.role.trim().slice(0, 40)
          : undefined,
      avatarUrl: input.avatarUrl,
    };

    local.students.push(newStudent);
    const activeMonths = Array.from(new Set(local.monthlyDues.map((d) => d.month)));
    for (const m of activeMonths) {
      local.monthlyDues.push({
        id: `due-${m}-${newStudent.id}`,
        month: m,
        studentId: newStudent.id,
        amount: local.settings.monthlyDueAmount,
        status: 'belum_lunas',
        paidWeeks: [],
        reminderCount: 0,
      });
    }
    writeLocalDb(local, activeMonths.length > 0 ? ['siswa', 'tagihan'] : ['siswa']);
    return newStudent;
  };

  if (isMysqlActive()) {
    try {
      const pool = getMysqlPool(true);
      const settingsRow = await getSettingsRow();
      if (!isMysqlActive()) return createLocal();
      const [[existingStudents], [existingDues]] = await withMysqlRetry(() =>
        Promise.all([
          pool.query<RowDataPacket[]>('SELECT absen_no FROM students'),
          pool.query<RowDataPacket[]>('SELECT DISTINCT month FROM monthly_dues'),
        ])
      );

      const maxAbsen = existingStudents.reduce((m, s) => Math.max(m, Number(s.absen_no)), 0);
      const resolvedAbsen =
        typeof input.absenNo === 'number' && Number.isInteger(input.absenNo) && input.absenNo >= 1
          ? input.absenNo
          : maxAbsen + 1;

      const newStudent: Student = {
        id: `std-${crypto.randomUUID().slice(0, 6)}`,
        absenNo: resolvedAbsen,
        nis:
          input.nis && input.nis.trim().length > 0
            ? input.nis.trim().slice(0, 20)
            : `2526${String(1001 + maxAbsen).padStart(4, '0')}`,
        name: input.name.trim().slice(0, 80),
        gender: input.gender,
        phone: input.phone ? input.phone.trim().slice(0, 20) : '',
        parentPhone: input.parentPhone ? input.parentPhone.trim().slice(0, 20) : '',
        role:
          input.role && input.role.trim().length > 0
            ? input.role.trim().slice(0, 40)
            : undefined,
        avatarUrl: input.avatarUrl,
      };

      await withMysqlRetry(() =>
        pool.query(
          'INSERT INTO students (id, absen_no, nis, name, gender, phone, parent_phone, role, avatar_url) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
          [
            newStudent.id,
            newStudent.absenNo,
            newStudent.nis,
            newStudent.name,
            newStudent.gender,
            newStudent.phone,
            newStudent.parentPhone,
            newStudent.role ?? null,
            newStudent.avatarUrl ?? null,
          ]
        )
      );

      if (existingDues.length > 0) {
        const placeholders = existingDues.map(() => '(?, ?, ?, ?, ?, ?, 0)').join(', ');
        const values = existingDues.flatMap((d) => [
          `due-${String(d.month)}-${newStudent.id}`,
          String(d.month),
          newStudent.id,
          settingsRow.monthlyDueAmount,
          'belum_lunas',
          '[]',
        ]);
        await withMysqlRetry(() =>
          pool.query(
            `INSERT IGNORE INTO monthly_dues (id, month, student_id, amount, status, paid_weeks, reminder_count) VALUES ${placeholders}`,
            values
          )
        );
      }

      return newStudent;
    } catch (error) {
      markMysqlUnavailable(error);
      if (!isMysqlActive()) return createLocal();
      throw error;
    }
  }

  if (!isPostgresActive()) {
    return createLocal();
  }

  try {
    const settingsRow = await getSettingsRow();
    if (!isPostgresActive()) return createLocal();
    const [existingStudents, existingDues] = await withPgRetry(() =>
      Promise.all([
        db.select({ absenNo: students.absenNo }).from(students),
        db.select({ month: monthlyDues.month }).from(monthlyDues),
      ])
    );

    const maxAbsen = existingStudents.reduce((m, s) => Math.max(m, s.absenNo), 0);
    const resolvedAbsen =
      typeof input.absenNo === 'number' &&
      Number.isInteger(input.absenNo) &&
      input.absenNo >= 1
        ? input.absenNo
        : maxAbsen + 1;

    const newStudent: Student = {
      id: `std-${crypto.randomUUID().slice(0, 6)}`,
      absenNo: resolvedAbsen,
      nis:
        input.nis && input.nis.trim().length > 0
          ? input.nis.trim().slice(0, 20)
          : `2526${String(1001 + maxAbsen).padStart(4, '0')}`,
      name: input.name.trim().slice(0, 80),
      gender: input.gender,
      phone: input.phone ? input.phone.trim().slice(0, 20) : '',
      parentPhone: input.parentPhone ? input.parentPhone.trim().slice(0, 20) : '',
      role:
        input.role && input.role.trim().length > 0
          ? input.role.trim().slice(0, 40)
          : undefined,
      avatarUrl: input.avatarUrl,
    };

    const inserted = await withPgRetry(() =>
      db
        .insert(students)
        .values({
          id: newStudent.id,
          absenNo: newStudent.absenNo,
          nis: newStudent.nis,
          name: newStudent.name,
          gender: newStudent.gender,
          phone: newStudent.phone,
          parentPhone: newStudent.parentPhone,
          role: newStudent.role ?? null,
          avatarUrl: newStudent.avatarUrl ?? null,
        })
        .returning()
    );

    const activeMonths = Array.from(new Set(existingDues.map((d) => d.month)));
    if (activeMonths.length > 0) {
      await withPgRetry(() =>
        db
          .insert(monthlyDues)
          .values(
            activeMonths.map((m) => ({
              id: `due-${m}-${newStudent.id}`,
              month: m,
              studentId: newStudent.id,
              amount: settingsRow.monthlyDueAmount,
              status: 'belum_lunas',
              paidWeeks: [],
              reminderCount: 0,
            }))
          )
          .onConflictDoNothing()
      );
    }

    return inserted[0] ? mapStudentRow(inserted[0]) : newStudent;
  } catch (error) {
    markPostgresUnavailable(error);
    if (!isPostgresActive()) return createLocal();
    throw error;
  }
}

export async function updateStudentInDb(
  id: string,
  input: {
    name: string;
    absenNo?: number;
    nis?: string;
    gender: Gender;
    phone?: string;
    parentPhone?: string;
    role?: string;
    avatarUrl?: string;
  }
): Promise<Student | null> {
  await ensureDatabaseSeeded();

  const updateLocal = () => {
    const local = readLocalDb();
    const idx = local.students.findIndex((s) => s.id === id);
    if (idx === -1) return null;
    const current = local.students[idx];
    const resolvedAvatar =
      input.avatarUrl === ''
        ? undefined
        : input.avatarUrl !== undefined
        ? input.avatarUrl
        : current.avatarUrl;

    const updated: Student = {
      ...current,
      name: input.name.trim().slice(0, 80),
      absenNo:
        typeof input.absenNo === 'number' &&
        Number.isInteger(input.absenNo) &&
        input.absenNo >= 1
          ? input.absenNo
          : current.absenNo,
      nis:
        input.nis && input.nis.trim().length > 0
          ? input.nis.trim().slice(0, 20)
          : current.nis,
      gender: input.gender,
      phone:
        typeof input.phone === 'string'
          ? input.phone.trim().slice(0, 20)
          : current.phone,
      parentPhone:
        typeof input.parentPhone === 'string'
          ? input.parentPhone.trim().slice(0, 20)
          : current.parentPhone,
      role:
        typeof input.role === 'string' && input.role.trim().length > 0
          ? input.role.trim().slice(0, 40)
          : undefined,
      avatarUrl: resolvedAvatar,
    };
    local.students[idx] = updated;
    writeLocalDb(local, ['siswa']);
    return updated;
  };

  if (isMysqlActive()) {
    try {
      const pool = getMysqlPool(true);
      const current = await findStudentById(id);
      if (!current) return null;
      if (!isMysqlActive()) return updateLocal();

      const resolvedAvatar =
        input.avatarUrl === ''
          ? null
          : input.avatarUrl !== undefined
          ? input.avatarUrl
          : current.avatarUrl ?? null;

      const nextAbsenNo =
        typeof input.absenNo === 'number' && Number.isInteger(input.absenNo) && input.absenNo >= 1
          ? input.absenNo
          : current.absenNo;
      const nextNis =
        input.nis && input.nis.trim().length > 0 ? input.nis.trim().slice(0, 20) : current.nis;
      const nextName = input.name.trim().slice(0, 80);
      const nextPhone =
        typeof input.phone === 'string' ? input.phone.trim().slice(0, 20) : current.phone;
      const nextParentPhone =
        typeof input.parentPhone === 'string'
          ? input.parentPhone.trim().slice(0, 20)
          : current.parentPhone;
      const nextRole =
        typeof input.role === 'string' && input.role.trim().length > 0
          ? input.role.trim().slice(0, 40)
          : null;

      await withMysqlRetry(() =>
        pool.query(
          'UPDATE students SET absen_no = ?, nis = ?, name = ?, gender = ?, phone = ?, parent_phone = ?, role = ?, avatar_url = ? WHERE id = ?',
          [
            nextAbsenNo,
            nextNis,
            nextName,
            input.gender,
            nextPhone,
            nextParentPhone,
            nextRole,
            resolvedAvatar,
            id,
          ]
        )
      );
      return findStudentById(id);
    } catch (error) {
      markMysqlUnavailable(error);
      if (!isMysqlActive()) return updateLocal();
      throw error;
    }
  }

  if (!isPostgresActive()) {
    return updateLocal();
  }

  try {
    const existingRows = await withPgRetry(() =>
      db.select().from(students).where(eq(students.id, id)).limit(1)
    );
    if (existingRows.length === 0) return null;

    const current = existingRows[0];
    const resolvedAvatar =
      input.avatarUrl === ''
        ? null
        : input.avatarUrl !== undefined
        ? input.avatarUrl
        : current.avatarUrl;

    const updatedRows = await withPgRetry(() =>
      db
        .update(students)
        .set({
          name: input.name.trim().slice(0, 80),
          absenNo:
            typeof input.absenNo === 'number' &&
            Number.isInteger(input.absenNo) &&
            input.absenNo >= 1
              ? input.absenNo
              : current.absenNo,
          nis:
            input.nis && input.nis.trim().length > 0
              ? input.nis.trim().slice(0, 20)
              : current.nis,
          gender: input.gender,
          phone:
            typeof input.phone === 'string'
              ? input.phone.trim().slice(0, 20)
              : current.phone,
          parentPhone:
            typeof input.parentPhone === 'string'
              ? input.parentPhone.trim().slice(0, 20)
              : current.parentPhone,
          role:
            typeof input.role === 'string' && input.role.trim().length > 0
              ? input.role.trim().slice(0, 40)
              : null,
          avatarUrl: resolvedAvatar,
        })
        .where(eq(students.id, id))
        .returning()
    );

    return updatedRows[0] ? mapStudentRow(updatedRows[0]) : null;
  } catch (error) {
    markPostgresUnavailable(error);
    if (!isPostgresActive()) return updateLocal();
    throw error;
  }
}

export async function deleteStudentById(id: string): Promise<boolean> {
  await ensureDatabaseSeeded();
  const now = new Date().toISOString();

  const deleteLocal = () => {
    const local = readLocalDb();
    const student = local.students.find((s) => s.id === id);
    if (!student) return false;
    local.students = local.students.filter((s) => s.id !== id);
    local.monthlyDues = local.monthlyDues.filter((d) => d.studentId !== id);
    local.attendanceRecords = local.attendanceRecords.filter((r) => r.studentId !== id);
    if (local.auth?.studentPasswordHashes?.[id]) {
      delete local.auth.studentPasswordHashes[id];
    }
    appendJsonArchive(HAPUS_SISWA_JSON_PATH, 'deletedStudents', {
      ...student,
      deletedAt: now,
    });
    writeLocalDb(local, ['siswa', 'tagihan', 'absensi']);
    return true;
  };

  if (isMysqlActive()) {
    try {
      const pool = getMysqlPool(true);
      const existing = await findStudentById(id);
      if (!existing) return false;
      if (!isMysqlActive()) return deleteLocal();
      const studentArchivePayload = JSON.stringify({ ...existing, deletedAt: now });
      await withMysqlRetry(() =>
        pool.query(
          'INSERT INTO hapus_siswa (id, payload_json, deleted_at) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE payload_json = ?, deleted_at = ?',
          [id, studentArchivePayload, now, studentArchivePayload, now]
        )
      );
      const [res] = await withMysqlRetry(() =>
        pool.query<ResultSetHeader>('DELETE FROM students WHERE id = ?', [id])
      );
      return res.affectedRows > 0;
    } catch (error) {
      markMysqlUnavailable(error);
      if (!isMysqlActive()) return deleteLocal();
      throw error;
    }
  }

  if (!isPostgresActive()) {
    return deleteLocal();
  }

  try {
    const deleted = await withPgRetry(() =>
      db
        .delete(students)
        .where(eq(students.id, id))
        .returning()
    );
    if (deleted.length > 0) {
      await withPgRetry(() =>
        db
          .insert(hapusSiswa)
          .values({
            id,
            payloadJson: JSON.stringify({ ...mapStudentRow(deleted[0]), deletedAt: now }),
            deletedAt: now,
          })
          .onConflictDoNothing()
      );
      return true;
    }
    return false;
  } catch (error) {
    markPostgresUnavailable(error);
    if (!isPostgresActive()) return deleteLocal();
    throw error;
  }
}

export async function exportFullDatabaseSnapshot(): Promise<
  ClassDatabase & { detailBulan: Record<string, unknown> }
> {
  await ensureDatabaseSeeded();

  const exportLocal = () => {
    const local = readLocalDb();
    const hashes = local.auth?.studentPasswordHashes || {};
    const detail = readJsonFileSafe<Record<string, unknown>>(DETAIL_BULAN_JSON_PATH) ?? {};
    return {
      settings: local.settings,
      students: [...local.students]
        .sort((a, b) => a.absenNo - b.absenNo)
        .map((s) => ({
          ...s,
          hasPassword: Boolean(hashes[s.id]),
        })),
      cashTransactions: local.cashTransactions,
      monthlyDues: local.monthlyDues,
      attendanceRecords: local.attendanceRecords,
      auth: {
        adminPasswordHash: local.auth?.adminPasswordHash,
        studentPasswordHashes: { ...hashes },
      },
      detailBulan: detail,
    };
  };

  if (isMysqlActive()) {
    try {
      const pool = getMysqlPool(true);
      const [settingsRow, [studentRows], cashTransactionsList, [dueRows], [attRows], detail] =
        await withMysqlRetry(() =>
          Promise.all([
            getSettingsRow(),
            pool.query<RowDataPacket[]>('SELECT * FROM students ORDER BY absen_no ASC'),
            fetchAllCashMysql(),
            pool.query<RowDataPacket[]>('SELECT * FROM monthly_dues'),
            pool.query<RowDataPacket[]>('SELECT * FROM attendance_records'),
            getDetailBulanFromDb(),
          ])
        );

      const studentHashes: Record<string, string> = {};
      const mappedStudents: Student[] = [];
      for (const r of studentRows) {
        const mappedRaw = mapMysqlStudentRow(r);
        if (mappedRaw.passwordHash) {
          studentHashes[mappedRaw.id] = mappedRaw.passwordHash;
        }
        mappedStudents.push(mapStudentRow(mappedRaw));
      }

      return {
        settings: mapSettingsRow(settingsRow),
        students: mappedStudents,
        cashTransactions: cashTransactionsList,
        monthlyDues: dueRows.map(mapMysqlDueRow),
        attendanceRecords: attRows.map(mapMysqlAttendanceRow),
        auth: {
          adminPasswordHash: settingsRow.adminPasswordHash ?? undefined,
          studentPasswordHashes: studentHashes,
        },
        detailBulan: detail,
      };
    } catch (error) {
      markMysqlUnavailable(error);
      if (!isMysqlActive()) return exportLocal();
      throw error;
    }
  }

  if (!isPostgresActive()) {
    return exportLocal();
  }

  try {
    const [settingsRows, studentRows, cashList, dueRows, attRows, detail] = await withPgRetry(() =>
      Promise.all([
        db
          .select()
          .from(classSettings)
          .where(eq(classSettings.id, SETTINGS_ROW_ID))
          .limit(1),
        db.select().from(students).orderBy(asc(students.absenNo)),
        fetchAllCashPostgres(),
        db.select().from(monthlyDues),
        db.select().from(attendanceRecords),
        getDetailBulanFromDb(),
      ])
    );

    const sRow = settingsRows[0] ?? (await getSettingsRow());
    const studentHashes: Record<string, string> = {};
    for (const r of studentRows) {
      if (r.passwordHash) {
        studentHashes[r.id] = r.passwordHash;
      }
    }

    return {
      settings: mapSettingsRow(sRow),
      students: studentRows.map(mapStudentRow),
      cashTransactions: cashList,
      monthlyDues: dueRows.map(mapDueRow),
      attendanceRecords: attRows.map(mapAttendanceRow),
      auth: {
        adminPasswordHash: sRow.adminPasswordHash ?? undefined,
        studentPasswordHashes: studentHashes,
      },
      detailBulan: detail,
    };
  } catch (error) {
    markPostgresUnavailable(error);
    if (!isPostgresActive()) return exportLocal();
    throw error;
  }
}

export async function restoreFullDatabaseInDb(input: {
  settings: ClassSettings;
  students: Student[];
  cashTransactions: CashTransaction[];
  monthlyDues: MonthlyDueRecord[];
  attendanceRecords: AttendanceRecord[];
  detailBulan?: Record<string, unknown>;
  auth?: {
    adminPasswordHash?: string;
    studentPasswordHashes?: Record<string, string>;
  };
  preserveCurrentAdminPassword?: boolean;
}): Promise<void> {
  await ensureDatabaseSeeded();

  const validStudentIds = new Set(input.students.map((s) => s.id));
  const sanitizedStudentHashes: Record<string, string> = {};
  if (input.auth?.studentPasswordHashes) {
    for (const [sid, hash] of Object.entries(input.auth.studentPasswordHashes)) {
      if (validStudentIds.has(sid) && typeof hash === 'string' && hash.trim().length > 0) {
        sanitizedStudentHashes[sid] = hash;
      }
    }
  }

  const normalizedStudents: Student[] = input.students.map((s) => ({
    id: s.id,
    absenNo: s.absenNo,
    nis: s.nis,
    name: s.name,
    gender: s.gender,
    phone: s.phone || '',
    parentPhone: s.parentPhone || '',
    role: s.role,
    avatarUrl: s.avatarUrl,
    hasPassword: Boolean(sanitizedStudentHashes[s.id]),
  }));

  const currentSettings = await getSettingsRow();
  const preserveAdmin = input.preserveCurrentAdminPassword !== false;
  const resolvedAdminHash = preserveAdmin
    ? currentSettings.adminPasswordHash || input.auth?.adminPasswordHash || undefined
    : input.auth?.adminPasswordHash || currentSettings.adminPasswordHash || undefined;

  const restoreLocal = () => {
    const nextDb: ClassDatabase = {
      settings: { ...input.settings },
      students: normalizedStudents,
      cashTransactions: input.cashTransactions,
      monthlyDues: input.monthlyDues,
      attendanceRecords: input.attendanceRecords,
      auth: {
        adminPasswordHash: resolvedAdminHash,
        studentPasswordHashes: sanitizedStudentHashes,
      },
    };
    writeLocalDb(nextDb, [
      'pengaturan',
      'admin',
      'siswa',
      'memasukan',
      'pengeluaran',
      'tagihan',
      'absensi',
    ]);
    if (input.detailBulan && typeof input.detailBulan === 'object') {
      writeJsonAtomic(DETAIL_BULAN_JSON_PATH, input.detailBulan);
    }
  };

  if (isMysqlActive()) {
    try {
      const pool = getMysqlPool(true);
      const conn = await pool.getConnection();
      try {
        await conn.query('SET FOREIGN_KEY_CHECKS = 0');
        await conn.beginTransaction();

        for (const tbl of [
          'attendance_records',
          'monthly_dues',
          'memasukan',
          'pengeluaran',
          'detail_bulan',
          'students',
          'class_settings',
        ]) {
          await conn.query(`DELETE FROM \`${tbl}\``);
        }

        await conn.query(
          `INSERT INTO class_settings
            (id, class_name, school_name, academic_year, homeroom_teacher, homeroom_avatar_url, treasurer_name, monthly_due_amount, due_day_of_month, reminder_template, admin_password_hash, school_logo_url, website_icon_url)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            SETTINGS_ROW_ID,
            input.settings.className,
            input.settings.schoolName,
            input.settings.academicYear,
            input.settings.homeroomTeacher,
            input.settings.homeroomAvatarUrl ?? null,
            input.settings.treasurerName,
            input.settings.monthlyDueAmount,
            input.settings.dueDayOfMonth,
            input.settings.reminderTemplate,
            resolvedAdminHash ?? null,
            input.settings.schoolLogoUrl ?? null,
            input.settings.websiteIconUrl ?? null,
          ]
        );

        for (const batch of chunkArray(normalizedStudents, 100)) {
          const placeholders = batch.map(() => '(?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').join(', ');
          const values = batch.flatMap((s) => [
            s.id,
            s.absenNo,
            s.nis,
            s.name,
            s.gender,
            s.phone || '',
            s.parentPhone || '',
            s.role ?? null,
            s.avatarUrl ?? null,
            sanitizedStudentHashes[s.id] ?? null,
          ]);
          await conn.query(
            `INSERT INTO students (id, absen_no, nis, name, gender, phone, parent_phone, role, avatar_url, password_hash) VALUES ${placeholders}`,
            values
          );
        }

        const masukList = input.cashTransactions.filter((t) => t.type === 'masuk');
        for (const batch of chunkArray(masukList, 150)) {
          const placeholders = batch.map(() => '(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').join(', ');
          const values = batch.flatMap((tx) => [
            tx.id,
            tx.date,
            'masuk',
            tx.category,
            tx.description,
            tx.amount,
            tx.studentId ?? null,
            tx.dueMonth ?? null,
            tx.dueWeek ?? null,
            tx.recordedBy,
            tx.createdAt,
          ]);
          await conn.query(
            `INSERT INTO memasukan (id, date, type, category, description, amount, student_id, due_month, due_week, recorded_by, created_at) VALUES ${placeholders}`,
            values
          );
        }

        const keluarList = input.cashTransactions.filter((t) => t.type === 'keluar');
        for (const batch of chunkArray(keluarList, 150)) {
          const placeholders = batch.map(() => '(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').join(', ');
          const values = batch.flatMap((tx) => [
            tx.id,
            tx.date,
            'keluar',
            tx.category,
            tx.description,
            tx.amount,
            tx.studentId ?? null,
            tx.dueMonth ?? null,
            tx.dueWeek ?? null,
            tx.recordedBy,
            tx.createdAt,
          ]);
          await conn.query(
            `INSERT INTO pengeluaran (id, date, type, category, description, amount, student_id, due_month, due_week, recorded_by, created_at) VALUES ${placeholders}`,
            values
          );
        }

        for (const batch of chunkArray(input.monthlyDues, 150)) {
          const placeholders = batch.map(() => '(?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').join(', ');
          const values = batch.flatMap((d) => [
            d.id,
            d.month,
            d.studentId,
            d.amount,
            d.status,
            JSON.stringify(Array.isArray(d.paidWeeks) ? d.paidWeeks : []),
            d.paidAt ?? null,
            d.lastRemindedAt ?? null,
            d.reminderCount ?? 0,
            d.note ?? null,
          ]);
          await conn.query(
            `INSERT INTO monthly_dues (id, month, student_id, amount, status, paid_weeks, paid_at, last_reminded_at, reminder_count, note) VALUES ${placeholders}`,
            values
          );
        }

        for (const batch of chunkArray(input.attendanceRecords, 150)) {
          const placeholders = batch.map(() => '(?, ?, ?, ?, ?, ?, ?, ?, ?)').join(', ');
          const values = batch.flatMap((r) => [
            r.id,
            r.date,
            r.studentId,
            r.status,
            r.reason ?? null,
            r.proofUrl ?? null,
            r.proofFileName ?? null,
            r.proofMimeType ?? null,
            r.recordedAt,
          ]);
          await conn.query(
            `INSERT INTO attendance_records (id, date, student_id, status, reason, proof_url, proof_file_name, proof_mime_type, recorded_at) VALUES ${placeholders}`,
            values
          );
        }

        if (input.detailBulan && typeof input.detailBulan === 'object') {
          const nowIso = new Date().toISOString();
          for (const [monthKey, detailObj] of Object.entries(input.detailBulan)) {
            if (!monthKey) continue;
            await conn.query(
              'INSERT INTO detail_bulan (month, details_json, updated_at) VALUES (?, ?, ?)',
              [monthKey, JSON.stringify(detailObj ?? {}), nowIso]
            );
          }
        }

        await conn.commit();
      } catch (txErr) {
        await conn.rollback().catch(() => undefined);
        throw txErr;
      } finally {
        await conn.query('SET FOREIGN_KEY_CHECKS = 1').catch(() => undefined);
        conn.release();
      }
      return;
    } catch (error) {
      markMysqlUnavailable(error);
      if (!isMysqlActive()) {
        restoreLocal();
        return;
      }
      throw error;
    }
  }

  if (!isPostgresActive()) {
    restoreLocal();
    return;
  }

  try {
    await withPgRetry(
      () =>
        db.transaction(async (tx) => {
          await tx.delete(attendanceRecords);
          await tx.delete(monthlyDues);
          await tx.delete(memasukan);
          await tx.delete(pengeluaran);
          await tx.delete(detailBulan);
          await tx.delete(students);
          await tx.delete(classSettings);

          await tx.insert(classSettings).values({
            id: SETTINGS_ROW_ID,
            className: input.settings.className,
            schoolName: input.settings.schoolName,
            academicYear: input.settings.academicYear,
            homeroomTeacher: input.settings.homeroomTeacher,
            homeroomAvatarUrl: input.settings.homeroomAvatarUrl ?? null,
            treasurerName: input.settings.treasurerName,
            monthlyDueAmount: input.settings.monthlyDueAmount,
            dueDayOfMonth: input.settings.dueDayOfMonth,
            reminderTemplate: input.settings.reminderTemplate,
            adminPasswordHash: resolvedAdminHash ?? null,
            schoolLogoUrl: input.settings.schoolLogoUrl ?? null,
            websiteIconUrl: input.settings.websiteIconUrl ?? null,
          });

          for (const batch of chunkArray(normalizedStudents, 100)) {
            await tx.insert(students).values(
              batch.map((s) => ({
                id: s.id,
                absenNo: s.absenNo,
                nis: s.nis,
                name: s.name,
                gender: s.gender,
                phone: s.phone || '',
                parentPhone: s.parentPhone || '',
                role: s.role ?? null,
                avatarUrl: s.avatarUrl ?? null,
                passwordHash: sanitizedStudentHashes[s.id] ?? null,
              }))
            );
          }

          const masukList = input.cashTransactions.filter((t) => t.type === 'masuk');
          for (const batch of chunkArray(masukList, 200)) {
            await tx.insert(memasukan).values(
              batch.map((item) => ({
                id: item.id,
                date: item.date,
                type: 'masuk',
                category: item.category,
                description: item.description,
                amount: item.amount,
                studentId: item.studentId ?? null,
                dueMonth: item.dueMonth ?? null,
                dueWeek: item.dueWeek ?? null,
                recordedBy: item.recordedBy,
                createdAt: item.createdAt,
              }))
            );
          }

          const keluarList = input.cashTransactions.filter((t) => t.type === 'keluar');
          for (const batch of chunkArray(keluarList, 200)) {
            await tx.insert(pengeluaran).values(
              batch.map((item) => ({
                id: item.id,
                date: item.date,
                type: 'keluar',
                category: item.category,
                description: item.description,
                amount: item.amount,
                studentId: item.studentId ?? null,
                dueMonth: item.dueMonth ?? null,
                dueWeek: item.dueWeek ?? null,
                recordedBy: item.recordedBy,
                createdAt: item.createdAt,
              }))
            );
          }

          for (const batch of chunkArray(input.monthlyDues, 200)) {
            await tx.insert(monthlyDues).values(
              batch.map((d) => ({
                id: d.id,
                month: d.month,
                studentId: d.studentId,
                amount: d.amount,
                status: d.status,
                paidWeeks: Array.isArray(d.paidWeeks) ? d.paidWeeks : [],
                paidAt: d.paidAt ?? null,
                lastRemindedAt: d.lastRemindedAt ?? null,
                reminderCount: d.reminderCount ?? 0,
                note: d.note ?? null,
              }))
            );
          }

          for (const batch of chunkArray(input.attendanceRecords, 200)) {
            await tx.insert(attendanceRecords).values(
              batch.map((r) => ({
                id: r.id,
                date: r.date,
                studentId: r.studentId,
                status: r.status,
                reason: r.reason ?? null,
                proofUrl: r.proofUrl ?? null,
                proofFileName: r.proofFileName ?? null,
                proofMimeType: r.proofMimeType ?? null,
                recordedAt: r.recordedAt,
              }))
            );
          }

          if (input.detailBulan && typeof input.detailBulan === 'object') {
            const nowIso = new Date().toISOString();
            const entries = Object.entries(input.detailBulan).filter(([k]) => Boolean(k));
            for (const batch of chunkArray(entries, 100)) {
              await tx.insert(detailBulan).values(
                batch.map(([monthKey, detailObj]) => ({
                  month: monthKey,
                  detailsJson: JSON.stringify(detailObj ?? {}),
                  updatedAt: nowIso,
                }))
              );
            }
          }
        }),
      2,
      500
    );
  } catch (error) {
    markPostgresUnavailable(error);
    if (!isPostgresActive()) {
      restoreLocal();
      return;
    }
    throw error;
  }
}

function sqlEscapeLiteral(val: unknown): string {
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

function formatSqlInsertBatches(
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
      .map((row) => `(${row.map((v) => sqlEscapeLiteral(v)).join(', ')})`)
      .join(',\n  ');
    statements.push(`INSERT INTO \`${table}\` (${colList}) VALUES\n  ${valuesSql};`);
  }
  return statements;
}

export function generateLiveMysqlSqlDump(
  snapshot: ClassDatabase & { detailBulan?: Record<string, unknown> }
): string {
  const lines: string[] = [];
  const s = snapshot.settings;
  const studentHashes = snapshot.auth?.studentPasswordHashes || {};
  const nowIso = new Date().toISOString();

  lines.push('-- ============================================================');
  lines.push(`-- RuangKelas — Backup MySQL Dump (${s.className} - ${s.schoolName})`);
  lines.push(`-- Generated: ${nowIso}`);
  lines.push('-- ============================================================');
  lines.push('');
  lines.push('SET SQL_MODE = "NO_AUTO_VALUE_ON_ZERO";');
  lines.push('SET time_zone = "+00:00";');
  lines.push('SET NAMES utf8mb4;');
  lines.push('SET FOREIGN_KEY_CHECKS = 0;');
  lines.push('');

  for (const tbl of [
    'attendance_records',
    'monthly_dues',
    'memasukan',
    'pengeluaran',
    'detail_bulan',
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

  lines.push(`CREATE TABLE \`detail_bulan\` (
  \`month\` VARCHAR(16) NOT NULL PRIMARY KEY,
  \`details_json\` LONGTEXT NOT NULL,
  \`updated_at\` VARCHAR(64) NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;`);
  lines.push('');

  for (const tbl of ['hapus_pemasukan', 'hapus_pengeluaran', 'hapus_siswa', 'hapus_user'] as const) {
    lines.push(`CREATE TABLE IF NOT EXISTS \`${tbl}\` (
  \`id\` VARCHAR(80) NOT NULL PRIMARY KEY,
  \`payload_json\` LONGTEXT NOT NULL,
  \`deleted_at\` VARCHAR(64) NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;`);
    lines.push('');
  }

  lines.push(`CREATE TABLE IF NOT EXISTS \`auth_sessions\` (
  \`id\` INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  \`action\` VARCHAR(32) NOT NULL,
  \`user_json\` LONGTEXT NOT NULL,
  \`logged_at\` VARCHAR(64) NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;`);
  lines.push('');

  lines.push(
    ...formatSqlInsertBatches(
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
          s.homeroomAvatarUrl ?? null,
          s.treasurerName,
          s.monthlyDueAmount,
          s.dueDayOfMonth,
          s.reminderTemplate,
          snapshot.auth?.adminPasswordHash ?? null,
          s.schoolLogoUrl ?? null,
          s.websiteIconUrl ?? null,
        ],
      ]
    )
  );
  lines.push('');

  lines.push(
    ...formatSqlInsertBatches(
      'students',
      [
        'id',
        'absen_no',
        'nis',
        'name',
        'gender',
        'phone',
        'parent_phone',
        'role',
        'avatar_url',
        'password_hash',
      ],
      snapshot.students.map((st) => [
        st.id,
        st.absenNo,
        st.nis,
        st.name,
        st.gender,
        st.phone || '',
        st.parentPhone || '',
        st.role ?? null,
        st.avatarUrl ?? null,
        studentHashes[st.id] ?? null,
      ])
    )
  );
  lines.push('');

  lines.push(
    ...formatSqlInsertBatches(
      'memasukan',
      [
        'id',
        'date',
        'type',
        'category',
        'description',
        'amount',
        'student_id',
        'due_month',
        'due_week',
        'recorded_by',
        'created_at',
      ],
      snapshot.cashTransactions
        .filter((t) => t.type === 'masuk')
        .map((tx) => [
          tx.id,
          tx.date,
          'masuk',
          tx.category,
          tx.description,
          tx.amount,
          tx.studentId ?? null,
          tx.dueMonth ?? null,
          tx.dueWeek ?? null,
          tx.recordedBy,
          tx.createdAt,
        ])
    )
  );
  lines.push('');

  lines.push(
    ...formatSqlInsertBatches(
      'pengeluaran',
      [
        'id',
        'date',
        'type',
        'category',
        'description',
        'amount',
        'student_id',
        'due_month',
        'due_week',
        'recorded_by',
        'created_at',
      ],
      snapshot.cashTransactions
        .filter((t) => t.type === 'keluar')
        .map((tx) => [
          tx.id,
          tx.date,
          'keluar',
          tx.category,
          tx.description,
          tx.amount,
          tx.studentId ?? null,
          tx.dueMonth ?? null,
          tx.dueWeek ?? null,
          tx.recordedBy,
          tx.createdAt,
        ])
    )
  );
  lines.push('');

  lines.push(
    ...formatSqlInsertBatches(
      'monthly_dues',
      [
        'id',
        'month',
        'student_id',
        'amount',
        'status',
        'paid_weeks',
        'paid_at',
        'last_reminded_at',
        'reminder_count',
        'note',
      ],
      snapshot.monthlyDues.map((d) => [
        d.id,
        d.month,
        d.studentId,
        d.amount,
        d.status,
        JSON.stringify(Array.isArray(d.paidWeeks) ? d.paidWeeks : []),
        d.paidAt ?? null,
        d.lastRemindedAt ?? null,
        d.reminderCount ?? 0,
        d.note ?? null,
      ])
    )
  );
  lines.push('');

  lines.push(
    ...formatSqlInsertBatches(
      'attendance_records',
      [
        'id',
        'date',
        'student_id',
        'status',
        'reason',
        'proof_url',
        'proof_file_name',
        'proof_mime_type',
        'recorded_at',
      ],
      snapshot.attendanceRecords.map((r) => [
        r.id,
        r.date,
        r.studentId,
        r.status,
        r.reason ?? null,
        r.proofUrl ?? null,
        r.proofFileName ?? null,
        r.proofMimeType ?? null,
        r.recordedAt,
      ])
    )
  );
  lines.push('');

  if (snapshot.detailBulan && typeof snapshot.detailBulan === 'object') {
    const detailRows = Object.entries(snapshot.detailBulan).map(([monthKey, obj]) => [
      monthKey,
      JSON.stringify(obj ?? {}),
      nowIso,
    ]);
    lines.push(...formatSqlInsertBatches('detail_bulan', ['month', 'details_json', 'updated_at'], detailRows));
    if (detailRows.length > 0) lines.push('');
  }

  lines.push('SET FOREIGN_KEY_CHECKS = 1;');
  lines.push('');
  return lines.join('\n');
}

