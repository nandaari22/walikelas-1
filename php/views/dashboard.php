<?php
declare(strict_types=1);
/** @var array $db */
/** @var array $authUser */
/** @var array $studentMap */

$settings = $db['settings'];
$students = $db['students'];
$cashTransactions = $db['cashTransactions'];
$attendanceRecords = $db['attendanceRecords'];

$heroUrl = rkResolveUrl('/assets/images/class_banner_editorial_1795950776925.jpg');

// Latest recorded school date
$latestAttDate = date('Y-m-d');
if (count($attendanceRecords) > 0) {
    $latestAttDate = (string) $attendanceRecords[0]['date'];
    foreach ($attendanceRecords as $r) {
        if ((string) $r['date'] > $latestAttDate) {
            $latestAttDate = (string) $r['date'];
        }
    }
}
$latestCashDate = '';
foreach ($cashTransactions as $tx) {
    $d = (string) ($tx['date'] ?? '');
    if ($d !== '' && $d > $latestCashDate) {
        $latestCashDate = $d;
    }
}
$attMonth = substr($latestAttDate, 0, 7);
$cashMonth = $latestCashDate !== '' ? substr($latestCashDate, 0, 7) : '';
$activeMonth = ($cashMonth !== '' && $cashMonth > $attMonth) ? $cashMonth : $attMonth;

// 6 weekly attendance stats
$latestMonday = rkGetMondayOfWeek($latestAttDate);
$weeklyStats = [];
for ($offset = 5; $offset >= 0; $offset--) {
    $monday = rkShiftDate($latestMonday, -$offset * 7);
    $days = rkGetWeekSchoolDays($monday);
    $dateSet = [];
    foreach ($days as $d) {
        $dateSet[$d['date']] = true;
    }
    $hadir = 0; $sakit = 0; $izin = 0; $alpha = 0; $total = 0;
    foreach ($attendanceRecords as $r) {
        if (!isset($dateSet[$r['date']])) {
            continue;
        }
        $total++;
        switch ($r['status']) {
            case 'hadir': $hadir++; break;
            case 'sakit': $sakit++; break;
            case 'izin':  $izin++; break;
            case 'alpha': $alpha++; break;
        }
    }
    $rate = $total > 0 ? round(($hadir / $total) * 100, 1) : 0;
    $firstDay = $days[0];
    $lastDay = $days[count($days) - 1];
    $weeklyStats[] = [
        'monday' => $monday,
        'label' => $firstDay['dayNum'] . ' ' . $firstDay['monthShort'],
        'rangeLabel' => $firstDay['dayNum'] . ' ' . $firstDay['monthShort'] . ' – ' . $lastDay['dayNum'] . ' ' . $lastDay['monthShort'],
        'hadir' => $hadir,
        'sakit' => $sakit,
        'izin' => $izin,
        'alpha' => $alpha,
        'total' => $total,
        'rate' => $rate,
    ];
}
$currentWeek = $weeklyStats[count($weeklyStats) - 1] ?? null;

$latestDayAbsences = array_values(array_filter($attendanceRecords, static function (array $r) use ($latestAttDate): bool {
    return $r['date'] === $latestAttDate && $r['status'] !== 'hadir';
}));
$latestSakit = count(array_filter($latestDayAbsences, static function (array $r): bool { return $r['status'] === 'sakit'; }));
$latestIzin  = count(array_filter($latestDayAbsences, static function (array $r): bool { return $r['status'] === 'izin'; }));
$latestAlpha = count(array_filter($latestDayAbsences, static function (array $r): bool { return $r['status'] === 'alpha'; }));

// Cash totals
$totalIn = 0; $totalOut = 0;
$monthIn = 0; $monthOut = 0;
foreach ($cashTransactions as $tx) {
    $amt = (int) $tx['amount'];
    if ($tx['type'] === 'masuk') {
        $totalIn += $amt;
    } else {
        $totalOut += $amt;
    }
    if (str_starts_with((string) $tx['date'], $activeMonth)) {
        if ($tx['type'] === 'masuk') {
            $monthIn += $amt;
        } else {
            $monthOut += $amt;
        }
    }
}
$balance = $totalIn - $totalOut;

// 6-month cash flow series
$endY = (int) substr($activeMonth, 0, 4);
$endM = (int) substr($activeMonth, 5, 2);
$monthlyCashSeries = [];
$monthIndexMap = [];
for ($offset = 5; $offset >= 0; $offset--) {
    $ts = gmmktime(0, 0, 0, $endM - $offset, 1, $endY);
    $ym = gmdate('Y-m', $ts);
    $monthIndexMap[$ym] = count($monthlyCashSeries);
    $monthlyCashSeries[] = ['month' => $ym, 'masuk' => 0, 'keluar' => 0];
}
foreach ($cashTransactions as $tx) {
    $ym = substr((string) $tx['date'], 0, 7);
    if (isset($monthIndexMap[$ym])) {
        $idx = $monthIndexMap[$ym];
        if ($tx['type'] === 'masuk') {
            $monthlyCashSeries[$idx]['masuk'] += (int) $tx['amount'];
        } else {
            $monthlyCashSeries[$idx]['keluar'] += (int) $tx['amount'];
        }
    }
}
$maxCashBar = 100000;
foreach ($monthlyCashSeries as $mc) {
    if ($mc['masuk'] > $maxCashBar) $maxCashBar = $mc['masuk'];
    if ($mc['keluar'] > $maxCashBar) $maxCashBar = $mc['keluar'];
}
$activeCashMonthInfo = $monthlyCashSeries[count($monthlyCashSeries) - 1] ?? ['month' => $activeMonth, 'masuk' => 0, 'keluar' => 0];

// Expense categories
$catMap = [];
foreach ($cashTransactions as $tx) {
    if ($tx['type'] === 'keluar') {
        $cat = (string) $tx['category'];
        $catMap[$cat] = ($catMap[$cat] ?? 0) + (int) $tx['amount'];
    }
}
arsort($catMap);
$expenseCategories = [];
foreach ($catMap as $catName => $amt) {
    $expenseCategories[] = [
        'category' => $catName,
        'amount' => $amt,
        'pct' => $totalOut > 0 ? (int) round(($amt / $totalOut) * 100) : 0,
    ];
    if (count($expenseCategories) >= 2) break;
}

// Monthly dues compliance
$duesPaidCount = 0;
$unpaidStudentSet = [];
foreach ($students as $s) {
    $derived = deriveStudentMonthPaymentFromCash((string) $s['id'], $activeMonth, (int) $settings['monthlyDueAmount'], $cashTransactions);
    if ($derived['status'] === 'lunas') {
        $duesPaidCount++;
    } else {
        $unpaidStudentSet[(string) $s['id']] = true;
    }
}
$duesTotalCount = count($students);
$duesUnpaidCount = max(0, $duesTotalCount - $duesPaidCount);
$duesPct = $duesTotalCount > 0 ? round(($duesPaidCount / $duesTotalCount) * 100, 1) : 0;

// Attention students
$attentionList = [];
foreach ($students as $s) {
    $sid = (string) $s['id'];
    $alphaCount = 0;
    $absentCount = 0;
    foreach ($attendanceRecords as $r) {
        if ($r['studentId'] === $sid && $r['status'] !== 'hadir') {
            $absentCount++;
            if ($r['status'] === 'alpha') {
                $alphaCount++;
            }
        }
    }
    $isUnpaid = isset($unpaidStudentSet[$sid]);
    if ($alphaCount > 0 || $absentCount >= 2 || $isUnpaid) {
        $attentionList[] = [
            'student' => $s,
            'alphaCount' => $alphaCount,
            'absentCount' => $absentCount,
            'isUnpaid' => $isUnpaid,
            'score' => ($alphaCount * 3) + $absentCount + ($isUnpaid ? 2 : 0),
        ];
    }
}
usort($attentionList, static function (array $a, array $b): int {
    return $b['score'] <=> $a['score'];
});
$attentionList = array_slice($attentionList, 0, 6);

// Recent absences
$recentAbsences = array_values(array_filter($attendanceRecords, static function (array $r): bool {
    return $r['status'] !== 'hadir';
}));
usort($recentAbsences, static function (array $a, array $b): int {
    return strcmp((string) $b['date'], (string) $a['date']);
});
$recentAbsences = array_slice($recentAbsences, 0, 6);
?>

<div class="rk-stack">
  <!-- Executive Class Hero Banner -->
  <section class="rk-hero">
    <img src="<?= rkEsc($heroUrl) ?>" alt="Suasana belajar kelas <?= rkEsc($settings['className']) ?>" class="rk-hero-img" onerror="this.style.display='none'" />
    <div class="rk-hero-overlay"></div>
    <div class="classroom-spectrum-bar" style="position:relative;z-index:12;height:4px;width:100%;"></div>

    <div class="rk-hero-body">
      <div style="display:flex;align-items:center;gap:16px;min-width:0;">
        <?= rkRenderAvatar((string) $settings['homeroomTeacher'], $settings['homeroomAvatarUrl'] ?? null, 'xl', true) ?>
        <div>
          <p style="font-size:12px;font-weight:600;color:#fcd34d;">
            <?= rkEsc($settings['schoolName']) ?> · Tahun Ajaran <?= rkEsc($settings['academicYear']) ?>
          </p>
          <h1 class="font-display" style="margin-top:4px;font-size:26px;font-weight:700;color:#fff;line-height:1.2;">
            Dashboard Analitik <?= rkEsc($settings['className']) ?>
          </h1>
          <p style="margin-top:4px;font-size:13px;color:rgba(224,242,254,0.92);">
            Wali Kelas: <?= rkEsc($settings['homeroomTeacher']) ?> · <?= count($students) ?> Anggota Aktif
          </p>
        </div>
      </div>

      <div style="display:flex;flex-wrap:wrap;align-items:center;gap:10px;">
        <button type="button" onclick="openModal('modal-pdf-report')" class="rk-btn rk-btn-gold">
          Unduh Laporan PDF
        </button>
        <a href="index.php?section=students" class="rk-btn rk-btn-hero-glass">Data Kelas &amp; Siswa</a>
        <a href="index.php?section=absences" class="rk-btn rk-btn-hero-glass">Input Ketidakhadiran</a>
        <a href="index.php?section=cash" class="rk-btn rk-btn-emerald">Catat Kas Harian</a>
      </div>
    </div>
  </section>

  <!-- 4-Column KPI Strip -->
  <div class="rk-grid-4">
    <div class="rk-card">
      <div class="rk-card-bar bar-sky"></div>
      <div class="rk-kpi">
        <div class="rk-kpi-head">
          <span class="rk-kpi-title">Kehadiran Minggu Terakhir</span>
          <span class="rk-kpi-icon" style="background:#e0f2fe;color:#0369a1;font-weight:700;">%</span>
        </div>
        <p class="rk-kpi-value text-sky tabular-nums"><?= $currentWeek ? rkEsc($currentWeek['rate'] . '%') : '—' ?></p>
        <p class="rk-kpi-sub tabular-nums">
          <?= $currentWeek ? rkEsc("{$currentWeek['hadir']} / {$currentWeek['total']} hadir · {$currentWeek['rangeLabel']}") : 'Belum ada data' ?>
        </p>
      </div>
    </div>

    <div class="rk-card">
      <div class="rk-card-bar bar-rose"></div>
      <div class="rk-kpi">
        <div class="rk-kpi-head">
          <span class="rk-kpi-title">Tidak Masuk (<?= rkEsc(rkFormatShortDateId($latestAttDate)) ?>)</span>
          <span class="rk-kpi-icon" style="background:#ffe4e6;color:#be123c;font-weight:700;">!</span>
        </div>
        <p class="rk-kpi-value text-rose tabular-nums"><?= count($latestDayAbsences) ?> Siswa</p>
        <p class="rk-kpi-sub tabular-nums">
          <span class="text-sky" style="font-weight:600;"><?= $latestSakit ?> Sakit</span> ·
          <span class="text-amber" style="font-weight:600;"><?= $latestIzin ?> Izin</span> ·
          <span class="text-rose" style="font-weight:700;"><?= $latestAlpha ?> Alpha</span>
        </p>
      </div>
    </div>

    <div class="rk-card">
      <div class="rk-card-bar bar-emerald"></div>
      <div class="rk-kpi">
        <div class="rk-kpi-head">
          <span class="rk-kpi-title">Saldo Kas Kelas Saat Ini</span>
          <span class="rk-kpi-icon" style="background:#d1fae5;color:#047857;font-weight:700;">Rp</span>
        </div>
        <p class="rk-kpi-value text-emerald tabular-nums"><?= rkEsc(rkFormatRupiah($balance)) ?></p>
        <p class="rk-kpi-sub tabular-nums">
          <span class="text-emerald" style="font-weight:600;">+<?= rkEsc(rkFormatRupiah($monthIn)) ?></span> /
          <span class="text-rose" style="font-weight:600;">-<?= rkEsc(rkFormatRupiah($monthOut)) ?></span> bulan ini
        </p>
      </div>
    </div>

    <div class="rk-card">
      <div class="rk-card-bar bar-amber"></div>
      <div class="rk-kpi">
        <div class="rk-kpi-head">
          <span class="rk-kpi-title">Kepatuhan Tagihan (<?= rkEsc(rkFormatShortMonthId($activeMonth)) ?>)</span>
          <span class="rk-kpi-icon" style="background:#fef3c7;color:#b45309;font-weight:700;">&#9733;</span>
        </div>
        <p class="rk-kpi-value text-amber tabular-nums"><?= rkEsc((string) $duesPct) ?>%</p>
        <p class="rk-kpi-sub tabular-nums">
          <span class="text-emerald" style="font-weight:600;"><?= $duesPaidCount ?> / <?= $duesTotalCount ?> lunas</span> ·
          <span class="text-amber" style="font-weight:700;"><?= $duesUnpaidCount ?> belum lunas</span>
        </p>
      </div>
    </div>
  </div>

  <!-- Dual Analytics Charts -->
  <div class="rk-grid-2">
    <!-- Weekly Attendance Chart -->
    <section class="rk-card">
      <div class="rk-card-bar bar-multi-sky"></div>
      <div style="padding:24px;">
        <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:flex-start;gap:12px;">
          <div>
            <h2 class="font-display" style="font-size:16px;font-weight:700;">Progres Kehadiran 6 Minggu Terakhir</h2>
            <p style="margin-top:2px;font-size:12px;color:#64748b;">Persentase kehadiran mingguan dan rincian ketidakhadiran kelas</p>
          </div>
          <?php if ($currentWeek): ?>
            <div style="border-radius:8px;border:1px solid #bae6fd;background:#f0f9ff;padding:6px 12px;text-align:right;">
              <p style="font-size:11px;font-weight:700;color:#0c4a6e;">Minggu <?= rkEsc($currentWeek['rangeLabel']) ?></p>
              <p class="font-mono tabular-nums" style="font-size:11px;color:#075985;">
                Hadir <?= rkEsc((string) $currentWeek['rate']) ?>% · S <?= $currentWeek['sakit'] ?> · I <?= $currentWeek['izin'] ?> · A <?= $currentWeek['alpha'] ?>
              </p>
            </div>
          <?php endif; ?>
        </div>

        <div class="rk-chart-area">
          <div class="rk-bar-grid">
            <?php foreach ($weeklyStats as $w):
              $barPct = max(8, (float) $w['rate']);
              $absCount = $w['sakit'] + $w['izin'] + $w['alpha'];
              $absPct = min(18, max(4, 100 - $barPct));
            ?>
              <a href="index.php?section=absences" class="rk-bar-col" title="Minggu <?= rkEsc($w['rangeLabel']) ?>: Hadir <?= rkEsc((string) $w['rate']) ?>% (Sakit <?= $w['sakit'] ?>, Izin <?= $w['izin'] ?>, Alpha <?= $w['alpha'] ?>)">
                <span class="font-mono tabular-nums" style="font-size:11.5px;font-weight:700;color:#4338ca;"><?= rkEsc((string) $w['rate']) ?>%</span>
                <div class="rk-bar-track">
                  <div class="rk-bar-fill" style="height:<?= rkEsc((string) $barPct) ?>%;"></div>
                  <?php if ($absCount > 0): ?>
                    <div class="rk-bar-abs" style="height:<?= rkEsc((string) $absPct) ?>%;"></div>
                  <?php endif; ?>
                </div>
              </a>
            <?php endforeach; ?>
          </div>
          <div class="rk-bar-labels">
            <?php foreach ($weeklyStats as $w): ?>
              <div class="tabular-nums"><?= rkEsc($w['label']) ?></div>
            <?php endforeach; ?>
          </div>
        </div>

        <div style="margin-top:16px;padding-top:12px;border-top:1px solid #f1f5f9;display:flex;justify-content:space-between;align-items:center;font-size:12px;color:#64748b;">
          <div style="display:flex;gap:14px;">
            <span><span style="display:inline-block;width:10px;height:10px;border-radius:2px;background:#3b82f6;margin-right:4px;"></span>Kehadiran</span>
            <span><span style="display:inline-block;width:10px;height:10px;border-radius:2px;background:#f43f5e;margin-right:4px;"></span>Ketidakhadiran</span>
          </div>
          <a href="index.php?section=absences" style="font-weight:600;color:#4f46e5;">Lihat Rekap Absensi &rarr;</a>
        </div>
      </div>
    </section>

    <!-- 6-Month Cash Flow Chart -->
    <section class="rk-card">
      <div class="rk-card-bar bar-multi-cash"></div>
      <div style="padding:24px;">
        <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:flex-start;gap:12px;">
          <div>
            <h2 class="font-display" style="font-size:16px;font-weight:700;">Tren Pemasukan &amp; Pengeluaran (6 Bulan)</h2>
            <p style="margin-top:2px;font-size:12px;color:#64748b;">Grafik batang arus kas kelas 6 bulan terakhir</p>
          </div>
          <div style="border-radius:8px;border:1px solid #a7f3d0;background:#ecfdf5;padding:6px 12px;text-align:right;">
            <p style="font-size:11px;font-weight:700;color:#064e3b;"><?= rkEsc(rkFormatMonthId((string) $activeCashMonthInfo['month'])) ?></p>
            <p class="font-mono tabular-nums" style="font-size:11px;">
              <span class="text-emerald" style="font-weight:700;">+<?= rkEsc(rkFormatRupiah($activeCashMonthInfo['masuk'])) ?></span> ·
              <span class="text-rose" style="font-weight:700;">-<?= rkEsc(rkFormatRupiah($activeCashMonthInfo['keluar'])) ?></span>
            </p>
          </div>
        </div>

        <div class="rk-chart-area">
          <div class="rk-bar-grid">
            <?php foreach ($monthlyCashSeries as $mc):
              $inH = $mc['masuk'] > 0 ? max(8, (int) round(($mc['masuk'] / $maxCashBar) * 100)) : 2;
              $outH = $mc['keluar'] > 0 ? max(8, (int) round(($mc['keluar'] / $maxCashBar) * 100)) : 2;
            ?>
              <a href="index.php?section=cash&period=bulanan&month=<?= rkEsc($mc['month']) ?>" class="rk-bar-col" title="<?= rkEsc(rkFormatMonthId($mc['month']) . ' | Masuk: ' . rkFormatRupiah($mc['masuk']) . ' | Keluar: ' . rkFormatRupiah($mc['keluar'])) ?>">
                <div class="rk-cash-pair">
                  <div class="rk-cash-bar-in" style="height:<?= $inH ?>%;<?= $mc['masuk'] === 0 ? 'background:#e2e8f0;' : '' ?>"></div>
                  <div class="rk-cash-bar-out" style="height:<?= $outH ?>%;<?= $mc['keluar'] === 0 ? 'background:#e2e8f0;' : '' ?>"></div>
                </div>
              </a>
            <?php endforeach; ?>
          </div>
          <div class="rk-bar-labels">
            <?php foreach ($monthlyCashSeries as $mc):
              $lblParts = explode(' ', rkFormatShortMonthId($mc['month']));
            ?>
              <div class="tabular-nums"><?= rkEsc($lblParts[0] ?? $mc['month']) ?></div>
            <?php endforeach; ?>
          </div>
        </div>

        <div style="margin-top:16px;padding-top:12px;border-top:1px solid #f1f5f9;">
          <div style="display:flex;justify-content:space-between;align-items:center;font-size:12px;color:#64748b;">
            <div style="display:flex;gap:14px;">
              <span><span style="display:inline-block;width:10px;height:10px;border-radius:2px;background:#059669;margin-right:4px;"></span>Pemasukan</span>
              <span><span style="display:inline-block;width:10px;height:10px;border-radius:2px;background:#e11d48;margin-right:4px;"></span>Pengeluaran</span>
            </div>
            <a href="index.php?section=cash" style="font-weight:600;color:#047857;">Buka Rekap Kas &rarr;</a>
          </div>
          <?php if (count($expenseCategories) > 0): ?>
            <div style="margin-top:12px;display:grid;grid-template-columns:1fr 1fr;gap:12px;">
              <?php foreach ($expenseCategories as $idx => $cat): ?>
                <div>
                  <div style="display:flex;justify-content:space-between;font-size:11px;color:#475569;margin-bottom:4px;">
                    <span style="font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;"><?= rkEsc($cat['category']) ?></span>
                    <span class="font-mono tabular-nums" style="font-weight:700;color:#0f172a;"><?= (int) $cat['pct'] ?>%</span>
                  </div>
                  <div style="height:6px;border-radius:99px;background:#f1f5f9;overflow:hidden;">
                    <div style="height:100%;width:<?= (int) $cat['pct'] ?>%;background:<?= $idx === 0 ? 'linear-gradient(90deg,#8b5cf6,#d946ef)' : 'linear-gradient(90deg,#f59e0b,#f97316)' ?>;"></div>
                  </div>
                </div>
              <?php endforeach; ?>
            </div>
          <?php endif; ?>
        </div>
      </div>
    </section>
  </div>

  <!-- Bottom 2-Column Panels -->
  <div class="rk-grid-2">
    <section class="rk-card">
      <div class="rk-card-bar bar-multi-warn"></div>
      <div style="display:flex;justify-content:space-between;align-items:center;padding:16px 24px;border-bottom:1px solid #fef3c7;background:rgba(255,251,235,0.45);">
        <div>
          <h2 class="font-display" style="font-size:15.5px;font-weight:700;">Siswa Perlu Perhatian Wali Kelas</h2>
          <p style="font-size:12px;color:#64748b;">Prioritas berdasarkan ketidakhadiran &amp; tagihan <?= rkEsc(rkFormatMonthId($activeMonth)) ?></p>
        </div>
        <a href="index.php?section=dues" style="font-size:12px;font-weight:700;color:#b45309;">Kelola Tagihan</a>
      </div>
      <div class="rk-divider-list">
        <?php if (count($attentionList) === 0): ?>
          <div style="padding:32px;text-align:center;font-size:13.5px;color:#64748b;">
            Semua siswa berada dalam kondisi kehadiran dan administrasi kas yang baik.
          </div>
        <?php else: ?>
          <?php foreach ($attentionList as $item): $st = $item['student']; ?>
            <div class="rk-list-row">
              <div style="display:flex;align-items:center;gap:12px;min-width:0;">
                <?= rkRenderAvatar((string) $st['name'], $st['avatarUrl'] ?? null, 'sm') ?>
                <div style="min-width:0;">
                  <button type="button" onclick="openStudentDetailModal('<?= rkEsc($st['id']) ?>')" style="border:none;background:none;padding:0;font-weight:600;font-size:13.5px;color:#0f172a;cursor:pointer;text-align:left;">
                    <?= str_pad((string) $st['absenNo'], 2, '0', STR_PAD_LEFT) ?>. <?= rkEsc($st['name']) ?>
                  </button>
                  <p class="tabular-nums" style="font-size:12px;color:#64748b;">
                    <?= (int) $item['absentCount'] ?>x tidak masuk
                    <?php if ($item['alphaCount'] > 0): ?>
                      <span class="text-rose" style="font-weight:600;">(<?= (int) $item['alphaCount'] ?> Alpha)</span>
                    <?php endif; ?>
                    <?php if ($item['isUnpaid']): ?>
                      · <span class="text-amber" style="font-weight:600;">Kas <?= rkEsc(rkFormatShortMonthId($activeMonth)) ?> belum lunas</span>
                    <?php endif; ?>
                  </p>
                </div>
              </div>
              <button type="button" onclick="openStudentDetailModal('<?= rkEsc($st['id']) ?>')" class="rk-btn rk-btn-sm" style="border-color:#fde68a;background:#fffbeb;color:#78350f;">Detail</button>
            </div>
          <?php endforeach; ?>
        <?php endif; ?>
      </div>
    </section>

    <section class="rk-card">
      <div class="rk-card-bar bar-violet"></div>
      <div style="display:flex;justify-content:space-between;align-items:center;padding:16px 24px;border-bottom:1px solid #ede9fe;background:rgba(245,243,255,0.45);">
        <div>
          <h2 class="font-display" style="font-size:15.5px;font-weight:700;">Laporan Ketidakhadiran Terbaru</h2>
          <p style="font-size:12px;color:#64748b;">Verifikasi surat keterangan sakit &amp; izin siswa</p>
        </div>
        <a href="index.php?section=absences" style="font-size:12px;font-weight:700;color:#6d28d9;">Lihat Semua</a>
      </div>
      <div class="rk-divider-list">
        <?php if (count($recentAbsences) === 0): ?>
          <div style="padding:32px;text-align:center;font-size:13.5px;color:#64748b;">
            Belum ada catatan siswa tidak masuk.
          </div>
        <?php else: ?>
          <?php foreach ($recentAbsences as $rec):
            $st = $studentMap[$rec['studentId']] ?? null;
            $stName = $st ? $st['name'] : 'Siswa';
            $lbl = ucfirst((string) $rec['status']);
            $clr = $rec['status'] === 'sakit' ? 'text-sky' : ($rec['status'] === 'izin' ? 'text-amber' : 'text-rose');
          ?>
            <div class="rk-list-row">
              <div style="display:flex;align-items:center;gap:12px;min-width:0;">
                <?= rkRenderAvatar((string) $stName, $st['avatarUrl'] ?? null, 'sm') ?>
                <div style="min-width:0;">
                  <p style="font-size:13.5px;font-weight:600;color:#0f172a;">
                    <?= rkEsc($stName) ?> · <span class="<?= $clr ?>" style="font-size:12px;"><?= rkEsc($lbl) ?></span>
                  </p>
                  <p class="tabular-nums" style="font-size:12px;color:#64748b;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">
                    <?= rkEsc(rkFormatDateId((string) $rec['date'])) ?><?= !empty($rec['reason']) ? ' — ' . rkEsc($rec['reason']) : '' ?>
                  </p>
                </div>
              </div>
              <?php if (!empty($rec['proofUrl'])): ?>
                <button type="button" onclick="openProofModal('<?= rkEsc($rec['id']) ?>')" class="rk-btn rk-btn-sm rk-btn-white" style="color:#1d4ed8;">Lihat Bukti</button>
              <?php else: ?>
                <span style="font-size:12px;color:#94a3b8;">Tanpa surat</span>
              <?php endif; ?>
            </div>
          <?php endforeach; ?>
        <?php endif; ?>
      </div>
    </section>
  </div>
</div>

<!-- Modal: Unduh Laporan PDF -->
<div id="modal-pdf-report" class="rk-modal-backdrop" onclick="if(event.target===this)closeModal('modal-pdf-report')">
  <div class="rk-modal">
    <div class="rk-modal-head">
      <div>
        <h3 class="font-display" style="font-size:16px;font-weight:700;">Unduh Laporan Administrasi Kelas (PDF)</h3>
        <p style="font-size:12px;color:#64748b;margin-top:2px;">Dokumen siap cetak lengkap dengan tanda tangan Wali Kelas &amp; Bendahara</p>
      </div>
      <button type="button" class="rk-close-btn" onclick="closeModal('modal-pdf-report')">&times;</button>
    </div>
    <form method="GET" action="index.php" target="_blank" class="rk-modal-body rk-stack-sm">
      <input type="hidden" name="page" value="report" />
      <div>
        <label class="rk-label" for="pdf-month-input">Pilih Bulan Laporan</label>
        <input id="pdf-month-input" type="month" name="month" value="<?= rkEsc($activeMonth) ?>" class="rk-input font-mono tabular-nums" required />
      </div>
      <div>
        <label class="rk-label" for="pdf-type-input">Jenis Laporan</label>
        <select id="pdf-type-input" name="type" class="rk-select">
          <option value="financial">Laporan Keuangan Bulanan (Kas &amp; Status Iuran)</option>
          <option value="attendance">Laporan Kehadiran &amp; Absensi Bulanan</option>
          <option value="combined">Laporan Lengkap Administrasi Kelas (Keuangan + Absensi)</option>
        </select>
      </div>
      <div style="display:flex;justify-content:flex-end;gap:8px;padding-top:8px;">
        <button type="button" onclick="closeModal('modal-pdf-report')" class="rk-btn rk-btn-white">Batal</button>
        <button type="submit" class="rk-btn rk-btn-primary">Buka Pratinjau Cetak / PDF</button>
      </div>
    </form>
  </div>
</div>
