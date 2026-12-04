<?php
declare(strict_types=1);

/**
 * Modul PHP Kas Kelas (Pemasukan & Pengeluaran) — RuangKelas
 * Terpadu untuk MySQL (memasukan, pengeluaran) dan JSON lokal (memasukan.json, pengeluaran.json).
 */

if (PHP_SAPI !== 'cli' && realpath((string) ($_SERVER['SCRIPT_FILENAME'] ?? '')) === __FILE__) {
    if (!isset($_GET['route'])) {
        $_GET['route'] = '/kas-kelas';
    }
    require __DIR__ . DIRECTORY_SEPARATOR . 'index.php';
    return;
}

function handleKasKelasGet(?PDO $pdo = null): array
{
    if ($pdo instanceof PDO) {
        $masuk = array_map('mapCashRow', $pdo->query('SELECT * FROM memasukan')->fetchAll());
        $keluar = array_map('mapCashRow', $pdo->query('SELECT * FROM pengeluaran')->fetchAll());
        return [
            'memasukan' => array_values($masuk),
            'pengeluaran' => array_values($keluar),
            'combined' => array_merge(array_values($masuk), array_values($keluar)),
        ];
    }

    $memasukanFile = DATA_DIR . DIRECTORY_SEPARATOR . 'memasukan.json';
    $pengeluaranFile = DATA_DIR . DIRECTORY_SEPARATOR . 'pengeluaran.json';

    $masuk = [];
    $keluar = [];

    if (is_file($memasukanFile)) {
        $dec = json_decode((string) file_get_contents($memasukanFile), true);
        if (is_array($dec)) {
            $masuk = $dec['cashTransactions'] ?? (array_values($dec) === $dec ? $dec : []);
        }
    }

    if (is_file($pengeluaranFile)) {
        $dec = json_decode((string) file_get_contents($pengeluaranFile), true);
        if (is_array($dec)) {
            $keluar = $dec['cashTransactions'] ?? (array_values($dec) === $dec ? $dec : []);
        }
    }

    return [
        'memasukan' => array_values($masuk),
        'pengeluaran' => array_values($keluar),
        'combined' => array_merge(array_values($masuk), array_values($keluar)),
    ];
}
