import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  DatabaseBackup,
  Download,
  FileCode2,
  FileJson,
  HardDriveDownload,
  History,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { classApi } from '../api/client';
import type {
  AttendanceRecord,
  BackupPayload,
  BackupSnapshotMeta,
  BackupSummary,
  CashTransaction,
  ClassSettings,
  MonthlyDueRecord,
  Student,
} from '../shared/types';

interface BackupRestoreViewProps {
  settings: ClassSettings;
  students: Student[];
  cashTransactions: CashTransaction[];
  monthlyDues: MonthlyDueRecord[];
  attendanceRecords: AttendanceRecord[];
  onRestored: () => Promise<void>;
}

interface ParsedFilePreview {
  file: File;
  fileName: string;
  fileSizeBytes: number;
  exportedAt?: string;
  className: string;
  schoolName: string;
  academicYear: string;
  summary: BackupSummary;
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatDateTimeId(iso?: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(d);
}

function triggerTextDownload(content: string, fileName: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}

function makeSlug(value: string): string {
  return (
    value
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'kelas'
  );
}

export function BackupRestoreView({
  settings,
  students,
  cashTransactions,
  monthlyDues,
  attendanceRecords,
  onRestored,
}: BackupRestoreViewProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [snapshots, setSnapshots] = useState<BackupSnapshotMeta[]>([]);
  const [loadingSnapshots, setLoadingSnapshots] = useState(true);
  const [snapshotError, setSnapshotError] = useState<string | null>(null);

  const [downloadingJson, setDownloadingJson] = useState(false);
  const [downloadingSql, setDownloadingSql] = useState(false);
  const [creatingSnapshot, setCreatingSnapshot] = useState(false);
  const [busySnapshotId, setBusySnapshotId] = useState<string | null>(null);

  const [notice, setNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Uploaded restore file state
  const [filePreview, setFilePreview] = useState<ParsedFilePreview | null>(null);
  const [preserveAdminPass, setPreserveAdminPass] = useState(true);
  const [restoreUploads, setRestoreUploads] = useState(true);
  const [confirmFileRestore, setConfirmFileRestore] = useState(false);
  const [restoringFile, setRestoringFile] = useState(false);

  // Snapshot modal confirmation state
  const [pendingRestoreSnap, setPendingRestoreSnap] = useState<BackupSnapshotMeta | null>(null);
  const [snapPreserveAdminPass, setSnapPreserveAdminPass] = useState(true);
  const [snapRestoreUploads, setSnapRestoreUploads] = useState(true);
  const [restoringSnap, setRestoringSnap] = useState(false);

  const [pendingDeleteSnap, setPendingDeleteSnap] = useState<BackupSnapshotMeta | null>(null);
  const [deletingSnap, setDeletingSnap] = useState(false);

  const fetchSnapshots = useCallback(async () => {
    setLoadingSnapshots(true);
    setSnapshotError(null);
    try {
      const res = await classApi.listBackups();
      setSnapshots(res.snapshots || []);
    } catch (err) {
      setSnapshotError(
        err instanceof Error ? err.message : 'Gagal memuat riwayat cadangan server.'
      );
    } finally {
      setLoadingSnapshots(false);
    }
  }, []);

  useEffect(() => {
    void fetchSnapshots();
  }, [fetchSnapshots]);

  const handleDownloadJsonBackup = async () => {
    setErrorMsg(null);
    setNotice(null);
    setDownloadingJson(true);
    try {
      const payload: BackupPayload = await classApi.exportBackup();
      const dateStr = new Date().toISOString().slice(0, 10);
      const fileName = `ruangkelas-backup-${makeSlug(settings.className)}-${dateStr}.json`;
      triggerTextDownload(JSON.stringify(payload, null, 2), fileName, 'application/json');
      setNotice(
        `File backup "${fileName}" berhasil diunduh (${payload.summary.students} siswa, ${payload.summary.cashTransactions} transaksi kas, ${payload.summary.monthlyDues} tagihan, ${payload.summary.attendanceRecords} absensi).`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal mengunduh file backup JSON.');
    } finally {
      setDownloadingJson(false);
    }
  };

  const handleDownloadSqlBackup = async () => {
    setErrorMsg(null);
    setNotice(null);
    setDownloadingSql(true);
    try {
      const res = await classApi.exportSqlBackup();
      triggerTextDownload(res.sql, res.fileName, 'application/sql');
      setNotice(`Dump database SQL "${res.fileName}" berhasil diunduh.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal mengunduh backup SQL.');
    } finally {
      setDownloadingSql(false);
    }
  };

  const handleCreateServerSnapshot = async () => {
    setErrorMsg(null);
    setNotice(null);
    setCreatingSnapshot(true);
    try {
      const res = await classApi.createBackupSnapshot();
      setNotice(
        `Snapshot cadangan di server berhasil dibuat (${formatDateTimeId(res.snapshot.createdAt)}).`
      );
      await fetchSnapshots();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal membuat snapshot di server.');
    } finally {
      setCreatingSnapshot(false);
    }
  };

  const handleBackupFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setErrorMsg(null);
    setNotice(null);
    setConfirmFileRestore(false);

    if (file.size > 20 * 1024 * 1024) {
      setErrorMsg('Ukuran file backup maksimal 20 MB.');
      setFilePreview(null);
      return;
    }

    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as Record<string, unknown>;
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new Error('Struktur file JSON tidak valid.');
      }
      if (parsed.format !== undefined && parsed.format !== 'ruangkelas-backup') {
        throw new Error('File ini bukan file backup resmi RuangKelas.');
      }
      const rootData =
        parsed.data && typeof parsed.data === 'object' && !Array.isArray(parsed.data)
          ? (parsed.data as Record<string, unknown>)
          : parsed;

      const sObj = rootData.settings as Record<string, unknown> | undefined;
      if (
        !sObj ||
        typeof sObj !== 'object' ||
        typeof sObj.className !== 'string' ||
        typeof sObj.schoolName !== 'string' ||
        !Array.isArray(rootData.students) ||
        !Array.isArray(rootData.cashTransactions) ||
        !Array.isArray(rootData.monthlyDues) ||
        !Array.isArray(rootData.attendanceRecords)
      ) {
        throw new Error(
          'Isi file backup tidak lengkap. Pastikan file memiliki data pengaturan, siswa, kas, tagihan, dan absensi.'
        );
      }

      const uploadsCount = Array.isArray(parsed.uploads) ? parsed.uploads.length : 0;

      setFilePreview({
        file,
        fileName: file.name,
        fileSizeBytes: file.size,
        exportedAt: typeof parsed.exportedAt === 'string' ? parsed.exportedAt : undefined,
        className: sObj.className,
        schoolName: sObj.schoolName,
        academicYear:
          typeof sObj.academicYear === 'string' ? sObj.academicYear : settings.academicYear,
        summary: {
          students: rootData.students.length,
          cashTransactions: rootData.cashTransactions.length,
          monthlyDues: rootData.monthlyDues.length,
          attendanceRecords: rootData.attendanceRecords.length,
          uploads: uploadsCount,
        },
      });
    } catch (err) {
      setFilePreview(null);
      setErrorMsg(
        err instanceof Error
          ? `Gagal membaca file backup: ${err.message}`
          : 'File tidak dapat dibaca sebagai backup RuangKelas yang valid.'
      );
    }
  };

  const handleRestoreFromFile = async () => {
    if (!filePreview || !confirmFileRestore) return;
    setErrorMsg(null);
    setNotice(null);
    setRestoringFile(true);
    try {
      const text = await filePreview.file.text();
      const rawPayload = JSON.parse(text) as unknown;
      const result = await classApi.restoreFromBackupPayload({
        backup: rawPayload,
        preserveCurrentAdminPassword: preserveAdminPass,
        restoreUploads,
      });
      const restoredName = filePreview.fileName;
      setFilePreview(null);
      setConfirmFileRestore(false);
      await onRestored();
      await fetchSnapshots();
      setNotice(
        `Data aplikasi berhasil dipulihkan dari "${restoredName}" (${result.summary.students} siswa, ${result.summary.cashTransactions} kas, ${result.summary.monthlyDues} tagihan, ${result.summary.attendanceRecords} absensi).${
          result.preRestoreBackupId
            ? ' Cadangan otomatis sebelum pemulihan telah disimpan di riwayat server.'
            : ''
        }`
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Gagal memulihkan data dari file backup.'
      );
    } finally {
      setRestoringFile(false);
    }
  };

  const handleDownloadSnapshot = async (snap: BackupSnapshotMeta) => {
    setErrorMsg(null);
    setBusySnapshotId(snap.id);
    try {
      const payload = await classApi.downloadBackupSnapshot(snap.id);
      triggerTextDownload(
        JSON.stringify(payload, null, 2),
        snap.fileName || `${snap.id}.json`,
        'application/json'
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal mengunduh file snapshot.');
    } finally {
      setBusySnapshotId(null);
    }
  };

  const handleConfirmSnapshotRestore = async () => {
    if (!pendingRestoreSnap) return;
    setErrorMsg(null);
    setNotice(null);
    setRestoringSnap(true);
    try {
      const result = await classApi.restoreFromSnapshot(pendingRestoreSnap.id, {
        preserveCurrentAdminPassword: snapPreserveAdminPass,
        restoreUploads: snapRestoreUploads,
      });
      const restoredAtLabel = formatDateTimeId(pendingRestoreSnap.createdAt);
      setPendingRestoreSnap(null);
      await onRestored();
      await fetchSnapshots();
      setNotice(
        `Data berhasil dipulihkan ke snapshot ${restoredAtLabel} (${result.summary.students} siswa, ${result.summary.cashTransactions} kas, ${result.summary.monthlyDues} tagihan, ${result.summary.attendanceRecords} absensi).`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memulihkan data dari snapshot.');
    } finally {
      setRestoringSnap(false);
    }
  };

  const handleConfirmDeleteSnapshot = async () => {
    if (!pendingDeleteSnap) return;
    setErrorMsg(null);
    setDeletingSnap(true);
    try {
      await classApi.deleteBackupSnapshot(pendingDeleteSnap.id);
      setPendingDeleteSnap(null);
      await fetchSnapshots();
      setNotice('Snapshot cadangan berhasil dihapus dari server.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menghapus snapshot cadangan.');
    } finally {
      setDeletingSnap(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header Section */}
      <section className="rounded-xl border border-slate-200 bg-white p-6">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-xs text-slate-500">
              <span>{settings.className}</span>
              <span aria-hidden="true">·</span>
              <span>{settings.schoolName}</span>
              <span aria-hidden="true">·</span>
              <span>Tahun Ajaran {settings.academicYear}</span>
            </div>
            <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900">
              Backup & Restore Data Aplikasi
            </h1>
            <p className="max-w-2xl text-sm text-slate-600">
              Cadangkan seluruh data kelas, transaksi kas, tagihan bulanan, catatan absensi, akun
              siswa, dan lampiran sebelum melakukan perbaikan sistem agar data dapat dipulihkan
              kapan saja.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={handleCreateServerSnapshot}
              disabled={creatingSnapshot}
              className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-indigo-700 disabled:opacity-60 whitespace-nowrap shrink-0"
            >
              <DatabaseBackup className="h-4 w-4" />
              <span>{creatingSnapshot ? 'Menyimpan Snapshot...' : 'Buat Snapshot Server'}</span>
            </button>
          </div>
        </div>
      </section>

      {/* Feedback Banners */}
      {notice && (
        <div
          role="status"
          className="flex items-start justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900"
        >
          <div className="flex items-start gap-2.5">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
            <p className="font-medium">{notice}</p>
          </div>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="text-emerald-700 hover:text-emerald-950"
            aria-label="Tutup pemberitahuan"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {errorMsg && (
        <div
          role="alert"
          className="flex items-start justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-900"
        >
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
            <p className="font-medium">{errorMsg}</p>
          </div>
          <button
            type="button"
            onClick={() => setErrorMsg(null)}
            className="text-rose-700 hover:text-rose-950"
            aria-label="Tutup pesan kesalahan"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Current Live Data Summary Strip */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Data Siswa Aktif</p>
          <p className="mt-1.5 font-mono text-2xl font-bold text-slate-900 tabular-nums">
            {students.length}
          </p>
          <p className="mt-0.5 text-xs text-slate-500">Termasuk akun & profil</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Transaksi Kas Kelas</p>
          <p className="mt-1.5 font-mono text-2xl font-bold text-slate-900 tabular-nums">
            {cashTransactions.length}
          </p>
          <p className="mt-0.5 text-xs text-slate-500">Pemasukan & pengeluaran</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Tagihan Bulanan</p>
          <p className="mt-1.5 font-mono text-2xl font-bold text-slate-900 tabular-nums">
            {monthlyDues.length}
          </p>
          <p className="mt-0.5 text-xs text-slate-500">Status lunas & mingguan</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Catatan Absensi</p>
          <p className="mt-1.5 font-mono text-2xl font-bold text-slate-900 tabular-nums">
            {attendanceRecords.length}
          </p>
          <p className="mt-0.5 text-xs text-slate-500">Kehadiran & bukti izin</p>
        </div>
      </section>

      {/* Two-Column Backup & Restore Panels */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* Left: Export / Backup */}
        <div className="lg:col-span-6 rounded-xl border border-slate-200 bg-white p-6 flex flex-col justify-between">
          <div>
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-indigo-50 text-indigo-600">
                <HardDriveDownload className="h-5 w-5" />
              </div>
              <div>
                <h2 className="font-display text-base font-semibold text-slate-900">
                  Cadangkan Data ke Perangkat
                </h2>
                <p className="text-xs text-slate-500">
                  Simpan salinan data lengkap agar aman jika sistem diperbarui atau terhapus
                </p>
              </div>
            </div>

            <div className="mt-5 border-t border-slate-100 pt-4 space-y-2.5 text-xs text-slate-600">
              <p className="font-semibold text-slate-800">Isi paket backup lengkap (.json):</p>
              <ul className="space-y-1.5 list-disc pl-4">
                <li>Pengaturan kelas, nama wali kelas, bendahara, logo sekolah, dan ikon website</li>
                <li>Daftar seluruh siswa beserta status aktivasi akun dan kata sandi siswa</li>
                <li>Seluruh riwayat kas pemasukan/pengeluaran, tagihan bulanan, dan absensi</li>
                <li>File lampiran bukti izin/sakit dan foto yang tersimpan di server</li>
              </ul>
            </div>
          </div>

          <div className="mt-6 pt-4 border-t border-slate-100 flex flex-wrap gap-3">
            <button
              type="button"
              onClick={handleDownloadJsonBackup}
              disabled={downloadingJson}
              className="inline-flex items-center justify-center gap-2 rounded-lg bg-indigo-600 px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-indigo-700 disabled:opacity-60 whitespace-nowrap shrink-0"
            >
              <FileJson className="h-4 w-4" />
              <span>
                {downloadingJson ? 'Menyiapkan File...' : 'Unduh Backup Lengkap (.json)'}
              </span>
            </button>

            <button
              type="button"
              onClick={handleDownloadSqlBackup}
              disabled={downloadingSql}
              className="inline-flex items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-60 whitespace-nowrap shrink-0"
            >
              <FileCode2 className="h-4 w-4 text-slate-600" />
              <span>
                {downloadingSql ? 'Mengekspor SQL...' : 'Unduh Database SQL (.sql)'}
              </span>
            </button>
          </div>
        </div>

        {/* Right: Restore from File */}
        <div className="lg:col-span-6 rounded-xl border border-slate-200 bg-white p-6 flex flex-col justify-between">
          <div>
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-emerald-50 text-emerald-600">
                <RotateCcw className="h-5 w-5" />
              </div>
              <div>
                <h2 className="font-display text-base font-semibold text-slate-900">
                  Pulihkan Data dari File Backup
                </h2>
                <p className="text-xs text-slate-500">
                  Unggah file <span className="font-mono">.json</span> hasil backup untuk mengembalikan seluruh data
                </p>
              </div>
            </div>

            <input
              ref={fileInputRef}
              type="file"
              accept=".json,application/json"
              onChange={handleBackupFileSelected}
              className="hidden"
            />

            {!filePreview ? (
              <div className="mt-5 rounded-xl border border-dashed border-slate-300 bg-slate-50/70 p-6 text-center">
                <Upload className="mx-auto h-7 w-7 text-slate-400" />
                <p className="mt-2 text-sm font-medium text-slate-800">
                  Pilih file backup RuangKelas (.json)
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  Sebelum data diganti, sistem otomatis membuat snapshot cadangan di server sebagai pengaman.
                </p>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="mt-4 inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 whitespace-nowrap shrink-0"
                >
                  <Upload className="h-3.5 w-3.5" />
                  <span>Pilih File Backup</span>
                </button>
              </div>
            ) : (
              <div className="mt-4 space-y-4">
                <div className="border-t border-b border-slate-200 py-3 space-y-2 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-900 truncate">
                      {filePreview.fileName}
                    </span>
                    <span className="font-mono text-slate-500 tabular-nums shrink-0">
                      {formatBytes(filePreview.fileSizeBytes)}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-slate-600">
                    <span>{filePreview.className}</span>
                    <span aria-hidden="true">·</span>
                    <span>{filePreview.schoolName}</span>
                    <span aria-hidden="true">·</span>
                    <span>TA {filePreview.academicYear}</span>
                    {filePreview.exportedAt && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="tabular-nums">
                          Dibuat {formatDateTimeId(filePreview.exportedAt)}
                        </span>
                      </>
                    )}
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 pt-1 font-mono text-[11px] tabular-nums text-slate-700">
                    <div>{filePreview.summary.students} Siswa</div>
                    <div>{filePreview.summary.cashTransactions} Kas</div>
                    <div>{filePreview.summary.monthlyDues} Tagihan</div>
                    <div>{filePreview.summary.attendanceRecords} Absensi</div>
                    <div>{filePreview.summary.uploads} Lampiran</div>
                  </div>
                </div>

                <div className="space-y-2 text-xs text-slate-700">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={preserveAdminPass}
                      onChange={(e) => setPreserveAdminPass(e.target.checked)}
                      className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                    />
                    <span>Pertahankan kata sandi Admin yang sedang aktif saat ini</span>
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={restoreUploads}
                      onChange={(e) => setRestoreUploads(e.target.checked)}
                      className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                    />
                    <span>Pulihkan file lampiran bukti izin/sakit dan foto</span>
                  </label>
                  <label className="flex items-start gap-2 cursor-pointer pt-1 text-amber-800 font-medium">
                    <input
                      type="checkbox"
                      checked={confirmFileRestore}
                      onChange={(e) => setConfirmFileRestore(e.target.checked)}
                      className="mt-0.5 h-4 w-4 rounded border-amber-400 text-amber-600 focus:ring-amber-500"
                    />
                    <span>
                      Saya mengerti data kelas saat ini akan diganti dengan isi file backup ini.
                    </span>
                  </label>
                </div>
              </div>
            )}
          </div>

          {filePreview && (
            <div className="mt-5 pt-4 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => {
                  setFilePreview(null);
                  setConfirmFileRestore(false);
                }}
                disabled={restoringFile}
                className="rounded-lg border border-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
              >
                Batalkan File
              </button>
              <button
                type="button"
                onClick={handleRestoreFromFile}
                disabled={!confirmFileRestore || restoringFile}
                className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>{restoringFile ? 'Memulihkan Data...' : 'Pulihkan Data Sekarang'}</span>
              </button>
            </div>
          )}
        </div>
      </section>

      {/* Server Snapshot History */}
      <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-slate-200 px-6 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2.5">
            <History className="h-4 w-4 text-slate-600" />
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900">
                Riwayat Snapshot Cadangan di Server
              </h2>
              <p className="text-xs text-slate-500">
                Menyimpan hingga 12 titik pemulihan terakhir (termasuk cadangan otomatis sebelum restore)
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => void fetchSnapshots()}
            disabled={loadingSnapshots}
            className="inline-flex items-center gap-1.5 self-start sm:self-auto rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60 whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loadingSnapshots ? 'animate-spin' : ''}`} />
            <span>Muat Ulang</span>
          </button>
        </div>

        {loadingSnapshots ? (
          <div className="p-6 space-y-3 animate-pulse">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-10 rounded-lg bg-slate-100" />
            ))}
          </div>
        ) : snapshotError ? (
          <div className="p-6 text-center text-sm text-rose-700">{snapshotError}</div>
        ) : snapshots.length === 0 ? (
          <div className="p-8 text-center">
            <p className="text-sm font-medium text-slate-800">
              Belum ada snapshot cadangan di server
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Buat snapshot pertama Anda sebelum melakukan perubahan besar atau perbaikan aplikasi.
            </p>
            <button
              type="button"
              onClick={handleCreateServerSnapshot}
              disabled={creatingSnapshot}
              className="mt-4 inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 whitespace-nowrap shrink-0"
            >
              <DatabaseBackup className="h-3.5 w-3.5" />
              <span>Buat Snapshot Pertama</span>
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                <tr>
                  <th className="px-6 py-3 font-semibold">Waktu Cadangan</th>
                  <th className="px-4 py-3 font-semibold">Jenis & Kelas</th>
                  <th className="px-4 py-3 font-semibold">Ringkasan Data</th>
                  <th className="px-4 py-3 font-semibold text-right">Ukuran</th>
                  <th className="px-6 py-3 font-semibold text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {snapshots.map((snap) => {
                  const isBusy = busySnapshotId === snap.id;
                  return (
                    <tr key={snap.id} className="hover:bg-slate-50/70">
                      <td className="px-6 py-3 font-mono text-slate-900 tabular-nums whitespace-nowrap">
                        {formatDateTimeId(snap.createdAt)}
                      </td>
                      <td className="px-4 py-3 text-slate-700">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={`font-semibold ${
                              snap.reason === 'auto-pre-restore'
                                ? 'text-amber-700'
                                : 'text-indigo-700'
                            }`}
                          >
                            {snap.reason === 'auto-pre-restore' ? 'Otomatis Pra-Restore' : 'Manual'}
                          </span>
                          <span aria-hidden="true" className="text-slate-300">
                            ·
                          </span>
                          <span>{snap.className}</span>
                        </div>
                      </td>
                      <td className="px-4 py-3 font-mono text-slate-600 tabular-nums">
                        {snap.summary.students} siswa · {snap.summary.cashTransactions} kas ·{' '}
                        {snap.summary.monthlyDues} tagihan · {snap.summary.attendanceRecords}{' '}
                        absensi
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-slate-600 tabular-nums whitespace-nowrap">
                        {formatBytes(snap.sizeBytes)}
                      </td>
                      <td className="px-6 py-3 text-right">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => void handleDownloadSnapshot(snap)}
                            disabled={isBusy}
                            className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50 whitespace-nowrap shrink-0"
                            title="Unduh file JSON snapshot ini"
                          >
                            <Download className="h-3.5 w-3.5" />
                            <span>Unduh</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setSnapPreserveAdminPass(true);
                              setSnapRestoreUploads(true);
                              setPendingRestoreSnap(snap);
                            }}
                            disabled={isBusy}
                            className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 font-semibold text-emerald-700 hover:bg-emerald-100 disabled:opacity-50 whitespace-nowrap shrink-0"
                            title="Pulihkan data ke kondisi snapshot ini"
                          >
                            <RotateCcw className="h-3.5 w-3.5" />
                            <span>Pulihkan</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setPendingDeleteSnap(snap)}
                            disabled={isBusy}
                            className="inline-flex items-center gap-1 rounded-md border border-rose-200 bg-white px-2.5 py-1.5 font-semibold text-rose-600 hover:bg-rose-50 disabled:opacity-50 whitespace-nowrap shrink-0"
                            title="Hapus snapshot ini dari server"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            <span>Hapus</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Restore Snapshot Confirmation Modal */}
      {pendingRestoreSnap && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => !restoringSnap && setPendingRestoreSnap(null)}
        >
          <div
            className="w-full max-w-md rounded-xl border border-slate-200 bg-white overflow-hidden shadow-lg"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-emerald-600" />
                <h3 className="font-display text-base font-semibold text-slate-900">
                  Konfirmasi Pemulihan Snapshot
                </h3>
              </div>
              <button
                type="button"
                onClick={() => !restoringSnap && setPendingRestoreSnap(null)}
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-500 hover:bg-slate-100"
                aria-label="Tutup konfirmasi pemulihan"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="p-6 space-y-4 text-xs">
              <p className="text-slate-700 leading-relaxed">
                Seluruh data aplikasi saat ini akan diganti dengan kondisi snapshot tanggal{' '}
                <span className="font-mono font-semibold text-slate-900">
                  {formatDateTimeId(pendingRestoreSnap.createdAt)}
                </span>{' '}
                ({pendingRestoreSnap.summary.students} siswa,{' '}
                {pendingRestoreSnap.summary.cashTransactions} kas,{' '}
                {pendingRestoreSnap.summary.monthlyDues} tagihan,{' '}
                {pendingRestoreSnap.summary.attendanceRecords} absensi).
              </p>

              <div className="rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-amber-900">
                Sistem akan otomatis menyimpan snapshot data saat ini sebelum pemulihan dijalankan.
              </div>

              <div className="space-y-2 text-slate-700">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={snapPreserveAdminPass}
                    onChange={(e) => setSnapPreserveAdminPass(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-indigo-600"
                  />
                  <span>Pertahankan kata sandi Admin yang aktif saat ini</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={snapRestoreUploads}
                    onChange={(e) => setSnapRestoreUploads(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-indigo-600"
                  />
                  <span>Pulihkan file lampiran bukti & foto</span>
                </label>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setPendingRestoreSnap(null)}
                  disabled={restoringSnap}
                  className="rounded-lg border border-slate-200 px-4 py-2 font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                >
                  Batal
                </button>
                <button
                  type="button"
                  onClick={handleConfirmSnapshotRestore}
                  disabled={restoringSnap}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 font-semibold text-white hover:bg-emerald-700 disabled:opacity-60 whitespace-nowrap"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>{restoringSnap ? 'Memulihkan...' : 'Ya, Pulihkan Data'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Delete Snapshot Confirmation Modal */}
      {pendingDeleteSnap && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => !deletingSnap && setPendingDeleteSnap(null)}
        >
          <div
            className="w-full max-w-sm rounded-xl border border-slate-200 bg-white overflow-hidden shadow-lg"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
              <h3 className="font-display text-sm font-semibold text-slate-900">
                Hapus Snapshot Cadangan
              </h3>
              <button
                type="button"
                onClick={() => !deletingSnap && setPendingDeleteSnap(null)}
                className="flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 text-slate-500 hover:bg-slate-100"
                aria-label="Tutup konfirmasi hapus"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="p-5 space-y-4 text-xs">
              <p className="text-slate-700">
                Hapus permanen snapshot tanggal{' '}
                <span className="font-mono font-semibold text-slate-900">
                  {formatDateTimeId(pendingDeleteSnap.createdAt)}
                </span>{' '}
                dari penyimpanan server?
              </p>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setPendingDeleteSnap(null)}
                  disabled={deletingSnap}
                  className="rounded-lg border border-slate-200 px-3.5 py-2 font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Batal
                </button>
                <button
                  type="button"
                  onClick={handleConfirmDeleteSnapshot}
                  disabled={deletingSnap}
                  className="rounded-lg bg-rose-600 px-3.5 py-2 font-semibold text-white hover:bg-rose-700 disabled:opacity-60"
                >
                  {deletingSnap ? 'Menghapus...' : 'Hapus Snapshot'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
