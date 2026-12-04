<?php
declare(strict_types=1);

/**
 * Modul PHP Analitik — RuangKelas
 * Menghitung ringkasan keuangan, statistik kas, persentase kehadiran, dan laporan analitik kelas.
 * Dapat diedit langsung sesuai kebutuhan kustomisasi analitik Anda.
 */

if (PHP_SAPI !== 'cli' && realpath((string) ($_SERVER['SCRIPT_FILENAME'] ?? '')) === __FILE__) {
    if (!isset($_GET['route'])) {
        $_GET['route'] = '/analitik';
    }
    require __DIR__ . DIRECTORY_SEPARATOR . 'index.php';
    return;
}

function calculateClassAnalytics(array $db): array
{
    $cashTransactions = $db['cashTransactions'] ?? [];
    $students = $db['students'] ?? [];
    $monthlyDues = $db['monthlyDues'] ?? [];
    $attendanceRecords = $db['attendanceRecords'] ?? [];

    $totalMasuk = 0;
    $totalKeluar = 0;

    foreach ($cashTransactions as $tx) {
        $amt = (int) ($tx['amount'] ?? 0);
        if (($tx['type'] ?? '') === 'masuk') {
            $totalMasuk += $amt;
        } elseif (($tx['type'] ?? '') === 'keluar') {
            $totalKeluar += $amt;
        }
    }

    $saldoAkhir = $totalMasuk - $totalKeluar;
    $totalSiswa = count($students);

    $totalTagihanLunas = 0;
    $totalTagihanBelum = 0;
    foreach ($monthlyDues as $due) {
        if (($due['status'] ?? '') === 'lunas') {
            $totalTagihanLunas++;
        } else {
            $totalTagihanBelum++;
        }
    }

    $totalHadir = 0;
    $totalAbsenRecords = count($attendanceRecords);
    foreach ($attendanceRecords as $rec) {
        if (in_array($rec['status'] ?? '', ['hadir', 'sakit', 'izin', 'alpa'], true)) {
            $totalHadir++;
        }
    }

    return [
        'totalSiswa' => $totalSiswa,
        'totalPemasukan' => $totalMasuk,
        'totalPengeluaran' => $totalKeluar,
        'saldoKas' => $saldoAkhir,
        'tagihanLunas' => $totalTagihanLunas,
        'tagihanBelumLunas' => $totalTagihanBelum,
        'totalAbsensi' => $totalAbsenRecords,
        'generatedAt' => date('c'),
    ];
}
