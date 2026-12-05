<?php

declare(strict_types=1);

/**
 * Backend API Terpadu RuangKelas (PHP 7.4+ / 8.x — Localhost & Hosting Internet)
 * Mendukung mode database mandiri: otomatis memakai MySQL (/database.php, /ruangkelas.sql)
 * jika tersedia, atau otomatis berjalan mandiri dengan 6 file database terpisah
 * (/data/pengaturan.json, /data/admin.json, /data/siswa.json, /data/kas_kelas.json, /data/tagihan.json, /data/absensi.json)
 * baik di mode localhost maupun hosting.
 */

if (!defined('RUANGKELAS_API_LIBRARY_ONLY')) {
    ob_start();
    ini_set('display_errors', '0');

    register_shutdown_function(function () {
        $err = error_get_last();
        if ($err !== null && in_array($err['type'], [E_ERROR, E_PARSE, E_CORE_ERROR, E_COMPILE_ERROR, E_USER_ERROR], true)) {
            if (ob_get_level() > 0) {
                @ob_end_clean();
            }
            if (!headers_sent()) {
                http_response_code(500);
                header('Content-Type: application/json; charset=utf-8');
            }
            $flags = JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES;
            if (defined('JSON_INVALID_UTF8_SUBSTITUTE')) {
                $flags |= JSON_INVALID_UTF8_SUBSTITUTE;
            }
            $encoded = json_encode([
                'error' => 'Terjadi kesalahan fatal pada server PHP: ' . ($err['message'] ?? 'Unknown error'),
            ], $flags);
            echo $encoded !== false ? $encoded : '{"error":"Terjadi kesalahan fatal pada server PHP."}';
        }
    });

    set_exception_handler(function (Throwable $e) {
        if (ob_get_level() > 0) {
            @ob_end_clean();
        }
        if (!headers_sent()) {
            http_response_code(500);
            header('Content-Type: application/json; charset=utf-8');
        }
        $flags = JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES;
        if (defined('JSON_INVALID_UTF8_SUBSTITUTE')) {
            $flags |= JSON_INVALID_UTF8_SUBSTITUTE;
        }
        $encoded = json_encode([
            'error' => 'Terjadi kesalahan pada server PHP: ' . $e->getMessage(),
        ], $flags);
        echo $encoded !== false ? $encoded : '{"error":"Terjadi kesalahan internal server PHP."}';
    });
}

require_once dirname(__DIR__) . DIRECTORY_SEPARATOR . 'config.php';
require_once __DIR__ . DIRECTORY_SEPARATOR . 'analitik.php';
require_once __DIR__ . DIRECTORY_SEPARATOR . 'kas_kelas.php';
require_once __DIR__ . DIRECTORY_SEPARATOR . 'tagihan.php';
require_once __DIR__ . DIRECTORY_SEPARATOR . 'absensi.php';
require_once __DIR__ . DIRECTORY_SEPARATOR . 'kelas_siswa.php';

// Hash bcrypt terverifikasi untuk kata sandi default admin: "Admin"
const DEFAULT_ADMIN_BCRYPT_HASH = '$2y$12$1bsypnTnHe9UAYYi1VD/duWYOCIXykYM3Y8kOVIkphHIpckmX5/kS';

const ALLOWED_MIME_EXTENSIONS = [
    'image/jpeg' => 'jpg',
    'image/png' => 'png',
    'image/webp' => 'webp',
    'image/gif' => 'gif',
    'image/svg+xml' => 'svg',
    'image/x-icon' => 'ico',
    'image/vnd.microsoft.icon' => 'ico',
    'application/pdf' => 'pdf',
];

const EXTENSION_TO_MIME = [
    'jpg' => 'image/jpeg',
    'jpeg' => 'image/jpeg',
    'png' => 'image/png',
    'webp' => 'image/webp',
    'gif' => 'image/gif',
    'svg' => 'image/svg+xml',
    'ico' => 'image/x-icon',
    'pdf' => 'application/pdf',
];

const SHORT_MONTH_NAMES_ID = [
    'Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun',
    'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des',
];

function sendSecurityAndCorsHeaders(): void
{
    header('X-Content-Type-Options: nosniff');

    $origin = $_SERVER['HTTP_ORIGIN'] ?? '';
    if ($origin !== '') {
        $allowed = false;
        $originHost = strtolower((string) parse_url($origin, PHP_URL_HOST));
        $originPort = parse_url($origin, PHP_URL_PORT);
        $originAuthority = $originPort ? "{$originHost}:{$originPort}" : $originHost;

        $reqHostRaw = (string) ($_SERVER['HTTP_X_FORWARDED_HOST'] ?? $_SERVER['HTTP_HOST'] ?? '');
        $reqAuthority = strtolower(trim(explode(',', $reqHostRaw)[0]));
        $reqHost = preg_replace('/:\d+$/', '', $reqAuthority) ?: '';

        if ($originHost !== '' && $reqHost !== '') {
            $bareOrigin = preg_replace('/^www\./', '', $originHost);
            $bareReq = preg_replace('/^www\./', '', $reqHost);
            if ($originAuthority === $reqAuthority || $bareOrigin === $bareReq) {
                $allowed = true;
            }
        }

        if (!$allowed && BASE_URL !== '') {
            $baseOrigin = parse_url(BASE_URL, PHP_URL_SCHEME) . '://' . parse_url(BASE_URL, PHP_URL_HOST);
            if ($origin === $baseOrigin || $origin === BASE_URL) {
                $allowed = true;
            }
        }

        $extraCors = resolveAppParam('CORS_ORIGINS', '');
        if (!$allowed && $extraCors !== '') {
            foreach (explode(',', $extraCors) as $item) {
                $item = rtrim(trim($item), '/');
                if ($item !== '' && strcasecmp($origin, $item) === 0) {
                    $allowed = true;
                    break;
                }
            }
        }

        if ($allowed) {
            header("Access-Control-Allow-Origin: {$origin}");
            header('Vary: Origin');
            header('Access-Control-Allow-Headers: Content-Type, Authorization, X-Auth-Token');
            header('Access-Control-Allow-Methods: GET, POST, PATCH, DELETE, OPTIONS');
        }
    }
}

function jsonResponse(int $statusCode, array $payload): void
{
    if (ob_get_level() > 0) {
        @ob_end_clean();
    }
    http_response_code($statusCode);
    header('Content-Type: application/json; charset=utf-8');
    $flags = JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES;
    if (defined('JSON_INVALID_UTF8_SUBSTITUTE')) {
        $flags |= JSON_INVALID_UTF8_SUBSTITUTE;
    }
    $encoded = json_encode($payload, $flags);
    echo $encoded !== false ? $encoded : '{"error":"Gagal menyusun respons JSON dari server."}';
    exit;
}

function getRequestJsonBody(): array
{
    $raw = file_get_contents('php://input');
    if ($raw === false || trim($raw) === '') {
        return $_POST ?: [];
    }
    $decoded = json_decode($raw, true);
    return is_array($decoded) ? $decoded : [];
}

function base64UrlEncode(string $data): string
{
    return rtrim(strtr(base64_encode($data), '+/', '-_'), '=');
}

function base64UrlDecode(string $data): ?string
{
    $remainder = strlen($data) % 4;
    if ($remainder > 0) {
        $data .= str_repeat('=', 4 - $remainder);
    }
    $decoded = base64_decode(strtr($data, '-_', '+/'), true);
    return $decoded === false ? null : $decoded;
}

function signSessionToken(array $user): string
{
    $payload = [
        'user' => $user,
        'exp' => (int) round(microtime(true) * 1000) + (SESSION_TTL_SECONDS * 1000),
    ];
    $encoded = base64UrlEncode((string) json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES));
    $sig = base64UrlEncode(hash_hmac('sha256', $encoded, getSessionSecret(), true));
    return "{$encoded}.{$sig}";
}

function getAuthorizationToken(): ?string
{
    $candidates = [
        $_SERVER['HTTP_AUTHORIZATION'] ?? '',
        $_SERVER['REDIRECT_HTTP_AUTHORIZATION'] ?? '',
        $_SERVER['HTTP_X_AUTH_TOKEN'] ?? '',
        $_SERVER['REDIRECT_HTTP_X_AUTH_TOKEN'] ?? '',
    ];

    if (function_exists('getallheaders')) {
        $headers = getallheaders();
        if (is_array($headers)) {
            foreach ($headers as $k => $v) {
                $lk = strtolower((string) $k);
                if ($lk === 'authorization' || $lk === 'x-auth-token') {
                    $candidates[] = (string) $v;
                }
            }
        }
    }

    foreach ($candidates as $header) {
        $header = trim((string) $header);
        if ($header === '') {
            continue;
        }
        if (preg_match('/^Bearer\s+(.+)$/i', $header, $m) === 1) {
            return trim($m[1]);
        }
        if (!str_contains($header, ' ')) {
            return $header;
        }
    }

    return null;
}

function verifySessionToken(?PDO $pdo, string $token): ?array
{
    $parts = explode('.', $token);
    if (count($parts) !== 2) {
        return null;
    }
    [$encoded, $sig] = $parts;
    if ($encoded === '' || $sig === '') {
        return null;
    }

    $expectedSig = base64UrlEncode(hash_hmac('sha256', $encoded, getSessionSecret(), true));
    if (!hash_equals($expectedSig, $sig)) {
        return null;
    }

    $rawJson = base64UrlDecode($encoded);
    if ($rawJson === null) {
        return null;
    }

    $parsed = json_decode($rawJson, true);
    if (!is_array($parsed) || !isset($parsed['exp'], $parsed['user']) || !is_array($parsed['user'])) {
        return null;
    }

    if ((float) $parsed['exp'] < (microtime(true) * 1000)) {
        return null;
    }

    $user = $parsed['user'];
    $role = $user['role'] ?? '';
    if ($role !== 'admin' && $role !== 'siswa') {
        return null;
    }

    if ($role === 'siswa' && !empty($user['studentId'])) {
        if (!repoVerifyStudentExists($pdo, (string) $user['studentId'])) {
            return null;
        }
    }

    return $user;
}

function requireAuth(?PDO $pdo): array
{
    $token = getAuthorizationToken();
    if ($token === null || $token === '') {
        jsonResponse(401, ['error' => 'Sesi tidak valid atau telah berakhir. Silakan login kembali.']);
    }
    $user = verifySessionToken($pdo, $token);
    if ($user === null) {
        jsonResponse(401, ['error' => 'Sesi tidak valid atau telah berakhir. Silakan login kembali.']);
    }
    return $user;
}

function requireAdmin(?PDO $pdo): array
{
    $user = requireAuth($pdo);
    if (($user['role'] ?? '') !== 'admin') {
        jsonResponse(403, [
            'error' => 'Akses ditolak. Akun siswa tidak diperbolehkan menghapus atau mengubah data yang sudah tersimpan.',
        ]);
    }
    return $user;
}

// =========================================================================
// KONEKSI MYSQL + AUTO FALLBACK DATABASE MANDIRI (data/db.json)
// =========================================================================

function isStrictDbMode(): bool
{
    $driver = defined('DB_DRIVER') ? DB_DRIVER : 'auto';
    $strictDb = in_array(strtolower(trim(resolveAppParam('DB_STRICT', ''))), ['1', 'true', 'yes'], true);
    return $driver === 'mysql' && $strictDb;
}

function getDbConnection(bool $forceReconnect = false): PDO
{
    static $pdo = null;
    if ($forceReconnect) {
        $pdo = null;
    }
    if ($pdo instanceof PDO) {
        return $pdo;
    }

    try {
        $pdo = connectMysqlPdo(DB_NAME);
    } catch (PDOException $e) {
        if (str_contains($e->getMessage(), '1049') || str_contains(strtolower($e->getMessage()), 'unknown database')) {
            try {
                $rootPdo = connectMysqlPdo(null);
                $safeDb = str_replace('`', '``', DB_NAME);
                $rootPdo->exec("CREATE DATABASE IF NOT EXISTS `{$safeDb}` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci");
                $pdo = connectMysqlPdo(DB_NAME);
            } catch (Throwable $createErr) {
                throw new RuntimeException(
                    "Database '" . DB_NAME . "' belum ditemukan di server MySQL. Buat database di cPanel > MySQL Databases dan periksa DB_NAME di .env / database.php.",
                    0,
                    $e
                );
            }
        } else {
            throw $e;
        }
    }

    ensureSchemaAndSeed($pdo, $forceReconnect);
    return $pdo;
}

function tryGetDbConnection(?string &$fallbackReason = null, bool $forceReconnect = false): ?PDO
{
    static $resolved = false;
    static $cachedPdo = null;
    static $cachedReason = null;

    if ($forceReconnect) {
        $resolved = false;
        $cachedPdo = null;
        $cachedReason = null;
    }

    if ($resolved) {
        $fallbackReason = $cachedReason;
        return $cachedPdo;
    }

    $driver = defined('DB_DRIVER') ? DB_DRIVER : 'auto';
    if ($driver === 'json') {
        $resolved = true;
        $cachedPdo = null;
        $cachedReason = null;
        $fallbackReason = null;
        return null;
    }

    try {
        $cachedPdo = getDbConnection($forceReconnect);
        $resolved = true;
        $cachedReason = null;
        $fallbackReason = null;
        return $cachedPdo;
    } catch (Throwable $e) {
        if (isStrictDbMode()) {
            throw $e;
        }
        $cachedReason = $e->getMessage();
        error_log('RuangKelas MySQL tidak tersedia, menggunakan database mandiri terpisah di folder data/: ' . $cachedReason);
        $resolved = true;
        $cachedPdo = null;
        $fallbackReason = $cachedReason;
        return null;
    }
}

function ensureColumnExists(PDO $pdo, string $table, string $column, string $definition): void
{
    $stmt = $pdo->prepare(
        'SELECT DATA_TYPE, CHARACTER_MAXIMUM_LENGTH FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?'
    );
    $stmt->execute([$table, $column]);
    $row = $stmt->fetch(PDO::FETCH_ASSOC);
    $safeTable = str_replace('`', '``', $table);
    $safeCol = str_replace('`', '``', $column);

    if (!$row) {
        try {
            $pdo->exec("ALTER TABLE `{$safeTable}` ADD COLUMN `{$safeCol}` {$definition}");
        } catch (Throwable $e) {
            if (!str_contains($e->getMessage(), '1060') && !str_contains(strtolower($e->getMessage()), 'duplicate column')) {
                throw $e;
            }
        }
        return;
    }

    $currentType = strtolower((string) ($row['DATA_TYPE'] ?? ''));
    $currentMaxLen = (int) ($row['CHARACTER_MAXIMUM_LENGTH'] ?? 0);
    $upperDef = strtoupper($definition);
    $wantsLongtext = str_contains($upperDef, 'LONGTEXT');
    $targetVarcharLen = 0;
    if (preg_match('/VARCHAR\((\d+)\)/i', $definition, $m) === 1) {
        $targetVarcharLen = (int) $m[1];
    }

    if (($wantsLongtext && $currentType === 'text') || ($targetVarcharLen > 0 && $currentType === 'varchar' && $currentMaxLen > 0 && $currentMaxLen < $targetVarcharLen)) {
        try {
            $pdo->exec("ALTER TABLE `{$safeTable}` MODIFY COLUMN `{$safeCol}` {$definition}");
        } catch (Throwable $ignored) {
            // Abaikan bila user MySQL tidak memiliki izin ALTER pada tabel eksisting
        }
    }
}

function ensureSchemaAndSeed(PDO $pdo, bool $forceRecheck = false): void
{
    static $checked = false;
    if ($checked && !$forceRecheck) {
        return;
    }

    $pdo->exec(<<<'SQL'
        CREATE TABLE IF NOT EXISTS `class_settings` (
            `id` INT NOT NULL PRIMARY KEY,
            `class_name` VARCHAR(80) NOT NULL,
            `school_name` VARCHAR(160) NOT NULL,
            `academic_year` VARCHAR(40) NOT NULL,
            `homeroom_teacher` VARCHAR(120) NOT NULL,
            `homeroom_avatar_url` LONGTEXT NULL,
            `treasurer_name` VARCHAR(120) NOT NULL,
            `monthly_due_amount` INT NOT NULL,
            `due_day_of_month` INT NOT NULL,
            `reminder_template` LONGTEXT NOT NULL,
            `admin_password_hash` VARCHAR(255) NULL,
            `school_logo_url` LONGTEXT NULL,
            `website_icon_url` LONGTEXT NULL
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    SQL);

    ensureColumnExists($pdo, 'class_settings', 'homeroom_avatar_url', 'LONGTEXT NULL');
    ensureColumnExists($pdo, 'class_settings', 'reminder_template', 'LONGTEXT NOT NULL');
    ensureColumnExists($pdo, 'class_settings', 'admin_password_hash', 'VARCHAR(255) NULL');
    ensureColumnExists($pdo, 'class_settings', 'school_logo_url', 'LONGTEXT NULL');
    ensureColumnExists($pdo, 'class_settings', 'website_icon_url', 'LONGTEXT NULL');

    $pdo->exec(<<<'SQL'
        CREATE TABLE IF NOT EXISTS `students` (
            `id` VARCHAR(64) NOT NULL PRIMARY KEY,
            `absen_no` INT NOT NULL,
            `nis` VARCHAR(64) NOT NULL,
            `name` VARCHAR(160) NOT NULL,
            `gender` VARCHAR(8) NOT NULL,
            `phone` VARCHAR(64) NOT NULL DEFAULT '',
            `parent_phone` VARCHAR(64) NOT NULL DEFAULT '',
            `role` VARCHAR(80) NULL,
            `avatar_url` LONGTEXT NULL,
            `password_hash` VARCHAR(255) NULL,
            INDEX `idx_students_nis` (`nis`),
            INDEX `idx_students_absen` (`absen_no`)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    SQL);

    ensureColumnExists($pdo, 'students', 'avatar_url', 'LONGTEXT NULL');
    ensureColumnExists($pdo, 'students', 'password_hash', 'VARCHAR(255) NULL');

    $pdo->exec(<<<'SQL'
        CREATE TABLE IF NOT EXISTS `memasukan` (
            `id` VARCHAR(80) NOT NULL PRIMARY KEY,
            `date` VARCHAR(16) NOT NULL,
            `type` VARCHAR(16) NOT NULL DEFAULT 'masuk',
            `category` VARCHAR(80) NOT NULL,
            `description` LONGTEXT NOT NULL,
            `amount` INT NOT NULL,
            `student_id` VARCHAR(64) NULL,
            `due_month` VARCHAR(16) NULL,
            `due_week` INT NULL,
            `recorded_by` VARCHAR(120) NOT NULL,
            `created_at` VARCHAR(64) NOT NULL,
            INDEX `idx_memasukan_date` (`date`),
            INDEX `idx_memasukan_student` (`student_id`)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    SQL);

    ensureColumnExists($pdo, 'memasukan', 'description', 'LONGTEXT NOT NULL');
    ensureColumnExists($pdo, 'memasukan', 'student_id', 'VARCHAR(64) NULL');
    ensureColumnExists($pdo, 'memasukan', 'due_month', 'VARCHAR(16) NULL');
    ensureColumnExists($pdo, 'memasukan', 'due_week', 'INT NULL');

    $pdo->exec(<<<'SQL'
        CREATE TABLE IF NOT EXISTS `pengeluaran` (
            `id` VARCHAR(80) NOT NULL PRIMARY KEY,
            `date` VARCHAR(16) NOT NULL,
            `type` VARCHAR(16) NOT NULL DEFAULT 'keluar',
            `category` VARCHAR(80) NOT NULL,
            `description` LONGTEXT NOT NULL,
            `amount` INT NOT NULL,
            `student_id` VARCHAR(64) NULL,
            `due_month` VARCHAR(16) NULL,
            `due_week` INT NULL,
            `recorded_by` VARCHAR(120) NOT NULL,
            `created_at` VARCHAR(64) NOT NULL,
            INDEX `idx_pengeluaran_date` (`date`),
            INDEX `idx_pengeluaran_student` (`student_id`)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    SQL);

    ensureColumnExists($pdo, 'pengeluaran', 'description', 'LONGTEXT NOT NULL');
    ensureColumnExists($pdo, 'pengeluaran', 'student_id', 'VARCHAR(64) NULL');
    ensureColumnExists($pdo, 'pengeluaran', 'due_month', 'VARCHAR(16) NULL');
    ensureColumnExists($pdo, 'pengeluaran', 'due_week', 'INT NULL');

    $pdo->exec(<<<'SQL'
        CREATE TABLE IF NOT EXISTS `monthly_dues` (
            `id` VARCHAR(96) NOT NULL PRIMARY KEY,
            `month` VARCHAR(16) NOT NULL,
            `student_id` VARCHAR(64) NOT NULL,
            `amount` INT NOT NULL,
            `status` VARCHAR(32) NOT NULL,
            `paid_weeks` LONGTEXT NOT NULL,
            `paid_at` VARCHAR(64) NULL,
            `last_reminded_at` VARCHAR(64) NULL,
            `reminder_count` INT NOT NULL DEFAULT 0,
            `note` LONGTEXT NULL,
            INDEX `idx_dues_month` (`month`),
            CONSTRAINT `fk_dues_student` FOREIGN KEY (`student_id`) REFERENCES `students`(`id`) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    SQL);
    ensureColumnExists($pdo, 'monthly_dues', 'paid_weeks', 'LONGTEXT NOT NULL');
    ensureColumnExists($pdo, 'monthly_dues', 'paid_at', 'VARCHAR(64) NULL');
    ensureColumnExists($pdo, 'monthly_dues', 'note', 'LONGTEXT NULL');

    $pdo->exec(<<<'SQL'
        CREATE TABLE IF NOT EXISTS `attendance_records` (
            `id` VARCHAR(96) NOT NULL PRIMARY KEY,
            `date` VARCHAR(16) NOT NULL,
            `student_id` VARCHAR(64) NOT NULL,
            `status` VARCHAR(24) NOT NULL,
            `reason` LONGTEXT NULL,
            `proof_url` LONGTEXT NULL,
            `proof_file_name` VARCHAR(255) NULL,
            `proof_mime_type` VARCHAR(120) NULL,
            `recorded_at` VARCHAR(64) NOT NULL,
            INDEX `idx_att_date` (`date`),
            CONSTRAINT `fk_att_student` FOREIGN KEY (`student_id`) REFERENCES `students`(`id`) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    SQL);
    ensureColumnExists($pdo, 'attendance_records', 'reason', 'LONGTEXT NULL');
    ensureColumnExists($pdo, 'attendance_records', 'proof_url', 'LONGTEXT NULL');
    ensureColumnExists($pdo, 'attendance_records', 'proof_file_name', 'VARCHAR(255) NULL');
    ensureColumnExists($pdo, 'attendance_records', 'proof_mime_type', 'VARCHAR(120) NULL');

    $pdo->exec(<<<'SQL'
        CREATE TABLE IF NOT EXISTS `detail_bulan` (
            `month` VARCHAR(16) NOT NULL PRIMARY KEY,
            `details_json` LONGTEXT NOT NULL,
            `updated_at` VARCHAR(64) NOT NULL
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    SQL);
    ensureColumnExists($pdo, 'detail_bulan', 'details_json', 'LONGTEXT NOT NULL');

    $pdo->exec(<<<'SQL'
        CREATE TABLE IF NOT EXISTS `hapus_pemasukan` (
            `id` VARCHAR(80) NOT NULL PRIMARY KEY,
            `payload_json` LONGTEXT NOT NULL,
            `deleted_at` VARCHAR(64) NOT NULL
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    SQL);
    ensureColumnExists($pdo, 'hapus_pemasukan', 'payload_json', 'LONGTEXT NOT NULL');

    $pdo->exec(<<<'SQL'
        CREATE TABLE IF NOT EXISTS `hapus_pengeluaran` (
            `id` VARCHAR(80) NOT NULL PRIMARY KEY,
            `payload_json` LONGTEXT NOT NULL,
            `deleted_at` VARCHAR(64) NOT NULL
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    SQL);
    ensureColumnExists($pdo, 'hapus_pengeluaran', 'payload_json', 'LONGTEXT NOT NULL');

    $pdo->exec(<<<'SQL'
        CREATE TABLE IF NOT EXISTS `hapus_siswa` (
            `id` VARCHAR(80) NOT NULL PRIMARY KEY,
            `payload_json` LONGTEXT NOT NULL,
            `deleted_at` VARCHAR(64) NOT NULL
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    SQL);
    ensureColumnExists($pdo, 'hapus_siswa', 'payload_json', 'LONGTEXT NOT NULL');

    $pdo->exec(<<<'SQL'
        CREATE TABLE IF NOT EXISTS `hapus_user` (
            `id` VARCHAR(80) NOT NULL PRIMARY KEY,
            `payload_json` LONGTEXT NOT NULL,
            `deleted_at` VARCHAR(64) NOT NULL
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    SQL);
    ensureColumnExists($pdo, 'hapus_user', 'payload_json', 'LONGTEXT NOT NULL');

    $pdo->exec(<<<'SQL'
        CREATE TABLE IF NOT EXISTS `auth_sessions` (
            `id` INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
            `action` VARCHAR(32) NOT NULL,
            `user_json` LONGTEXT NOT NULL,
            `logged_at` VARCHAR(64) NOT NULL
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    SQL);
    ensureColumnExists($pdo, 'auth_sessions', 'user_json', 'LONGTEXT NOT NULL');

    // Migrasi otomatis tabel lama cash_transactions -> memasukan & pengeluaran jika ada
    try {
        $hasLegacyStmt = $pdo->query("SELECT COUNT(*) FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'cash_transactions'");
        if ((int) $hasLegacyStmt->fetchColumn() > 0) {
            $masukCount = (int) $pdo->query('SELECT COUNT(*) FROM memasukan')->fetchColumn();
            $keluarCount = (int) $pdo->query('SELECT COUNT(*) FROM pengeluaran')->fetchColumn();
            if ($masukCount === 0 && $keluarCount === 0) {
                $pdo->exec("INSERT IGNORE INTO memasukan (id, date, type, category, description, amount, student_id, due_month, due_week, recorded_by, created_at) SELECT id, date, 'masuk', category, description, amount, student_id, due_month, due_week, recorded_by, created_at FROM cash_transactions WHERE type = 'masuk'");
                $pdo->exec("INSERT IGNORE INTO pengeluaran (id, date, type, category, description, amount, student_id, due_month, due_week, recorded_by, created_at) SELECT id, date, 'keluar', category, description, amount, student_id, due_month, due_week, recorded_by, created_at FROM cash_transactions WHERE type = 'keluar'");
            }
        }
    } catch (Throwable $e) {
        // Abaikan jika tidak ada tabel lama
    }

    $count = (int) $pdo->query('SELECT COUNT(*) FROM class_settings')->fetchColumn();
    if ($count === 0) {
        importSeedSqlDump($pdo);
    }

    $checked = true;
}

function importSeedSqlDump(PDO $pdo): void
{
    $sqlFile = dirname(__DIR__) . DIRECTORY_SEPARATOR . 'ruangkelas.sql';
    if (is_file($sqlFile)) {
        $sql = file_get_contents($sqlFile);
        if ($sql !== false && trim($sql) !== '') {
            $statements = splitSqlStatements($sql);
            try {
                $pdo->exec('SET FOREIGN_KEY_CHECKS = 0');
                foreach ($statements as $stmt) {
                    $trimmed = trim($stmt);
                    if ($trimmed === '') {
                        continue;
                    }
                    if (preg_match('/^(CREATE\s+DATABASE|USE\s+|DROP\s+TABLE|CREATE\s+TABLE|LOCK\s+TABLES|UNLOCK\s+TABLES)/i', $trimmed) === 1) {
                        continue;
                    }
                    $trimmed = preg_replace('/^INSERT\s+INTO\s+/i', 'INSERT IGNORE INTO ', $trimmed) ?? $trimmed;
                    $pdo->exec($trimmed);
                }
            } catch (Throwable $e) {
                error_log('RuangKelas importSeedSqlDump SQL warning: ' . $e->getMessage());
            } finally {
                try {
                    $pdo->exec('SET FOREIGN_KEY_CHECKS = 1');
                } catch (Throwable $ignored) {
                }
            }

            try {
                $seededCount = (int) $pdo->query('SELECT COUNT(*) FROM class_settings')->fetchColumn();
                if ($seededCount > 0) {
                    return;
                }
            } catch (Throwable $ignored) {
            }
        }
    }

    $local = loadLocalJsonDb();
    $settings = $local['settings'] ?? [];
    $adminHash = $local['auth']['adminPasswordHash'] ?? DEFAULT_ADMIN_BCRYPT_HASH;

    $pdo->prepare(
        'INSERT IGNORE INTO class_settings (id, class_name, school_name, academic_year, homeroom_teacher, homeroom_avatar_url, treasurer_name, monthly_due_amount, due_day_of_month, reminder_template, admin_password_hash, school_logo_url, website_icon_url) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    )->execute([
        1,
        (string) ($settings['className'] ?? 'XI IPA 2'),
        (string) ($settings['schoolName'] ?? 'SMA Negeri 3 Bandung'),
        (string) ($settings['academicYear'] ?? '2026/2027'),
        (string) ($settings['homeroomTeacher'] ?? 'Dra. Ratna Kusumawati, M.Pd.'),
        $settings['homeroomAvatarUrl'] ?? '/assets/images/avatar_wali_kelas_1795949500650.jpg',
        (string) ($settings['treasurerName'] ?? 'Nadia Putri Azzahra'),
        (int) ($settings['monthlyDueAmount'] ?? 20000),
        (int) ($settings['dueDayOfMonth'] ?? 10),
        (string) ($settings['reminderTemplate'] ?? 'Halo {nama}, pengingat ramah dari Bendahara Kelas. Tagihan kas kelas bulan {bulan} sebesar {nominal} (jatuh tempo tgl {jatuh_tempo}) tercatat belum lunas. Terima kasih!'),
        $adminHash,
        $settings['schoolLogoUrl'] ?? null,
        $settings['websiteIconUrl'] ?? null,
    ]);

    $studentHashes = $local['auth']['studentPasswordHashes'] ?? [];
    $stmtStudent = $pdo->prepare(
        'INSERT IGNORE INTO students (id, absen_no, nis, name, gender, phone, parent_phone, role, avatar_url, password_hash) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    );
    foreach ($local['students'] ?? [] as $s) {
        $sid = (string) ($s['id'] ?? '');
        if ($sid === '') {
            continue;
        }
        $stmtStudent->execute([
            $sid,
            (int) ($s['absenNo'] ?? 0),
            (string) ($s['nis'] ?? ''),
            (string) ($s['name'] ?? ''),
            (string) ($s['gender'] ?? 'L'),
            (string) ($s['phone'] ?? ''),
            (string) ($s['parentPhone'] ?? ''),
            $s['role'] ?? null,
            $s['avatarUrl'] ?? null,
            $studentHashes[$sid] ?? null,
        ]);
    }

    $stmtMasuk = $pdo->prepare(
        'INSERT IGNORE INTO memasukan (id, date, type, category, description, amount, student_id, due_month, due_week, recorded_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    );
    $stmtKeluar = $pdo->prepare(
        'INSERT IGNORE INTO pengeluaran (id, date, type, category, description, amount, student_id, due_month, due_week, recorded_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    );
    foreach ($local['cashTransactions'] ?? [] as $tx) {
        $txId = (string) ($tx['id'] ?? '');
        if ($txId === '') {
            continue;
        }
        $txType = ($tx['type'] ?? 'masuk') === 'keluar' ? 'keluar' : 'masuk';
        $targetStmt = $txType === 'masuk' ? $stmtMasuk : $stmtKeluar;
        $targetStmt->execute([
            $txId,
            (string) ($tx['date'] ?? date('Y-m-d')),
            $txType,
            (string) ($tx['category'] ?? 'Umum'),
            (string) ($tx['description'] ?? ''),
            (int) ($tx['amount'] ?? 0),
            $tx['studentId'] ?? null,
            $tx['dueMonth'] ?? null,
            isset($tx['dueWeek']) ? (int) $tx['dueWeek'] : null,
            (string) ($tx['recordedBy'] ?? ($settings['treasurerName'] ?? 'Bendahara')),
            (string) ($tx['createdAt'] ?? isoNow()),
        ]);
    }

    $stmtDue = $pdo->prepare(
        'INSERT IGNORE INTO monthly_dues (id, month, student_id, amount, status, paid_weeks, paid_at, last_reminded_at, reminder_count, note) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    );
    foreach ($local['monthlyDues'] ?? [] as $d) {
        $dueId = (string) ($d['id'] ?? '');
        $dueStudentId = (string) ($d['studentId'] ?? '');
        if ($dueId === '' || $dueStudentId === '') {
            continue;
        }
        $paidWeeksJson = json_encode(array_values(is_array($d['paidWeeks'] ?? null) ? $d['paidWeeks'] : []));
        $stmtDue->execute([
            $dueId,
            (string) ($d['month'] ?? date('Y-m')),
            $dueStudentId,
            (int) ($d['amount'] ?? 20000),
            (string) ($d['status'] ?? 'belum_lunas'),
            $paidWeeksJson !== false ? $paidWeeksJson : '[]',
            $d['paidAt'] ?? null,
            $d['lastRemindedAt'] ?? null,
            (int) ($d['reminderCount'] ?? 0),
            $d['note'] ?? null,
        ]);
    }

    $stmtAtt = $pdo->prepare(
        'INSERT IGNORE INTO attendance_records (id, date, student_id, status, reason, proof_url, proof_file_name, proof_mime_type, recorded_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
    );
    foreach ($local['attendanceRecords'] ?? [] as $r) {
        $attId = (string) ($r['id'] ?? '');
        $attStudentId = (string) ($r['studentId'] ?? '');
        if ($attId === '' || $attStudentId === '') {
            continue;
        }
        $stmtAtt->execute([
            $attId,
            (string) ($r['date'] ?? date('Y-m-d')),
            $attStudentId,
            (string) ($r['status'] ?? 'hadir'),
            $r['reason'] ?? null,
            $r['proofUrl'] ?? null,
            $r['proofFileName'] ?? null,
            $r['proofMimeType'] ?? null,
            (string) ($r['recordedAt'] ?? isoNow()),
        ]);
    }

    // Seed detail_bulan, hapus_*, dan auth_sessions bila tersedia di data/
    $isListArray = static function (array $arr): bool {
        return $arr === [] || array_keys($arr) === range(0, count($arr) - 1);
    };

    $detailBulanFile = DATA_DIR . DIRECTORY_SEPARATOR . 'detail_bulan.json';
    if (is_file($detailBulanFile)) {
        $detailData = readJsonFileArray($detailBulanFile);
        if (is_array($detailData)) {
            $stmtDetail = $pdo->prepare('INSERT IGNORE INTO detail_bulan (month, details_json, updated_at) VALUES (?, ?, ?)');
            $nowStr = isoNow();
            foreach ($detailData as $monthKey => $detailObj) {
                if (!is_string($monthKey) || $monthKey === '') {
                    continue;
                }
                $encoded = json_encode($detailObj, JSON_UNESCAPED_UNICODE);
                $stmtDetail->execute([$monthKey, $encoded !== false ? $encoded : '{}', $nowStr]);
            }
        }
    }

    $archiveMap = [
        ['file' => 'hapus_pemasukan.json', 'key' => 'deletedTransactions', 'table' => 'hapus_pemasukan'],
        ['file' => 'hapus_pengeluaran.json', 'key' => 'deletedTransactions', 'table' => 'hapus_pengeluaran'],
        ['file' => 'hapus_siswa.json', 'key' => 'deletedStudents', 'table' => 'hapus_siswa'],
        ['file' => 'hapus_user.json', 'key' => 'deletedUsers', 'table' => 'hapus_user'],
    ];
    foreach ($archiveMap as $arc) {
        $arcPath = DATA_DIR . DIRECTORY_SEPARATOR . $arc['file'];
        if (!is_file($arcPath)) {
            continue;
        }
        $rawArc = readJsonFileArray($arcPath);
        if (!is_array($rawArc)) {
            continue;
        }
        $items = isset($rawArc[$arc['key']]) && is_array($rawArc[$arc['key']])
            ? $rawArc[$arc['key']]
            : ($isListArray($rawArc) ? $rawArc : []);
        $stmtArc = $pdo->prepare("INSERT IGNORE INTO `{$arc['table']}` (id, payload_json, deleted_at) VALUES (?, ?, ?)");
        foreach ($items as $item) {
            if (!is_array($item)) {
                continue;
            }
            $arcId = (string) ($item['id'] ?? ('arc-' . bin2hex(random_bytes(4))));
            $deletedAt = (string) ($item['deletedAt'] ?? isoNow());
            $encoded = json_encode($item, JSON_UNESCAPED_UNICODE);
            $stmtArc->execute([$arcId, $encoded !== false ? $encoded : '{}', $deletedAt]);
        }
    }

    $sessionsFile = DATA_DIR . DIRECTORY_SEPARATOR . 'auth_sessions.json';
    if (is_file($sessionsFile) && (int) $pdo->query('SELECT COUNT(*) FROM auth_sessions')->fetchColumn() === 0) {
        $rawSessions = readJsonFileArray($sessionsFile);
        $sessionsList = [];
        if (is_array($rawSessions)) {
            $sessionsList = isset($rawSessions['sessions']) && is_array($rawSessions['sessions'])
                ? $rawSessions['sessions']
                : ($isListArray($rawSessions) ? $rawSessions : []);
        }
        $stmtSession = $pdo->prepare('INSERT IGNORE INTO auth_sessions (id, action, user_json, logged_at) VALUES (?, ?, ?, ?)');
        $sessIdx = 0;
        foreach ($sessionsList as $sess) {
            if (!is_array($sess)) {
                continue;
            }
            $sessIdx++;
            $explicitId = isset($sess['id']) && (int) $sess['id'] > 0 ? (int) $sess['id'] : $sessIdx;
            $userEncoded = json_encode($sess['user'] ?? [], JSON_UNESCAPED_UNICODE);
            $stmtSession->execute([
                $explicitId,
                (string) ($sess['action'] ?? 'login'),
                $userEncoded !== false ? $userEncoded : '{}',
                (string) ($sess['loggedAt'] ?? isoNow()),
            ]);
        }
    }
}

function splitSqlStatements(string $sql): array
{
    $statements = [];
    $buffer = '';
    $len = strlen($sql);
    $inSingleQuote = false;
    $inDoubleQuote = false;
    $inLineComment = false;
    $inBlockComment = false;

    for ($i = 0; $i < $len; $i++) {
        $ch = $sql[$i];
        $next = $i + 1 < $len ? $sql[$i + 1] : '';

        if ($inLineComment) {
            if ($ch === "\n") {
                $inLineComment = false;
            }
            continue;
        }
        if ($inBlockComment) {
            if ($ch === '*' && $next === '/') {
                $inBlockComment = false;
                $i++;
            }
            continue;
        }

        if (!$inSingleQuote && !$inDoubleQuote) {
            if ($ch === '-' && $next === '-' && ($i + 2 >= $len || ctype_space($sql[$i + 2]))) {
                $inLineComment = true;
                $i++;
                continue;
            }
            if ($ch === '#') {
                $inLineComment = true;
                continue;
            }
            if ($ch === '/' && $next === '*') {
                $inBlockComment = true;
                $i++;
                continue;
            }
        }

        if ($ch === "'" && !$inDoubleQuote) {
            $backslashes = 0;
            for ($j = $i - 1; $j >= 0 && $sql[$j] === '\\'; $j--) {
                $backslashes++;
            }
            if ($backslashes % 2 === 0) {
                if ($inSingleQuote && $next === "'") {
                    $buffer .= "''";
                    $i++;
                    continue;
                }
                $inSingleQuote = !$inSingleQuote;
            }
        } elseif ($ch === '"' && !$inSingleQuote) {
            $backslashes = 0;
            for ($j = $i - 1; $j >= 0 && $sql[$j] === '\\'; $j--) {
                $backslashes++;
            }
            if ($backslashes % 2 === 0) {
                $inDoubleQuote = !$inDoubleQuote;
            }
        }

        if ($ch === ';' && !$inSingleQuote && !$inDoubleQuote) {
            $trimmed = trim($buffer);
            if ($trimmed !== '') {
                $statements[] = $trimmed;
            }
            $buffer = '';
        } else {
            $buffer .= $ch;
        }
    }

    $trimmed = trim($buffer);
    if ($trimmed !== '') {
        $statements[] = $trimmed;
    }
    return $statements;
}

// =========================================================================
// PENYIMPANAN DATABASE MANDIRI TERPISAH (data/pengaturan, admin, siswa, kas_kelas, tagihan, absensi)
// =========================================================================

function getSplitJsonDbPaths(): array
{
    return [
        'legacy' => DATA_DIR . DIRECTORY_SEPARATOR . 'db.json',
        'legacy_kelas_siswa' => DATA_DIR . DIRECTORY_SEPARATOR . 'kelas_siswa.json',
        'pengaturan' => DATA_DIR . DIRECTORY_SEPARATOR . 'pengaturan.json',
        'admin' => DATA_DIR . DIRECTORY_SEPARATOR . 'admin.json',
        'siswa' => DATA_DIR . DIRECTORY_SEPARATOR . 'siswa.json',
        'kas_kelas' => DATA_DIR . DIRECTORY_SEPARATOR . 'kas_kelas.json',
        'memasukan' => DATA_DIR . DIRECTORY_SEPARATOR . 'memasukan.json',
        'pengeluaran' => DATA_DIR . DIRECTORY_SEPARATOR . 'pengeluaran.json',
        'tagihan' => DATA_DIR . DIRECTORY_SEPARATOR . 'tagihan.json',
        'absensi' => DATA_DIR . DIRECTORY_SEPARATOR . 'absensi.json',
        'detail_bulan' => DATA_DIR . DIRECTORY_SEPARATOR . 'detail_bulan.json',
        'hapus_pemasukan' => DATA_DIR . DIRECTORY_SEPARATOR . 'hapus_pemasukan.json',
        'hapus_pengeluaran' => DATA_DIR . DIRECTORY_SEPARATOR . 'hapus_pengeluaran.json',
        'hapus_siswa' => DATA_DIR . DIRECTORY_SEPARATOR . 'hapus_siswa.json',
        'hapus_user' => DATA_DIR . DIRECTORY_SEPARATOR . 'hapus_user.json',
        'auth_sessions' => DATA_DIR . DIRECTORY_SEPARATOR . 'auth_sessions.json',
    ];
}

function buildDefaultSeedJsonDatabase(): array
{
    return [
        'settings' => [
            'className' => 'XI IPA 2',
            'schoolName' => 'SMA Negeri 3 Bandung',
            'academicYear' => '2026/2027',
            'homeroomTeacher' => 'Dra. Ratna Kusumawati, M.Pd.',
            'homeroomAvatarUrl' => '/assets/images/avatar_wali_kelas_1795949500650.jpg',
            'treasurerName' => 'Nadia Putri Azzahra',
            'monthlyDueAmount' => 20000,
            'dueDayOfMonth' => 10,
            'reminderTemplate' => 'Halo {nama}, pengingat ramah dari Bendahara Kelas XI IPA 2. Tagihan kas kelas bulan {bulan} sebesar {nominal} (jatuh tempo tgl {jatuh_tempo}) tercatat belum lunas. Mohon segera diselesaikan ya. Terima kasih!',
        ],
        'students' => [],
        'cashTransactions' => [],
        'monthlyDues' => [],
        'attendanceRecords' => [],
        'auth' => [
            'adminPasswordHash' => DEFAULT_ADMIN_BCRYPT_HASH,
            'studentPasswordHashes' => [],
        ],
    ];
}

function normalizeLocalJsonDb(array $raw): array
{
    $defaults = buildDefaultSeedJsonDatabase();
    $settings = isset($raw['settings']) && is_array($raw['settings'])
        ? array_merge($defaults['settings'], $raw['settings'])
        : $defaults['settings'];

    $auth = isset($raw['auth']) && is_array($raw['auth']) ? $raw['auth'] : [];
    $studentHashes = isset($auth['studentPasswordHashes']) && is_array($auth['studentPasswordHashes'])
        ? $auth['studentPasswordHashes']
        : [];

    $adminHash = $auth['adminPasswordHash'] ?? $defaults['auth']['adminPasswordHash'];
    if (!is_string($adminHash) || $adminHash === '') {
        $adminHash = null;
    }

    return [
        'settings' => $settings,
        'students' => isset($raw['students']) && is_array($raw['students']) ? array_values($raw['students']) : [],
        'cashTransactions' => isset($raw['cashTransactions']) && is_array($raw['cashTransactions']) ? array_values($raw['cashTransactions']) : [],
        'monthlyDues' => isset($raw['monthlyDues']) && is_array($raw['monthlyDues']) ? array_values($raw['monthlyDues']) : [],
        'attendanceRecords' => isset($raw['attendanceRecords']) && is_array($raw['attendanceRecords']) ? array_values($raw['attendanceRecords']) : [],
        'auth' => [
            'adminPasswordHash' => $adminHash,
            'studentPasswordHashes' => $studentHashes,
        ],
    ];
}

function readJsonFileArray(string $path): ?array
{
    if (!is_file($path)) {
        return null;
    }
    $rawText = @file_get_contents($path);
    if ($rawText === false || trim($rawText) === '') {
        return null;
    }
    $decoded = json_decode($rawText, true);
    return is_array($decoded) ? $decoded : null;
}

function writeJsonFileAtomic(string $path, array $payload, string $fileLabel): void
{
    $encoded = json_encode($payload, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    if ($encoded === false) {
        throw new RuntimeException("Gagal mengodekan data {$fileLabel} ke JSON.");
    }

    $tmpPath = $path . '.tmp.' . getmypid();
    if (@file_put_contents($tmpPath, $encoded, LOCK_EX) !== false) {
        if (@rename($tmpPath, $path)) {
            return;
        }
        @unlink($tmpPath);
    }

    if (@file_put_contents($path, $encoded, LOCK_EX) !== false) {
        return;
    }

    throw new RuntimeException("Gagal menulis file data/{$fileLabel}. Pastikan folder data/ dan file tersebut memiliki izin tulis (chmod 755 / 644).");
}

function extractListFromDecoded(?array $decoded, string $wrapperKey): ?array
{
    if ($decoded === null) {
        return null;
    }
    if (isset($decoded[$wrapperKey]) && is_array($decoded[$wrapperKey])) {
        return array_values($decoded[$wrapperKey]);
    }
    // Dukung format array langsung ([...]) bila diedit manual
    if (array_keys($decoded) === range(0, count($decoded) - 1) || count($decoded) === 0) {
        if (!isset($decoded['settings']) && !isset($decoded['students'])) {
            return array_values($decoded);
        }
    }
    return null;
}

function loadLocalJsonDb(): array
{
    $paths = getSplitJsonDbPaths();
    if (!is_dir(DATA_DIR)) {
        @mkdir(DATA_DIR, 0755, true);
    }

    $legacyFallback = null;
    $getFallback = static function () use (&$legacyFallback, $paths): array {
        if ($legacyFallback !== null) {
            return $legacyFallback;
        }
        $legacyKelas = readJsonFileArray($paths['legacy_kelas_siswa']);
        $legacyDecoded = readJsonFileArray($paths['legacy']);
        if (is_array($legacyKelas) && isset($legacyKelas['settings']) && is_array($legacyKelas['students'] ?? null)) {
            $merged = [
                'settings' => $legacyKelas['settings'],
                'students' => $legacyKelas['students'],
                'auth' => $legacyKelas['auth'] ?? [],
                'cashTransactions' => is_array($legacyDecoded['cashTransactions'] ?? null) ? $legacyDecoded['cashTransactions'] : [],
                'monthlyDues' => is_array($legacyDecoded['monthlyDues'] ?? null) ? $legacyDecoded['monthlyDues'] : [],
                'attendanceRecords' => is_array($legacyDecoded['attendanceRecords'] ?? null) ? $legacyDecoded['attendanceRecords'] : [],
            ];
            $legacyFallback = normalizeLocalJsonDb($merged);
            return $legacyFallback;
        }
        if (is_array($legacyDecoded) && isset($legacyDecoded['settings']) && is_array($legacyDecoded['students'] ?? null)) {
            $legacyFallback = normalizeLocalJsonDb($legacyDecoded);
            return $legacyFallback;
        }
        $legacyFallback = buildDefaultSeedJsonDatabase();
        return $legacyFallback;
    };

    $canWriteDir = is_dir(DATA_DIR) && is_writable(DATA_DIR);

    // 1. Pengaturan kelas (pengaturan.json)
    $pengaturanDecoded = readJsonFileArray($paths['pengaturan']);
    if (!is_array($pengaturanDecoded) || !isset($pengaturanDecoded['settings']) || !is_array($pengaturanDecoded['settings'])) {
        $settingsData = $getFallback()['settings'];
        if ($canWriteDir) {
            $enc = json_encode(['settings' => $settingsData], JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
            if ($enc !== false) {
                @file_put_contents($paths['pengaturan'], $enc, LOCK_EX);
            }
        }
    } else {
        $settingsData = $pengaturanDecoded['settings'];
    }

    // 2. Data Admin (admin.json)
    $adminDecoded = readJsonFileArray($paths['admin']);
    if (!is_array($adminDecoded) || !array_key_exists('adminPasswordHash', $adminDecoded)) {
        $adminHash = $getFallback()['auth']['adminPasswordHash'] ?? DEFAULT_ADMIN_BCRYPT_HASH;
        if ($canWriteDir) {
            $enc = json_encode([
                'displayName' => (string) ($settingsData['homeroomTeacher'] ?? 'Wali Kelas'),
                'treasurerName' => (string) ($settingsData['treasurerName'] ?? 'Bendahara Kelas'),
                'adminPasswordHash' => $adminHash,
            ], JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
            if ($enc !== false) {
                @file_put_contents($paths['admin'], $enc, LOCK_EX);
            }
        }
    } else {
        $adminHash = $adminDecoded['adminPasswordHash'];
    }

    // 3. Data Siswa & kata sandi siswa (siswa.json)
    $siswaDecoded = readJsonFileArray($paths['siswa']);
    if (!is_array($siswaDecoded) || !isset($siswaDecoded['students']) || !is_array($siswaDecoded['students'])) {
        $fb = $getFallback();
        $studentsList = $fb['students'];
        $studentHashes = $fb['auth']['studentPasswordHashes'] ?? [];
        if ($canWriteDir) {
            $enc = json_encode([
                'students' => $studentsList,
                'studentPasswordHashes' => $studentHashes,
            ], JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
            if ($enc !== false) {
                @file_put_contents($paths['siswa'], $enc, LOCK_EX);
            }
        }
    } else {
        $studentsList = $siswaDecoded['students'];
        $studentHashes = isset($siswaDecoded['studentPasswordHashes']) && is_array($siswaDecoded['studentPasswordHashes'])
            ? $siswaDecoded['studentPasswordHashes']
            : [];
    }

    // 4. Pemasukan (memasukan.json) & Pengeluaran (pengeluaran.json)
    $memasukanRaw = extractListFromDecoded(readJsonFileArray($paths['memasukan']), 'cashTransactions');
    $pengeluaranRaw = extractListFromDecoded(readJsonFileArray($paths['pengeluaran']), 'cashTransactions');
    $legacyKas = extractListFromDecoded(readJsonFileArray($paths['kas_kelas']), 'cashTransactions');

    $memasukanList = [];
    $pengeluaranList = [];

    if ($memasukanRaw !== null || $pengeluaranRaw !== null) {
        $memasukanList = is_array($memasukanRaw) ? $memasukanRaw : [];
        $pengeluaranList = is_array($pengeluaranRaw) ? $pengeluaranRaw : [];
    } elseif ($legacyKas !== null) {
        foreach ($legacyKas as $t) {
            if (($t['type'] ?? '') === 'masuk') {
                $memasukanList[] = $t;
            } else {
                $pengeluaranList[] = $t;
            }
        }
    } else {
        $fbKas = $getFallback()['cashTransactions'];
        foreach ($fbKas as $t) {
            if (($t['type'] ?? '') === 'masuk') {
                $memasukanList[] = $t;
            } else {
                $pengeluaranList[] = $t;
            }
        }
    }

    if ($canWriteDir) {
        if (!is_file($paths['memasukan'])) {
            @file_put_contents($paths['memasukan'], json_encode(['cashTransactions' => $memasukanList], JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES), LOCK_EX);
        }
        if (!is_file($paths['pengeluaran'])) {
            @file_put_contents($paths['pengeluaran'], json_encode(['cashTransactions' => $pengeluaranList], JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES), LOCK_EX);
        }
    }

    $cashTransactionsList = array_merge($memasukanList, $pengeluaranList);

    // 5. Data Tagihan (tagihan.json)
    $tagihanList = extractListFromDecoded(readJsonFileArray($paths['tagihan']), 'monthlyDues');
    if ($tagihanList === null) {
        $tagihanList = $getFallback()['monthlyDues'];
        if ($canWriteDir) {
            $enc = json_encode(['monthlyDues' => $tagihanList], JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
            if ($enc !== false) {
                @file_put_contents($paths['tagihan'], $enc, LOCK_EX);
            }
        }
    }

    // 6. Data Absensi (absensi.json)
    $absensiList = extractListFromDecoded(readJsonFileArray($paths['absensi']), 'attendanceRecords');
    if ($absensiList === null) {
        $absensiList = $getFallback()['attendanceRecords'];
        if ($canWriteDir) {
            $enc = json_encode(['attendanceRecords' => $absensiList], JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
            if ($enc !== false) {
                @file_put_contents($paths['absensi'], $enc, LOCK_EX);
            }
        }
    }

    // Ensure helper JSON files exist
    foreach (['detail_bulan', 'hapus_pemasukan', 'hapus_pengeluaran', 'hapus_siswa', 'hapus_user', 'auth_sessions'] as $key) {
        if (!is_file($paths[$key]) && $canWriteDir) {
            $defaultPayload = $key === 'detail_bulan' ? [] : ['items' => []];
            @file_put_contents($paths[$key], json_encode($defaultPayload, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES), LOCK_EX);
        }
    }

    return normalizeLocalJsonDb([
        'settings' => $settingsData,
        'students' => $studentsList,
        'auth' => [
            'adminPasswordHash' => $adminHash,
            'studentPasswordHashes' => $studentHashes,
        ],
        'cashTransactions' => $cashTransactionsList,
        'monthlyDues' => $tagihanList,
        'attendanceRecords' => $absensiList,
    ]);
}

function saveLocalJsonDb(array $db, ?array $scopes = null): void
{
    if (!is_dir(DATA_DIR) && !@mkdir(DATA_DIR, 0755, true)) {
        throw new RuntimeException('Folder data/ tidak dapat dibuat. Pastikan izin direktori hosting memungkinkan pembuatan folder.');
    }

    $normalized = normalizeLocalJsonDb($db);
    $paths = getSplitJsonDbPaths();
    $targetScopes = $scopes ?? ['pengaturan', 'admin', 'siswa', 'memasukan', 'pengeluaran', 'tagihan', 'absensi', 'detail_bulan', 'hapus_pemasukan', 'hapus_pengeluaran', 'hapus_siswa', 'hapus_user', 'auth_sessions'];
    if (in_array('kas_kelas', $targetScopes, true)) {
        $targetScopes[] = 'memasukan';
        $targetScopes[] = 'pengeluaran';
    }

    if (in_array('pengaturan', $targetScopes, true)) {
        writeJsonFileAtomic($paths['pengaturan'], [
            'settings' => $normalized['settings'],
        ], 'pengaturan.json');
    }

    if (in_array('admin', $targetScopes, true)) {
        writeJsonFileAtomic($paths['admin'], [
            'displayName' => (string) ($normalized['settings']['homeroomTeacher'] ?? 'Wali Kelas'),
            'treasurerName' => (string) ($normalized['settings']['treasurerName'] ?? 'Bendahara Kelas'),
            'adminPasswordHash' => $normalized['auth']['adminPasswordHash'] ?? null,
        ], 'admin.json');
    }

    if (in_array('siswa', $targetScopes, true)) {
        writeJsonFileAtomic($paths['siswa'], [
            'students' => $normalized['students'],
            'studentPasswordHashes' => $normalized['auth']['studentPasswordHashes'] ?? [],
        ], 'siswa.json');
    }

    if (in_array('memasukan', $targetScopes, true)) {
        $masukList = [];
        foreach ($normalized['cashTransactions'] as $t) {
            if (($t['type'] ?? '') === 'masuk') {
                $masukList[] = $t;
            }
        }
        writeJsonFileAtomic($paths['memasukan'], [
            'cashTransactions' => $masukList,
        ], 'memasukan.json');
    }

    if (in_array('pengeluaran', $targetScopes, true)) {
        $keluarList = [];
        foreach ($normalized['cashTransactions'] as $t) {
            if (($t['type'] ?? '') === 'keluar') {
                $keluarList[] = $t;
            }
        }
        writeJsonFileAtomic($paths['pengeluaran'], [
            'cashTransactions' => $keluarList,
        ], 'pengeluaran.json');
    }

    if ((in_array('memasukan', $targetScopes, true) || in_array('pengeluaran', $targetScopes, true)) && is_file($paths['kas_kelas'])) {
        writeJsonFileAtomic($paths['kas_kelas'], [
            'cashTransactions' => $normalized['cashTransactions'],
        ], 'kas_kelas.json');
    }

    if (in_array('tagihan', $targetScopes, true)) {
        writeJsonFileAtomic($paths['tagihan'], [
            'monthlyDues' => $normalized['monthlyDues'],
        ], 'tagihan.json');
    }

    if (in_array('absensi', $targetScopes, true)) {
        writeJsonFileAtomic($paths['absensi'], [
            'attendanceRecords' => $normalized['attendanceRecords'],
        ], 'absensi.json');
    }
}

function appendJsonArchiveEntry(string $pathKey, string $listKey, array $entry): void
{
    appendJsonArchiveEntries($pathKey, $listKey, [$entry]);
}

function appendJsonArchiveEntries(string $pathKey, string $listKey, array $entries): void
{
    if (count($entries) === 0) {
        return;
    }
    $paths = getSplitJsonDbPaths();
    $filePath = $paths[$pathKey] ?? null;
    if ($filePath === null) {
        return;
    }
    $existing = readJsonFileArray($filePath);
    $list = [];
    if (is_array($existing)) {
        if (isset($existing[$listKey]) && is_array($existing[$listKey])) {
            $list = array_values($existing[$listKey]);
        } elseif (isset($existing['items']) && is_array($existing['items'])) {
            $list = array_values($existing['items']);
        }
    }
    $byId = [];
    $withoutId = [];
    foreach (array_merge($list, $entries) as $item) {
        if (is_array($item) && isset($item['id']) && is_string($item['id']) && trim($item['id']) !== '') {
            $byId[$item['id']] = $item;
        } else {
            $withoutId[] = $item;
        }
    }
    writeJsonFileAtomic($filePath, [$listKey => array_merge($withoutId, array_values($byId))], basename($filePath));
}

function repoRecordAuthSession(?PDO $pdo, string $action, array $user): void
{
    $now = isoNow();
    try {
        if ($pdo instanceof PDO) {
            $stmt = $pdo->prepare('INSERT INTO auth_sessions (action, user_json, logged_at) VALUES (?, ?, ?)');
            $stmt->execute([$action, json_encode($user, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES), $now]);
            return;
        }
        appendJsonArchiveEntry('auth_sessions', 'sessions', [
            'action' => $action,
            'user' => $user,
            'loggedAt' => $now,
        ]);
    } catch (Throwable $e) {
        // Abaikan jika log sesi gagal
    }
}

// =========================================================================
// MAPPER ROW MYSQL -> API JSON
// =========================================================================

function getSettingsRow(PDO $pdo): array
{
    $row = $pdo->query('SELECT * FROM class_settings WHERE id = 1 LIMIT 1')->fetch();
    if (!$row) {
        $row = $pdo->query('SELECT * FROM class_settings LIMIT 1')->fetch();
    }
    if (!$row) {
        importSeedSqlDump($pdo);
        $row = $pdo->query('SELECT * FROM class_settings LIMIT 1')->fetch();
    }
    if (!$row) {
        throw new RuntimeException('Data pengaturan kelas belum tersedia di database.');
    }
    return $row;
}

function mapSettingsRow(array $row): array
{
    $result = [
        'className' => (string) $row['class_name'],
        'schoolName' => (string) $row['school_name'],
        'academicYear' => (string) $row['academic_year'],
        'homeroomTeacher' => (string) $row['homeroom_teacher'],
        'treasurerName' => (string) $row['treasurer_name'],
        'monthlyDueAmount' => (int) $row['monthly_due_amount'],
        'dueDayOfMonth' => (int) $row['due_day_of_month'],
        'reminderTemplate' => (string) $row['reminder_template'],
    ];
    if (!empty($row['homeroom_avatar_url'])) {
        $result['homeroomAvatarUrl'] = (string) $row['homeroom_avatar_url'];
    }
    if (!empty($row['school_logo_url'])) {
        $result['schoolLogoUrl'] = (string) $row['school_logo_url'];
    }
    if (!empty($row['website_icon_url'])) {
        $result['websiteIconUrl'] = (string) $row['website_icon_url'];
    }
    return $result;
}

function mapStudentRow(array $row): array
{
    $student = [
        'id' => (string) $row['id'],
        'absenNo' => (int) $row['absen_no'],
        'nis' => (string) $row['nis'],
        'name' => (string) $row['name'],
        'gender' => (string) $row['gender'],
        'phone' => (string) ($row['phone'] ?? ''),
        'parentPhone' => (string) ($row['parent_phone'] ?? ''),
    ];
    if (!empty($row['role'])) {
        $student['role'] = (string) $row['role'];
    }
    if (!empty($row['avatar_url'])) {
        $student['avatarUrl'] = (string) $row['avatar_url'];
    }
    $student['hasPassword'] = !empty($row['password_hash']);
    return $student;
}

function mapCashRow(array $row): array
{
    $tx = [
        'id' => (string) $row['id'],
        'date' => (string) $row['date'],
        'type' => (string) $row['type'],
        'category' => (string) $row['category'],
        'description' => (string) $row['description'],
        'amount' => (int) $row['amount'],
        'recordedBy' => (string) $row['recorded_by'],
        'createdAt' => (string) $row['created_at'],
    ];
    if (!empty($row['student_id'])) {
        $tx['studentId'] = (string) $row['student_id'];
    }
    if (!empty($row['due_month'])) {
        $tx['dueMonth'] = (string) $row['due_month'];
    }
    if ($row['due_week'] !== null && $row['due_week'] !== '') {
        $tx['dueWeek'] = (int) $row['due_week'];
    }
    return $tx;
}

function mapDueRow(array $row): array
{
    $paidWeeksRaw = json_decode((string) ($row['paid_weeks'] ?? '[]'), true);
    $paidWeeks = is_array($paidWeeksRaw) ? array_values(array_map('intval', $paidWeeksRaw)) : [];

    $due = [
        'id' => (string) $row['id'],
        'month' => (string) $row['month'],
        'studentId' => (string) $row['student_id'],
        'amount' => (int) $row['amount'],
        'status' => (string) $row['status'],
        'paidWeeks' => $paidWeeks,
        'reminderCount' => (int) ($row['reminder_count'] ?? 0),
    ];
    if (!empty($row['paid_at'])) {
        $due['paidAt'] = (string) $row['paid_at'];
    }
    if (!empty($row['last_reminded_at'])) {
        $due['lastRemindedAt'] = (string) $row['last_reminded_at'];
    }
    if (!empty($row['note'])) {
        $due['note'] = (string) $row['note'];
    }
    return $due;
}

function mapAttendanceRow(array $row): array
{
    $att = [
        'id' => (string) $row['id'],
        'date' => (string) $row['date'],
        'studentId' => (string) $row['student_id'],
        'status' => (string) $row['status'],
        'recordedAt' => (string) $row['recorded_at'],
    ];
    if (!empty($row['reason'])) {
        $att['reason'] = (string) $row['reason'];
    }
    if (!empty($row['proof_url'])) {
        $att['proofUrl'] = (string) $row['proof_url'];
    }
    if (!empty($row['proof_file_name'])) {
        $att['proofFileName'] = (string) $row['proof_file_name'];
    }
    if (!empty($row['proof_mime_type'])) {
        $att['proofMimeType'] = (string) $row['proof_mime_type'];
    }
    return $att;
}

// =========================================================================
// REPOSITORY TERPADU (MYSQL ATAU LOCAL JSON)
// =========================================================================

function repoVerifyStudentExists(?PDO $pdo, string $studentId): bool
{
    if ($pdo instanceof PDO) {
        $stmt = $pdo->prepare('SELECT id FROM students WHERE id = ? LIMIT 1');
        $stmt->execute([$studentId]);
        return (bool) $stmt->fetch();
    }
    $db = loadLocalJsonDb();
    foreach ($db['students'] as $s) {
        if (($s['id'] ?? '') === $studentId) {
            return true;
        }
    }
    return false;
}

function repoGetSettingsWithAuth(?PDO $pdo): array
{
    if ($pdo instanceof PDO) {
        $row = getSettingsRow($pdo);
        $settings = mapSettingsRow($row);
        return [
            'settings' => $settings,
            'adminPasswordHash' => !empty($row['admin_password_hash']) ? (string) $row['admin_password_hash'] : null,
        ];
    }
    $db = loadLocalJsonDb();
    $adminHash = $db['auth']['adminPasswordHash'] ?? null;
    return [
        'settings' => $db['settings'],
        'adminPasswordHash' => is_string($adminHash) && $adminHash !== '' ? $adminHash : null,
    ];
}

function repoSetAdminPasswordHash(?PDO $pdo, string $hash): void
{
    if ($pdo instanceof PDO) {
        $current = getSettingsRow($pdo);
        $stmt = $pdo->prepare('UPDATE class_settings SET admin_password_hash = ? WHERE id = ?');
        $stmt->execute([$hash, (int) $current['id']]);
        return;
    }
    $db = loadLocalJsonDb();
    $db['auth']['adminPasswordHash'] = $hash;
    saveLocalJsonDb($db, ['admin']);
}

function repoUpdateSettings(?PDO $pdo, array $newSettings): array
{
    if ($pdo instanceof PDO) {
        $current = getSettingsRow($pdo);
        $stmt = $pdo->prepare(
            'UPDATE class_settings SET class_name = ?, school_name = ?, academic_year = ?, homeroom_teacher = ?, homeroom_avatar_url = ?, treasurer_name = ?, monthly_due_amount = ?, due_day_of_month = ?, reminder_template = ?, school_logo_url = ?, website_icon_url = ? WHERE id = ?'
        );
        $stmt->execute([
            $newSettings['className'],
            $newSettings['schoolName'],
            $newSettings['academicYear'],
            $newSettings['homeroomTeacher'],
            $newSettings['homeroomAvatarUrl'] ?? null,
            $newSettings['treasurerName'],
            $newSettings['monthlyDueAmount'],
            $newSettings['dueDayOfMonth'],
            $newSettings['reminderTemplate'],
            $newSettings['schoolLogoUrl'] ?? null,
            $newSettings['websiteIconUrl'] ?? null,
            (int) $current['id'],
        ]);
        return mapSettingsRow(getSettingsRow($pdo));
    }

    $db = loadLocalJsonDb();
    $clean = [
        'className' => $newSettings['className'],
        'schoolName' => $newSettings['schoolName'],
        'academicYear' => $newSettings['academicYear'],
        'homeroomTeacher' => $newSettings['homeroomTeacher'],
        'treasurerName' => $newSettings['treasurerName'],
        'monthlyDueAmount' => (int) $newSettings['monthlyDueAmount'],
        'dueDayOfMonth' => (int) $newSettings['dueDayOfMonth'],
        'reminderTemplate' => $newSettings['reminderTemplate'],
    ];
    if (!empty($newSettings['homeroomAvatarUrl'])) {
        $clean['homeroomAvatarUrl'] = (string) $newSettings['homeroomAvatarUrl'];
    }
    if (!empty($newSettings['schoolLogoUrl'])) {
        $clean['schoolLogoUrl'] = (string) $newSettings['schoolLogoUrl'];
    }
    if (!empty($newSettings['websiteIconUrl'])) {
        $clean['websiteIconUrl'] = (string) $newSettings['websiteIconUrl'];
    }
    $db['settings'] = $clean;
    saveLocalJsonDb($db, ['pengaturan', 'admin']);
    return $clean;
}

function repoFindStudentByNis(?PDO $pdo, string $nis): ?array
{
    if ($pdo instanceof PDO) {
        $stmt = $pdo->prepare('SELECT * FROM students WHERE nis = ? LIMIT 1');
        $stmt->execute([$nis]);
        $row = $stmt->fetch();
        if (!$row) {
            return null;
        }
        $student = mapStudentRow($row);
        $student['passwordHash'] = !empty($row['password_hash']) ? (string) $row['password_hash'] : null;
        return $student;
    }

    $db = loadLocalJsonDb();
    $hashes = $db['auth']['studentPasswordHashes'] ?? [];
    foreach ($db['students'] as $s) {
        if (trim((string) ($s['nis'] ?? '')) === $nis) {
            $sid = (string) $s['id'];
            $s['passwordHash'] = isset($hashes[$sid]) && is_string($hashes[$sid]) && $hashes[$sid] !== ''
                ? $hashes[$sid]
                : null;
            return $s;
        }
    }
    return null;
}

function repoFindStudentById(?PDO $pdo, string $id): ?array
{
    if ($pdo instanceof PDO) {
        $stmt = $pdo->prepare('SELECT * FROM students WHERE id = ? LIMIT 1');
        $stmt->execute([$id]);
        $row = $stmt->fetch();
        if (!$row) {
            return null;
        }
        $student = mapStudentRow($row);
        $student['passwordHash'] = !empty($row['password_hash']) ? (string) $row['password_hash'] : null;
        return $student;
    }

    $db = loadLocalJsonDb();
    $hashes = $db['auth']['studentPasswordHashes'] ?? [];
    foreach ($db['students'] as $s) {
        if (($s['id'] ?? '') === $id) {
            $s['passwordHash'] = isset($hashes[$id]) && is_string($hashes[$id]) && $hashes[$id] !== ''
                ? $hashes[$id]
                : null;
            return $s;
        }
    }
    return null;
}

function repoSetStudentPasswordHash(?PDO $pdo, string $studentId, ?string $hash): void
{
    $now = isoNow();
    if ($pdo instanceof PDO) {
        if ($hash === null || $hash === '') {
            $sStmt = $pdo->prepare('SELECT id, nis, name FROM students WHERE id = ? LIMIT 1');
            $sStmt->execute([$studentId]);
            $sRow = $sStmt->fetch();
            if ($sRow) {
                $resetId = 'rst-' . $studentId . '-' . time();
                $resetPayload = json_encode(['studentId' => $studentId, 'nis' => $sRow['nis'], 'name' => $sRow['name'], 'action' => 'reset_password'], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
                $logStmt = $pdo->prepare('INSERT INTO hapus_user (id, payload_json, deleted_at) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE payload_json = ?, deleted_at = ?');
                $logStmt->execute([
                    $resetId,
                    $resetPayload,
                    $now,
                    $resetPayload,
                    $now,
                ]);
            }
        }
        $upd = $pdo->prepare('UPDATE students SET password_hash = ? WHERE id = ?');
        $upd->execute([$hash, $studentId]);
        return;
    }

    $db = loadLocalJsonDb();
    if ($hash === null || $hash === '') {
        foreach ($db['students'] as $s) {
            if (($s['id'] ?? '') === $studentId) {
                appendJsonArchiveEntry('hapus_user', 'deletedUsers', [
                    'id' => 'rst-' . $studentId . '-' . time(),
                    'studentId' => $studentId,
                    'nis' => $s['nis'] ?? '',
                    'name' => $s['name'] ?? '',
                    'action' => 'reset_password',
                    'deletedAt' => $now,
                ]);
                break;
            }
        }
        unset($db['auth']['studentPasswordHashes'][$studentId]);
    } else {
        $db['auth']['studentPasswordHashes'][$studentId] = $hash;
    }
    saveLocalJsonDb($db, ['siswa']);
}

function repoGetBootstrapData(?PDO $pdo): array
{
    if ($pdo instanceof PDO) {
        $settingsRow = getSettingsRow($pdo);
        $studentRows = $pdo->query('SELECT * FROM students ORDER BY absen_no ASC')->fetchAll();
        $masukRows = $pdo->query('SELECT * FROM memasukan')->fetchAll();
        $keluarRows = $pdo->query('SELECT * FROM pengeluaran')->fetchAll();
        $cashRows = array_merge($masukRows, $keluarRows);
        $dueRows = $pdo->query('SELECT * FROM monthly_dues')->fetchAll();
        $attRows = $pdo->query('SELECT * FROM attendance_records')->fetchAll();

        return [
            'settings' => mapSettingsRow($settingsRow),
            'students' => array_map('mapStudentRow', $studentRows),
            'cashTransactions' => array_map('mapCashRow', $cashRows),
            'monthlyDues' => array_map('mapDueRow', $dueRows),
            'attendanceRecords' => array_map('mapAttendanceRow', $attRows),
        ];
    }

    $db = loadLocalJsonDb();
    $hashes = $db['auth']['studentPasswordHashes'] ?? [];
    $students = array_map(static function (array $s) use ($hashes): array {
        $sid = (string) ($s['id'] ?? '');
        $s['hasPassword'] = !empty($hashes[$sid]);
        return $s;
    }, $db['students']);
    usort($students, static function (array $a, array $b): int {
        return ((int) ($a['absenNo'] ?? 0)) <=> ((int) ($b['absenNo'] ?? 0));
    });

    return [
        'settings' => $db['settings'],
        'students' => $students,
        'cashTransactions' => $db['cashTransactions'],
        'monthlyDues' => $db['monthlyDues'],
        'attendanceRecords' => $db['attendanceRecords'],
    ];
}

function repoGetAllCashTransactions(?PDO $pdo): array
{
    if ($pdo instanceof PDO) {
        $masuk = array_map('mapCashRow', $pdo->query('SELECT * FROM memasukan')->fetchAll());
        $keluar = array_map('mapCashRow', $pdo->query('SELECT * FROM pengeluaran')->fetchAll());
        return array_merge($masuk, $keluar);
    }
    $db = loadLocalJsonDb();
    return $db['cashTransactions'];
}

function repoCreateCashTransaction(?PDO $pdo, array $tx): array
{
    if ($pdo instanceof PDO) {
        $table = ($tx['type'] ?? 'masuk') === 'masuk' ? 'memasukan' : 'pengeluaran';
        $stmt = $pdo->prepare(
            "INSERT INTO {$table} (id, date, type, category, description, amount, student_id, due_month, due_week, recorded_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
        );
        $stmt->execute([
            $tx['id'],
            $tx['date'],
            $tx['type'],
            $tx['category'],
            $tx['description'],
            (int) $tx['amount'],
            $tx['studentId'] ?? null,
            $tx['dueMonth'] ?? null,
            $tx['dueWeek'] ?? null,
            $tx['recordedBy'],
            $tx['createdAt'],
        ]);
        $row = $pdo->prepare("SELECT * FROM {$table} WHERE id = ? LIMIT 1");
        $row->execute([$tx['id']]);
        $fetched = $row->fetch();
        return is_array($fetched) ? mapCashRow($fetched) : $tx;
    }

    $db = loadLocalJsonDb();
    $clean = [
        'id' => $tx['id'],
        'date' => $tx['date'],
        'type' => $tx['type'],
        'category' => $tx['category'],
        'description' => $tx['description'],
        'amount' => (int) $tx['amount'],
        'recordedBy' => $tx['recordedBy'],
        'createdAt' => $tx['createdAt'],
    ];
    if (!empty($tx['studentId'])) {
        $clean['studentId'] = $tx['studentId'];
    }
    if (!empty($tx['dueMonth'])) {
        $clean['dueMonth'] = $tx['dueMonth'];
    }
    if (isset($tx['dueWeek']) && is_int($tx['dueWeek'])) {
        $clean['dueWeek'] = $tx['dueWeek'];
    }
    $db['cashTransactions'][] = $clean;
    saveLocalJsonDb($db, [$tx['type'] === 'masuk' ? 'memasukan' : 'pengeluaran']);
    return $clean;
}

function repoDeleteCashTransaction(?PDO $pdo, string $id): bool
{
    $now = isoNow();
    if ($pdo instanceof PDO) {
        $mFind = $pdo->prepare('SELECT * FROM memasukan WHERE id = ? LIMIT 1');
        $mFind->execute([$id]);
        $mRow = $mFind->fetch();
        if ($mRow) {
            $mapped = mapCashRow($mRow);
            $mapped['deletedAt'] = $now;
            $payloadJson = json_encode($mapped, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
            $arch = $pdo->prepare('INSERT INTO hapus_pemasukan (id, payload_json, deleted_at) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE payload_json = ?, deleted_at = ?');
            $arch->execute([$id, $payloadJson, $now, $payloadJson, $now]);
            $stmt = $pdo->prepare('DELETE FROM memasukan WHERE id = ?');
            $stmt->execute([$id]);
            return $stmt->rowCount() > 0;
        }

        $kFind = $pdo->prepare('SELECT * FROM pengeluaran WHERE id = ? LIMIT 1');
        $kFind->execute([$id]);
        $kRow = $kFind->fetch();
        if ($kRow) {
            $mapped = mapCashRow($kRow);
            $mapped['deletedAt'] = $now;
            $payloadJson = json_encode($mapped, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
            $arch = $pdo->prepare('INSERT INTO hapus_pengeluaran (id, payload_json, deleted_at) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE payload_json = ?, deleted_at = ?');
            $arch->execute([$id, $payloadJson, $now, $payloadJson, $now]);
            $stmt = $pdo->prepare('DELETE FROM pengeluaran WHERE id = ?');
            $stmt->execute([$id]);
            return $stmt->rowCount() > 0;
        }
        return false;
    }

    $db = loadLocalJsonDb();
    $foundTx = null;
    $remaining = [];
    foreach ($db['cashTransactions'] as $tx) {
        if (($tx['id'] ?? '') === $id && $foundTx === null) {
            $foundTx = $tx;
        } else {
            $remaining[] = $tx;
        }
    }
    if ($foundTx === null) {
        return false;
    }
    $db['cashTransactions'] = $remaining;
    $archiveEntry = $foundTx;
    $archiveEntry['deletedAt'] = $now;
    if (($foundTx['type'] ?? 'masuk') === 'masuk') {
        appendJsonArchiveEntry('hapus_pemasukan', 'deletedTransactions', $archiveEntry);
        saveLocalJsonDb($db, ['memasukan']);
    } else {
        appendJsonArchiveEntry('hapus_pengeluaran', 'deletedTransactions', $archiveEntry);
        saveLocalJsonDb($db, ['pengeluaran']);
    }
    return true;
}

function repoDeleteAllCashTransactions(?PDO $pdo): array
{
    $now = isoNow();
    if ($pdo instanceof PDO) {
        $masukRows = $pdo->query('SELECT * FROM memasukan')->fetchAll();
        $keluarRows = $pdo->query('SELECT * FROM pengeluaran')->fetchAll();

        $archMasuk = $pdo->prepare('INSERT INTO hapus_pemasukan (id, payload_json, deleted_at) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE payload_json = ?, deleted_at = ?');
        foreach ($masukRows as $mRow) {
            $mapped = mapCashRow($mRow);
            $mapped['deletedAt'] = $now;
            $payloadJson = json_encode($mapped, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
            $archMasuk->execute([(string) $mapped['id'], $payloadJson, $now, $payloadJson, $now]);
        }

        $archKeluar = $pdo->prepare('INSERT INTO hapus_pengeluaran (id, payload_json, deleted_at) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE payload_json = ?, deleted_at = ?');
        foreach ($keluarRows as $kRow) {
            $mapped = mapCashRow($kRow);
            $mapped['deletedAt'] = $now;
            $payloadJson = json_encode($mapped, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
            $archKeluar->execute([(string) $mapped['id'], $payloadJson, $now, $payloadJson, $now]);
        }

        $pdo->exec('DELETE FROM memasukan');
        $pdo->exec('DELETE FROM pengeluaran');

        $masukCount = count($masukRows);
        $keluarCount = count($keluarRows);
        return [
            'deletedCount' => $masukCount + $keluarCount,
            'deletedMasukCount' => $masukCount,
            'deletedKeluarCount' => $keluarCount,
        ];
    }

    $db = loadLocalJsonDb();
    $masukArchive = [];
    $keluarArchive = [];
    foreach ($db['cashTransactions'] as $tx) {
        $entry = $tx;
        $entry['deletedAt'] = $now;
        if (($tx['type'] ?? 'masuk') === 'masuk') {
            $masukArchive[] = $entry;
        } else {
            $keluarArchive[] = $entry;
        }
    }
    if (count($masukArchive) > 0) {
        appendJsonArchiveEntries('hapus_pemasukan', 'deletedTransactions', $masukArchive);
    }
    if (count($keluarArchive) > 0) {
        appendJsonArchiveEntries('hapus_pengeluaran', 'deletedTransactions', $keluarArchive);
    }
    $db['cashTransactions'] = [];
    saveLocalJsonDb($db, ['memasukan', 'pengeluaran']);

    $masukCount = count($masukArchive);
    $keluarCount = count($keluarArchive);
    return [
        'deletedCount' => $masukCount + $keluarCount,
        'deletedMasukCount' => $masukCount,
        'deletedKeluarCount' => $keluarCount,
    ];
}

function ensureMonthDuesExist(?PDO $pdo, string $month): array
{
    if ($pdo instanceof PDO) {
        $settingsRow = getSettingsRow($pdo);
        $studentIds = $pdo->query('SELECT id FROM students')->fetchAll(PDO::FETCH_COLUMN);

        $stmt = $pdo->prepare('SELECT student_id FROM monthly_dues WHERE month = ?');
        $stmt->execute([$month]);
        $existingIds = array_flip($stmt->fetchAll(PDO::FETCH_COLUMN));

        $insertStmt = $pdo->prepare(
            'INSERT IGNORE INTO monthly_dues (id, month, student_id, amount, status, paid_weeks, reminder_count) VALUES (?, ?, ?, ?, ?, ?, 0)'
        );
        foreach ($studentIds as $sid) {
            if (!isset($existingIds[$sid])) {
                $insertStmt->execute([
                    "due-{$month}-{$sid}",
                    $month,
                    $sid,
                    (int) $settingsRow['monthly_due_amount'],
                    'belum_lunas',
                    '[]',
                ]);
            }
        }

        $fetchStmt = $pdo->prepare('SELECT * FROM monthly_dues WHERE month = ?');
        $fetchStmt->execute([$month]);
        return array_map('mapDueRow', $fetchStmt->fetchAll());
    }

    $db = loadLocalJsonDb();
    $existingByStudent = [];
    foreach ($db['monthlyDues'] as $due) {
        if (($due['month'] ?? '') === $month) {
            $existingByStudent[(string) $due['studentId']] = true;
        }
    }

    $defaultAmount = (int) ($db['settings']['monthlyDueAmount'] ?? 20000);
    $changed = false;
    foreach ($db['students'] as $s) {
        $sid = (string) $s['id'];
        if (!isset($existingByStudent[$sid])) {
            $db['monthlyDues'][] = [
                'id' => "due-{$month}-{$sid}",
                'month' => $month,
                'studentId' => $sid,
                'amount' => $defaultAmount,
                'status' => 'belum_lunas',
                'paidWeeks' => [],
                'reminderCount' => 0,
            ];
            $changed = true;
        }
    }
    if ($changed) {
        saveLocalJsonDb($db, ['tagihan']);
    }

    return array_values(array_filter(
        $db['monthlyDues'],
        static fn (array $due): bool => ($due['month'] ?? '') === $month
    ));
}

function repoGetDueById(?PDO $pdo, string $dueId): ?array
{
    if ($pdo instanceof PDO) {
        $stmt = $pdo->prepare('SELECT * FROM monthly_dues WHERE id = ? LIMIT 1');
        $stmt->execute([$dueId]);
        $row = $stmt->fetch();
        return $row ? mapDueRow($row) : null;
    }

    $db = loadLocalJsonDb();
    foreach ($db['monthlyDues'] as $due) {
        if (($due['id'] ?? '') === $dueId) {
            return $due;
        }
    }
    return null;
}

function repoUpdateMonthlyDue(?PDO $pdo, string $dueId, array $fields): ?array
{
    if ($pdo instanceof PDO) {
        $setParts = [];
        $params = [];
        if (array_key_exists('amount', $fields)) {
            $setParts[] = 'amount = ?';
            $params[] = (int) $fields['amount'];
        }
        if (array_key_exists('status', $fields)) {
            $setParts[] = 'status = ?';
            $params[] = (string) $fields['status'];
        }
        if (array_key_exists('paidWeeks', $fields)) {
            $setParts[] = 'paid_weeks = ?';
            $params[] = json_encode($fields['paidWeeks']);
        }
        if (array_key_exists('paidAt', $fields)) {
            $setParts[] = 'paid_at = ?';
            $params[] = $fields['paidAt'];
        }
        if (count($setParts) > 0) {
            $params[] = $dueId;
            $stmt = $pdo->prepare('UPDATE monthly_dues SET ' . implode(', ', $setParts) . ' WHERE id = ?');
            $stmt->execute($params);
        }
        return repoGetDueById($pdo, $dueId);
    }

    $db = loadLocalJsonDb();
    $updated = null;
    foreach ($db['monthlyDues'] as $idx => $due) {
        if (($due['id'] ?? '') === $dueId) {
            if (array_key_exists('amount', $fields)) {
                $due['amount'] = (int) $fields['amount'];
            }
            if (array_key_exists('status', $fields)) {
                $due['status'] = (string) $fields['status'];
            }
            if (array_key_exists('paidWeeks', $fields)) {
                $due['paidWeeks'] = array_values(array_map('intval', (array) $fields['paidWeeks']));
            }
            if (array_key_exists('paidAt', $fields)) {
                if ($fields['paidAt'] === null || $fields['paidAt'] === '') {
                    unset($due['paidAt']);
                } else {
                    $due['paidAt'] = (string) $fields['paidAt'];
                }
            }
            $db['monthlyDues'][$idx] = $due;
            $updated = $due;
            break;
        }
    }
    if ($updated !== null) {
        saveLocalJsonDb($db, ['tagihan']);
    }
    return $updated;
}

function repoRemindMonthlyDues(?PDO $pdo, string $month, ?array $targetSet, int $monthlyDueAmount): array
{
    $now = isoNow();
    $allCash = repoGetAllCashTransactions($pdo);

    if ($pdo instanceof PDO) {
        $dueStmt = $pdo->prepare('SELECT * FROM monthly_dues WHERE month = ?');
        $dueStmt->execute([$month]);
        $monthDues = $dueStmt->fetchAll();

        $updatedDues = [];
        $updStmt = $pdo->prepare('UPDATE monthly_dues SET last_reminded_at = ?, reminder_count = ? WHERE id = ?');
        $fetchOneStmt = $pdo->prepare('SELECT * FROM monthly_dues WHERE id = ? LIMIT 1');

        foreach ($monthDues as $due) {
            if ($targetSet !== null && !isset($targetSet[$due['student_id']])) {
                continue;
            }
            $derived = deriveStudentMonthPaymentFromCash(
                (string) $due['student_id'],
                $month,
                $monthlyDueAmount,
                $allCash
            );
            if ($derived['status'] !== 'belum_lunas') {
                continue;
            }
            $nextCount = ((int) $due['reminder_count']) + 1;
            $updStmt->execute([$now, $nextCount, $due['id']]);
            $fetchOneStmt->execute([$due['id']]);
            $fetchedDue = $fetchOneStmt->fetch();
            if (is_array($fetchedDue)) {
                $updatedDues[] = mapDueRow($fetchedDue);
            }
        }
        return $updatedDues;
    }

    $db = loadLocalJsonDb();
    $updatedDues = [];
    foreach ($db['monthlyDues'] as $idx => $due) {
        if (($due['month'] ?? '') !== $month) {
            continue;
        }
        $sid = (string) ($due['studentId'] ?? '');
        if ($targetSet !== null && !isset($targetSet[$sid])) {
            continue;
        }
        $derived = deriveStudentMonthPaymentFromCash($sid, $month, $monthlyDueAmount, $allCash);
        if ($derived['status'] !== 'belum_lunas') {
            continue;
        }
        $due['lastRemindedAt'] = $now;
        $due['reminderCount'] = ((int) ($due['reminderCount'] ?? 0)) + 1;
        $db['monthlyDues'][$idx] = $due;
        $updatedDues[] = $due;
    }
    if (count($updatedDues) > 0) {
        saveLocalJsonDb($db, ['tagihan']);
    }
    return $updatedDues;
}

function repoGetAttendanceById(?PDO $pdo, string $id): ?array
{
    if ($pdo instanceof PDO) {
        $stmt = $pdo->prepare('SELECT * FROM attendance_records WHERE id = ? LIMIT 1');
        $stmt->execute([$id]);
        $row = $stmt->fetch();
        return $row ? mapAttendanceRow($row) : null;
    }

    $db = loadLocalJsonDb();
    foreach ($db['attendanceRecords'] as $rec) {
        if (($rec['id'] ?? '') === $id) {
            return $rec;
        }
    }
    return null;
}

function repoUpsertAttendance(?PDO $pdo, array $record): array
{
    if ($pdo instanceof PDO) {
        $upsert = $pdo->prepare(
            'INSERT INTO attendance_records (id, date, student_id, status, reason, proof_url, proof_file_name, proof_mime_type, recorded_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
             ON DUPLICATE KEY UPDATE
               date = ?,
               student_id = ?,
               status = ?,
               reason = ?,
               proof_url = ?,
               proof_file_name = ?,
               proof_mime_type = ?,
               recorded_at = ?'
        );
        $upsert->execute([
            $record['id'],
            $record['date'],
            $record['studentId'],
            $record['status'],
            $record['reason'] ?? null,
            $record['proofUrl'] ?? null,
            $record['proofFileName'] ?? null,
            $record['proofMimeType'] ?? null,
            $record['recordedAt'],
            $record['date'],
            $record['studentId'],
            $record['status'],
            $record['reason'] ?? null,
            $record['proofUrl'] ?? null,
            $record['proofFileName'] ?? null,
            $record['proofMimeType'] ?? null,
            $record['recordedAt'],
        ]);
        return repoGetAttendanceById($pdo, $record['id']) ?? $record;
    }

    $db = loadLocalJsonDb();
    $clean = [
        'id' => $record['id'],
        'date' => $record['date'],
        'studentId' => $record['studentId'],
        'status' => $record['status'],
        'recordedAt' => $record['recordedAt'],
    ];
    if (!empty($record['reason'])) {
        $clean['reason'] = $record['reason'];
    }
    if (!empty($record['proofUrl'])) {
        $clean['proofUrl'] = $record['proofUrl'];
    }
    if (!empty($record['proofFileName'])) {
        $clean['proofFileName'] = $record['proofFileName'];
    }
    if (!empty($record['proofMimeType'])) {
        $clean['proofMimeType'] = $record['proofMimeType'];
    }

    $replaced = false;
    foreach ($db['attendanceRecords'] as $idx => $existing) {
        if (($existing['id'] ?? '') === $record['id']) {
            $db['attendanceRecords'][$idx] = $clean;
            $replaced = true;
            break;
        }
    }
    if (!$replaced) {
        $db['attendanceRecords'][] = $clean;
    }
    saveLocalJsonDb($db, ['absensi']);
    return $clean;
}

function repoBulkMarkPresent(?PDO $pdo, string $date): array
{
    $now = isoNow();
    if ($pdo instanceof PDO) {
        $studentIds = $pdo->query('SELECT id FROM students')->fetchAll(PDO::FETCH_COLUMN);
        $exStmt = $pdo->prepare('SELECT student_id FROM attendance_records WHERE date = ?');
        $exStmt->execute([$date]);
        $existingSet = array_flip($exStmt->fetchAll(PDO::FETCH_COLUMN));

        $created = [];
        $insStmt = $pdo->prepare(
            'INSERT IGNORE INTO attendance_records (id, date, student_id, status, recorded_at) VALUES (?, ?, ?, ?, ?)'
        );
        $fetchStmt = $pdo->prepare('SELECT * FROM attendance_records WHERE id = ? LIMIT 1');

        foreach ($studentIds as $sid) {
            if (!isset($existingSet[$sid])) {
                $id = "att-{$date}-{$sid}";
                $insStmt->execute([$id, $date, $sid, 'hadir', $now]);
                $fetchStmt->execute([$id]);
                if ($row = $fetchStmt->fetch()) {
                    $created[] = mapAttendanceRow($row);
                }
            }
        }
        return $created;
    }

    $db = loadLocalJsonDb();
    $existingSet = [];
    foreach ($db['attendanceRecords'] as $rec) {
        if (($rec['date'] ?? '') === $date) {
            $existingSet[(string) $rec['studentId']] = true;
        }
    }

    $created = [];
    foreach ($db['students'] as $s) {
        $sid = (string) $s['id'];
        if (!isset($existingSet[$sid])) {
            $rec = [
                'id' => "att-{$date}-{$sid}",
                'date' => $date,
                'studentId' => $sid,
                'status' => 'hadir',
                'recordedAt' => $now,
            ];
            $db['attendanceRecords'][] = $rec;
            $created[] = $rec;
        }
    }
    if (count($created) > 0) {
        saveLocalJsonDb($db, ['absensi']);
    }
    return $created;
}

function repoDeleteAttendance(?PDO $pdo, string $id): bool
{
    if ($pdo instanceof PDO) {
        $stmt = $pdo->prepare('DELETE FROM attendance_records WHERE id = ?');
        $stmt->execute([$id]);
        return $stmt->rowCount() > 0;
    }

    $db = loadLocalJsonDb();
    $before = count($db['attendanceRecords']);
    $db['attendanceRecords'] = array_values(array_filter(
        $db['attendanceRecords'],
        static fn (array $r): bool => ($r['id'] ?? '') !== $id
    ));
    if (count($db['attendanceRecords']) === $before) {
        return false;
    }
    saveLocalJsonDb($db, ['absensi']);
    return true;
}

function repoDeleteAllAttendance(?PDO $pdo): array
{
    if ($pdo instanceof PDO) {
        $rows = $pdo->query('SELECT status FROM attendance_records')->fetchAll();
        $deletedCount = count($rows);
        $deletedAbsentCount = 0;
        foreach ($rows as $row) {
            if ((string) ($row['status'] ?? '') !== 'hadir') {
                $deletedAbsentCount++;
            }
        }
        $pdo->exec('DELETE FROM attendance_records');
        return [
            'deletedCount' => $deletedCount,
            'deletedAbsentCount' => $deletedAbsentCount,
        ];
    }

    $db = loadLocalJsonDb();
    $deletedCount = count($db['attendanceRecords']);
    $deletedAbsentCount = 0;
    foreach ($db['attendanceRecords'] as $r) {
        if ((string) ($r['status'] ?? '') !== 'hadir') {
            $deletedAbsentCount++;
        }
    }
    $db['attendanceRecords'] = [];
    saveLocalJsonDb($db, ['absensi']);
    return [
        'deletedCount' => $deletedCount,
        'deletedAbsentCount' => $deletedAbsentCount,
    ];
}

function repoGetNextAbsenNo(?PDO $pdo): int
{
    if ($pdo instanceof PDO) {
        return ((int) $pdo->query('SELECT COALESCE(MAX(absen_no), 0) FROM students')->fetchColumn()) + 1;
    }

    $db = loadLocalJsonDb();
    $maxAbsen = 0;
    foreach ($db['students'] as $s) {
        $num = (int) ($s['absenNo'] ?? 0);
        if ($num > $maxAbsen) {
            $maxAbsen = $num;
        }
    }
    return $maxAbsen + 1;
}

function repoCreateStudent(?PDO $pdo, array $student): array
{
    if ($pdo instanceof PDO) {
        $stmt = $pdo->prepare(
            'INSERT INTO students (id, absen_no, nis, name, gender, phone, parent_phone, role, avatar_url) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
        );
        $stmt->execute([
            $student['id'],
            (int) $student['absenNo'],
            $student['nis'],
            $student['name'],
            $student['gender'],
            $student['phone'],
            $student['parentPhone'],
            $student['role'] ?? null,
            $student['avatarUrl'] ?? null,
        ]);
        $rowStmt = $pdo->prepare('SELECT * FROM students WHERE id = ? LIMIT 1');
        $rowStmt->execute([$student['id']]);
        $fetchedStudent = $rowStmt->fetch();
        return is_array($fetchedStudent) ? mapStudentRow($fetchedStudent) : $student;
    }

    $db = loadLocalJsonDb();
    $clean = [
        'id' => $student['id'],
        'absenNo' => (int) $student['absenNo'],
        'nis' => $student['nis'],
        'name' => $student['name'],
        'gender' => $student['gender'],
        'phone' => $student['phone'],
        'parentPhone' => $student['parentPhone'],
    ];
    if (!empty($student['role'])) {
        $clean['role'] = $student['role'];
    }
    if (!empty($student['avatarUrl'])) {
        $clean['avatarUrl'] = $student['avatarUrl'];
    }
    $db['students'][] = $clean;
    saveLocalJsonDb($db, ['siswa']);
    return $clean;
}

function repoUpdateStudent(?PDO $pdo, string $id, array $student): ?array
{
    if ($pdo instanceof PDO) {
        $upd = $pdo->prepare(
            'UPDATE students SET absen_no = ?, nis = ?, name = ?, gender = ?, phone = ?, parent_phone = ?, role = ?, avatar_url = ? WHERE id = ?'
        );
        $upd->execute([
            (int) $student['absenNo'],
            $student['nis'],
            $student['name'],
            $student['gender'],
            $student['phone'],
            $student['parentPhone'],
            $student['role'] ?? null,
            $student['avatarUrl'] ?? null,
            $id,
        ]);
        $rowStmt = $pdo->prepare('SELECT * FROM students WHERE id = ? LIMIT 1');
        $rowStmt->execute([$id]);
        $row = $rowStmt->fetch();
        return $row ? mapStudentRow($row) : null;
    }

    $db = loadLocalJsonDb();
    $updated = null;
    foreach ($db['students'] as $idx => $s) {
        if (($s['id'] ?? '') === $id) {
            $clean = [
                'id' => $id,
                'absenNo' => (int) $student['absenNo'],
                'nis' => $student['nis'],
                'name' => $student['name'],
                'gender' => $student['gender'],
                'phone' => $student['phone'],
                'parentPhone' => $student['parentPhone'],
            ];
            if (!empty($student['role'])) {
                $clean['role'] = $student['role'];
            }
            if (!empty($student['avatarUrl'])) {
                $clean['avatarUrl'] = $student['avatarUrl'];
            }
            $db['students'][$idx] = $clean;
            $updated = $clean;
            break;
        }
    }
    if ($updated !== null) {
        saveLocalJsonDb($db, ['siswa']);
    }
    return $updated;
}

function repoDeleteStudent(?PDO $pdo, string $id): bool
{
    $now = isoNow();
    if ($pdo instanceof PDO) {
        $existing = repoFindStudentById($pdo, $id);
        if (!$existing) {
            return false;
        }
        $existing['deletedAt'] = $now;
        $studentArchivePayload = json_encode($existing, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
        $arch = $pdo->prepare('INSERT INTO hapus_siswa (id, payload_json, deleted_at) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE payload_json = ?, deleted_at = ?');
        $arch->execute([$id, $studentArchivePayload, $now, $studentArchivePayload, $now]);

        $stmt = $pdo->prepare('DELETE FROM students WHERE id = ?');
        $stmt->execute([$id]);
        return $stmt->rowCount() > 0;
    }

    $db = loadLocalJsonDb();
    $deletedStudent = null;
    $remaining = [];
    foreach ($db['students'] as $s) {
        if (($s['id'] ?? '') === $id && $deletedStudent === null) {
            $deletedStudent = $s;
        } else {
            $remaining[] = $s;
        }
    }
    if ($deletedStudent === null) {
        return false;
    }
    $db['students'] = $remaining;
    $db['monthlyDues'] = array_values(array_filter(
        $db['monthlyDues'],
        static fn (array $d): bool => ($d['studentId'] ?? '') !== $id
    ));
    $db['attendanceRecords'] = array_values(array_filter(
        $db['attendanceRecords'],
        static fn (array $r): bool => ($r['studentId'] ?? '') !== $id
    ));
    unset($db['auth']['studentPasswordHashes'][$id]);
    $deletedStudent['deletedAt'] = $now;
    appendJsonArchiveEntry('hapus_siswa', 'deletedStudents', $deletedStudent);
    saveLocalJsonDb($db, ['siswa', 'tagihan', 'absensi']);
    return true;
}

// =========================================================================
// REPOSITORY BACKUP & RESTORE DATA APLIKASI
// =========================================================================

function repoGetBackupDir(): string
{
    return DATA_DIR . DIRECTORY_SEPARATOR . 'backups';
}

function repoIsValidBackupId(string $id): bool
{
    return preg_match('/^[a-zA-Z0-9_-]{4,80}$/', $id) === 1;
}

function repoFormatSlug(string $value): string
{
    $slug = strtolower((string) preg_replace('/[^a-zA-Z0-9]+/', '-', $value));
    $slug = trim($slug, '-');
    return $slug !== '' ? $slug : 'kelas';
}

function repoCollectBackupUploads(): array
{
    if (!is_dir(UPLOAD_DIR)) {
        return [];
    }
    $entries = @scandir(UPLOAD_DIR);
    if (!is_array($entries)) {
        return [];
    }
    $items = [];
    $totalBytes = 0;
    $maxTotalBytes = 16 * 1024 * 1024;
    foreach ($entries as $entry) {
        if ($entry === '.' || $entry === '..') {
            continue;
        }
        if (preg_match('/^[a-f0-9-]+\.(jpg|jpeg|png|webp|gif|svg|ico|pdf)$/i', $entry) !== 1) {
            continue;
        }
        $target = UPLOAD_DIR . DIRECTORY_SEPARATOR . $entry;
        if (!is_file($target)) {
            continue;
        }
        $size = @filesize($target);
        if (!is_int($size) || $size <= 0 || $size > 10 * 1024 * 1024) {
            continue;
        }
        if ($totalBytes + $size > $maxTotalBytes) {
            continue;
        }
        $raw = @file_get_contents($target);
        if (!is_string($raw)) {
            continue;
        }
        $totalBytes += strlen($raw);
        $items[] = [
            'fileName' => $entry,
            'dataBase64' => base64_encode($raw),
        ];
    }
    return $items;
}

function repoExportFullSnapshot(?PDO $pdo): array
{
    if ($pdo instanceof PDO) {
        $settingsRow = getSettingsRow($pdo);
        $studentRows = $pdo->query('SELECT * FROM students ORDER BY absen_no ASC')->fetchAll();
        $masukRows = $pdo->query('SELECT * FROM memasukan')->fetchAll();
        $keluarRows = $pdo->query('SELECT * FROM pengeluaran')->fetchAll();
        $dueRows = $pdo->query('SELECT * FROM monthly_dues')->fetchAll();
        $attRows = $pdo->query('SELECT * FROM attendance_records')->fetchAll();
        $detailRows = $pdo->query('SELECT month, details_json FROM detail_bulan')->fetchAll();

        $studentHashes = [];
        $studentsList = [];
        foreach ($studentRows as $r) {
            $mapped = mapStudentRow($r);
            $studentsList[] = $mapped;
            if (!empty($r['password_hash'])) {
                $studentHashes[(string) $mapped['id']] = (string) $r['password_hash'];
            }
        }

        $detailBulan = [];
        foreach ($detailRows as $dr) {
            $mKey = (string) ($dr['month'] ?? '');
            if ($mKey === '') {
                continue;
            }
            $dec = json_decode((string) ($dr['details_json'] ?? '{}'), true);
            $detailBulan[$mKey] = is_array($dec) ? $dec : [];
        }

        return [
            'settings' => mapSettingsRow($settingsRow),
            'students' => $studentsList,
            'cashTransactions' => array_map('mapCashRow', array_merge($masukRows, $keluarRows)),
            'monthlyDues' => array_map('mapDueRow', $dueRows),
            'attendanceRecords' => array_map('mapAttendanceRow', $attRows),
            'detailBulan' => $detailBulan,
            'auth' => [
                'adminPasswordHash' => !empty($settingsRow['admin_password_hash']) ? (string) $settingsRow['admin_password_hash'] : null,
                'studentPasswordHashes' => $studentHashes,
            ],
        ];
    }

    $db = loadLocalJsonDb();
    $paths = getSplitJsonDbPaths();
    $detailDecoded = readJsonFileArray($paths['detail_bulan']);
    $studentHashes = $db['auth']['studentPasswordHashes'] ?? [];
    $students = array_map(static function (array $s) use ($studentHashes): array {
        $sid = (string) ($s['id'] ?? '');
        $s['hasPassword'] = !empty($studentHashes[$sid]);
        return $s;
    }, $db['students']);
    usort($students, static fn (array $a, array $b): int => ((int) ($a['absenNo'] ?? 0)) <=> ((int) ($b['absenNo'] ?? 0)));

    return [
        'settings' => $db['settings'],
        'students' => $students,
        'cashTransactions' => $db['cashTransactions'],
        'monthlyDues' => $db['monthlyDues'],
        'attendanceRecords' => $db['attendanceRecords'],
        'detailBulan' => is_array($detailDecoded) ? $detailDecoded : [],
        'auth' => [
            'adminPasswordHash' => $db['auth']['adminPasswordHash'] ?? null,
            'studentPasswordHashes' => is_array($studentHashes) ? $studentHashes : [],
        ],
    ];
}

function repoBuildBackupPayload(?PDO $pdo): array
{
    $snapshot = repoExportFullSnapshot($pdo);
    $uploads = repoCollectBackupUploads();
    $summary = [
        'students' => count($snapshot['students']),
        'cashTransactions' => count($snapshot['cashTransactions']),
        'monthlyDues' => count($snapshot['monthlyDues']),
        'attendanceRecords' => count($snapshot['attendanceRecords']),
        'uploads' => count($uploads),
    ];

    return [
        'format' => 'ruangkelas-backup',
        'version' => 1,
        'exportedAt' => isoNow(),
        'dbDriver' => ($pdo instanceof PDO) ? 'mysql' : 'json',
        'summary' => $summary,
        'data' => [
            'settings' => $snapshot['settings'],
            'students' => $snapshot['students'],
            'cashTransactions' => $snapshot['cashTransactions'],
            'monthlyDues' => $snapshot['monthlyDues'],
            'attendanceRecords' => $snapshot['attendanceRecords'],
            'detailBulan' => $snapshot['detailBulan'] ?? [],
            'auth' => $snapshot['auth'],
        ],
        'uploads' => $uploads,
    ];
}

function sqlEscapeLiteralPhp($val): string
{
    if ($val === null) {
        return 'NULL';
    }
    if (is_int($val) || is_float($val)) {
        return is_finite((float) $val) ? (string) $val : 'NULL';
    }
    if (is_bool($val)) {
        return $val ? '1' : '0';
    }
    $str = (string) $val;
    $str = str_replace(
        ['\\', "\0", "\n", "\r", "\x1a", "'"],
        ['\\\\', '\\0', '\\n', '\\r', '\\Z', "\\'"],
        $str
    );
    return "'{$str}'";
}

function formatSqlInsertBatchesPhp(string $table, array $columns, array $rows, int $batchSize = 100): array
{
    if (count($rows) === 0) {
        return [];
    }
    $colList = implode(', ', array_map(static fn (string $c): string => "`{$c}`", $columns));
    $statements = [];
    foreach (array_chunk($rows, $batchSize) as $batch) {
        $valuesList = [];
        foreach ($batch as $row) {
            $escaped = array_map('sqlEscapeLiteralPhp', $row);
            $valuesList[] = '(' . implode(', ', $escaped) . ')';
        }
        $statements[] = "INSERT INTO `{$table}` ({$colList}) VALUES\n  " . implode(",\n  ", $valuesList) . ';';
    }
    return $statements;
}

function repoGenerateLiveMysqlSqlDump(?PDO $pdo): string
{
    $snapshot = repoExportFullSnapshot($pdo);
    $s = $snapshot['settings'];
    $studentHashes = $snapshot['auth']['studentPasswordHashes'] ?? [];
    $nowIso = isoNow();

    $lines = [];
    $lines[] = '-- ============================================================';
    $lines[] = "-- RuangKelas — Backup MySQL Dump ({$s['className']} - {$s['schoolName']})";
    $lines[] = "-- Generated: {$nowIso}";
    $lines[] = '-- ============================================================';
    $lines[] = '';
    $lines[] = 'SET SQL_MODE = "NO_AUTO_VALUE_ON_ZERO";';
    $lines[] = 'SET time_zone = "+00:00";';
    $lines[] = 'SET NAMES utf8mb4;';
    $lines[] = 'SET FOREIGN_KEY_CHECKS = 0;';
    $lines[] = '';

    foreach (['attendance_records', 'monthly_dues', 'memasukan', 'pengeluaran', 'detail_bulan', 'students', 'class_settings'] as $tbl) {
        $lines[] = "DROP TABLE IF EXISTS `{$tbl}`;";
    }
    $lines[] = '';

    $lines[] = "CREATE TABLE `class_settings` (\n  `id` INT NOT NULL PRIMARY KEY,\n  `class_name` VARCHAR(80) NOT NULL,\n  `school_name` VARCHAR(160) NOT NULL,\n  `academic_year` VARCHAR(40) NOT NULL,\n  `homeroom_teacher` VARCHAR(120) NOT NULL,\n  `homeroom_avatar_url` LONGTEXT NULL,\n  `treasurer_name` VARCHAR(120) NOT NULL,\n  `monthly_due_amount` INT NOT NULL,\n  `due_day_of_month` INT NOT NULL,\n  `reminder_template` LONGTEXT NOT NULL,\n  `admin_password_hash` VARCHAR(255) NULL,\n  `school_logo_url` LONGTEXT NULL,\n  `website_icon_url` LONGTEXT NULL\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;";
    $lines[] = '';

    $lines[] = "CREATE TABLE `students` (\n  `id` VARCHAR(64) NOT NULL PRIMARY KEY,\n  `absen_no` INT NOT NULL,\n  `nis` VARCHAR(64) NOT NULL,\n  `name` VARCHAR(160) NOT NULL,\n  `gender` VARCHAR(8) NOT NULL,\n  `phone` VARCHAR(64) NOT NULL DEFAULT '',\n  `parent_phone` VARCHAR(64) NOT NULL DEFAULT '',\n  `role` VARCHAR(80) NULL,\n  `avatar_url` LONGTEXT NULL,\n  `password_hash` VARCHAR(255) NULL,\n  INDEX `idx_students_nis` (`nis`),\n  INDEX `idx_students_absen` (`absen_no`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;";
    $lines[] = '';

    $lines[] = "CREATE TABLE `memasukan` (\n  `id` VARCHAR(80) NOT NULL PRIMARY KEY,\n  `date` VARCHAR(16) NOT NULL,\n  `type` VARCHAR(16) NOT NULL DEFAULT 'masuk',\n  `category` VARCHAR(80) NOT NULL,\n  `description` LONGTEXT NOT NULL,\n  `amount` INT NOT NULL,\n  `student_id` VARCHAR(64) NULL,\n  `due_month` VARCHAR(16) NULL,\n  `due_week` INT NULL,\n  `recorded_by` VARCHAR(120) NOT NULL,\n  `created_at` VARCHAR(64) NOT NULL,\n  INDEX `idx_memasukan_date` (`date`),\n  INDEX `idx_memasukan_student` (`student_id`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;";
    $lines[] = '';

    $lines[] = "CREATE TABLE `pengeluaran` (\n  `id` VARCHAR(80) NOT NULL PRIMARY KEY,\n  `date` VARCHAR(16) NOT NULL,\n  `type` VARCHAR(16) NOT NULL DEFAULT 'keluar',\n  `category` VARCHAR(80) NOT NULL,\n  `description` LONGTEXT NOT NULL,\n  `amount` INT NOT NULL,\n  `student_id` VARCHAR(64) NULL,\n  `due_month` VARCHAR(16) NULL,\n  `due_week` INT NULL,\n  `recorded_by` VARCHAR(120) NOT NULL,\n  `created_at` VARCHAR(64) NOT NULL,\n  INDEX `idx_pengeluaran_date` (`date`),\n  INDEX `idx_pengeluaran_student` (`student_id`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;";
    $lines[] = '';

    $lines[] = "CREATE TABLE `monthly_dues` (\n  `id` VARCHAR(96) NOT NULL PRIMARY KEY,\n  `month` VARCHAR(16) NOT NULL,\n  `student_id` VARCHAR(64) NOT NULL,\n  `amount` INT NOT NULL,\n  `status` VARCHAR(32) NOT NULL,\n  `paid_weeks` LONGTEXT NOT NULL,\n  `paid_at` VARCHAR(64) NULL,\n  `last_reminded_at` VARCHAR(64) NULL,\n  `reminder_count` INT NOT NULL DEFAULT 0,\n  `note` LONGTEXT NULL,\n  INDEX `idx_dues_month` (`month`),\n  CONSTRAINT `fk_dues_student` FOREIGN KEY (`student_id`) REFERENCES `students`(`id`) ON DELETE CASCADE\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;";
    $lines[] = '';

    $lines[] = "CREATE TABLE `attendance_records` (\n  `id` VARCHAR(96) NOT NULL PRIMARY KEY,\n  `date` VARCHAR(16) NOT NULL,\n  `student_id` VARCHAR(64) NOT NULL,\n  `status` VARCHAR(24) NOT NULL,\n  `reason` LONGTEXT NULL,\n  `proof_url` LONGTEXT NULL,\n  `proof_file_name` VARCHAR(255) NULL,\n  `proof_mime_type` VARCHAR(120) NULL,\n  `recorded_at` VARCHAR(64) NOT NULL,\n  INDEX `idx_att_date` (`date`),\n  CONSTRAINT `fk_att_student` FOREIGN KEY (`student_id`) REFERENCES `students`(`id`) ON DELETE CASCADE\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;";
    $lines[] = '';

    $lines[] = "CREATE TABLE `detail_bulan` (\n  `month` VARCHAR(16) NOT NULL PRIMARY KEY,\n  `details_json` LONGTEXT NOT NULL,\n  `updated_at` VARCHAR(64) NOT NULL\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;";
    $lines[] = '';

    foreach (['hapus_pemasukan', 'hapus_pengeluaran', 'hapus_siswa', 'hapus_user'] as $tbl) {
        $lines[] = "CREATE TABLE IF NOT EXISTS `{$tbl}` (\n  `id` VARCHAR(80) NOT NULL PRIMARY KEY,\n  `payload_json` LONGTEXT NOT NULL,\n  `deleted_at` VARCHAR(64) NOT NULL\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;";
        $lines[] = '';
    }

    $lines[] = "CREATE TABLE IF NOT EXISTS `auth_sessions` (\n  `id` INT NOT NULL AUTO_INCREMENT PRIMARY KEY,\n  `action` VARCHAR(32) NOT NULL,\n  `user_json` LONGTEXT NOT NULL,\n  `logged_at` VARCHAR(64) NOT NULL\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;";
    $lines[] = '';

    foreach (formatSqlInsertBatchesPhp(
        'class_settings',
        ['id', 'class_name', 'school_name', 'academic_year', 'homeroom_teacher', 'homeroom_avatar_url', 'treasurer_name', 'monthly_due_amount', 'due_day_of_month', 'reminder_template', 'admin_password_hash', 'school_logo_url', 'website_icon_url'],
        [[
            1,
            $s['className'],
            $s['schoolName'],
            $s['academicYear'],
            $s['homeroomTeacher'],
            $s['homeroomAvatarUrl'] ?? null,
            $s['treasurerName'],
            (int) $s['monthlyDueAmount'],
            (int) $s['dueDayOfMonth'],
            $s['reminderTemplate'],
            $snapshot['auth']['adminPasswordHash'] ?? null,
            $s['schoolLogoUrl'] ?? null,
            $s['websiteIconUrl'] ?? null,
        ]]
    ) as $stmt) {
        $lines[] = $stmt;
    }
    $lines[] = '';

    $studentRows = [];
    foreach ($snapshot['students'] as $st) {
        $sid = (string) $st['id'];
        $studentRows[] = [
            $sid,
            (int) $st['absenNo'],
            $st['nis'],
            $st['name'],
            $st['gender'],
            $st['phone'] ?? '',
            $st['parentPhone'] ?? '',
            $st['role'] ?? null,
            $st['avatarUrl'] ?? null,
            $studentHashes[$sid] ?? null,
        ];
    }
    foreach (formatSqlInsertBatchesPhp(
        'students',
        ['id', 'absen_no', 'nis', 'name', 'gender', 'phone', 'parent_phone', 'role', 'avatar_url', 'password_hash'],
        $studentRows
    ) as $stmt) {
        $lines[] = $stmt;
    }
    $lines[] = '';

    $masukRows = [];
    $keluarRows = [];
    foreach ($snapshot['cashTransactions'] as $tx) {
        $rowArr = [
            $tx['id'],
            $tx['date'],
            $tx['type'],
            $tx['category'],
            $tx['description'],
            (int) $tx['amount'],
            $tx['studentId'] ?? null,
            $tx['dueMonth'] ?? null,
            isset($tx['dueWeek']) ? (int) $tx['dueWeek'] : null,
            $tx['recordedBy'],
            $tx['createdAt'],
        ];
        if (($tx['type'] ?? 'masuk') === 'masuk') {
            $masukRows[] = $rowArr;
        } else {
            $keluarRows[] = $rowArr;
        }
    }
    foreach (formatSqlInsertBatchesPhp(
        'memasukan',
        ['id', 'date', 'type', 'category', 'description', 'amount', 'student_id', 'due_month', 'due_week', 'recorded_by', 'created_at'],
        $masukRows
    ) as $stmt) {
        $lines[] = $stmt;
    }
    $lines[] = '';
    foreach (formatSqlInsertBatchesPhp(
        'pengeluaran',
        ['id', 'date', 'type', 'category', 'description', 'amount', 'student_id', 'due_month', 'due_week', 'recorded_by', 'created_at'],
        $keluarRows
    ) as $stmt) {
        $lines[] = $stmt;
    }
    $lines[] = '';

    $dueRows = [];
    foreach ($snapshot['monthlyDues'] as $d) {
        $dueRows[] = [
            $d['id'],
            $d['month'],
            $d['studentId'],
            (int) $d['amount'],
            $d['status'],
            json_encode(isset($d['paidWeeks']) && is_array($d['paidWeeks']) ? array_values($d['paidWeeks']) : []),
            $d['paidAt'] ?? null,
            $d['lastRemindedAt'] ?? null,
            (int) ($d['reminderCount'] ?? 0),
            $d['note'] ?? null,
        ];
    }
    foreach (formatSqlInsertBatchesPhp(
        'monthly_dues',
        ['id', 'month', 'student_id', 'amount', 'status', 'paid_weeks', 'paid_at', 'last_reminded_at', 'reminder_count', 'note'],
        $dueRows
    ) as $stmt) {
        $lines[] = $stmt;
    }
    $lines[] = '';

    $attRows = [];
    foreach ($snapshot['attendanceRecords'] as $r) {
        $attRows[] = [
            $r['id'],
            $r['date'],
            $r['studentId'],
            $r['status'],
            $r['reason'] ?? null,
            $r['proofUrl'] ?? null,
            $r['proofFileName'] ?? null,
            $r['proofMimeType'] ?? null,
            $r['recordedAt'],
        ];
    }
    foreach (formatSqlInsertBatchesPhp(
        'attendance_records',
        ['id', 'date', 'student_id', 'status', 'reason', 'proof_url', 'proof_file_name', 'proof_mime_type', 'recorded_at'],
        $attRows
    ) as $stmt) {
        $lines[] = $stmt;
    }
    $lines[] = '';

    if (isset($snapshot['detailBulan']) && is_array($snapshot['detailBulan']) && count($snapshot['detailBulan']) > 0) {
        $detailRows = [];
        foreach ($snapshot['detailBulan'] as $mKey => $obj) {
            if ((string) $mKey === '') {
                continue;
            }
            $detailRows[] = [
                (string) $mKey,
                json_encode($obj ?? [], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES),
                $nowIso,
            ];
        }
        foreach (formatSqlInsertBatchesPhp('detail_bulan', ['month', 'details_json', 'updated_at'], $detailRows) as $stmt) {
            $lines[] = $stmt;
        }
        $lines[] = '';
    }

    $lines[] = 'SET FOREIGN_KEY_CHECKS = 1;';
    $lines[] = '';
    return implode("\n", $lines);
}

function repoSaveServerSnapshot(?PDO $pdo, string $reason = 'manual'): array
{
    $backupDir = repoGetBackupDir();
    if (!is_dir($backupDir) && !@mkdir($backupDir, 0755, true)) {
        throw new RuntimeException('Folder data/backups/ tidak dapat dibuat.');
    }

    $payload = repoBuildBackupPayload($pdo);
    $stamp = str_replace([':', '.'], '-', $payload['exportedAt']);
    $prefix = $reason === 'auto-pre-restore' ? 'auto' : 'manual';
    $randHex = substr(bin2hex(random_bytes(3)), 0, 6);
    $id = "snap-{$prefix}-{$stamp}-{$randHex}";
    $fileName = "{$id}.json";
    $targetPath = $backupDir . DIRECTORY_SEPARATOR . $fileName;

    $meta = [
        'id' => $id,
        'fileName' => $fileName,
        'createdAt' => $payload['exportedAt'],
        'reason' => $reason === 'auto-pre-restore' ? 'auto-pre-restore' : 'manual',
        'className' => (string) $payload['data']['settings']['className'],
        'schoolName' => (string) $payload['data']['settings']['schoolName'],
        'sizeBytes' => 0,
        'summary' => $payload['summary'],
    ];

    $rawJson = json_encode(['meta' => $meta, 'payload' => $payload], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    if ($rawJson === false) {
        throw new RuntimeException('Gagal mengodekan snapshot cadangan.');
    }
    $meta['sizeBytes'] = strlen($rawJson);
    $rawJson = json_encode(['meta' => $meta, 'payload' => $payload], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    if ($rawJson === false) {
        throw new RuntimeException('Gagal mengodekan snapshot cadangan.');
    }

    $tmpPath = $targetPath . '.tmp.' . getmypid();
    if (@file_put_contents($tmpPath, $rawJson, LOCK_EX) === false || !@rename($tmpPath, $targetPath)) {
        @unlink($tmpPath);
        if (@file_put_contents($targetPath, $rawJson, LOCK_EX) === false) {
            throw new RuntimeException('Gagal menyimpan file snapshot cadangan ke server.');
        }
    }

    $metaPath = $backupDir . DIRECTORY_SEPARATOR . "{$id}.meta.json";
    $metaJson = json_encode($meta, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    if ($metaJson !== false) {
        @file_put_contents($metaPath, $metaJson, LOCK_EX);
    }

    // Pertahankan maksimal 12 snapshot terbaru
    $entries = @scandir($backupDir);
    if (is_array($entries)) {
        $snapFiles = [];
        foreach ($entries as $entry) {
            if (!str_ends_with($entry, '.json') || str_ends_with($entry, '.meta.json')) {
                continue;
            }
            $full = $backupDir . DIRECTORY_SEPARATOR . $entry;
            if (is_file($full)) {
                $snapFiles[] = ['path' => $full, 'mtime' => (int) @filemtime($full)];
            }
        }
        usort($snapFiles, static fn (array $a, array $b): int => $b['mtime'] <=> $a['mtime']);
        foreach (array_slice($snapFiles, 12) as $old) {
            @unlink($old['path']);
            $oldMeta = preg_replace('/\.json$/', '.meta.json', $old['path']);
            if (is_string($oldMeta) && is_file($oldMeta)) {
                @unlink($oldMeta);
            }
        }
    }

    return ['meta' => $meta, 'payload' => $payload];
}

function repoListServerSnapshots(): array
{
    $backupDir = repoGetBackupDir();
    if (!is_dir($backupDir)) {
        return [];
    }
    $entries = @scandir($backupDir);
    if (!is_array($entries)) {
        return [];
    }

    $results = [];
    foreach ($entries as $file) {
        if (!str_ends_with($file, '.json') || str_ends_with($file, '.meta.json')) {
            continue;
        }
        $target = $backupDir . DIRECTORY_SEPARATOR . $file;
        if (!is_file($target)) {
            continue;
        }
        $statSize = (int) @filesize($target);
        $metaPath = preg_replace('/\.json$/', '.meta.json', $target);
        if (is_string($metaPath) && is_file($metaPath)) {
            $sidecar = readJsonFileArray($metaPath);
            if (is_array($sidecar) && !empty($sidecar['id']) && isset($sidecar['summary'])) {
                $sidecar['sizeBytes'] = (int) ($sidecar['sizeBytes'] ?: $statSize);
                $results[] = $sidecar;
                continue;
            }
        }

        $parsed = readJsonFileArray($target);
        if (is_array($parsed) && isset($parsed['meta'], $parsed['payload']['data']) && !empty($parsed['meta']['id'])) {
            $item = $parsed['meta'];
            $item['sizeBytes'] = (int) ($item['sizeBytes'] ?: $statSize);
            $results[] = $item;
            if (is_string($metaPath)) {
                $encMeta = json_encode($item, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
                if ($encMeta !== false) {
                    @file_put_contents($metaPath, $encMeta, LOCK_EX);
                }
            }
        }
    }

    usort($results, static fn (array $a, array $b): int => strcmp((string) ($b['createdAt'] ?? ''), (string) ($a['createdAt'] ?? '')));
    return $results;
}

function repoReadServerSnapshotById(string $id): ?array
{
    if (!repoIsValidBackupId($id)) {
        return null;
    }
    $target = repoGetBackupDir() . DIRECTORY_SEPARATOR . "{$id}.json";
    if (!is_file($target)) {
        return null;
    }
    $parsed = readJsonFileArray($target);
    if (!is_array($parsed) || !isset($parsed['payload']) || !is_array($parsed['payload'])) {
        return null;
    }
    return $parsed['payload'];
}

function repoDeleteServerSnapshot(string $id): bool
{
    if (!repoIsValidBackupId($id)) {
        return false;
    }
    $backupDir = repoGetBackupDir();
    $target = $backupDir . DIRECTORY_SEPARATOR . "{$id}.json";
    if (!is_file($target)) {
        return false;
    }
    $deleted = @unlink($target);
    $metaTarget = $backupDir . DIRECTORY_SEPARATOR . "{$id}.meta.json";
    if (is_file($metaTarget)) {
        @unlink($metaTarget);
    }
    return $deleted;
}

function repoValidateAndNormalizeBackup($raw): array
{
    if (!is_array($raw) || array_keys($raw) === range(0, count($raw) - 1) && count($raw) > 0) {
        throw new RuntimeException('Format file backup tidak valid (harus berupa objek JSON).');
    }
    if (isset($raw['format']) && $raw['format'] !== 'ruangkelas-backup') {
        throw new RuntimeException('Format file backup tidak dikenali oleh RuangKelas.');
    }

    $rootData = (isset($raw['data']) && is_array($raw['data'])) ? $raw['data'] : $raw;
    $rawSettings = $rootData['settings'] ?? null;
    if (!is_array($rawSettings)) {
        throw new RuntimeException('File backup tidak memiliki data pengaturan kelas (settings).');
    }

    $className = is_string($rawSettings['className'] ?? null) ? safeMbSubstr(trim((string) $rawSettings['className']), 0, 40) : '';
    $schoolName = is_string($rawSettings['schoolName'] ?? null) ? safeMbSubstr(trim((string) $rawSettings['schoolName']), 0, 80) : '';
    $academicYear = is_string($rawSettings['academicYear'] ?? null) && trim((string) $rawSettings['academicYear']) !== ''
        ? safeMbSubstr(trim((string) $rawSettings['academicYear']), 0, 20)
        : '2026/2027';
    $homeroomTeacher = is_string($rawSettings['homeroomTeacher'] ?? null) && trim((string) $rawSettings['homeroomTeacher']) !== ''
        ? safeMbSubstr(trim((string) $rawSettings['homeroomTeacher']), 0, 80)
        : 'Wali Kelas';
    $treasurerName = is_string($rawSettings['treasurerName'] ?? null) && trim((string) $rawSettings['treasurerName']) !== ''
        ? safeMbSubstr(trim((string) $rawSettings['treasurerName']), 0, 80)
        : 'Bendahara Kelas';
    if ($className === '' || $schoolName === '') {
        throw new RuntimeException('Data kelas atau nama sekolah di dalam file backup tidak lengkap.');
    }

    $dueAmtRaw = (float) ($rawSettings['monthlyDueAmount'] ?? 20000);
    $dueDayRaw = (int) ($rawSettings['dueDayOfMonth'] ?? 10);
    $settings = [
        'className' => $className,
        'schoolName' => $schoolName,
        'academicYear' => $academicYear,
        'homeroomTeacher' => $homeroomTeacher,
        'treasurerName' => $treasurerName,
        'monthlyDueAmount' => ($dueAmtRaw >= 1000) ? (int) round($dueAmtRaw) : 20000,
        'dueDayOfMonth' => ($dueDayRaw >= 1 && $dueDayRaw <= 28) ? $dueDayRaw : 10,
        'reminderTemplate' => is_string($rawSettings['reminderTemplate'] ?? null) && trim((string) $rawSettings['reminderTemplate']) !== ''
            ? safeMbSubstr(trim((string) $rawSettings['reminderTemplate']), 0, 600)
            : 'Mohon melunasi kas kelas.',
    ];
    if (isSafeProofUrl($rawSettings['homeroomAvatarUrl'] ?? null)) {
        $settings['homeroomAvatarUrl'] = (string) $rawSettings['homeroomAvatarUrl'];
    }
    if (isSafeProofUrl($rawSettings['schoolLogoUrl'] ?? null)) {
        $settings['schoolLogoUrl'] = (string) $rawSettings['schoolLogoUrl'];
    }
    if (isSafeProofUrl($rawSettings['websiteIconUrl'] ?? null)) {
        $settings['websiteIconUrl'] = (string) $rawSettings['websiteIconUrl'];
    }

    if (!isset($rootData['students']) || !is_array($rootData['students'])) {
        throw new RuntimeException('File backup tidak memiliki daftar siswa (students).');
    }
    $seenStudentIds = [];
    $studentsList = [];
    foreach ($rootData['students'] as $st) {
        if (!is_array($st)) {
            throw new RuntimeException('Data salah satu siswa di file backup tidak valid.');
        }
        $id = is_string($st['id'] ?? null) ? safeMbSubstr(trim((string) $st['id']), 0, 64) : '';
        $name = is_string($st['name'] ?? null) ? safeMbSubstr(trim((string) $st['name']), 0, 80) : '';
        $nis = is_string($st['nis'] ?? null) ? safeMbSubstr(trim((string) $st['nis']), 0, 20) : '';
        $absenNo = (int) ($st['absenNo'] ?? 0);
        if ($id === '' || $name === '' || $nis === '' || $absenNo < 1) {
            throw new RuntimeException('Terdapat data siswa tanpa ID, NIS, nama, atau nomor absen yang valid.');
        }
        if (isset($seenStudentIds[$id])) {
            continue;
        }
        $seenStudentIds[$id] = true;
        $cleanSt = [
            'id' => $id,
            'absenNo' => $absenNo,
            'nis' => $nis,
            'name' => $name,
            'gender' => (($st['gender'] ?? 'L') === 'P') ? 'P' : 'L',
            'phone' => is_string($st['phone'] ?? null) ? safeMbSubstr(trim((string) $st['phone']), 0, 24) : '',
            'parentPhone' => is_string($st['parentPhone'] ?? null) ? safeMbSubstr(trim((string) $st['parentPhone']), 0, 24) : '',
        ];
        if (is_string($st['role'] ?? null) && trim((string) $st['role']) !== '') {
            $cleanSt['role'] = safeMbSubstr(trim((string) $st['role']), 0, 40);
        }
        if (isSafeProofUrl($st['avatarUrl'] ?? null)) {
            $cleanSt['avatarUrl'] = (string) $st['avatarUrl'];
        }
        $studentsList[] = $cleanSt;
    }

    if (!isset($rootData['cashTransactions']) || !is_array($rootData['cashTransactions'])) {
        throw new RuntimeException('File backup tidak memiliki data transaksi kas (cashTransactions).');
    }
    $seenTxIds = [];
    $cashList = [];
    foreach ($rootData['cashTransactions'] as $tx) {
        if (!is_array($tx)) {
            throw new RuntimeException('Terdapat transaksi kas yang formatnya tidak valid.');
        }
        $id = is_string($tx['id'] ?? null) ? safeMbSubstr(trim((string) $tx['id']), 0, 80) : '';
        $type = $tx['type'] ?? '';
        $amount = $tx['amount'] ?? null;
        if (
            $id === '' ||
            !isValidDateString($tx['date'] ?? null) ||
            ($type !== 'masuk' && $type !== 'keluar') ||
            !is_string($tx['category'] ?? null) ||
            !is_string($tx['description'] ?? null) ||
            !is_numeric($amount) ||
            (float) $amount < 0
        ) {
            throw new RuntimeException('Terdapat data transaksi kas yang tidak valid di dalam file backup.');
        }
        if (isset($seenTxIds[$id])) {
            continue;
        }
        $seenTxIds[$id] = true;
        $cleanTx = [
            'id' => $id,
            'date' => (string) $tx['date'],
            'type' => $type,
            'category' => safeMbSubstr(trim((string) $tx['category']), 0, 60) ?: 'Umum',
            'description' => safeMbSubstr(trim((string) $tx['description']), 0, 240) ?: '-',
            'amount' => (int) round((float) $amount),
            'recordedBy' => (is_string($tx['recordedBy'] ?? null) && trim((string) $tx['recordedBy']) !== '')
                ? safeMbSubstr(trim((string) $tx['recordedBy']), 0, 80)
                : $settings['treasurerName'],
            'createdAt' => (is_string($tx['createdAt'] ?? null) && trim((string) $tx['createdAt']) !== '')
                ? safeMbSubstr((string) $tx['createdAt'], 0, 64)
                : isoNow(),
        ];
        if (is_string($tx['studentId'] ?? null) && isset($seenStudentIds[$tx['studentId']])) {
            $cleanTx['studentId'] = (string) $tx['studentId'];
        }
        if (isValidMonthString($tx['dueMonth'] ?? null)) {
            $cleanTx['dueMonth'] = (string) $tx['dueMonth'];
        }
        if (isset($tx['dueWeek']) && is_numeric($tx['dueWeek']) && (int) $tx['dueWeek'] >= 1 && (int) $tx['dueWeek'] <= 5) {
            $cleanTx['dueWeek'] = (int) $tx['dueWeek'];
        }
        $cashList[] = $cleanTx;
    }

    if (!isset($rootData['monthlyDues']) || !is_array($rootData['monthlyDues'])) {
        throw new RuntimeException('File backup tidak memiliki data tagihan bulanan (monthlyDues).');
    }
    $seenDueIds = [];
    $duesList = [];
    foreach ($rootData['monthlyDues'] as $d) {
        if (!is_array($d)) {
            throw new RuntimeException('Terdapat data tagihan yang tidak valid.');
        }
        $id = is_string($d['id'] ?? null) ? safeMbSubstr(trim((string) $d['id']), 0, 96) : '';
        $sid = is_string($d['studentId'] ?? null) ? trim((string) $d['studentId']) : '';
        $amount = $d['amount'] ?? null;
        if ($id === '' || !isValidMonthString($d['month'] ?? null) || $sid === '' || !is_numeric($amount) || (float) $amount < 0) {
            throw new RuntimeException('Terdapat data tagihan dengan bulan, siswa, atau nominal tidak valid.');
        }
        if (!isset($seenStudentIds[$sid]) || isset($seenDueIds[$id])) {
            continue;
        }
        $seenDueIds[$id] = true;
        $paidWeeks = [];
        if (isset($d['paidWeeks']) && is_array($d['paidWeeks'])) {
            foreach ($d['paidWeeks'] as $w) {
                $wn = (int) $w;
                if ($wn >= 1 && $wn <= 5) {
                    $paidWeeks[] = $wn;
                }
            }
        }
        $cleanDue = [
            'id' => $id,
            'month' => (string) $d['month'],
            'studentId' => $sid,
            'amount' => (int) round((float) $amount),
            'status' => (($d['status'] ?? '') === 'lunas') ? 'lunas' : 'belum_lunas',
            'paidWeeks' => array_values(array_unique($paidWeeks)),
            'reminderCount' => (isset($d['reminderCount']) && is_numeric($d['reminderCount']) && (int) $d['reminderCount'] >= 0)
                ? (int) round((float) $d['reminderCount'])
                : 0,
        ];
        if (is_string($d['paidAt'] ?? null) && $d['paidAt'] !== '') {
            $cleanDue['paidAt'] = safeMbSubstr((string) $d['paidAt'], 0, 64);
        }
        if (is_string($d['lastRemindedAt'] ?? null) && $d['lastRemindedAt'] !== '') {
            $cleanDue['lastRemindedAt'] = safeMbSubstr((string) $d['lastRemindedAt'], 0, 64);
        }
        if (is_string($d['note'] ?? null) && $d['note'] !== '') {
            $cleanDue['note'] = safeMbSubstr((string) $d['note'], 0, 500);
        }
        $duesList[] = $cleanDue;
    }

    if (!isset($rootData['attendanceRecords']) || !is_array($rootData['attendanceRecords'])) {
        throw new RuntimeException('File backup tidak memiliki data absensi (attendanceRecords).');
    }
    $seenAttIds = [];
    $attList = [];
    foreach ($rootData['attendanceRecords'] as $r) {
        if (!is_array($r)) {
            throw new RuntimeException('Terdapat catatan absensi yang tidak valid.');
        }
        $id = is_string($r['id'] ?? null) ? safeMbSubstr(trim((string) $r['id']), 0, 96) : '';
        $sid = is_string($r['studentId'] ?? null) ? trim((string) $r['studentId']) : '';
        $status = $r['status'] ?? '';
        if (
            $id === '' ||
            !isValidDateString($r['date'] ?? null) ||
            $sid === '' ||
            !in_array($status, ['hadir', 'sakit', 'izin', 'alpha'], true)
        ) {
            throw new RuntimeException('Terdapat catatan absensi dengan tanggal atau status tidak valid.');
        }
        if (!isset($seenStudentIds[$sid]) || isset($seenAttIds[$id])) {
            continue;
        }
        $seenAttIds[$id] = true;
        $cleanAtt = [
            'id' => $id,
            'date' => (string) $r['date'],
            'studentId' => $sid,
            'status' => $status,
            'recordedAt' => (is_string($r['recordedAt'] ?? null) && trim((string) $r['recordedAt']) !== '')
                ? safeMbSubstr((string) $r['recordedAt'], 0, 64)
                : isoNow(),
        ];
        if (is_string($r['reason'] ?? null) && $r['reason'] !== '') {
            $cleanAtt['reason'] = safeMbSubstr((string) $r['reason'], 0, 280);
        }
        if (isSafeProofUrl($r['proofUrl'] ?? null)) {
            $cleanAtt['proofUrl'] = (string) $r['proofUrl'];
        }
        if (is_string($r['proofFileName'] ?? null) && $r['proofFileName'] !== '') {
            $cleanAtt['proofFileName'] = safeMbSubstr((string) $r['proofFileName'], 0, 120);
        }
        if (is_string($r['proofMimeType'] ?? null) && $r['proofMimeType'] !== '') {
            $cleanAtt['proofMimeType'] = safeMbSubstr((string) $r['proofMimeType'], 0, 60);
        }
        $attList[] = $cleanAtt;
    }

    $detailBulan = (isset($rootData['detailBulan']) && is_array($rootData['detailBulan']))
        ? $rootData['detailBulan']
        : null;

    $rawAuth = (isset($rootData['auth']) && is_array($rootData['auth'])) ? $rootData['auth'] : [];
    $studentHashes = [];
    if (isset($rawAuth['studentPasswordHashes']) && is_array($rawAuth['studentPasswordHashes'])) {
        foreach ($rawAuth['studentPasswordHashes'] as $sid => $hash) {
            if (isset($seenStudentIds[$sid]) && is_string($hash) && trim($hash) !== '') {
                $studentHashes[$sid] = $hash;
            }
        }
    }
    $adminHash = (is_string($rawAuth['adminPasswordHash'] ?? null) && trim((string) $rawAuth['adminPasswordHash']) !== '')
        ? (string) $rawAuth['adminPasswordHash']
        : null;

    $validUploads = [];
    if (isset($raw['uploads']) && is_array($raw['uploads'])) {
        foreach ($raw['uploads'] as $up) {
            if (!is_array($up)) {
                continue;
            }
            $fileName = is_string($up['fileName'] ?? null) ? trim((string) $up['fileName']) : '';
            $dataBase64 = is_string($up['dataBase64'] ?? null) ? (string) $up['dataBase64'] : '';
            if (preg_match('/^[a-f0-9-]+\.(jpg|jpeg|png|webp|gif|svg|ico|pdf)$/i', $fileName) !== 1 || $dataBase64 === '') {
                continue;
            }
            $ext = strtolower(pathinfo($fileName, PATHINFO_EXTENSION));
            $mime = EXTENSION_TO_MIME[$ext] ?? null;
            if ($mime === null) {
                continue;
            }
            $bytes = base64_decode($dataBase64, true);
            if (!is_string($bytes) || strlen($bytes) === 0 || strlen($bytes) > 10 * 1024 * 1024) {
                continue;
            }
            if (!verifyMagicBytes($bytes, $mime)) {
                continue;
            }
            $validUploads[] = ['fileName' => $fileName, 'bytes' => $bytes];
        }
    }

    return [
        'settings' => $settings,
        'students' => $studentsList,
        'cashTransactions' => $cashList,
        'monthlyDues' => $duesList,
        'attendanceRecords' => $attList,
        'detailBulan' => $detailBulan,
        'auth' => [
            'adminPasswordHash' => $adminHash,
            'studentPasswordHashes' => $studentHashes,
        ],
        'uploads' => $validUploads,
        'summary' => [
            'students' => count($studentsList),
            'cashTransactions' => count($cashList),
            'monthlyDues' => count($duesList),
            'attendanceRecords' => count($attList),
            'uploads' => count($validUploads),
        ],
    ];
}

function repoWriteRestoredUploads(array $uploads): void
{
    if (count($uploads) === 0) {
        return;
    }
    if (!is_dir(UPLOAD_DIR) && !@mkdir(UPLOAD_DIR, 0755, true)) {
        return;
    }
    foreach ($uploads as $item) {
        $fileName = (string) ($item['fileName'] ?? '');
        $bytes = $item['bytes'] ?? '';
        if (preg_match('/^[a-f0-9-]+\.(jpg|jpeg|png|webp|gif|svg|ico|pdf)$/i', $fileName) !== 1 || !is_string($bytes)) {
            continue;
        }
        $target = UPLOAD_DIR . DIRECTORY_SEPARATOR . $fileName;
        @file_put_contents($target, $bytes, LOCK_EX);
    }
}

function repoRestoreFullDatabase(
    ?PDO $pdo,
    array $normalized,
    bool $preserveCurrentAdminPassword = true,
    bool $restoreUploads = true
): void {
    if ($restoreUploads && !empty($normalized['uploads'])) {
        repoWriteRestoredUploads($normalized['uploads']);
    }

    $currentAuth = repoGetSettingsWithAuth($pdo);
    $backupAdminHash = $normalized['auth']['adminPasswordHash'] ?? null;
    $resolvedAdminHash = $preserveCurrentAdminPassword
        ? ($currentAuth['adminPasswordHash'] ?? $backupAdminHash)
        : ($backupAdminHash ?? $currentAuth['adminPasswordHash']);

    $studentHashes = $normalized['auth']['studentPasswordHashes'] ?? [];
    $studentsWithStatus = array_map(static function (array $s) use ($studentHashes): array {
        $s['hasPassword'] = !empty($studentHashes[(string) $s['id']]);
        return $s;
    }, $normalized['students']);

    if ($pdo instanceof PDO) {
        try {
            $pdo->exec('SET FOREIGN_KEY_CHECKS = 0');
            $pdo->beginTransaction();

            foreach (['attendance_records', 'monthly_dues', 'memasukan', 'pengeluaran', 'detail_bulan', 'students', 'class_settings'] as $tbl) {
                $pdo->exec("DELETE FROM `{$tbl}`");
            }

            $s = $normalized['settings'];
            $setStmt = $pdo->prepare(
                'INSERT INTO class_settings (id, class_name, school_name, academic_year, homeroom_teacher, homeroom_avatar_url, treasurer_name, monthly_due_amount, due_day_of_month, reminder_template, admin_password_hash, school_logo_url, website_icon_url) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
            );
            $setStmt->execute([
                1,
                $s['className'],
                $s['schoolName'],
                $s['academicYear'],
                $s['homeroomTeacher'],
                $s['homeroomAvatarUrl'] ?? null,
                $s['treasurerName'],
                (int) $s['monthlyDueAmount'],
                (int) $s['dueDayOfMonth'],
                $s['reminderTemplate'],
                $resolvedAdminHash,
                $s['schoolLogoUrl'] ?? null,
                $s['websiteIconUrl'] ?? null,
            ]);

            $stStmt = $pdo->prepare(
                'INSERT INTO students (id, absen_no, nis, name, gender, phone, parent_phone, role, avatar_url, password_hash) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
            );
            foreach ($normalized['students'] as $st) {
                $sid = (string) $st['id'];
                $stStmt->execute([
                    $sid,
                    (int) $st['absenNo'],
                    $st['nis'],
                    $st['name'],
                    $st['gender'],
                    $st['phone'] ?? '',
                    $st['parentPhone'] ?? '',
                    $st['role'] ?? null,
                    $st['avatarUrl'] ?? null,
                    $studentHashes[$sid] ?? null,
                ]);
            }

            $masukStmt = $pdo->prepare(
                'INSERT INTO memasukan (id, date, type, category, description, amount, student_id, due_month, due_week, recorded_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
            );
            $keluarStmt = $pdo->prepare(
                'INSERT INTO pengeluaran (id, date, type, category, description, amount, student_id, due_month, due_week, recorded_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
            );
            foreach ($normalized['cashTransactions'] as $tx) {
                $params = [
                    $tx['id'],
                    $tx['date'],
                    $tx['type'],
                    $tx['category'],
                    $tx['description'],
                    (int) $tx['amount'],
                    $tx['studentId'] ?? null,
                    $tx['dueMonth'] ?? null,
                    isset($tx['dueWeek']) ? (int) $tx['dueWeek'] : null,
                    $tx['recordedBy'],
                    $tx['createdAt'],
                ];
                if ($tx['type'] === 'masuk') {
                    $masukStmt->execute($params);
                } else {
                    $keluarStmt->execute($params);
                }
            }

            $dueStmt = $pdo->prepare(
                'INSERT INTO monthly_dues (id, month, student_id, amount, status, paid_weeks, paid_at, last_reminded_at, reminder_count, note) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
            );
            foreach ($normalized['monthlyDues'] as $d) {
                $dueStmt->execute([
                    $d['id'],
                    $d['month'],
                    $d['studentId'],
                    (int) $d['amount'],
                    $d['status'],
                    json_encode($d['paidWeeks'] ?? []),
                    $d['paidAt'] ?? null,
                    $d['lastRemindedAt'] ?? null,
                    (int) ($d['reminderCount'] ?? 0),
                    $d['note'] ?? null,
                ]);
            }

            $attStmt = $pdo->prepare(
                'INSERT INTO attendance_records (id, date, student_id, status, reason, proof_url, proof_file_name, proof_mime_type, recorded_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
            );
            foreach ($normalized['attendanceRecords'] as $r) {
                $attStmt->execute([
                    $r['id'],
                    $r['date'],
                    $r['studentId'],
                    $r['status'],
                    $r['reason'] ?? null,
                    $r['proofUrl'] ?? null,
                    $r['proofFileName'] ?? null,
                    $r['proofMimeType'] ?? null,
                    $r['recordedAt'],
                ]);
            }

            if (isset($normalized['detailBulan']) && is_array($normalized['detailBulan'])) {
                $detStmt = $pdo->prepare('INSERT INTO detail_bulan (month, details_json, updated_at) VALUES (?, ?, ?)');
                $nowIso = isoNow();
                foreach ($normalized['detailBulan'] as $mKey => $detObj) {
                    if ((string) $mKey === '') {
                        continue;
                    }
                    $detStmt->execute([
                        (string) $mKey,
                        json_encode($detObj ?? [], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES),
                        $nowIso,
                    ]);
                }
            }

            $pdo->commit();
            $pdo->exec('SET FOREIGN_KEY_CHECKS = 1');
            return;
        } catch (Throwable $e) {
            if ($pdo->inTransaction()) {
                $pdo->rollBack();
            }
            try {
                $pdo->exec('SET FOREIGN_KEY_CHECKS = 1');
            } catch (Throwable $ignored) {
            }
            throw $e;
        }
    }

    $nextDb = [
        'settings' => $normalized['settings'],
        'students' => $studentsWithStatus,
        'cashTransactions' => $normalized['cashTransactions'],
        'monthlyDues' => $normalized['monthlyDues'],
        'attendanceRecords' => $normalized['attendanceRecords'],
        'auth' => [
            'adminPasswordHash' => $resolvedAdminHash,
            'studentPasswordHashes' => $studentHashes,
        ],
    ];
    saveLocalJsonDb($nextDb, ['pengaturan', 'admin', 'siswa', 'memasukan', 'pengeluaran', 'tagihan', 'absensi']);
    if (isset($normalized['detailBulan']) && is_array($normalized['detailBulan'])) {
        $paths = getSplitJsonDbPaths();
        writeJsonFileAtomic($paths['detail_bulan'], $normalized['detailBulan'], 'detail_bulan.json');
    }
}

// =========================================================================
// VALIDASI & HELPER DOMAIN
// =========================================================================

function isValidDateString($val): bool
{
    return is_string($val) && preg_match('/^\d{4}-\d{2}-\d{2}$/', $val) === 1;
}

function isValidMonthString($val): bool
{
    return is_string($val) && preg_match('/^\d{4}-\d{2}$/', $val) === 1;
}

function isSafeProofUrl($url): bool
{
    if (!is_string($url) || trim($url) === '') {
        return false;
    }
    $trimmed = trim($url);
    return str_starts_with($trimmed, '/api/uploads/')
        || str_starts_with($trimmed, '/assets/images/')
        || str_starts_with($trimmed, '/src/assets/images/')
        || str_starts_with($trimmed, 'data:image/')
        || preg_match('#^https?://#i', $trimmed) === 1;
}

function getMonthWeeksShared(string $monthStr): array
{
    if (!isValidMonthString($monthStr)) {
        return [];
    }
    [$y, $m] = array_map('intval', explode('-', $monthStr));
    $daysInMonth = function_exists('cal_days_in_month')
        ? cal_days_in_month(CAL_GREGORIAN, $m, $y)
        : (int) date('t', mktime(0, 0, 0, $m, 1, $y));
    $monShort = SHORT_MONTH_NAMES_ID[$m - 1] ?? '';
    $weeks = [];

    $startDay = 1;
    $weekNumber = 1;
    while ($startDay <= $daysInMonth) {
        $endDay = min($startDay + 6, $daysInMonth);
        $weeks[] = [
            'weekNumber' => $weekNumber,
            'label' => "Minggu {$weekNumber}",
            'dateRange' => $startDay === $endDay ? "{$startDay} {$monShort}" : "{$startDay}–{$endDay} {$monShort}",
            'startDay' => $startDay,
            'endDay' => $endDay,
        ];
        $startDay += 7;
        $weekNumber++;
    }
    return $weeks;
}

function getMonthWeekCount(string $monthStr): int
{
    $weeks = getMonthWeeksShared($monthStr);
    return count($weeks) > 0 ? count($weeks) : 4;
}

function getDefaultDateForMonthWeek(string $monthStr, int $weekNumber): string
{
    $weeks = getMonthWeeksShared($monthStr);
    $day = 1;
    foreach ($weeks as $w) {
        if ($w['weekNumber'] === $weekNumber) {
            $day = $w['startDay'];
            break;
        }
    }
    return $monthStr . '-' . str_pad((string) $day, 2, '0', STR_PAD_LEFT);
}

function isStudentDuesCashTransaction(array $tx): bool
{
    if (($tx['type'] ?? '') !== 'masuk' || empty($tx['studentId'])) {
        return false;
    }
    $cat = (string) ($tx['category'] ?? '');
    return $cat === 'Iuran Kas Bulanan' || $cat === 'Kas Harian' || !empty($tx['dueMonth']);
}

function deriveStudentMonthPaymentFromCash(string $studentId, string $month, int $monthlyDueAmount, array $transactions): array
{
    $weeks = getMonthWeeksShared($month);
    $wc = count($weeks) > 0 ? count($weeks) : 4;
    $weeklyTarget = max(1000, (int) round($monthlyDueAmount / $wc));

    $matching = [];
    foreach ($transactions as $tx) {
        if (!isStudentDuesCashTransaction($tx)) {
            continue;
        }
        if (($tx['studentId'] ?? '') !== $studentId) {
            continue;
        }
        $matchesMonth = !empty($tx['dueMonth'])
            ? $tx['dueMonth'] === $month
            : str_starts_with((string) ($tx['date'] ?? ''), $month);
        if ($matchesMonth) {
            $matching[] = $tx;
        }
    }

    $paidAmount = 0;
    $latestDate = null;
    foreach ($matching as $tx) {
        $paidAmount += (int) ($tx['amount'] ?? 0);
        $d = (string) ($tx['date'] ?? '');
        if ($latestDate === null || $d > $latestDate) {
            $latestDate = $d;
        }
    }

    $paidSet = [];
    if ($paidAmount >= $monthlyDueAmount) {
        for ($w = 1; $w <= $wc; $w++) {
            $paidSet[$w] = true;
        }
    } else {
        foreach ($matching as $tx) {
            if (isset($tx['dueWeek']) && is_int($tx['dueWeek']) && $tx['dueWeek'] >= 1 && $tx['dueWeek'] <= $wc) {
                $paidSet[$tx['dueWeek']] = true;
            }
        }
        foreach ($matching as $tx) {
            if (isset($tx['dueWeek'])) {
                continue;
            }
            $day = (int) substr((string) ($tx['date'] ?? ''), 8, 2);
            if ($day < 1) {
                $day = 1;
            }
            $preferredWeek = min($wc, max(1, (int) ceil($day / 7)));
            $coverCount = max(1, min($wc, (int) round(((int) $tx['amount']) / $weeklyTarget)));
            $added = 0;
            if (!isset($paidSet[$preferredWeek])) {
                $paidSet[$preferredWeek] = true;
                $added++;
            }
            for ($w = 1; $w <= $wc && $added < $coverCount; $w++) {
                if (!isset($paidSet[$w])) {
                    $paidSet[$w] = true;
                    $added++;
                }
            }
        }
        $expectedMinWeeks = min($wc, (int) floor($paidAmount / $weeklyTarget));
        for ($w = 1; $w <= $wc && count($paidSet) < $expectedMinWeeks; $w++) {
            $paidSet[$w] = true;
        }
    }

    $paidWeeks = array_keys($paidSet);
    sort($paidWeeks);
    $isPaidFull = count($paidWeeks) >= $wc || $paidAmount >= $monthlyDueAmount;

    return [
        'status' => $isPaidFull ? 'lunas' : 'belum_lunas',
        'paidWeeks' => $paidWeeks,
        'paidAmount' => $paidAmount,
        'remainingAmount' => $isPaidFull ? 0 : max(0, $monthlyDueAmount - $paidAmount),
        'paidAt' => $isPaidFull ? $latestDate : null,
        'matchingTransactions' => $matching,
    ];
}

function generateUuidV4(): string
{
    $bytes = random_bytes(16);
    $bytes[6] = chr((ord($bytes[6]) & 0x0f) | 0x40);
    $bytes[8] = chr((ord($bytes[8]) & 0x3f) | 0x80);
    return vsprintf('%s%s-%s-%s-%s-%s%s%s', str_split(bin2hex($bytes), 4));
}

function isoNow(): string
{
    return (new DateTimeImmutable('now', new DateTimeZone('UTC')))->format('Y-m-d\TH:i:s.000\Z');
}

function verifyPasswordHash(string $password, string $storedHash): bool
{
    if ($storedHash === '') {
        return false;
    }
    if (str_starts_with($storedHash, 'pbkdf2_sha256$')) {
        $parts = explode('$', $storedHash);
        if (count($parts) !== 4) {
            return false;
        }
        $iterations = (int) $parts[1];
        $salt = $parts[2];
        $expectedHex = strtolower($parts[3]);
        if ($iterations <= 0 || $salt === '' || $expectedHex === '' || !ctype_xdigit($expectedHex) || strlen($expectedHex) % 2 !== 0) {
            return false;
        }
        $byteLen = (int) (strlen($expectedHex) / 2);
        $raw = hash_pbkdf2('sha256', $password, $salt, $iterations, $byteLen, true);
        return is_string($raw) && hash_equals($expectedHex, bin2hex($raw));
    }
    return password_verify($password, $storedHash);
}

function hashPasswordForStorage(string $password, ?PDO $pdo): string
{
    if ($pdo instanceof PDO) {
        return password_hash($password, PASSWORD_BCRYPT, ['cost' => 12]);
    }
    $salt = bin2hex(random_bytes(16));
    $iterations = 100000;
    $derived = bin2hex(hash_pbkdf2('sha256', $password, $salt, $iterations, 32, true));
    return "pbkdf2_sha256\${$iterations}\${$salt}\${$derived}";
}

function verifyMagicBytes(string $bytes, string $mimeType): bool
{
    if (strlen($bytes) < 4) {
        return false;
    }
    switch ($mimeType) {
        case 'image/jpeg':
            return ord($bytes[0]) === 0xff && ord($bytes[1]) === 0xd8 && ord($bytes[2]) === 0xff;
        case 'image/png':
            return str_starts_with($bytes, "\x89PNG");
        case 'image/webp':
            return strlen($bytes) >= 12 && substr($bytes, 0, 4) === 'RIFF' && substr($bytes, 8, 4) === 'WEBP';
        case 'image/gif':
            return str_starts_with($bytes, 'GIF87a') || str_starts_with($bytes, 'GIF89a');
        case 'image/x-icon':
        case 'image/vnd.microsoft.icon':
            return str_starts_with($bytes, "\x00\x00\x01\x00");
        case 'image/svg+xml':
            $snippet = strtolower(trim(substr($bytes, 0, 256)));
            return str_contains($snippet, '<svg') || str_starts_with($snippet, '<?xml');
        case 'application/pdf':
            return str_starts_with($bytes, '%PDF-');
        default:
            return false;
    }
}

function safeMbSubstr(string $value, int $start, int $length): string
{
    if (function_exists('mb_substr')) {
        return mb_substr($value, $start, $length);
    }
    return substr($value, $start, $length);
}

function resolveApiRoute(): string
{
    $rawRoute = $_GET['route'] ?? '';
    if (is_string($rawRoute) && trim($rawRoute) !== '') {
        $route = '/' . ltrim(trim($rawRoute), '/');
        if (str_starts_with($route, '/api/')) {
            $route = '/' . ltrim(substr($route, 5), '/');
        } elseif ($route === '/api') {
            $route = '/';
        }
        return $route === '/' ? '/' : rtrim($route, '/');
    }

    $reqPath = (string) parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH);
    $scriptDir = rtrim(str_replace('\\', '/', dirname($_SERVER['SCRIPT_NAME'] ?? '')), '/');
    if ($scriptDir !== '' && $scriptDir !== '/' && str_starts_with($reqPath, $scriptDir)) {
        $reqPath = substr($reqPath, strlen($scriptDir));
    }

    $reqPath = '/' . ltrim($reqPath, '/');
    if (str_starts_with($reqPath, '/api/')) {
        $reqPath = '/' . ltrim(substr($reqPath, 5), '/');
    } elseif ($reqPath === '/api') {
        $reqPath = '/';
    }

    if (str_starts_with($reqPath, '/index.php')) {
        $reqPath = '/' . ltrim(substr($reqPath, strlen('/index.php')), '/');
        if (str_starts_with($reqPath, '/api/')) {
            $reqPath = '/' . ltrim(substr($reqPath, 5), '/');
        }
    }

    return $reqPath === '/' ? '/' : rtrim($reqPath, '/');
}

// =========================================================================
// EKSEKUSI REQUEST
// =========================================================================

if (!defined('RUANGKELAS_API_LIBRARY_ONLY')) {
    sendSecurityAndCorsHeaders();
    $method = strtoupper($_SERVER['REQUEST_METHOD'] ?? 'GET');
    if ($method === 'OPTIONS') {
        http_response_code(204);
        exit;
    }

    $route = resolveApiRoute();
}

function isPhpMissingSchemaError(Throwable $e): bool
{
    $msg = strtolower($e->getMessage());
    return str_contains($msg, '42s02')
        || str_contains($msg, '42s22')
        || str_contains($msg, '1146')
        || str_contains($msg, '1054')
        || str_contains($msg, 'unknown column')
        || str_contains($msg, "doesn't exist");
}

function isPhpTransientDbError(Throwable $e): bool
{
    $msg = strtolower($e->getMessage());
    return str_contains($msg, '2006')
        || str_contains($msg, '2013')
        || str_contains($msg, '2002')
        || str_contains($msg, '2003')
        || str_contains($msg, 'gone away')
        || str_contains($msg, 'lost connection')
        || str_contains($msg, 'broken pipe')
        || str_contains($msg, 'deadlock')
        || str_contains($msg, 'lock wait timeout')
        || str_contains($msg, 'packets out of order');
}

function handleApiRouteWithDbResilience(string $method, string $route): void
{
    $fallbackReason = null;
    $pdo = tryGetDbConnection($fallbackReason);

    try {
        executeApiRoute($pdo, $method, $route);
        return;
    } catch (Throwable $e) {
        if (!($pdo instanceof PDO)) {
            throw $e;
        }

        if (isPhpMissingSchemaError($e)) {
            try {
                ensureSchemaAndSeed($pdo, true);
                executeApiRoute($pdo, $method, $route);
                return;
            } catch (Throwable $retryErr) {
                $e = $retryErr;
            }
        } elseif (isPhpTransientDbError($e)) {
            try {
                $reconnectedPdo = tryGetDbConnection($fallbackReason, true);
                if ($reconnectedPdo instanceof PDO) {
                    executeApiRoute($reconnectedPdo, $method, $route);
                    return;
                }
            } catch (Throwable $retryErr) {
                $e = $retryErr;
            }
        }

        if (!isStrictDbMode()) {
            error_log('RuangKelas PHP MySQL runtime error, beralih otomatis ke database JSON data/: ' . $e->getMessage());
            executeApiRoute(null, $method, $route);
            return;
        }

        throw $e;
    }
}

if (!defined('RUANGKELAS_API_LIBRARY_ONLY')) {
    try {
        // Health check route
        if ($method === 'GET' && $route === '/health') {
            $checkDb = ($_GET['check'] ?? '') === 'db';
            $fallbackReason = null;
            $pdo = null;
            try {
                $pdo = tryGetDbConnection($fallbackReason);
            } catch (Throwable $e) {
                $fallbackReason = $e->getMessage();
                $pdo = null;
            }
            $driverName = $pdo instanceof PDO ? 'php-mysql' : 'php-local-json';

            if (!$checkDb) {
                jsonResponse(200, [
                    'ok' => true,
                    'mode' => APP_MODE,
                    'dbDriver' => $driverName,
                    'phpVersion' => PHP_VERSION,
                    'postgresConfigured' => false,
                    'standalone' => !($pdo instanceof PDO),
                ]);
            }

            $mysqlConnected = false;
            if ($pdo instanceof PDO) {
                try {
                    $pdo->query('SELECT 1');
                    $mysqlConnected = true;
                } catch (Throwable $e) {
                    try {
                        $reconnected = tryGetDbConnection($fallbackReason, true);
                        if ($reconnected instanceof PDO) {
                            $reconnected->query('SELECT 1');
                            $mysqlConnected = true;
                        }
                    } catch (Throwable $retryErr) {
                        $fallbackReason = $retryErr->getMessage();
                        $mysqlConnected = false;
                    }
                }
            }

            if (!$mysqlConnected) {
                $driverName = 'php-local-json';
                loadLocalJsonDb();
            }

            $strictFailed = !$mysqlConnected && isStrictDbMode();
            $payload = [
                'ok' => !$strictFailed,
                'mode' => APP_MODE,
                'dbDriver' => $driverName,
                'phpVersion' => PHP_VERSION,
                'postgresConfigured' => false,
                'mysqlConnected' => $mysqlConnected,
                'standalone' => !$mysqlConnected,
            ];
            if ($fallbackReason !== null && $fallbackReason !== '') {
                $payload['mysqlFallbackNote'] = $fallbackReason;
            }
            jsonResponse($strictFailed ? 503 : 200, $payload);
        }

        // Serve uploaded files publicly
        if ($method === 'GET' && preg_match('#^/uploads/([a-f0-9-]+\.(?:jpg|jpeg|png|webp|gif|svg|ico|pdf))$#i', $route, $m) === 1) {
            $rawName = $m[1];
            $realUploadDir = realpath(UPLOAD_DIR);
            $resolved = $realUploadDir !== false ? realpath($realUploadDir . DIRECTORY_SEPARATOR . $rawName) : false;
            if ($resolved === false || $realUploadDir === false || !str_starts_with($resolved, $realUploadDir . DIRECTORY_SEPARATOR) || !is_file($resolved)) {
                jsonResponse(404, ['error' => 'Dokumen tidak ditemukan.']);
            }
            $ext = strtolower(pathinfo($rawName, PATHINFO_EXTENSION));
            $mime = EXTENSION_TO_MIME[$ext] ?? 'application/octet-stream';
            header("Content-Type: {$mime}");
            header('X-Content-Type-Options: nosniff');
            header("Content-Disposition: inline; filename=\"{$rawName}\"");
            readfile($resolved);
            exit;
        }

        handleApiRouteWithDbResilience($method, $route);
    } catch (Throwable $e) {
        error_log('RuangKelas PHP API Error: ' . $e->getMessage());
        $safeHost = defined('DB_HOST') ? DB_HOST : 'localhost';
        $safeDb = defined('DB_NAME') ? DB_NAME : '';
        $msg = APP_MODE === 'localhost'
            ? 'Kesalahan server PHP/Database: ' . $e->getMessage()
            : "Gagal memproses database ({$safeHost}/{$safeDb}): " . $e->getMessage();
        jsonResponse(500, ['error' => $msg]);
    }
}

function executeApiRoute(?PDO $pdo, string $method, string $route): void
{
    // Public auth status
    if ($method === 'GET' && $route === '/auth/status') {
        $authSettings = repoGetSettingsWithAuth($pdo);
        $settings = $authSettings['settings'];
        $hasSavedHash = !empty($authSettings['adminPasswordHash']);
        $envAdminActive = !$hasSavedHash && ADMIN_PASSCODE !== '';
        jsonResponse(200, [
            'adminConfigured' => $hasSavedHash || $envAdminActive,
            'envAdminActive' => $envAdminActive,
            'className' => (string) $settings['className'],
            'schoolName' => (string) $settings['schoolName'],
            'academicYear' => (string) $settings['academicYear'],
        ]);
    }

    // First-run admin setup
    if ($method === 'POST' && $route === '/auth/admin-setup') {
        $authSettings = repoGetSettingsWithAuth($pdo);
        $settings = $authSettings['settings'];
        if (ADMIN_PASSCODE !== '' || !empty($authSettings['adminPasswordHash'])) {
            jsonResponse(403, ['error' => 'Kata sandi admin sudah dikonfigurasi.']);
        }
        $body = getRequestJsonBody();
        $password = $body['password'] ?? '';
        if (!is_string($password) || strlen($password) < 4 || strlen($password) > 128) {
            jsonResponse(400, ['error' => 'Kata sandi admin harus 4 hingga 128 karakter.']);
        }
        repoSetAdminPasswordHash($pdo, hashPasswordForStorage($password, $pdo));

        $user = [
            'role' => 'admin',
            'displayName' => (string) $settings['homeroomTeacher'],
        ];
        repoRecordAuthSession($pdo, 'admin-setup', $user);
        jsonResponse(201, ['token' => signSessionToken($user), 'user' => $user]);
    }

    // First-time student password setup
    if ($method === 'POST' && $route === '/auth/student-setup') {
        $body = getRequestJsonBody();
        $nis = trim((string) ($body['nis'] ?? ''));
        $password = $body['password'] ?? '';
        if ($nis === '') {
            jsonResponse(400, ['error' => 'NIS siswa wajib diisi.']);
        }
        if (!is_string($password) || strlen($password) < 4 || strlen($password) > 128) {
            jsonResponse(400, ['error' => 'Kata sandi siswa harus 4 hingga 128 karakter.']);
        }

        $student = repoFindStudentByNis($pdo, $nis);
        if (!$student) {
            jsonResponse(404, ['error' => 'NIS tidak terdaftar di kelas ini.']);
        }
        if (!empty($student['passwordHash'])) {
            jsonResponse(409, ['error' => 'Akun siswa ini sudah aktif. Silakan masuk menggunakan kata sandi Anda.']);
        }

        repoSetStudentPasswordHash($pdo, (string) $student['id'], hashPasswordForStorage($password, $pdo));

        $user = [
            'role' => 'siswa',
            'displayName' => (string) $student['name'],
            'studentId' => (string) $student['id'],
            'nis' => (string) $student['nis'],
            'absenNo' => (int) $student['absenNo'],
        ];
        repoRecordAuthSession($pdo, 'student-setup', $user);
        jsonResponse(201, ['token' => signSessionToken($user), 'user' => $user]);
    }

    // Unified login
    if ($method === 'POST' && $route === '/auth/login') {
        $body = getRequestJsonBody();
        $role = $body['role'] ?? '';
        $nis = trim((string) ($body['nis'] ?? ''));
        $password = $body['password'] ?? '';

        if ($role !== 'admin' && $role !== 'siswa') {
            jsonResponse(400, ['error' => 'Pilih peran login Admin atau Siswa.']);
        }
        if (!is_string($password) || $password === '') {
            jsonResponse(400, ['error' => 'Kata sandi wajib diisi.']);
        }

        if ($role === 'admin') {
            $authSettings = repoGetSettingsWithAuth($pdo);
            $settings = $authSettings['settings'];
            $storedHash = (string) ($authSettings['adminPasswordHash'] ?? '');
            $envPass = ADMIN_PASSCODE;

            $valid = false;
            if ($storedHash !== '' && verifyPasswordHash($password, $storedHash)) {
                $valid = true;
            } elseif ($envPass !== '' && hash_equals(hash('sha256', $password), hash('sha256', $envPass))) {
                $valid = true;
            }

            if ($storedHash === '' && $envPass === '') {
                jsonResponse(409, [
                    'code' => 'ADMIN_SETUP_REQUIRED',
                    'error' => 'Kata sandi admin belum diatur. Silakan buat kata sandi terlebih dahulu.',
                ]);
            }
            if (!$valid) {
                jsonResponse(401, ['error' => 'Kata sandi admin salah.']);
            }

            $user = [
                'role' => 'admin',
                'displayName' => (string) $settings['homeroomTeacher'],
            ];
            repoRecordAuthSession($pdo, 'login', $user);
            jsonResponse(200, ['token' => signSessionToken($user), 'user' => $user]);
        }

        if ($nis === '') {
            jsonResponse(400, ['error' => 'NIS siswa wajib diisi.']);
        }
        $student = repoFindStudentByNis($pdo, $nis);
        if (!$student) {
            jsonResponse(401, ['error' => 'NIS tidak terdaftar di daftar siswa kelas ini.']);
        }
        $studentHash = (string) ($student['passwordHash'] ?? '');
        if ($studentHash === '') {
            jsonResponse(409, [
                'code' => 'STUDENT_SETUP_REQUIRED',
                'studentName' => (string) $student['name'],
                'error' => 'Akun siswa ini belum memiliki kata sandi. Silakan aktivasi akun terlebih dahulu.',
            ]);
        }
        if (!verifyPasswordHash($password, $studentHash)) {
            jsonResponse(401, ['error' => 'Kata sandi siswa salah.']);
        }

        $user = [
            'role' => 'siswa',
            'displayName' => (string) $student['name'],
            'studentId' => (string) $student['id'],
            'nis' => (string) $student['nis'],
            'absenNo' => (int) $student['absenNo'],
        ];
        repoRecordAuthSession($pdo, 'login', $user);
        jsonResponse(200, ['token' => signSessionToken($user), 'user' => $user]);
    }

    if ($method === 'GET' && $route === '/auth/me') {
        $user = requireAuth($pdo);
        jsonResponse(200, ['user' => $user]);
    }

    if ($method === 'POST' && $route === '/auth/change-admin-password') {
        requireAdmin($pdo);
        $body = getRequestJsonBody();
        $currentPassword = $body['currentPassword'] ?? '';
        $newPassword = $body['newPassword'] ?? '';

        if (!is_string($currentPassword) || $currentPassword === '') {
            jsonResponse(400, ['error' => 'Kata sandi saat ini wajib diisi.']);
        }
        if (!is_string($newPassword) || strlen($newPassword) < 4 || strlen($newPassword) > 128) {
            jsonResponse(400, ['error' => 'Kata sandi baru harus terdiri dari 4 hingga 128 karakter.']);
        }

        $authSettings = repoGetSettingsWithAuth($pdo);
        $storedHash = (string) ($authSettings['adminPasswordHash'] ?? '');
        $envPass = ADMIN_PASSCODE;

        $validCurrent =
            ($storedHash !== '' && verifyPasswordHash($currentPassword, $storedHash)) ||
            ($envPass !== '' && hash_equals(hash('sha256', $currentPassword), hash('sha256', $envPass)));

        if (!$validCurrent) {
            jsonResponse(401, ['error' => 'Kata sandi saat ini salah.']);
        }

        repoSetAdminPasswordHash($pdo, hashPasswordForStorage($newPassword, $pdo));
        jsonResponse(200, ['updated' => true]);
    }

    if ($method === 'POST' && $route === '/admin/activate-student') {
        requireAdmin($pdo);
        $body = getRequestJsonBody();
        $studentId = $body['studentId'] ?? '';
        $password = $body['password'] ?? '';

        if (!is_string($studentId) || trim($studentId) === '') {
            jsonResponse(400, ['error' => 'ID siswa wajib dipilih.']);
        }
        if (!is_string($password) || strlen($password) < 4 || strlen($password) > 128) {
            jsonResponse(400, ['error' => 'Kata sandi siswa harus terdiri dari 4 hingga 128 karakter.']);
        }

        $student = repoFindStudentById($pdo, trim($studentId));
        if (!$student) {
            jsonResponse(404, ['error' => 'Siswa tidak ditemukan.']);
        }

        repoSetStudentPasswordHash($pdo, (string) $student['id'], hashPasswordForStorage($password, $pdo));
        jsonResponse(200, ['updated' => true, 'studentName' => (string) $student['name']]);
    }

    // Modul: Analitik
    if ($method === 'GET' && $route === '/analitik') {
        requireAuth($pdo);
        $db = repoGetBootstrapData($pdo);
        jsonResponse(200, calculateClassAnalytics($db));
    }

    // Modul: Kas Kelas (Pemasukan & Pengeluaran)
    if ($method === 'GET' && $route === '/kas-kelas') {
        requireAuth($pdo);
        jsonResponse(200, handleKasKelasGet($pdo));
    }

    // Modul: Tagihan
    if ($method === 'GET' && $route === '/tagihan') {
        requireAuth($pdo);
        jsonResponse(200, handleTagihanGet($pdo));
    }

    // Modul: Absensi
    if ($method === 'GET' && $route === '/absensi') {
        requireAuth($pdo);
        jsonResponse(200, handleAbsensiGet($pdo));
    }

    // Modul: Kelas & Siswa
    if ($method === 'GET' && $route === '/kelas-siswa') {
        requireAuth($pdo);
        jsonResponse(200, handleKelasSiswaGet($pdo));
    }

    // Bootstrap all class data
    if ($method === 'GET' && $route === '/bootstrap') {
        requireAuth($pdo);
        jsonResponse(200, repoGetBootstrapData($pdo));
    }

    // Update class settings (Admin only)
    if ($method === 'PATCH' && $route === '/settings') {
        requireAdmin($pdo);
        $authSettings = repoGetSettingsWithAuth($pdo);
        $current = $authSettings['settings'];
        $body = getRequestJsonBody();

        $monthlyDueAmount = (int) $current['monthlyDueAmount'];
        if (isset($body['monthlyDueAmount']) && is_numeric($body['monthlyDueAmount']) && (float) $body['monthlyDueAmount'] >= 1000) {
            $monthlyDueAmount = (int) round((float) $body['monthlyDueAmount']);
        }

        $dueDayOfMonth = (int) $current['dueDayOfMonth'];
        if (isset($body['dueDayOfMonth']) && is_int($body['dueDayOfMonth']) && $body['dueDayOfMonth'] >= 1 && $body['dueDayOfMonth'] <= 28) {
            $dueDayOfMonth = $body['dueDayOfMonth'];
        }

        $reminderTemplate = (string) $current['reminderTemplate'];
        if (isset($body['reminderTemplate']) && is_string($body['reminderTemplate']) && trim($body['reminderTemplate']) !== '') {
            $reminderTemplate = safeMbSubstr(trim($body['reminderTemplate']), 0, 600);
        }

        $className = (string) $current['className'];
        if (isset($body['className']) && is_string($body['className']) && trim($body['className']) !== '') {
            $className = safeMbSubstr(trim($body['className']), 0, 40);
        }

        $schoolName = (string) $current['schoolName'];
        if (isset($body['schoolName']) && is_string($body['schoolName']) && trim($body['schoolName']) !== '') {
            $schoolName = safeMbSubstr(trim($body['schoolName']), 0, 80);
        }

        $academicYear = (string) $current['academicYear'];
        if (isset($body['academicYear']) && is_string($body['academicYear']) && trim($body['academicYear']) !== '') {
            $academicYear = safeMbSubstr(trim($body['academicYear']), 0, 20);
        }

        $homeroomTeacher = (string) $current['homeroomTeacher'];
        if (isset($body['homeroomTeacher']) && is_string($body['homeroomTeacher']) && trim($body['homeroomTeacher']) !== '') {
            $homeroomTeacher = safeMbSubstr(trim($body['homeroomTeacher']), 0, 80);
        }

        $treasurerName = (string) $current['treasurerName'];
        if (isset($body['treasurerName']) && is_string($body['treasurerName']) && trim($body['treasurerName']) !== '') {
            $treasurerName = safeMbSubstr(trim($body['treasurerName']), 0, 80);
        }

        $homeroomAvatarUrl = $current['homeroomAvatarUrl'] ?? null;
        if (array_key_exists('homeroomAvatarUrl', $body)) {
            if ($body['homeroomAvatarUrl'] === '') {
                $homeroomAvatarUrl = null;
            } elseif (isSafeProofUrl($body['homeroomAvatarUrl'])) {
                $homeroomAvatarUrl = (string) $body['homeroomAvatarUrl'];
            }
        }

        $schoolLogoUrl = $current['schoolLogoUrl'] ?? null;
        if (array_key_exists('schoolLogoUrl', $body)) {
            if ($body['schoolLogoUrl'] === '') {
                $schoolLogoUrl = null;
            } elseif (isSafeProofUrl($body['schoolLogoUrl'])) {
                $schoolLogoUrl = (string) $body['schoolLogoUrl'];
            }
        }

        $websiteIconUrl = $current['websiteIconUrl'] ?? null;
        if (array_key_exists('websiteIconUrl', $body)) {
            if ($body['websiteIconUrl'] === '') {
                $websiteIconUrl = null;
            } elseif (isSafeProofUrl($body['websiteIconUrl'])) {
                $websiteIconUrl = (string) $body['websiteIconUrl'];
            }
        }

        $saved = repoUpdateSettings($pdo, [
            'className' => $className,
            'schoolName' => $schoolName,
            'academicYear' => $academicYear,
            'homeroomTeacher' => $homeroomTeacher,
            'homeroomAvatarUrl' => $homeroomAvatarUrl,
            'treasurerName' => $treasurerName,
            'monthlyDueAmount' => $monthlyDueAmount,
            'dueDayOfMonth' => $dueDayOfMonth,
            'reminderTemplate' => $reminderTemplate,
            'schoolLogoUrl' => $schoolLogoUrl,
            'websiteIconUrl' => $websiteIconUrl,
        ]);

        jsonResponse(200, $saved);
    }

    // Upload supporting proof document
    if ($method === 'POST' && $route === '/uploads') {
        requireAuth($pdo);
        $body = getRequestJsonBody();
        $fileName = $body['fileName'] ?? null;
        $mimeType = $body['mimeType'] ?? null;
        $dataBase64 = $body['dataBase64'] ?? null;

        if (!is_string($mimeType) || !isset(ALLOWED_MIME_EXTENSIONS[$mimeType])) {
            jsonResponse(400, ['error' => 'Format file tidak didukung. Gunakan JPG, PNG, WebP, GIF, SVG, ICO, atau PDF.']);
        }
        if (!is_string($dataBase64) || $dataBase64 === '') {
            jsonResponse(400, ['error' => 'Data file kosong.']);
        }

        $cleanBase64 = str_contains($dataBase64, ',') ? explode(',', $dataBase64, 2)[1] : $dataBase64;
        $bytes = base64_decode($cleanBase64, true);
        if ($bytes === false || strlen($bytes) === 0 || strlen($bytes) > 10 * 1024 * 1024) {
            jsonResponse(400, ['error' => 'Ukuran file maksimal 10 MB.']);
        }

        if (!verifyMagicBytes($bytes, $mimeType)) {
            jsonResponse(400, ['error' => 'Isi file tidak cocok dengan tipe dokumen yang dipilih.']);
        }

        if (!is_dir(UPLOAD_DIR) && !@mkdir(UPLOAD_DIR, 0755, true)) {
            jsonResponse(500, ['error' => 'Direktori penyimpanan upload tidak dapat dibuat.']);
        }

        $ext = ALLOWED_MIME_EXTENSIONS[$mimeType];
        $storedName = generateUuidV4() . '.' . $ext;
        $targetPath = UPLOAD_DIR . DIRECTORY_SEPARATOR . $storedName;

        if (@file_put_contents($targetPath, $bytes, LOCK_EX) === false) {
            jsonResponse(500, ['error' => 'Gagal menulis file upload ke server. Pastikan folder data/uploads memiliki izin tulis.']);
        }

        $safeDisplayName = is_string($fileName) && trim($fileName) !== ''
            ? safeMbSubstr(basename(trim($fileName)), 0, 120)
            : $storedName;

        jsonResponse(201, [
            'url' => "/api/uploads/{$storedName}",
            'fileName' => $safeDisplayName,
            'mimeType' => $mimeType,
        ]);
    }

    // Create cash transaction
    if ($method === 'POST' && $route === '/cash-transactions') {
        requireAuth($pdo);
        $body = getRequestJsonBody();
        $date = $body['date'] ?? null;
        $type = $body['type'] ?? null;
        $category = $body['category'] ?? null;
        $description = $body['description'] ?? null;
        $amount = $body['amount'] ?? null;
        $studentId = $body['studentId'] ?? null;
        $dueMonth = $body['dueMonth'] ?? null;
        $dueWeek = $body['dueWeek'] ?? null;
        $recordedBy = $body['recordedBy'] ?? null;

        if (!isValidDateString($date)) {
            jsonResponse(400, ['error' => 'Format tanggal tidak valid (YYYY-MM-DD).']);
        }
        if ($type !== 'masuk' && $type !== 'keluar') {
            jsonResponse(400, ['error' => 'Tipe transaksi harus masuk atau keluar.']);
        }
        if (!is_string($category) || trim($category) === '') {
            jsonResponse(400, ['error' => 'Kategori wajib diisi.']);
        }
        if (!is_string($description) || trim($description) === '') {
            jsonResponse(400, ['error' => 'Keterangan transaksi wajib diisi.']);
        }
        if (!is_numeric($amount) || (float) $amount <= 0) {
            jsonResponse(400, ['error' => 'Nominal harus lebih besar dari Rp 0.']);
        }

        $authSettings = repoGetSettingsWithAuth($pdo);
        $settings = $authSettings['settings'];
        $resolvedStudentId = is_string($studentId) && trim($studentId) !== '' ? trim($studentId) : null;
        $resolvedDueMonth = isValidMonthString($dueMonth)
            ? $dueMonth
            : ($resolvedStudentId !== null && $type === 'masuk' ? substr($date, 0, 7) : null);
        $resolvedDueWeek = is_int($dueWeek) && $dueWeek >= 1 && $dueWeek <= 5 ? $dueWeek : null;

        $txId = 'kas-' . substr(generateUuidV4(), 0, 8);
        $createdAt = isoNow();
        $finalRecordedBy = is_string($recordedBy) && trim($recordedBy) !== ''
            ? safeMbSubstr(trim($recordedBy), 0, 80)
            : (string) $settings['treasurerName'];

        $created = repoCreateCashTransaction($pdo, [
            'id' => $txId,
            'date' => $date,
            'type' => $type,
            'category' => safeMbSubstr(trim($category), 0, 60),
            'description' => safeMbSubstr(trim($description), 0, 240),
            'amount' => (int) round((float) $amount),
            'studentId' => $resolvedStudentId,
            'dueMonth' => $resolvedDueMonth,
            'dueWeek' => $resolvedDueWeek,
            'recordedBy' => $finalRecordedBy,
            'createdAt' => $createdAt,
        ]);

        jsonResponse(201, $created);
    }

    // Delete cash transaction (Admin only)
    if ($method === 'DELETE' && preg_match('#^/cash-transactions/([^/]+)$#', $route, $m) === 1) {
        requireAdmin($pdo);
        $id = urldecode($m[1]);
        if (!repoDeleteCashTransaction($pdo, $id)) {
            jsonResponse(404, ['error' => 'Transaksi tidak ditemukan.']);
        }
        jsonResponse(200, ['deleted' => $id]);
    }

    // Delete ALL cash transactions (Admin only)
    if ($method === 'DELETE' && $route === '/cash-transactions') {
        requireAdmin($pdo);
        $res = repoDeleteAllCashTransactions($pdo);
        jsonResponse(200, array_merge(['deletedAll' => true], $res));
    }

    // Ensure month dues exist
    if ($method === 'POST' && $route === '/monthly-dues/ensure-month') {
        requireAuth($pdo);
        $body = getRequestJsonBody();
        $month = $body['month'] ?? null;
        if (!isValidMonthString($month)) {
            jsonResponse(400, ['error' => 'Format bulan harus YYYY-MM.']);
        }
        jsonResponse(200, ensureMonthDuesExist($pdo, $month));
    }

    // Toggle full monthly due status
    if ($method === 'POST' && $route === '/monthly-dues/toggle') {
        $user = requireAuth($pdo);
        $body = getRequestJsonBody();
        $month = $body['month'] ?? null;
        $studentId = $body['studentId'] ?? null;
        $status = $body['status'] ?? null;
        $recordToCash = ($body['recordToCash'] ?? false) === true;
        $paidAt = $body['paidAt'] ?? null;

        if (!isValidMonthString($month) || !is_string($studentId)) {
            jsonResponse(400, ['error' => 'Data bulan atau siswa tidak valid.']);
        }
        if ($status !== 'lunas' && $status !== 'belum_lunas') {
            jsonResponse(400, ['error' => 'Status tagihan tidak valid.']);
        }
        if ($status === 'belum_lunas' && ($user['role'] ?? '') !== 'admin') {
            jsonResponse(403, ['error' => 'Akun siswa tidak diperbolehkan menghapus status pembayaran yang sudah tersimpan.']);
        }

        ensureMonthDuesExist($pdo, $month);
        $authSettings = repoGetSettingsWithAuth($pdo);
        $settings = $authSettings['settings'];

        $student = repoFindStudentById($pdo, $studentId);
        if (!$student) {
            jsonResponse(404, ['error' => 'Siswa tidak ditemukan.']);
        }

        $dueId = "due-{$month}-{$studentId}";
        $currentDue = repoGetDueById($pdo, $dueId);
        if (!$currentDue) {
            jsonResponse(404, ['error' => 'Catatan tagihan tidak ditemukan.']);
        }

        $effectiveDate = isValidDateString($paidAt) ? $paidAt : date('Y-m-d');
        $weekCount = getMonthWeekCount($month);
        $wasUnpaid = ($currentDue['status'] ?? '') === 'belum_lunas';
        $nextPaidWeeks = $status === 'lunas' ? range(1, $weekCount) : [];
        $nextPaidAt = $status === 'lunas' ? $effectiveDate : null;

        $updatedDue = repoUpdateMonthlyDue($pdo, $dueId, [
            'status' => $status,
            'paidWeeks' => $nextPaidWeeks,
            'paidAt' => $nextPaidAt,
        ]);

        $createdCashTx = null;
        if ($status === 'lunas' && $wasUnpaid && $recordToCash) {
            $createdCashTx = repoCreateCashTransaction($pdo, [
                'id' => 'kas-' . substr(generateUuidV4(), 0, 8),
                'date' => $effectiveDate,
                'type' => 'masuk',
                'category' => 'Iuran Kas Bulanan',
                'description' => "Pembayaran kas bulan {$month} — {$student['name']}",
                'amount' => (int) $currentDue['amount'],
                'studentId' => $student['id'],
                'dueMonth' => $month,
                'dueWeek' => null,
                'recordedBy' => (string) $settings['treasurerName'],
                'createdAt' => isoNow(),
            ]);
        }

        $resPayload = ['due' => $updatedDue];
        if ($createdCashTx !== null) {
            $resPayload['createdCashTx'] = $createdCashTx;
        }
        jsonResponse(200, $resPayload);
    }

    // Toggle weekly due status (synced with cash ledger)
    if ($method === 'POST' && $route === '/monthly-dues/toggle-week') {
        $user = requireAuth($pdo);
        $body = getRequestJsonBody();
        $month = $body['month'] ?? null;
        $studentId = $body['studentId'] ?? null;
        $weekNumber = $body['weekNumber'] ?? null;
        $paid = $body['paid'] ?? null;
        $paidAt = $body['paidAt'] ?? null;

        if (!isValidMonthString($month) || !is_string($studentId)) {
            jsonResponse(400, ['error' => 'Data bulan atau siswa tidak valid.']);
        }
        $weekCount = getMonthWeekCount($month);
        if (!is_int($weekNumber) || $weekNumber < 1 || $weekNumber > $weekCount) {
            jsonResponse(400, ['error' => 'Nomor minggu tidak valid untuk bulan tersebut.']);
        }
        if (!is_bool($paid)) {
            jsonResponse(400, ['error' => 'Status pembayaran minggu harus boolean.']);
        }
        if (!$paid && ($user['role'] ?? '') !== 'admin') {
            jsonResponse(403, ['error' => 'Akun siswa tidak dapat menghapus setoran kas yang sudah tersimpan.']);
        }

        ensureMonthDuesExist($pdo, $month);
        $authSettings = repoGetSettingsWithAuth($pdo);
        $settings = $authSettings['settings'];
        $student = repoFindStudentById($pdo, $studentId);
        if (!$student) {
            jsonResponse(404, ['error' => 'Siswa tidak ditemukan.']);
        }

        $dueId = "due-{$month}-{$studentId}";
        $currentDue = repoGetDueById($pdo, $dueId);
        if (!$currentDue) {
            jsonResponse(404, ['error' => 'Catatan tagihan tidak ditemukan.']);
        }

        $allCash = repoGetAllCashTransactions($pdo);
        $monthlyAmount = (int) $settings['monthlyDueAmount'];
        $weeklyAmount = max(1000, (int) round($monthlyAmount / $weekCount));
        $currentDerived = deriveStudentMonthPaymentFromCash($studentId, $month, $monthlyAmount, $allCash);
        $effectiveDate = isValidDateString($paidAt)
            ? $paidAt
            : $month . '-' . str_pad((string) min(28, ($weekNumber - 1) * 7 + 3), 2, '0', STR_PAD_LEFT);

        if ($paid) {
            if (!in_array($weekNumber, $currentDerived['paidWeeks'], true)) {
                $remainingNeed = max(0, $monthlyAmount - $currentDerived['paidAmount']);
                $amountToAdd = (count($currentDerived['paidWeeks']) + 1 >= $weekCount && $remainingNeed > 0)
                    ? $remainingNeed
                    : $weeklyAmount;

                repoCreateCashTransaction($pdo, [
                    'id' => 'kas-' . substr(generateUuidV4(), 0, 8),
                    'date' => $effectiveDate,
                    'type' => 'masuk',
                    'category' => 'Iuran Kas Bulanan',
                    'description' => "Iuran kas {$month} Minggu {$weekNumber} — {$student['name']}",
                    'amount' => max(1000, $amountToAdd),
                    'studentId' => $student['id'],
                    'dueMonth' => $month,
                    'dueWeek' => $weekNumber,
                    'recordedBy' => (string) $settings['treasurerName'],
                    'createdAt' => isoNow(),
                ]);
            }
        } else {
            $exactWeekTxs = array_values(array_filter(
                $currentDerived['matchingTransactions'],
                static fn (array $tx): bool => ($tx['dueWeek'] ?? null) === $weekNumber
            ));
            if (count($exactWeekTxs) > 0) {
                foreach ($exactWeekTxs as $tx) {
                    repoDeleteCashTransaction($pdo, (string) $tx['id']);
                }
            } elseif (count($currentDerived['matchingTransactions']) > 0) {
                $sampleTx = $currentDerived['matchingTransactions'][0];
                foreach ($currentDerived['matchingTransactions'] as $tx) {
                    repoDeleteCashTransaction($pdo, (string) $tx['id']);
                }
                $remainingWeeks = array_values(array_filter(
                    $currentDerived['paidWeeks'],
                    static fn (int $w): bool => $w !== $weekNumber
                ));
                foreach ($remainingWeeks as $wk) {
                    repoCreateCashTransaction($pdo, [
                        'id' => 'kas-' . substr(generateUuidV4(), 0, 8),
                        'date' => $sampleTx['date'] ?: getDefaultDateForMonthWeek($month, $wk),
                        'type' => 'masuk',
                        'category' => 'Iuran Kas Bulanan',
                        'description' => "Iuran kas {$month} Minggu {$wk} — {$student['name']}",
                        'amount' => $weeklyAmount,
                        'studentId' => $student['id'],
                        'dueMonth' => $month,
                        'dueWeek' => $wk,
                        'recordedBy' => $sampleTx['recordedBy'] ?: (string) $settings['treasurerName'],
                        'createdAt' => isoNow(),
                    ]);
                }
            }
        }

        $refreshedCash = repoGetAllCashTransactions($pdo);
        $nextDerived = deriveStudentMonthPaymentFromCash($studentId, $month, $monthlyAmount, $refreshedCash);

        $updatedDue = repoUpdateMonthlyDue($pdo, $dueId, [
            'amount' => $monthlyAmount,
            'paidWeeks' => $nextDerived['paidWeeks'],
            'status' => $nextDerived['status'],
            'paidAt' => $nextDerived['paidAt'],
        ]);

        jsonResponse(200, [
            'due' => $updatedDue,
            'cashTransactions' => $refreshedCash,
        ]);
    }

    // Record due reminders
    if ($method === 'POST' && $route === '/monthly-dues/remind') {
        requireAuth($pdo);
        $body = getRequestJsonBody();
        $month = $body['month'] ?? null;
        $studentIds = $body['studentIds'] ?? null;

        if (!isValidMonthString($month)) {
            jsonResponse(400, ['error' => 'Format bulan harus YYYY-MM.']);
        }

        ensureMonthDuesExist($pdo, $month);
        $authSettings = repoGetSettingsWithAuth($pdo);
        $settings = $authSettings['settings'];

        $targetSet = is_array($studentIds)
            ? array_flip(array_values(array_filter($studentIds, 'is_string')))
            : null;

        $updatedDues = repoRemindMonthlyDues($pdo, $month, $targetSet, (int) $settings['monthlyDueAmount']);

        jsonResponse(200, [
            'updatedCount' => count($updatedDues),
            'updatedDues' => $updatedDues,
        ]);
    }

    // Save attendance record
    if ($method === 'POST' && $route === '/attendance') {
        $user = requireAuth($pdo);
        $body = getRequestJsonBody();
        $date = $body['date'] ?? null;
        $studentId = $body['studentId'] ?? null;
        $status = $body['status'] ?? null;
        $reason = $body['reason'] ?? null;
        $proofUrl = $body['proofUrl'] ?? null;
        $proofFileName = $body['proofFileName'] ?? null;
        $proofMimeType = $body['proofMimeType'] ?? null;

        if (!isValidDateString($date)) {
            jsonResponse(400, ['error' => 'Format tanggal tidak valid (YYYY-MM-DD).']);
        }
        if (!is_string($studentId) || trim($studentId) === '') {
            jsonResponse(404, ['error' => 'Siswa tidak ditemukan.']);
        }
        if (!in_array($status, ['hadir', 'sakit', 'izin', 'alpha'], true)) {
            jsonResponse(400, ['error' => 'Status kehadiran tidak valid.']);
        }
        if (($status === 'sakit' || $status === 'izin') && !isSafeProofUrl($proofUrl)) {
            jsonResponse(400, [
                'error' => 'Bukti upload surat keterangan atau foto wajib dilampirkan untuk status Sakit atau Izin.',
            ]);
        }

        if (!repoVerifyStudentExists($pdo, $studentId)) {
            jsonResponse(404, ['error' => 'Siswa tidak ditemukan.']);
        }

        $recordId = "att-{$date}-{$studentId}";
        $existingRec = repoGetAttendanceById($pdo, $recordId);
        if ($existingRec !== null && ($user['role'] ?? '') !== 'admin') {
            jsonResponse(403, [
                'error' => 'Catatan absensi pada tanggal tersebut sudah tersimpan. Akun siswa hanya dapat menambahkan data baru.',
            ]);
        }

        $finalReason = ($status !== 'hadir' && is_string($reason) && trim($reason) !== '')
            ? safeMbSubstr(trim($reason), 0, 280)
            : null;
        $finalProofUrl = ($status === 'sakit' || $status === 'izin') ? (string) $proofUrl : null;
        $finalProofFileName = ($status === 'sakit' || $status === 'izin') && is_string($proofFileName)
            ? safeMbSubstr($proofFileName, 0, 120)
            : null;
        $finalProofMimeType = ($status === 'sakit' || $status === 'izin') && is_string($proofMimeType)
            ? safeMbSubstr($proofMimeType, 0, 60)
            : null;

        $saved = repoUpsertAttendance($pdo, [
            'id' => $recordId,
            'date' => $date,
            'studentId' => $studentId,
            'status' => $status,
            'reason' => $finalReason,
            'proofUrl' => $finalProofUrl,
            'proofFileName' => $finalProofFileName,
            'proofMimeType' => $finalProofMimeType,
            'recordedAt' => isoNow(),
        ]);

        jsonResponse(201, $saved);
    }

    // Bulk mark present
    if ($method === 'POST' && $route === '/attendance/bulk-present') {
        requireAuth($pdo);
        $body = getRequestJsonBody();
        $date = $body['date'] ?? null;
        if (!isValidDateString($date)) {
            jsonResponse(400, ['error' => 'Format tanggal tidak valid.']);
        }

        $created = repoBulkMarkPresent($pdo, $date);
        jsonResponse(200, [
            'createdCount' => count($created),
            'created' => $created,
        ]);
    }

    // Delete attendance record (Admin only)
    if ($method === 'DELETE' && preg_match('#^/attendance/([^/]+)$#', $route, $m) === 1) {
        requireAdmin($pdo);
        $id = urldecode($m[1]);
        if (!repoDeleteAttendance($pdo, $id)) {
            jsonResponse(404, ['error' => 'Data absensi tidak ditemukan.']);
        }
        jsonResponse(200, ['deleted' => $id]);
    }

    // Delete ALL attendance records (Admin only)
    if ($method === 'DELETE' && $route === '/attendance') {
        requireAdmin($pdo);
        $res = repoDeleteAllAttendance($pdo);
        jsonResponse(200, array_merge(['deletedAll' => true], $res));
    }

    // Create student
    if ($method === 'POST' && $route === '/students') {
        requireAuth($pdo);
        $body = getRequestJsonBody();
        $name = $body['name'] ?? null;
        $absenNo = $body['absenNo'] ?? null;
        $nis = $body['nis'] ?? null;
        $gender = $body['gender'] ?? null;
        $phone = $body['phone'] ?? '';
        $parentPhone = $body['parentPhone'] ?? '';
        $role = $body['role'] ?? null;
        $avatarUrl = $body['avatarUrl'] ?? null;

        if (!is_string($name) || strlen(trim($name)) < 2) {
            jsonResponse(400, ['error' => 'Nama siswa minimal 2 karakter.']);
        }
        if ($gender !== 'L' && $gender !== 'P') {
            jsonResponse(400, ['error' => 'Jenis kelamin harus L atau P.']);
        }

        $nextAbsen = repoGetNextAbsenNo($pdo);
        $resolvedAbsen = (is_int($absenNo) && $absenNo >= 1) ? $absenNo : $nextAbsen;
        $resolvedNis = (is_string($nis) && trim($nis) !== '')
            ? trim($nis)
            : '25261' . str_pad((string) $resolvedAbsen, 3, '0', STR_PAD_LEFT);
        $newId = 'std-' . substr(generateUuidV4(), 0, 6);

        $created = repoCreateStudent($pdo, [
            'id' => $newId,
            'absenNo' => $resolvedAbsen,
            'nis' => safeMbSubstr($resolvedNis, 0, 20),
            'name' => safeMbSubstr(trim($name), 0, 80),
            'gender' => $gender,
            'phone' => is_string($phone) ? safeMbSubstr(trim($phone), 0, 24) : '',
            'parentPhone' => is_string($parentPhone) ? safeMbSubstr(trim($parentPhone), 0, 24) : '',
            'role' => (is_string($role) && trim($role) !== '') ? safeMbSubstr(trim($role), 0, 40) : null,
            'avatarUrl' => isSafeProofUrl($avatarUrl) ? (string) $avatarUrl : null,
        ]);

        jsonResponse(201, $created);
    }

    // Update student (Admin only)
    if ($method === 'PATCH' && preg_match('#^/students/([^/]+)$#', $route, $m) === 1) {
        requireAdmin($pdo);
        $id = urldecode($m[1]);
        $existing = repoFindStudentById($pdo, $id);
        if (!$existing) {
            jsonResponse(404, ['error' => 'Siswa tidak ditemukan.']);
        }

        $body = getRequestJsonBody();
        $name = $body['name'] ?? null;
        $absenNo = $body['absenNo'] ?? null;
        $nis = $body['nis'] ?? null;
        $gender = $body['gender'] ?? null;
        $phone = $body['phone'] ?? '';
        $parentPhone = $body['parentPhone'] ?? '';
        $role = $body['role'] ?? null;
        $avatarUrl = $body['avatarUrl'] ?? null;

        if (!is_string($name) || strlen(trim($name)) < 2) {
            jsonResponse(400, ['error' => 'Nama siswa minimal 2 karakter.']);
        }
        if ($gender !== 'L' && $gender !== 'P') {
            jsonResponse(400, ['error' => 'Jenis kelamin harus L atau P.']);
        }

        $resolvedAvatar = $existing['avatarUrl'] ?? null;
        if ($avatarUrl === '') {
            $resolvedAvatar = null;
        } elseif (isSafeProofUrl($avatarUrl)) {
            $resolvedAvatar = (string) $avatarUrl;
        }

        $updated = repoUpdateStudent($pdo, $id, [
            'absenNo' => (is_int($absenNo) && $absenNo >= 1) ? $absenNo : (int) $existing['absenNo'],
            'nis' => (is_string($nis) && trim($nis) !== '') ? safeMbSubstr(trim($nis), 0, 20) : (string) $existing['nis'],
            'name' => safeMbSubstr(trim($name), 0, 80),
            'gender' => $gender,
            'phone' => is_string($phone) ? safeMbSubstr(trim($phone), 0, 24) : '',
            'parentPhone' => is_string($parentPhone) ? safeMbSubstr(trim($parentPhone), 0, 24) : '',
            'role' => (is_string($role) && trim($role) !== '') ? safeMbSubstr(trim($role), 0, 40) : null,
            'avatarUrl' => $resolvedAvatar,
        ]);

        jsonResponse(200, $updated ?? $existing);
    }

    // Reset student password (Admin only)
    if ($method === 'POST' && preg_match('#^/students/([^/]+)/reset-password$#', $route, $m) === 1) {
        requireAdmin($pdo);
        $id = urldecode($m[1]);
        if (!repoFindStudentById($pdo, $id)) {
            jsonResponse(404, ['error' => 'Siswa tidak ditemukan.']);
        }
        repoSetStudentPasswordHash($pdo, $id, null);
        jsonResponse(200, ['reset' => $id]);
    }

    // Delete student (Admin only)
    if ($method === 'DELETE' && preg_match('#^/students/([^/]+)$#', $route, $m) === 1) {
        requireAdmin($pdo);
        $id = urldecode($m[1]);
        if (!repoDeleteStudent($pdo, $id)) {
            jsonResponse(404, ['error' => 'Siswa tidak ditemukan.']);
        }
        jsonResponse(200, ['deleted' => $id]);
    }

    // =========================================================================
    // BACKUP & RESTORE ENDPOINTS (ADMIN ONLY)
    // =========================================================================

    if ($method === 'GET' && $route === '/backup') {
        requireAdmin($pdo);
        $payload = repoBuildBackupPayload($pdo);
        $slug = repoFormatSlug((string) $payload['data']['settings']['className']);
        $dateStr = date('Y-m-d');
        header('Content-Disposition: attachment; filename="ruangkelas-backup-' . $slug . '-' . $dateStr . '.json"');
        jsonResponse(200, $payload);
    }

    if ($method === 'GET' && $route === '/backup/sql') {
        requireAdmin($pdo);
        $snapshot = repoExportFullSnapshot($pdo);
        $sql = repoGenerateLiveMysqlSqlDump($pdo);
        $slug = repoFormatSlug((string) $snapshot['settings']['className']);
        $dateStr = date('Y-m-d');
        jsonResponse(200, [
            'fileName' => "ruangkelas-backup-{$slug}-{$dateStr}.sql",
            'sql' => $sql,
            'summary' => [
                'students' => count($snapshot['students']),
                'cashTransactions' => count($snapshot['cashTransactions']),
                'monthlyDues' => count($snapshot['monthlyDues']),
                'attendanceRecords' => count($snapshot['attendanceRecords']),
                'uploads' => 0,
            ],
        ]);
    }

    if ($method === 'GET' && $route === '/backups') {
        requireAdmin($pdo);
        jsonResponse(200, ['snapshots' => repoListServerSnapshots()]);
    }

    if ($method === 'POST' && $route === '/backups') {
        requireAdmin($pdo);
        $created = repoSaveServerSnapshot($pdo, 'manual');
        jsonResponse(201, ['snapshot' => $created['meta']]);
    }

    if ($method === 'GET' && preg_match('#^/backups/([^/]+)$#', $route, $m) === 1) {
        requireAdmin($pdo);
        $id = urldecode($m[1]);
        $payload = repoReadServerSnapshotById($id);
        if ($payload === null) {
            jsonResponse(404, ['error' => 'Cadangan snapshot tidak ditemukan.']);
        }
        jsonResponse(200, $payload);
    }

    if ($method === 'DELETE' && preg_match('#^/backups/([^/]+)$#', $route, $m) === 1) {
        requireAdmin($pdo);
        $id = urldecode($m[1]);
        if (!repoDeleteServerSnapshot($id)) {
            jsonResponse(404, ['error' => 'Cadangan snapshot tidak ditemukan.']);
        }
        jsonResponse(200, ['deleted' => $id]);
    }

    if ($method === 'POST' && preg_match('#^/backups/([^/]+)/restore$#', $route, $m) === 1) {
        requireAdmin($pdo);
        $id = urldecode($m[1]);
        $payload = repoReadServerSnapshotById($id);
        if ($payload === null) {
            jsonResponse(404, ['error' => 'Cadangan snapshot tidak ditemukan.']);
        }
        try {
            $normalized = repoValidateAndNormalizeBackup($payload);
        } catch (RuntimeException $err) {
            jsonResponse(400, ['error' => $err->getMessage()]);
        }

        $body = getRequestJsonBody();
        $preserveAdmin = ($body['preserveCurrentAdminPassword'] ?? true) !== false;
        $restoreUploads = ($body['restoreUploads'] ?? true) !== false;

        $preRestoreBackupId = null;
        try {
            $autoSnap = repoSaveServerSnapshot($pdo, 'auto-pre-restore');
            $preRestoreBackupId = $autoSnap['meta']['id'];
        } catch (Throwable $ignored) {
        }

        repoRestoreFullDatabase($pdo, $normalized, $preserveAdmin, $restoreUploads);
        jsonResponse(200, [
            'restored' => true,
            'preRestoreBackupId' => $preRestoreBackupId,
            'summary' => $normalized['summary'],
        ]);
    }

    if ($method === 'POST' && $route === '/restore') {
        requireAdmin($pdo);
        $body = getRequestJsonBody();
        $candidate = array_key_exists('backup', $body) ? $body['backup'] : $body;
        try {
            $normalized = repoValidateAndNormalizeBackup($candidate);
        } catch (RuntimeException $err) {
            jsonResponse(400, ['error' => $err->getMessage()]);
        }

        $preserveAdmin = ($body['preserveCurrentAdminPassword'] ?? true) !== false;
        $restoreUploads = ($body['restoreUploads'] ?? true) !== false;

        $preRestoreBackupId = null;
        try {
            $autoSnap = repoSaveServerSnapshot($pdo, 'auto-pre-restore');
            $preRestoreBackupId = $autoSnap['meta']['id'];
        } catch (Throwable $ignored) {
        }

        repoRestoreFullDatabase($pdo, $normalized, $preserveAdmin, $restoreUploads);
        jsonResponse(200, [
            'restored' => true,
            'preRestoreBackupId' => $preRestoreBackupId,
            'summary' => $normalized['summary'],
        ]);
    }

    jsonResponse(404, ['error' => 'Endpoint API tidak ditemukan.']);
}

