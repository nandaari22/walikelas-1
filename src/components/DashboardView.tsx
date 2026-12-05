import { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  BellRing,
  CalendarCheck2,
  ClipboardList,
  FileDown,
  FileSpreadsheet,
  FileText,
  TrendingUp,
  UserCheck,
  UserX,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { deriveStudentMonthPaymentFromCash } from '../shared/duesCalculator';
import type {
  AttendanceRecord,
  CashTransaction,
  ClassSettings,
  MonthlyDueRecord,
  Student,
} from '../shared/types';
import {
  formatDateId,
  formatMonthId,
  formatRupiah,
  formatShortDateId,
  formatShortMonthId,
  getMondayOfWeek,
  getWeekSchoolDays,
  resolveAppUrl,
  shiftDate,
} from '../utils/formatters';
import { AvatarCircle } from './AvatarField';

export type AppSection =
  | 'dashboard'
  | 'cash'
  | 'dues'
  | 'absences'
  | 'students'
  | 'backup';

const HERO_BANNER_URL = '/src/assets/images/class_banner_editorial_1795950776925.jpg';

interface DashboardViewProps {
  settings: ClassSettings;
  students: Student[];
  cashTransactions: CashTransaction[];
  monthlyDues: MonthlyDueRecord[];
  attendanceRecords: AttendanceRecord[];
  onNavigate: (section: AppSection) => void;
  onInspectProof: (record: AttendanceRecord) => void;
  onSelectStudent: (student: Student) => void;
}

const STATUS_STYLE: Record<string, { label: string; text: string }> = {
  sakit: { label: 'Sakit', text: 'text-sky-700' },
  izin: { label: 'Izin', text: 'text-amber-700' },
  alpha: { label: 'Alpha', text: 'text-red-700' },
};

export function DashboardView({
  settings,
  students,
  cashTransactions,
  monthlyDues,
  attendanceRecords,
  onNavigate,
  onInspectProof,
  onSelectStudent,
}: DashboardViewProps) {
  const [hoveredWeekIdx, setHoveredWeekIdx] = useState<number | null>(null);
  const [hoveredMonthIdx, setHoveredMonthIdx] = useState<number | null>(null);
  const [bannerImgFailed, setBannerImgFailed] = useState(false);
  const [showPdfModal, setShowPdfModal] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);
  const studentMap = useMemo(
    () => new Map(students.map((s) => [s.id, s])),
    [students]
  );

  const fallbackToday = useMemo(() => new Date().toISOString().slice(0, 10), []);

  // Latest recorded school date
  const latestAttDate = useMemo(() => {
    if (attendanceRecords.length === 0) return fallbackToday;
    return attendanceRecords.reduce(
      (max, r) => (r.date > max ? r.date : max),
      attendanceRecords[0].date
    );
  }, [attendanceRecords, fallbackToday]);

  const latestCashDate = useMemo(() => {
    if (cashTransactions.length === 0) return '';
    return cashTransactions.reduce(
      (max, t) => (t.date > max ? t.date : max),
      cashTransactions[0].date
    );
  }, [cashTransactions]);

  const activeMonth = useMemo(() => {
    const attMonth = latestAttDate.slice(0, 7);
    const cashMonth = latestCashDate ? latestCashDate.slice(0, 7) : '';
    if (cashMonth && cashMonth > attMonth) return cashMonth;
    return attMonth || fallbackToday.slice(0, 7);
  }, [latestAttDate, latestCashDate, fallbackToday]);

  const [pdfMonth, setPdfMonth] = useState(activeMonth);

  useEffect(() => {
    if (!showPdfModal) {
      setPdfMonth(activeMonth);
    }
  }, [activeMonth, showPdfModal]);

  // Group attendance records by date once for O(1) lookup per school day
  const attendanceByDate = useMemo(() => {
    const map = new Map<string, AttendanceRecord[]>();
    for (const r of attendanceRecords) {
      let arr = map.get(r.date);
      if (!arr) {
        arr = [];
        map.set(r.date, arr);
      }
      arr.push(r);
    }
    return map;
  }, [attendanceRecords]);

  // 6 weekly buckets ending at latestAttDate's week
  const weeklyStats = useMemo(() => {
    const latestMonday = getMondayOfWeek(latestAttDate);
    const weeks = [];
    for (let offset = 5; offset >= 0; offset--) {
      const monday = shiftDate(latestMonday, -offset * 7);
      const days = getWeekSchoolDays(monday);
      let hadir = 0;
      let sakit = 0;
      let izin = 0;
      let alpha = 0;
      for (const d of days) {
        const dayRecs = attendanceByDate.get(d.date);
        if (!dayRecs) continue;
        for (const r of dayRecs) {
          if (r.status === 'hadir') hadir++;
          else if (r.status === 'sakit') sakit++;
          else if (r.status === 'izin') izin++;
          else if (r.status === 'alpha') alpha++;
        }
      }
      const total = hadir + sakit + izin + alpha;
      const rate = total > 0 ? Math.round((hadir / total) * 1000) / 10 : 0;
      const firstDay = days[0];
      const lastDay = days[days.length - 1];
      weeks.push({
        monday,
        label: `${firstDay.dayNum} ${firstDay.monthShort}`,
        rangeLabel: `${firstDay.dayNum} ${firstDay.monthShort} – ${lastDay.dayNum} ${lastDay.monthShort}`,
        hadir,
        sakit,
        izin,
        alpha,
        total,
        rate,
      });
    }
    return weeks;
  }, [attendanceByDate, latestAttDate]);

  const currentWeek = weeklyStats[weeklyStats.length - 1];

  const latestDayAbsenceStats = useMemo(() => {
    const recs = attendanceByDate.get(latestAttDate) || [];
    let sakit = 0;
    let izin = 0;
    let alpha = 0;
    for (const r of recs) {
      if (r.status === 'sakit') sakit++;
      else if (r.status === 'izin') izin++;
      else if (r.status === 'alpha') alpha++;
    }
    return { total: sakit + izin + alpha, sakit, izin, alpha };
  }, [attendanceByDate, latestAttDate]);

  // Financial KPIs
  const cashTotals = useMemo(() => {
    let totalIn = 0;
    let totalOut = 0;
    for (const tx of cashTransactions) {
      if (tx.type === 'masuk') totalIn += tx.amount;
      else totalOut += tx.amount;
    }
    let monthIn = 0;
    let monthOut = 0;
    for (const tx of cashTransactions) {
      if (tx.date.startsWith(activeMonth)) {
        if (tx.type === 'masuk') monthIn += tx.amount;
        else monthOut += tx.amount;
      }
    }
    return {
      balance: totalIn - totalOut,
      totalIn,
      totalOut,
      activeMonth,
      monthIn,
      monthOut,
    };
  }, [cashTransactions, activeMonth]);

  // Continuous 6-month cash flow chart data ending at activeMonth
  const monthlyCashSeries = useMemo(() => {
    const [endYear, endMonth] = cashTotals.activeMonth.split('-').map(Number);
    const months: string[] = [];
    for (let offset = 5; offset >= 0; offset--) {
      const dt = new Date(Date.UTC(endYear, endMonth - 1 - offset, 1));
      const y = dt.getUTCFullYear();
      const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
      months.push(`${y}-${m}`);
    }

    const map = new Map<string, { month: string; masuk: number; keluar: number }>();
    for (const m of months) {
      map.set(m, { month: m, masuk: 0, keluar: 0 });
    }
    for (const tx of cashTransactions) {
      const m = tx.date.slice(0, 7);
      const entry = map.get(m);
      if (!entry) continue;
      if (tx.type === 'masuk') entry.masuk += tx.amount;
      else entry.keluar += tx.amount;
    }
    return months.map((m) => map.get(m)!);
  }, [cashTransactions, cashTotals.activeMonth]);

  const maxCashBar = useMemo(
    () =>
      Math.max(
        100000,
        ...monthlyCashSeries.flatMap((m) => [m.masuk, m.keluar])
      ),
    [monthlyCashSeries]
  );

  // Expense categories breakdown
  const expenseCategories = useMemo(() => {
    const catMap = new Map<string, number>();
    let totalOut = 0;
    for (const tx of cashTransactions) {
      if (tx.type === 'keluar') {
        catMap.set(tx.category, (catMap.get(tx.category) || 0) + tx.amount);
        totalOut += tx.amount;
      }
    }
    return Array.from(catMap.entries())
      .map(([category, amount]) => ({
        category,
        amount,
        pct: totalOut > 0 ? Math.round((amount / totalOut) * 100) : 0,
      }))
      .sort((a, b) => b.amount - a.amount)
      .slice(0, 4);
  }, [cashTransactions]);

  // Monthly dues compliance for current month (derived directly from Kas Kelas)
  const currentMonthDues = useMemo(() => {
    const m = cashTotals.activeMonth;
    let paid = 0;
    for (const s of students) {
      const derived = deriveStudentMonthPaymentFromCash({
        studentId: s.id,
        month: m,
        monthlyDueAmount: settings.monthlyDueAmount,
        transactions: cashTransactions,
      });
      if (derived.status === 'lunas') paid++;
    }
    const total = students.length;
    const unpaid = Math.max(0, total - paid);
    const pct = total > 0 ? Math.round((paid / total) * 1000) / 10 : 0;
    return { month: m, paid, unpaid, total, pct };
  }, [students, cashTransactions, settings.monthlyDueAmount, cashTotals.activeMonth]);

  // Students needing homeroom teacher attention (O(N) pre-indexed)
  const attentionStudents = useMemo(() => {
    const m = cashTotals.activeMonth;
    const statsByStudent = new Map<string, { alphaCount: number; absentCount: number }>();
    for (const r of attendanceRecords) {
      if (r.status === 'hadir') continue;
      const entry = statsByStudent.get(r.studentId) || { alphaCount: 0, absentCount: 0 };
      entry.absentCount += 1;
      if (r.status === 'alpha') entry.alphaCount += 1;
      statsByStudent.set(r.studentId, entry);
    }

    const list: Array<{
      student: Student;
      alphaCount: number;
      absentCount: number;
      isUnpaid: boolean;
      score: number;
    }> = [];

    for (const s of students) {
      const derived = deriveStudentMonthPaymentFromCash({
        studentId: s.id,
        month: m,
        monthlyDueAmount: settings.monthlyDueAmount,
        transactions: cashTransactions,
      });
      const isUnpaid = derived.status === 'belum_lunas';
      const stAtt = statsByStudent.get(s.id);
      const alphaCount = stAtt?.alphaCount || 0;
      const absentCount = stAtt?.absentCount || 0;
      if (alphaCount > 0 || absentCount >= 2 || isUnpaid) {
        list.push({
          student: s,
          alphaCount,
          absentCount,
          isUnpaid,
          score: alphaCount * 3 + absentCount + (isUnpaid ? 2 : 0),
        });
      }
    }

    return list.sort((a, b) => b.score - a.score).slice(0, 6);
  }, [students, attendanceRecords, cashTransactions, settings.monthlyDueAmount, cashTotals.activeMonth]);

  // Recent absences with proof quick view
  const recentAbsences = useMemo(() => {
    return attendanceRecords
      .filter((r) => r.status !== 'hadir')
      .sort((a, b) => b.date.localeCompare(a.date))
      .slice(0, 6);
  }, [attendanceRecords]);

  const activeWeekInfo =
    hoveredWeekIdx !== null ? weeklyStats[hoveredWeekIdx] : currentWeek;
  const activeMonthInfo =
    hoveredMonthIdx !== null
      ? monthlyCashSeries[hoveredMonthIdx]
      : monthlyCashSeries[monthlyCashSeries.length - 1];

  return (
    <div className="space-y-6">
      {/* Class Hero Banner */}
      <section className="relative overflow-hidden rounded-xl border border-slate-200 bg-slate-900 text-white">
        {!bannerImgFailed && (
          <img
            src={resolveAppUrl(HERO_BANNER_URL)}
            alt={`Suasana belajar kelas ${settings.className}`}
            width={960}
            height={536}
            loading="lazy"
            decoding="async"
            referrerPolicy="no-referrer"
            onError={() => setBannerImgFailed(true)}
            className="absolute inset-0 h-full w-full object-cover opacity-30"
          />
        )}
        <div className="absolute inset-0 bg-slate-900/75" />

        <div className="relative z-10 flex flex-col gap-5 p-6 sm:p-7 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-start sm:items-center gap-4">
            <AvatarCircle
              name={settings.homeroomTeacher}
              src={settings.homeroomAvatarUrl}
              size="xl"
              darkSurface
            />
            <div>
              <p className="text-xs font-medium text-amber-300">
                {settings.schoolName} · Tahun Ajaran {settings.academicYear}
              </p>
              <h1 className="mt-1 font-display text-2xl sm:text-3xl font-semibold tracking-tight text-white">
                Dashboard Analitik {settings.className}
              </h1>
              <p className="mt-1 text-xs sm:text-sm text-slate-200">
                Wali Kelas: {settings.homeroomTeacher}
                <span className="mx-1.5 text-slate-400" aria-hidden="true">·</span>
                {students.length} Anggota Aktif
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                setPdfMonth(cashTotals.activeMonth);
                setShowPdfModal(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-amber-400 px-3.5 py-2 text-xs font-semibold text-slate-950 transition-colors hover:bg-amber-300 whitespace-nowrap shrink-0"
            >
              <FileDown className="h-3.5 w-3.5" />
              Unduh Laporan PDF
            </button>
            <button
              type="button"
              onClick={() => onNavigate('students')}
              className="rounded-lg border border-white/20 bg-slate-800/80 px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-slate-700 whitespace-nowrap shrink-0"
            >
              Data Kelas & Siswa
            </button>
            <button
              type="button"
              onClick={() => onNavigate('absences')}
              className="rounded-lg border border-white/20 bg-slate-800/80 px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-slate-700 whitespace-nowrap shrink-0"
            >
              Input Ketidakhadiran
            </button>
            <button
              type="button"
              onClick={() => onNavigate('cash')}
              className="rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-emerald-500 whitespace-nowrap shrink-0"
            >
              Catat Kas Harian
            </button>
          </div>
        </div>
      </section>

      {/* 4-Column KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium text-slate-600">Kehadiran Minggu Terakhir</p>
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-sky-50 text-sky-700">
              <UserCheck className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-2 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
            {currentWeek ? `${currentWeek.rate}%` : '—'}
          </p>
          <p className="mt-1.5 text-xs text-slate-500 tabular-nums">
            {currentWeek
              ? `${currentWeek.hadir} / ${currentWeek.total} hadir · ${currentWeek.rangeLabel}`
              : 'Belum ada data minggu ini'}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium text-slate-600">
              Tidak Masuk ({formatShortDateId(latestAttDate)})
            </p>
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-rose-50 text-rose-700">
              <UserX className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-2 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
            {latestDayAbsenceStats.total} Siswa
          </p>
          <p className="mt-1.5 text-xs text-slate-500 tabular-nums">
            <span className="text-sky-700 font-medium">
              {latestDayAbsenceStats.sakit} Sakit
            </span>
            <span className="mx-1.5 text-slate-300" aria-hidden="true">·</span>
            <span className="text-amber-700 font-medium">
              {latestDayAbsenceStats.izin} Izin
            </span>
            <span className="mx-1.5 text-slate-300" aria-hidden="true">·</span>
            <span className="text-rose-700 font-semibold">
              {latestDayAbsenceStats.alpha} Alpha
            </span>
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium text-slate-600">Saldo Kas Kelas Saat Ini</p>
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald-50 text-emerald-700">
              <Wallet className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-2 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
            {formatRupiah(cashTotals.balance)}
          </p>
          <p className="mt-1.5 text-xs text-slate-500 tabular-nums">
            <span className="text-emerald-700 font-semibold">
              +{formatRupiah(cashTotals.monthIn)}
            </span>
            <span className="mx-1.5 text-slate-300" aria-hidden="true">/</span>
            <span className="text-rose-700 font-medium">
              -{formatRupiah(cashTotals.monthOut)}
            </span>{' '}
            bulan ini
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium text-slate-600">
              Kepatuhan Tagihan ({formatShortMonthId(currentMonthDues.month)})
            </p>
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-amber-50 text-amber-700">
              <BellRing className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-2 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
            {currentMonthDues.pct}%
          </p>
          <p className="mt-1.5 text-xs text-slate-500 tabular-nums">
            <span className="text-emerald-700 font-medium">
              {currentMonthDues.paid} / {currentMonthDues.total} lunas
            </span>
            <span className="mx-1.5 text-slate-300" aria-hidden="true">·</span>
            <span className="text-amber-700 font-semibold">
              {currentMonthDues.unpaid} belum lunas
            </span>
          </p>
        </div>
      </div>

      {/* Dual Analytics Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left: Weekly Attendance Trend Chart */}
        <section className="lg:col-span-6 rounded-xl border border-slate-200 bg-white overflow-hidden flex flex-col justify-between">
          <div className="p-6 flex-1 flex flex-col justify-between">
            <div>
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="flex items-start gap-3">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-sky-50 text-sky-700">
                    <CalendarCheck2 className="h-4 w-4" />
                  </span>
                  <div>
                    <h2 className="font-display text-base font-semibold text-slate-900">
                      Progres Kehadiran 6 Minggu Terakhir
                    </h2>
                    <p className="mt-0.5 text-xs text-slate-500">
                      Persentase kehadiran mingguan dan rincian ketidakhadiran kelas
                    </p>
                  </div>
                </div>
                {activeWeekInfo && (
                  <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-right">
                    <p className="text-[11px] font-semibold text-slate-800">
                      Minggu {activeWeekInfo.rangeLabel}
                    </p>
                    <p className="mt-0.5 font-mono text-[11px] text-slate-600 tabular-nums">
                      Hadir {activeWeekInfo.rate}% · S {activeWeekInfo.sakit} · I {activeWeekInfo.izin} · A {activeWeekInfo.alpha}
                    </p>
                  </div>
                )}
              </div>

              <div className="mt-6 relative">
                {/* Subtle horizontal reference gridlines */}
                <div className="pointer-events-none absolute inset-x-0 top-6 bottom-12 flex flex-col justify-between">
                  <div className="border-b border-dashed border-slate-200/70" />
                  <div className="border-b border-dashed border-slate-200/70" />
                  <div className="border-b border-dashed border-slate-200/70" />
                </div>

                <div className="relative z-10 grid grid-cols-6 gap-3 items-end h-52 pt-6 border-b border-slate-200 pb-3">
                  {weeklyStats.map((w, idx) => {
                    const barHeightPct = Math.max(8, w.rate);
                    const absenceCount = w.sakit + w.izin + w.alpha;
                    const isSelected = hoveredWeekIdx === idx;
                    return (
                      <button
                        key={w.monday}
                        type="button"
                        onMouseEnter={() => setHoveredWeekIdx(idx)}
                        onMouseLeave={() => setHoveredWeekIdx(null)}
                        onFocus={() => setHoveredWeekIdx(idx)}
                        onClick={() => onNavigate('absences')}
                        className="group flex h-full flex-col items-center justify-end gap-2 focus:outline-none"
                      >
                        <span className="font-mono text-xs font-semibold text-indigo-700 tabular-nums">
                          {w.rate}%
                        </span>
                        <div className="relative flex w-full max-w-[44px] flex-1 items-end rounded-lg bg-slate-100 overflow-hidden border border-slate-200/70">
                          <div
                            className={`w-full transition-colors duration-150 ${
                              isSelected
                                ? 'bg-indigo-700'
                                : 'bg-indigo-500 group-hover:bg-indigo-600'
                            }`}
                            style={{ height: `${barHeightPct}%` }}
                          />
                          {absenceCount > 0 && (
                            <div
                              className="absolute top-0 inset-x-0 bg-rose-500"
                              style={{ height: `${Math.min(18, Math.max(4, 100 - barHeightPct))}%` }}
                              title={`${absenceCount} ketidakhadiran`}
                            />
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
                <div className="grid grid-cols-6 gap-3 pt-2.5 text-center">
                  {weeklyStats.map((w) => (
                    <div key={w.monday} className="text-xs font-medium text-slate-600 tabular-nums">
                      {w.label}
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div className="mt-4 flex flex-wrap items-center justify-between gap-4 border-t border-slate-100 pt-3 text-xs text-slate-500">
              <div className="flex items-center gap-4">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-xs bg-indigo-500" />
                  Tingkat Kehadiran
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-xs bg-rose-500" />
                  Porsi Ketidakhadiran
                </span>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('absences')}
                className="inline-flex items-center gap-1 font-semibold text-indigo-600 hover:text-indigo-700 whitespace-nowrap"
              >
                Lihat Rekap Absensi
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </section>

        {/* Right: 6-Month Cash Flow Grouped Bar Chart & Expense Breakdown */}
        <section className="lg:col-span-6 rounded-xl border border-slate-200 bg-white overflow-hidden flex flex-col justify-between">
          <div className="p-6 flex-1 flex flex-col justify-between">
            <div>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex items-start gap-3">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-emerald-50 text-emerald-700">
                    <TrendingUp className="h-4 w-4" />
                  </span>
                  <div>
                    <h2 className="font-display text-base font-semibold text-slate-900">
                      Tren Pemasukan & Pengeluaran (6 Bulan)
                    </h2>
                    <p className="mt-0.5 text-xs text-slate-500">
                      Grafik batang arus kas kelas 6 bulan terakhir
                    </p>
                  </div>
                </div>
                {activeMonthInfo && (
                  <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-right">
                    <p className="text-[11px] font-semibold text-slate-800">
                      {formatMonthId(activeMonthInfo.month)}
                    </p>
                    <p className="mt-0.5 font-mono text-[11px] tabular-nums">
                      <span className="text-emerald-700 font-semibold">+{formatRupiah(activeMonthInfo.masuk)}</span>
                      <span className="mx-1.5 text-slate-400" aria-hidden="true">·</span>
                      <span className="text-rose-700 font-semibold">-{formatRupiah(activeMonthInfo.keluar)}</span>
                    </p>
                  </div>
                )}
              </div>

              {/* 6-Month Grouped Bar Chart */}
              <div className="mt-6 relative">
                <div className="pointer-events-none absolute inset-x-0 top-2 bottom-10 flex flex-col justify-between">
                  <div className="flex items-center justify-between border-b border-dashed border-slate-200/80 pb-1">
                    <span className="font-mono text-[10px] text-slate-400 tabular-nums">
                      {formatRupiah(maxCashBar)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between border-b border-dashed border-slate-200/80 pb-1">
                    <span className="font-mono text-[10px] text-slate-400 tabular-nums">
                      {formatRupiah(Math.round(maxCashBar / 2))}
                    </span>
                  </div>
                  <div className="border-b border-transparent" />
                </div>

                <div className="relative z-10 grid grid-cols-6 gap-2 sm:gap-3 items-end h-44 pt-6 border-b border-slate-200 pb-3 pl-12 sm:pl-16">
                  {monthlyCashSeries.map((m, idx) => {
                    const inH =
                      m.masuk > 0 ? Math.max(8, Math.round((m.masuk / maxCashBar) * 100)) : 2;
                    const outH =
                      m.keluar > 0 ? Math.max(8, Math.round((m.keluar / maxCashBar) * 100)) : 2;
                    const isHovered = hoveredMonthIdx === idx;
                    return (
                      <button
                        key={m.month}
                        type="button"
                        onMouseEnter={() => setHoveredMonthIdx(idx)}
                        onMouseLeave={() => setHoveredMonthIdx(null)}
                        onFocus={() => setHoveredMonthIdx(idx)}
                        onClick={() => onNavigate('cash')}
                        className={`group flex h-full flex-col items-center justify-end rounded-lg px-1 transition-colors focus:outline-none ${
                          isHovered ? 'bg-emerald-50/70' : ''
                        }`}
                        title={`${formatMonthId(m.month)} · Masuk: ${formatRupiah(m.masuk)} · Keluar: ${formatRupiah(m.keluar)}`}
                      >
                        <div className="flex items-end justify-center gap-1.5 w-full flex-1">
                          <div
                            className={`w-3.5 sm:w-4 rounded-t-sm transition-colors duration-150 ${
                              m.masuk > 0 ? 'bg-emerald-500' : 'bg-slate-200'
                            }`}
                            style={{ height: `${inH}%` }}
                          />
                          <div
                            className={`w-3.5 sm:w-4 rounded-t-sm transition-colors duration-150 ${
                              m.keluar > 0 ? 'bg-rose-500' : 'bg-slate-200'
                            }`}
                            style={{ height: `${outH}%` }}
                          />
                        </div>
                      </button>
                    );
                  })}
                </div>

                <div className="grid grid-cols-6 gap-2 sm:gap-3 pt-2 text-center pl-12 sm:pl-16">
                  {monthlyCashSeries.map((m, idx) => (
                    <div
                      key={m.month}
                      className={`text-xs tabular-nums ${
                        hoveredMonthIdx === idx
                          ? 'font-semibold text-emerald-700'
                          : 'text-slate-600'
                      }`}
                    >
                      {formatShortMonthId(m.month).split(' ')[0]}
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div className="mt-4 space-y-3 border-t border-slate-100 pt-3">
              <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-slate-500">
                <div className="flex items-center gap-4">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-xs bg-emerald-500" />
                    Pemasukan
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-xs bg-rose-500" />
                    Pengeluaran
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('cash')}
                  className="inline-flex items-center gap-1 font-semibold text-emerald-700 hover:text-emerald-800 whitespace-nowrap"
                >
                  Buka Rekap Kas
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>

              {expenseCategories.length > 0 && (
                <div className="grid grid-cols-2 gap-x-4 gap-y-2 pt-1">
                  {expenseCategories.slice(0, 2).map((cat, idx) => {
                    const barColor = idx === 0 ? 'bg-indigo-500' : 'bg-amber-500';
                    return (
                      <div key={cat.category} className="space-y-1">
                        <div className="text-[11px] text-slate-600 flex items-center justify-between gap-2">
                          <span className="truncate font-medium">{cat.category}</span>
                          <span className="font-mono text-slate-900 font-semibold tabular-nums shrink-0">
                            {cat.pct}%
                          </span>
                        </div>
                        <div className="h-1.5 w-full rounded-full bg-slate-100 overflow-hidden">
                          <div className={`h-full rounded-full ${barColor}`} style={{ width: `${cat.pct}%` }} />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </section>
      </div>

      {/* Bottom 2-Column Actionable Wali Kelas Panels */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Students Needing Attention */}
        <section className="lg:col-span-6 rounded-xl border border-slate-200 bg-white overflow-hidden">
          <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
            <div className="flex items-center gap-3">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-amber-50 text-amber-700">
                <Users className="h-4 w-4" />
              </span>
              <div>
                <h2 className="font-display text-base font-semibold text-slate-900">
                  Siswa Perlu Perhatian Wali Kelas
                </h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  Prioritas pemantauan berdasarkan ketidakhadiran & tagihan {formatMonthId(cashTotals.activeMonth)}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('dues')}
              className="text-xs font-semibold text-indigo-600 hover:text-indigo-700 whitespace-nowrap shrink-0"
            >
              Kelola Tagihan
            </button>
          </div>

          <div className="divide-y divide-slate-200">
            {attentionStudents.length === 0 ? (
              <div className="px-6 py-8 text-center text-sm text-slate-500">
                Semua siswa berada dalam kondisi kehadiran dan administrasi kas yang baik.
              </div>
            ) : (
              attentionStudents.map(({ student, alphaCount, absentCount, isUnpaid }) => (
                <div
                  key={student.id}
                  className="flex items-center justify-between gap-4 px-6 py-3.5 hover:bg-slate-50 transition-colors"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <AvatarCircle
                      name={student.name}
                      src={student.avatarUrl}
                      size="sm"
                    />
                    <div className="min-w-0">
                      <button
                        type="button"
                        onClick={() => onSelectStudent(student)}
                        className="text-left text-sm font-medium text-slate-900 hover:text-indigo-600 truncate block"
                      >
                        {String(student.absenNo).padStart(2, '0')}. {student.name}
                      </button>
                      <p className="mt-0.5 text-xs text-slate-500 tabular-nums">
                        {absentCount}x tidak masuk
                        {alphaCount > 0 && (
                          <span className="text-rose-700 font-medium">
                            {' '}({alphaCount} Alpha)
                          </span>
                        )}
                        {isUnpaid && (
                          <>
                            <span className="mx-1.5 text-slate-400" aria-hidden="true">·</span>
                            <span className="text-amber-700 font-medium">
                              Kas {formatShortMonthId(cashTotals.activeMonth)} belum lunas
                            </span>
                          </>
                        )}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onSelectStudent(student)}
                    className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
                  >
                    Detail
                  </button>
                </div>
              ))
            )}
          </div>
        </section>

        {/* Recent Absences & Proof Inspection */}
        <section className="lg:col-span-6 rounded-xl border border-slate-200 bg-white overflow-hidden">
          <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
            <div className="flex items-center gap-3">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-sky-50 text-sky-700">
                <ClipboardList className="h-4 w-4" />
              </span>
              <div>
                <h2 className="font-display text-base font-semibold text-slate-900">
                  Laporan Ketidakhadiran Terbaru
                </h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  Verifikasi surat keterangan sakit & izin siswa
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('absences')}
              className="text-xs font-semibold text-indigo-600 hover:text-indigo-700 whitespace-nowrap shrink-0"
            >
              Lihat Semua
            </button>
          </div>

          <div className="divide-y divide-slate-200">
            {recentAbsences.length === 0 ? (
              <div className="px-6 py-8 text-center text-sm text-slate-500">
                Belum ada catatan siswa tidak masuk.
              </div>
            ) : (
              recentAbsences.map((rec) => {
                const student = studentMap.get(rec.studentId);
                const st = STATUS_STYLE[rec.status] || { label: rec.status, text: 'text-slate-700' };
                return (
                  <div
                    key={rec.id}
                    className="flex items-center justify-between gap-4 px-6 py-3.5 hover:bg-slate-50 transition-colors"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <AvatarCircle
                        name={student?.name || 'Siswa'}
                        src={student?.avatarUrl}
                        size="sm"
                      />
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-slate-900 truncate">
                          {student?.name || 'Siswa'}
                          <span className="mx-1.5 text-slate-400 font-normal" aria-hidden="true">·</span>
                          <span className={`text-xs font-semibold ${st.text}`}>
                            {st.label}
                          </span>
                        </p>
                        <p className="mt-0.5 text-xs text-slate-500 truncate tabular-nums">
                          {formatDateId(rec.date)}
                          {rec.reason ? ` — ${rec.reason}` : ''}
                        </p>
                      </div>
                    </div>
                    {rec.proofUrl ? (
                      <button
                        type="button"
                        onClick={() => onInspectProof(rec)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-blue-700 hover:bg-blue-50 whitespace-nowrap shrink-0"
                      >
                        <FileText className="h-3.5 w-3.5" />
                        Lihat Bukti
                      </button>
                    ) : (
                      <span className="text-xs text-slate-400 whitespace-nowrap shrink-0">
                        Tanpa surat
                      </span>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </section>
      </div>

      {/* PDF Report Export Modal */}
      {showPdfModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="pdf-export-title"
          onClick={() => !exportingPdf && setShowPdfModal(false)}
        >
          <div
            className="w-full max-w-lg rounded-xl border border-slate-200 bg-white overflow-hidden shadow-lg"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
              <div>
                <h3 id="pdf-export-title" className="font-display text-base font-semibold text-slate-900">
                  Unduh Laporan Administrasi Kelas (PDF)
                </h3>
                <p className="mt-0.5 text-xs text-slate-500">
                  Dokumen siap cetak lengkap dengan tanda tangan Wali Kelas & Bendahara
                </p>
              </div>
              <button
                type="button"
                disabled={exportingPdf}
                onClick={() => setShowPdfModal(false)}
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-500 hover:bg-slate-100"
                aria-label="Tutup modal unduh PDF"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="p-6 space-y-5">
              <div>
                <label
                  htmlFor="pdf-month-picker"
                  className="block text-xs font-medium text-slate-700 mb-1.5"
                >
                  Pilih Bulan Laporan
                </label>
                <input
                  id="pdf-month-picker"
                  type="month"
                  value={pdfMonth}
                  onChange={(e) => setPdfMonth(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-900 focus:border-blue-600 focus:outline-none tabular-nums"
                />
              </div>

              <div className="space-y-2.5">
                <button
                  type="button"
                  disabled={exportingPdf}
                  onClick={async () => {
                    setExportingPdf(true);
                    try {
                      const { downloadMonthlyFinancialPdf } = await import('../utils/pdfReports');
                      downloadMonthlyFinancialPdf({
                        month: pdfMonth,
                        settings,
                        students,
                        transactions: cashTransactions,
                      });
                      setShowPdfModal(false);
                    } finally {
                      setExportingPdf(false);
                    }
                  }}
                  className="flex w-full items-center justify-between gap-4 rounded-xl border border-slate-200 p-4 text-left transition-colors hover:border-blue-300 hover:bg-blue-50/40 disabled:opacity-60"
                >
                  <div className="flex items-start gap-3">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-emerald-50 text-emerald-700">
                      <Wallet className="h-4 w-4" />
                    </div>
                    <div>
                      <p className="text-sm font-semibold text-slate-900">
                        Laporan Keuangan Bulanan ({formatMonthId(pdfMonth)})
                      </p>
                      <p className="mt-0.5 text-xs text-slate-500">
                        Saldo awal/akhir, rekap kategori, buku kas rinci, & status iuran siswa
                      </p>
                    </div>
                  </div>
                  <FileDown className="h-4 w-4 shrink-0 text-blue-600" />
                </button>

                <button
                  type="button"
                  disabled={exportingPdf}
                  onClick={async () => {
                    setExportingPdf(true);
                    try {
                      const { downloadMonthlyAttendancePdf } = await import('../utils/pdfReports');
                      downloadMonthlyAttendancePdf({
                        month: pdfMonth,
                        settings,
                        students,
                        attendanceRecords,
                      });
                      setShowPdfModal(false);
                    } finally {
                      setExportingPdf(false);
                    }
                  }}
                  className="flex w-full items-center justify-between gap-4 rounded-xl border border-slate-200 p-4 text-left transition-colors hover:border-blue-300 hover:bg-blue-50/40 disabled:opacity-60"
                >
                  <div className="flex items-start gap-3">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-sky-50 text-sky-700">
                      <CalendarCheck2 className="h-4 w-4" />
                    </div>
                    <div>
                      <p className="text-sm font-semibold text-slate-900">
                        Ringkasan Kehadiran Bulanan ({formatMonthId(pdfMonth)})
                      </p>
                      <p className="mt-0.5 text-xs text-slate-500">
                        Persentase kehadiran kelas, rekap H/S/I/A per siswa, & log surat bukti
                      </p>
                    </div>
                  </div>
                  <FileDown className="h-4 w-4 shrink-0 text-blue-600" />
                </button>

                <button
                  type="button"
                  disabled={exportingPdf}
                  onClick={async () => {
                    setExportingPdf(true);
                    try {
                      const { downloadCombinedAdminPdf } = await import('../utils/pdfReports');
                      downloadCombinedAdminPdf({
                        month: pdfMonth,
                        settings,
                        students,
                        transactions: cashTransactions,
                        attendanceRecords,
                      });
                      setShowPdfModal(false);
                    } finally {
                      setExportingPdf(false);
                    }
                  }}
                  className="flex w-full items-center justify-between gap-4 rounded-xl border border-blue-200 bg-blue-50/60 p-4 text-left transition-colors hover:bg-blue-50 disabled:opacity-60"
                >
                  <div className="flex items-start gap-3">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-blue-600 text-white">
                      <FileSpreadsheet className="h-4 w-4" />
                    </div>
                    <div>
                      <p className="text-sm font-semibold text-slate-900">
                        {exportingPdf
                          ? 'Menyiapkan Berkas PDF...'
                          : 'Laporan Lengkap Administrasi Kelas (Gabungan PDF)'}
                      </p>
                      <p className="mt-0.5 text-xs text-slate-600">
                        Menggabungkan Laporan Keuangan & Ringkasan Kehadiran dalam 1 berkas PDF
                      </p>
                    </div>
                  </div>
                  <FileDown className="h-4 w-4 shrink-0 text-blue-700" />
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
