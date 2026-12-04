<?php
declare(strict_types=1);

/**
 * Modul PHP Absensi — RuangKelas
 * Terpadu untuk MySQL (attendance_records) dan JSON lokal (absensi.json).
 */

if (PHP_SAPI !== 'cli' && realpath((string) ($_SERVER['SCRIPT_FILENAME'] ?? '')) === __FILE__) {
    if (!isset($_GET['route'])) {
        $_GET['route'] = '/absensi';
    }
    require __DIR__ . DIRECTORY_SEPARATOR . 'index.php';
    return;
}

function handleAbsensiGet(?PDO $pdo = null): array
{
    if ($pdo instanceof PDO) {
        $rows = $pdo->query('SELECT * FROM attendance_records')->fetchAll();
        return [
            'attendanceRecords' => array_values(array_map('mapAttendanceRow', $rows)),
        ];
    }

    $absensiFile = DATA_DIR . DIRECTORY_SEPARATOR . 'absensi.json';
    $attendanceRecords = [];

    if (is_file($absensiFile)) {
        $dec = json_decode((string) file_get_contents($absensiFile), true);
        if (is_array($dec)) {
            $attendanceRecords = $dec['attendanceRecords'] ?? (array_values($dec) === $dec ? $dec : []);
        }
    }

    return [
        'attendanceRecords' => array_values($attendanceRecords),
    ];
}
