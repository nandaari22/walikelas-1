<?php

declare(strict_types=1);

/**
 * Konfigurasi Aplikasi RuangKelas (PHP 8.1+ — Terpadu Localhost & Hosting Internet)
 * Terintegrasi langsung dengan sistem PHP & MySQL di root proyek (php/, assets/, data/, ruangkelas.sql).
 */

if (!defined('BASEPATH')) {
    define('BASEPATH', true);
}

if (!function_exists('str_contains')) {
    function str_contains(string $haystack, string $needle): bool
    {
        return $needle === '' || strpos($haystack, $needle) !== false;
    }
}
if (!function_exists('str_starts_with')) {
    function str_starts_with(string $haystack, string $needle): bool
    {
        return $needle === '' || strncmp($haystack, $needle, strlen($needle)) === 0;
    }
}
if (!function_exists('str_ends_with')) {
    function str_ends_with(string $haystack, string $needle): bool
    {
        if ($needle === '') {
            return true;
        }
        $len = strlen($needle);
        return strlen($haystack) >= $len && substr($haystack, -$len) === $needle;
    }
}

$config = array(
    'app_mode'       => '', // Kosongkan untuk deteksi otomatis ('localhost' | 'hosting')
    'base_url'       => '', // Opsional: isi domain lengkap atau gunakan APP_URL di .env
    'admin_passcode' => '', // Opsional: paksa kata sandi admin dari config server
    'session_secret' => '', // Opsional: secret token sesi (otomatis dibuat jika kosong)
);

// Muat file .env di root proyek (jika ada)
$envOverrides = [];
$dotEnvFile = __DIR__ . DIRECTORY_SEPARATOR . '.env';
if (is_file($dotEnvFile)) {
    $lines = file($dotEnvFile, FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES);
    if (is_array($lines)) {
        foreach ($lines as $line) {
            $trimmed = trim($line);
            if ($trimmed === '' || str_starts_with($trimmed, '#') || !str_contains($trimmed, '=')) {
                continue;
            }
            [$k, $v] = explode('=', $trimmed, 2);
            $key = trim($k);
            $val = trim($v);
            if (
                (str_starts_with($val, '"') && str_ends_with($val, '"')) ||
                (str_starts_with($val, "'") && str_ends_with($val, "'"))
            ) {
                $val = substr($val, 1, -1);
            }
            if ($key !== '') {
                $envOverrides[$key] = $val;
            }
        }
    }
}

$GLOBALS['RUANGKELAS_APP_CONFIG'] = $config;
$GLOBALS['RUANGKELAS_ENV_OVERRIDES'] = $envOverrides;

function isRealConfigEnvValue($value): bool
{
    if (!is_string($value)) {
        return false;
    }
    $trimmed = trim($value);
    if ($trimmed === '' || $trimmed === '<redacted>' || str_starts_with($trimmed, 'MY_')) {
        return false;
    }
    return true;
}

function resolveAppParam(string $key, $default = ''): string
{
    $appConfig = $GLOBALS['RUANGKELAS_APP_CONFIG'] ?? [];
    $envOverrides = $GLOBALS['RUANGKELAS_ENV_OVERRIDES'] ?? [];

    if (array_key_exists($key, $envOverrides) && isRealConfigEnvValue($envOverrides[$key])) {
        return trim((string) $envOverrides[$key]);
    }
    $envVal = getenv($key);
    if (isRealConfigEnvValue($envVal)) {
        return trim((string) $envVal);
    }
    if (isset($_ENV[$key]) && isRealConfigEnvValue($_ENV[$key])) {
        return trim((string) $_ENV[$key]);
    }
    if (isset($_SERVER[$key]) && isRealConfigEnvValue($_SERVER[$key])) {
        return trim((string) $_SERVER[$key]);
    }

    $configKey = strtolower($key);
    if (array_key_exists($configKey, $appConfig) && isRealConfigEnvValue((string) ($appConfig[$configKey] ?? ''))) {
        return trim((string) $appConfig[$configKey]);
    }

    return (string) $default;
}

function detectAppMode(): string
{
    $explicit = strtolower(trim(resolveAppParam('APP_MODE', '')));
    if (in_array($explicit, ['localhost', 'local'], true)) {
        return 'localhost';
    }
    if (in_array($explicit, ['hosting', 'production'], true)) {
        return 'hosting';
    }

    if (PHP_SAPI === 'cli') {
        return 'localhost';
    }

    $hostHeader = strtolower((string) ($_SERVER['HTTP_X_FORWARDED_HOST'] ?? $_SERVER['HTTP_HOST'] ?? $_SERVER['SERVER_NAME'] ?? ''));
    $hostOnly = preg_replace('/:\d+$/', '', trim(explode(',', $hostHeader)[0])) ?: '';
    $isLocalHost =
        $hostOnly === '' ||
        in_array($hostOnly, ['localhost', '127.0.0.1', '::1'], true) ||
        str_ends_with($hostOnly, '.local') ||
        str_ends_with($hostOnly, '.test');

    return $isLocalHost ? 'localhost' : 'hosting';
}

if (!defined('APP_MODE')) {
    define('APP_MODE', detectAppMode());
}

if (!defined('BASE_URL')) {
    $configuredBase = trim(resolveAppParam('APP_URL', resolveAppParam('BASE_URL', resolveAppParam('DOMAIN', ''))));
    if ($configuredBase !== '' && !preg_match('#^https?://#i', $configuredBase)) {
        $configuredBase = 'https://' . $configuredBase;
    }
    if ($configuredBase === '' && PHP_SAPI !== 'cli') {
        $forwardedProto = strtolower(trim(explode(',', (string) ($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? ''))[0]));
        $isHttps =
            $forwardedProto === 'https' ||
            (!empty($_SERVER['HTTPS']) && strtolower((string) $_SERVER['HTTPS']) !== 'off') ||
            ((string) ($_SERVER['SERVER_PORT'] ?? '') === '443');
        $hostHeader = trim(explode(',', (string) ($_SERVER['HTTP_X_FORWARDED_HOST'] ?? $_SERVER['HTTP_HOST'] ?? $_SERVER['SERVER_NAME'] ?? ''))[0]);
        if ($hostHeader !== '') {
            $configuredBase = ($isHttps ? 'https' : 'http') . '://' . $hostHeader;
        }
    }
    define('BASE_URL', rtrim($configuredBase, '/'));
}

if (!defined('ENVIRONMENT')) {
    $ciEnv = trim(resolveAppParam('CI_ENV', ''));
    define('ENVIRONMENT', $ciEnv !== '' ? $ciEnv : (APP_MODE === 'hosting' ? 'production' : 'development'));
}

if (!defined('ADMIN_PASSCODE')) {
    define('ADMIN_PASSCODE', resolveAppParam('ADMIN_PASSCODE', ''));
}

if (!defined('SESSION_SECRET')) {
    define('SESSION_SECRET', trim(resolveAppParam('SESSION_SECRET', '')));
}

if (!defined('DATA_DIR')) {
    define('DATA_DIR', __DIR__ . DIRECTORY_SEPARATOR . 'data');
}
if (!defined('UPLOAD_DIR')) {
    define('UPLOAD_DIR', DATA_DIR . DIRECTORY_SEPARATOR . 'uploads');
}
if (!defined('SESSION_TTL_SECONDS')) {
    define('SESSION_TTL_SECONDS', 86400);
}

function getSessionSecret(): string
{
    if (SESSION_SECRET !== '') {
        return SESSION_SECRET;
    }

    if (!is_dir(DATA_DIR)) {
        @mkdir(DATA_DIR, 0755, true);
    }

    $secretFile = DATA_DIR . DIRECTORY_SEPARATOR . '.session_secret';
    if (is_file($secretFile)) {
        $stored = trim((string) @file_get_contents($secretFile));
        if (strlen($stored) >= 32) {
            return $stored;
        }
    }

    $generated = bin2hex(random_bytes(32));
    if (@file_put_contents($secretFile, $generated, LOCK_EX) !== false) {
        return $generated;
    }

    $dbSeed = (defined('DB_HOST') ? DB_HOST : '') . '|' .
        (defined('DB_NAME') ? DB_NAME : '') . '|' .
        (defined('DB_USER') ? DB_USER : '') . '|' .
        (defined('DB_PASS') ? DB_PASS : '');
    return hash('sha256', __DIR__ . '|' . $dbSeed);
}

require_once __DIR__ . DIRECTORY_SEPARATOR . 'database.php';
