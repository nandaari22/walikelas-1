<?php

declare(strict_types=1);

/**
 * Konfigurasi & Koneksi Database MySQL / MariaDB (PHP 8.1+ — Localhost & Hosting Internet)
 */

defined('BASEPATH') OR exit('No direct script access allowed');

$active_group = 'default';
$query_builder = TRUE;

$db['default'] = array(
    'dsn'          => '',
    'hostname'     => 'localhost',
    'port'         => 3306,
    'username'     => 'root',
    'password'     => '',
    'database'     => 'ruangkelas',
    'dbdriver'     => 'mysqli',
    'db_driver'    => 'auto', // 'auto' (MySQL jika siap, otomatis fallback ke 6 file JSON terpisah di data/) | 'mysql' | 'json'
    'dbprefix'     => '',
    'pconnect'     => FALSE,
    'db_debug'     => (defined('ENVIRONMENT') ? ENVIRONMENT !== 'production' : TRUE),
    'cache_on'     => FALSE,
    'cachedir'     => '',
    'char_set'     => 'utf8mb4',
    'dbcollat'     => 'utf8mb4_unicode_ci',
    'swap_pre'     => '',
    'encrypt'      => FALSE,
    'compress'     => FALSE,
    'stricton'     => FALSE,
    'failover'     => array(),
    'save_queries' => TRUE,
);

$cfg = $db[$active_group];

function dbParam(string $envKey, string $fallback): string
{
    if (function_exists('resolveAppParam')) {
        $val = resolveAppParam($envKey, '');
        if ($val !== '') {
            return $val;
        }
    }
    return $fallback;
}

function dbParamAny(array $envKeys, string $fallback): string
{
    foreach ($envKeys as $envKey) {
        if (function_exists('resolveAppParam')) {
            $val = resolveAppParam($envKey, '');
            if ($val !== '') {
                return $val;
            }
        }
    }
    return $fallback;
}

if (!defined('DB_DRIVER')) {
    $rawDriver = strtolower(trim(dbParam('DB_DRIVER', (string) ($cfg['db_driver'] ?? 'auto'))));
    if (in_array($rawDriver, ['json', 'local-json', 'standalone'], true)) {
        define('DB_DRIVER', 'json');
    } elseif (in_array($rawDriver, ['mysql', 'mysqli', 'pdo_mysql'], true)) {
        define('DB_DRIVER', 'mysql');
    } else {
        define('DB_DRIVER', 'auto');
    }
}

function parseMysqlHostPort(string $rawHost, int $defaultPort): array
{
    $trimmed = trim($rawHost);
    if ($trimmed === '') {
        return ['localhost', $defaultPort];
    }
    if (str_starts_with($trimmed, '/')) {
        return [$trimmed, $defaultPort];
    }
    if (preg_match('/^\[([^\]]+)\](?::(\d+))?$/', $trimmed, $m) === 1) {
        $parsedPort = isset($m[2]) ? (int) $m[2] : $defaultPort;
        return [$m[1], $parsedPort > 0 ? $parsedPort : $defaultPort];
    }
    $colonCount = substr_count($trimmed, ':');
    if ($colonCount === 1) {
        [$h, $p] = explode(':', $trimmed, 2);
        $portNum = (int) trim($p);
        if (trim($h) !== '' && $portNum > 0 && $portNum <= 65535) {
            return [trim($h), $portNum];
        }
    }
    return [$trimmed, $defaultPort];
}

$rawDatabaseUrl = trim(dbParamAny(['DATABASE_URL', 'MYSQL_URL'], ''));
$parsedMysqlUri = null;
if ($rawDatabaseUrl !== '' && preg_match('#^mysql2?://#i', $rawDatabaseUrl) === 1) {
    $uriParts = @parse_url($rawDatabaseUrl);
    if (is_array($uriParts) && !empty($uriParts['host'])) {
        $uriQuery = [];
        if (!empty($uriParts['query'])) {
            parse_str((string) $uriParts['query'], $uriQuery);
        }
        $uriSsl = (string) ($uriQuery['ssl-mode'] ?? $uriQuery['sslmode'] ?? $uriQuery['ssl'] ?? '');
        $parsedMysqlUri = [
            'host' => (string) $uriParts['host'],
            'port' => isset($uriParts['port']) ? (int) $uriParts['port'] : 3306,
            'database' => ltrim((string) ($uriParts['path'] ?? ''), '/') ?: 'ruangkelas',
            'user' => isset($uriParts['user']) ? rawurldecode((string) $uriParts['user']) : 'root',
            'password' => isset($uriParts['pass']) ? rawurldecode((string) $uriParts['pass']) : '',
            'ssl' => strtolower(trim($uriSsl)),
        ];
    }
}

$rawDbHost = trim(dbParamAny(['DB_HOST', 'MYSQL_HOST'], $parsedMysqlUri['host'] ?? (string) ($cfg['hostname'] ?? 'localhost')));
$cfgPort = $parsedMysqlUri ? (int) $parsedMysqlUri['port'] : (int) ($cfg['port'] ?? 3306);
[$parsedHost, $parsedPort] = parseMysqlHostPort($rawDbHost, $cfgPort > 0 ? $cfgPort : 3306);

if (!defined('DB_HOST')) {
    define('DB_HOST', $parsedHost !== '' ? $parsedHost : 'localhost');
}
if (!defined('DB_PORT')) {
    $envPort = (int) dbParamAny(['DB_PORT', 'MYSQL_PORT'], '0');
    define('DB_PORT', $envPort > 0 ? $envPort : $parsedPort);
}
if (!defined('DB_NAME')) {
    $nameVal = trim(dbParamAny(['DB_NAME', 'DB_DATABASE', 'MYSQL_DATABASE'], $parsedMysqlUri['database'] ?? (string) ($cfg['database'] ?? 'ruangkelas')));
    define('DB_NAME', $nameVal !== '' ? $nameVal : 'ruangkelas');
}
if (!defined('DB_USER')) {
    $userVal = trim(dbParamAny(['DB_USER', 'DB_USERNAME', 'MYSQL_USER'], $parsedMysqlUri['user'] ?? (string) ($cfg['username'] ?? 'root')));
    define('DB_USER', $userVal !== '' ? $userVal : 'root');
}
if (!defined('DB_PASS')) {
    $fallbackPass = $parsedMysqlUri !== null ? $parsedMysqlUri['password'] : (string) ($cfg['password'] ?? '');
    $passVal = dbParamAny(['DB_PASS', 'DB_PASSWORD', 'MYSQL_PASSWORD'], $fallbackPass);
    define('DB_PASS', $passVal);
}
if (!defined('DB_SSL')) {
    $sslDefault = $parsedMysqlUri && $parsedMysqlUri['ssl'] !== ''
        ? $parsedMysqlUri['ssl']
        : (!empty($cfg['encrypt']) ? 'true' : '');
    define('DB_SSL', strtolower(trim(dbParam('DB_SSL', $sslDefault))));
}
if (!defined('DB_SSL_CA')) {
    define('DB_SSL_CA', trim(dbParam('DB_SSL_CA', '')));
}
if (!defined('DB_PERSISTENT')) {
    define('DB_PERSISTENT', !empty($cfg['pconnect']));
}

function connectMysqlPdo(?string $dbName): PDO
{
    if (!class_exists('PDO') || !extension_loaded('pdo_mysql')) {
        throw new RuntimeException('Ekstensi PHP pdo_mysql belum aktif di server hosting. Aktifkan pdo_mysql di cPanel > Select PHP Version.');
    }
    $isUnixSocket = str_starts_with(DB_HOST, '/');
    $isLocal = !$isUnixSocket && in_array(strtolower(DB_HOST), ['127.0.0.1', 'localhost', '::1', ''], true);
    $targets = [];
    if ($isUnixSocket) {
        $targets[] = ['socket' => DB_HOST];
    } elseif ($isLocal) {
        foreach (array_values(array_unique([DB_HOST ?: 'localhost', '127.0.0.1', 'localhost'])) as $h) {
            $targets[] = ['host' => $h];
        }
        $socketCandidates = [
            '/var/run/mysqld/mysqld.sock',
            '/run/mysqld/mysqld.sock',
            '/var/lib/mysql/mysql.sock',
            '/tmp/mysql.sock',
            '/opt/lampp/var/mysql/mysql.sock',
        ];
        foreach ($socketCandidates as $sock) {
            if (@file_exists($sock)) {
                $targets[] = ['socket' => $sock];
            }
        }
    } else {
        $targets[] = ['host' => DB_HOST];
    }
    $lastErr = null;

    $options = [
        PDO::ATTR_ERRMODE            => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
        PDO::ATTR_EMULATE_PREPARES   => false,
        PDO::ATTR_TIMEOUT            => 4,
        PDO::ATTR_PERSISTENT         => DB_PERSISTENT,
    ];

    if (defined('PDO::MYSQL_ATTR_INIT_COMMAND')) {
        $options[PDO::MYSQL_ATTR_INIT_COMMAND] = 'SET NAMES utf8mb4 COLLATE utf8mb4_unicode_ci';
    }

    $sslEnabled = in_array(DB_SSL, ['1', 'true', 'yes', 'require', 'verify', 'verify-full'], true) || DB_SSL_CA !== '';
    if ($sslEnabled) {
        if (DB_SSL_CA !== '' && defined('PDO::MYSQL_ATTR_SSL_CA')) {
            $options[PDO::MYSQL_ATTR_SSL_CA] = DB_SSL_CA;
        }
        if (defined('PDO::MYSQL_ATTR_SSL_VERIFY_SERVER_CERT')) {
            $options[PDO::MYSQL_ATTR_SSL_VERIFY_SERVER_CERT] =
                in_array(DB_SSL, ['verify', 'verify-full'], true) && DB_SSL_CA !== '';
        }
    }

    $maxAttemptsPerHost = $isLocal ? 1 : 2;

    foreach ($targets as $target) {
        for ($attempt = 1; $attempt <= $maxAttemptsPerHost; $attempt++) {
            try {
                $dbPart = ($dbName !== null && $dbName !== '') ? "dbname={$dbName};" : '';
                if (isset($target['socket'])) {
                    $dsn = sprintf('mysql:unix_socket=%s;%scharset=utf8mb4', $target['socket'], $dbPart);
                } else {
                    $dsn = sprintf('mysql:host=%s;port=%d;%scharset=utf8mb4', $target['host'], DB_PORT, $dbPart);
                }
                return new PDO($dsn, DB_USER, DB_PASS, $options);
            } catch (PDOException $e) {
                $lastErr = $e;
                $msg = $e->getMessage();
                $isNetworkRetryable =
                    str_contains($msg, '2002') ||
                    str_contains($msg, '2003') ||
                    str_contains($msg, '2006') ||
                    str_contains($msg, '2013') ||
                    in_array((string) $e->getCode(), ['2002', '2003', '2006', '2013'], true);

                if (!$isLocal && $attempt < $maxAttemptsPerHost && $isNetworkRetryable) {
                    usleep(150000);
                    continue;
                }
                if (!$isLocal) {
                    throw $e;
                }
            }
        }
    }

    throw $lastErr ?? new PDOException('Gagal terhubung ke MySQL.');
}
