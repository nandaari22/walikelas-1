<?php
declare(strict_types=1);

/**
 * Modul PHP Kelas & Siswa — RuangKelas
 * Terpadu untuk MySQL (class_settings, students) dan JSON lokal.
 */

if (PHP_SAPI !== 'cli' && realpath((string) ($_SERVER['SCRIPT_FILENAME'] ?? '')) === __FILE__) {
    if (!isset($_GET['route'])) {
        $_GET['route'] = '/kelas-siswa';
    }
    require __DIR__ . DIRECTORY_SEPARATOR . 'index.php';
    return;
}

function handleKelasSiswaGet(?PDO $pdo = null): array
{
    if ($pdo instanceof PDO) {
        $settingsRow = getSettingsRow($pdo);
        $settings = mapSettingsRow($settingsRow);
        $studentRows = $pdo->query('SELECT * FROM students ORDER BY absen_no ASC')->fetchAll();
        $students = array_map('mapStudentRow', $studentRows);

        return [
            'settings' => $settings,
            'admin' => [
                'displayName' => (string) $settings['homeroomTeacher'],
                'treasurerName' => (string) $settings['treasurerName'],
                'adminPasswordConfigured' => !empty($settingsRow['admin_password_hash']),
            ],
            'students' => array_values($students),
        ];
    }

    $pengaturanFile = DATA_DIR . DIRECTORY_SEPARATOR . 'pengaturan.json';
    $adminFile = DATA_DIR . DIRECTORY_SEPARATOR . 'admin.json';
    $siswaFile = DATA_DIR . DIRECTORY_SEPARATOR . 'siswa.json';

    $settings = [];
    $admin = [];
    $students = [];

    if (is_file($pengaturanFile)) {
        $dec = json_decode((string) file_get_contents($pengaturanFile), true);
        if (is_array($dec)) {
            $settings = $dec['settings'] ?? $dec;
        }
    }

    if (is_file($adminFile)) {
        $dec = json_decode((string) file_get_contents($adminFile), true);
        if (is_array($dec)) {
            $admin = [
                'displayName' => (string) ($dec['displayName'] ?? ($settings['homeroomTeacher'] ?? 'Wali Kelas')),
                'treasurerName' => (string) ($dec['treasurerName'] ?? ($settings['treasurerName'] ?? 'Bendahara Kelas')),
                'adminPasswordConfigured' => !empty($dec['adminPasswordHash']),
            ];
        }
    }

    if (is_file($siswaFile)) {
        $dec = json_decode((string) file_get_contents($siswaFile), true);
        if (is_array($dec)) {
            $students = $dec['students'] ?? [];
        }
    }

    return [
        'settings' => $settings,
        'admin' => $admin,
        'students' => array_values($students),
    ];
}
