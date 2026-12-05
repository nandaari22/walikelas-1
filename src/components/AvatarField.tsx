import { useEffect, useRef, useState } from 'react';
import { Camera, Trash2 } from 'lucide-react';
import { classApi } from '../api/client';
import { compressImageForUpload, isDisplayableProofUrl, resolveAppUrl } from '../utils/formatters';

interface AvatarCircleProps {
  name: string;
  src?: string;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  darkSurface?: boolean;
}

const SIZE_CLASSES: Record<NonNullable<AvatarCircleProps['size']>, string> = {
  sm: 'h-8 w-8 text-xs',
  md: 'h-10 w-10 text-xs',
  lg: 'h-12 w-12 text-sm',
  xl: 'h-16 w-16 text-base',
};

const SIZE_PIXELS: Record<NonNullable<AvatarCircleProps['size']>, number> = {
  sm: 32,
  md: 40,
  lg: 48,
  xl: 64,
};

const MONOGRAM_TONES = [
  'bg-sky-100 text-sky-800 border-sky-200',
  'bg-emerald-100 text-emerald-800 border-emerald-200',
  'bg-amber-100 text-amber-900 border-amber-200',
  'bg-rose-100 text-rose-800 border-rose-200',
  'bg-violet-100 text-violet-800 border-violet-200',
  'bg-cyan-100 text-cyan-800 border-cyan-200',
  'bg-fuchsia-100 text-fuchsia-800 border-fuchsia-200',
  'bg-indigo-100 text-indigo-800 border-indigo-200',
];

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function getToneClass(name: string, darkSurface?: boolean): string {
  if (darkSurface) {
    return 'bg-indigo-600 text-white border-white/20';
  }
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = (hash * 31 + name.charCodeAt(i)) | 0;
  }
  return MONOGRAM_TONES[Math.abs(hash) % MONOGRAM_TONES.length];
}

export function AvatarCircle({
  name,
  src,
  size = 'md',
  darkSurface = false,
}: AvatarCircleProps) {
  const [imgFailed, setImgFailed] = useState(false);
  useEffect(() => {
    setImgFailed(false);
  }, [src]);
  const validSrc = isDisplayableProofUrl(src) && !imgFailed ? resolveAppUrl(src) : undefined;
  const sizeCls = SIZE_CLASSES[size];
  const px = SIZE_PIXELS[size];

  if (validSrc) {
    return (
      <img
        src={validSrc}
        alt={`Foto profil ${name}`}
        width={px}
        height={px}
        loading="lazy"
        decoding="async"
        referrerPolicy="no-referrer"
        onError={() => setImgFailed(true)}
        className={`${sizeCls} shrink-0 rounded-full object-cover border ${
          darkSurface ? 'border-slate-700' : 'border-slate-200'
        } bg-white`}
      />
    );
  }

  return (
    <div
      className={`${sizeCls} shrink-0 rounded-full border flex items-center justify-center font-display font-semibold tracking-tight ${getToneClass(
        name,
        darkSurface
      )}`}
      aria-label={`Inisial ${name}`}
    >
      {getInitials(name)}
    </div>
  );
}

interface AvatarPickerProps {
  name: string;
  value?: string;
  onChange: (nextUrl: string) => void;
  label?: string;
}

export function AvatarPicker({
  name,
  value,
  onChange,
  label = 'Foto Profil',
}: AvatarPickerProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleFile = async (file?: File) => {
    if (!file) return;
    setError(null);
    const allowed = ['image/jpeg', 'image/png', 'image/webp'];
    if (!allowed.includes(file.type)) {
      setError('Gunakan format gambar JPG, PNG, atau WebP.');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setError('Ukuran foto maksimal 5 MB.');
      return;
    }

    setUploading(true);
    try {
      const prepared = await compressImageForUpload(file, {
        maxDimension: 384,
        quality: 0.82,
      });
      const res = await classApi.uploadProof({
        fileName: prepared.fileName,
        mimeType: prepared.mimeType,
        dataBase64: prepared.dataBase64,
      });
      onChange(res.url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mengunggah foto.');
    } finally {
      setUploading(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  return (
    <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <AvatarCircle name={name || 'Profil'} src={value} size="xl" />
          <div>
            <p className="text-xs font-semibold text-slate-900">{label}</p>
            <p className="mt-0.5 text-[11px] text-slate-500">
              Format JPG, PNG, atau WebP · Maks. 5 MB
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <input
            ref={inputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            onChange={(e) => handleFile(e.target.files?.[0])}
            className="sr-only"
          />
          <button
            type="button"
            disabled={uploading}
            onClick={() => inputRef.current?.click()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-60 whitespace-nowrap"
          >
            <Camera className="h-3.5 w-3.5 text-slate-500" />
            {uploading ? 'Mengunggah...' : value ? 'Ganti Foto' : 'Unggah Foto'}
          </button>
          {value && (
            <button
              type="button"
              onClick={() => onChange('')}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-red-600 hover:bg-red-50 whitespace-nowrap"
              title="Hapus foto profil"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Hapus
            </button>
          )}
        </div>
      </div>

      {error && (
        <p className="mt-2 text-xs font-medium text-red-700">{error}</p>
      )}
    </div>
  );
}
