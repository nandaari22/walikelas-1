<?php

declare(strict_types=1);

/**
 * Helper & Utilitas Pure PHP Frontend — RuangKelas
 */

function rkEsc($value): string
{
    return htmlspecialchars((string) ($value ?? ''), ENT_QUOTES, 'UTF-8');
}

function rkFormatRupiah($amount): string
{
    $num = (int) round((float) $amount);
    $abs = abs($num);
    $formatted = number_format($abs, 0, ',', '.');
    return $num < 0 ? "-Rp {$formatted}" : "Rp {$formatted}";
}

function rkMonthNamesId(): array
{
    return [
        'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
        'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember',
    ];
}

function rkShortMonthNamesId(): array
{
    return ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
}

function rkDayNamesShortId(): array
{
    return ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];
}

function rkFormatDateId(string $dateStr): string
{
    if (preg_match('/^\d{4}-\d{2}-\d{2}$/', $dateStr) !== 1) {
        return $dateStr;
    }
    $parts = array_map('intval', explode('-', $dateStr));
    $months = rkMonthNamesId();
    $mName = $months[$parts[1] - 1] ?? (string) $parts[1];
    return "{$parts[2]} {$mName} {$parts[0]}";
}

function rkFormatShortDateId(string $dateStr): string
{
    if (preg_match('/^\d{4}-\d{2}-\d{2}$/', $dateStr) !== 1) {
        return $dateStr;
    }
    $ts = gmmktime(0, 0, 0, (int) substr($dateStr, 5, 2), (int) substr($dateStr, 8, 2), (int) substr($dateStr, 0, 4));
    $dayIdx = (int) gmdate('w', $ts);
    $days = rkDayNamesShortId();
    $months = rkShortMonthNamesId();
    $m = (int) substr($dateStr, 5, 2);
    $d = (int) substr($dateStr, 8, 2);
    return ($days[$dayIdx] ?? '') . ", {$d} " . ($months[$m - 1] ?? '');
}

function rkFormatMonthId(string $monthStr): string
{
    if (preg_match('/^\d{4}-\d{2}$/', $monthStr) !== 1) {
        return $monthStr;
    }
    $parts = array_map('intval', explode('-', $monthStr));
    $months = rkMonthNamesId();
    return ($months[$parts[1] - 1] ?? (string) $parts[1]) . ' ' . $parts[0];
}

function rkFormatShortMonthId(string $monthStr): string
{
    if (preg_match('/^\d{4}-\d{2}$/', $monthStr) !== 1) {
        return $monthStr;
    }
    $parts = array_map('intval', explode('-', $monthStr));
    $months = rkShortMonthNamesId();
    return ($months[$parts[1] - 1] ?? (string) $parts[1]) . ' ' . $parts[0];
}

function rkShiftDate(string $dateStr, int $deltaDays): string
{
    $ts = strtotime($dateStr . ' UTC');
    if ($ts === false) {
        return $dateStr;
    }
    return gmdate('Y-m-d', $ts + ($deltaDays * 86400));
}

function rkGetMondayOfWeek(string $dateStr): string
{
    $ts = strtotime($dateStr . ' UTC');
    if ($ts === false) {
        return $dateStr;
    }
    $day = (int) gmdate('w', $ts); // 0=Sun, 1=Mon
    $diff = $day === 0 ? -6 : 1 - $day;
    return gmdate('Y-m-d', $ts + ($diff * 86400));
}

function rkGetWeekSchoolDays(string $mondayStr): array
{
    $shortDays = rkDayNamesShortId();
    $shortMonths = rkShortMonthNamesId();
    $days = [];
    for ($i = 0; $i < 6; $i++) {
        $d = rkShiftDate($mondayStr, $i);
        $m = (int) substr($d, 5, 2);
        $dayNum = (int) substr($d, 8, 2);
        $days[] = [
            'date' => $d,
            'dayShort' => $shortDays[$i + 1] ?? '',
            'dayNum' => $dayNum,
            'monthShort' => $shortMonths[$m - 1] ?? '',
        ];
    }
    return $days;
}

function rkGetBasePath(): string
{
    static $cached = null;
    if ($cached !== null) {
        return $cached;
    }

    $docRootRaw = isset($_SERVER['DOCUMENT_ROOT']) ? (string) $_SERVER['DOCUMENT_ROOT'] : '';
    $docRoot = $docRootRaw !== '' ? @realpath($docRootRaw) : false;
    $appDir = @realpath(dirname(__DIR__));

    if ($docRoot !== false && $appDir !== false) {
        $docNorm = rtrim(str_replace('\\', '/', $docRoot), '/');
        $appNorm = rtrim(str_replace('\\', '/', $appDir), '/');
        if ($appNorm === $docNorm) {
            $cached = '';
            return $cached;
        }
        if (strpos($appNorm, $docNorm . '/') === 0) {
            $cached = substr($appNorm, strlen($docNorm));
            return $cached;
        }
    }

    $scriptName = str_replace('\\', '/', (string) ($_SERVER['SCRIPT_NAME'] ?? '/index.php'));
    $dir = dirname($scriptName);
    $cached = ($dir === '/' || $dir === '.' || $dir === '\\') ? '' : rtrim($dir, '/');
    return $cached;
}

function rkResolveUrl(?string $url): string
{
    if (!is_string($url) || trim($url) === '') {
        return '';
    }
    $trimmed = trim($url);
    if (preg_match('#^(https?://|data:|blob:)#i', $trimmed) === 1) {
        return $trimmed;
    }
    if (str_starts_with($trimmed, '/src/assets/images/')) {
        $trimmed = '/assets/images/' . substr($trimmed, strlen('/src/assets/images/'));
    } elseif (str_starts_with($trimmed, 'src/assets/images/')) {
        $trimmed = '/assets/images/' . substr($trimmed, strlen('src/assets/images/'));
    }
    $base = rkGetBasePath();
    if (str_starts_with($trimmed, '/')) {
        if ($base !== '' && str_starts_with($trimmed, $base . '/')) {
            return $trimmed;
        }
        return $base . $trimmed;
    }
    return ($base !== '' ? $base . '/' : '') . $trimmed;
}

function rkGetInitials(string $name): string
{
    $parts = preg_split('/\s+/', trim($name));
    if (!is_array($parts)) {
        return '?';
    }
    $parts = array_values(array_filter($parts, static function ($p) {
        return $p !== '';
    }));
    if (count($parts) === 0) {
        return '?';
    }
    if (count($parts) === 1) {
        return strtoupper(substr($parts[0], 0, 2));
    }
    return strtoupper(substr($parts[0], 0, 1) . substr($parts[count($parts) - 1], 0, 1));
}

function rkAvatarToneIndex(string $name): int
{
    $hash = 0;
    $len = strlen($name);
    for ($i = 0; $i < $len; $i++) {
        $hash = ($hash * 31 + ord($name[$i])) & 0x7fffffff;
    }
    return $hash % 6;
}

function rkRenderAvatar(string $name, ?string $src, string $size = 'md', bool $darkSurface = false): string
{
    $sizeCls = 'rk-avatar-' . $size;
    $resolved = rkResolveUrl($src);
    $safeName = rkEsc($name);
    $initials = rkEsc(rkGetInitials($name));
    $toneCls = $darkSurface ? 'rk-avatar-dark' : 'rk-tone-' . rkAvatarToneIndex($name);

    if ($resolved !== '' && isSafeProofUrl($src)) {
        $safeSrc = rkEsc($resolved);
        return "<img src=\"{$safeSrc}\" alt=\"Foto {$safeName}\" class=\"rk-avatar {$sizeCls}\" onerror=\"this.style.display='none';this.nextElementSibling.style.display='inline-flex';\" />"
            . "<span class=\"rk-avatar {$sizeCls} {$toneCls}\" style=\"display:none\">{$initials}</span>";
    }
    return "<span class=\"rk-avatar {$sizeCls} {$toneCls}\">{$initials}</span>";
}

function rkCsrfToken(): string
{
    if (empty($_SESSION['rk_csrf']) || !is_string($_SESSION['rk_csrf'])) {
        $_SESSION['rk_csrf'] = bin2hex(random_bytes(24));
    }
    return $_SESSION['rk_csrf'];
}

function rkVerifyCsrf(): void
{
    $sent = (string) ($_POST['_csrf'] ?? '');
    $stored = (string) ($_SESSION['rk_csrf'] ?? '');
    if ($stored === '' || $sent === '' || !hash_equals($stored, $sent)) {
        throw new RuntimeException('Token keamanan sesi tidak valid. Muat ulang halaman dan coba lagi.');
    }
}

function rkCsrfInput(): string
{
    return '<input type="hidden" name="_csrf" value="' . rkEsc(rkCsrfToken()) . '" />';
}

function rkSetFlash(string $type, string $message, array $extra = []): void
{
    $_SESSION['rk_flash'] = [
        'type' => $type,
        'message' => $message,
        'extra' => $extra,
    ];
}

function rkPullFlash(): ?array
{
    if (!isset($_SESSION['rk_flash']) || !is_array($_SESSION['rk_flash'])) {
        return null;
    }
    $flash = $_SESSION['rk_flash'];
    unset($_SESSION['rk_flash']);
    return $flash;
}

function rkRedirect(string $query = ''): void
{
    $target = 'index.php' . ($query !== '' ? '?' . ltrim($query, '?') : '');
    header('Location: ' . $target);
    exit;
}

function rkHandleUploadedFile(array $fileInput, array $allowedMimes, int $maxBytes = 5242880): ?array
{
    if (!isset($fileInput['error']) || (int) $fileInput['error'] === UPLOAD_ERR_NO_FILE) {
        return null;
    }
    $errCode = (int) $fileInput['error'];
    if ($errCode !== UPLOAD_ERR_OK) {
        throw new RuntimeException('Gagal mengunggah berkas ke server (kode ' . $errCode . ').');
    }
    $tmpPath = (string) ($fileInput['tmp_name'] ?? '');
    if ($tmpPath === '' || !is_uploaded_file($tmpPath)) {
        throw new RuntimeException('Berkas upload tidak valid.');
    }
    $size = (int) ($fileInput['size'] ?? 0);
    if ($size <= 0 || $size > $maxBytes) {
        throw new RuntimeException('Ukuran berkas melebihi batas maksimal ' . round($maxBytes / 1048576, 1) . ' MB.');
    }

    $bytes = @file_get_contents($tmpPath);
    if ($bytes === false || strlen($bytes) === 0) {
        throw new RuntimeException('Gagal membaca isi berkas upload.');
    }

    $detectedMime = '';
    if (function_exists('finfo_open')) {
        $finfo = @finfo_open(FILEINFO_MIME_TYPE);
        if ($finfo !== false) {
            $m = @finfo_file($finfo, $tmpPath);
            if (is_string($m)) {
                $detectedMime = $m;
            }
            @finfo_close($finfo);
        }
    }
    if ($detectedMime === '' || $detectedMime === 'application/octet-stream') {
        $detectedMime = (string) ($fileInput['type'] ?? '');
    }

    $origName = (string) ($fileInput['name'] ?? 'upload');
    $extOrig = strtolower(pathinfo($origName, PATHINFO_EXTENSION));
    if ($detectedMime === 'text/plain' && $extOrig === 'svg') {
        $detectedMime = 'image/svg+xml';
    }
    if ($detectedMime === 'image/vnd.microsoft.icon' || ($extOrig === 'ico' && $detectedMime === 'application/octet-stream')) {
        $detectedMime = 'image/x-icon';
    }

    if (!in_array($detectedMime, $allowedMimes, true) || !isset(ALLOWED_MIME_EXTENSIONS[$detectedMime])) {
        throw new RuntimeException('Format berkas tidak didukung. Gunakan format yang diizinkan.');
    }

    if (!verifyMagicBytes($bytes, $detectedMime)) {
        throw new RuntimeException('Isi berkas tidak cocok dengan tipe dokumen yang diunggah.');
    }

    if (!is_dir(UPLOAD_DIR) && !@mkdir(UPLOAD_DIR, 0755, true) && !is_dir(UPLOAD_DIR)) {
        throw new RuntimeException('Folder penyimpanan data/uploads tidak dapat dibuat.');
    }

    $ext = ALLOWED_MIME_EXTENSIONS[$detectedMime];
    $storedName = generateUuidV4() . '.' . $ext;
    $targetPath = UPLOAD_DIR . DIRECTORY_SEPARATOR . $storedName;

    if (@file_put_contents($targetPath, $bytes, LOCK_EX) === false) {
        throw new RuntimeException('Gagal menyimpan berkas upload ke server.');
    }

    $safeDisplayName = safeMbSubstr(basename(trim($origName)), 0, 120) ?: $storedName;
    return [
        'url' => '/api/uploads/' . $storedName,
        'fileName' => $safeDisplayName,
        'mimeType' => $detectedMime,
    ];
}

function rkParseStudentCsvFile(string $tmpPath): array
{
    $raw = @file_get_contents($tmpPath);
    if ($raw === false || trim($raw) === '') {
        throw new RuntimeException('File CSV kosong atau tidak dapat dibaca.');
    }
    // Strip UTF-8 BOM
    $raw = preg_replace('/^\xEF\xBB\xBF/', '', $raw) ?? $raw;
    $lines = preg_split("/\r\n|\n|\r/", trim($raw));
    if (!is_array($lines) || count($lines) < 2) {
        throw new RuntimeException('File CSV harus memiliki baris judul kolom dan minimal 1 data siswa.');
    }

    $firstLine = $lines[0];
    $delimiter = (substr_count($firstLine, ';') > substr_count($firstLine, ',')) ? ';' : ',';
    $headers = array_map(static function ($h) {
        return strtolower(trim((string) $h));
    }, str_getcsv($firstLine, $delimiter));

    $findCol = static function (array $candidates) use ($headers): ?int {
        foreach ($candidates as $cand) {
            $idx = array_search(strtolower($cand), $headers, true);
            if ($idx !== false) {
                return (int) $idx;
            }
        }
        return null;
    };

    $colAbsen = $findCol(['no absen', 'absen', 'no', 'nomor']);
    $colNis = $findCol(['nis', 'nomor induk', 'nisn']);
    $colName = $findCol(['nama', 'nama siswa', 'nama lengkap', 'student name']);
    $colGender = $findCol(['jenis kelamin', 'jk', 'gender', 'l/p']);
    $colRole = $findCol(['jabatan', 'peran', 'role', 'posisi']);
    $colPhone = $findCol(['wa siswa', 'whatsapp siswa', 'telepon siswa', 'hp', 'phone']);
    $colParentPhone = $findCol(['wa orang tua', 'wa ortu', 'telepon orang tua', 'parent phone']);

    if ($colName === null) {
        throw new RuntimeException('Kolom "Nama Siswa" tidak ditemukan di baris header CSV.');
    }

    $rows = [];
    for ($i = 1; $i < count($lines); $i++) {
        $line = trim($lines[$i]);
        if ($line === '') {
            continue;
        }
        $cells = str_getcsv($line, $delimiter);
        $name = trim((string) ($cells[$colName] ?? ''));
        if (strlen($name) < 2) {
            continue;
        }
        $absenRaw = $colAbsen !== null ? trim((string) ($cells[$colAbsen] ?? '')) : '';
        $absenNo = (int) $absenRaw > 0 ? (int) $absenRaw : (count($rows) + 1);
        $nis = $colNis !== null ? trim((string) ($cells[$colNis] ?? '')) : '';
        $genderRaw = $colGender !== null ? strtolower(trim((string) ($cells[$colGender] ?? 'l'))) : 'l';
        $gender = (str_starts_with($genderRaw, 'p') || str_starts_with($genderRaw, 'w')) ? 'P' : 'L';
        $role = $colRole !== null ? trim((string) ($cells[$colRole] ?? '')) : '';
        $phone = $colPhone !== null ? trim((string) ($cells[$colPhone] ?? '')) : '';
        $parentPhone = $colParentPhone !== null ? trim((string) ($cells[$colParentPhone] ?? '')) : '';

        $rows[] = [
            'absenNo' => $absenNo,
            'nis' => $nis,
            'name' => $name,
            'gender' => $gender,
            'role' => $role !== '' ? $role : null,
            'phone' => $phone,
            'parentPhone' => $parentPhone,
        ];
    }

    if (count($rows) === 0) {
        throw new RuntimeException('Tidak ada baris data siswa yang valid di dalam file CSV.');
    }
    return $rows;
}
