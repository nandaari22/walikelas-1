<?php
declare(strict_types=1);

/**
 * Modul PHP Tagihan (Iuran Kas Bulanan) — RuangKelas
 * Terpadu untuk MySQL (monthly_dues, detail_bulan) dan JSON lokal.
 */

if (PHP_SAPI !== 'cli' && realpath((string) ($_SERVER['SCRIPT_FILENAME'] ?? '')) === __FILE__) {
    if (!isset($_GET['route'])) {
        $_GET['route'] = '/tagihan';
    }
    require __DIR__ . DIRECTORY_SEPARATOR . 'index.php';
    return;
}

function handleTagihanGet(?PDO $pdo = null): array
{
    if ($pdo instanceof PDO) {
        $dueRows = $pdo->query('SELECT * FROM monthly_dues')->fetchAll();
        $monthlyDues = array_map('mapDueRow', $dueRows);
        $detailBulan = [];
        try {
            $detailRows = $pdo->query('SELECT month, details_json FROM detail_bulan')->fetchAll();
            foreach ($detailRows as $row) {
                $decoded = json_decode((string) ($row['details_json'] ?? '{}'), true);
                $detailBulan[(string) $row['month']] = is_array($decoded) ? $decoded : [];
            }
        } catch (Throwable $e) {
            $detailBulan = [];
        }

        return [
            'monthlyDues' => array_values($monthlyDues),
            'detailBulan' => $detailBulan,
        ];
    }

    $tagihanFile = DATA_DIR . DIRECTORY_SEPARATOR . 'tagihan.json';
    $detailBulanFile = DATA_DIR . DIRECTORY_SEPARATOR . 'detail_bulan.json';

    $monthlyDues = [];
    $detailBulan = [];

    if (is_file($tagihanFile)) {
        $dec = json_decode((string) file_get_contents($tagihanFile), true);
        if (is_array($dec)) {
            $monthlyDues = $dec['monthlyDues'] ?? (array_values($dec) === $dec ? $dec : []);
        }
    }

    if (is_file($detailBulanFile)) {
        $dec = json_decode((string) file_get_contents($detailBulanFile), true);
        if (is_array($dec)) {
            $detailBulan = $dec;
        }
    }

    return [
        'monthlyDues' => array_values($monthlyDues),
        'detailBulan' => $detailBulan,
    ];
}
