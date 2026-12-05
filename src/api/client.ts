import type {
  AttendanceRecord,
  AttendanceStatus,
  AuthStatus,
  AuthUser,
  BackupPayload,
  BackupSnapshotMeta,
  BackupSummary,
  CashTransaction,
  CashType,
  ClassDatabase,
  ClassSettings,
  DueStatus,
  Gender,
  MonthlyDueRecord,
  RestoreResult,
  Student,
  UserRole,
} from '../shared/types';
import { getAppBasePath, resolveAppUrl, setPhpQueryFallbackActive } from '../utils/formatters';

// Hold Bearer session token strictly in JS memory (never localStorage/sessionStorage)
let authToken: string | null = null;
let onUnauthorizedHandler: (() => void) | null = null;
let usePhpQueryFallback = false;

export function setAuthToken(token: string | null): void {
  authToken = token;
}

export function setOnUnauthorized(handler: (() => void) | null): void {
  onUnauthorizedHandler = handler;
}

export class ApiError extends Error {
  status: number;
  code?: string;
  studentName?: string;

  constructor(message: string, status: number, code?: string, studentName?: string) {
    super(message);
    this.status = status;
    this.code = code;
    this.studentName = studentName;
  }
}

async function apiRequest<T>(url: string, options?: RequestInit): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((options?.headers as Record<string, string>) || {}),
  };
  if (authToken) {
    headers.Authorization = `Bearer ${authToken}`;
    headers['X-Auth-Token'] = authToken;
  }

  const buildPhpFallbackUrls = (apiUrl: string): string[] => {
    const route = apiUrl.slice(4);
    const resolvedPrimary = resolveAppUrl(apiUrl);
    const apiIdx = resolvedPrimary.lastIndexOf('/api/');
    const prefix = apiIdx >= 0 ? resolvedPrimary.slice(0, apiIdx) : getAppBasePath();
    const candidates = [`${prefix}/api/index.php?route=${encodeURIComponent(route)}`];
    // Fallback if dist/ was mounted without basePath resolution and api/ resides at parent or root
    if (prefix !== '') {
      candidates.push(`/api/index.php?route=${encodeURIComponent(route)}`);
    } else if (/\/(?:dist|public_build)(?:\/|$)/i.test(window.location.pathname)) {
      candidates.push(`../api/index.php?route=${encodeURIComponent(route)}`);
    }
    return Array.from(new Set(candidates));
  };

  const targetUrl =
    usePhpQueryFallback && url.startsWith('/api/')
      ? buildPhpFallbackUrls(url)[0]
      : resolveAppUrl(url);

  let res: Response | null = null;
  let primaryFetchError: unknown = null;

  try {
    res = await fetch(targetUrl, {
      ...options,
      headers,
    });
  } catch (err) {
    primaryFetchError = err;
  }

  const primaryType = res?.headers.get('content-type') || '';
  const needsPhpFallback =
    url.startsWith('/api/') &&
    !usePhpQueryFallback &&
    (res === null || !primaryType.includes('application/json'));

  if (needsPhpFallback) {
    for (const fallbackUrl of buildPhpFallbackUrls(url)) {
      try {
        const retryRes = await fetch(fallbackUrl, {
          ...options,
          headers,
        });
        const retryType = retryRes.headers.get('content-type') || '';
        if (retryType.includes('application/json')) {
          usePhpQueryFallback = true;
          setPhpQueryFallbackActive(true);
          res = retryRes;
          primaryFetchError = null;
          break;
        }
        if (res === null) {
          res = retryRes;
        }
      } catch {
        // Try next candidate
      }
    }
  }

  if (res === null) {
    const errMsg =
      primaryFetchError instanceof Error
        ? primaryFetchError.message
        : 'Tidak dapat terhubung ke server API.';
    throw new ApiError(errMsg, 0);
  }

  const finalContentType = (res.headers.get('content-type') || '').toLowerCase();
  let data: Record<string, unknown> = {};
  let rawText = '';
  let parsedValidJson = false;

  try {
    rawText = await res.text();
    try {
      const parsed = JSON.parse(rawText);
      if (parsed && typeof parsed === 'object') {
        data = parsed as Record<string, unknown>;
        parsedValidJson = true;
      }
    } catch {
      const jsonStart = rawText.indexOf('{');
      const jsonEnd = rawText.lastIndexOf('}');
      if (jsonStart >= 0 && jsonEnd > jsonStart) {
        const parsed = JSON.parse(rawText.slice(jsonStart, jsonEnd + 1));
        if (parsed && typeof parsed === 'object') {
          data = parsed as Record<string, unknown>;
          parsedValidJson = true;
        }
      } else if (rawText && !rawText.trim().startsWith('<') && rawText.length < 240) {
        data = { error: rawText.trim() };
      }
    }
  } catch {
    // Ignore body read error
  }

  if (!res.ok) {
    if (res.status === 401 && authToken && onUnauthorizedHandler) {
      authToken = null;
      onUnauthorizedHandler();
    }
    const errBody = data as { error?: string; message?: string; code?: string; studentName?: string };
    const errorMsg =
      errBody.error ||
      errBody.message ||
      (rawText.includes('<?php')
        ? 'Server hosting belum mengeksekusi PHP (/api/index.php). Aktifkan PHP atau jalankan server Node.js.'
        : `Permintaan gagal diproses (HTTP ${res.status}).`);

    throw new ApiError(
      errorMsg,
      res.status,
      errBody.code,
      errBody.studentName
    );
  }

  if (
    res.status !== 204 &&
    !parsedValidJson &&
    !finalContentType.includes('application/json')
  ) {
    const msg = rawText.includes('<?php')
      ? 'Server hosting belum mengeksekusi PHP (/api/index.php). Aktifkan modul PHP atau jalankan server Node.js.'
      : 'Endpoint API tidak mengembalikan JSON (server mengembalikan halaman HTML). Pastikan file /api/index.php terunggah atau backend aktif.';
    throw new ApiError(msg, 502);
  }

  return data as T;
}

export const classApi = {
  getAuthStatus: () => apiRequest<AuthStatus>('/api/auth/status'),

  setupAdminPassword: (password: string) =>
    apiRequest<{ token: string; user: AuthUser }>('/api/auth/admin-setup', {
      method: 'POST',
      body: JSON.stringify({ password }),
    }),

  setupStudentPassword: (payload: { nis: string; password: string }) =>
    apiRequest<{ token: string; user: AuthUser }>('/api/auth/student-setup', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  login: (payload: { role: UserRole; nis?: string; password: string }) =>
    apiRequest<{ token: string; user: AuthUser }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  me: () => apiRequest<{ user: AuthUser }>('/api/auth/me'),

  changeAdminPassword: (payload: { currentPassword: string; newPassword: string }) =>
    apiRequest<{ updated: boolean }>('/api/auth/change-admin-password', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  adminActivateStudent: (payload: { studentId: string; password: string }) =>
    apiRequest<{ updated: boolean; studentName: string }>('/api/admin/activate-student', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  bootstrap: () => apiRequest<ClassDatabase>('/api/bootstrap'),

  updateSettings: (payload: Partial<ClassSettings>) =>
    apiRequest<ClassSettings>('/api/settings', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  addStudent: (payload: {
    name: string;
    absenNo?: number;
    nis?: string;
    gender: Gender;
    phone?: string;
    parentPhone?: string;
    role?: string;
    avatarUrl?: string;
  }) =>
    apiRequest<Student>('/api/students', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateStudent: (
    id: string,
    payload: {
      name: string;
      absenNo: number;
      nis: string;
      gender: Gender;
      phone?: string;
      parentPhone?: string;
      role?: string;
      avatarUrl?: string;
    }
  ) =>
    apiRequest<Student>(`/api/students/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  deleteStudent: (id: string) =>
    apiRequest<{ deleted: string }>(`/api/students/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  resetStudentPassword: (id: string) =>
    apiRequest<{ reset: string }>(
      `/api/students/${encodeURIComponent(id)}/reset-password`,
      {
        method: 'POST',
      }
    ),

  addCashTransaction: (payload: {
    date: string;
    type: CashType;
    category: string;
    description: string;
    amount: number;
    studentId?: string;
    dueMonth?: string;
    dueWeek?: number;
    recordedBy?: string;
  }) =>
    apiRequest<CashTransaction>('/api/cash-transactions', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  deleteCashTransaction: (id: string) =>
    apiRequest<{ deleted: string }>(`/api/cash-transactions/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  deleteAllCashTransactions: () =>
    apiRequest<{
      deletedAll: boolean;
      deletedCount: number;
      deletedMasukCount: number;
      deletedKeluarCount: number;
    }>('/api/cash-transactions', {
      method: 'DELETE',
    }),

  ensureMonthDues: (month: string) =>
    apiRequest<MonthlyDueRecord[]>('/api/monthly-dues/ensure-month', {
      method: 'POST',
      body: JSON.stringify({ month }),
    }),

  toggleDueStatus: (payload: {
    month: string;
    studentId: string;
    status: DueStatus;
    recordToCash: boolean;
    paidAt?: string;
  }) =>
    apiRequest<{ due: MonthlyDueRecord; createdCashTx?: CashTransaction }>(
      '/api/monthly-dues/toggle',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    ),

  toggleDueWeek: (payload: {
    month: string;
    studentId: string;
    weekNumber: number;
    paid: boolean;
    paidAt?: string;
  }) =>
    apiRequest<{ due: MonthlyDueRecord; cashTransactions: CashTransaction[] }>(
      '/api/monthly-dues/toggle-week',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    ),

  sendDueReminders: (payload: { month: string; studentIds?: string[] }) =>
    apiRequest<{ updatedCount: number; updatedDues: MonthlyDueRecord[] }>(
      '/api/monthly-dues/remind',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    ),

  uploadProof: (payload: {
    fileName: string;
    mimeType: string;
    dataBase64: string;
  }) =>
    apiRequest<{ url: string; fileName: string; mimeType: string }>('/api/uploads', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  saveAttendance: (payload: {
    date: string;
    studentId: string;
    status: AttendanceStatus;
    reason?: string;
    proofUrl?: string;
    proofFileName?: string;
    proofMimeType?: string;
  }) =>
    apiRequest<AttendanceRecord>('/api/attendance', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  bulkMarkPresent: (date: string) =>
    apiRequest<{ createdCount: number; created: AttendanceRecord[] }>(
      '/api/attendance/bulk-present',
      {
        method: 'POST',
        body: JSON.stringify({ date }),
      }
    ),

  deleteAttendance: (id: string) =>
    apiRequest<{ deleted: string }>(`/api/attendance/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  deleteAllAttendance: () =>
    apiRequest<{
      deletedAll: boolean;
      deletedCount: number;
      deletedAbsentCount: number;
    }>('/api/attendance', {
      method: 'DELETE',
    }),

  exportBackup: () => apiRequest<BackupPayload>('/api/backup'),

  exportSqlBackup: () =>
    apiRequest<{ fileName: string; sql: string; summary: BackupSummary }>('/api/backup/sql'),

  listBackups: () => apiRequest<{ snapshots: BackupSnapshotMeta[] }>('/api/backups'),

  createBackupSnapshot: () =>
    apiRequest<{ snapshot: BackupSnapshotMeta }>('/api/backups', {
      method: 'POST',
    }),

  downloadBackupSnapshot: (id: string) =>
    apiRequest<BackupPayload>(`/api/backups/${encodeURIComponent(id)}`),

  deleteBackupSnapshot: (id: string) =>
    apiRequest<{ deleted: string }>(`/api/backups/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  restoreFromSnapshot: (
    id: string,
    options?: { preserveCurrentAdminPassword?: boolean; restoreUploads?: boolean }
  ) =>
    apiRequest<RestoreResult>(`/api/backups/${encodeURIComponent(id)}/restore`, {
      method: 'POST',
      body: JSON.stringify(options ?? {}),
    }),

  restoreFromBackupPayload: (payload: {
    backup: unknown;
    preserveCurrentAdminPassword?: boolean;
    restoreUploads?: boolean;
  }) =>
    apiRequest<RestoreResult>('/api/restore', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
};
