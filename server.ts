import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import http from 'http';
import path from 'path';
import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import { appConfig } from './src/config/app.ts';
import { databaseConfig } from './src/config/database.ts';
import {
  checkMysqlHealth,
  checkPostgresHealth,
  getActiveDatabaseDriver,
  getLastMysqlError,
  getLastPostgresError,
  hasMysqlConfig,
  hasPostgresConfig,
} from './src/db/index.ts';
import {
  bulkMarkPresentInDb,
  createStudentInDb,
  deleteAllAttendanceInDb,
  deleteAllCashTransactionsInDb,
  deleteAttendanceById,
  deleteCashTransactionById,
  deleteStudentById,
  ensureDatabaseSeeded,
  ensureMonthDuesExistInDb,
  exportFullDatabaseSnapshot,
  findStudentById,
  findStudentRowByNis,
  generateLiveMysqlSqlDump,
  getBootstrapData,
  getDetailBulanFromDb,
  getSettingsRow,
  insertCashTransaction,
  recordAuthSessionInDb,
  restoreFullDatabaseInDb,
  saveAttendanceInDb,
  sendDueRemindersInDb,
  setAdminPasswordHash,
  setStudentPasswordHash,
  toggleDueStatusInDb,
  toggleDueWeekInDb,
  updateClassSettingsRecord,
  updateStudentInDb,
} from './src/db/repository.ts';
import {
  getRequestUser,
  requireAdmin,
  requireAuth,
  signSessionToken,
  type AuthRequest,
} from './src/middleware/auth.ts';
import { getMonthWeeksShared } from './src/shared/duesCalculator.ts';
import type {
  AttendanceRecord,
  AttendanceStatus,
  AuthUser,
  BackupPayload,
  BackupSnapshotMeta,
  BackupSummary,
  BackupUploadItem,
  CashTransaction,
  CashType,
  ClassSettings,
  DueStatus,
  MonthlyDueRecord,
  Student,
} from './src/shared/types.ts';

const PORT = appConfig.port;
const UPLOAD_DIR = appConfig.uploadDir;
const BACKUP_DIR = path.resolve(appConfig.dataDir, 'backups');

try {
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
} catch (err) {
  console.warn('Upload directory could not be initialized:', err);
}

try {
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
} catch (err) {
  console.warn('Backup directory could not be initialized:', err);
}

const ALLOWED_MIME_EXTENSIONS: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/svg+xml': 'svg',
  'image/x-icon': 'ico',
  'image/vnd.microsoft.icon': 'ico',
  'application/pdf': 'pdf',
};

const EXTENSION_TO_MIME: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
  svg: 'image/svg+xml',
  ico: 'image/x-icon',
  pdf: 'application/pdf',
};

function verifyMagicBytes(buffer: Buffer, mimeType: string): boolean {
  if (buffer.length < 4) return false;
  if (mimeType === 'image/jpeg') {
    return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  }
  if (mimeType === 'image/png') {
    return (
      buffer[0] === 0x89 &&
      buffer[1] === 0x50 &&
      buffer[2] === 0x4e &&
      buffer[3] === 0x47
    );
  }
  if (mimeType === 'image/webp') {
    return (
      buffer.length >= 12 &&
      buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buffer.subarray(8, 12).toString('ascii') === 'WEBP'
    );
  }
  if (mimeType === 'image/gif') {
    const header = buffer.subarray(0, 6).toString('ascii');
    return header === 'GIF87a' || header === 'GIF89a';
  }
  if (mimeType === 'image/x-icon' || mimeType === 'image/vnd.microsoft.icon') {
    return buffer[0] === 0x00 && buffer[1] === 0x00 && buffer[2] === 0x01 && buffer[3] === 0x00;
  }
  if (mimeType === 'image/svg+xml') {
    const textSnippet = buffer.subarray(0, 256).toString('utf-8').trim().toLowerCase();
    return textSnippet.includes('<svg') || textSnippet.startsWith('<?xml');
  }
  if (mimeType === 'application/pdf') {
    return buffer.subarray(0, 5).toString('ascii') === '%PDF-';
  }
  return false;
}

function isValidDateString(value: unknown): value is string {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);
}

function isValidMonthString(value: unknown): value is string {
  return typeof value === 'string' && /^\d{4}-\d{2}$/.test(value);
}

function isSafeProofUrl(url: unknown): url is string {
  if (typeof url !== 'string' || url.trim().length === 0) return false;
  const trimmed = url.trim();
  return (
    trimmed.startsWith('/api/uploads/') ||
    trimmed.startsWith('/src/assets/images/') ||
    trimmed.startsWith('data:image/') ||
    /^https?:\/\//i.test(trimmed)
  );
}

function getMonthWeekCount(month: string): number {
  if (!/^\d{4}-\d{2}$/.test(month)) return 4;
  const [y, m] = month.split('-').map(Number);
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return Math.ceil(daysInMonth / 7);
}

function getEnvAdminPasscode(): string {
  return appConfig.adminPasscode;
}

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const iterations = 100000;
  const derived = crypto.pbkdf2Sync(password, salt, iterations, 32, 'sha256').toString('hex');
  return `pbkdf2_sha256$${iterations}$${salt}$${derived}`;
}

function verifyPassword(password: string, storedHash: string): boolean {
  if (!storedHash) return false;
  if (/^\$2[aby]\$\d{2}\$/.test(storedHash)) {
    try {
      const normalizedHash = storedHash.startsWith('$2y$')
        ? `$2b$${storedHash.slice(4)}`
        : storedHash;
      return bcrypt.compareSync(password, normalizedHash);
    } catch {
      return false;
    }
  }
  if (storedHash.startsWith('pbkdf2_sha256$')) {
    const parts = storedHash.split('$');
    if (parts.length !== 4) return false;
    const iterations = Number(parts[1]);
    const salt = parts[2];
    const expectedHex = parts[3];
    if (!Number.isFinite(iterations) || iterations <= 0 || !salt || !expectedHex) return false;
    try {
      const expected = Buffer.from(expectedHex, 'hex');
      const derived = crypto.pbkdf2Sync(password, salt, iterations, expected.length, 'sha256');
      if (derived.length !== expected.length) return false;
      return crypto.timingSafeEqual(derived, expected);
    } catch {
      return false;
    }
  }
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  try {
    const derived = crypto.scryptSync(password, salt, 64);
    const expected = Buffer.from(expectedHex, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

function verifyPlaintextPasscode(input: string, expected: string): boolean {
  const a = crypto.createHash('sha256').update(input).digest();
  const b = crypto.createHash('sha256').update(expected).digest();
  return crypto.timingSafeEqual(a, b);
}

function sanitizeDbErrorMessage(raw: string): string {
  return raw.replace(/(postgres(?:ql)?|mysql):\/\/[^@\s]+@/gi, '$1://***@').trim();
}

function sendDbAwareError(
  res: express.Response,
  fallbackMessage: string,
  error?: unknown
): void {
  const dbHint = getLastMysqlError() || getLastPostgresError();
  if (dbHint) {
    res.status(500).json({
      error: `${fallbackMessage} (${sanitizeDbErrorMessage(dbHint)})`,
    });
    return;
  }
  if (error instanceof Error && error.message && databaseConfig.strict) {
    res.status(500).json({
      error: `${fallbackMessage} (${sanitizeDbErrorMessage(error.message)})`,
    });
    return;
  }
  res.status(500).json({ error: fallbackMessage });
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '25mb' }));
  app.use(express.urlencoded({ extended: true, limit: '25mb' }));

  app.use('/api', (req, res, next) => {
    if (!req.body || typeof req.body !== 'object') {
      req.body = {};
    }
    const origin = req.headers.origin;
    const forwardedHost = (req.headers['x-forwarded-host'] || req.headers.host || '').toString().split(',')[0].trim();
    if (typeof origin === 'string' && origin.length > 0) {
      let originAllowed = appConfig.allowedOrigins.includes(origin);
      if (!originAllowed && forwardedHost) {
        try {
          const originUrl = new URL(origin);
          const originHost = originUrl.host.toLowerCase();
          const originHostname = originUrl.hostname.toLowerCase();
          const reqHost = forwardedHost.toLowerCase();
          const reqHostname = reqHost.replace(/:\d+$/, '');
          const bareOrigin = originHostname.replace(/^www\./, '');
          const bareReq = reqHostname.replace(/^www\./, '');
          if (
            originHost === reqHost ||
            bareOrigin === bareReq ||
            (appConfig.mode === 'localhost' &&
              ['localhost', '127.0.0.1', '::1'].includes(originHostname))
          ) {
            originAllowed = true;
          }
        } catch {
          // Ignore invalid Origin header
        }
      }
      if (originAllowed) {
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Vary', 'Origin');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Auth-Token');
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, OPTIONS');
      }
    }
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  app.get('/api/health', async (req, res) => {
    const checkDb = req.query.check === 'db';
    if (!checkDb) {
      res.json({
        ok: true,
        mode: appConfig.mode,
        dbDriver: getActiveDatabaseDriver(),
        mysqlConfigured: hasMysqlConfig,
        postgresConfigured: hasPostgresConfig,
      });
      return;
    }

    if (!hasMysqlConfig && !hasPostgresConfig) {
      res.json({
        ok: true,
        mode: appConfig.mode,
        dbDriver: getActiveDatabaseDriver(),
        mysqlConfigured: false,
        mysqlConnected: false,
        postgresConfigured: false,
        postgresConnected: false,
        standalone: true,
      });
      return;
    }

    try {
      await ensureDatabaseSeeded();
    } catch {
      // Error details recorded in health checks
    }

    const [mysqlStatus, pgStatus] = await Promise.all([
      checkMysqlHealth(),
      checkPostgresHealth(),
    ]);
    const activeDriver = getActiveDatabaseDriver();
    const ok =
      activeDriver === 'local-json' ||
      (activeDriver === 'mysql' && mysqlStatus.connected) ||
      (activeDriver === 'postgres-url' && pgStatus.connected);
    const dbError =
      mysqlStatus.error ??
      pgStatus.error ??
      getLastMysqlError() ??
      getLastPostgresError();

    res.status(ok ? 200 : 503).json({
      ok,
      mode: appConfig.mode,
      dbDriver: activeDriver,
      mysqlConfigured: hasMysqlConfig,
      mysqlConnected: mysqlStatus.connected,
      postgresConfigured: hasPostgresConfig,
      postgresConnected: pgStatus.connected,
      standalone: activeDriver === 'local-json',
      ...(dbError ? { dbError } : {}),
    });
  });

  // Public auth status (no student PII or financial data exposed)
  app.get('/api/auth/status', async (_req, res) => {
    try {
      const settingsRow = await getSettingsRow();
      const hasSavedAdminHash = Boolean(settingsRow.adminPasswordHash);
      const envAdminActive = !hasSavedAdminHash && getEnvAdminPasscode().length > 0;
      const adminConfigured = hasSavedAdminHash || envAdminActive;
      res.json({
        adminConfigured,
        envAdminActive,
        className: settingsRow.className,
        schoolName: settingsRow.schoolName,
        academicYear: settingsRow.academicYear,
      });
    } catch (error) {
      console.error('Auth status failed:', error);
      const dbHint = getLastMysqlError() || getLastPostgresError();
      res.status(500).json({
        error: dbHint
          ? `Gagal terhubung ke database: ${sanitizeDbErrorMessage(dbHint)}`
          : 'Gagal memuat status autentikasi.',
      });
    }
  });

  // First-run admin password setup (locked automatically once claimed or when ADMIN_PASSCODE env is set)
  app.post('/api/auth/admin-setup', async (req, res) => {
    try {
      const settingsRow = await getSettingsRow();
      if (getEnvAdminPasscode().length > 0 || settingsRow.adminPasswordHash) {
        res.status(403).json({ error: 'Kata sandi admin sudah dikonfigurasi.' });
        return;
      }

      const { password } = req.body as { password?: unknown };
      if (typeof password !== 'string' || password.length < 4 || password.length > 128) {
        res.status(400).json({ error: 'Kata sandi admin harus 4 hingga 128 karakter.' });
        return;
      }

      await setAdminPasswordHash(hashPassword(password));

      const user: AuthUser = {
        role: 'admin',
        displayName: settingsRow.homeroomTeacher,
      };
      void recordAuthSessionInDb('admin-setup', user as unknown as Record<string, unknown>);
      res.status(201).json({ token: signSessionToken(user), user });
    } catch (error) {
      console.error('Admin setup failed:', error);
      sendDbAwareError(res, 'Gagal menyimpan kata sandi admin.', error);
    }
  });

  // First-time student password setup by NIS (locked once student sets their password)
  app.post('/api/auth/student-setup', async (req, res) => {
    try {
      const { nis, password } = req.body as { nis?: unknown; password?: unknown };
      if (typeof nis !== 'string' || nis.trim().length === 0) {
        res.status(400).json({ error: 'NIS siswa wajib diisi.' });
        return;
      }
      if (typeof password !== 'string' || password.length < 4 || password.length > 128) {
        res.status(400).json({ error: 'Kata sandi siswa harus 4 hingga 128 karakter.' });
        return;
      }

      const student = await findStudentRowByNis(nis);
      if (!student) {
        res.status(404).json({ error: 'NIS tidak terdaftar di kelas ini.' });
        return;
      }

      if (student.passwordHash) {
        res.status(409).json({
          error: 'Akun siswa ini sudah aktif. Silakan masuk menggunakan kata sandi Anda.',
        });
        return;
      }

      await setStudentPasswordHash(student.id, hashPassword(password));

      const user: AuthUser = {
        role: 'siswa',
        displayName: student.name,
        studentId: student.id,
        nis: student.nis,
        absenNo: student.absenNo,
      };
      void recordAuthSessionInDb('student-setup', user as unknown as Record<string, unknown>);
      res.status(201).json({ token: signSessionToken(user), user });
    } catch (error) {
      console.error('Student setup failed:', error);
      sendDbAwareError(res, 'Gagal mengaktifkan akun siswa.', error);
    }
  });

  // Unified login route for Admin and Siswa
  app.post('/api/auth/login', async (req, res) => {
    try {
      const { role, nis, password } = req.body as {
        role?: unknown;
        nis?: unknown;
        password?: unknown;
      };

      if (role !== 'admin' && role !== 'siswa') {
        res.status(400).json({ error: 'Pilih peran login Admin atau Siswa.' });
        return;
      }
      if (typeof password !== 'string' || password.length === 0) {
        res.status(400).json({ error: 'Kata sandi wajib diisi.' });
        return;
      }

      if (role === 'admin') {
        const settingsRow = await getSettingsRow();
        const envPass = getEnvAdminPasscode();
        const storedHash = settingsRow.adminPasswordHash;

        let passwordValid = false;
        if (storedHash && verifyPassword(password, storedHash)) {
          passwordValid = true;
        } else if (envPass.length > 0 && verifyPlaintextPasscode(password, envPass)) {
          passwordValid = true;
        }

        if (!storedHash && envPass.length === 0) {
          res.status(409).json({
            code: 'ADMIN_SETUP_REQUIRED',
            error: 'Kata sandi admin belum diatur. Silakan buat kata sandi terlebih dahulu.',
          });
          return;
        }

        if (!passwordValid) {
          res.status(401).json({ error: 'Kata sandi admin salah.' });
          return;
        }

        const user: AuthUser = {
          role: 'admin',
          displayName: settingsRow.homeroomTeacher,
        };
        void recordAuthSessionInDb('login', user as unknown as Record<string, unknown>);
        res.json({ token: signSessionToken(user), user });
        return;
      }

      // Siswa login
      if (typeof nis !== 'string' || nis.trim().length === 0) {
        res.status(400).json({ error: 'NIS siswa wajib diisi.' });
        return;
      }
      const student = await findStudentRowByNis(nis);
      if (!student) {
        res.status(401).json({ error: 'NIS tidak terdaftar di daftar siswa kelas ini.' });
        return;
      }

      const studentHash = student.passwordHash;
      if (!studentHash) {
        res.status(409).json({
          code: 'STUDENT_SETUP_REQUIRED',
          studentName: student.name,
          error:
            'Akun siswa ini belum memiliki kata sandi. Silakan aktivasi akun terlebih dahulu.',
        });
        return;
      }

      if (!verifyPassword(password, studentHash)) {
        res.status(401).json({ error: 'Kata sandi siswa salah.' });
        return;
      }

      const user: AuthUser = {
        role: 'siswa',
        displayName: student.name,
        studentId: student.id,
        nis: student.nis,
        absenNo: student.absenNo,
      };
      void recordAuthSessionInDb('login', user as unknown as Record<string, unknown>);
      res.json({ token: signSessionToken(user), user });
    } catch (error) {
      console.error('Login failed:', error);
      const dbHint = getLastMysqlError() || getLastPostgresError();
      res.status(500).json({
        error: dbHint
          ? `Gagal terhubung ke database: ${sanitizeDbErrorMessage(dbHint)}`
          : 'Gagal memproses login.',
      });
    }
  });

  app.get('/api/auth/me', requireAuth, (req: AuthRequest, res) => {
    res.json({ user: getRequestUser(req) });
  });

  app.post('/api/auth/change-admin-password', requireAdmin, async (req, res) => {
    try {
      const { currentPassword, newPassword } = req.body as {
        currentPassword?: unknown;
        newPassword?: unknown;
      };

      if (typeof currentPassword !== 'string' || currentPassword.length === 0) {
        res.status(400).json({ error: 'Kata sandi saat ini wajib diisi.' });
        return;
      }
      if (
        typeof newPassword !== 'string' ||
        newPassword.length < 4 ||
        newPassword.length > 128
      ) {
        res.status(400).json({
          error: 'Kata sandi baru harus terdiri dari 4 hingga 128 karakter.',
        });
        return;
      }

      const settingsRow = await getSettingsRow();
      const envPass = getEnvAdminPasscode();
      const storedHash = settingsRow.adminPasswordHash;
      const validCurrent =
        (storedHash ? verifyPassword(currentPassword, storedHash) : false) ||
        (envPass.length > 0 ? verifyPlaintextPasscode(currentPassword, envPass) : false);

      if (!validCurrent) {
        res.status(401).json({ error: 'Kata sandi saat ini salah.' });
        return;
      }

      await setAdminPasswordHash(hashPassword(newPassword));
      res.json({ updated: true });
    } catch (error) {
      console.error('Change admin password failed:', error);
      sendDbAwareError(res, 'Gagal memperbarui kata sandi admin.', error);
    }
  });

  app.post('/api/admin/activate-student', requireAdmin, async (req, res) => {
    try {
      const { studentId, password } = req.body as {
        studentId?: unknown;
        password?: unknown;
      };

      if (typeof studentId !== 'string' || studentId.trim().length === 0) {
        res.status(400).json({ error: 'ID siswa wajib dipilih.' });
        return;
      }
      if (
        typeof password !== 'string' ||
        password.length < 4 ||
        password.length > 128
      ) {
        res.status(400).json({
          error: 'Kata sandi siswa harus terdiri dari 4 hingga 128 karakter.',
        });
        return;
      }

      const student = await findStudentById(studentId.trim());
      if (!student) {
        res.status(404).json({ error: 'Siswa tidak ditemukan.' });
        return;
      }

      await setStudentPasswordHash(student.id, hashPassword(password));
      res.json({ updated: true, studentName: student.name });
    } catch (error) {
      console.error('Admin activate student failed:', error);
      sendDbAwareError(res, 'Gagal mengaktifkan akun siswa.', error);
    }
  });

  app.get('/api/bootstrap', requireAuth, async (_req, res) => {
    try {
      const data = await getBootstrapData();
      res.json({
        settings: data.settings,
        students: data.students,
        cashTransactions: data.cashTransactions,
        monthlyDues: data.monthlyDues,
        attendanceRecords: data.attendanceRecords,
      });
    } catch (error) {
      console.error('Bootstrap failed:', error);
      sendDbAwareError(res, 'Gagal memuat data kelas.', error);
    }
  });

  app.get('/api/analitik', requireAuth, async (_req, res) => {
    try {
      const data = await getBootstrapData();
      let totalMasuk = 0;
      let totalKeluar = 0;
      for (const tx of data.cashTransactions) {
        if (tx.type === 'masuk') totalMasuk += tx.amount;
        else if (tx.type === 'keluar') totalKeluar += tx.amount;
      }
      res.json({
        totalSiswa: data.students.length,
        totalPemasukan: totalMasuk,
        totalPengeluaran: totalKeluar,
        saldoKas: totalMasuk - totalKeluar,
        tagihanLunas: data.monthlyDues.filter(d => d.status === 'lunas').length,
        tagihanBelumLunas: data.monthlyDues.filter(d => d.status !== 'lunas').length,
        totalAbsensi: data.attendanceRecords.length,
        generatedAt: new Date().toISOString(),
      });
    } catch (error) {
      console.error('Analytics failed:', error);
      sendDbAwareError(res, 'Gagal memuat analitik.', error);
    }
  });

  app.get('/api/kas-kelas', requireAuth, async (_req, res) => {
    try {
      const data = await getBootstrapData();
      const memasukan = data.cashTransactions.filter(t => t.type === 'masuk');
      const pengeluaran = data.cashTransactions.filter(t => t.type === 'keluar');
      res.json({
        memasukan,
        pengeluaran,
        combined: data.cashTransactions,
      });
    } catch (error) {
      console.error('Kas kelas failed:', error);
      sendDbAwareError(res, 'Gagal memuat kas kelas.', error);
    }
  });

  app.get('/api/tagihan', requireAuth, async (_req, res) => {
    try {
      const [data, detailBulan] = await Promise.all([
        getBootstrapData(),
        getDetailBulanFromDb(),
      ]);
      res.json({
        monthlyDues: data.monthlyDues,
        detailBulan,
      });
    } catch (error) {
      console.error('Tagihan failed:', error);
      sendDbAwareError(res, 'Gagal memuat tagihan.', error);
    }
  });

  app.get('/api/absensi', requireAuth, async (_req, res) => {
    try {
      const data = await getBootstrapData();
      res.json({
        attendanceRecords: data.attendanceRecords,
      });
    } catch (error) {
      console.error('Absensi failed:', error);
      sendDbAwareError(res, 'Gagal memuat absensi.', error);
    }
  });

  app.get('/api/kelas-siswa', requireAuth, async (_req, res) => {
    try {
      const data = await getBootstrapData();
      const settingsRow = await getSettingsRow();
      res.json({
        settings: data.settings,
        admin: {
          displayName: data.settings.homeroomTeacher,
          treasurerName: data.settings.treasurerName,
          adminPasswordConfigured: Boolean(settingsRow.adminPasswordHash),
        },
        students: data.students,
      });
    } catch (error) {
      console.error('Kelas siswa failed:', error);
      sendDbAwareError(res, 'Gagal memuat data kelas dan siswa.', error);
    }
  });

  app.patch('/api/settings', requireAdmin, async (req, res) => {
    try {
      const current = await getSettingsRow();
      const body = req.body as Partial<ClassSettings>;
      const updated: ClassSettings = {
        className: current.className,
        schoolName: current.schoolName,
        academicYear: current.academicYear,
        homeroomTeacher: current.homeroomTeacher,
        homeroomAvatarUrl: current.homeroomAvatarUrl ?? undefined,
        treasurerName: current.treasurerName,
        monthlyDueAmount: current.monthlyDueAmount,
        dueDayOfMonth: current.dueDayOfMonth,
        reminderTemplate: current.reminderTemplate,
        schoolLogoUrl: current.schoolLogoUrl ?? undefined,
        websiteIconUrl: current.websiteIconUrl ?? undefined,
      };

      if (
        typeof body.monthlyDueAmount === 'number' &&
        Number.isFinite(body.monthlyDueAmount) &&
        body.monthlyDueAmount >= 1000
      ) {
        updated.monthlyDueAmount = Math.round(body.monthlyDueAmount);
      }
      if (
        typeof body.dueDayOfMonth === 'number' &&
        Number.isInteger(body.dueDayOfMonth) &&
        body.dueDayOfMonth >= 1 &&
        body.dueDayOfMonth <= 28
      ) {
        updated.dueDayOfMonth = body.dueDayOfMonth;
      }
      if (typeof body.reminderTemplate === 'string' && body.reminderTemplate.trim().length > 0) {
        updated.reminderTemplate = body.reminderTemplate.trim().slice(0, 600);
      }
      if (typeof body.className === 'string' && body.className.trim().length > 0) {
        updated.className = body.className.trim().slice(0, 40);
      }
      if (typeof body.schoolName === 'string' && body.schoolName.trim().length > 0) {
        updated.schoolName = body.schoolName.trim().slice(0, 80);
      }
      if (typeof body.academicYear === 'string' && body.academicYear.trim().length > 0) {
        updated.academicYear = body.academicYear.trim().slice(0, 20);
      }
      if (typeof body.homeroomTeacher === 'string' && body.homeroomTeacher.trim().length > 0) {
        updated.homeroomTeacher = body.homeroomTeacher.trim().slice(0, 80);
      }
      if (typeof body.treasurerName === 'string' && body.treasurerName.trim().length > 0) {
        updated.treasurerName = body.treasurerName.trim().slice(0, 80);
      }
      if (body.homeroomAvatarUrl === '') {
        updated.homeroomAvatarUrl = undefined;
      } else if (isSafeProofUrl(body.homeroomAvatarUrl)) {
        updated.homeroomAvatarUrl = body.homeroomAvatarUrl;
      }
      if (body.schoolLogoUrl === '') {
        updated.schoolLogoUrl = undefined;
      } else if (isSafeProofUrl(body.schoolLogoUrl)) {
        updated.schoolLogoUrl = body.schoolLogoUrl;
      }
      if (body.websiteIconUrl === '') {
        updated.websiteIconUrl = undefined;
      } else if (isSafeProofUrl(body.websiteIconUrl)) {
        updated.websiteIconUrl = body.websiteIconUrl;
      }

      const saved = await updateClassSettingsRecord(updated);
      res.json(saved);
    } catch (error) {
      console.error('Update settings failed:', error);
      sendDbAwareError(res, 'Gagal menyimpan pengaturan kelas.', error);
    }
  });

  // Upload supporting proof document (image or PDF)
  app.post('/api/uploads', requireAuth, (req, res) => {
    try {
      const { fileName, mimeType, dataBase64 } = req.body as {
        fileName?: unknown;
        mimeType?: unknown;
        dataBase64?: unknown;
      };

      if (typeof mimeType !== 'string' || !(mimeType in ALLOWED_MIME_EXTENSIONS)) {
        res.status(400).json({
          error: 'Format file tidak didukung. Gunakan JPG, PNG, WebP, GIF, SVG, ICO, atau PDF.',
        });
        return;
      }

      if (typeof dataBase64 !== 'string' || dataBase64.length === 0) {
        res.status(400).json({ error: 'Data file kosong.' });
        return;
      }

      const cleanBase64 = dataBase64.includes(',') ? dataBase64.split(',')[1] : dataBase64;
      const buffer = Buffer.from(cleanBase64, 'base64');

      if (buffer.length === 0 || buffer.length > 10 * 1024 * 1024) {
        res.status(400).json({ error: 'Ukuran file maksimal 10 MB.' });
        return;
      }

      if (!verifyMagicBytes(buffer, mimeType)) {
        res.status(400).json({
          error: 'Isi file tidak cocok dengan tipe dokumen yang dipilih.',
        });
        return;
      }

      const ext = ALLOWED_MIME_EXTENSIONS[mimeType];
      const storedName = `${crypto.randomUUID()}.${ext}`;
      const targetPath = path.resolve(UPLOAD_DIR, storedName);

      if (!targetPath.startsWith(UPLOAD_DIR + path.sep)) {
        res.status(400).json({ error: 'Nama file tidak valid.' });
        return;
      }

      fs.writeFileSync(targetPath, buffer);
      const safeDisplayName =
        typeof fileName === 'string' && fileName.trim().length > 0
          ? path.basename(fileName.trim()).slice(0, 120)
          : storedName;

      res.status(201).json({
        url: `/api/uploads/${storedName}`,
        fileName: safeDisplayName,
        mimeType,
      });
    } catch (error) {
      console.error('Upload document failed:', error);
      res.status(500).json({ error: 'Gagal mengunggah dokumen/file.' });
    }
  });

  app.get('/api/uploads/:storedName', (req, res) => {
    try {
      const rawName = req.params.storedName;
      if (!/^[a-f0-9-]+\.(jpg|jpeg|png|webp|gif|svg|ico|pdf)$/i.test(rawName)) {
        res.status(404).json({ error: 'Dokumen tidak ditemukan.' });
        return;
      }

      const resolvedPath = path.resolve(UPLOAD_DIR, rawName);
      if (!resolvedPath.startsWith(UPLOAD_DIR + path.sep) || !fs.existsSync(resolvedPath)) {
        res.status(404).json({ error: 'Dokumen tidak ditemukan.' });
        return;
      }

      const ext = path.extname(rawName).slice(1).toLowerCase();
      const contentType = EXTENSION_TO_MIME[ext] || 'application/octet-stream';
      res.setHeader('Content-Type', contentType);
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Content-Disposition', `inline; filename="${rawName}"`);
      res.sendFile(resolvedPath);
    } catch (error) {
      console.error('Serve upload failed:', error);
      res.status(500).json({ error: 'Gagal membuka dokumen.' });
    }
  });

  // Cash ledger endpoints
  app.post('/api/cash-transactions', requireAuth, async (req, res) => {
    try {
      const {
        date,
        type,
        category,
        description,
        amount,
        studentId,
        dueMonth,
        dueWeek,
        recordedBy,
      } = req.body as {
        date?: unknown;
        type?: unknown;
        category?: unknown;
        description?: unknown;
        amount?: unknown;
        studentId?: unknown;
        dueMonth?: unknown;
        dueWeek?: unknown;
        recordedBy?: unknown;
      };

      if (!isValidDateString(date)) {
        res.status(400).json({ error: 'Format tanggal tidak valid (YYYY-MM-DD).' });
        return;
      }
      if (type !== 'masuk' && type !== 'keluar') {
        res.status(400).json({ error: 'Tipe transaksi harus masuk atau keluar.' });
        return;
      }
      if (typeof category !== 'string' || category.trim().length === 0) {
        res.status(400).json({ error: 'Kategori wajib diisi.' });
        return;
      }
      if (typeof description !== 'string' || description.trim().length === 0) {
        res.status(400).json({ error: 'Keterangan transaksi wajib diisi.' });
        return;
      }
      const numericAmount = Number(amount);
      if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
        res.status(400).json({ error: 'Nominal harus lebih besar dari Rp 0.' });
        return;
      }

      const settingsRow = await getSettingsRow();
      const resolvedDueMonth = isValidMonthString(dueMonth)
        ? dueMonth
        : typeof studentId === 'string' && studentId.length > 0 && type === 'masuk'
        ? date.slice(0, 7)
        : undefined;
      const resolvedDueWeek =
        typeof dueWeek === 'number' && Number.isInteger(dueWeek) && dueWeek >= 1 && dueWeek <= 5
          ? dueWeek
          : undefined;

      const newTx: CashTransaction = {
        id: `kas-${crypto.randomUUID().slice(0, 8)}`,
        date,
        type: type as CashType,
        category: category.trim().slice(0, 60),
        description: description.trim().slice(0, 240),
        amount: Math.round(numericAmount),
        studentId: typeof studentId === 'string' && studentId.length > 0 ? studentId : undefined,
        dueMonth: resolvedDueMonth,
        dueWeek: resolvedDueWeek,
        recordedBy:
          typeof recordedBy === 'string' && recordedBy.trim().length > 0
            ? recordedBy.trim().slice(0, 80)
            : settingsRow.treasurerName,
        createdAt: new Date().toISOString(),
      };

      const saved = await insertCashTransaction(newTx);
      res.status(201).json(saved);
    } catch (error) {
      console.error('Create cash transaction failed:', error);
      sendDbAwareError(res, 'Gagal menyimpan transaksi kas kelas.', error);
    }
  });

  app.delete('/api/cash-transactions/:id', requireAdmin, async (req, res) => {
    try {
      const { id } = req.params;
      const deleted = await deleteCashTransactionById(id);
      if (!deleted) {
        res.status(404).json({ error: 'Transaksi tidak ditemukan.' });
        return;
      }
      res.json({ deleted: id });
    } catch (error) {
      console.error('Delete cash transaction failed:', error);
      sendDbAwareError(res, 'Gagal menghapus transaksi kas kelas.', error);
    }
  });

  app.delete('/api/cash-transactions', requireAdmin, async (_req, res) => {
    try {
      const result = await deleteAllCashTransactionsInDb();
      res.json({ deletedAll: true, ...result });
    } catch (error) {
      console.error('Delete all cash transactions failed:', error);
      sendDbAwareError(res, 'Gagal menghapus seluruh data transaksi kas kelas.', error);
    }
  });

  // Monthly dues endpoints
  app.post('/api/monthly-dues/ensure-month', requireAuth, async (req, res) => {
    try {
      const { month } = req.body as { month?: unknown };
      if (!isValidMonthString(month)) {
        res.status(400).json({ error: 'Format bulan harus YYYY-MM.' });
        return;
      }
      const dues = await ensureMonthDuesExistInDb(month);
      res.json(dues);
    } catch (error) {
      console.error('Ensure month dues failed:', error);
      sendDbAwareError(res, 'Gagal menyiapkan daftar tagihan bulanan.', error);
    }
  });

  app.post('/api/monthly-dues/toggle', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = getRequestUser(req);
      const { month, studentId, status, recordToCash, paidAt } = req.body as {
        month?: unknown;
        studentId?: unknown;
        status?: unknown;
        recordToCash?: unknown;
        paidAt?: unknown;
      };

      if (!isValidMonthString(month) || typeof studentId !== 'string') {
        res.status(400).json({ error: 'Data bulan atau siswa tidak valid.' });
        return;
      }
      if (status !== 'lunas' && status !== 'belum_lunas') {
        res.status(400).json({ error: 'Status tagihan tidak valid.' });
        return;
      }
      if (status === 'belum_lunas' && user.role !== 'admin') {
        res.status(403).json({
          error:
            'Akun siswa tidak diperbolehkan menghapus status pembayaran yang sudah tersimpan.',
        });
        return;
      }

      const effectiveDate = isValidDateString(paidAt)
        ? paidAt
        : new Date().toISOString().slice(0, 10);
      const weekCount = getMonthWeekCount(month);

      const result = await toggleDueStatusInDb({
        month,
        studentId,
        status,
        recordToCash: recordToCash === true,
        effectiveDate,
        weekCount,
      });
      res.json(result);
    } catch (error) {
      if (error instanceof Error && error.message === 'STUDENT_NOT_FOUND') {
        res.status(404).json({ error: 'Siswa tidak ditemukan.' });
        return;
      }
      if (error instanceof Error && error.message === 'DUE_NOT_FOUND') {
        res.status(404).json({ error: 'Catatan tagihan tidak ditemukan.' });
        return;
      }
      console.error('Toggle due status failed:', error);
      sendDbAwareError(res, 'Gagal memperbarui status tagihan.', error);
    }
  });

  app.post('/api/monthly-dues/toggle-week', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = getRequestUser(req);
      const { month, studentId, weekNumber, paid, paidAt } = req.body as {
        month?: unknown;
        studentId?: unknown;
        weekNumber?: unknown;
        paid?: unknown;
        paidAt?: unknown;
      };

      if (!isValidMonthString(month) || typeof studentId !== 'string') {
        res.status(400).json({ error: 'Data bulan atau siswa tidak valid.' });
        return;
      }
      const weeks = getMonthWeeksShared(month);
      const weekCount = weeks.length || 4;
      if (
        typeof weekNumber !== 'number' ||
        !Number.isInteger(weekNumber) ||
        weekNumber < 1 ||
        weekNumber > weekCount
      ) {
        res.status(400).json({ error: 'Nomor minggu tidak valid untuk bulan tersebut.' });
        return;
      }
      if (typeof paid !== 'boolean') {
        res.status(400).json({ error: 'Status pembayaran minggu harus boolean.' });
        return;
      }
      if (!paid && user.role !== 'admin') {
        res.status(403).json({
          error: 'Akun siswa tidak dapat menghapus setoran kas yang sudah tersimpan.',
        });
        return;
      }

      const effectiveDate = isValidDateString(paidAt)
        ? paidAt
        : `${month}-${String(Math.min(28, (weekNumber - 1) * 7 + 3)).padStart(2, '0')}`;

      const result = await toggleDueWeekInDb({
        month,
        studentId,
        weekNumber,
        paid,
        effectiveDate,
      });
      res.json(result);
    } catch (error) {
      if (error instanceof Error && error.message === 'STUDENT_NOT_FOUND') {
        res.status(404).json({ error: 'Siswa tidak ditemukan.' });
        return;
      }
      if (error instanceof Error && error.message === 'DUE_NOT_FOUND') {
        res.status(404).json({ error: 'Catatan tagihan tidak ditemukan.' });
        return;
      }
      console.error('Toggle weekly due failed:', error);
      sendDbAwareError(res, 'Gagal memperbarui setoran mingguan.', error);
    }
  });

  app.post('/api/monthly-dues/remind', requireAuth, async (req, res) => {
    try {
      const { month, studentIds } = req.body as {
        month?: unknown;
        studentIds?: unknown;
      };

      if (!isValidMonthString(month)) {
        res.status(400).json({ error: 'Format bulan harus YYYY-MM.' });
        return;
      }

      const targetIds = Array.isArray(studentIds)
        ? studentIds.filter((id): id is string => typeof id === 'string')
        : undefined;

      const updatedDues = await sendDueRemindersInDb(month, targetIds);
      res.json({ updatedCount: updatedDues.length, updatedDues });
    } catch (error) {
      console.error('Send due reminders failed:', error);
      sendDbAwareError(res, 'Gagal mencatat pengingat tagihan.', error);
    }
  });

  // Attendance & absence reporting endpoints
  app.post('/api/attendance', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = getRequestUser(req);
      const { date, studentId, status, reason, proofUrl, proofFileName, proofMimeType } =
        req.body as {
          date?: unknown;
          studentId?: unknown;
          status?: unknown;
          reason?: unknown;
          proofUrl?: unknown;
          proofFileName?: unknown;
          proofMimeType?: unknown;
        };

      if (!isValidDateString(date)) {
        res.status(400).json({ error: 'Format tanggal tidak valid (YYYY-MM-DD).' });
        return;
      }
      if (typeof studentId !== 'string' || studentId.trim().length === 0) {
        res.status(404).json({ error: 'Siswa tidak ditemukan.' });
        return;
      }
      const validStatuses: AttendanceStatus[] = ['hadir', 'sakit', 'izin', 'alpha'];
      if (typeof status !== 'string' || !validStatuses.includes(status as AttendanceStatus)) {
        res.status(400).json({ error: 'Status kehadiran tidak valid.' });
        return;
      }

      // Strict requirement: Sakit or Izin MUST include uploaded proof
      if (status === 'sakit' || status === 'izin') {
        if (!isSafeProofUrl(proofUrl)) {
          res.status(400).json({
            error:
              'Bukti upload surat keterangan atau foto wajib dilampirkan untuk status Sakit atau Izin.',
          });
          return;
        }
      }

      const record = await saveAttendanceInDb({
        date,
        studentId,
        status: status as AttendanceStatus,
        reason:
          status === 'hadir'
            ? undefined
            : typeof reason === 'string' && reason.trim().length > 0
            ? reason.trim().slice(0, 280)
            : undefined,
        proofUrl:
          status === 'sakit' || status === 'izin' ? (proofUrl as string) : undefined,
        proofFileName:
          (status === 'sakit' || status === 'izin') && typeof proofFileName === 'string'
            ? proofFileName.slice(0, 120)
            : undefined,
        proofMimeType:
          (status === 'sakit' || status === 'izin') && typeof proofMimeType === 'string'
            ? proofMimeType.slice(0, 60)
            : undefined,
        allowOverwrite: user.role === 'admin',
      });

      res.status(201).json(record);
    } catch (error) {
      if (error instanceof Error && error.message === 'STUDENT_NOT_FOUND') {
        res.status(404).json({ error: 'Siswa tidak ditemukan.' });
        return;
      }
      if (error instanceof Error && error.message === 'OVERWRITE_FORBIDDEN') {
        res.status(403).json({
          error:
            'Catatan absensi pada tanggal tersebut sudah tersimpan. Akun siswa hanya dapat menambahkan data baru.',
        });
        return;
      }
      console.error('Save attendance failed:', error);
      sendDbAwareError(res, 'Gagal menyimpan data absensi.', error);
    }
  });

  app.post('/api/attendance/bulk-present', requireAuth, async (req, res) => {
    try {
      const { date } = req.body as { date?: unknown };
      if (!isValidDateString(date)) {
        res.status(400).json({ error: 'Format tanggal tidak valid.' });
        return;
      }
      const created = await bulkMarkPresentInDb(date);
      res.json({ createdCount: created.length, created });
    } catch (error) {
      console.error('Bulk mark present failed:', error);
      sendDbAwareError(res, 'Gagal mencatat kehadiran massal.', error);
    }
  });

  app.delete('/api/attendance/:id', requireAdmin, async (req, res) => {
    try {
      const { id } = req.params;
      const deleted = await deleteAttendanceById(id);
      if (!deleted) {
        res.status(404).json({ error: 'Data absensi tidak ditemukan.' });
        return;
      }
      res.json({ deleted: id });
    } catch (error) {
      console.error('Delete attendance failed:', error);
      sendDbAwareError(res, 'Gagal menghapus data absensi.', error);
    }
  });

  app.delete('/api/attendance', requireAdmin, async (_req, res) => {
    try {
      const result = await deleteAllAttendanceInDb();
      res.json({ deletedAll: true, ...result });
    } catch (error) {
      console.error('Delete all attendance failed:', error);
      sendDbAwareError(res, 'Gagal menghapus seluruh data absensi.', error);
    }
  });

  // Student roster CRUD
  app.post('/api/students', requireAuth, async (req, res) => {
    try {
      const { name, absenNo, nis, gender, phone, parentPhone, role, avatarUrl } = req.body as {
        name?: unknown;
        absenNo?: unknown;
        nis?: unknown;
        gender?: unknown;
        phone?: unknown;
        parentPhone?: unknown;
        role?: unknown;
        avatarUrl?: unknown;
      };

      if (typeof name !== 'string' || name.trim().length < 2) {
        res.status(400).json({ error: 'Nama siswa minimal 2 karakter.' });
        return;
      }
      if (gender !== 'L' && gender !== 'P') {
        res.status(400).json({ error: 'Jenis kelamin harus L atau P.' });
        return;
      }

      const newStudent = await createStudentInDb({
        name,
        absenNo:
          typeof absenNo === 'number' && Number.isInteger(absenNo) && absenNo >= 1
            ? absenNo
            : undefined,
        nis: typeof nis === 'string' ? nis : undefined,
        gender,
        phone: typeof phone === 'string' ? phone : undefined,
        parentPhone: typeof parentPhone === 'string' ? parentPhone : undefined,
        role: typeof role === 'string' ? role : undefined,
        avatarUrl: isSafeProofUrl(avatarUrl) ? avatarUrl : undefined,
      });

      res.status(201).json(newStudent);
    } catch (error) {
      console.error('Create student failed:', error);
      sendDbAwareError(res, 'Gagal menambahkan siswa baru.', error);
    }
  });

  app.patch('/api/students/:id', requireAdmin, async (req, res) => {
    try {
      const { id } = req.params;
      const { name, absenNo, nis, gender, phone, parentPhone, role, avatarUrl } = req.body as {
        name?: unknown;
        absenNo?: unknown;
        nis?: unknown;
        gender?: unknown;
        phone?: unknown;
        parentPhone?: unknown;
        role?: unknown;
        avatarUrl?: unknown;
      };

      if (typeof name !== 'string' || name.trim().length < 2) {
        res.status(400).json({ error: 'Nama siswa minimal 2 karakter.' });
        return;
      }
      if (gender !== 'L' && gender !== 'P') {
        res.status(400).json({ error: 'Jenis kelamin harus L atau P.' });
        return;
      }

      const resolvedAvatar =
        avatarUrl === ''
          ? ''
          : isSafeProofUrl(avatarUrl)
          ? avatarUrl
          : undefined;

      const updated = await updateStudentInDb(id, {
        name,
        absenNo:
          typeof absenNo === 'number' && Number.isInteger(absenNo) && absenNo >= 1
            ? absenNo
            : undefined,
        nis: typeof nis === 'string' ? nis : undefined,
        gender,
        phone: typeof phone === 'string' ? phone : '',
        parentPhone: typeof parentPhone === 'string' ? parentPhone : '',
        role: typeof role === 'string' ? role : undefined,
        avatarUrl: resolvedAvatar,
      });

      if (!updated) {
        res.status(404).json({ error: 'Siswa tidak ditemukan.' });
        return;
      }
      res.json(updated);
    } catch (error) {
      console.error('Update student failed:', error);
      sendDbAwareError(res, 'Gagal memperbarui data siswa.', error);
    }
  });

  app.delete('/api/students/:id', requireAdmin, async (req, res) => {
    try {
      const { id } = req.params;
      const deleted = await deleteStudentById(id);
      if (!deleted) {
        res.status(404).json({ error: 'Siswa tidak ditemukan.' });
        return;
      }
      res.json({ deleted: id });
    } catch (error) {
      console.error('Delete student failed:', error);
      sendDbAwareError(res, 'Gagal menghapus data siswa.', error);
    }
  });

  // Allow Admin to reset a student's password so they can re-activate it
  app.post('/api/students/:id/reset-password', requireAdmin, async (req, res) => {
    try {
      const { id } = req.params;
      const student = await findStudentById(id);
      if (!student) {
        res.status(404).json({ error: 'Siswa tidak ditemukan.' });
        return;
      }
      await setStudentPasswordHash(id, null);
      res.json({ reset: id });
    } catch (error) {
      console.error('Reset student password failed:', error);
      sendDbAwareError(res, 'Gagal mereset kata sandi siswa.', error);
    }
  });

  // =========================================================================
  // BACKUP & RESTORE ENDPOINTS (ADMIN ONLY)
  // =========================================================================
  const BACKUP_ID_RE = /^[a-zA-Z0-9_-]{4,80}$/;
  const UPLOAD_NAME_RE = /^[a-f0-9-]+\.(jpg|jpeg|png|webp|gif|svg|ico|pdf)$/i;

  const collectBackupUploads = (): BackupUploadItem[] => {
    if (!fs.existsSync(UPLOAD_DIR)) return [];
    const items: BackupUploadItem[] = [];
    let totalBytes = 0;
    const MAX_TOTAL_BYTES = 16 * 1024 * 1024;
    for (const entry of fs.readdirSync(UPLOAD_DIR)) {
      if (!UPLOAD_NAME_RE.test(entry)) continue;
      const target = path.resolve(UPLOAD_DIR, entry);
      if (!target.startsWith(UPLOAD_DIR + path.sep)) continue;
      try {
        const stat = fs.statSync(target);
        if (!stat.isFile() || stat.size <= 0 || stat.size > 10 * 1024 * 1024) continue;
        if (totalBytes + stat.size > MAX_TOTAL_BYTES) continue;
        const buf = fs.readFileSync(target);
        totalBytes += buf.length;
        items.push({
          fileName: entry,
          dataBase64: buf.toString('base64'),
        });
      } catch {
        // Abaikan file lampiran yang tidak terbaca
      }
    }
    return items;
  };

  const buildCurrentBackupPayload = async (): Promise<BackupPayload> => {
    const snapshot = await exportFullDatabaseSnapshot();
    const uploads = collectBackupUploads();
    const summary: BackupSummary = {
      students: snapshot.students.length,
      cashTransactions: snapshot.cashTransactions.length,
      monthlyDues: snapshot.monthlyDues.length,
      attendanceRecords: snapshot.attendanceRecords.length,
      uploads: uploads.length,
    };
    return {
      format: 'ruangkelas-backup',
      version: 1,
      exportedAt: new Date().toISOString(),
      dbDriver: getActiveDatabaseDriver(),
      summary,
      data: {
        settings: snapshot.settings,
        students: snapshot.students,
        cashTransactions: snapshot.cashTransactions,
        monthlyDues: snapshot.monthlyDues,
        attendanceRecords: snapshot.attendanceRecords,
        detailBulan: snapshot.detailBulan,
        auth: snapshot.auth,
      },
      uploads,
    };
  };

  const saveServerSnapshot = async (
    reason: 'manual' | 'auto-pre-restore'
  ): Promise<{ meta: BackupSnapshotMeta; payload: BackupPayload }> => {
    fs.mkdirSync(BACKUP_DIR, { recursive: true });
    const payload = await buildCurrentBackupPayload();
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const id = `snap-${reason === 'auto-pre-restore' ? 'auto' : 'manual'}-${stamp}-${crypto.randomUUID().slice(0, 6)}`;
    const fileName = `${id}.json`;
    const targetPath = path.resolve(BACKUP_DIR, fileName);
    if (!targetPath.startsWith(BACKUP_DIR + path.sep)) {
      throw new Error('Lokasi snapshot tidak valid.');
    }

    const meta: BackupSnapshotMeta = {
      id,
      fileName,
      createdAt: payload.exportedAt,
      reason,
      className: payload.data.settings.className,
      schoolName: payload.data.settings.schoolName,
      sizeBytes: 0,
      summary: payload.summary,
    };

    const rawJson = JSON.stringify({ meta, payload });
    meta.sizeBytes = Buffer.byteLength(rawJson, 'utf-8');

    const tmpPath = `${targetPath}.tmp`;
    fs.writeFileSync(tmpPath, rawJson, 'utf-8');
    fs.renameSync(tmpPath, targetPath);

    // Store tiny sidecar metadata so snapshot listing avoids parsing multi-MB backup blobs into RAM
    const metaPath = path.resolve(BACKUP_DIR, `${id}.meta.json`);
    if (metaPath.startsWith(BACKUP_DIR + path.sep)) {
      const tmpMetaPath = `${metaPath}.tmp`;
      fs.writeFileSync(tmpMetaPath, JSON.stringify(meta), 'utf-8');
      fs.renameSync(tmpMetaPath, metaPath);
    }

    // Keep at most 12 latest snapshots on disk
    try {
      const files = fs
        .readdirSync(BACKUP_DIR)
        .filter((f) => f.endsWith('.json') && !f.endsWith('.meta.json'))
        .map((f) => {
          const p = path.resolve(BACKUP_DIR, f);
          return { name: f, path: p, mtime: fs.statSync(p).mtimeMs };
        })
        .sort((a, b) => b.mtime - a.mtime);
      for (const old of files.slice(12)) {
        if (old.path.startsWith(BACKUP_DIR + path.sep)) {
          fs.unlinkSync(old.path);
          const oldMetaPath = old.path.replace(/\.json$/, '.meta.json');
          if (oldMetaPath.startsWith(BACKUP_DIR + path.sep) && fs.existsSync(oldMetaPath)) {
            fs.unlinkSync(oldMetaPath);
          }
        }
      }
    } catch {
      // Non-blocking cleanup
    }

    return { meta, payload };
  };

  const listServerSnapshots = (): BackupSnapshotMeta[] => {
    if (!fs.existsSync(BACKUP_DIR)) return [];
    const results: BackupSnapshotMeta[] = [];
    for (const file of fs.readdirSync(BACKUP_DIR)) {
      if (!file.endsWith('.json') || file.endsWith('.meta.json')) continue;
      const target = path.resolve(BACKUP_DIR, file);
      if (!target.startsWith(BACKUP_DIR + path.sep)) continue;
      try {
        const stat = fs.statSync(target);
        if (!stat.isFile()) continue;

        const metaPath = target.replace(/\.json$/, '.meta.json');
        if (metaPath.startsWith(BACKUP_DIR + path.sep) && fs.existsSync(metaPath)) {
          const sidecar = JSON.parse(fs.readFileSync(metaPath, 'utf-8')) as BackupSnapshotMeta;
          if (sidecar?.id && sidecar?.summary) {
            results.push({
              ...sidecar,
              sizeBytes: sidecar.sizeBytes || stat.size,
            });
            continue;
          }
        }

        const parsed = JSON.parse(fs.readFileSync(target, 'utf-8')) as {
          meta?: BackupSnapshotMeta;
          payload?: BackupPayload;
        };
        if (parsed?.meta?.id && parsed?.payload?.data) {
          const item: BackupSnapshotMeta = {
            ...parsed.meta,
            sizeBytes: parsed.meta.sizeBytes || stat.size,
          };
          results.push(item);
          if (metaPath.startsWith(BACKUP_DIR + path.sep)) {
            try {
              fs.writeFileSync(metaPath, JSON.stringify(item), 'utf-8');
            } catch {
              // ignore non-critical sidecar backfill failure
            }
          }
        }
      } catch {
        // Ignore corrupted snapshot file
      }
    }
    return results.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  };

  const readServerSnapshotById = (id: string): BackupPayload | null => {
    if (!BACKUP_ID_RE.test(id)) return null;
    const target = path.resolve(BACKUP_DIR, `${id}.json`);
    if (!target.startsWith(BACKUP_DIR + path.sep) || !fs.existsSync(target)) {
      return null;
    }
    const parsed = JSON.parse(fs.readFileSync(target, 'utf-8')) as {
      payload?: BackupPayload;
    };
    return parsed?.payload ?? null;
  };

  const validateAndNormalizeBackup = (raw: unknown): {
    settings: ClassSettings;
    students: Student[];
    cashTransactions: CashTransaction[];
    monthlyDues: MonthlyDueRecord[];
    attendanceRecords: AttendanceRecord[];
    detailBulan?: Record<string, unknown>;
    auth?: { adminPasswordHash?: string; studentPasswordHashes?: Record<string, string> };
    uploads: Array<{ fileName: string; buffer: Buffer }>;
    summary: BackupSummary;
  } => {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      throw new Error('Format file backup tidak valid (harus berupa objek JSON).');
    }
    const obj = raw as Record<string, unknown>;
    if (obj.format !== undefined && obj.format !== 'ruangkelas-backup') {
      throw new Error('Format file backup tidak dikenali oleh RuangKelas.');
    }
    const rootData =
      obj.data && typeof obj.data === 'object' && !Array.isArray(obj.data)
        ? (obj.data as Record<string, unknown>)
        : obj;

    const rawSettings = rootData.settings as Record<string, unknown> | undefined;
    if (!rawSettings || typeof rawSettings !== 'object' || Array.isArray(rawSettings)) {
      throw new Error('File backup tidak memiliki data pengaturan kelas (settings).');
    }
    const className =
      typeof rawSettings.className === 'string' && rawSettings.className.trim().length > 0
        ? rawSettings.className.trim().slice(0, 40)
        : '';
    const schoolName =
      typeof rawSettings.schoolName === 'string' && rawSettings.schoolName.trim().length > 0
        ? rawSettings.schoolName.trim().slice(0, 80)
        : '';
    const academicYear =
      typeof rawSettings.academicYear === 'string' && rawSettings.academicYear.trim().length > 0
        ? rawSettings.academicYear.trim().slice(0, 20)
        : '2026/2027';
    const homeroomTeacher =
      typeof rawSettings.homeroomTeacher === 'string' && rawSettings.homeroomTeacher.trim().length > 0
        ? rawSettings.homeroomTeacher.trim().slice(0, 80)
        : 'Wali Kelas';
    const treasurerName =
      typeof rawSettings.treasurerName === 'string' && rawSettings.treasurerName.trim().length > 0
        ? rawSettings.treasurerName.trim().slice(0, 80)
        : 'Bendahara Kelas';
    if (!className || !schoolName) {
      throw new Error('Data kelas atau nama sekolah di dalam file backup tidak lengkap.');
    }

    const monthlyDueAmount = Number(rawSettings.monthlyDueAmount);
    const dueDayOfMonth = Number(rawSettings.dueDayOfMonth);
    const settings: ClassSettings = {
      className,
      schoolName,
      academicYear,
      homeroomTeacher,
      homeroomAvatarUrl: isSafeProofUrl(rawSettings.homeroomAvatarUrl)
        ? rawSettings.homeroomAvatarUrl
        : undefined,
      treasurerName,
      monthlyDueAmount:
        Number.isFinite(monthlyDueAmount) && monthlyDueAmount >= 1000
          ? Math.round(monthlyDueAmount)
          : 20000,
      dueDayOfMonth:
        Number.isInteger(dueDayOfMonth) && dueDayOfMonth >= 1 && dueDayOfMonth <= 28
          ? dueDayOfMonth
          : 10,
      reminderTemplate:
        typeof rawSettings.reminderTemplate === 'string' && rawSettings.reminderTemplate.trim().length > 0
          ? rawSettings.reminderTemplate.trim().slice(0, 600)
          : 'Mohon melunasi kas kelas.',
      schoolLogoUrl: isSafeProofUrl(rawSettings.schoolLogoUrl)
        ? rawSettings.schoolLogoUrl
        : undefined,
      websiteIconUrl: isSafeProofUrl(rawSettings.websiteIconUrl)
        ? rawSettings.websiteIconUrl
        : undefined,
    };

    if (!Array.isArray(rootData.students)) {
      throw new Error('File backup tidak memiliki daftar siswa (students).');
    }
    const seenStudentIds = new Set<string>();
    const studentsList: Student[] = [];
    for (const item of rootData.students) {
      if (!item || typeof item !== 'object') {
        throw new Error('Data salah satu siswa di file backup tidak valid.');
      }
      const st = item as Record<string, unknown>;
      const id = typeof st.id === 'string' ? st.id.trim().slice(0, 64) : '';
      const name = typeof st.name === 'string' ? st.name.trim().slice(0, 80) : '';
      const nis = typeof st.nis === 'string' ? st.nis.trim().slice(0, 20) : '';
      const absenNo = Number(st.absenNo);
      if (!id || !name || !nis || !Number.isInteger(absenNo) || absenNo < 1) {
        throw new Error('Terdapat data siswa tanpa ID, NIS, nama, atau nomor absen yang valid.');
      }
      if (seenStudentIds.has(id)) continue;
      seenStudentIds.add(id);
      const gender = st.gender === 'P' ? 'P' : 'L';
      studentsList.push({
        id,
        absenNo,
        nis,
        name,
        gender,
        phone: typeof st.phone === 'string' ? st.phone.trim().slice(0, 20) : '',
        parentPhone: typeof st.parentPhone === 'string' ? st.parentPhone.trim().slice(0, 20) : '',
        role:
          typeof st.role === 'string' && st.role.trim().length > 0
            ? st.role.trim().slice(0, 40)
            : undefined,
        avatarUrl: isSafeProofUrl(st.avatarUrl) ? st.avatarUrl : undefined,
      });
    }

    if (!Array.isArray(rootData.cashTransactions)) {
      throw new Error('File backup tidak memiliki data transaksi kas (cashTransactions).');
    }
    const seenTxIds = new Set<string>();
    const cashList: CashTransaction[] = [];
    for (const item of rootData.cashTransactions) {
      if (!item || typeof item !== 'object') {
        throw new Error('Terdapat transaksi kas yang formatnya tidak valid.');
      }
      const tx = item as Record<string, unknown>;
      const id = typeof tx.id === 'string' ? tx.id.trim().slice(0, 80) : '';
      const amount = Number(tx.amount);
      if (
        !id ||
        !isValidDateString(tx.date) ||
        (tx.type !== 'masuk' && tx.type !== 'keluar') ||
        typeof tx.category !== 'string' ||
        typeof tx.description !== 'string' ||
        !Number.isFinite(amount) ||
        amount < 0
      ) {
        throw new Error('Terdapat data transaksi kas yang tidak valid di dalam file backup.');
      }
      if (seenTxIds.has(id)) continue;
      seenTxIds.add(id);
      const txStudentId =
        typeof tx.studentId === 'string' && seenStudentIds.has(tx.studentId)
          ? tx.studentId
          : undefined;
      cashList.push({
        id,
        date: tx.date,
        type: tx.type,
        category: tx.category.trim().slice(0, 60) || 'Umum',
        description: tx.description.trim().slice(0, 240) || '-',
        amount: Math.round(amount),
        studentId: txStudentId,
        dueMonth: isValidMonthString(tx.dueMonth) ? tx.dueMonth : undefined,
        dueWeek:
          typeof tx.dueWeek === 'number' && Number.isInteger(tx.dueWeek) && tx.dueWeek >= 1 && tx.dueWeek <= 5
            ? tx.dueWeek
            : undefined,
        recordedBy:
          typeof tx.recordedBy === 'string' && tx.recordedBy.trim().length > 0
            ? tx.recordedBy.trim().slice(0, 80)
            : settings.treasurerName,
        createdAt:
          typeof tx.createdAt === 'string' && tx.createdAt.trim().length > 0
            ? tx.createdAt.slice(0, 64)
            : new Date().toISOString(),
      });
    }

    if (!Array.isArray(rootData.monthlyDues)) {
      throw new Error('File backup tidak memiliki data tagihan bulanan (monthlyDues).');
    }
    const seenDueIds = new Set<string>();
    const duesList: MonthlyDueRecord[] = [];
    for (const item of rootData.monthlyDues) {
      if (!item || typeof item !== 'object') {
        throw new Error('Terdapat data tagihan yang tidak valid.');
      }
      const d = item as Record<string, unknown>;
      const id = typeof d.id === 'string' ? d.id.trim().slice(0, 96) : '';
      const studentId = typeof d.studentId === 'string' ? d.studentId.trim() : '';
      const amount = Number(d.amount);
      if (
        !id ||
        !isValidMonthString(d.month) ||
        !studentId ||
        !Number.isFinite(amount) ||
        amount < 0
      ) {
        throw new Error('Terdapat data tagihan dengan bulan, siswa, atau nominal tidak valid.');
      }
      if (!seenStudentIds.has(studentId) || seenDueIds.has(id)) continue;
      seenDueIds.add(id);
      const status: DueStatus = d.status === 'lunas' ? 'lunas' : 'belum_lunas';
      const paidWeeks = Array.isArray(d.paidWeeks)
        ? d.paidWeeks
            .map((w) => Number(w))
            .filter((w) => Number.isInteger(w) && w >= 1 && w <= 5)
        : [];
      duesList.push({
        id,
        month: d.month,
        studentId,
        amount: Math.round(amount),
        status,
        paidWeeks,
        paidAt: typeof d.paidAt === 'string' ? d.paidAt.slice(0, 64) : undefined,
        lastRemindedAt:
          typeof d.lastRemindedAt === 'string' ? d.lastRemindedAt.slice(0, 64) : undefined,
        reminderCount:
          typeof d.reminderCount === 'number' && Number.isFinite(d.reminderCount) && d.reminderCount >= 0
            ? Math.round(d.reminderCount)
            : 0,
        note: typeof d.note === 'string' ? d.note.slice(0, 500) : undefined,
      });
    }

    if (!Array.isArray(rootData.attendanceRecords)) {
      throw new Error('File backup tidak memiliki data absensi (attendanceRecords).');
    }
    const validAttStatuses: AttendanceStatus[] = ['hadir', 'sakit', 'izin', 'alpha'];
    const seenAttIds = new Set<string>();
    const attList: AttendanceRecord[] = [];
    for (const item of rootData.attendanceRecords) {
      if (!item || typeof item !== 'object') {
        throw new Error('Terdapat catatan absensi yang tidak valid.');
      }
      const r = item as Record<string, unknown>;
      const id = typeof r.id === 'string' ? r.id.trim().slice(0, 96) : '';
      const studentId = typeof r.studentId === 'string' ? r.studentId.trim() : '';
      if (
        !id ||
        !isValidDateString(r.date) ||
        !studentId ||
        typeof r.status !== 'string' ||
        !validAttStatuses.includes(r.status as AttendanceStatus)
      ) {
        throw new Error('Terdapat catatan absensi dengan tanggal atau status tidak valid.');
      }
      if (!seenStudentIds.has(studentId) || seenAttIds.has(id)) continue;
      seenAttIds.add(id);
      attList.push({
        id,
        date: r.date,
        studentId,
        status: r.status as AttendanceStatus,
        reason: typeof r.reason === 'string' ? r.reason.slice(0, 280) : undefined,
        proofUrl: isSafeProofUrl(r.proofUrl) ? r.proofUrl : undefined,
        proofFileName:
          typeof r.proofFileName === 'string' ? r.proofFileName.slice(0, 120) : undefined,
        proofMimeType:
          typeof r.proofMimeType === 'string' ? r.proofMimeType.slice(0, 60) : undefined,
        recordedAt:
          typeof r.recordedAt === 'string' && r.recordedAt.trim().length > 0
            ? r.recordedAt.slice(0, 64)
            : new Date().toISOString(),
      });
    }

    const detailBulan =
      rootData.detailBulan &&
      typeof rootData.detailBulan === 'object' &&
      !Array.isArray(rootData.detailBulan)
        ? (rootData.detailBulan as Record<string, unknown>)
        : undefined;

    const rawAuth =
      rootData.auth && typeof rootData.auth === 'object' && !Array.isArray(rootData.auth)
        ? (rootData.auth as Record<string, unknown>)
        : undefined;
    const studentPasswordHashes: Record<string, string> = {};
    if (
      rawAuth?.studentPasswordHashes &&
      typeof rawAuth.studentPasswordHashes === 'object' &&
      !Array.isArray(rawAuth.studentPasswordHashes)
    ) {
      for (const [sid, hash] of Object.entries(
        rawAuth.studentPasswordHashes as Record<string, unknown>
      )) {
        if (seenStudentIds.has(sid) && typeof hash === 'string' && hash.trim().length > 0) {
          studentPasswordHashes[sid] = hash;
        }
      }
    }
    const adminPasswordHash =
      typeof rawAuth?.adminPasswordHash === 'string' && rawAuth.adminPasswordHash.trim().length > 0
        ? rawAuth.adminPasswordHash
        : undefined;

    const validUploads: Array<{ fileName: string; buffer: Buffer }> = [];
    if (Array.isArray(obj.uploads)) {
      for (const up of obj.uploads) {
        if (!up || typeof up !== 'object') continue;
        const rec = up as Record<string, unknown>;
        const fileName = typeof rec.fileName === 'string' ? rec.fileName.trim() : '';
        const dataBase64 = typeof rec.dataBase64 === 'string' ? rec.dataBase64 : '';
        if (!UPLOAD_NAME_RE.test(fileName) || !dataBase64) continue;
        const ext = path.extname(fileName).slice(1).toLowerCase();
        const mime = EXTENSION_TO_MIME[ext];
        if (!mime) continue;
        const buf = Buffer.from(dataBase64, 'base64');
        if (buf.length === 0 || buf.length > 10 * 1024 * 1024) continue;
        if (!verifyMagicBytes(buf, mime)) continue;
        validUploads.push({ fileName, buffer: buf });
      }
    }

    return {
      settings,
      students: studentsList,
      cashTransactions: cashList,
      monthlyDues: duesList,
      attendanceRecords: attList,
      detailBulan,
      auth: {
        adminPasswordHash,
        studentPasswordHashes,
      },
      uploads: validUploads,
      summary: {
        students: studentsList.length,
        cashTransactions: cashList.length,
        monthlyDues: duesList.length,
        attendanceRecords: attList.length,
        uploads: validUploads.length,
      },
    };
  };

  const writeRestoredUploads = (uploads: Array<{ fileName: string; buffer: Buffer }>) => {
    if (uploads.length === 0) return;
    fs.mkdirSync(UPLOAD_DIR, { recursive: true });
    for (const item of uploads) {
      if (!UPLOAD_NAME_RE.test(item.fileName)) continue;
      const target = path.resolve(UPLOAD_DIR, item.fileName);
      if (!target.startsWith(UPLOAD_DIR + path.sep)) continue;
      fs.writeFileSync(target, item.buffer);
    }
  };

  app.get('/api/backup', requireAdmin, async (_req, res) => {
    try {
      const payload = await buildCurrentBackupPayload();
      const safeClass = payload.data.settings.className
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '');
      const dateStr = new Date().toISOString().slice(0, 10);
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="ruangkelas-backup-${safeClass || 'kelas'}-${dateStr}.json"`
      );
      res.json(payload);
    } catch (error) {
      console.error('Export backup failed:', error);
      sendDbAwareError(res, 'Gagal membuat file backup data aplikasi.', error);
    }
  });

  app.get('/api/backup/sql', requireAdmin, async (_req, res) => {
    try {
      const snapshot = await exportFullDatabaseSnapshot();
      const sql = generateLiveMysqlSqlDump(snapshot);
      const safeClass = snapshot.settings.className
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '');
      const dateStr = new Date().toISOString().slice(0, 10);
      res.json({
        fileName: `ruangkelas-backup-${safeClass || 'kelas'}-${dateStr}.sql`,
        sql,
        summary: {
          students: snapshot.students.length,
          cashTransactions: snapshot.cashTransactions.length,
          monthlyDues: snapshot.monthlyDues.length,
          attendanceRecords: snapshot.attendanceRecords.length,
          uploads: 0,
        },
      });
    } catch (error) {
      console.error('Export SQL backup failed:', error);
      sendDbAwareError(res, 'Gagal mengekspor cadangan database SQL.', error);
    }
  });

  app.get('/api/backups', requireAdmin, (_req, res) => {
    try {
      res.json({ snapshots: listServerSnapshots() });
    } catch (error) {
      console.error('List server backups failed:', error);
      res.status(500).json({ error: 'Gagal memuat daftar cadangan server.' });
    }
  });

  app.post('/api/backups', requireAdmin, async (_req, res) => {
    try {
      const { meta } = await saveServerSnapshot('manual');
      res.status(201).json({ snapshot: meta });
    } catch (error) {
      console.error('Create server backup failed:', error);
      sendDbAwareError(res, 'Gagal membuat cadangan snapshot di server.', error);
    }
  });

  app.get('/api/backups/:id', requireAdmin, (req, res) => {
    try {
      const payload = readServerSnapshotById(req.params.id);
      if (!payload) {
        res.status(404).json({ error: 'Cadangan snapshot tidak ditemukan.' });
        return;
      }
      res.json(payload);
    } catch (error) {
      console.error('Get server backup failed:', error);
      res.status(500).json({ error: 'Gagal membaca file cadangan snapshot.' });
    }
  });

  app.delete('/api/backups/:id', requireAdmin, (req, res) => {
    try {
      const id = req.params.id;
      if (!BACKUP_ID_RE.test(id)) {
        res.status(404).json({ error: 'Cadangan snapshot tidak ditemukan.' });
        return;
      }
      const target = path.resolve(BACKUP_DIR, `${id}.json`);
      if (!target.startsWith(BACKUP_DIR + path.sep) || !fs.existsSync(target)) {
        res.status(404).json({ error: 'Cadangan snapshot tidak ditemukan.' });
        return;
      }
      fs.unlinkSync(target);
      const metaTarget = path.resolve(BACKUP_DIR, `${id}.meta.json`);
      if (metaTarget.startsWith(BACKUP_DIR + path.sep) && fs.existsSync(metaTarget)) {
        fs.unlinkSync(metaTarget);
      }
      res.json({ deleted: id });
    } catch (error) {
      console.error('Delete server backup failed:', error);
      res.status(500).json({ error: 'Gagal menghapus cadangan snapshot.' });
    }
  });

  app.post('/api/backups/:id/restore', requireAdmin, async (req, res) => {
    try {
      const payload = readServerSnapshotById(req.params.id);
      if (!payload) {
        res.status(404).json({ error: 'Cadangan snapshot tidak ditemukan.' });
        return;
      }
      const normalized = validateAndNormalizeBackup(payload);
      const { preserveCurrentAdminPassword, restoreUploads } = (req.body || {}) as {
        preserveCurrentAdminPassword?: unknown;
        restoreUploads?: unknown;
      };

      let preRestoreBackupId: string | null = null;
      try {
        const autoSnap = await saveServerSnapshot('auto-pre-restore');
        preRestoreBackupId = autoSnap.meta.id;
      } catch (snapErr) {
        console.warn('Pre-restore auto snapshot skipped:', snapErr);
      }

      if (restoreUploads !== false) {
        writeRestoredUploads(normalized.uploads);
      }

      await restoreFullDatabaseInDb({
        settings: normalized.settings,
        students: normalized.students,
        cashTransactions: normalized.cashTransactions,
        monthlyDues: normalized.monthlyDues,
        attendanceRecords: normalized.attendanceRecords,
        detailBulan: normalized.detailBulan,
        auth: normalized.auth,
        preserveCurrentAdminPassword: preserveCurrentAdminPassword !== false,
      });

      res.json({
        restored: true,
        preRestoreBackupId,
        summary: normalized.summary,
      });
    } catch (error) {
      console.error('Restore from snapshot failed:', error);
      if (error instanceof Error && /tidak valid|tidak lengkap|tidak dikenali|tidak memiliki/i.test(error.message)) {
        res.status(400).json({ error: error.message });
        return;
      }
      sendDbAwareError(res, 'Gagal memulihkan data dari cadangan snapshot.', error);
    }
  });

  app.post('/api/restore', requireAdmin, async (req, res) => {
    try {
      const body = req.body as {
        backup?: unknown;
        preserveCurrentAdminPassword?: unknown;
        restoreUploads?: unknown;
      };
      const candidate = body?.backup !== undefined ? body.backup : body;
      const normalized = validateAndNormalizeBackup(candidate);

      let preRestoreBackupId: string | null = null;
      try {
        const autoSnap = await saveServerSnapshot('auto-pre-restore');
        preRestoreBackupId = autoSnap.meta.id;
      } catch (snapErr) {
        console.warn('Pre-restore auto snapshot skipped:', snapErr);
      }

      if (body?.restoreUploads !== false) {
        writeRestoredUploads(normalized.uploads);
      }

      await restoreFullDatabaseInDb({
        settings: normalized.settings,
        students: normalized.students,
        cashTransactions: normalized.cashTransactions,
        monthlyDues: normalized.monthlyDues,
        attendanceRecords: normalized.attendanceRecords,
        detailBulan: normalized.detailBulan,
        auth: normalized.auth,
        preserveCurrentAdminPassword: body?.preserveCurrentAdminPassword !== false,
      });

      res.json({
        restored: true,
        preRestoreBackupId,
        summary: normalized.summary,
      });
    } catch (error) {
      console.error('Restore from uploaded backup failed:', error);
      if (error instanceof Error && /tidak valid|tidak lengkap|tidak dikenali|tidak memiliki/i.test(error.message)) {
        res.status(400).json({ error: error.message });
        return;
      }
      sendDbAwareError(res, 'Gagal memulihkan data dari file backup.', error);
    }
  });

  app.all('/api/*', (_req, res) => {
    res.status(404).json({ error: 'Endpoint API tidak ditemukan.' });
  });

  // Global API error handler ensuring clean JSON responses (prevents raw HTML 500s)
  app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    console.error('API unhandled error:', err);
    if (res.headersSent) return;
    const status =
      err && typeof err === 'object' && 'status' in err && typeof (err as { status: unknown }).status === 'number'
        ? (err as { status: number }).status
        : 500;
    const message =
      err instanceof Error
        ? sanitizeDbErrorMessage(err.message)
        : 'Terjadi kesalahan pada server saat memproses permintaan.';
    res.status(status).json({ error: message });
  });

  let distBuildPromise: Promise<void> | null = null;
  const ensureDistBuilt = async () => {
    const distTarget = path.resolve(process.cwd(), 'dist');
    const distIndex = path.join(distTarget, 'index.html');
    if (fs.existsSync(distIndex)) return;
    const publicBuildDir = path.resolve(process.cwd(), 'public_build');
    if (fs.existsSync(path.join(publicBuildDir, 'index.html'))) {
      fs.cpSync(publicBuildDir, distTarget, { recursive: true, force: true });
      return;
    }
    if (!distBuildPromise) {
      distBuildPromise = (async () => {
        const { build } = await import('vite');
        await build({ logLevel: 'warn' });
      })().finally(() => {
        distBuildPromise = null;
      });
    }
    return distBuildPromise;
  };

  const serveNestedSpaAssets: express.RequestHandler = (req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      next();
      return;
    }
    const cleanPath = req.path || '';
    const srcAssetMatch = /(?:^|\/)src\/assets\/(.+)$/.exec(cleanPath);
    if (srcAssetMatch) {
      const relPath = decodeURIComponent(srcAssetMatch[1]);
      const candidates = [
        path.resolve(appConfig.distDir, 'src', 'assets', relPath),
        path.resolve(process.cwd(), 'src', 'assets', relPath),
      ];
      const allowedRoots = [
        path.resolve(appConfig.distDir, 'src', 'assets') + path.sep,
        path.resolve(process.cwd(), 'src', 'assets') + path.sep,
      ];
      for (let i = 0; i < candidates.length; i++) {
        if (candidates[i].startsWith(allowedRoots[i]) && fs.existsSync(candidates[i]) && fs.statSync(candidates[i]).isFile()) {
          res.sendFile(candidates[i]);
          return;
        }
      }
    }

    const distAssetMatch = /(?:^|\/)assets\/(.+)$/.exec(cleanPath);
    if (distAssetMatch) {
      const relPath = decodeURIComponent(distAssetMatch[1]);
      const assetsRoot = path.resolve(appConfig.distDir, 'assets');
      const target = path.resolve(assetsRoot, relPath);
      if (target.startsWith(assetsRoot + path.sep) && fs.existsSync(target) && fs.statSync(target).isFile()) {
        res.sendFile(target);
        return;
      }
    }
    next();
  };

  const sendProductionIndex: express.RequestHandler = (_req, res) => {
    const indexPath = path.join(appConfig.distDir, 'index.html');
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    res.setHeader('Pragma', 'no-cache');
    if (!fs.existsSync(indexPath)) {
      res.status(503).type('text/plain').send('Frontend build belum tersedia. Jalankan npm run build.');
      return;
    }
    try {
      let html = fs.readFileSync(indexPath, 'utf-8');
      html = html
        .replace(/(href|src)="\.\/assets\//g, '$1="/assets/')
        .replace(/(href|src)="\.\/src\/assets\//g, '$1="/src/assets/');
      if (!html.includes('name="app-base"')) {
        html = html.replace(
          '</head>',
          '    <meta name="app-base" content="/" />\n  </head>'
        );
      }
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.send(html);
    } catch {
      res.sendFile(indexPath);
    }
  };

  const httpServer = http.createServer(app);

  if (appConfig.serveStaticDist) {
    app.use(express.static(appConfig.distDir, { maxAge: '7d' }));
    app.use('/src/assets', express.static(path.resolve(process.cwd(), 'src', 'assets'), { maxAge: '1d' }));
    app.use(serveNestedSpaAssets);
    app.get('*', sendProductionIndex);
  } else if (!appConfig.isDevRuntime) {
    const staticMiddleware = express.static(appConfig.distDir, { maxAge: '7d' });
    app.use(async (req, res, next) => {
      try {
        await ensureDistBuilt();
        staticMiddleware(req, res, next);
      } catch (err) {
        next(err);
      }
    });
    app.use('/src/assets', express.static(path.resolve(process.cwd(), 'src', 'assets'), { maxAge: '1d' }));
    app.use(async (req, res, next) => {
      try {
        await ensureDistBuilt();
        serveNestedSpaAssets(req, res, next);
      } catch (err) {
        next(err);
      }
    });
    app.get('*', async (req, res, next) => {
      try {
        await ensureDistBuilt();
        sendProductionIndex(req, res, next);
      } catch (err) {
        next(err);
      }
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const disableHmr = process.env.DISABLE_HMR === 'true' || appConfig.mode === 'hosting';
    const vite = await createViteServer({
      plugins: disableHmr
        ? [
            {
              name: 'disable-vite-hmr-websocket-client',
              enforce: 'post',
              transform(code: string, id: string) {
                const cleanId = id.split('?')[0].replace(/\\/g, '/');
                if (!cleanId.endsWith('/vite/dist/client/client.mjs')) {
                  return null;
                }
                const nextCode = code
                  .replace(/console\.debug\(\s*["']\[vite\] connecting\.\.\.["']\s*\);?/g, '/* [vite] HMR disabled */')
                  .replace(
                    /createWebSocketModuleRunnerTransport\(\{\s*createConnection:\s*\(\)\s*=>\s*new WebSocket\([^\n]+\),\s*pingInterval:[^\n]+\s*\}\)/g,
                    '({ async connect() {}, async disconnect() {}, send() {} })',
                  )
                  .replace(
                    /createConnection:\s*\(\)\s*=>\s*new WebSocket\([^\n]+\)/g,
                    'createConnection: () => ({ readyState: 1, OPEN: 1, addEventListener() {}, removeEventListener() {}, send() {}, close() {} })',
                  );
                if (nextCode === code) {
                  return null;
                }
                return { code: nextCode, map: null };
              },
            },
          ]
        : [],
      server: {
        middlewareMode: true,
        allowedHosts: true,
        ws: disableHmr ? false : undefined,
        hmr: disableHmr ? false : { server: httpServer },
        watch: disableHmr
          ? null
          : {
              ignored: ['**/data/**', '**/dist/**', '**/public_build/**', '**/ruangkelas.sql', '**/.git/**'],
            },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.use((err: unknown, req: express.Request, res: express.Response, _next: express.NextFunction) => {
    console.error('Unhandled request error:', req.method, req.originalUrl, err);
    if (res.headersSent) return;
    const message =
      err instanceof Error
        ? sanitizeDbErrorMessage(err.message)
        : 'Terjadi kesalahan pada server.';
    if (req.originalUrl.startsWith('/api')) {
      res.status(500).json({ error: message });
      return;
    }
    res.status(500).type('text/plain').send(`Server error: ${message}`);
  });

  httpServer.listen(PORT, appConfig.host, () => {
    console.log(
      `[RuangKelas] Mode: ${appConfig.mode} | DB: ${getActiveDatabaseDriver()} | Listening on http://${appConfig.host}:${PORT}`
    );
    if (!appConfig.isDevRuntime && !appConfig.serveStaticDist) {
      void ensureDistBuilt().catch((err) => {
        console.error('Background frontend build deferred (will retry on first request):', err);
      });
    }
    void ensureDatabaseSeeded().catch((err) => {
      console.error('Initial database seed deferred (will retry on incoming requests):', err);
    });
  });
}

process.on('unhandledRejection', (reason) => {
  console.error('Unhandled promise rejection:', reason);
});

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
