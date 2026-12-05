import { useRef, useState } from 'react';
import { Camera, FileText, X } from 'lucide-react';
import { classApi } from '../api/client';
import {
  deriveStudentMonthPaymentFromCash,
  isStudentDuesCashTransaction,
} from '../shared/duesCalculator';
import type {
  AttendanceRecord,
  CashTransaction,
  MonthlyDueRecord,
  Student,
} from '../shared/types';
import {
  compressImageForUpload,
  formatDateId,
  formatMonthId,
  formatRupiah,
  getMonthWeeks,
} from '../utils/formatters';
import { AvatarCircle } from './AvatarField';

interface StudentDetailModalProps {
  isAdmin?: boolean;
  student: Student | null;
  attendanceRecords: AttendanceRecord[];
  monthlyDues: MonthlyDueRecord[];
  cashTransactions: CashTransaction[];
  monthlyDueAmount: number;
  onClose: () => void;
  onInspectProof: (record: AttendanceRecord) => void;
  onStudentUpdated?: (student: Student) => void;
}

const STATUS_TEXT: Record<string, { label: string; cls: string }> = {
  hadir: { label: 'Hadir', cls: 'text-emerald-700' },
  sakit: { label: 'Sakit', cls: 'text-sky-700' },
  izin: { label: 'Izin', cls: 'text-amber-700' },
  alpha: { label: 'Alpha', cls: 'text-red-700' },
};

export function StudentDetailModal({
  isAdmin = true,
  student,
  attendanceRecords,
  monthlyDues,
  cashTransactions,
  monthlyDueAmount,
  onClose,
  onInspectProof,
  onStudentUpdated,
}: StudentDetailModalProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [avatarMsg, setAvatarMsg] = useState<string | null>(null);

  if (!student) return null;

  const studentAtt = attendanceRecords
    .filter((r) => r.studentId === student.id)
    .sort((a, b) => b.date.localeCompare(a.date));

  const hadirCount = studentAtt.filter((r) => r.status === 'hadir').length;
  const sakitCount = studentAtt.filter((r) => r.status === 'sakit').length;
  const izinCount = studentAtt.filter((r) => r.status === 'izin').length;
  const alphaCount = studentAtt.filter((r) => r.status === 'alpha').length;
  const rate = studentAtt.length > 0 ? Math.round((hadirCount / studentAtt.length) * 1000) / 10 : 100;

  const absences = studentAtt.filter((r) => r.status !== 'hadir');

  const monthSet = new Set<string>(monthlyDues.map((d) => d.month));
  for (const tx of cashTransactions) {
    if (isStudentDuesCashTransaction(tx)) {
      monthSet.add(tx.dueMonth || tx.date.slice(0, 7));
    }
  }
  const dues = Array.from(monthSet)
    .sort((a, b) => b.localeCompare(a))
    .map((m) => {
      const derived = deriveStudentMonthPaymentFromCash({
        studentId: student.id,
        month: m,
        monthlyDueAmount,
        transactions: cashTransactions,
      });
      return {
        month: m,
        amount: monthlyDueAmount,
        ...derived,
      };
    });

  const handleQuickAvatarUpload = async (file?: File) => {
    if (!file) return;
    setAvatarMsg(null);
    const allowed = ['image/jpeg', 'image/png', 'image/webp'];
    if (!allowed.includes(file.type)) {
      setAvatarMsg('Format foto harus JPG, PNG, atau WebP.');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setAvatarMsg('Ukuran foto maksimal 5 MB.');
      return;
    }

    setUploadingAvatar(true);
    try {
      const prepared = await compressImageForUpload(file, {
        maxDimension: 384,
        quality: 0.82,
      });
      const uploaded = await classApi.uploadProof({
        fileName: prepared.fileName,
        mimeType: prepared.mimeType,
        dataBase64: prepared.dataBase64,
      });
      const updated = await classApi.updateStudent(student.id, {
        name: student.name,
        absenNo: student.absenNo,
        nis: student.nis,
        gender: student.gender,
        phone: student.phone,
        parentPhone: student.parentPhone,
        role: student.role,
        avatarUrl: uploaded.url,
      });
      onStudentUpdated?.(updated);
      setAvatarMsg('Foto profil siswa berhasil diperbarui.');
    } catch (err) {
      setAvatarMsg(err instanceof Error ? err.message : 'Gagal memperbarui foto profil.');
    } finally {
      setUploadingAvatar(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="student-detail-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl max-h-[88vh] flex flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-lg"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-6 py-5 bg-slate-50/60">
          <div className="flex items-center gap-4 min-w-0">
            <AvatarCircle name={student.name} src={student.avatarUrl} size="xl" />
            <div className="min-w-0">
              <h3
                id="student-detail-title"
                className="font-display text-lg font-semibold text-slate-900 truncate"
              >
                {student.name}
              </h3>
              <p className="mt-0.5 text-xs text-slate-500 tabular-nums">
                Absen {String(student.absenNo).padStart(2, '0')}
                <span className="mx-1.5" aria-hidden="true">·</span>
                NIS {student.nis}
                <span className="mx-1.5" aria-hidden="true">·</span>
                {student.gender === 'L' ? 'Laki-laki' : 'Perempuan'}
                {student.role ? ` · ${student.role}` : ''}
              </p>
              {isAdmin && (
                <div className="mt-2.5 flex items-center gap-2">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={(e) => handleQuickAvatarUpload(e.target.files?.[0])}
                    className="sr-only"
                  />
                  <button
                    type="button"
                    disabled={uploadingAvatar}
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60 whitespace-nowrap"
                  >
                    <Camera className="h-3.5 w-3.5 text-slate-500" />
                    {uploadingAvatar ? 'Mengunggah...' : 'Ganti Foto Profil'}
                  </button>
                </div>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900"
            aria-label="Tutup profil siswa"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="overflow-y-auto p-6 space-y-6">
          {avatarMsg && (
            <div className="rounded-lg border border-blue-200 bg-blue-50 px-3.5 py-2 text-xs font-medium text-blue-900">
              {avatarMsg}
            </div>
          )}

          {/* Summary metrics */}
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-4 border-b border-slate-200 pb-5">
            <div>
              <p className="text-xs text-slate-500">Persentase Hadir</p>
              <p className="mt-1 font-mono text-xl font-semibold text-slate-900 tabular-nums">
                {rate}%
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Hadir</p>
              <p className="mt-1 font-mono text-xl font-semibold text-emerald-700 tabular-nums">
                {hadirCount}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Sakit</p>
              <p className="mt-1 font-mono text-xl font-semibold text-sky-700 tabular-nums">
                {sakitCount}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Izin</p>
              <p className="mt-1 font-mono text-xl font-semibold text-amber-700 tabular-nums">
                {izinCount}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Alpha</p>
              <p className="mt-1 font-mono text-xl font-semibold text-red-700 tabular-nums">
                {alphaCount}
              </p>
            </div>
          </div>

          {/* Monthly Dues History */}
          <div>
            <h4 className="font-display text-sm font-semibold text-slate-900 mb-3">
              Status Tagihan Kas Bulanan
            </h4>
            <div className="overflow-x-auto rounded-lg border border-slate-200">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                  <tr>
                    <th className="px-4 py-2.5">Bulan</th>
                    <th className="px-4 py-2.5 text-right">Nominal</th>
                    <th className="px-4 py-2.5">Status</th>
                    <th className="px-4 py-2.5">Tanggal Bayar</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {dues.map((d) => {
                    const wc = getMonthWeeks(d.month).length || 4;
                    return (
                      <tr key={d.month}>
                        <td className="px-4 py-2.5 font-medium text-slate-800">
                          {formatMonthId(d.month)}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-700">
                          {formatRupiah(d.paidAmount)} / {formatRupiah(d.amount)}
                        </td>
                        <td className="px-4 py-2.5">
                          <span
                            className={`text-xs font-semibold ${
                              d.status === 'lunas' ? 'text-emerald-700' : 'text-red-700'
                            }`}
                          >
                            {d.status === 'lunas' ? 'Sudah Membayar' : 'Belum Membayar'}
                          </span>
                          <span className="ml-1.5 text-[11px] text-slate-500 tabular-nums">
                            ({d.paidWeeks.length}/{wc} mgg)
                          </span>
                        </td>
                        <td className="px-4 py-2.5 text-xs text-slate-500 tabular-nums">
                          {d.paidAt ? formatDateId(d.paidAt) : '—'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Absence History & Proof Documents */}
          <div>
            <h4 className="font-display text-sm font-semibold text-slate-900 mb-3">
              Riwayat Ketidakhadiran & Bukti Pendukung ({absences.length})
            </h4>
            {absences.length === 0 ? (
              <div className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-6 text-center text-sm text-slate-500">
                Siswa ini memiliki catatan kehadiran penuh tanpa ketidakhadiran.
              </div>
            ) : (
              <div className="divide-y divide-slate-200 rounded-lg border border-slate-200">
                {absences.map((rec) => {
                  const st = STATUS_TEXT[rec.status] || STATUS_TEXT.alpha;
                  return (
                    <div
                      key={rec.id}
                      className="flex items-center justify-between gap-4 px-4 py-3"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-slate-900">
                          <span className="tabular-nums">{formatDateId(rec.date)}</span>
                          <span className="mx-1.5 text-slate-400" aria-hidden="true">·</span>
                          <span className={st.cls}>{st.label}</span>
                        </p>
                        <p className="mt-0.5 text-xs text-slate-600 truncate">
                          {rec.reason || 'Tidak ada keterangan tambahan'}
                        </p>
                      </div>
                      {rec.proofUrl ? (
                        <button
                          type="button"
                          onClick={() => onInspectProof(rec)}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-blue-700 transition-colors hover:bg-blue-50 whitespace-nowrap shrink-0"
                        >
                          <FileText className="h-3.5 w-3.5" />
                          Lihat Bukti
                        </button>
                      ) : (
                        <span className="text-xs text-slate-400 whitespace-nowrap shrink-0">
                          Tanpa lampiran
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
