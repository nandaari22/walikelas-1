import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, ArrowDownRight, ArrowUpRight, CalendarDays, Check, Copy, Download, FileDown, Plus, Scale, Search, Trash2, Wallet, X } from 'lucide-react';
import { classApi } from '../api/client';
import type { CashTransaction, CashType, ClassSettings, Student } from '../shared/types';
import { formatDateId, formatMonthId, formatRupiah } from '../utils/formatters';

interface CashLedgerViewProps {
  isAdmin?: boolean;
  settings: ClassSettings;
  transactions: CashTransaction[];
  students: Student[];
  treasurerName: string;
  onTransactionAdded: (tx: CashTransaction) => void;
  onTransactionDeleted: (id: string) => void;
  onAllTransactionsDeleted: () => void;
}

const INCOME_CATEGORIES = ['Iuran Kas Bulanan', 'Kas Harian', 'Sumbangan', 'Lainnya'];
const EXPENSE_CATEGORIES = [
  'Perlengkapan Kelas',
  'Fotokopi & Modul',
  'Kegiatan Kelas',
  'Kebersihan',
  'Lainnya',
];

export function CashLedgerView({
  isAdmin = true,
  settings,
  transactions,
  students,
  treasurerName,
  onTransactionAdded,
  onTransactionDeleted,
  onAllTransactionsDeleted,
}: CashLedgerViewProps) {
  const latestDate = useMemo(() => {
    if (transactions.length === 0) return new Date().toISOString().slice(0, 10);
    return transactions.reduce(
      (max, t) => (t.date > max ? t.date : max),
      transactions[0].date
    );
  }, [transactions]);

  const manualPeriodRef = useRef(false);
  const [periodMode, setPeriodMode] = useState<'harian' | 'bulanan' | 'semua'>('bulanan');
  const [selectedDate, setSelectedDate] = useState<string>(latestDate);
  const [selectedMonth, setSelectedMonth] = useState<string>(latestDate.slice(0, 7));
  const [typeFilter, setTypeFilter] = useState<'semua' | CashType>('semua');
  const [searchQuery, setSearchQuery] = useState('');
  const [copiedRecap, setCopiedRecap] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [visibleLedgerLimit, setVisibleLedgerLimit] = useState(40);
  const [visibleDailyLimit, setVisibleDailyLimit] = useState(15);

  // Add transaction modal state
  const [showAddModal, setShowAddModal] = useState(false);
  const [formDate, setFormDate] = useState<string>(latestDate);
  const [formType, setFormType] = useState<CashType>('masuk');
  const [formCategory, setFormCategory] = useState<string>('Kas Harian');
  const [formAmount, setFormAmount] = useState<string>('');
  const [formDescription, setFormDescription] = useState<string>('');
  const [formStudentId, setFormStudentId] = useState<string>('');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Delete all cash confirmation modal state
  const [showDeleteAllModal, setShowDeleteAllModal] = useState(false);
  const [deletingAll, setDeletingAll] = useState(false);
  const [deleteAllError, setDeleteAllError] = useState<string | null>(null);
  const [deleteAllNotice, setDeleteAllNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!manualPeriodRef.current) {
      setSelectedDate(latestDate);
      setSelectedMonth(latestDate.slice(0, 7));
    }
  }, [latestDate]);

  // Compute global running balance across ALL transactions sorted chronologically
  const transactionsWithBalance = useMemo(() => {
    const sortedAsc = [...transactions].sort((a, b) => {
      if (a.date !== b.date) return a.date.localeCompare(b.date);
      return a.createdAt.localeCompare(b.createdAt);
    });
    let running = 0;
    const withBal = sortedAsc.map((tx) => {
      running += tx.type === 'masuk' ? tx.amount : -tx.amount;
      return { ...tx, runningBalance: running };
    });
    return {
      totalBalance: running,
      descending: withBal.reverse(),
    };
  }, [transactions]);

  const filteredTransactions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return transactionsWithBalance.descending.filter((tx) => {
      if (periodMode === 'harian' && tx.date !== selectedDate) return false;
      if (periodMode === 'bulanan' && !tx.date.startsWith(selectedMonth)) return false;
      if (typeFilter !== 'semua' && tx.type !== typeFilter) return false;
      if (
        q &&
        !tx.description.toLowerCase().includes(q) &&
        !tx.category.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [transactionsWithBalance.descending, periodMode, selectedDate, selectedMonth, typeFilter, searchQuery]);

  useEffect(() => {
    setVisibleLedgerLimit(40);
    setVisibleDailyLimit(15);
  }, [periodMode, selectedDate, selectedMonth, typeFilter, searchQuery]);

  const periodStats = useMemo(() => {
    let masuk = 0;
    let keluar = 0;
    let masukCount = 0;
    let keluarCount = 0;
    for (const tx of filteredTransactions) {
      if (tx.type === 'masuk') {
        masuk += tx.amount;
        masukCount += 1;
      } else {
        keluar += tx.amount;
        keluarCount += 1;
      }
    }
    return {
      masuk,
      keluar,
      masukCount,
      keluarCount,
      net: masuk - keluar,
      count: filteredTransactions.length,
    };
  }, [filteredTransactions]);

  const visibleTransactions = useMemo(
    () => filteredTransactions.slice(0, visibleLedgerLimit),
    [filteredTransactions, visibleLedgerLimit]
  );

  // Daily recap grouped by date for the selected month or all
  const dailyRecaps = useMemo(() => {
    const source =
      periodMode === 'harian'
        ? transactions.filter((t) => t.date === selectedDate)
        : periodMode === 'bulanan'
        ? transactions.filter((t) => t.date.startsWith(selectedMonth))
        : transactions;

    const map = new Map<
      string,
      { date: string; masuk: number; keluar: number; count: number }
    >();
    for (const tx of source) {
      const curr = map.get(tx.date) || { date: tx.date, masuk: 0, keluar: 0, count: 0 };
      if (tx.type === 'masuk') curr.masuk += tx.amount;
      else curr.keluar += tx.amount;
      curr.count += 1;
      map.set(tx.date, curr);
    }
    return Array.from(map.values()).sort((a, b) => b.date.localeCompare(a.date));
  }, [transactions, periodMode, selectedDate, selectedMonth]);

  const periodTitle =
    periodMode === 'harian'
      ? formatDateId(selectedDate)
      : periodMode === 'bulanan'
      ? formatMonthId(selectedMonth)
      : 'Seluruh Periode';

  const handleOpenModal = () => {
    setFormError(null);
    setFormType('masuk');
    setFormCategory('Kas Harian');
    setFormAmount('');
    setFormDescription('');
    setFormStudentId('');
    setFormDate(periodMode === 'harian' ? selectedDate : latestDate);
    setShowAddModal(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const numeric = Number(formAmount);
    if (!Number.isFinite(numeric) || numeric <= 0) {
      setFormError('Masukkan nominal rupiah yang valid.');
      return;
    }
    if (formDescription.trim().length === 0) {
      setFormError('Keterangan transaksi wajib diisi.');
      return;
    }

    setSubmitting(true);
    try {
      const created = await classApi.addCashTransaction({
        date: formDate,
        type: formType,
        category: formCategory,
        description: formDescription.trim(),
        amount: numeric,
        studentId: formStudentId || undefined,
        recordedBy: treasurerName,
      });
      onTransactionAdded(created);
      if (periodMode === 'harian') {
        setSelectedDate(created.date);
        manualPeriodRef.current = true;
      } else if (periodMode === 'bulanan') {
        setSelectedMonth(created.date.slice(0, 7));
        manualPeriodRef.current = true;
      }
      if (typeFilter !== 'semua' && typeFilter !== created.type) {
        setTypeFilter('semua');
      }
      const q = searchQuery.trim().toLowerCase();
      if (
        q &&
        !created.description.toLowerCase().includes(q) &&
        !created.category.toLowerCase().includes(q)
      ) {
        setSearchQuery('');
      }
      setShowAddModal(false);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Gagal menyimpan transaksi.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await classApi.deleteCashTransaction(id);
      onTransactionDeleted(id);
    } catch {
      // ignore
    }
  };

  const totalCashBreakdown = useMemo(() => {
    let masukCount = 0;
    let keluarCount = 0;
    for (const tx of transactions) {
      if (tx.type === 'masuk') masukCount += 1;
      else keluarCount += 1;
    }
    return {
      totalCount: transactions.length,
      masukCount,
      keluarCount,
    };
  }, [transactions]);

  const handleConfirmDeleteAll = async () => {
    setDeleteAllError(null);
    setDeletingAll(true);
    try {
      const res = await classApi.deleteAllCashTransactions();
      setShowDeleteAllModal(false);
      onAllTransactionsDeleted();
      setDeleteAllNotice(
        `Berhasil menghapus ${res.deletedCount} data kas (${res.deletedMasukCount} pemasukan & ${res.deletedKeluarCount} pengeluaran) dan mengarsipkannya ke riwayat hapus.`
      );
    } catch (err) {
      setDeleteAllError(
        err instanceof Error ? err.message : 'Gagal menghapus seluruh data kas kelas.'
      );
    } finally {
      setDeletingAll(false);
    }
  };

  const handleCopyRecap = async () => {
    const lines = [
      `REKAP KAS KELAS (${periodTitle})`,
      `Pemasukan: ${formatRupiah(periodStats.masuk)}`,
      `Pengeluaran: ${formatRupiah(periodStats.keluar)}`,
      `Selisih Periode: ${formatRupiah(periodStats.net)}`,
      `Saldo Kas Saat Ini: ${formatRupiah(transactionsWithBalance.totalBalance)}`,
      '',
      'Rincian Transaksi:',
      ...filteredTransactions.slice(0, 15).map(
        (tx) =>
          `- ${tx.date} | ${tx.type === 'masuk' ? '+' : '-'}${formatRupiah(tx.amount)} | ${tx.category}: ${tx.description}`
      ),
    ];
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setCopiedRecap(true);
      setTimeout(() => setCopiedRecap(false), 2200);
    } catch {
      // clipboard blocked fallback
    }
  };

  const handleExportCsv = () => {
    const header = ['Tanggal', 'Tipe', 'Kategori', 'Keterangan', 'Nominal', 'Saldo Berjalan', 'Dicatat Oleh'];
    const rows = filteredTransactions.map((tx) => [
      tx.date,
      tx.type === 'masuk' ? 'Pemasukan' : 'Pengeluaran',
      `"${tx.category.replace(/"/g, '""')}"`,
      `"${tx.description.replace(/"/g, '""')}"`,
      String(tx.amount),
      String(tx.runningBalance),
      `"${tx.recordedBy.replace(/"/g, '""')}"`,
    ]);
    const csv = [header.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `rekap-kas-kelas-${periodMode === 'harian' ? selectedDate : selectedMonth}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const visibleDailyRecaps = useMemo(
    () => dailyRecaps.slice(0, visibleDailyLimit),
    [dailyRecaps, visibleDailyLimit]
  );

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6 space-y-4">
        <div className="flex items-start gap-3.5">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-emerald-600 text-white">
            <Wallet className="h-5 w-5" />
          </span>
          <div className="min-w-0">
            <h1 className="font-display text-xl sm:text-2xl font-semibold tracking-tight text-slate-900">
              Laporan Kas Kelas Harian & Rekapitulasi
            </h1>
            <p className="mt-1 text-sm text-slate-600">
              Pencatatan kas masuk/keluar setiap hari lengkap dengan rekap saldo berjalan
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-4">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleCopyRecap}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              {copiedRecap ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-600" />
                  Rekap Disalin
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5 text-indigo-600" />
                  Salin Rekap
                </>
              )}
            </button>
            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <Download className="h-3.5 w-3.5 text-amber-600" />
              Unduh CSV
            </button>
            <button
              type="button"
              disabled={exportingPdf}
              onClick={async () => {
                setExportingPdf(true);
                try {
                  const targetMonth =
                    periodMode === 'harian' ? selectedDate.slice(0, 7) : selectedMonth;
                  const { downloadMonthlyFinancialPdf } = await import('../utils/pdfReports');
                  downloadMonthlyFinancialPdf({
                    month: targetMonth,
                    settings,
                    students,
                    transactions,
                  });
                } finally {
                  setExportingPdf(false);
                }
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-sky-700 hover:bg-slate-50 disabled:opacity-60 whitespace-nowrap shrink-0"
            >
              <FileDown className="h-3.5 w-3.5 text-sky-600" />
              {exportingPdf ? 'Menyiapkan...' : 'Unduh PDF'}
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleOpenModal}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-emerald-700 whitespace-nowrap shrink-0"
            >
              <Plus className="h-3.5 w-3.5" />
              Catat Transaksi Kas
            </button>
            {isAdmin && transactions.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setDeleteAllError(null);
                  setShowDeleteAllModal(true);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-semibold text-rose-700 transition-colors hover:bg-rose-100 hover:border-rose-300 whitespace-nowrap shrink-0"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Hapus Semua Data Kas
              </button>
            )}
          </div>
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

      {/* Recap KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium text-slate-600">Saldo Kas Total</p>
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-50 text-indigo-700">
              <Wallet className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-2 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
            {formatRupiah(transactionsWithBalance.totalBalance)}
          </p>
          <p className="mt-1 text-xs text-slate-500">Akumulasi kas kelas aktif</p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium text-slate-600">Pemasukan ({periodTitle})</p>
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-50 text-emerald-700">
              <ArrowDownRight className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-2 font-mono text-2xl font-semibold text-emerald-700 tabular-nums">
            +{formatRupiah(periodStats.masuk)}
          </p>
          <p className="mt-1 text-xs text-slate-500 tabular-nums">
            Dari {periodStats.masukCount} transaksi masuk
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium text-slate-600">Pengeluaran ({periodTitle})</p>
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-rose-50 text-rose-700">
              <ArrowUpRight className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-2 font-mono text-2xl font-semibold text-rose-700 tabular-nums">
            -{formatRupiah(periodStats.keluar)}
          </p>
          <p className="mt-1 text-xs text-slate-500 tabular-nums">
            Dari {periodStats.keluarCount} transaksi keluar
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium text-slate-600">Selisih Bersih Periode</p>
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-amber-50 text-amber-700">
              <Scale className="h-4 w-4" />
            </span>
          </div>
          <p
            className={`mt-2 font-mono text-2xl font-semibold tabular-nums ${
              periodStats.net >= 0 ? 'text-slate-900' : 'text-rose-700'
            }`}
          >
            {periodStats.net >= 0 ? '+' : ''}
            {formatRupiah(periodStats.net)}
          </p>
          <p className="mt-1 text-xs text-slate-500 tabular-nums">
            {periodStats.count} total mutasi tercatat
          </p>
        </div>
      </div>

      {/* Filters Toolbar */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between rounded-xl border border-slate-200 bg-white p-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="inline-flex items-center gap-1 rounded-lg bg-slate-100 p-1">
            {(['harian', 'bulanan', 'semua'] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => setPeriodMode(mode)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  periodMode === mode
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {mode === 'harian' ? 'Laporan Harian' : mode === 'bulanan' ? 'Rekap Bulanan' : 'Semua'}
              </button>
            ))}
          </div>

          {periodMode === 'harian' && (
            <input
              type="date"
              value={selectedDate}
              onChange={(e) => {
                manualPeriodRef.current = true;
                setSelectedDate(e.target.value);
              }}
              className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 focus:border-blue-600 focus:outline-none tabular-nums"
              aria-label="Pilih tanggal laporan harian"
            />
          )}

          {periodMode === 'bulanan' && (
            <input
              type="month"
              value={selectedMonth}
              onChange={(e) => {
                manualPeriodRef.current = true;
                setSelectedMonth(e.target.value);
              }}
              className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 focus:border-blue-600 focus:outline-none tabular-nums"
              aria-label="Pilih bulan rekap kas"
            />
          )}

          <div className="inline-flex items-center gap-1 rounded-lg bg-slate-100 p-1">
            {(['semua', 'masuk', 'keluar'] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setTypeFilter(t)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  typeFilter === t
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {t === 'semua' ? 'Semua Tipe' : t === 'masuk' ? 'Pemasukan' : 'Pengeluaran'}
              </button>
            ))}
          </div>
        </div>

        <div className="relative w-full lg:w-64">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Cari keterangan atau pos..."
            className="w-full rounded-lg border border-slate-200 bg-white py-2 pl-8 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
          />
        </div>
      </div>

      {/* Main Content Split: Ledger + Daily Recap Summary */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        {/* Transactions Table */}
        <section className="xl:col-span-8 rounded-xl border border-slate-200 bg-white overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-6 py-4">
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900">
                Buku Kas — {periodTitle}
              </h2>
              {!isAdmin && (
                <p className="mt-0.5 text-[11px] text-slate-600">
                  Mode Siswa: dapat menambah transaksi kas baru, data tersimpan tidak dapat dihapus.
                </p>
              )}
            </div>
            <span className="text-xs font-medium text-slate-600 tabular-nums">
              {filteredTransactions.length} transaksi
            </span>
          </div>

          {filteredTransactions.length === 0 ? (
            <div className="px-6 py-12 text-center">
              <p className="text-sm font-medium text-slate-800">
                Belum ada transaksi pada periode {periodTitle}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Catat pemasukan iuran harian atau pengeluaran kebutuhan kelas untuk memperbarui rekap.
              </p>
              <button
                type="button"
                onClick={handleOpenModal}
                className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-700"
              >
                <Plus className="h-3.5 w-3.5" />
                Catat Transaksi Pertama
              </button>
            </div>
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                    <tr>
                      <th className="px-5 py-3">Tanggal</th>
                      <th className="px-4 py-3">Pos & Keterangan</th>
                      <th className="px-4 py-3 text-right">Masuk</th>
                      <th className="px-4 py-3 text-right">Keluar</th>
                      <th className="px-4 py-3 text-right">Saldo</th>
                      {isAdmin && <th className="px-4 py-3 text-right">Aksi</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {visibleTransactions.map((tx) => (
                      <tr key={tx.id} className="hover:bg-slate-50 transition-colors">
                        <td className="px-5 py-3 text-xs text-slate-600 whitespace-nowrap tabular-nums">
                          {formatDateId(tx.date)}
                        </td>
                        <td className="px-4 py-3">
                          <p className="font-medium text-slate-900">{tx.description}</p>
                          <p className="mt-0.5 text-xs text-slate-500">
                            {tx.category}
                            <span className="mx-1.5 text-slate-400" aria-hidden="true">·</span>
                            Dicatat {tx.recordedBy}
                          </p>
                        </td>
                        <td className="px-4 py-3 text-right font-mono text-xs font-medium text-emerald-700 whitespace-nowrap tabular-nums">
                          {tx.type === 'masuk' ? `+${formatRupiah(tx.amount)}` : '—'}
                        </td>
                        <td className="px-4 py-3 text-right font-mono text-xs font-medium text-red-700 whitespace-nowrap tabular-nums">
                          {tx.type === 'keluar' ? `-${formatRupiah(tx.amount)}` : '—'}
                        </td>
                        <td className="px-4 py-3 text-right font-mono text-xs font-semibold text-slate-900 whitespace-nowrap tabular-nums">
                          {formatRupiah(tx.runningBalance)}
                        </td>
                        {isAdmin && (
                          <td className="px-4 py-3 text-right">
                            <button
                              type="button"
                              onClick={() => handleDelete(tx.id)}
                              className="inline-flex h-8 w-8 items-center justify-center rounded-md text-slate-400 hover:bg-red-50 hover:text-red-600 transition-colors"
                              title="Hapus transaksi"
                              aria-label={`Hapus transaksi ${tx.description}`}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {filteredTransactions.length > visibleLedgerLimit && (
                <div className="border-t border-slate-200 bg-slate-50/60 px-6 py-3 text-center">
                  <button
                    type="button"
                    onClick={() => setVisibleLedgerLimit((n) => n + 40)}
                    className="rounded-lg border border-slate-200 bg-white px-4 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    Tampilkan {Math.min(40, filteredTransactions.length - visibleLedgerLimit)} transaksi lainnya (
                    {filteredTransactions.length - visibleLedgerLimit} tersisa)
                  </button>
                </div>
              )}
            </>
          )}
        </section>

        {/* Daily Recap Breakdown Panel */}
        <section className="xl:col-span-4 rounded-xl border border-slate-200 bg-white overflow-hidden h-fit">
          <div className="flex items-center gap-3 border-b border-slate-200 px-6 py-4">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-indigo-50 text-indigo-700">
              <CalendarDays className="h-4 w-4" />
            </span>
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900">
                Rekapan Harian
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                Klik tanggal untuk melihat detail mutasi harian
              </p>
            </div>
          </div>
          <div className="divide-y divide-slate-200">
            {dailyRecaps.length === 0 ? (
              <div className="px-6 py-8 text-center text-xs text-slate-500">
                Tidak ada rekapan harian pada filter ini.
              </div>
            ) : (
              <>
                {visibleDailyRecaps.map((day) => {
                  const net = day.masuk - day.keluar;
                  return (
                    <button
                      key={day.date}
                      type="button"
                      onClick={() => {
                        setSelectedDate(day.date);
                        setPeriodMode('harian');
                      }}
                      className="w-full px-6 py-3.5 text-left hover:bg-slate-50 transition-colors flex items-center justify-between gap-4"
                    >
                      <div>
                        <p className="text-sm font-medium text-slate-900 tabular-nums">
                          {formatDateId(day.date)}
                        </p>
                        <p className="mt-0.5 text-xs text-slate-500 tabular-nums">
                          {day.count} mutasi
                          {day.masuk > 0 && (
                            <span className="text-emerald-700">
                              {' '}· +{formatRupiah(day.masuk)}
                            </span>
                          )}
                          {day.keluar > 0 && (
                            <span className="text-red-700">
                              {' '}· -{formatRupiah(day.keluar)}
                            </span>
                          )}
                        </p>
                      </div>
                      <span
                        className={`font-mono text-xs font-semibold tabular-nums shrink-0 ${
                          net >= 0 ? 'text-emerald-700' : 'text-red-700'
                        }`}
                      >
                        {net >= 0 ? '+' : ''}
                        {formatRupiah(net)}
                      </span>
                    </button>
                  );
                })}
                {dailyRecaps.length > visibleDailyLimit && (
                  <div className="bg-slate-50/60 px-6 py-3 text-center">
                    <button
                      type="button"
                      onClick={() => setVisibleDailyLimit((n) => n + 15)}
                      className="text-xs font-semibold text-indigo-600 hover:text-indigo-700"
                    >
                      Lihat {Math.min(15, dailyRecaps.length - visibleDailyLimit)} tanggal lainnya
                    </button>
                  </div>
                )}
              </>
            )}
          </div>
        </section>
      </div>

      {/* Add Cash Transaction Modal */}
      {showAddModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="add-cash-title"
          onClick={() => setShowAddModal(false)}
        >
          <div
            className="w-full max-w-lg rounded-xl border border-slate-200 bg-white overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
              <h3 id="add-cash-title" className="font-display text-lg font-semibold text-slate-900">
                Catat Transaksi Kas Harian
              </h3>
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-500 hover:bg-slate-100"
                aria-label="Tutup form kas"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="p-6 space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">
                    Jenis Transaksi
                  </label>
                  <div className="grid grid-cols-2 gap-1 rounded-lg bg-slate-100 p-1">
                    <button
                      type="button"
                      onClick={() => {
                        setFormType('masuk');
                        setFormCategory(INCOME_CATEGORIES[0]);
                      }}
                      className={`rounded-md py-2 text-xs font-medium transition-colors ${
                        formType === 'masuk'
                          ? 'bg-white text-emerald-700 shadow-xs'
                          : 'text-slate-600'
                      }`}
                    >
                      Pemasukan
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setFormType('keluar');
                        setFormCategory(EXPENSE_CATEGORIES[0]);
                      }}
                      className={`rounded-md py-2 text-xs font-medium transition-colors ${
                        formType === 'keluar'
                          ? 'bg-white text-red-700 shadow-xs'
                          : 'text-slate-600'
                      }`}
                    >
                      Pengeluaran
                    </button>
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="cash-date"
                    className="block text-xs font-medium text-slate-700 mb-1.5"
                  >
                    Tanggal
                  </label>
                  <input
                    id="cash-date"
                    type="date"
                    value={formDate}
                    onChange={(e) => setFormDate(e.target.value)}
                    required
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none tabular-nums"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="cash-category"
                    className="block text-xs font-medium text-slate-700 mb-1.5"
                  >
                    Pos / Kategori
                  </label>
                  <select
                    id="cash-category"
                    value={formCategory}
                    onChange={(e) => setFormCategory(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                  >
                    {(formType === 'masuk' ? INCOME_CATEGORIES : EXPENSE_CATEGORIES).map(
                      (cat) => (
                        <option key={cat} value={cat}>
                          {cat}
                        </option>
                      )
                    )}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="cash-amount"
                    className="block text-xs font-medium text-slate-700 mb-1.5"
                  >
                    Nominal (Rp)
                  </label>
                  <input
                    id="cash-amount"
                    type="number"
                    min="500"
                    step="500"
                    placeholder="Contoh: 25000"
                    value={formAmount}
                    onChange={(e) => setFormAmount(e.target.value)}
                    required
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-sm text-slate-900 focus:border-blue-600 focus:outline-none tabular-nums"
                  />
                </div>
              </div>

              {formType === 'masuk' && (
                <div>
                  <label
                    htmlFor="cash-student"
                    className="block text-xs font-medium text-slate-700 mb-1.5"
                  >
                    Terkait Anggota Kelas (Opsional)
                  </label>
                  <select
                    id="cash-student"
                    value={formStudentId}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      setFormStudentId(nextId);
                      if (nextId && formCategory === 'Kas Harian') {
                        setFormCategory('Iuran Kas Bulanan');
                      }
                    }}
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                  >
                    <option value="">— Umum / Kolektif Kelas —</option>
                    {students.map((s) => (
                      <option key={s.id} value={s.id}>
                        {String(s.absenNo).padStart(2, '0')}. {s.name}
                      </option>
                    ))}
                  </select>
                  <p className="mt-1 text-[11px] text-slate-500">
                    Jika memilih nama siswa, pemasukan otomatis terbaca di menu Tagihan pada minggu terkait.
                  </p>
                </div>
              )}

              <div>
                <label
                  htmlFor="cash-desc"
                  className="block text-xs font-medium text-slate-700 mb-1.5"
                >
                  Keterangan Transaksi
                </label>
                <textarea
                  id="cash-desc"
                  rows={2}
                  value={formDescription}
                  onChange={(e) => setFormDescription(e.target.value)}
                  placeholder="Contoh: Pembelian spidol & tisu kelas, atau setoran kas piket hari Senin"
                  required
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                />
              </div>

              {formError && (
                <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700">
                  {formError}
                </p>
              )}

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-60"
                >
                  {submitting ? 'Menyimpan...' : 'Simpan Transaksi'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Confirm Delete All Cash Transactions Modal */}
      {isAdmin && showDeleteAllModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => {
            if (!deletingAll) setShowDeleteAllModal(false);
          }}
        >
          <div
            className="w-full max-w-md rounded-xl border border-rose-200 bg-white overflow-hidden shadow-lg"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-rose-100 bg-rose-50/60 px-6 py-4">
              <div className="flex items-center gap-2.5">
                <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-rose-100 text-rose-700">
                  <AlertTriangle className="h-4 w-4" />
                </span>
                <h3 className="font-display text-base font-semibold text-slate-900">
                  Hapus Semua Data Kas Kelas?
                </h3>
              </div>
              <button
                type="button"
                disabled={deletingAll}
                onClick={() => setShowDeleteAllModal(false)}
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 hover:bg-slate-100 disabled:opacity-50"
                aria-label="Tutup konfirmasi hapus semua data kas"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="p-6 space-y-4 text-sm text-slate-700">
              <p>
                Tindakan ini akan menghapus seluruh{' '}
                <strong className="font-semibold text-slate-900 tabular-nums">
                  {totalCashBreakdown.totalCount} transaksi kas
                </strong>{' '}
                ({totalCashBreakdown.masukCount} pemasukan dan {totalCashBreakdown.keluarCount}{' '}
                pengeluaran) dengan total saldo saat ini{' '}
                <strong className="font-mono font-semibold text-slate-900 tabular-nums">
                  {formatRupiah(transactionsWithBalance.totalBalance)}
                </strong>
                .
              </p>
              <p className="rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
                Semua transaksi yang dihapus akan otomatis diarsipkan ke tabel{' '}
                <span className="font-mono">hapus_pemasukan</span> dan{' '}
                <span className="font-mono">hapus_pengeluaran</span>. Sebaiknya buat cadangan
                terlebih dahulu di menu Backup &amp; Restore jika sewaktu-waktu ingin memulihkannya.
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
                  <span>{deletingAll ? 'Menghapus...' : 'Ya, Hapus Semua Data Kas'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
