import { useEffect, useMemo, useRef, useState } from 'react';
import {
  CalendarDays,
  CalendarRange,
  ClipboardList,
  FileDown,
  FileText,
  Image as ImageIcon,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { classApi } from '../api/client';
import type {
  AttendanceRecord,
  AttendanceStatus,
  ClassSettings,
  Student,
} from '../shared/types';
import { compressImageForUpload, formatDateId, formatMonthId, resolveAppUrl } from '../utils/formatters';
import { AvatarCircle } from './AvatarField';

interface AbsenceReportViewProps {
  isAdmin?: boolean;
  settings: ClassSettings;
  students: Student[];
  attendanceRecords: AttendanceRecord[];
  onRecordSaved: (record: AttendanceRecord) => void;
  onRecordDeleted: (id: string) => void;
  onAllAttendanceDeleted?: () => void;
  onInspectProof: (record: AttendanceRecord) => void;
  onSelectStudent: (student: Student) => void;
}

type AbsenceSubMenu = 'laporan' | 'rekap_bulanan' | 'rekap_tahunan';
type AnnualPeriodMode = 'semester1' | 'semester2' | 'tahunan';

const SHORT_MONTH_LABELS: Record<string, string> = {
  '01': 'Jan',
  '02': 'Feb',
  '03': 'Mar',
  '04': 'Apr',
  '05': 'Mei',
  '06': 'Jun',
  '07': 'Jul',
  '08': 'Agu',
  '09': 'Sep',
  '10': 'Okt',
  '11': 'Nov',
  '12': 'Des',
};

const ABSENCE_TYPES: Array<{
  value: 'sakit' | 'izin' | 'alpha';
  label: string;
  desc: string;
  activeClass: string;
  subTextClass: string;
}> = [
  {
    value: 'sakit',
    label: 'Sakit',
    desc: 'Wajib unggah surat dokter / foto keterangan',
    activeClass: 'border-sky-500 bg-sky-50 text-sky-900',
    subTextClass: 'text-sky-700',
  },
  {
    value: 'izin',
    label: 'Izin',
    desc: 'Wajib unggah surat izin orang tua / dispensasi',
    activeClass: 'border-amber-500 bg-amber-50 text-amber-900',
    subTextClass: 'text-amber-700',
  },
  {
    value: 'alpha',
    label: 'Alpha',
    desc: 'Tidak hadir tanpa keterangan resmi',
    activeClass: 'border-rose-500 bg-rose-50 text-rose-900',
    subTextClass: 'text-rose-700',
  },
];

const STATUS_DISPLAY: Record<string, { label: string; cls: string; badgeCls: string }> = {
  sakit: {
    label: 'Sakit',
    cls: 'text-sky-700',
    badgeCls: 'bg-sky-50 text-sky-700 border-sky-200',
  },
  izin: {
    label: 'Izin',
    cls: 'text-amber-700',
    badgeCls: 'bg-amber-50 text-amber-700 border-amber-200',
  },
  alpha: {
    label: 'Alpha',
    cls: 'text-rose-700',
    badgeCls: 'bg-rose-50 text-rose-700 border-rose-200',
  },
};

function parseAcademicStartYear(academicYear: string): number {
  const match = /^(\d{4})/.exec(academicYear.trim());
  if (match) return Number(match[1]);
  const now = new Date();
  return now.getMonth() >= 6 ? now.getFullYear() : now.getFullYear() - 1;
}

function getAcademicStartYearFromMonth(monthStr: string): number | null {
  if (!/^\d{4}-\d{2}$/.test(monthStr)) return null;
  const [year, month] = monthStr.split('-').map(Number);
  return month >= 7 ? year : year - 1;
}

function buildSemester1Months(startYear: number): string[] {
  return ['07', '08', '09', '10', '11', '12'].map((m) => `${startYear}-${m}`);
}

function buildSemester2Months(startYear: number): string[] {
  const endYear = startYear + 1;
  return ['01', '02', '03', '04', '05', '06'].map((m) => `${endYear}-${m}`);
}

export function AbsenceReportView({
  isAdmin = true,
  settings,
  students,
  attendanceRecords,
  onRecordSaved,
  onRecordDeleted,
  onAllAttendanceDeleted,
  onInspectProof,
  onSelectStudent,
}: AbsenceReportViewProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [activeSubMenu, setActiveSubMenu] = useState<AbsenceSubMenu>('laporan');
  const [showDeleteAllModal, setShowDeleteAllModal] = useState(false);
  const [deletingAll, setDeletingAll] = useState(false);
  const [deleteAllError, setDeleteAllError] = useState<string | null>(null);
  const [deleteAllNotice, setDeleteAllNotice] = useState<string | null>(null);

  const sortedStudents = useMemo(
    () => [...students].sort((a, b) => a.absenNo - b.absenNo),
    [students]
  );

  // Determine default latest month from data (fallback to 2026-11)
  const availableMonths = useMemo(() => {
    const set = new Set<string>();
    for (const rec of attendanceRecords) {
      if (rec.date && rec.date.length >= 7) {
        set.add(rec.date.slice(0, 7));
      }
    }
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [attendanceRecords]);

  const defaultMonth = availableMonths[0] || new Date().toISOString().slice(0, 7);
  const defaultDate = useMemo(() => {
    const latest = attendanceRecords
      .map((r) => r.date)
      .filter(Boolean)
      .sort((a, b) => b.localeCompare(a))[0];
    return latest || new Date().toISOString().slice(0, 10);
  }, [attendanceRecords]);

  const manualFormDateRef = useRef(false);
  const manualRecapMonthRef = useRef(false);
  const manualAnnualYearRef = useRef(false);

  // Form state
  const [date, setDate] = useState(defaultDate);
  const [studentId, setStudentId] = useState(sortedStudents[0]?.id || '');
  const [status, setStatus] = useState<'sakit' | 'izin' | 'alpha'>('sakit');
  const [reason, setReason] = useState('');

  // Proof upload state
  const [uploading, setUploading] = useState(false);
  const [proofUrl, setProofUrl] = useState<string>('');
  const [proofFileName, setProofFileName] = useState<string>('');
  const [proofMimeType, setProofMimeType] = useState<string>('');
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitSuccess, setSubmitSuccess] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // List filters (Sub-menu Laporan Tidak Masuk)
  const [filterStatus, setFilterStatus] = useState<'semua' | 'sakit' | 'izin' | 'alpha'>('semua');
  const [filterDate, setFilterDate] = useState<string>('semua');
  const [filterMonth, setFilterMonth] = useState<string>('semua');
  const [searchQuery, setSearchQuery] = useState('');
  const [visibleAbsenceLimit, setVisibleAbsenceLimit] = useState(30);
  const [exportingPdf, setExportingPdf] = useState(false);

  // Sub-menu Rekap Bulanan state
  const [recapMonth, setRecapMonth] = useState(defaultMonth);
  const [recapFilter, setRecapFilter] = useState<'semua' | 'ada_absen' | 'hadir_penuh'>('semua');
  const [recapSearch, setRecapSearch] = useState('');
  const [visibleRecapLimit, setVisibleRecapLimit] = useState(40);

  // Sub-menu Rekap Tahunan state
  const defaultAcademicStartYear = useMemo(
    () => parseAcademicStartYear(settings.academicYear),
    [settings.academicYear]
  );
  const [annualStartYear, setAnnualStartYear] = useState<number>(defaultAcademicStartYear);
  const [annualPeriod, setAnnualPeriod] = useState<AnnualPeriodMode>('semester1');
  const [annualFilter, setAnnualFilter] = useState<'semua' | 'ada_absen' | 'hadir_penuh'>('semua');
  const [annualSearch, setAnnualSearch] = useState('');
  const [visibleAnnualLimit, setVisibleAnnualLimit] = useState(40);

  useEffect(() => {
    if (!manualFormDateRef.current) {
      setDate(defaultDate);
    }
  }, [defaultDate]);

  useEffect(() => {
    if (!manualRecapMonthRef.current) {
      setRecapMonth(defaultMonth);
    }
  }, [defaultMonth]);

  useEffect(() => {
    if (!manualAnnualYearRef.current) {
      setAnnualStartYear(defaultAcademicStartYear);
    }
  }, [defaultAcademicStartYear]);

  useEffect(() => {
    if (sortedStudents.length === 0) {
      if (studentId) setStudentId('');
      return;
    }
    if (!sortedStudents.some((s) => s.id === studentId)) {
      setStudentId(sortedStudents[0].id);
    }
  }, [sortedStudents, studentId]);

  const academicYearOptions = useMemo(() => {
    const years = new Set<number>([defaultAcademicStartYear]);
    for (const m of availableMonths) {
      const y = getAcademicStartYearFromMonth(m);
      if (y !== null) years.add(y);
    }
    return Array.from(years).sort((a, b) => b - a);
  }, [availableMonths, defaultAcademicStartYear]);

  const studentMap = useMemo(
    () => new Map(students.map((s) => [s.id, s])),
    [students]
  );

  const requiresProof = status === 'sakit' || status === 'izin';

  // Sub-menu 1: Absence list
  const absenceRecords = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return attendanceRecords
      .filter((r) => r.status !== 'hadir')
      .filter((r) => (filterStatus === 'semua' ? true : r.status === filterStatus))
      .filter((r) => (filterDate === 'semua' ? true : r.date === filterDate))
      .filter((r) => (filterMonth === 'semua' ? true : r.date.startsWith(filterMonth)))
      .filter((r) => {
        if (!q) return true;
        const st = studentMap.get(r.studentId);
        return (
          (st?.name.toLowerCase().includes(q) ?? false) ||
          (st?.nis.toLowerCase().includes(q) ?? false) ||
          (r.reason?.toLowerCase().includes(q) ?? false)
        );
      })
      .sort((a, b) => b.date.localeCompare(a.date));
  }, [attendanceRecords, filterStatus, filterDate, filterMonth, searchQuery, studentMap]);

  useEffect(() => {
    setVisibleAbsenceLimit(30);
  }, [filterStatus, filterDate, filterMonth, searchQuery]);

  const visibleAbsenceRecords = useMemo(
    () => absenceRecords.slice(0, visibleAbsenceLimit),
    [absenceRecords, visibleAbsenceLimit]
  );

  // Sub-menu 2: Monthly recap (computed only when active to avoid idle CPU/heap allocation)
  const monthlyRecapData = useMemo(() => {
    if (activeSubMenu !== 'rekap_bulanan') {
      return {
        effectiveDays: 0,
        rows: [],
        totalHadir: 0,
        totalSakit: 0,
        totalIzin: 0,
        totalAlpha: 0,
        totalAbsentAll: 0,
        overallRate: '100.0',
      };
    }
    const daySet = new Set<string>();
    const byStudent = new Map<string, AttendanceRecord[]>();
    for (const r of attendanceRecords) {
      if (!r.date.startsWith(recapMonth)) continue;
      daySet.add(r.date);
      let arr = byStudent.get(r.studentId);
      if (!arr) {
        arr = [];
        byStudent.set(r.studentId, arr);
      }
      arr.push(r);
    }
    const effectiveDays = daySet.size;

    let totalHadir = 0;
    let totalSakit = 0;
    let totalIzin = 0;
    let totalAlpha = 0;

    const rows = sortedStudents.map((student) => {
      const recs = byStudent.get(student.id) || [];
      let hadir = 0;
      let sakit = 0;
      let izin = 0;
      let alpha = 0;
      let latestProofRec: AttendanceRecord | undefined;
      for (const r of recs) {
        if (r.status === 'hadir') hadir++;
        else if (r.status === 'sakit') sakit++;
        else if (r.status === 'izin') izin++;
        else if (r.status === 'alpha') alpha++;
        if (
          (r.status === 'sakit' || r.status === 'izin') &&
          Boolean(r.proofUrl) &&
          (!latestProofRec || r.date > latestProofRec.date)
        ) {
          latestProofRec = r;
        }
      }
      totalHadir += hadir;
      totalSakit += sakit;
      totalIzin += izin;
      totalAlpha += alpha;

      const totalRecords = recs.length;
      const attendanceRate = totalRecords > 0 ? (hadir / totalRecords) * 100 : null;
      const totalAbsent = sakit + izin + alpha;

      return {
        student,
        hadir,
        sakit,
        izin,
        alpha,
        totalAbsent,
        totalRecords,
        attendanceRate,
        latestProofRec,
      };
    });

    const totalAbsentAll = totalSakit + totalIzin + totalAlpha;
    const totalAll = totalHadir + totalAbsentAll;
    const overallRate = totalAll > 0 ? ((totalHadir / totalAll) * 100).toFixed(1) : '100.0';

    return {
      effectiveDays,
      rows,
      totalHadir,
      totalSakit,
      totalIzin,
      totalAlpha,
      totalAbsentAll,
      overallRate,
    };
  }, [activeSubMenu, attendanceRecords, sortedStudents, recapMonth]);

  const filteredRecapRows = useMemo(() => {
    const q = recapSearch.trim().toLowerCase();
    return monthlyRecapData.rows.filter((row) => {
      if (recapFilter === 'ada_absen' && row.totalAbsent === 0) return false;
      if (recapFilter === 'hadir_penuh' && row.totalAbsent > 0) return false;
      if (
        q &&
        !row.student.name.toLowerCase().includes(q) &&
        !row.student.nis.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [monthlyRecapData.rows, recapFilter, recapSearch]);

  useEffect(() => {
    setVisibleRecapLimit(40);
  }, [recapMonth, recapFilter, recapSearch]);

  const visibleRecapRows = useMemo(
    () => filteredRecapRows.slice(0, visibleRecapLimit),
    [filteredRecapRows, visibleRecapLimit]
  );

  // Sub-menu 3: Annual / Semester recap (Semester 1 = Juli–Desember, Semester 2 = Januari–Juni)
  const semester1Months = useMemo(() => buildSemester1Months(annualStartYear), [annualStartYear]);
  const semester2Months = useMemo(() => buildSemester2Months(annualStartYear), [annualStartYear]);
  const activeAnnualMonths = useMemo(() => {
    if (annualPeriod === 'semester1') return semester1Months;
    if (annualPeriod === 'semester2') return semester2Months;
    return [...semester1Months, ...semester2Months];
  }, [annualPeriod, semester1Months, semester2Months]);

  const annualAcademicYearLabel = `${annualStartYear}/${annualStartYear + 1}`;
  const annualPeriodLabel = useMemo(() => {
    if (annualPeriod === 'semester1') {
      return `Semester 1 (Juli – Desember ${annualStartYear})`;
    }
    if (annualPeriod === 'semester2') {
      return `Semester 2 (Januari – Juni ${annualStartYear + 1})`;
    }
    return `Satu Tahun Penuh (Juli ${annualStartYear} – Juni ${annualStartYear + 1})`;
  }, [annualPeriod, annualStartYear]);

  const annualRecapData = useMemo(() => {
    if (activeSubMenu !== 'rekap_tahunan') {
      return {
        effectiveDays: 0,
        monthlyBreakdown: [],
        rows: [],
        totalHadir: 0,
        totalSakit: 0,
        totalIzin: 0,
        totalAlpha: 0,
        totalAbsentAll: 0,
        sem1TotalAbsent: 0,
        sem2TotalAbsent: 0,
        overallRate: '100.0',
      };
    }
    const activeMonthSet = new Set(activeAnnualMonths);
    const sem1Set = new Set(semester1Months);
    const sem2Set = new Set(semester2Months);

    const periodDays = new Set<string>();
    const monthBuckets = new Map<
      string,
      { days: Set<string>; hadir: number; sakit: number; izin: number; alpha: number }
    >();
    for (const m of activeAnnualMonths) {
      monthBuckets.set(m, { days: new Set(), hadir: 0, sakit: 0, izin: 0, alpha: 0 });
    }

    const byStudent = new Map<string, AttendanceRecord[]>();
    for (const r of attendanceRecords) {
      const m = r.date.slice(0, 7);
      if (!activeMonthSet.has(m)) continue;
      periodDays.add(r.date);
      const mb = monthBuckets.get(m);
      if (mb) {
        mb.days.add(r.date);
        if (r.status === 'hadir') mb.hadir++;
        else if (r.status === 'sakit') mb.sakit++;
        else if (r.status === 'izin') mb.izin++;
        else if (r.status === 'alpha') mb.alpha++;
      }
      let arr = byStudent.get(r.studentId);
      if (!arr) {
        arr = [];
        byStudent.set(r.studentId, arr);
      }
      arr.push(r);
    }

    const effectiveDays = periodDays.size;

    const monthlyBreakdown = activeAnnualMonths.map((m) => {
      const mb = monthBuckets.get(m)!;
      const [year, monthCode] = m.split('-');
      return {
        month: m,
        shortLabel: SHORT_MONTH_LABELS[monthCode] || monthCode,
        year,
        days: mb.days.size,
        hadir: mb.hadir,
        sakit: mb.sakit,
        izin: mb.izin,
        alpha: mb.alpha,
        totalAbsent: mb.sakit + mb.izin + mb.alpha,
      };
    });

    let totalHadir = 0;
    let totalSakit = 0;
    let totalIzin = 0;
    let totalAlpha = 0;
    let sem1TotalAbsent = 0;
    let sem2TotalAbsent = 0;

    const rows = sortedStudents.map((student) => {
      const recs = byStudent.get(student.id) || [];
      let hadir = 0;
      let sakit = 0;
      let izin = 0;
      let alpha = 0;
      const byMonth: Record<string, { sakit: number; izin: number; alpha: number; absent: number }> = {};
      for (const m of activeAnnualMonths) {
        byMonth[m] = { sakit: 0, izin: 0, alpha: 0, absent: 0 };
      }
      const sem1 = { sakit: 0, izin: 0, alpha: 0 };
      const sem2 = { sakit: 0, izin: 0, alpha: 0 };

      for (const r of recs) {
        const m = r.date.slice(0, 7);
        const cell = byMonth[m];
        if (r.status === 'hadir') {
          hadir++;
        } else if (r.status === 'sakit') {
          sakit++;
          if (cell) {
            cell.sakit++;
            cell.absent++;
          }
          if (sem1Set.has(m)) {
            sem1.sakit++;
            sem1TotalAbsent++;
          } else if (sem2Set.has(m)) {
            sem2.sakit++;
            sem2TotalAbsent++;
          }
        } else if (r.status === 'izin') {
          izin++;
          if (cell) {
            cell.izin++;
            cell.absent++;
          }
          if (sem1Set.has(m)) {
            sem1.izin++;
            sem1TotalAbsent++;
          } else if (sem2Set.has(m)) {
            sem2.izin++;
            sem2TotalAbsent++;
          }
        } else if (r.status === 'alpha') {
          alpha++;
          if (cell) {
            cell.alpha++;
            cell.absent++;
          }
          if (sem1Set.has(m)) {
            sem1.alpha++;
            sem1TotalAbsent++;
          } else if (sem2Set.has(m)) {
            sem2.alpha++;
            sem2TotalAbsent++;
          }
        }
      }

      totalHadir += hadir;
      totalSakit += sakit;
      totalIzin += izin;
      totalAlpha += alpha;

      const totalAbsent = sakit + izin + alpha;
      const totalRecords = recs.length;
      const attendanceRate = totalRecords > 0 ? (hadir / totalRecords) * 100 : null;

      return {
        student,
        hadir,
        sakit,
        izin,
        alpha,
        totalAbsent,
        totalRecords,
        attendanceRate,
        byMonth,
        sem1,
        sem2,
      };
    });

    const totalAbsentAll = totalSakit + totalIzin + totalAlpha;
    const totalAll = totalHadir + totalAbsentAll;
    const overallRate = totalAll > 0 ? ((totalHadir / totalAll) * 100).toFixed(1) : '100.0';

    return {
      effectiveDays,
      monthlyBreakdown,
      rows,
      totalHadir,
      totalSakit,
      totalIzin,
      totalAlpha,
      totalAbsentAll,
      sem1TotalAbsent,
      sem2TotalAbsent,
      overallRate,
    };
  }, [activeSubMenu, attendanceRecords, sortedStudents, activeAnnualMonths, semester1Months, semester2Months]);

  const filteredAnnualRows = useMemo(() => {
    const q = annualSearch.trim().toLowerCase();
    return annualRecapData.rows.filter((row) => {
      if (annualFilter === 'ada_absen' && row.totalAbsent === 0) return false;
      if (annualFilter === 'hadir_penuh' && row.totalAbsent > 0) return false;
      if (
        q &&
        !row.student.name.toLowerCase().includes(q) &&
        !row.student.nis.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [annualRecapData.rows, annualFilter, annualSearch]);

  useEffect(() => {
    setVisibleAnnualLimit(40);
  }, [annualStartYear, annualPeriod, annualFilter, annualSearch]);

  const visibleAnnualRows = useMemo(
    () => filteredAnnualRows.slice(0, visibleAnnualLimit),
    [filteredAnnualRows, visibleAnnualLimit]
  );

  const handleFileSelected = async (file: File | undefined) => {
    if (!file) return;
    setUploadError(null);
    setSubmitError(null);

    const allowed = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];
    if (!allowed.includes(file.type)) {
      setUploadError('Format file harus berupa JPG, PNG, WebP, atau PDF.');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setUploadError('Ukuran file maksimal 5 MB.');
      return;
    }

    setUploading(true);
    try {
      const prepared = await compressImageForUpload(file, {
        maxDimension: 1280,
        quality: 0.82,
      });
      const uploaded = await classApi.uploadProof({
        fileName: prepared.fileName,
        mimeType: prepared.mimeType,
        dataBase64: prepared.dataBase64,
      });
      setProofUrl(uploaded.url);
      setProofFileName(uploaded.fileName);
      setProofMimeType(uploaded.mimeType);
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Gagal mengunggah bukti.');
    } finally {
      setUploading(false);
    }
  };

  const clearUploadedFile = () => {
    setProofUrl('');
    setProofFileName('');
    setProofMimeType('');
    setUploadError(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);
    setSubmitSuccess(null);

    if (!studentId) {
      setSubmitError('Pilih siswa terlebih dahulu.');
      return;
    }
    if (requiresProof && !proofUrl) {
      setSubmitError(
        'Siswa dengan status Sakit atau Izin wajib melampirkan bukti upload surat keterangan atau foto.'
      );
      return;
    }

    setSubmitting(true);
    try {
      const saved = await classApi.saveAttendance({
        date,
        studentId,
        status: status as AttendanceStatus,
        reason: reason.trim() || undefined,
        proofUrl: requiresProof ? proofUrl : undefined,
        proofFileName: requiresProof ? proofFileName : undefined,
        proofMimeType: requiresProof ? proofMimeType : undefined,
      });
      onRecordSaved(saved);
      const savedMonth = saved.date.slice(0, 7);
      if (filterMonth !== 'semua' && filterMonth !== savedMonth) {
        setFilterMonth(savedMonth);
      }
      setFilterDate(saved.date);
      if (filterStatus !== 'semua' && filterStatus !== saved.status) {
        setFilterStatus('semua');
      }
      const st = studentMap.get(saved.studentId);
      const q = searchQuery.trim().toLowerCase();
      if (
        q &&
        !(st?.name.toLowerCase().includes(q) ?? false) &&
        !(st?.nis.toLowerCase().includes(q) ?? false) &&
        !(saved.reason?.toLowerCase().includes(q) ?? false)
      ) {
        setSearchQuery('');
      }
      const studentName = st?.name || 'Siswa';
      setSubmitSuccess(
        `Laporan ketidakhadiran ${studentName} (${STATUS_DISPLAY[status].label}) berhasil disimpan.`
      );
      setReason('');
      clearUploadedFile();
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Gagal menyimpan laporan.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await classApi.deleteAttendance(id);
      onRecordDeleted(id);
    } catch {
      // ignore
    }
  };

  const totalAttendanceBreakdown = useMemo(() => {
    let absentCount = 0;
    for (const r of attendanceRecords) {
      if (r.status !== 'hadir') absentCount++;
    }
    return {
      totalCount: attendanceRecords.length,
      absentCount,
    };
  }, [attendanceRecords]);

  const handleConfirmDeleteAll = async () => {
    setDeleteAllError(null);
    setDeletingAll(true);
    try {
      const res = await classApi.deleteAllAttendance();
      setShowDeleteAllModal(false);
      onAllAttendanceDeleted?.();
      setDeleteAllNotice(
        `Berhasil menghapus seluruh ${res.deletedCount} data absensi (${res.deletedAbsentCount} catatan ketidakhadiran).`
      );
    } catch (err) {
      setDeleteAllError(
        err instanceof Error ? err.message : 'Gagal menghapus seluruh data absensi.'
      );
    } finally {
      setDeletingAll(false);
    }
  };

  const openMonthInRecap = (monthStr: string) => {
    setRecapMonth(monthStr);
    setActiveSubMenu('rekap_bulanan');
  };

  return (
    <div className="space-y-6">
      {/* Header + Sub-Menu Tabs */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6 space-y-4">
        <div className="flex items-start gap-3.5">
          <span
            className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-white ${
              activeSubMenu === 'laporan'
                ? 'bg-rose-600'
                : activeSubMenu === 'rekap_bulanan'
                ? 'bg-sky-600'
                : 'bg-violet-600'
            }`}
          >
            {activeSubMenu === 'laporan' ? (
              <ClipboardList className="h-5 w-5" />
            ) : activeSubMenu === 'rekap_bulanan' ? (
              <CalendarDays className="h-5 w-5" />
            ) : (
              <CalendarRange className="h-5 w-5" />
            )}
          </span>
          <div className="min-w-0">
            <h1 className="font-display text-xl sm:text-2xl font-semibold tracking-tight text-slate-900">
              {activeSubMenu === 'laporan'
                ? 'Laporan Siswa Tidak Masuk & Bukti Surat'
                : activeSubMenu === 'rekap_bulanan'
                ? 'Rekap Ketidakhadiran Bulanan'
                : 'Rekap Ketidakhadiran Tahunan & Semester'}
            </h1>
            <p className="mt-1 text-sm text-slate-600 tabular-nums">
              {activeSubMenu === 'laporan' ? (
                'Pelaporan siswa Sakit, Izin, dan Alpha — unggah surat keterangan dokter atau foto wajib untuk status Sakit dan Izin'
              ) : activeSubMenu === 'rekap_bulanan' ? (
                <>
                  <span>{formatMonthId(recapMonth)}</span>
                  <span className="mx-1.5 text-slate-400" aria-hidden="true">·</span>
                  <span className="font-semibold text-sky-700">{monthlyRecapData.totalSakit} Sakit</span>
                  <span className="mx-1.5 text-slate-400" aria-hidden="true">·</span>
                  <span className="font-semibold text-amber-700">{monthlyRecapData.totalIzin} Izin</span>
                  <span className="mx-1.5 text-slate-400" aria-hidden="true">·</span>
                  <span className="font-semibold text-rose-700">{monthlyRecapData.totalAlpha} Alpha</span>
                </>
              ) : (
                <>
                  <span>Tahun Ajaran {annualAcademicYearLabel} · {annualPeriodLabel}</span>
                  <span className="mx-1.5 text-slate-400" aria-hidden="true">·</span>
                  <span className="font-semibold text-sky-700">{annualRecapData.totalSakit} Sakit</span>
                  <span className="mx-1.5 text-slate-400" aria-hidden="true">·</span>
                  <span className="font-semibold text-amber-700">{annualRecapData.totalIzin} Izin</span>
                  <span className="mx-1.5 text-slate-400" aria-hidden="true">·</span>
                  <span className="font-semibold text-rose-700">{annualRecapData.totalAlpha} Alpha</span>
                </>
              )}
            </p>
          </div>
        </div>

        {/* Sub-menu Switcher & Admin Actions */}
        <div className="border-t border-slate-100 pt-4 flex flex-wrap items-center justify-between gap-2">
          <div
            className="inline-flex flex-wrap items-center gap-1 rounded-xl border border-slate-200 bg-slate-50/70 p-1"
            role="tablist"
            aria-label="Sub menu absensi"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeSubMenu === 'laporan'}
              onClick={() => setActiveSubMenu('laporan')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                activeSubMenu === 'laporan'
                  ? 'bg-rose-600 text-white'
                  : 'text-slate-600 hover:bg-white hover:text-slate-900'
              }`}
            >
              <ClipboardList className="h-3.5 w-3.5" />
              Laporan Absensi
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeSubMenu === 'rekap_bulanan'}
              onClick={() => setActiveSubMenu('rekap_bulanan')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                activeSubMenu === 'rekap_bulanan'
                  ? 'bg-sky-600 text-white'
                  : 'text-slate-600 hover:bg-white hover:text-slate-900'
              }`}
            >
              <CalendarDays className="h-3.5 w-3.5" />
              Rekap Bulanan
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeSubMenu === 'rekap_tahunan'}
              onClick={() => setActiveSubMenu('rekap_tahunan')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                activeSubMenu === 'rekap_tahunan'
                  ? 'bg-violet-600 text-white'
                  : 'text-slate-600 hover:bg-white hover:text-slate-900'
              }`}
            >
              <CalendarRange className="h-3.5 w-3.5" />
              Rekap Tahunan
            </button>
          </div>

          {isAdmin && attendanceRecords.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setDeleteAllError(null);
                setShowDeleteAllModal(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-semibold text-rose-700 transition-colors hover:bg-rose-100 hover:border-rose-300 whitespace-nowrap shrink-0"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Hapus Semua Data Absensi
            </button>
          )}
        </div>
      </div>

      {deleteAllNotice && (
        <div
          role="status"
          className="flex items-start justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-medium text-emerald-900"
        >
          <span>{deleteAllNotice}</span>
          <button
            type="button"
            onClick={() => setDeleteAllNotice(null)}
            className="text-emerald-700 hover:text-emerald-950"
            aria-label="Tutup pemberitahuan"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {activeSubMenu === 'laporan' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left: Input Form */}
          <section className="lg:col-span-5 rounded-xl border border-slate-200 bg-white overflow-hidden">
            <div className="border-b border-slate-200 px-6 py-4">
              <h2 className="font-display text-base font-semibold text-slate-900">
                Catat Ketidakhadiran Baru
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                Data langsung tersinkronisasi ke Rekap Bulanan & Rekap Tahunan
              </p>
            </div>

            <form onSubmit={handleSubmit} className="p-6 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="abs-date"
                    className="block text-xs font-medium text-slate-700 mb-1.5"
                  >
                    Tanggal Tidak Masuk
                  </label>
                  <input
                    id="abs-date"
                    type="date"
                    value={date}
                    onChange={(e) => {
                      manualFormDateRef.current = true;
                      setDate(e.target.value);
                    }}
                    required
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none tabular-nums"
                  />
                </div>

                <div>
                  <label
                    htmlFor="abs-student"
                    className="block text-xs font-medium text-slate-700 mb-1.5"
                  >
                    Nama Siswa
                  </label>
                  <select
                    id="abs-student"
                    value={studentId}
                    onChange={(e) => setStudentId(e.target.value)}
                    required
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                  >
                    {sortedStudents.map((s) => (
                      <option key={s.id} value={s.id}>
                        {String(s.absenNo).padStart(2, '0')}. {s.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <span className="block text-xs font-medium text-slate-700 mb-1.5">
                  Status Ketidakhadiran
                </span>
                <div className="grid grid-cols-3 gap-2">
                  {ABSENCE_TYPES.map((opt) => {
                    const active = status === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => {
                          setStatus(opt.value);
                          setSubmitError(null);
                        }}
                        className={`rounded-lg border px-3 py-2.5 text-left transition-colors ${
                          active
                            ? opt.activeClass
                            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <span className="block text-xs font-semibold">{opt.label}</span>
                        <span
                          className={`mt-0.5 block text-[11px] leading-tight ${
                            active ? opt.subTextClass : 'text-slate-500'
                          }`}
                        >
                          {opt.value === 'alpha' ? 'Tanpa bukti' : 'Wajib bukti'}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Proof Upload Zone */}
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-xs font-medium text-slate-700">
                    Bukti Surat Keterangan / Foto Pendukung
                  </label>
                  <span
                    className={`text-xs font-medium ${
                      requiresProof ? 'text-red-700' : 'text-slate-500'
                    }`}
                  >
                    {requiresProof ? 'Wajib diunggah' : 'Opsional untuk Alpha'}
                  </span>
                </div>

                {!proofUrl ? (
                  <div
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={(e) => {
                      e.preventDefault();
                      handleFileSelected(e.dataTransfer.files[0]);
                    }}
                    className="rounded-lg border border-dashed border-slate-300 bg-slate-50 px-4 py-5 text-center transition-colors hover:border-blue-400 hover:bg-blue-50/30"
                  >
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/jpeg,image/png,image/webp,application/pdf"
                      onChange={(e) => handleFileSelected(e.target.files?.[0])}
                      className="sr-only"
                      id="proof-file-input"
                    />
                    <Upload className="mx-auto h-6 w-6 text-slate-400" />
                    <p className="mt-2 text-xs font-medium text-slate-800">
                      {uploading
                        ? 'Mengunggah dokumen bukti...'
                        : 'Unggah foto surat dokter, chat izin orang tua, atau PDF'}
                    </p>
                    <p className="mt-1 text-[11px] text-slate-500">
                      Format JPG, PNG, WebP, atau PDF · Maksimal 5 MB
                    </p>
                    <label
                      htmlFor="proof-file-input"
                      className="mt-3 inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      Pilih File dari Perangkat
                    </label>
                  </div>
                ) : (
                  <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      {proofMimeType === 'application/pdf' ? (
                        <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-md border border-slate-200 bg-white text-red-600">
                          <FileText className="h-5 w-5" />
                        </div>
                      ) : (
                        <img
                          src={resolveAppUrl(proofUrl)}
                          alt="Pratinjau bukti surat"
                          width={48}
                          height={48}
                          decoding="async"
                          referrerPolicy="no-referrer"
                          className="h-12 w-12 shrink-0 rounded-md border border-slate-200 object-cover bg-white"
                        />
                      )}
                      <div className="min-w-0">
                        <p className="truncate text-xs font-medium text-slate-900">
                          {proofFileName}
                        </p>
                        <p className="mt-0.5 text-[11px] font-medium text-emerald-700">
                          Terunggah dan siap dilampirkan
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={clearUploadedFile}
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 hover:bg-red-50 hover:text-red-600"
                      aria-label="Hapus file bukti"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                )}

                {uploadError && (
                  <p className="mt-1.5 text-xs font-medium text-red-700">{uploadError}</p>
                )}
              </div>

              <div>
                <label
                  htmlFor="abs-reason"
                  className="block text-xs font-medium text-slate-700 mb-1.5"
                >
                  Keterangan / Alasan
                </label>
                <textarea
                  id="abs-reason"
                  rows={2}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="Contoh: Demam tinggi sejak semalam, istirahat sesuai anjuran dokter klinik"
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                />
              </div>

              {submitError && (
                <div className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700">
                  {submitError}
                </div>
              )}

              {submitSuccess && (
                <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-medium text-emerald-800">
                  {submitSuccess}
                </div>
              )}

              <button
                type="submit"
                disabled={submitting || uploading || (requiresProof && !proofUrl)}
                className="w-full rounded-lg bg-rose-600 px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-rose-700 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {submitting
                  ? 'Menyimpan Laporan...'
                  : requiresProof && !proofUrl
                  ? 'Unggah Bukti Surat / Foto Terlebih Dahulu'
                  : 'Simpan Laporan Ketidakhadiran'}
              </button>
            </form>
          </section>

          {/* Right: Absence Records Table */}
          <section className="lg:col-span-7 rounded-xl border border-slate-200 bg-white overflow-hidden">
            <div className="border-b border-slate-200 px-6 py-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-display text-base font-semibold text-slate-900">
                    Daftar Siswa Tidak Masuk
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-500 tabular-nums">
                    Menampilkan {absenceRecords.length} catatan ketidakhadiran
                    {filterDate !== 'semua' ? ` · Tanggal ${formatDateId(filterDate)}` : ' · Riwayat Harian'}
                    {!isAdmin && ' · Catatan tersimpan tidak dapat dihapus oleh akun siswa'}
                  </p>
                </div>
                <div className="inline-flex items-center gap-1 rounded-lg bg-slate-100 p-1">
                  {(['semua', 'sakit', 'izin', 'alpha'] as const).map((st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setFilterStatus(st)}
                      className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                        filterStatus === st
                          ? st === 'sakit'
                            ? 'bg-sky-600 text-white'
                            : st === 'izin'
                            ? 'bg-amber-500 text-white'
                            : st === 'alpha'
                            ? 'bg-rose-600 text-white'
                            : 'bg-indigo-600 text-white'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {st === 'semua' ? 'Semua' : STATUS_DISPLAY[st].label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {/* Filter Tanggal Harian */}
                <div className="flex items-center gap-1.5">
                  <label htmlFor="filter-abs-date" className="text-xs font-semibold text-slate-600 whitespace-nowrap">
                    Tanggal:
                  </label>
                  <input
                    id="filter-abs-date"
                    type="date"
                    value={filterDate === 'semua' ? '' : filterDate}
                    onChange={(e) => setFilterDate(e.target.value || 'semua')}
                    className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-700 focus:border-blue-600 focus:outline-none tabular-nums"
                  />
                  {filterDate !== 'semua' && (
                    <button
                      type="button"
                      onClick={() => setFilterDate('semua')}
                      className="rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-50"
                      title="Tampilkan semua riwayat tanggal"
                    >
                      &times; Semua
                    </button>
                  )}
                </div>

                <select
                  value={filterMonth}
                  onChange={(e) => setFilterMonth(e.target.value)}
                  aria-label="Filter bulan absensi"
                  className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-700 focus:border-blue-600 focus:outline-none"
                >
                  <option value="semua">Semua Bulan</option>
                  {availableMonths.map((m) => (
                    <option key={m} value={m}>
                      {formatMonthId(m)}
                    </option>
                  ))}
                </select>

                <div className="relative flex-1 min-w-[180px]">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Cari nama, NIS siswa, atau alasan..."
                    className="w-full rounded-lg border border-slate-200 bg-white py-1.5 pl-8 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
                  />
                </div>
              </div>
            </div>

            {absenceRecords.length === 0 ? (
              <div className="px-6 py-12 text-center text-sm text-slate-500">
                Tidak ada laporan ketidakhadiran yang cocok dengan filter ini.
              </div>
            ) : (
              <div className="divide-y divide-slate-200">
                {visibleAbsenceRecords.map((rec) => {
                  const student = studentMap.get(rec.studentId);
                  const st = STATUS_DISPLAY[rec.status] || {
                    label: rec.status,
                    cls: 'text-slate-700',
                    badgeCls: 'bg-slate-50 text-slate-700 border-slate-200',
                  };
                  return (
                    <div
                      key={rec.id}
                      className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-6 py-4 hover:bg-slate-50 transition-colors"
                    >
                      <div className="flex items-start gap-3 min-w-0">
                        {student && (
                          <AvatarCircle
                            name={student.name}
                            src={student.avatarUrl}
                            size="sm"
                          />
                        )}
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
                            <button
                              type="button"
                              onClick={() => student && onSelectStudent(student)}
                              className="font-medium text-slate-900 hover:text-blue-600 text-left"
                            >
                              {student?.name || 'Siswa'}
                            </button>
                            <span
                              className={`inline-flex items-center rounded-md border px-1.5 py-0.5 text-[11px] font-semibold ${st.badgeCls}`}
                            >
                              {st.label}
                            </span>
                            <span className="inline-flex items-center rounded-md bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-700 tabular-nums">
                              {formatDateId(rec.date)}
                            </span>
                          </div>
                          <p className="mt-1 text-xs text-slate-600">
                            {rec.reason || 'Tidak ada catatan alasan tambahan.'}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
                        {rec.proofUrl ? (
                          <button
                            type="button"
                            onClick={() => onInspectProof(rec)}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-blue-700 hover:bg-blue-50 whitespace-nowrap shrink-0"
                          >
                            {rec.proofMimeType === 'application/pdf' ? (
                              <FileText className="h-3.5 w-3.5" />
                            ) : (
                              <ImageIcon className="h-3.5 w-3.5" />
                            )}
                            Lihat Bukti
                          </button>
                        ) : (
                          <span className="text-xs text-slate-400 px-2 whitespace-nowrap">
                            Tanpa surat
                          </span>
                        )}
                        {isAdmin && (
                          <button
                            type="button"
                            onClick={() => handleDelete(rec.id)}
                            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-red-50 hover:text-red-600 transition-colors"
                            title="Hapus catatan"
                            aria-label={`Hapus catatan ${student?.name || ''}`}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
                {absenceRecords.length > visibleAbsenceLimit && (
                  <div className="bg-slate-50/60 px-6 py-3 text-center">
                    <button
                      type="button"
                      onClick={() => setVisibleAbsenceLimit((n) => n + 30)}
                      className="rounded-lg border border-slate-200 bg-white px-4 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      Tampilkan {Math.min(30, absenceRecords.length - visibleAbsenceLimit)} catatan lainnya (
                      {absenceRecords.length - visibleAbsenceLimit} tersisa)
                    </button>
                  </div>
                )}
              </div>
            )}
          </section>
        </div>
      ) : activeSubMenu === 'rekap_bulanan' ? (
        /* Sub-menu: Rekap Bulanan */
        <div className="space-y-4">
          {/* KPI Summary Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <p className="text-xs font-medium text-slate-500">Hari Efektif Tercatat</p>
              <p className="mt-1 font-display text-2xl font-bold text-slate-900 tabular-nums">
                {monthlyRecapData.effectiveDays}
                <span className="ml-1 text-xs font-medium text-slate-500">hari</span>
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <p className="text-xs font-medium text-slate-500">Persentase Kehadiran</p>
              <p className="mt-1 font-display text-2xl font-bold text-emerald-700 tabular-nums">
                {monthlyRecapData.overallRate}%
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <p className="text-xs font-medium text-slate-500">Total Sakit</p>
              <p className="mt-1 font-display text-2xl font-bold text-sky-700 tabular-nums">
                {monthlyRecapData.totalSakit}
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <p className="text-xs font-medium text-slate-500">Total Izin</p>
              <p className="mt-1 font-display text-2xl font-bold text-amber-700 tabular-nums">
                {monthlyRecapData.totalIzin}
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4 col-span-2 sm:col-span-1">
              <p className="text-xs font-medium text-slate-500">Total Alpha</p>
              <p className="mt-1 font-display text-2xl font-bold text-rose-700 tabular-nums">
                {monthlyRecapData.totalAlpha}
              </p>
            </div>
          </div>

          <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
            <div className="flex flex-col gap-3 border-b border-slate-200 p-4 lg:flex-row lg:items-center lg:justify-between">
              <div className="flex flex-wrap items-center gap-3">
                <input
                  type="month"
                  value={recapMonth}
                  onChange={(e) => {
                    manualRecapMonthRef.current = true;
                    setRecapMonth(e.target.value);
                  }}
                  aria-label="Pilih bulan rekap kehadiran"
                  className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-800 focus:border-sky-500 focus:outline-none tabular-nums"
                />

                <div className="inline-flex items-center gap-1 rounded-lg bg-slate-100 p-1">
                  <button
                    type="button"
                    onClick={() => setRecapFilter('semua')}
                    className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                      recapFilter === 'semua'
                        ? 'bg-indigo-600 text-white shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Semua Siswa ({monthlyRecapData.rows.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setRecapFilter('ada_absen')}
                    className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                      recapFilter === 'ada_absen'
                        ? 'bg-amber-500 text-white shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Pernah Tidak Masuk
                  </button>
                  <button
                    type="button"
                    onClick={() => setRecapFilter('hadir_penuh')}
                    className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                      recapFilter === 'hadir_penuh'
                        ? 'bg-emerald-600 text-white shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Nihil Absen
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="relative w-full sm:w-60">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={recapSearch}
                    onChange={(e) => setRecapSearch(e.target.value)}
                    placeholder="Cari nama atau NIS siswa..."
                    className="w-full rounded-lg border border-slate-200 bg-white py-2 pl-8 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-sky-500 focus:outline-none"
                  />
                </div>

                <button
                  type="button"
                  disabled={exportingPdf}
                  onClick={async () => {
                    setExportingPdf(true);
                    try {
                      const { downloadMonthlyAttendancePdf } = await import('../utils/pdfReports');
                      downloadMonthlyAttendancePdf({
                        month: recapMonth,
                        settings,
                        students,
                        attendanceRecords,
                      });
                    } finally {
                      setExportingPdf(false);
                    }
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-sky-700 disabled:opacity-60 whitespace-nowrap shrink-0"
                >
                  <FileDown className="h-3.5 w-3.5" />
                  {exportingPdf ? 'Menyiapkan...' : 'Unduh PDF'}
                </button>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 bg-slate-50/90 text-xs font-medium text-slate-500">
                  <tr>
                    <th className="px-4 py-3 w-12">No</th>
                    <th className="px-4 py-3 min-w-[220px]">Nama Siswa</th>
                    <th className="px-4 py-3 text-center text-emerald-700 font-semibold">Hadir</th>
                    <th className="px-4 py-3 text-center text-sky-700 font-semibold">Sakit</th>
                    <th className="px-4 py-3 text-center text-amber-700 font-semibold">Izin</th>
                    <th className="px-4 py-3 text-center text-rose-700 font-semibold">Alpha</th>
                    <th className="px-4 py-3 text-center font-semibold text-slate-700">% Hadir</th>
                    <th className="px-5 py-3 min-w-[185px]">Keterangan</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {filteredRecapRows.length === 0 ? (
                    <tr>
                      <td
                        colSpan={8}
                        className="px-6 py-10 text-center text-sm text-slate-500"
                      >
                        Tidak ada siswa yang sesuai dengan filter atau pencarian pada bulan ini.
                      </td>
                    </tr>
                  ) : (
                    visibleRecapRows.map(
                      ({
                        student,
                        hadir,
                        sakit,
                        izin,
                        alpha,
                        totalAbsent,
                        attendanceRate,
                        latestProofRec,
                      }) => (
                        <tr
                          key={student.id}
                          className={`transition-colors ${
                            alpha > 0
                              ? 'bg-red-50/20 hover:bg-red-50/40'
                              : 'hover:bg-slate-50'
                          }`}
                        >
                          <td className="px-4 py-3 font-mono text-xs text-slate-500 tabular-nums">
                            {String(student.absenNo).padStart(2, '0')}
                          </td>
                          <td className="px-4 py-3">
                            <div className="flex items-center gap-3">
                              <AvatarCircle
                                name={student.name}
                                src={student.avatarUrl}
                                size="sm"
                              />
                              <div className="min-w-0">
                                <button
                                  type="button"
                                  onClick={() => onSelectStudent(student)}
                                  className="font-medium text-slate-900 hover:text-blue-600 text-left block truncate"
                                >
                                  {student.name}
                                </button>
                                <p className="text-[11px] text-slate-500 tabular-nums">
                                  NIS {student.nis}
                                  {student.role ? ` · ${student.role}` : ''}
                                </p>
                              </div>
                            </div>
                          </td>
                          <td className="px-4 py-3 text-center font-mono text-xs font-semibold text-emerald-700 tabular-nums">
                            {hadir}
                          </td>
                          <td
                            className={`px-4 py-3 text-center font-mono text-xs font-semibold tabular-nums ${
                              sakit > 0 ? 'text-sky-700' : 'text-slate-400'
                            }`}
                          >
                            {sakit}
                          </td>
                          <td
                            className={`px-4 py-3 text-center font-mono text-xs font-semibold tabular-nums ${
                              izin > 0 ? 'text-amber-700' : 'text-slate-400'
                            }`}
                          >
                            {izin}
                          </td>
                          <td
                            className={`px-4 py-3 text-center font-mono text-xs font-semibold tabular-nums ${
                              alpha > 0 ? 'text-red-700' : 'text-slate-400'
                            }`}
                          >
                            {alpha}
                          </td>
                          <td className="px-4 py-3 text-center font-mono text-xs font-semibold text-slate-700 tabular-nums">
                            {attendanceRate !== null ? `${attendanceRate.toFixed(0)}%` : '—'}
                          </td>
                          <td className="px-5 py-3 text-xs">
                            <div className="flex items-center justify-between gap-2">
                              {totalAbsent === 0 ? (
                                <span className="font-medium text-emerald-700">
                                  Hadir Penuh
                                </span>
                              ) : (
                                <span
                                  className={`font-medium tabular-nums ${
                                    alpha > 0 ? 'text-red-700' : 'text-slate-700'
                                  }`}
                                >
                                  {totalAbsent}x tidak masuk
                                </span>
                              )}
                              {latestProofRec && (
                                <button
                                  type="button"
                                  onClick={() => onInspectProof(latestProofRec)}
                                  className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-blue-700 hover:bg-blue-50 whitespace-nowrap shrink-0"
                                >
                                  <FileText className="h-3 w-3" />
                                  Bukti
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      )
                    )
                  )}
                </tbody>
                <tfoot className="border-t border-slate-200 bg-slate-50 text-xs font-semibold text-slate-700">
                  <tr>
                    <td colSpan={2} className="px-4 py-3">
                      Total Keseluruhan ({monthlyRecapData.rows.length} Siswa)
                    </td>
                    <td className="px-4 py-3 text-center font-mono text-emerald-700 tabular-nums">
                      {monthlyRecapData.totalHadir}
                    </td>
                    <td className="px-4 py-3 text-center font-mono text-sky-700 tabular-nums">
                      {monthlyRecapData.totalSakit}
                    </td>
                    <td className="px-4 py-3 text-center font-mono text-amber-700 tabular-nums">
                      {monthlyRecapData.totalIzin}
                    </td>
                    <td className="px-4 py-3 text-center font-mono text-red-700 tabular-nums">
                      {monthlyRecapData.totalAlpha}
                    </td>
                    <td className="px-4 py-3 text-center font-mono text-emerald-700 tabular-nums">
                      {monthlyRecapData.overallRate}%
                    </td>
                    <td className="px-5 py-3 font-mono text-slate-700 tabular-nums">
                      {monthlyRecapData.totalAbsentAll} total ketidakhadiran
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
            {filteredRecapRows.length > visibleRecapLimit && (
              <div className="border-t border-slate-200 bg-slate-50/60 px-6 py-3 text-center">
                <button
                  type="button"
                  onClick={() => setVisibleRecapLimit((n) => n + 40)}
                  className="rounded-lg border border-slate-200 bg-white px-4 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Tampilkan {Math.min(40, filteredRecapRows.length - visibleRecapLimit)} siswa lainnya (
                  {filteredRecapRows.length - visibleRecapLimit} tersisa)
                </button>
              </div>
            )}
          </section>
        </div>
      ) : (
        /* Sub-menu: Rekap Tahunan (Semester 1 = Juli–Desember, Semester 2 = Januari–Juni) */
        <div className="space-y-4">
          {/* KPI Summary Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <p className="text-xs font-medium text-slate-500">Hari Efektif Tercatat</p>
              <p className="mt-1 font-display text-2xl font-bold text-slate-900 tabular-nums">
                {annualRecapData.effectiveDays}
                <span className="ml-1 text-xs font-medium text-slate-500">hari</span>
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <p className="text-xs font-medium text-slate-500">Rata-rata Kehadiran</p>
              <p className="mt-1 font-display text-2xl font-bold text-emerald-700 tabular-nums">
                {annualRecapData.overallRate}%
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <p className="text-xs font-medium text-slate-500">Total Sakit</p>
              <p className="mt-1 font-display text-2xl font-bold text-sky-700 tabular-nums">
                {annualRecapData.totalSakit}
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <p className="text-xs font-medium text-slate-500">Total Izin</p>
              <p className="mt-1 font-display text-2xl font-bold text-amber-700 tabular-nums">
                {annualRecapData.totalIzin}
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4 col-span-2 sm:col-span-1">
              <p className="text-xs font-medium text-slate-500">Total Alpha</p>
              <p className="mt-1 font-display text-2xl font-bold text-rose-700 tabular-nums">
                {annualRecapData.totalAlpha}
              </p>
            </div>
          </div>

          <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
            {/* Toolbar: Tahun Ajaran, Semester 1 / Semester 2 / Tahunan, Filters, Search, PDF */}
            <div className="flex flex-col gap-3 border-b border-slate-200 p-4">
              <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                <div className="flex flex-wrap items-center gap-2.5">
                  <select
                    value={annualStartYear}
                    onChange={(e) => {
                      manualAnnualYearRef.current = true;
                      setAnnualStartYear(Number(e.target.value));
                    }}
                    aria-label="Pilih tahun ajaran"
                    className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-800 focus:border-violet-500 focus:outline-none tabular-nums"
                  >
                    {academicYearOptions.map((y) => (
                      <option key={y} value={y}>
                        TA {y}/{y + 1}
                      </option>
                    ))}
                  </select>

                  {/* Semester Switcher */}
                  <div
                    className="inline-flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1"
                    role="tablist"
                    aria-label="Pilih periode semester"
                  >
                    <button
                      type="button"
                      role="tab"
                      aria-selected={annualPeriod === 'semester1'}
                      onClick={() => setAnnualPeriod('semester1')}
                      className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                        annualPeriod === 'semester1'
                          ? 'bg-violet-600 text-white shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Semester 1 (Jul–Des {annualStartYear})
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={annualPeriod === 'semester2'}
                      onClick={() => setAnnualPeriod('semester2')}
                      className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                        annualPeriod === 'semester2'
                          ? 'bg-indigo-600 text-white shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Semester 2 (Jan–Jun {annualStartYear + 1})
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={annualPeriod === 'tahunan'}
                      onClick={() => setAnnualPeriod('tahunan')}
                      className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                        annualPeriod === 'tahunan'
                          ? 'bg-slate-800 text-white shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      1 Tahun (Jul–Jun)
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative w-full sm:w-56">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                    <input
                      type="text"
                      value={annualSearch}
                      onChange={(e) => setAnnualSearch(e.target.value)}
                      placeholder="Cari nama atau NIS siswa..."
                      className="w-full rounded-lg border border-slate-200 bg-white py-2 pl-8 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-violet-500 focus:outline-none"
                    />
                  </div>

                  <button
                    type="button"
                    disabled={exportingPdf}
                    onClick={async () => {
                      setExportingPdf(true);
                      try {
                        const { downloadAnnualAttendancePdf } = await import('../utils/pdfReports');
                        downloadAnnualAttendancePdf({
                          academicYearLabel: annualAcademicYearLabel,
                          periodType: annualPeriod,
                          periodLabel: annualPeriodLabel,
                          months: activeAnnualMonths,
                          settings,
                          students,
                          attendanceRecords,
                        });
                      } finally {
                        setExportingPdf(false);
                      }
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-violet-600 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-violet-700 disabled:opacity-60 whitespace-nowrap shrink-0"
                  >
                    <FileDown className="h-3.5 w-3.5" />
                    {exportingPdf ? 'Menyiapkan...' : 'Unduh PDF'}
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="inline-flex items-center gap-1 rounded-lg bg-white border border-slate-200 p-1">
                  <button
                    type="button"
                    onClick={() => setAnnualFilter('semua')}
                    className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                      annualFilter === 'semua'
                        ? 'bg-indigo-600 text-white shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Semua Siswa ({annualRecapData.rows.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setAnnualFilter('ada_absen')}
                    className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                      annualFilter === 'ada_absen'
                        ? 'bg-amber-500 text-white shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Pernah Tidak Masuk
                  </button>
                  <button
                    type="button"
                    onClick={() => setAnnualFilter('hadir_penuh')}
                    className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                      annualFilter === 'hadir_penuh'
                        ? 'bg-emerald-600 text-white shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Nihil Absen
                  </button>
                </div>

                <p className="text-[11px] text-slate-500">
                  Klik kartu bulan di bawah untuk membuka detail rekap bulanan.
                </p>
              </div>
            </div>

            {/* Per-month Breakdown Strip */}
            <div className="border-b border-slate-200 bg-slate-50/50 px-4 py-3.5">
              <div
                className={`grid gap-2.5 ${
                  annualPeriod === 'tahunan'
                    ? 'grid-cols-2 sm:grid-cols-4 lg:grid-cols-6'
                    : 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-6'
                }`}
              >
                {annualRecapData.monthlyBreakdown.map((mb) => (
                  <button
                    key={mb.month}
                    type="button"
                    onClick={() => openMonthInRecap(mb.month)}
                    className="rounded-xl border border-slate-200 bg-white p-2.5 text-left transition-all hover:border-indigo-300 hover:shadow-xs"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-slate-900">
                        {mb.shortLabel} {mb.year}
                      </span>
                      <span className="text-[11px] font-mono text-slate-400 tabular-nums">
                        {mb.days}h
                      </span>
                    </div>
                    <div className="mt-1.5 flex items-center gap-2 text-[11px] font-mono tabular-nums">
                      <span className={mb.sakit > 0 ? 'font-semibold text-sky-700' : 'text-slate-400'}>
                        S:{mb.sakit}
                      </span>
                      <span className={mb.izin > 0 ? 'font-semibold text-amber-700' : 'text-slate-400'}>
                        I:{mb.izin}
                      </span>
                      <span className={mb.alpha > 0 ? 'font-semibold text-rose-700' : 'text-slate-400'}>
                        A:{mb.alpha}
                      </span>
                    </div>
                  </button>
                ))}
              </div>
            </div>

            {/* Student Annual Table */}
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 bg-slate-50/90 text-xs font-medium text-slate-500">
                  <tr>
                    <th className="px-4 py-3 w-12">No</th>
                    <th className="px-4 py-3 min-w-[210px]">Nama Siswa</th>
                    {annualPeriod === 'tahunan' ? (
                      <>
                        <th className="px-3 py-3 text-center text-violet-700 font-semibold whitespace-nowrap">
                          Sem 1 (Jul–Des)
                        </th>
                        <th className="px-3 py-3 text-center text-indigo-700 font-semibold whitespace-nowrap">
                          Sem 2 (Jan–Jun)
                        </th>
                      </>
                    ) : (
                      activeAnnualMonths.map((m) => {
                        const code = m.slice(5, 7);
                        return (
                          <th
                            key={m}
                            className="px-2.5 py-3 text-center font-semibold text-slate-600 whitespace-nowrap"
                          >
                            {SHORT_MONTH_LABELS[code] || code}
                          </th>
                        );
                      })
                    )}
                    <th className="px-3 py-3 text-center text-sky-700 font-semibold">S</th>
                    <th className="px-3 py-3 text-center text-amber-700 font-semibold">I</th>
                    <th className="px-3 py-3 text-center text-rose-700 font-semibold">A</th>
                    <th className="px-3 py-3 text-center font-semibold text-slate-700 whitespace-nowrap">
                      Total Absen
                    </th>
                    <th className="px-4 py-3 text-right font-semibold text-emerald-700 whitespace-nowrap">
                      % Hadir
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {filteredAnnualRows.length === 0 ? (
                    <tr>
                      <td
                        colSpan={annualPeriod === 'tahunan' ? 9 : activeAnnualMonths.length + 7}
                        className="px-6 py-10 text-center text-sm text-slate-500"
                      >
                        Tidak ada siswa yang sesuai dengan filter atau pencarian pada periode ini.
                      </td>
                    </tr>
                  ) : (
                    visibleAnnualRows.map((row) => {
                      const s1Total = row.sem1.sakit + row.sem1.izin + row.sem1.alpha;
                      const s2Total = row.sem2.sakit + row.sem2.izin + row.sem2.alpha;
                      return (
                        <tr
                          key={row.student.id}
                          className={`transition-colors ${
                            row.alpha > 0
                              ? 'bg-red-50/20 hover:bg-red-50/40'
                              : 'hover:bg-slate-50'
                          }`}
                        >
                          <td className="px-4 py-3 font-mono text-xs text-slate-500 tabular-nums">
                            {String(row.student.absenNo).padStart(2, '0')}
                          </td>
                          <td className="px-4 py-3">
                            <div className="flex items-center gap-3">
                              <AvatarCircle
                                name={row.student.name}
                                src={row.student.avatarUrl}
                                size="sm"
                              />
                              <div className="min-w-0">
                                <button
                                  type="button"
                                  onClick={() => onSelectStudent(row.student)}
                                  className="font-medium text-slate-900 hover:text-blue-600 text-left block truncate"
                                >
                                  {row.student.name}
                                </button>
                                <p className="text-[11px] text-slate-500 tabular-nums">
                                  NIS {row.student.nis}
                                </p>
                              </div>
                            </div>
                          </td>

                          {annualPeriod === 'tahunan' ? (
                            <>
                              <td className="px-3 py-3 text-center font-mono text-xs tabular-nums whitespace-nowrap">
                                {s1Total === 0 ? (
                                  <span className="text-slate-300">0</span>
                                ) : (
                                  <span className="inline-flex items-center gap-1 text-[11px]">
                                    <span className="text-sky-700 font-semibold">{row.sem1.sakit}S</span>
                                    <span className="text-amber-700 font-semibold">{row.sem1.izin}I</span>
                                    <span className="text-rose-700 font-semibold">{row.sem1.alpha}A</span>
                                  </span>
                                )}
                              </td>
                              <td className="px-3 py-3 text-center font-mono text-xs tabular-nums whitespace-nowrap">
                                {s2Total === 0 ? (
                                  <span className="text-slate-300">0</span>
                                ) : (
                                  <span className="inline-flex items-center gap-1 text-[11px]">
                                    <span className="text-sky-700 font-semibold">{row.sem2.sakit}S</span>
                                    <span className="text-amber-700 font-semibold">{row.sem2.izin}I</span>
                                    <span className="text-rose-700 font-semibold">{row.sem2.alpha}A</span>
                                  </span>
                                )}
                              </td>
                            </>
                          ) : (
                            activeAnnualMonths.map((m) => {
                              const cell = row.byMonth[m];
                              return (
                                <td
                                  key={m}
                                  className="px-2.5 py-3 text-center font-mono text-xs tabular-nums"
                                >
                                  {cell && cell.absent > 0 ? (
                                    <span
                                      title={`Sakit: ${cell.sakit}, Izin: ${cell.izin}, Alpha: ${cell.alpha}`}
                                      className={`inline-flex min-w-[22px] justify-center rounded px-1.5 py-0.5 text-[11px] font-semibold ${
                                        cell.alpha > 0
                                          ? 'bg-rose-100 text-rose-700'
                                          : 'bg-amber-100 text-amber-800'
                                      }`}
                                    >
                                      {cell.absent}
                                    </span>
                                  ) : (
                                    <span className="text-slate-300">·</span>
                                  )}
                                </td>
                              );
                            })
                          )}

                          <td
                            className={`px-3 py-3 text-center font-mono text-xs font-semibold tabular-nums ${
                              row.sakit > 0 ? 'text-sky-700' : 'text-slate-400'
                            }`}
                          >
                            {row.sakit}
                          </td>
                          <td
                            className={`px-3 py-3 text-center font-mono text-xs font-semibold tabular-nums ${
                              row.izin > 0 ? 'text-amber-700' : 'text-slate-400'
                            }`}
                          >
                            {row.izin}
                          </td>
                          <td
                            className={`px-3 py-3 text-center font-mono text-xs font-semibold tabular-nums ${
                              row.alpha > 0 ? 'text-rose-700' : 'text-slate-400'
                            }`}
                          >
                            {row.alpha}
                          </td>
                          <td className="px-3 py-3 text-center font-mono text-xs font-semibold tabular-nums">
                            {row.totalAbsent === 0 ? (
                              <span className="text-slate-400">0</span>
                            ) : (
                              <span className={row.alpha > 0 ? 'text-rose-700' : 'text-slate-800'}>
                                {row.totalAbsent}x
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-3 text-right font-mono text-xs font-semibold text-emerald-700 tabular-nums">
                            {row.attendanceRate !== null ? `${row.attendanceRate.toFixed(0)}%` : '—'}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
                <tfoot className="border-t border-slate-200 bg-slate-50 text-xs font-semibold text-slate-700">
                  <tr>
                    <td colSpan={2} className="px-4 py-3">
                      Total Keseluruhan ({annualRecapData.rows.length} Siswa)
                    </td>
                    {annualPeriod === 'tahunan' ? (
                      <>
                        <td className="px-3 py-3 text-center font-mono text-violet-700 tabular-nums">
                          {annualRecapData.sem1TotalAbsent}x
                        </td>
                        <td className="px-3 py-3 text-center font-mono text-indigo-700 tabular-nums">
                          {annualRecapData.sem2TotalAbsent}x
                        </td>
                      </>
                    ) : (
                      annualRecapData.monthlyBreakdown.map((mb) => (
                        <td
                          key={mb.month}
                          className="px-2.5 py-3 text-center font-mono text-slate-700 tabular-nums"
                        >
                          {mb.totalAbsent > 0 ? mb.totalAbsent : '·'}
                        </td>
                      ))
                    )}
                    <td className="px-3 py-3 text-center font-mono text-sky-700 tabular-nums">
                      {annualRecapData.totalSakit}
                    </td>
                    <td className="px-3 py-3 text-center font-mono text-amber-700 tabular-nums">
                      {annualRecapData.totalIzin}
                    </td>
                    <td className="px-3 py-3 text-center font-mono text-rose-700 tabular-nums">
                      {annualRecapData.totalAlpha}
                    </td>
                    <td className="px-3 py-3 text-center font-mono text-slate-800 tabular-nums">
                      {annualRecapData.totalAbsentAll}x
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-emerald-700 tabular-nums">
                      {annualRecapData.overallRate}%
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
            {filteredAnnualRows.length > visibleAnnualLimit && (
              <div className="border-t border-slate-200 bg-slate-50/60 px-6 py-3 text-center">
                <button
                  type="button"
                  onClick={() => setVisibleAnnualLimit((n) => n + 40)}
                  className="rounded-lg border border-slate-200 bg-white px-4 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Tampilkan {Math.min(40, filteredAnnualRows.length - visibleAnnualLimit)} siswa lainnya (
                  {filteredAnnualRows.length - visibleAnnualLimit} tersisa)
                </button>
              </div>
            )}
          </section>
        </div>
      )}

      {/* Confirm Delete All Attendance Modal */}
      {isAdmin && showDeleteAllModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => !deletingAll && setShowDeleteAllModal(false)}
        >
          <div
            className="w-full max-w-md rounded-xl border border-rose-200 bg-white overflow-hidden shadow-lg"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-rose-100 bg-rose-50/70 px-6 py-4">
              <h3 className="font-display text-base font-semibold text-rose-900">
                Hapus Semua Data Absensi?
              </h3>
              <button
                type="button"
                disabled={deletingAll}
                onClick={() => setShowDeleteAllModal(false)}
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 hover:bg-slate-100 disabled:opacity-50"
                aria-label="Tutup konfirmasi hapus semua data absensi"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="p-6 space-y-4 text-sm text-slate-700">
              <p>
                Tindakan ini akan menghapus seluruh{' '}
                <strong className="font-semibold text-slate-900 tabular-nums">
                  {totalAttendanceBreakdown.totalCount} catatan absensi
                </strong>{' '}
                (termasuk{' '}
                <strong className="font-semibold text-rose-700 tabular-nums">
                  {totalAttendanceBreakdown.absentCount} laporan Sakit/Izin/Alpha
                </strong>
                ) dari semua tanggal, rekap bulanan, dan rekap tahunan.
              </p>
              <p className="rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
                Data absensi yang telah dihapus tidak dapat dikembalikan langsung. Sebaiknya buat
                cadangan terlebih dahulu di menu Backup &amp; Restore jika sewaktu-waktu ingin
                memulihkannya.
              </p>

              {deleteAllError && (
                <p className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">
                  {deleteAllError}
                </p>
              )}

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  disabled={deletingAll}
                  onClick={() => setShowDeleteAllModal(false)}
                  className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                >
                  Batal
                </button>
                <button
                  type="button"
                  disabled={deletingAll}
                  onClick={handleConfirmDeleteAll}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-60"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>{deletingAll ? 'Menghapus...' : 'Ya, Hapus Semua Data Absensi'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
