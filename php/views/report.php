<?php
declare(strict_types=1);
/** @var array $db */
/** @var string $reportType */
/** @var string $reportMonth */

$settings = $db['settings'];
$students = $db['students'];
$cashTransactions = $db['cashTransactions'];
$attendanceRecords = $db['attendanceRecords'];

usort($students, static function (array $a, array $b): int {
    return ((int) $a['absenNo']) <=> ((int) $b['absenNo']);
});

$title = 'LAPORAN ADMINISTRASI KELAS';
if ($reportType === 'financial') {
    $title = 'LAPORAN KEUANGAN KAS KELAS BULANAN';
} elseif ($reportType === 'attendance') {
    $title = 'LAPORAN KEHADIRAN & ABSENSI SISWA BULANAN';
} else {
    $title = 'LAPORAN LENGKAP ADMINISTRASI KELAS';
}

// Compute Financial Summary
$sortedCash = $cashTransactions;
usort($sortedCash, static function (array $a, array $b): int {
    $cmp = strcmp((string) $a['date'], (string) $b['date']);
    return $cmp !== 0 ? $cmp : strcmp((string) ($a['createdAt'] ?? ''), (string) ($b['createdAt'] ?? ''));
});

$openingBalance = 0;
$running = 0;
$monthIn = 0;
$monthOut = 0;
$monthTxs = [];
$catTotals = [];

foreach ($sortedCash as $tx) {
    $amt = (int) $tx['amount'];
    $delta = $tx['type'] === 'masuk' ? $amt : -$amt;
    $txMonth = substr((string) $tx['date'], 0, 7);
    if ($txMonth < $reportMonth) {
        $openingBalance += $delta;
        $running += $delta;
    } elseif ($txMonth === $reportMonth) {
        $running += $delta;
        if ($tx['type'] === 'masuk') {
            $monthIn += $amt;
        } else {
            $monthOut += $amt;
        }
        $tx['runningBalance'] = $running;
        $monthTxs[] = $tx;

        $key = $tx['type'] . '|' . $tx['category'];
        if (!isset($catTotals[$key])) {
            $catTotals[$key] = ['type' => $tx['type'], 'category' => $tx['category'], 'amount' => 0, 'count' => 0];
        }
        $catTotals[$key]['amount'] += $amt;
        $catTotals[$key]['count'] += 1;
    }
}
$closingBalance = $openingBalance + $monthIn - $monthOut;

// Attendance Summary for month
$monthAtt = array_values(array_filter($attendanceRecords, static function (array $r) use ($reportMonth): bool {
    return str_starts_with((string) $r['date'], $reportMonth);
}));

$studentAttRows = [];
$totS = 0;
$totI = 0;
$totA = 0;
foreach ($students as $st) {
    $sid = (string) $st['id'];
    $s = 0; $i = 0; $a = 0;
    foreach ($monthAtt as $rec) {
        if ($rec['studentId'] !== $sid) {
            continue;
        }
        switch ($rec['status']) {
            case 'sakit': $s++; break;
            case 'izin':  $i++; break;
            case 'alpha': $a++; break;
        }
    }
    $totS += $s; $totI += $i; $totA += $a;
    $studentAttRows[] = ['student' => $st, 'sakit' => $s, 'izin' => $i, 'alpha' => $a, 'totalAbsent' => $s + $i + $a];
}

// Student Dues Summary for month
$monthWeeks = getMonthWeeksShared($reportMonth);
$wc = count($monthWeeks) > 0 ? count($monthWeeks) : 4;
$duesRows = [];
$paidCount = 0;
foreach ($students as $st) {
    $derived = deriveStudentMonthPaymentFromCash((string) $st['id'], $reportMonth, (int) $settings['monthlyDueAmount'], $cashTransactions);
    if ($derived['status'] === 'lunas') {
        $paidCount++;
    }
    $duesRows[] = ['student' => $st, 'derived' => $derived];
}

$printedDate = date('Y-m-d');
$schoolLogo = rkResolveUrl($settings['schoolLogoUrl'] ?? '');
?>
<!doctype html>
<html lang="id">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title><?= rkEsc($title . ' — ' . rkFormatMonthId($reportMonth)) ?></title>
  <style>
    * { box-sizing: border-box; }
    body { margin: 0; font-family: system-ui, -apple-system, sans-serif; color: #0f172a; background: #f1f5f9; }
    .toolbar { max-width: 960px; margin: 16px auto 0; padding: 12px 20px; background: #1e293b; color: #fff; border-radius: 12px; display: flex; align-items: center; justify-content: space-between; gap: 12px; }
    .btn { display: inline-flex; align-items: center; gap: 6px; padding: 8px 16px; border-radius: 8px; border: none; font-size: 13px; font-weight: 600; cursor: pointer; text-decoration: none; }
    .btn-print { background: #fbbf24; color: #020617; }
    .btn-back { background: rgba(255,255,255,0.14); color: #fff; }
    .sheet { max-width: 960px; margin: 16px auto 32px; background: #fff; padding: 36px 40px; border-radius: 12px; box-shadow: 0 4px 20px rgba(15,23,42,0.08); }
    .top-bar { height: 6px; background: #0f172a; margin: -36px -40px 24px; }
    .header { display: flex; align-items: center; justify-content: space-between; gap: 16px; border-bottom: 2px solid #cbd5e1; padding-bottom: 16px; margin-bottom: 24px; }
    .eyebrow { font-size: 11px; font-weight: 700; color: #2563eb; text-transform: uppercase; letter-spacing: 0.04em; }
    h1 { margin: 4px 0 6px; font-size: 20px; color: #0f172a; }
    .meta { font-size: 12px; color: #475569; }
    h2 { font-size: 14px; margin: 24px 0 10px; color: #0f172a; }
    table { width: 100%; border-collapse: collapse; font-size: 12px; margin-bottom: 14px; }
    th, td { border: 1px solid #cbd5e1; padding: 7px 10px; text-align: left; }
    th { background: #f1f5f9; font-weight: 700; color: #334155; }
    .num { text-align: right; font-family: ui-monospace, monospace; }
    .ctr { text-align: center; }
    .signatures { display: flex; justify-content: space-between; margin-top: 40px; padding: 0 24px; font-size: 12.5px; color: #334155; }
    .sig-box { width: 220px; }
    .sig-space { height: 64px; }
    @media print {
      body { background: #fff; }
      .no-print { display: none !important; }
      .sheet { box-shadow: none; margin: 0; padding: 0; max-width: 100%; border-radius: 0; }
      .top-bar { margin: 0 0 18px; }
    }
  </style>
</head>
<body>
  <div class="toolbar no-print">
    <div>
      <strong>Pratinjau Dokumen PDF / Cetak Resmi</strong>
      <span style="margin-left:10px;font-size:12px;color:#cbd5e1;">Pilih "Save as PDF" pada dialog cetak browser.</span>
    </div>
    <div style="display:flex;gap:8px;">
      <a href="index.php" class="btn btn-back">Kembali ke Aplikasi</a>
      <button type="button" onclick="window.print()" class="btn btn-print">Cetak / Simpan PDF</button>
    </div>
  </div>

  <div class="sheet">
    <div class="top-bar"></div>
    <div class="header">
      <div>
        <div class="eyebrow"><?= rkEsc(strtoupper($settings['schoolName']) . ' · KELAS ' . strtoupper($settings['className']) . ' · TA ' . $settings['academicYear']) ?></div>
        <h1><?= rkEsc($title) ?></h1>
        <div class="meta">
          Periode: <strong><?= rkEsc(rkFormatMonthId($reportMonth)) ?></strong> &nbsp;|&nbsp;
          Wali Kelas: <strong><?= rkEsc($settings['homeroomTeacher']) ?></strong> &nbsp;|&nbsp;
          Bendahara: <strong><?= rkEsc($settings['treasurerName']) ?></strong> &nbsp;|&nbsp;
          Dicetak: <?= rkEsc(rkFormatDateId($printedDate)) ?>
        </div>
      </div>
      <?php if ($schoolLogo !== ''): ?>
        <img src="<?= rkEsc($schoolLogo) ?>" alt="Logo Sekolah" style="height:54px;width:auto;object-fit:contain;" />
      <?php endif; ?>
    </div>

    <?php if ($reportType === 'financial' || $reportType === 'combined'): ?>
      <h2>1. Ringkasan Keuangan Bulan <?= rkEsc(rkFormatMonthId($reportMonth)) ?></h2>
      <table>
        <thead>
          <tr>
            <th class="num">Saldo Awal Bulan</th>
            <th class="num">Total Pemasukan</th>
            <th class="num">Total Pengeluaran</th>
            <th class="num">Selisih Bersih</th>
            <th class="num">Saldo Akhir Bulan</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td class="num"><?= rkEsc(rkFormatRupiah($openingBalance)) ?></td>
            <td class="num" style="color:#047857;font-weight:700;">+<?= rkEsc(rkFormatRupiah($monthIn)) ?></td>
            <td class="num" style="color:#be123c;font-weight:700;">-<?= rkEsc(rkFormatRupiah($monthOut)) ?></td>
            <td class="num"><?= ($monthIn - $monthOut >= 0 ? '+' : '') . rkEsc(rkFormatRupiah($monthIn - $monthOut)) ?></td>
            <td class="num" style="font-weight:700;"><?= rkEsc(rkFormatRupiah($closingBalance)) ?></td>
          </tr>
        </tbody>
      </table>

      <?php if (count($catTotals) > 0): ?>
        <h2>2. Rekapitulasi per Pos / Kategori</h2>
        <table>
          <thead>
            <tr>
              <th>Pos / Kategori</th>
              <th>Jenis</th>
              <th class="ctr">Frekuensi</th>
              <th class="num">Total Nominal</th>
            </tr>
          </thead>
          <tbody>
            <?php foreach ($catTotals as $cat): ?>
              <tr>
                <td><?= rkEsc($cat['category']) ?></td>
                <td><?= $cat['type'] === 'masuk' ? 'Pemasukan' : 'Pengeluaran' ?></td>
                <td class="ctr"><?= (int) $cat['count'] ?> transaksi</td>
                <td class="num"><?= ($cat['type'] === 'masuk' ? '+' : '-') . rkEsc(rkFormatRupiah($cat['amount'])) ?></td>
              </tr>
            <?php endforeach; ?>
          </tbody>
        </table>
      <?php endif; ?>

      <h2>3. Mutasi Transaksi Kas Bulan <?= rkEsc(rkFormatMonthId($reportMonth)) ?></h2>
      <table>
        <thead>
          <tr>
            <th>Tanggal</th>
            <th>Kategori</th>
            <th>Keterangan</th>
            <th class="num">Masuk</th>
            <th class="num">Keluar</th>
            <th class="num">Saldo</th>
          </tr>
        </thead>
        <tbody>
          <?php if (count($monthTxs) === 0): ?>
            <tr><td colspan="6" class="ctr" style="color:#64748b;">Tidak ada transaksi tercatat pada bulan ini.</td></tr>
          <?php else: ?>
            <?php foreach ($monthTxs as $tx): ?>
              <tr>
                <td><?= rkEsc(rkFormatDateId((string) $tx['date'])) ?></td>
                <td><?= rkEsc($tx['category']) ?></td>
                <td><?= rkEsc($tx['description']) ?></td>
                <td class="num"><?= $tx['type'] === 'masuk' ? '+' . rkEsc(rkFormatRupiah($tx['amount'])) : '—' ?></td>
                <td class="num"><?= $tx['type'] === 'keluar' ? '-' . rkEsc(rkFormatRupiah($tx['amount'])) : '—' ?></td>
                <td class="num"><?= rkEsc(rkFormatRupiah($tx['runningBalance'])) ?></td>
              </tr>
            <?php endforeach; ?>
          <?php endif; ?>
        </tbody>
      </table>

      <h2>4. Status Iuran Kas Siswa (<?= $paidCount ?> / <?= count($students) ?> Lunas)</h2>
      <table>
        <thead>
          <tr>
            <th class="ctr">No</th>
            <th>NIS</th>
            <th>Nama Siswa</th>
            <th class="ctr">Minggu Lunas</th>
            <th class="num">Terbayar</th>
            <th>Status</th>
          </tr>
        </thead>
        <tbody>
          <?php foreach ($duesRows as $row): $st = $row['student']; $d = $row['derived']; ?>
            <tr>
              <td class="ctr"><?= str_pad((string) $st['absenNo'], 2, '0', STR_PAD_LEFT) ?></td>
              <td><?= rkEsc($st['nis']) ?></td>
              <td><?= rkEsc($st['name']) ?></td>
              <td class="ctr"><?= count($d['paidWeeks']) ?> / <?= $wc ?> mgg</td>
              <td class="num"><?= rkEsc(rkFormatRupiah($d['paidAmount'])) ?></td>
              <td style="font-weight:700;color:<?= $d['status'] === 'lunas' ? '#047857' : '#be123c' ?>;">
                <?= $d['status'] === 'lunas' ? 'Sudah Membayar' : 'Belum Membayar' ?>
              </td>
            </tr>
          <?php endforeach; ?>
        </tbody>
      </table>
    <?php endif; ?>

    <?php if ($reportType === 'attendance' || $reportType === 'combined'): ?>
      <h2><?= $reportType === 'combined' ? '5. ' : '' ?>Rekap Ketidakhadiran Siswa Bulan <?= rkEsc(rkFormatMonthId($reportMonth)) ?></h2>
      <table>
        <thead>
          <tr>
            <th class="ctr">No</th>
            <th>NIS</th>
            <th>Nama Siswa</th>
            <th class="ctr">Sakit</th>
            <th class="ctr">Izin</th>
            <th class="ctr">Alpha</th>
            <th class="ctr">Total Absen</th>
          </tr>
        </thead>
        <tbody>
          <?php foreach ($studentAttRows as $row): $st = $row['student']; ?>
            <tr>
              <td class="ctr"><?= str_pad((string) $st['absenNo'], 2, '0', STR_PAD_LEFT) ?></td>
              <td><?= rkEsc($st['nis']) ?></td>
              <td><?= rkEsc($st['name']) ?></td>
              <td class="ctr"><?= (int) $row['sakit'] ?></td>
              <td class="ctr"><?= (int) $row['izin'] ?></td>
              <td class="ctr" style="<?= $row['alpha'] > 0 ? 'color:#be123c;font-weight:700;' : '' ?>"><?= (int) $row['alpha'] ?></td>
              <td class="ctr" style="<?= $row['totalAbsent'] > 0 ? 'font-weight:700;' : 'color:#64748b;' ?>"><?= (int) $row['totalAbsent'] ?>x</td>
            </tr>
          <?php endforeach; ?>
        </tbody>
        <tfoot>
          <tr>
            <th colspan="3">Total Keseluruhan</th>
            <th class="ctr"><?= $totS ?></th>
            <th class="ctr"><?= $totI ?></th>
            <th class="ctr"><?= $totA ?></th>
            <th class="ctr"><?= $totS + $totI + $totA ?>x</th>
          </tr>
        </tfoot>
      </table>
    <?php endif; ?>

    <div class="signatures">
      <div class="sig-box">
        <div>Mengetahui,</div>
        <div><strong>Wali Kelas <?= rkEsc($settings['className']) ?></strong></div>
        <div class="sig-space"></div>
        <div><strong><?= rkEsc($settings['homeroomTeacher']) ?></strong></div>
      </div>
      <div class="sig-box">
        <div>Dicatat tanggal <?= rkEsc(rkFormatDateId($printedDate)) ?></div>
        <div><strong>Bendahara Kelas</strong></div>
        <div class="sig-space"></div>
        <div><strong><?= rkEsc($settings['treasurerName']) ?></strong></div>
      </div>
    </div>
  </div>
</body>
</html>
