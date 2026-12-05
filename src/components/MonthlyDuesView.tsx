import { useEffect, useMemo, useRef, useState } from 'react';
import { Bell, Check, Copy, Search, Settings2, X } from 'lucide-react';
import { classApi } from '../api/client';
import { deriveStudentMonthPaymentFromCash } from '../shared/duesCalculator';
import type {
  CashTransaction,
  ClassSettings,
  DueStatus,
  MonthlyDueRecord,
  Student,
} from '../shared/types';
import {
  formatDateId,
  formatMonthId,
  formatRupiah,
  formatShortMonthId,
  getMonthWeeks,
} from '../utils/formatters';
import { AvatarCircle } from './AvatarField';

interface MonthlyDuesViewProps {
  isAdmin?: boolean;
  settings: ClassSettings;
  students: Student[];
  monthlyDues: MonthlyDueRecord[];
  cashTransactions: CashTransaction[];
  onDuesUpdated: (
    updated: MonthlyDueRecord[],
    replacedCashTransactions?: CashTransaction[]
  ) => void;
  onSettingsUpdated: (settings: ClassSettings) => void;
  onSelectStudent: (student: Student) => void;
}

export function MonthlyDuesView({
  isAdmin = true,
  settings,
  students,
  monthlyDues,
  cashTransactions,
  onDuesUpdated,
  onSettingsUpdated,
  onSelectStudent,
}: MonthlyDuesViewProps) {
  const latestMonth = useMemo(() => {
    const months: string[] = [];
    for (const tx of cashTransactions) {
      if (tx.date && tx.date.length >= 7) months.push(tx.date.slice(0, 7));
    }
    for (const due of monthlyDues) {
      if (due.month && /^\d{4}-\d{2}$/.test(due.month)) months.push(due.month);
    }
    if (months.length === 0) return new Date().toISOString().slice(0, 7);
    return months.sort((a, b) => b.localeCompare(a))[0];
  }, [cashTransactions, monthlyDues]);

  const manualMonthRef = useRef(false);
  const [selectedMonth, setSelectedMonth] = useState(latestMonth);
  const [statusFilter, setStatusFilter] = useState<'semua' | DueStatus>('semua');
  const [searchQuery, setSearchQuery] = useState('');
  const [visibleRowsLimit, setVisibleRowsLimit] = useState(40);
  const [sendingBulk, setSendingBulk] = useState(false);
  const [noticeMessage, setNoticeMessage] = useState<string | null>(null);
  const [showConfigModal, setShowConfigModal] = useState(false);

  // Settings form state
  const [cfgAmount, setCfgAmount] = useState(String(settings.monthlyDueAmount));
  const [cfgDueDay, setCfgDueDay] = useState(String(settings.dueDayOfMonth));
  const [cfgTemplate, setCfgTemplate] = useState(settings.reminderTemplate);
  const [savingConfig, setSavingConfig] = useState(false);

  useEffect(() => {
    if (!manualMonthRef.current) {
      setSelectedMonth(latestMonth);
    }
  }, [latestMonth]);

  useEffect(() => {
    if (!showConfigModal) {
      setCfgAmount(String(settings.monthlyDueAmount));
      setCfgDueDay(String(settings.dueDayOfMonth));
      setCfgTemplate(settings.reminderTemplate);
    }
  }, [settings, showConfigModal]);

  // Reminder preview modal for bulk unpaid students
  const [reminderPreview, setReminderPreview] = useState<{
    title: string;
    message: string;
    copied: boolean;
  } | null>(null);

  // Ensure due metadata records exist when navigating to a new month
  useEffect(() => {
    const hasMonth = monthlyDues.some((d) => d.month === selectedMonth);
    if (!hasMonth && students.length > 0) {
      classApi
        .ensureMonthDues(selectedMonth)
        .then((created) => {
          onDuesUpdated(created);
        })
        .catch(() => {});
    }
  }, [selectedMonth, monthlyDues, students.length, onDuesUpdated]);

  // Weeks for the currently selected month (4 weeks for 28-day Feb, 5 weeks for 29-31 days)
  const monthWeeks = useMemo(() => getMonthWeeks(selectedMonth), [selectedMonth]);

  // Build full student rows derived directly from Kas Kelas (cashTransactions)
  const allStudentRows = useMemo(() => {
    return [...students]
      .sort((a, b) => a.absenNo - b.absenNo)
      .map((student) => {
        const derivedActive = deriveStudentMonthPaymentFromCash({
          studentId: student.id,
          month: selectedMonth,
          monthlyDueAmount: settings.monthlyDueAmount,
          transactions: cashTransactions,
        });

        return {
          student,
          status: derivedActive.status,
          paidWeeks: derivedActive.paidWeeks,
          paidAmount: derivedActive.paidAmount,
          activeRemaining: derivedActive.remainingAmount,
          paidAt: derivedActive.paidAt,
        };
      });
  }, [students, cashTransactions, selectedMonth, settings.monthlyDueAmount]);

  const stats = useMemo(() => {
    const paidRows = allStudentRows.filter((r) => r.status === 'lunas');
    const unpaidRows = allStudentRows.filter((r) => r.status === 'belum_lunas');
    const activeMonthCollected = allStudentRows.reduce((s, r) => s + r.paidAmount, 0);

    return {
      paidCount: paidRows.length,
      unpaidCount: unpaidRows.length,
      totalCount: allStudentRows.length,
      activeMonthCollected,
      unpaidRows,
    };
  }, [allStudentRows]);

  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allStudentRows.filter(({ student, status }) => {
      if (statusFilter !== 'semua' && status !== statusFilter) return false;
      if (q && !student.name.toLowerCase().includes(q) && !student.nis.includes(q)) {
        return false;
      }
      return true;
    });
  }, [allStudentRows, statusFilter, searchQuery]);

  useEffect(() => {
    setVisibleRowsLimit(40);
  }, [selectedMonth, statusFilter, searchQuery]);

  const visibleRows = useMemo(
    () => filteredRows.slice(0, visibleRowsLimit),
    [filteredRows, visibleRowsLimit]
  );

  const weeklyNominal = useMemo(() => {
    const wc = monthWeeks.length || 4;
    return Math.max(1000, Math.round(settings.monthlyDueAmount / wc));
  }, [settings.monthlyDueAmount, monthWeeks.length]);

  const handleRemindAllUnpaid = async () => {
    if (stats.unpaidCount === 0) return;
    setSendingBulk(true);
    try {
      const res = await classApi.sendDueReminders({ month: selectedMonth });
      onDuesUpdated(res.updatedDues);
      const wc = monthWeeks.length || 4;
      const listLines = stats.unpaidRows.map(
        ({ student, paidWeeks, activeRemaining }, idx) =>
          `${idx + 1}. ${student.name} (${paidWeeks.length}/${wc} minggu) — Sisa ${formatRupiah(activeRemaining)}`
      );
      const bulkMessage = [
        `PENGINGAT TAGIHAN KAS BULAN ${formatMonthId(selectedMonth).toUpperCase()}`,
        `Kelas ${settings.className} · ${settings.schoolName}`,
        `Nominal: ${formatRupiah(settings.monthlyDueAmount)} / bulan (${wc} minggu · Jatuh tempo tgl ${settings.dueDayOfMonth})`,
        '',
        'Daftar anggota yang tercatat belum melunasi seluruh minggu:',
        ...listLines,
        '',
        `Mohon segera melakukan pembayaran kepada Bendahara (${settings.treasurerName}). Terima kasih.`,
      ].join('\n');

      let copied = false;
      try {
        await navigator.clipboard.writeText(bulkMessage);
        copied = true;
      } catch {
        copied = false;
      }
      setReminderPreview({
        title: `Pengingat Massal (${stats.unpaidCount} Siswa Belum Membayar)`,
        message: bulkMessage,
        copied,
      });
      setNoticeMessage(
        `Pengingat tagihan tercatat untuk ${stats.unpaidCount} anggota kelas.`
      );
    } catch {
      setNoticeMessage('Gagal mengirim pengingat massal.');
    } finally {
      setSendingBulk(false);
    }
  };

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingConfig(true);
    try {
      const updated = await classApi.updateSettings({
        monthlyDueAmount: Number(cfgAmount),
        dueDayOfMonth: Number(cfgDueDay),
        reminderTemplate: cfgTemplate,
      });
      onSettingsUpdated(updated);
      setShowConfigModal(false);
      setNoticeMessage('Pengaturan tagihan bulanan & template pengingat diperbarui.');
    } catch {
      setNoticeMessage('Gagal menyimpan pengaturan.');
    } finally {
      setSavingConfig(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6 space-y-4">
        <div className="flex items-start gap-3.5">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-amber-600 text-white">
            <Bell className="h-5 w-5" />
          </span>
          <div className="min-w-0">
            <h1 className="font-display text-xl sm:text-2xl font-semibold tracking-tight text-slate-900">
              Daftar Tagihan Kas Seluruh Siswa
            </h1>
            <p className="mt-1 text-sm text-slate-600 tabular-nums">
              {formatMonthId(selectedMonth)} ({monthWeeks.length} Minggu)
              <span className="mx-1.5 text-slate-400" aria-hidden="true">·</span>
              {formatRupiah(settings.monthlyDueAmount)} / bulan ({formatRupiah(weeklyNominal)} / minggu)
              <span className="mx-1.5 text-slate-400" aria-hidden="true">·</span>
              <span className="font-semibold text-emerald-700">{stats.paidCount} Sudah Membayar</span>
              <span className="mx-1.5 text-slate-400" aria-hidden="true">·</span>
              <span className="font-semibold text-rose-700">{stats.unpaidCount} Belum Membayar</span>
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-4">
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="month"
              value={selectedMonth}
              onChange={(e) => {
                manualMonthRef.current = true;
                setSelectedMonth(e.target.value);
              }}
              aria-label="Pilih bulan tagihan"
              className="rounded-lg border border-amber-200 bg-white px-3 py-2 text-xs font-medium text-slate-800 focus:border-amber-500 focus:outline-none tabular-nums"
            />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {isAdmin && (
              <button
                type="button"
                onClick={() => {
                  setCfgAmount(String(settings.monthlyDueAmount));
                  setCfgDueDay(String(settings.dueDayOfMonth));
                  setCfgTemplate(settings.reminderTemplate);
                  setShowConfigModal(true);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
              >
                <Settings2 className="h-3.5 w-3.5 text-indigo-600" />
                Atur Tagihan
              </button>
            )}
            <button
              type="button"
              disabled={stats.unpaidCount === 0 || sendingBulk}
              onClick={handleRemindAllUnpaid}
              className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-amber-700 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Bell className="h-3.5 w-3.5" />
              {sendingBulk
                ? 'Memproses...'
                : `Ingatkan Belum Membayar (${stats.unpaidCount})`}
            </button>
          </div>
        </div>
      </div>

      {noticeMessage && (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-xs font-medium text-blue-900">
          <span>{noticeMessage}</span>
          <button
            type="button"
            onClick={() => setNoticeMessage(null)}
            className="text-blue-700 hover:text-blue-900"
            aria-label="Tutup pemberitahuan"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Full Student Payment Table Card */}
      <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        {/* Table Toolbar */}
        <div className="flex flex-col gap-3 border-b border-slate-200 p-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-3">
            <div className="inline-flex items-center gap-1 rounded-lg bg-slate-100 p-1">
              <button
                type="button"
                onClick={() => setStatusFilter('semua')}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  statusFilter === 'semua'
                    ? 'bg-indigo-600 text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Semua Siswa ({stats.totalCount})
              </button>
              <button
                type="button"
                onClick={() => setStatusFilter('lunas')}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  statusFilter === 'lunas'
                    ? 'bg-emerald-600 text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Sudah Membayar ({stats.paidCount})
              </button>
              <button
                type="button"
                onClick={() => setStatusFilter('belum_lunas')}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  statusFilter === 'belum_lunas'
                    ? 'bg-rose-600 text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Belum Membayar ({stats.unpaidCount})
              </button>
            </div>

            <span className="text-xs text-slate-500">
              Status minggu ditampilkan otomatis dari pemasukan Kas Kelas (hanya lihat)
            </span>
          </div>

          <div className="relative w-full lg:w-64">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari nama atau NIS siswa..."
              className="w-full rounded-lg border border-slate-200 bg-white py-2 pl-8 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-amber-500 focus:outline-none"
            />
          </div>
        </div>

        {/* Full-Width Student Weekly Payment Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50/90 text-xs font-medium text-slate-500">
              <tr>
                <th className="px-4 py-3 w-12">No</th>
                <th className="px-4 py-3 min-w-[220px]">Nama Siswa</th>
                {monthWeeks.map((wk, idx) => {
                  const wkHeaderColors = [
                    'text-sky-700',
                    'text-indigo-700',
                    'text-violet-700',
                    'text-teal-700',
                    'text-amber-700',
                  ];
                  return (
                    <th
                      key={wk.weekNumber}
                      className="px-2.5 py-2.5 text-center whitespace-nowrap min-w-[92px]"
                    >
                      <span className={`block font-semibold ${wkHeaderColors[idx % wkHeaderColors.length]}`}>
                        {wk.label}
                      </span>
                      <span className="block text-[10px] font-normal text-slate-500 tabular-nums">
                        {wk.dateRange}
                      </span>
                    </th>
                  );
                })}
                <th className="px-5 py-3 min-w-[175px]">
                  Status {formatShortMonthId(selectedMonth)}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {filteredRows.length === 0 ? (
                <tr>
                  <td
                    colSpan={monthWeeks.length + 3}
                    className="px-6 py-10 text-center text-sm text-slate-500"
                  >
                    Tidak ada siswa yang sesuai dengan filter atau pencarian.
                  </td>
                </tr>
              ) : (
                visibleRows.map(
                  ({
                    student,
                    status,
                    paidWeeks,
                    paidAmount,
                    activeRemaining,
                    paidAt,
                  }) => {
                    const isPaid = status === 'lunas';
                    return (
                      <tr
                        key={student.id}
                        className={`transition-colors ${
                          isPaid ? 'hover:bg-slate-50' : 'bg-red-50/20 hover:bg-red-50/40'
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

                        {/* Weekly columns matching the selected month's week count (read-only from Kas Kelas) */}
                        {monthWeeks.map((wk) => {
                          const weekPaid = paidWeeks.includes(wk.weekNumber);
                          return (
                            <td key={wk.weekNumber} className="px-2 py-2.5 text-center">
                              <span
                                title={`${wk.label} (${wk.dateRange}): ${
                                  weekPaid ? 'Sudah Membayar' : 'Belum Membayar'
                                } · ditampilkan otomatis dari Kas Kelas`}
                                className={`inline-flex h-7 min-w-[72px] items-center justify-center gap-1 rounded-md border px-2 text-[11px] font-semibold select-none ${
                                  weekPaid
                                    ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                                    : 'border-rose-200 bg-rose-50 text-rose-700'
                                }`}
                              >
                                {weekPaid ? (
                                  <>
                                    <Check className="h-3 w-3 shrink-0" />
                                    Sudah
                                  </>
                                ) : (
                                  'Belum'
                                )}
                              </span>
                            </td>
                          );
                        })}

                        {/* Explicit active month status derived from Kas Kelas */}
                        <td className="px-5 py-3">
                          {isPaid ? (
                            <div className="text-xs">
                              <span className="font-semibold text-emerald-700">
                                Sudah Membayar
                              </span>
                              <span className="block text-[11px] text-slate-500 tabular-nums">
                                {formatRupiah(paidAmount)}
                                {paidAt ? ` · ${formatDateId(paidAt)}` : ''}
                              </span>
                            </div>
                          ) : (
                            <div className="text-xs">
                              <span className="font-semibold text-red-700">
                                Belum Membayar
                              </span>
                              <span className="block text-[11px] text-slate-500 tabular-nums">
                                {paidWeeks.length}/{monthWeeks.length} minggu · Sisa{' '}
                                {formatRupiah(activeRemaining)}
                              </span>
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  }
                )
              )}
            </tbody>
            <tfoot className="border-t border-slate-200 bg-slate-50 text-xs font-semibold text-slate-700">
              <tr>
                <td colSpan={2} className="px-4 py-3">
                  Total Keseluruhan ({stats.totalCount} Siswa)
                </td>
                {monthWeeks.map((wk) => {
                  const paidInWeek = allStudentRows.filter((r) =>
                    r.paidWeeks.includes(wk.weekNumber)
                  ).length;
                  return (
                    <td key={wk.weekNumber} className="px-2 py-3 text-center font-mono tabular-nums">
                      {paidInWeek}/{stats.totalCount}
                    </td>
                  );
                })}
                <td className="px-5 py-3 font-mono tabular-nums">
                  {stats.paidCount}/{stats.totalCount} Lunas ·{' '}
                  {formatRupiah(stats.activeMonthCollected)}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
        {filteredRows.length > visibleRowsLimit && (
          <div className="border-t border-slate-200 bg-slate-50/60 px-6 py-3 text-center">
            <button
              type="button"
              onClick={() => setVisibleRowsLimit((n) => n + 40)}
              className="rounded-lg border border-slate-200 bg-white px-4 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Tampilkan {Math.min(40, filteredRows.length - visibleRowsLimit)} siswa lainnya (
              {filteredRows.length - visibleRowsLimit} tersisa)
            </button>
          </div>
        )}
      </section>

      {/* Reminder Message Preview Modal */}
      {reminderPreview && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => setReminderPreview(null)}
        >
          <div
            className="w-full max-w-lg rounded-xl border border-slate-200 bg-white overflow-hidden shadow-lg"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
              <h3 className="font-display text-base font-semibold text-slate-900">
                {reminderPreview.title}
              </h3>
              <button
                type="button"
                onClick={() => setReminderPreview(null)}
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-500 hover:bg-slate-100"
                aria-label="Tutup pratinjau pengingat"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="p-6 space-y-4">
              <p className="text-xs text-slate-600">
                Riwayat pengingat telah dicatat pada sistem. Salin pesan di bawah ini untuk dikirimkan melalui grup kelas atau WhatsApp pribadi:
              </p>
              <pre className="whitespace-pre-wrap rounded-lg border border-slate-200 bg-slate-50 p-4 font-sans text-xs leading-relaxed text-slate-800">
                {reminderPreview.message}
              </pre>
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(reminderPreview.message);
                      setReminderPreview({ ...reminderPreview, copied: true });
                    } catch {}
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-700"
                >
                  {reminderPreview.copied ? (
                    <>
                      <Check className="h-3.5 w-3.5" />
                      Pesan Tersalin
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" />
                      Salin Pesan
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setReminderPreview(null)}
                  className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  Tutup
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Config Settings Modal */}
      {isAdmin && showConfigModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => setShowConfigModal(false)}
        >
          <div
            className="w-full max-w-lg rounded-xl border border-slate-200 bg-white overflow-hidden shadow-lg"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
              <h3 className="font-display text-base font-semibold text-slate-900">
                Pengaturan Tagihan Bulanan & Template Pengingat
              </h3>
              <button
                type="button"
                onClick={() => setShowConfigModal(false)}
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleSaveConfig} className="p-6 space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">
                    Nominal Kas Bulanan (Rp)
                  </label>
                  <input
                    type="number"
                    min="1000"
                    step="1000"
                    value={cfgAmount}
                    onChange={(e) => setCfgAmount(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-sm tabular-nums focus:border-blue-600 focus:outline-none"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">
                    Tanggal Jatuh Tempo (1–28)
                  </label>
                  <input
                    type="number"
                    min="1"
                    max="28"
                    value={cfgDueDay}
                    onChange={(e) => setCfgDueDay(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-sm tabular-nums focus:border-blue-600 focus:outline-none"
                    required
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Template Pesan Pengingat Personal
                </label>
                <textarea
                  rows={4}
                  value={cfgTemplate}
                  onChange={(e) => setCfgTemplate(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs leading-relaxed text-slate-800 focus:border-blue-600 focus:outline-none"
                  required
                />
                <p className="mt-1 text-xs text-slate-500">
                  Variabel tersedia: {'{nama}'}, {'{bulan}'}, {'{nominal}'}, {'{jatuh_tempo}'}
                </p>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowConfigModal(false)}
                  className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={savingConfig}
                  className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-700"
                >
                  {savingConfig ? 'Menyimpan...' : 'Simpan Pengaturan'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
