import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart3,
  Bell,
  Camera,
  DatabaseBackup,
  Eye,
  EyeOff,
  FileWarning,
  Image,
  KeyRound,
  Lock,
  LogOut,
  Menu,
  RefreshCw,
  ShieldCheck,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { classApi, setAuthToken, setOnUnauthorized } from './api/client';
import { AvatarCircle, AvatarPicker } from './components/AvatarField';
import type { AppSection } from './components/DashboardView';
import { resolveAppUrl } from './utils/formatters';

const LoginView = lazy(() =>
  import('./components/LoginView').then((m) => ({ default: m.LoginView }))
);
const DashboardView = lazy(() =>
  import('./components/DashboardView').then((m) => ({ default: m.DashboardView }))
);
const CashLedgerView = lazy(() =>
  import('./components/CashLedgerView').then((m) => ({ default: m.CashLedgerView }))
);
const MonthlyDuesView = lazy(() =>
  import('./components/MonthlyDuesView').then((m) => ({ default: m.MonthlyDuesView }))
);
const AbsenceReportView = lazy(() =>
  import('./components/AbsenceReportView').then((m) => ({ default: m.AbsenceReportView }))
);
const ClassStudentsView = lazy(() =>
  import('./components/ClassStudentsView').then((m) => ({ default: m.ClassStudentsView }))
);
const BackupRestoreView = lazy(() =>
  import('./components/BackupRestoreView').then((m) => ({ default: m.BackupRestoreView }))
);
const ProofModal = lazy(() =>
  import('./components/ProofModal').then((m) => ({ default: m.ProofModal }))
);
const StudentDetailModal = lazy(() =>
  import('./components/StudentDetailModal').then((m) => ({ default: m.StudentDetailModal }))
);
import type {
  AttendanceRecord,
  AuthStatus,
  AuthUser,
  CashTransaction,
  ClassDatabase,
  ClassSettings,
  MonthlyDueRecord,
  Student,
} from './shared/types';

const NAV_ITEMS: Array<{
  id: AppSection;
  label: string;
  breadcrumb: string;
  icon: typeof BarChart3;
  activeBg: string;
  iconBg: string;
  iconColor: string;
}> = [
  {
    id: 'dashboard',
    label: 'Analitik',
    breadcrumb: 'Dashboard Analitik Wali Kelas',
    icon: BarChart3,
    activeBg: 'bg-sky-600 text-white',
    iconBg: 'bg-sky-500/20',
    iconColor: 'text-sky-300',
  },
  {
    id: 'cash',
    label: 'Kas Kelas',
    breadcrumb: 'Laporan Kas Harian & Rekap',
    icon: Wallet,
    activeBg: 'bg-emerald-600 text-white',
    iconBg: 'bg-emerald-500/20',
    iconColor: 'text-emerald-300',
  },
  {
    id: 'dues',
    label: 'Tagihan',
    breadcrumb: 'Daftar Tagihan Kas Siswa',
    icon: Bell,
    activeBg: 'bg-amber-600 text-white',
    iconBg: 'bg-amber-500/20',
    iconColor: 'text-amber-300',
  },
  {
    id: 'absences',
    label: 'Absensi',
    breadcrumb: 'Absensi & Rekap Kehadiran',
    icon: FileWarning,
    activeBg: 'bg-rose-600 text-white',
    iconBg: 'bg-rose-500/20',
    iconColor: 'text-rose-300',
  },
  {
    id: 'students',
    label: 'Kelas & Siswa',
    breadcrumb: 'Data Kelas & Data Siswa',
    icon: Users,
    activeBg: 'bg-violet-600 text-white',
    iconBg: 'bg-violet-500/20',
    iconColor: 'text-violet-300',
  },
  {
    id: 'backup',
    label: 'Backup & Restore',
    breadcrumb: 'Backup & Restore Data Aplikasi',
    icon: DatabaseBackup,
    activeBg: 'bg-indigo-600 text-white',
    iconBg: 'bg-indigo-500/20',
    iconColor: 'text-indigo-300',
  },
];

export default function App() {
  const [authStatus, setAuthStatus] = useState<AuthStatus | null>(null);
  const [authUser, setAuthUser] = useState<AuthUser | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);

  const [db, setDb] = useState<ClassDatabase | null>(null);
  const [loading, setLoading] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [activeSection, setActiveSection] = useState<AppSection>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const lastSyncRef = useRef<number>(0);
  const syncInFlightRef = useRef<boolean>(false);

  // Modals
  const [inspectedProof, setInspectedProof] = useState<AttendanceRecord | null>(null);
  const [selectedStudent, setSelectedStudent] = useState<Student | null>(null);
  const [showProfileModal, setShowProfileModal] = useState(false);
  const [profileModalTab, setProfileModalTab] = useState<'profile' | 'branding' | 'students-auth' | 'password'>('profile');
  const [draftTeacherName, setDraftTeacherName] = useState('');
  const [draftTeacherAvatar, setDraftTeacherAvatar] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);

  // Student account activation state
  const [selectedStudentForActivation, setSelectedStudentForActivation] = useState('');
  const [studentActivationPassword, setStudentActivationPassword] = useState('');
  const [showStudentActivationPass, setShowStudentActivationPass] = useState(false);
  const [activatingStudent, setActivatingStudent] = useState(false);
  const [studentActivationError, setStudentActivationError] = useState<string | null>(null);
  const [studentActivationSuccess, setStudentActivationSuccess] = useState<string | null>(null);

  // School logo & website icon branding state
  const [draftSchoolLogo, setDraftSchoolLogo] = useState('');
  const [draftWebsiteIcon, setDraftWebsiteIcon] = useState('');
  const [savingBranding, setSavingBranding] = useState(false);
  const [brandingSuccess, setBrandingSuccess] = useState<string | null>(null);
  const [brandingError, setBrandingError] = useState<string | null>(null);

  // Admin password change state
  const [currentAdminPass, setCurrentAdminPass] = useState('');
  const [newAdminPass, setNewAdminPass] = useState('');
  const [confirmAdminPass, setConfirmAdminPass] = useState('');
  const [showAdminPassFields, setShowAdminPassFields] = useState(false);
  const [savingAdminPass, setSavingAdminPass] = useState(false);
  const [adminPassError, setAdminPassError] = useState<string | null>(null);
  const [adminPassSuccess, setAdminPassSuccess] = useState<string | null>(null);

  const applyBootstrapData = useCallback((data: ClassDatabase) => {
    setDb(data);
    lastSyncRef.current = Date.now();
    setAuthStatus((prev) =>
      prev
        ? {
            ...prev,
            className: data.settings.className,
            schoolName: data.settings.schoolName,
            academicYear: data.settings.academicYear,
          }
        : prev
    );
    setAuthUser((prev) =>
      prev && prev.role === 'admin'
        ? { ...prev, displayName: data.settings.homeroomTeacher }
        : prev
    );
    setSelectedStudent((curr) => {
      if (!curr) return null;
      return data.students.find((s) => s.id === curr.id) ?? null;
    });
  }, []);

  const loadBootstrap = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const data = await classApi.bootstrap();
      applyBootstrapData(data);
    } catch (err) {
      setLoadError(
        err instanceof Error ? err.message : 'Gagal memuat data kelas dari server.'
      );
    } finally {
      setLoading(false);
    }
  }, [applyBootstrapData]);

  const refreshBootstrapSilently = useCallback(async () => {
    if (!authUser || syncInFlightRef.current) return;
    syncInFlightRef.current = true;
    setSyncing(true);
    try {
      const data = await classApi.bootstrap();
      applyBootstrapData(data);
    } catch {
      // Abaikan kegagalan sinkronisasi latar belakang; state aktif tetap dipertahankan
    } finally {
      syncInFlightRef.current = false;
      setSyncing(false);
    }
  }, [authUser, applyBootstrapData]);

  const loadAuthStatus = useCallback(async () => {
    setAuthLoading(true);
    setAuthError(null);
    let lastErr: unknown;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const status = await classApi.getAuthStatus();
        setAuthStatus(status);
        setAuthLoading(false);
        return;
      } catch (err) {
        lastErr = err;
        const isClientError =
          err && typeof err === 'object' && 'status' in err && typeof (err as { status: unknown }).status === 'number'
            ? (err as { status: number }).status >= 400 && (err as { status: number }).status < 500
            : false;
        if (isClientError || attempt >= 2) break;
        await new Promise((resolve) => setTimeout(resolve, 1200 * (attempt + 1)));
      }
    }
    setAuthError(
      lastErr instanceof Error ? lastErr.message : 'Gagal terhubung ke layanan autentikasi.'
    );
    setAuthLoading(false);
  }, []);

  useEffect(() => {
    setOnUnauthorized(() => {
      setAuthUser(null);
      setDb(null);
      setShowProfileModal(false);
      setSelectedStudent(null);
      setInspectedProof(null);
    });
    loadAuthStatus();
    return () => setOnUnauthorized(null);
  }, [loadAuthStatus]);

  // Automatically refresh database snapshot when window regains focus or visibility (throttled 45s)
  useEffect(() => {
    if (!authUser) return;
    const maybeSync = () => {
      if (document.visibilityState === 'hidden') return;
      if (Date.now() - lastSyncRef.current < 45000) return;
      void refreshBootstrapSilently();
    };
    window.addEventListener('focus', maybeSync);
    document.addEventListener('visibilitychange', maybeSync);
    return () => {
      window.removeEventListener('focus', maybeSync);
      document.removeEventListener('visibilitychange', maybeSync);
    };
  }, [authUser, refreshBootstrapSilently]);

  // Synchronize document title & favicon with configured class/school settings
  useEffect(() => {
    const className = db?.settings.className || authStatus?.className;
    const schoolName = db?.settings.schoolName || authStatus?.schoolName;
    if (className && schoolName) {
      document.title = `${className} — ${schoolName} | RuangKelas`;
    }
    const existingLink: HTMLLinkElement | null = document.querySelector("link[rel*='icon']");
    if (db?.settings.websiteIconUrl) {
      const link = existingLink ?? document.createElement('link');
      link.rel = 'icon';
      link.href = resolveAppUrl(db.settings.websiteIconUrl);
      if (!existingLink) {
        document.head.appendChild(link);
      }
    } else if (existingLink && db) {
      existingLink.removeAttribute('href');
    }
  }, [db, authStatus?.className, authStatus?.schoolName]);

  const handleAuthenticated = useCallback(
    (_token: string, user: AuthUser) => {
      setAuthUser(user);
      setActiveSection('dashboard');
      loadBootstrap();
    },
    [loadBootstrap]
  );

  const handleLogout = useCallback(() => {
    setAuthToken(null);
    setAuthUser(null);
    setDb(null);
    setShowProfileModal(false);
    setSelectedStudent(null);
    setInspectedProof(null);
    setMobileMenuOpen(false);
    setActiveSection('dashboard');
    loadAuthStatus();
  }, [loadAuthStatus]);

  const studentMap = useMemo(
    () => new Map((db?.students || []).map((s) => [s.id, s])),
    [db?.students]
  );

  const navigateToSection = useCallback(
    (nextSection: AppSection) => {
      setActiveSection(nextSection);
      setMobileMenuOpen(false);
      if (Date.now() - lastSyncRef.current >= 25000) {
        void refreshBootstrapSilently();
      }
    },
    [refreshBootstrapSilently]
  );

  const handleTransactionAdded = useCallback(
    (tx: CashTransaction) => {
      setDb((prev) =>
        prev
          ? { ...prev, cashTransactions: [...prev.cashTransactions, tx] }
          : prev
      );
      void refreshBootstrapSilently();
    },
    [refreshBootstrapSilently]
  );

  const handleTransactionDeleted = useCallback(
    (id: string) => {
      setDb((prev) =>
        prev
          ? {
              ...prev,
              cashTransactions: prev.cashTransactions.filter((t) => t.id !== id),
            }
          : prev
      );
      void refreshBootstrapSilently();
    },
    [refreshBootstrapSilently]
  );

  const handleAllTransactionsDeleted = useCallback(() => {
    setDb((prev) =>
      prev
        ? {
            ...prev,
            cashTransactions: [],
          }
        : prev
    );
    void refreshBootstrapSilently();
  }, [refreshBootstrapSilently]);

  const handleDuesUpdated = useCallback(
    (updated: MonthlyDueRecord[], replacedCashTransactions?: CashTransaction[]) => {
      setDb((prev) => {
        if (!prev) return prev;
        const map = new Map(prev.monthlyDues.map((d) => [d.id, d]));
        for (const u of updated) {
          map.set(u.id, u);
        }
        return {
          ...prev,
          monthlyDues: Array.from(map.values()),
          cashTransactions: replacedCashTransactions ?? prev.cashTransactions,
        };
      });
    },
    []
  );

  const handleSettingsUpdated = useCallback(
    (settings: ClassSettings) => {
      setDb((prev) => (prev ? { ...prev, settings } : prev));
      setAuthStatus((prev) =>
        prev
          ? {
              ...prev,
              className: settings.className,
              schoolName: settings.schoolName,
              academicYear: settings.academicYear,
            }
          : prev
      );
      setAuthUser((prev) =>
        prev && prev.role === 'admin'
          ? { ...prev, displayName: settings.homeroomTeacher }
          : prev
      );
      void refreshBootstrapSilently();
    },
    [refreshBootstrapSilently]
  );

  const handleAttendanceSaved = useCallback(
    (record: AttendanceRecord) => {
      setDb((prev) => {
        if (!prev) return prev;
        const idx = prev.attendanceRecords.findIndex(
          (r) => r.date === record.date && r.studentId === record.studentId
        );
        const next = [...prev.attendanceRecords];
        if (idx >= 0) next[idx] = record;
        else next.push(record);
        return { ...prev, attendanceRecords: next };
      });
      void refreshBootstrapSilently();
    },
    [refreshBootstrapSilently]
  );

  const handleAttendanceDeleted = useCallback(
    (id: string) => {
      setDb((prev) =>
        prev
          ? {
              ...prev,
              attendanceRecords: prev.attendanceRecords.filter((r) => r.id !== id),
            }
          : prev
      );
      void refreshBootstrapSilently();
    },
    [refreshBootstrapSilently]
  );

  const handleAllAttendanceDeleted = useCallback(() => {
    setDb((prev) =>
      prev
        ? {
            ...prev,
            attendanceRecords: [],
          }
        : prev
    );
    void refreshBootstrapSilently();
  }, [refreshBootstrapSilently]);

  const handleStudentAdded = useCallback(
    (student: Student) => {
      setDb((prev) => {
        if (!prev) return prev;
        const nextStudents = [...prev.students, student].sort(
          (a, b) => a.absenNo - b.absenNo
        );
        const existingMonths = Array.from(new Set(prev.monthlyDues.map((d) => d.month)));
        const newDues: MonthlyDueRecord[] = existingMonths.map((m) => ({
          id: `due-${m}-${student.id}`,
          month: m,
          studentId: student.id,
          amount: prev.settings.monthlyDueAmount,
          status: 'belum_lunas',
          reminderCount: 0,
        }));
        return {
          ...prev,
          students: nextStudents,
          monthlyDues: [...prev.monthlyDues, ...newDues],
        };
      });
      void refreshBootstrapSilently();
    },
    [refreshBootstrapSilently]
  );

  const handleStudentUpdated = useCallback(
    (student: Student) => {
      setDb((prev) =>
        prev
          ? {
              ...prev,
              students: prev.students
                .map((s) => (s.id === student.id ? student : s))
                .sort((a, b) => a.absenNo - b.absenNo),
            }
          : prev
      );
      setSelectedStudent((curr) => (curr && curr.id === student.id ? student : curr));
      void refreshBootstrapSilently();
    },
    [refreshBootstrapSilently]
  );

  const handleStudentDeleted = useCallback(
    (id: string) => {
      setDb((prev) =>
        prev
          ? {
              ...prev,
              students: prev.students.filter((s) => s.id !== id),
              monthlyDues: prev.monthlyDues.filter((d) => d.studentId !== id),
              attendanceRecords: prev.attendanceRecords.filter((r) => r.studentId !== id),
            }
          : prev
      );
      setSelectedStudent((curr) => (curr && curr.id === id ? null : curr));
      void refreshBootstrapSilently();
    },
    [refreshBootstrapSilently]
  );

  const openProfileModal = (
    initialTab: 'profile' | 'branding' | 'students-auth' | 'password' = 'profile'
  ) => {
    if (db) {
      setDraftTeacherName(db.settings.homeroomTeacher);
      setDraftTeacherAvatar(db.settings.homeroomAvatarUrl || '');
      setDraftSchoolLogo(db.settings.schoolLogoUrl || '');
      setDraftWebsiteIcon(db.settings.websiteIconUrl || '');
    }
    setProfileModalTab(initialTab);
    setBrandingSuccess(null);
    setBrandingError(null);
    setSelectedStudentForActivation('');
    setStudentActivationPassword('');
    setShowStudentActivationPass(false);
    setStudentActivationError(null);
    setStudentActivationSuccess(null);
    setCurrentAdminPass('');
    setNewAdminPass('');
    setConfirmAdminPass('');
    setShowAdminPassFields(false);
    setAdminPassError(null);
    setAdminPassSuccess(null);
    setShowProfileModal(true);
  };

  const handleSaveTeacherProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingProfile(true);
    try {
      const updated = await classApi.updateSettings({
        homeroomTeacher: draftTeacherName.trim(),
        homeroomAvatarUrl: draftTeacherAvatar,
      });
      handleSettingsUpdated(updated);
      setShowProfileModal(false);
    } finally {
      setSavingProfile(false);
    }
  };

  const handleSaveBranding = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingBranding(true);
    setBrandingError(null);
    setBrandingSuccess(null);
    try {
      const updated = await classApi.updateSettings({
        schoolLogoUrl: draftSchoolLogo.trim(),
        websiteIconUrl: draftWebsiteIcon.trim(),
      });
      handleSettingsUpdated(updated);
      setBrandingSuccess('Logo sekolah dan ikon website berhasil disimpan.');
    } catch (err) {
      setBrandingError(
        err instanceof Error ? err.message : 'Gagal memperbarui logo sekolah dan ikon website.'
      );
    } finally {
      setSavingBranding(false);
    }
  };

  const handleChangeAdminPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setAdminPassError(null);
    setAdminPassSuccess(null);

    if (!currentAdminPass) {
      setAdminPassError('Masukkan kata sandi admin saat ini.');
      return;
    }
    if (newAdminPass.length < 4) {
      setAdminPassError('Kata sandi baru minimal 4 karakter.');
      return;
    }
    if (newAdminPass !== confirmAdminPass) {
      setAdminPassError('Konfirmasi kata sandi baru tidak cocok.');
      return;
    }

    setSavingAdminPass(true);
    try {
      await classApi.changeAdminPassword({
        currentPassword: currentAdminPass,
        newPassword: newAdminPass,
      });
      setCurrentAdminPass('');
      setNewAdminPass('');
      setConfirmAdminPass('');
      setAdminPassSuccess(
        'Kata sandi admin berhasil diperbarui. Gunakan kata sandi baru pada login berikutnya.'
      );
    } catch (err) {
      setAdminPassError(
        err instanceof Error ? err.message : 'Gagal memperbarui kata sandi admin.'
      );
    } finally {
      setSavingAdminPass(false);
    }
  };

  const handleAdminActivateStudent = async (e: React.FormEvent) => {
    e.preventDefault();
    setStudentActivationError(null);
    setStudentActivationSuccess(null);

    if (!selectedStudentForActivation) {
      setStudentActivationError('Pilih nama siswa terlebih dahulu.');
      return;
    }
    if (studentActivationPassword.length < 4) {
      setStudentActivationError('Kata sandi siswa minimal 4 karakter.');
      return;
    }

    setActivatingStudent(true);
    try {
      const res = await classApi.adminActivateStudent({
        studentId: selectedStudentForActivation,
        password: studentActivationPassword,
      });
      setStudentActivationSuccess(
        `Akun siswa ${res.studentName} berhasil diaktifkan / disetel sandinya!`
      );
      setStudentActivationPassword('');
      await loadBootstrap();
    } catch (err) {
      setStudentActivationError(
        err instanceof Error ? err.message : 'Gagal mengaktifkan akun siswa.'
      );
    } finally {
      setActivatingStudent(false);
    }
  };

  const isAdmin = authUser?.role === 'admin';
  const activeNav = NAV_ITEMS.find((n) => n.id === activeSection) || NAV_ITEMS[0];

  if (!authUser) {
    if (authLoading) {
      return (
        <div className="min-h-screen flex items-center justify-center p-6">
          <div className="rounded-2xl border border-indigo-200 bg-white px-8 py-6 text-center shadow-sm">
            <div className="mx-auto h-8 w-8 animate-spin rounded-full border-2 border-indigo-600 border-t-transparent" />
            <p className="mt-3 text-sm font-medium text-slate-700">
              Menyiapkan portal RuangKelas...
            </p>
          </div>
        </div>
      );
    }

    if (authError || !authStatus) {
      return (
        <div className="min-h-screen flex items-center justify-center p-6">
          <div className="max-w-md rounded-2xl border border-rose-200 bg-white p-8 text-center shadow-sm">
            <h2 className="font-display text-lg font-semibold text-slate-900">
              Gagal Memuat Halaman Login
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              {authError || 'Layanan autentikasi belum merespons.'}
            </p>
            <button
              type="button"
              onClick={loadAuthStatus}
              className="mt-4 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
            >
              Coba Lagi
            </button>
          </div>
        </div>
      );
    }

    return (
      <Suspense
        fallback={
          <div className="min-h-screen flex items-center justify-center p-6">
            <div className="h-8 w-8 animate-spin rounded-full border-2 border-indigo-600 border-t-transparent" />
          </div>
        }
      >
        <LoginView
          authStatus={authStatus}
          onAuthenticated={handleAuthenticated}
          onAdminConfigured={() =>
            setAuthStatus((prev) => (prev ? { ...prev, adminConfigured: true } : prev))
          }
        />
      </Suspense>
    );
  }

  const renderSidebarContent = () => (
    <div className="flex h-full flex-col justify-between bg-[#111834] text-slate-100 border-r border-slate-800">
      <div>
        <div className="h-1 w-full classroom-spectrum-bar" />
        <div className="border-b border-white/10 px-6 py-5">
          <div className="flex items-center gap-2.5">
            {db?.settings.schoolLogoUrl ? (
              <img
                src={resolveAppUrl(db.settings.schoolLogoUrl)}
                alt={db?.settings.schoolName || 'Logo Sekolah'}
                width={32}
                height={32}
                decoding="async"
                className="h-8 w-8 rounded-lg object-contain bg-white/10 p-0.5 shadow-xs border border-white/10 shrink-0"
              />
            ) : (
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-sky-400 via-emerald-400 to-amber-400 text-slate-950 font-display text-sm font-bold shadow-xs">
                RK
              </div>
            )}
            <span className="font-display text-lg font-bold tracking-tight text-white whitespace-nowrap">
              RuangKelas
            </span>
          </div>
          <p className="mt-1.5 text-xs text-sky-200/80 truncate">
            {db ? `${db.settings.className} · ${db.settings.schoolName}` : 'Memuat kelas...'}
          </p>
        </div>

        <nav className="px-3 py-4 space-y-1.5" aria-label="Navigasi utama">
          {(isAdmin ? NAV_ITEMS : NAV_ITEMS.filter((n) => n.id !== 'backup')).map((item) => {
            const Icon = item.icon;
            const active = activeSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => navigateToSection(item.id)}
                className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-all whitespace-nowrap ${
                  active
                    ? item.activeBg
                    : 'text-slate-200 hover:bg-white/10 hover:text-white'
                }`}
              >
                <span
                  className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${
                    active ? 'bg-white/20 text-white' : `${item.iconBg} ${item.iconColor}`
                  }`}
                >
                  <Icon className="h-4 w-4" />
                </span>
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="mx-3 mt-2 border-t border-white/10 pt-4 px-1">
          <button
            type="button"
            onClick={() => navigateToSection('students')}
            className="flex w-full items-center justify-between rounded-xl border border-white/10 bg-white/5 px-3.5 py-2.5 text-xs font-medium text-slate-100 hover:bg-white/10 transition-colors"
          >
            <span className="inline-flex items-center gap-2">
              <Users className="h-3.5 w-3.5 text-violet-300" />
              Total Anggota
            </span>
            <span className="font-mono text-amber-300 font-semibold tabular-nums">
              {db?.students.length || 0} Siswa
            </span>
          </button>
        </div>
      </div>

      {/* Account Profile Card & Logout */}
      <div className="border-t border-white/10 p-4 space-y-2.5">
        {isAdmin ? (
          <>
            <button
              type="button"
              onClick={() => {
                openProfileModal('profile');
                setMobileMenuOpen(false);
              }}
              className="group flex w-full items-center justify-between gap-3 rounded-xl bg-white/5 p-2.5 text-left transition-colors hover:bg-white/10"
              title="Klik untuk mengganti profil Wali Kelas atau sandi Admin"
            >
              <div className="flex items-center gap-3 min-w-0">
                <AvatarCircle
                  name={db?.settings.homeroomTeacher || 'Wali Kelas'}
                  src={db?.settings.homeroomAvatarUrl}
                  size="md"
                  darkSurface
                />
                <div className="min-w-0">
                  <p className="truncate text-xs font-semibold text-white">
                    {db?.settings.homeroomTeacher || 'Wali Kelas'}
                  </p>
                  <p className="truncate text-[11px] text-amber-300 font-medium">
                    Admin · Profil & Sandi
                  </p>
                </div>
              </div>
              <Camera className="h-3.5 w-3.5 shrink-0 text-sky-300 transition-colors group-hover:text-amber-300" />
            </button>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => {
                  openProfileModal('branding');
                  setMobileMenuOpen(false);
                }}
                className="flex items-center justify-center gap-1.5 rounded-xl border border-sky-400/25 bg-sky-400/10 px-2.5 py-2 text-xs font-semibold text-sky-200 transition-colors hover:bg-sky-400/20 hover:text-white whitespace-nowrap"
                title="Ganti logo sekolah dan icon website (favicon)"
              >
                <Image className="h-3.5 w-3.5" />
                <span>Logo & Ikon</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  openProfileModal('password');
                  setMobileMenuOpen(false);
                }}
                className="flex items-center justify-center gap-1.5 rounded-xl border border-amber-400/25 bg-amber-400/10 px-2.5 py-2 text-xs font-semibold text-amber-200 transition-colors hover:bg-amber-400/20 hover:text-white whitespace-nowrap"
                title="Ganti kata sandi admin"
              >
                <KeyRound className="h-3.5 w-3.5" />
                <span>Sandi Admin</span>
              </button>
            </div>
          </>
        ) : (
          <div className="flex w-full items-center gap-3 rounded-xl bg-white/5 p-2.5">
            <AvatarCircle
              name={authUser.displayName}
              src={authUser.studentId ? studentMap.get(authUser.studentId)?.avatarUrl : undefined}
              size="md"
              darkSurface
            />
            <div className="min-w-0">
              <p className="truncate text-xs font-semibold text-white">
                {authUser.displayName}
              </p>
              <p className="truncate text-[11px] text-emerald-300 font-medium tabular-nums">
                {authUser.nis ? `Siswa · NIS ${authUser.nis}` : 'Siswa'}
              </p>
            </div>
          </div>
        )}

        <button
          type="button"
          onClick={handleLogout}
          className="flex w-full items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-xs font-semibold text-slate-200 transition-colors hover:bg-rose-500/20 hover:border-rose-400/40 hover:text-white whitespace-nowrap"
        >
          <LogOut className="h-3.5 w-3.5" />
          <span>Keluar Akun</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex text-slate-900">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block lg:w-[260px] lg:shrink-0 lg:sticky lg:top-0 lg:h-screen">
        {renderSidebarContent()}
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-50 flex lg:hidden bg-slate-950/55"
          onClick={() => setMobileMenuOpen(false)}
        >
          <div className="w-[260px] h-full" onClick={(e) => e.stopPropagation()}>
            {renderSidebarContent()}
          </div>
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Bar Contract */}
        <header className="sticky top-0 z-30 bg-white border-b border-slate-200">
          <div className="h-[3px] w-full classroom-spectrum-bar lg:hidden" />
          <div className="flex h-16 items-center justify-between gap-8 px-4 sm:px-8">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100 lg:hidden"
                aria-label="Buka menu navigasi"
              >
                <Menu className="h-4 w-4" />
              </button>
              <div className="flex items-center gap-2 text-sm truncate">
                <span className="font-semibold text-indigo-600 hidden sm:inline">RuangKelas</span>
                <span className="text-slate-300 hidden sm:inline" aria-hidden="true">/</span>
                <span className="font-semibold text-slate-900 truncate">
                  {activeNav.breadcrumb}
                </span>
              </div>
            </div>

            <div className="flex items-center gap-2.5 shrink-0">
              <span className="hidden md:inline-flex items-center gap-1.5 text-xs text-slate-600 tabular-nums whitespace-nowrap">
                <ShieldCheck
                  className={`h-3.5 w-3.5 ${isAdmin ? 'text-indigo-600' : 'text-emerald-600'}`}
                />
                <span>
                  {isAdmin
                    ? 'Admin (Akses Penuh)'
                    : `${authUser.displayName} (Siswa · Hanya Tambah Data)`}
                </span>
              </span>
              <button
                type="button"
                onClick={() => void refreshBootstrapSilently()}
                disabled={syncing}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60 whitespace-nowrap shrink-0"
                title="Muat ulang data terbaru dari database"
                aria-label="Muat ulang data terbaru"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${syncing ? 'animate-spin text-indigo-600' : ''}`} />
                <span className="hidden xl:inline">{syncing ? 'Menyegarkan...' : 'Segarkan'}</span>
              </button>
              <button
                type="button"
                onClick={() => navigateToSection('absences')}
                className="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-indigo-700 whitespace-nowrap shrink-0"
              >
                Lapor Ketidakhadiran
              </button>
              <button
                type="button"
                onClick={handleLogout}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-rose-50 hover:text-rose-700 hover:border-rose-200 whitespace-nowrap shrink-0"
                title="Keluar dari akun"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Keluar</span>
              </button>
            </div>
          </div>
        </header>

        {/* Main Viewport */}
        <main className="flex-1 p-4 sm:p-8 max-w-[1280px] w-full mx-auto">
          {loading ? (
            <div className="space-y-6 animate-pulse">
              <div className="h-36 rounded-2xl bg-slate-200" />
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
                {[1, 2, 3, 4].map((i) => (
                  <div key={i} className="h-28 rounded-2xl bg-slate-200" />
                ))}
              </div>
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                <div className="lg:col-span-7 h-72 rounded-2xl bg-slate-200" />
                <div className="lg:col-span-5 h-72 rounded-2xl bg-slate-200" />
              </div>
            </div>
          ) : loadError || !db ? (
            <div className="rounded-2xl border border-red-200 bg-white p-8 text-center">
              <h2 className="font-display text-lg font-semibold text-slate-900">
                Gagal Memuat Data Kelas
              </h2>
              <p className="mt-1 text-sm text-slate-600">{loadError}</p>
              <button
                type="button"
                onClick={loadBootstrap}
                className="mt-4 rounded-lg bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-700"
              >
                Muat Ulang
              </button>
            </div>
          ) : (
            <Suspense
              fallback={
                <div className="space-y-4">
                  <div className="h-28 rounded-xl bg-slate-200/70" />
                  <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
                    {[1, 2, 3, 4].map((i) => (
                      <div key={i} className="h-24 rounded-xl bg-slate-200/70" />
                    ))}
                  </div>
                </div>
              }
            >
              {activeSection === 'dashboard' && (
                <DashboardView
                  settings={db.settings}
                  students={db.students}
                  cashTransactions={db.cashTransactions}
                  monthlyDues={db.monthlyDues}
                  attendanceRecords={db.attendanceRecords}
                  onNavigate={navigateToSection}
                  onInspectProof={setInspectedProof}
                  onSelectStudent={setSelectedStudent}
                />
              )}

              {activeSection === 'cash' && (
                <CashLedgerView
                  isAdmin={isAdmin}
                  settings={db.settings}
                  transactions={db.cashTransactions}
                  students={db.students}
                  treasurerName={isAdmin ? db.settings.treasurerName : authUser.displayName}
                  onTransactionAdded={handleTransactionAdded}
                  onTransactionDeleted={handleTransactionDeleted}
                  onAllTransactionsDeleted={handleAllTransactionsDeleted}
                />
              )}

              {activeSection === 'dues' && (
                <MonthlyDuesView
                  isAdmin={isAdmin}
                  settings={db.settings}
                  students={db.students}
                  monthlyDues={db.monthlyDues}
                  cashTransactions={db.cashTransactions}
                  onDuesUpdated={handleDuesUpdated}
                  onSettingsUpdated={handleSettingsUpdated}
                  onSelectStudent={setSelectedStudent}
                />
              )}

              {activeSection === 'absences' && (
                <AbsenceReportView
                  isAdmin={isAdmin}
                  settings={db.settings}
                  students={db.students}
                  attendanceRecords={db.attendanceRecords}
                  onRecordSaved={handleAttendanceSaved}
                  onRecordDeleted={handleAttendanceDeleted}
                  onAllAttendanceDeleted={handleAllAttendanceDeleted}
                  onInspectProof={setInspectedProof}
                  onSelectStudent={setSelectedStudent}
                />
              )}

              {activeSection === 'students' && (
                <ClassStudentsView
                  isAdmin={isAdmin}
                  settings={db.settings}
                  students={db.students}
                  onSettingsUpdated={handleSettingsUpdated}
                  onStudentAdded={handleStudentAdded}
                  onStudentUpdated={handleStudentUpdated}
                  onStudentDeleted={handleStudentDeleted}
                  onSelectStudent={setSelectedStudent}
                />
              )}

              {activeSection === 'backup' && isAdmin && (
                <BackupRestoreView
                  settings={db.settings}
                  students={db.students}
                  cashTransactions={db.cashTransactions}
                  monthlyDues={db.monthlyDues}
                  attendanceRecords={db.attendanceRecords}
                  onRestored={loadBootstrap}
                />
              )}
            </Suspense>
          )}
        </main>
      </div>

      {/* Proof Inspection Modal */}
      {inspectedProof && (
        <Suspense fallback={null}>
          <ProofModal
            record={inspectedProof}
            student={studentMap.get(inspectedProof.studentId)}
            onClose={() => setInspectedProof(null)}
          />
        </Suspense>
      )}

      {/* Student Detail Modal */}
      {selectedStudent && (
        <Suspense fallback={null}>
          <StudentDetailModal
            isAdmin={isAdmin}
            student={selectedStudent}
            attendanceRecords={db?.attendanceRecords || []}
            monthlyDues={db?.monthlyDues || []}
            cashTransactions={db?.cashTransactions || []}
            monthlyDueAmount={db?.settings.monthlyDueAmount || 20000}
            onClose={() => setSelectedStudent(null)}
            onInspectProof={(rec) => setInspectedProof(rec)}
            onStudentUpdated={handleStudentUpdated}
          />
        </Suspense>
      )}

      {/* Admin Profile & Password Settings Modal */}
      {isAdmin && showProfileModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => setShowProfileModal(false)}
        >
          <div
            className="w-full max-w-md rounded-xl border border-slate-200 bg-white overflow-hidden shadow-lg"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
              <h3 className="font-display text-base font-semibold text-slate-900">
                Pengaturan Akun Admin
              </h3>
              <button
                type="button"
                onClick={() => setShowProfileModal(false)}
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-500 hover:bg-slate-100"
                aria-label="Tutup modal pengaturan admin"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="border-b border-slate-200 bg-slate-50 px-6 py-2.5">
              <div className="grid grid-cols-4 gap-1 rounded-lg bg-slate-200/70 p-1">
                <button
                  type="button"
                  onClick={() => setProfileModalTab('profile')}
                  className={`rounded-md px-2.5 py-1.5 text-xs font-semibold transition-colors text-center ${
                    profileModalTab === 'profile'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Wali Kelas
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setProfileModalTab('branding');
                    setBrandingError(null);
                    setBrandingSuccess(null);
                  }}
                  className={`rounded-md px-2.5 py-1.5 text-xs font-semibold transition-colors text-center ${
                    profileModalTab === 'branding'
                      ? 'bg-white text-sky-700 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Logo & Ikon
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setProfileModalTab('students-auth');
                    setStudentActivationError(null);
                    setStudentActivationSuccess(null);
                  }}
                  className={`rounded-md px-2 py-1.5 text-xs font-semibold transition-colors text-center ${
                    profileModalTab === 'students-auth'
                      ? 'bg-white text-emerald-700 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Akun Siswa
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setProfileModalTab('password');
                    setAdminPassError(null);
                    setAdminPassSuccess(null);
                  }}
                  className={`rounded-md px-2.5 py-1.5 text-xs font-semibold transition-colors text-center ${
                    profileModalTab === 'password'
                      ? 'bg-white text-indigo-700 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Kata Sandi
                </button>
              </div>
            </div>

            {profileModalTab === 'profile' ? (
              <form onSubmit={handleSaveTeacherProfile} className="p-6 space-y-4">
                <AvatarPicker
                  name={draftTeacherName || 'Wali Kelas'}
                  value={draftTeacherAvatar}
                  onChange={setDraftTeacherAvatar}
                  label="Foto Profil Wali Kelas"
                />
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">
                    Nama Lengkap & Gelar Wali Kelas
                  </label>
                  <input
                    type="text"
                    value={draftTeacherName}
                    onChange={(e) => setDraftTeacherName(e.target.value)}
                    required
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                  />
                </div>
                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setShowProfileModal(false)}
                    className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    disabled={savingProfile}
                    className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-700"
                  >
                    {savingProfile ? 'Menyimpan...' : 'Simpan Profil'}
                  </button>
                </div>
              </form>
            ) : profileModalTab === 'students-auth' ? (
              <form onSubmit={handleAdminActivateStudent} className="p-6 space-y-4">
                <div className="rounded-xl border border-emerald-100 bg-emerald-50/70 p-3 text-xs text-emerald-900">
                  <p className="font-semibold">Pengaktifan Akun Siswa</p>
                  <p className="mt-0.5 text-emerald-700">
                    Pilih nama siswa dari daftar kelas untuk mengaktifkan akun atau menyetel kata sandi login siswa.
                  </p>
                </div>

                <div>
                  <label
                    htmlFor="select-student-activation"
                    className="block text-xs font-medium text-slate-700 mb-1.5"
                  >
                    Pilih Nama Siswa
                  </label>
                  <select
                    id="select-student-activation"
                    value={selectedStudentForActivation}
                    onChange={(e) => {
                      setSelectedStudentForActivation(e.target.value);
                      setStudentActivationError(null);
                      setStudentActivationSuccess(null);
                    }}
                    required
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none"
                  >
                    <option value="">-- Pilih Siswa --</option>
                    {db?.students
                      ? [...db.students]
                          .sort((a, b) => a.absenNo - b.absenNo)
                          .map((s) => (
                            <option key={s.id} value={s.id}>
                              {s.absenNo}. {s.name} (NIS: {s.nis})
                              {s.hasPassword ? ' · Aktif' : ' · Belum Aktif'}
                            </option>
                          ))
                      : null}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="student-activation-pass"
                    className="block text-xs font-medium text-slate-700 mb-1.5"
                  >
                    Kata Sandi Baru untuk Siswa
                  </label>
                  <div className="relative">
                    <KeyRound className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <input
                      id="student-activation-pass"
                      type={showStudentActivationPass ? 'text' : 'password'}
                      value={studentActivationPassword}
                      onChange={(e) => setStudentActivationPassword(e.target.value)}
                      placeholder="Minimal 4 karakter..."
                      autoComplete="new-password"
                      required
                      className="w-full rounded-lg border border-slate-200 py-2 pl-9 pr-10 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowStudentActivationPass((v) => !v)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                      aria-label={showStudentActivationPass ? 'Sembunyikan sandi' : 'Lihat sandi'}
                    >
                      {showStudentActivationPass ? (
                        <EyeOff className="h-4 w-4" />
                      ) : (
                        <Eye className="h-4 w-4" />
                      )}
                    </button>
                  </div>
                </div>

                {studentActivationError && (
                  <p className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">
                    {studentActivationError}
                  </p>
                )}

                {studentActivationSuccess && (
                  <p className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-800">
                    {studentActivationSuccess}
                  </p>
                )}

                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setShowProfileModal(false)}
                    className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    Tutup
                  </button>
                  <button
                    type="submit"
                    disabled={activatingStudent}
                    className="rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
                  >
                    {activatingStudent ? 'Mengaktifkan...' : 'Aktifkan Akun Siswa'}
                  </button>
                </div>
              </form>
            ) : profileModalTab === 'branding' ? (
              <form onSubmit={handleSaveBranding} className="p-6 space-y-4">
                <div className="rounded-xl border border-sky-100 bg-sky-50/70 p-3 text-xs text-sky-900">
                  <p className="font-semibold">Kustomisasi Logo & Ikon Website</p>
                  <p className="mt-0.5 text-sky-700">
                    Atur logo instansi sekolah untuk header navigasi sidebar dan icon website (favicon) untuk tab browser.
                  </p>
                </div>

                <div className="space-y-4">
                  <div>
                    <AvatarPicker
                      name={db?.settings.schoolName || 'Logo Sekolah'}
                      value={draftSchoolLogo}
                      onChange={setDraftSchoolLogo}
                      label="Logo Sekolah (Header Sidebar & Kop)"
                    />
                    <p className="mt-1 text-[11px] text-slate-500">
                      Format: PNG / JPG / WEBP. Tampil di sudut kiri atas sidebar dan dokumen kelas.
                    </p>
                  </div>

                  <div className="border-t border-slate-100 pt-3">
                    <AvatarPicker
                      name="Ikon Favicon"
                      value={draftWebsiteIcon}
                      onChange={setDraftWebsiteIcon}
                      label="Icon Website (Favicon Tab Browser)"
                    />
                    <p className="mt-1 text-[11px] text-slate-500">
                      Format: PNG / ICO / SVG. Otomatis diterapkan pada tab browser halaman website.
                    </p>
                  </div>
                </div>

                {brandingError && (
                  <p className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">
                    {brandingError}
                  </p>
                )}

                {brandingSuccess && (
                  <p className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-800">
                    {brandingSuccess}
                  </p>
                )}

                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setShowProfileModal(false)}
                    className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    Tutup
                  </button>
                  <button
                    type="submit"
                    disabled={savingBranding}
                    className="rounded-lg bg-sky-600 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-700 disabled:opacity-60"
                  >
                    {savingBranding ? 'Menyimpan...' : 'Simpan Logo & Ikon'}
                  </button>
                </div>
              </form>
            ) : (
              <form onSubmit={handleChangeAdminPassword} className="p-6 space-y-4">
                <div>
                  <label
                    htmlFor="admin-current-pass"
                    className="block text-xs font-medium text-slate-700 mb-1.5"
                  >
                    Kata Sandi Saat Ini
                  </label>
                  <div className="relative">
                    <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <input
                      id="admin-current-pass"
                      type={showAdminPassFields ? 'text' : 'password'}
                      value={currentAdminPass}
                      onChange={(e) => setCurrentAdminPass(e.target.value)}
                      placeholder="Masukkan kata sandi saat ini..."
                      autoComplete="current-password"
                      required
                      className="w-full rounded-lg border border-slate-200 py-2 pl-9 pr-10 text-sm text-slate-900 focus:border-indigo-600 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowAdminPassFields((v) => !v)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                      aria-label={showAdminPassFields ? 'Sembunyikan sandi' : 'Lihat sandi'}
                    >
                      {showAdminPassFields ? (
                        <EyeOff className="h-4 w-4" />
                      ) : (
                        <Eye className="h-4 w-4" />
                      )}
                    </button>
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="admin-new-pass"
                    className="block text-xs font-medium text-slate-700 mb-1.5"
                  >
                    Kata Sandi Baru
                  </label>
                  <div className="relative">
                    <KeyRound className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <input
                      id="admin-new-pass"
                      type={showAdminPassFields ? 'text' : 'password'}
                      value={newAdminPass}
                      onChange={(e) => setNewAdminPass(e.target.value)}
                      placeholder="Minimal 4 karakter..."
                      autoComplete="new-password"
                      required
                      className="w-full rounded-lg border border-slate-200 py-2 pl-9 pr-3 text-sm text-slate-900 focus:border-indigo-600 focus:outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="admin-confirm-pass"
                    className="block text-xs font-medium text-slate-700 mb-1.5"
                  >
                    Konfirmasi Kata Sandi Baru
                  </label>
                  <div className="relative">
                    <KeyRound className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <input
                      id="admin-confirm-pass"
                      type={showAdminPassFields ? 'text' : 'password'}
                      value={confirmAdminPass}
                      onChange={(e) => setConfirmAdminPass(e.target.value)}
                      placeholder="Ulangi kata sandi baru..."
                      autoComplete="new-password"
                      required
                      className="w-full rounded-lg border border-slate-200 py-2 pl-9 pr-3 text-sm text-slate-900 focus:border-indigo-600 focus:outline-none"
                    />
                  </div>
                </div>

                {adminPassError && (
                  <p className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">
                    {adminPassError}
                  </p>
                )}

                {adminPassSuccess && (
                  <p className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-800">
                    {adminPassSuccess}
                  </p>
                )}

                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setShowProfileModal(false)}
                    className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    Tutup
                  </button>
                  <button
                    type="submit"
                    disabled={savingAdminPass}
                    className="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
                  >
                    {savingAdminPass ? 'Menyimpan...' : 'Simpan Sandi Baru'}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
