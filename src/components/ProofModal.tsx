import { useState } from 'react';
import { Download, FileText, X } from 'lucide-react';
import type { AttendanceRecord, Student } from '../shared/types';
import { formatDateId, isDisplayableProofUrl, resolveAppUrl } from '../utils/formatters';

interface ProofModalProps {
  record: AttendanceRecord | null;
  student?: Student;
  onClose: () => void;
}

const STATUS_LABELS: Record<string, string> = {
  sakit: 'Sakit',
  izin: 'Izin',
  alpha: 'Alpha',
  hadir: 'Hadir',
};

const STATUS_COLOR_CLASSES: Record<string, string> = {
  sakit: 'text-sky-700',
  izin: 'text-amber-700',
  alpha: 'text-red-700',
  hadir: 'text-emerald-700',
};

export function ProofModal({ record, student, onClose }: ProofModalProps) {
  const [imgError, setImgError] = useState(false);

  if (!record) return null;

  const hasValidUrl = isDisplayableProofUrl(record.proofUrl);
  const resolvedProofUrl = resolveAppUrl(record.proofUrl);
  const isPdf =
    record.proofMimeType === 'application/pdf' ||
    record.proofUrl?.toLowerCase().endsWith('.pdf');

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="proof-modal-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl overflow-hidden rounded-xl border border-slate-200 bg-white"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-6 py-4">
          <div className="min-w-0">
            <h3
              id="proof-modal-title"
              className="font-display text-lg font-semibold text-slate-900 truncate"
            >
              Bukti Keterangan Ketidakhadiran
            </h3>
            <p className="mt-1 text-sm text-slate-600">
              <span>{student?.name || 'Siswa'}</span>
              <span className="mx-1.5 text-slate-400" aria-hidden="true">·</span>
              <span className="tabular-nums">{formatDateId(record.date)}</span>
              <span className="mx-1.5 text-slate-400" aria-hidden="true">·</span>
              <span className={`font-medium ${STATUS_COLOR_CLASSES[record.status] || 'text-slate-700'}`}>
                {STATUS_LABELS[record.status] || record.status}
              </span>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-200 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-blue-600"
            aria-label="Tutup jendela bukti"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-6 space-y-4">
          {record.reason && (
            <div className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-700">
              <span className="font-medium text-slate-900">Keterangan: </span>
              {record.reason}
            </div>
          )}

          <div className="overflow-hidden rounded-lg border border-slate-200 bg-slate-100">
            {hasValidUrl && !isPdf && !imgError ? (
              <img
                src={resolvedProofUrl}
                alt={`Bukti ${STATUS_LABELS[record.status] || ''} ${student?.name || ''}`}
                decoding="async"
                referrerPolicy="no-referrer"
                onError={() => setImgError(true)}
                className="max-h-[440px] w-full object-contain bg-slate-900/5"
              />
            ) : hasValidUrl && isPdf ? (
              <iframe
                src={resolvedProofUrl}
                title={record.proofFileName || 'Dokumen Surat Keterangan PDF'}
                className="h-[440px] w-full bg-white"
              />
            ) : (
              <div className="flex h-64 flex-col items-center justify-center gap-2 px-6 text-center text-slate-500">
                <FileText className="h-10 w-10 text-slate-400" />
                <p className="text-sm font-medium text-slate-700">
                  {record.proofFileName || 'Lampiran dokumen pendukung'}
                </p>
                <p className="text-xs text-slate-500">
                  Pratinjau gambar tidak tersedia, silakan unduh dokumen untuk memeriksa isinya.
                </p>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <span className="text-xs text-slate-500 truncate max-w-sm">
              Berkas: {record.proofFileName || 'dokumen_pendukung'}
            </span>
            <div className="flex items-center gap-2 shrink-0">
              {hasValidUrl && (
                <a
                  href={resolvedProofUrl}
                  download={record.proofFileName || 'bukti-ketidakhadiran'}
                  className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0"
                >
                  <Download className="h-3.5 w-3.5" />
                  Unduh Berkas
                </a>
              )}
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-slate-800 whitespace-nowrap shrink-0"
              >
                Tutup
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
