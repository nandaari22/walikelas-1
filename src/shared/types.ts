export type Gender = 'L' | 'P';

export type AttendanceStatus = 'hadir' | 'sakit' | 'izin' | 'alpha';

export type CashType = 'masuk' | 'keluar';

export type DueStatus = 'lunas' | 'belum_lunas';

export interface Student {
  id: string;
  absenNo: number;
  nis: string;
  name: string;
  gender: Gender;
  phone: string;
  parentPhone: string;
  role?: string;
  avatarUrl?: string;
  hasPassword?: boolean;
}

export interface CashTransaction {
  id: string;
  date: string; // YYYY-MM-DD
  type: CashType;
  category: string;
  description: string;
  amount: number;
  studentId?: string;
  dueMonth?: string; // YYYY-MM
  dueWeek?: number;
  recordedBy: string;
  createdAt: string;
}

export interface MonthlyDueRecord {
  id: string;
  month: string; // YYYY-MM
  studentId: string;
  amount: number;
  status: DueStatus;
  paidWeeks?: number[];
  paidAt?: string;
  lastRemindedAt?: string;
  reminderCount: number;
  note?: string;
}

export interface AttendanceRecord {
  id: string;
  date: string; // YYYY-MM-DD
  studentId: string;
  status: AttendanceStatus;
  reason?: string;
  proofUrl?: string;
  proofFileName?: string;
  proofMimeType?: string;
  recordedAt: string;
}

export interface ClassSettings {
  className: string;
  schoolName: string;
  academicYear: string;
  homeroomTeacher: string;
  homeroomAvatarUrl?: string;
  treasurerName: string;
  monthlyDueAmount: number;
  dueDayOfMonth: number;
  reminderTemplate: string;
  schoolLogoUrl?: string;
  websiteIconUrl?: string;
}

export type UserRole = 'admin' | 'siswa';

export interface AuthUser {
  role: UserRole;
  displayName: string;
  studentId?: string;
  nis?: string;
  absenNo?: number;
}

export interface AuthStatus {
  adminConfigured: boolean;
  envAdminActive: boolean;
  className: string;
  schoolName: string;
  academicYear: string;
}

export interface ClassAuthStore {
  adminPasswordHash?: string;
  studentPasswordHashes: Record<string, string>;
}

export interface ClassDatabase {
  settings: ClassSettings;
  students: Student[];
  cashTransactions: CashTransaction[];
  monthlyDues: MonthlyDueRecord[];
  attendanceRecords: AttendanceRecord[];
  auth?: ClassAuthStore;
}

export interface BackupUploadItem {
  fileName: string;
  dataBase64: string;
}

export interface BackupSummary {
  students: number;
  cashTransactions: number;
  monthlyDues: number;
  attendanceRecords: number;
  uploads: number;
}

export interface BackupPayload {
  format: 'ruangkelas-backup';
  version: 1;
  exportedAt: string;
  dbDriver: string;
  summary: BackupSummary;
  data: ClassDatabase & {
    detailBulan?: Record<string, unknown>;
  };
  uploads?: BackupUploadItem[];
}

export interface BackupSnapshotMeta {
  id: string;
  fileName: string;
  createdAt: string;
  reason: 'manual' | 'auto-pre-restore';
  className: string;
  schoolName: string;
  sizeBytes: number;
  summary: BackupSummary;
}

export interface RestoreResult {
  restored: true;
  preRestoreBackupId?: string | null;
  summary: BackupSummary;
}


