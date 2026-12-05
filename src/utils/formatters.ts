export function formatRupiah(amount: number): string {
  const abs = Math.abs(Math.round(amount));
  const formatted = new Intl.NumberFormat('id-ID').format(abs);
  return amount < 0 ? `-Rp ${formatted}` : `Rp ${formatted}`;
}

const MONTH_NAMES_ID = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
];

const SHORT_MONTH_NAMES_ID = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'Mei',
  'Jun',
  'Jul',
  'Agu',
  'Sep',
  'Okt',
  'Nov',
  'Des',
];

const DAY_NAMES_SHORT_ID = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];
const DAY_NAMES_FULL_ID = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];

export function formatDateId(dateStr: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return dateStr;
  const [y, m, d] = dateStr.split('-').map(Number);
  return `${d} ${MONTH_NAMES_ID[m - 1]} ${y}`;
}

export function formatShortDateId(dateStr: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return dateStr;
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const dayName = DAY_NAMES_SHORT_ID[dt.getUTCDay()];
  return `${dayName}, ${d} ${SHORT_MONTH_NAMES_ID[m - 1]}`;
}

export function formatDayNameId(dateStr: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return '';
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return DAY_NAMES_FULL_ID[dt.getUTCDay()];
}

export function formatMonthId(monthStr: string): string {
  if (!/^\d{4}-\d{2}$/.test(monthStr)) return monthStr;
  const [y, m] = monthStr.split('-').map(Number);
  return `${MONTH_NAMES_ID[m - 1]} ${y}`;
}

export function formatShortMonthId(monthStr: string): string {
  if (!/^\d{4}-\d{2}$/.test(monthStr)) return monthStr;
  const [y, m] = monthStr.split('-').map(Number);
  return `${SHORT_MONTH_NAMES_ID[m - 1]} ${y}`;
}

export function formatTimestampId(isoStr?: string): string {
  if (!isoStr) return 'Belum pernah';
  const dt = new Date(isoStr);
  if (Number.isNaN(dt.getTime())) return isoStr;
  const day = dt.getDate();
  const mon = SHORT_MONTH_NAMES_ID[dt.getMonth()];
  const hh = String(dt.getHours()).padStart(2, '0');
  const mm = String(dt.getMinutes()).padStart(2, '0');
  return `${day} ${mon}, ${hh}:${mm}`;
}

export function getMondayOfWeek(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const day = dt.getUTCDay(); // 0=Sun, 1=Mon...
  const diff = day === 0 ? -6 : 1 - day;
  dt.setUTCDate(dt.getUTCDate() + diff);
  return dt.toISOString().slice(0, 10);
}

export function shiftDate(dateStr: string, deltaDays: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() + deltaDays);
  return dt.toISOString().slice(0, 10);
}

export function getWeekSchoolDays(mondayStr: string): Array<{
  date: string;
  dayShort: string;
  dayNum: number;
  monthShort: string;
}> {
  const days = [];
  for (let i = 0; i < 6; i++) {
    const date = shiftDate(mondayStr, i);
    const [, m, d] = date.split('-').map(Number);
    days.push({
      date,
      dayShort: DAY_NAMES_SHORT_ID[i + 1],
      dayNum: d,
      monthShort: SHORT_MONTH_NAMES_ID[m - 1],
    });
  }
  return days;
}

export function getMonthWeeks(monthStr: string): Array<{
  weekNumber: number;
  label: string;
  dateRange: string;
}> {
  if (!/^\d{4}-\d{2}$/.test(monthStr)) return [];
  const [y, m] = monthStr.split('-').map(Number);
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const monShort = SHORT_MONTH_NAMES_ID[m - 1] || '';
  const weeks: Array<{ weekNumber: number; label: string; dateRange: string }> = [];

  let startDay = 1;
  let weekNumber = 1;
  while (startDay <= daysInMonth) {
    const endDay = Math.min(startDay + 6, daysInMonth);
    weeks.push({
      weekNumber,
      label: `Minggu ${weekNumber}`,
      dateRange: startDay === endDay ? `${startDay} ${monShort}` : `${startDay}–${endDay} ${monShort}`,
    });
    startDay += 7;
    weekNumber += 1;
  }
  return weeks;
}

export function getResolvedPaidWeeks(
  due: { status: string; paidWeeks?: number[] } | undefined,
  weekCount: number
): number[] {
  if (!due || weekCount <= 0) return [];
  if (Array.isArray(due.paidWeeks)) {
    return Array.from(
      new Set(due.paidWeeks.filter((w) => Number.isInteger(w) && w >= 1 && w <= weekCount))
    ).sort((a, b) => a - b);
  }
  if (due.status === 'lunas') {
    return Array.from({ length: weekCount }, (_, idx) => idx + 1);
  }
  return [];
}


let cachedAppBasePath: string | null = null;
let cachedApiOrigin: string | null = null;
let phpQueryFallbackActive = false;

export function setPhpQueryFallbackActive(active: boolean): void {
  phpQueryFallbackActive = active;
}

export function isPhpQueryFallbackActive(): boolean {
  return phpQueryFallbackActive;
}

function getConfiguredApiBase(): string {
  if (cachedApiOrigin !== null) return cachedApiOrigin;
  let configured = '';
  try {
    const envBase = (import.meta as { env?: Record<string, string | undefined> }).env?.VITE_API_BASE;
    if (typeof envBase === 'string' && envBase.trim()) {
      configured = envBase.trim();
    }
  } catch {
    // Ignore import.meta.env access issue
  }
  if (!configured && typeof document !== 'undefined') {
    const metaApi = document
      .querySelector('meta[name="api-base"]')
      ?.getAttribute('content')
      ?.trim();
    if (metaApi) configured = metaApi;
  }
  cachedApiOrigin = configured.replace(/\/+$/, '');
  return cachedApiOrigin;
}

export function getAppBasePath(): string {
  if (typeof window === 'undefined') return '';
  if (cachedAppBasePath !== null) return cachedAppBasePath;

  const metaBase = document
    .querySelector('meta[name="app-base"]')
    ?.getAttribute('content')
    ?.trim();
  if (metaBase !== undefined && metaBase !== '') {
    cachedAppBasePath = metaBase === '/' ? '' : metaBase.replace(/\/+$/, '');
    return cachedAppBasePath;
  }

  const pathName = window.location.pathname || '/';
  const distPathMatch = /^(.*)\/(?:dist|public_build)(?:\/(?:index\.(?:html|php))?)?$/i.exec(pathName);
  if (distPathMatch) {
    cachedAppBasePath = distPathMatch[1].replace(/\/+$/, '');
    return cachedAppBasePath;
  }

  const scripts = Array.from(document.querySelectorAll('script[src]')) as HTMLScriptElement[];
  for (const script of scripts) {
    try {
      const parsed = new URL(script.src, window.location.href);
      const assetMatch = /^(.*)\/assets\/[^/]+$/i.exec(parsed.pathname);
      if (assetMatch) {
        cachedAppBasePath = assetMatch[1]
          .replace(/\/(?:dist|public_build)$/i, '')
          .replace(/\/+$/, '');
        return cachedAppBasePath;
      }
      const devMatch = /^(.*)\/src\/main\.[tj]sx?$/i.exec(parsed.pathname);
      if (devMatch) {
        cachedAppBasePath = devMatch[1].replace(/\/+$/, '');
        return cachedAppBasePath;
      }
    } catch {
      // Ignore malformed script src
    }
  }

  const links = Array.from(
    document.querySelectorAll('link[rel="stylesheet"][href]')
  ) as HTMLLinkElement[];
  for (const link of links) {
    try {
      const parsed = new URL(link.href, window.location.href);
      const assetMatch = /^(.*)\/assets\/[^/]+$/i.exec(parsed.pathname);
      if (assetMatch) {
        cachedAppBasePath = assetMatch[1]
          .replace(/\/(?:dist|public_build)$/i, '')
          .replace(/\/+$/, '');
        return cachedAppBasePath;
      }
    } catch {
      // Ignore malformed link href
    }
  }

  if (/\/index\.(html|php)$/i.test(pathName)) {
    cachedAppBasePath = pathName.replace(/\/index\.(html|php)$/i, '').replace(/\/+$/, '');
    return cachedAppBasePath;
  }

  cachedAppBasePath = '';
  return cachedAppBasePath;
}

export function resolveAppUrl(url?: string): string {
  if (!url) return '';
  if (/^(https?:\/\/|data:|blob:)/i.test(url)) {
    return url;
  }

  const apiOrigin = getConfiguredApiBase();
  if (apiOrigin && url.startsWith('/api/')) {
    return `${apiOrigin}${url}`;
  }

  const basePath = getAppBasePath();

  if (url.startsWith('/api/')) {
    if (phpQueryFallbackActive && !url.startsWith('/api/index.php')) {
      return `${basePath}/api/index.php?route=${encodeURIComponent(url.slice(4))}`;
    }
    if (!basePath) return url;
    if (url.startsWith(`${basePath}/`)) return url;
    return `${basePath}${url}`;
  }

  if (url.startsWith('/src/assets/')) {
    if (!basePath) return url;
    if (url.startsWith(`${basePath}/`)) return url;
    return `${basePath}${url}`;
  }

  return url;
}

export function isDisplayableProofUrl(url?: string): boolean {
  if (!url) return false;
  return (
    url.startsWith('/api/uploads/') ||
    url.startsWith('/src/assets/images/') ||
    url.startsWith('/assets/images/') ||
    url.startsWith('data:image/') ||
    /^https?:\/\//i.test(url)
  );
}

export function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Gagal membaca file.'));
      }
    };
    reader.onerror = () => reject(new Error('Gagal membaca file.'));
    reader.readAsDataURL(file);
  });
}

export async function compressImageForUpload(
  file: File,
  options: { maxDimension?: number; quality?: number } = {}
): Promise<{ dataBase64: string; mimeType: string; fileName: string }> {
  const { maxDimension = 1280, quality = 0.82 } = options;
  const compressibleTypes = ['image/jpeg', 'image/png', 'image/webp'];

  if (!compressibleTypes.includes(file.type) || typeof document === 'undefined') {
    const dataBase64 = await readFileAsBase64(file);
    return { dataBase64, mimeType: file.type, fileName: file.name };
  }

  let bitmap: ImageBitmap | null = null;
  let objectUrl: string | null = null;

  try {
    let srcWidth = 0;
    let srcHeight = 0;
    let drawSource: CanvasImageSource;

    if (typeof createImageBitmap === 'function') {
      bitmap = await createImageBitmap(file);
      srcWidth = bitmap.width;
      srcHeight = bitmap.height;
      drawSource = bitmap;
    } else {
      objectUrl = URL.createObjectURL(file);
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('Gagal memuat gambar.'));
        el.src = objectUrl!;
      });
      srcWidth = img.naturalWidth || img.width;
      srcHeight = img.naturalHeight || img.height;
      drawSource = img;
    }

    if (srcWidth <= 0 || srcHeight <= 0) {
      const dataBase64 = await readFileAsBase64(file);
      return { dataBase64, mimeType: file.type, fileName: file.name };
    }

    const largestSide = Math.max(srcWidth, srcHeight);
    if (largestSide <= maxDimension && file.size <= 160 * 1024) {
      const dataBase64 = await readFileAsBase64(file);
      return { dataBase64, mimeType: file.type, fileName: file.name };
    }

    const scale = largestSide > maxDimension ? maxDimension / largestSide : 1;
    const targetWidth = Math.max(1, Math.round(srcWidth * scale));
    const targetHeight = Math.max(1, Math.round(srcHeight * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetWidth;
    canvas.height = targetHeight;

    try {
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        const dataBase64 = await readFileAsBase64(file);
        return { dataBase64, mimeType: file.type, fileName: file.name };
      }

      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(drawSource, 0, 0, targetWidth, targetHeight);

      // Prefer WebP (supports alpha & higher compression); fallback to JPEG
      let targetMime = 'image/webp';
      let compressedDataUrl = canvas.toDataURL('image/webp', quality);
      if (!compressedDataUrl.startsWith('data:image/webp')) {
        targetMime = 'image/jpeg';
        compressedDataUrl = canvas.toDataURL('image/jpeg', quality);
      }

      const originalBase64 = await readFileAsBase64(file);
      // Keep original if already within maxDimension and smaller than re-encoded output
      if (scale === 1 && originalBase64.length <= compressedDataUrl.length) {
        return { dataBase64: originalBase64, mimeType: file.type, fileName: file.name };
      }

      const ext = targetMime === 'image/webp' ? 'webp' : 'jpg';
      const baseName = file.name.replace(/\.[^.]+$/, '') || 'image';
      return {
        dataBase64: compressedDataUrl,
        mimeType: targetMime,
        fileName: `${baseName}.${ext}`,
      };
    } finally {
      // Immediately release canvas backing-store RAM
      canvas.width = 0;
      canvas.height = 0;
    }
  } catch {
    const dataBase64 = await readFileAsBase64(file);
    return { dataBase64, mimeType: file.type, fileName: file.name };
  } finally {
    if (bitmap && typeof bitmap.close === 'function') {
      bitmap.close();
    }
    if (objectUrl) {
      URL.revokeObjectURL(objectUrl);
    }
  }
}
