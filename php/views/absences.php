<?php
declare(strict_types=1);
/** @var array $db */
/** @var array $authUser */
/** @var array $studentMap */

$settings = $db['settings'];
$students = $db['students'];
$attendanceRecords = $db['attendanceRecords'];

usort($students, static function (array $a, array $b): int {
    return ((int) $a['absenNo']) <=> ((int) $b['absenNo']);
});

$activeSubMenu = (string) ($_GET['tab'] ?? 'laporan');
if (!in_array($activeSubMenu, ['laporan', 'rekap_bulanan', 'rekap_tahunan'], true)) {
    $activeSubMenu = 'laporan';
}

$latestAttDate = date('Y-m-d');
$availableMonthsMap = [];
if (count($attendanceRecords) > 0) {
    $latestAttDate = (string) $attendanceRecords[0]['date'];
    foreach ($attendanceRecords as $r) {
        $d = (string) ($r['date'] ?? '');
        if ($d !== '') {
            if ($d > $latestAttDate) {
                $latestAttDate = $d;
            }
            if (strlen($d) >= 7) {
                $availableMonthsMap[substr($d, 0, 7)] = true;
            }
        }
    }
}
$availableMonths = array_keys($availableMonthsMap);
rsort($availableMonths);
$defaultMonth = $availableMonths[0] ?? substr($latestAttDate, 0, 7);

$dateParam = (string) ($_GET['date'] ?? $latestAttDate);
if (!isValidDateString($dateParam)) {
    $dateParam = $latestAttDate;
}

// =========================================================================
// SUB-MENU 1 DATA: LAPORAN ABSENSI & RIWAYAT KETIDAKHADIRAN HARIAN
// =========================================================================
$filterStatus = (string) ($_GET['status'] ?? 'semua');
if (!in_array($filterStatus, ['semua', 'sakit', 'izin', 'alpha'], true)) {
    $filterStatus = 'semua';
}
$filterDate = (string) ($_GET['filter_date'] ?? 'semua');
if ($filterDate !== 'semua' && !isValidDateString($filterDate)) {
    $filterDate = 'semua';
}
$filterMonth = (string) ($_GET['filter_month'] ?? 'semua');
if ($filterMonth !== 'semua' && !isValidMonthString($filterMonth)) {
    $filterMonth = 'semua';
}
$absenceSearch = trim((string) ($_GET['q_abs'] ?? ''));

$nonHadirRecords = array_values(array_filter($attendanceRecords, static function (array $r) use ($filterStatus, $filterDate, $filterMonth, $absenceSearch, $studentMap): bool {
    $st = (string) ($r['status'] ?? 'hadir');
    if ($st === 'hadir') return false;
    if ($filterStatus !== 'semua' && $st !== $filterStatus) return false;
    $rDate = (string) ($r['date'] ?? '');
    if ($filterDate !== 'semua' && $rDate !== $filterDate) return false;
    if ($filterMonth !== 'semua' && !str_starts_with($rDate, $filterMonth)) return false;
    if ($absenceSearch !== '') {
        $q = strtolower($absenceSearch);
        $sid = (string) ($r['studentId'] ?? '');
        $student = $studentMap[$sid] ?? null;
        $name = strtolower((string) ($student['name'] ?? ''));
        $nis = strtolower((string) ($student['nis'] ?? ''));
        $reason = strtolower((string) ($r['reason'] ?? ''));
        if (!str_contains($name, $q) && !str_contains($nis, $q) && !str_contains($reason, $q)) {
            return false;
        }
    }
    return true;
}));

usort($nonHadirRecords, static function (array $a, array $b): int {
    $c = strcmp((string) ($b['date'] ?? ''), (string) ($a['date'] ?? ''));
    if ($c !== 0) return $c;
    return strcmp((string) ($a['studentId'] ?? ''), (string) ($b['studentId'] ?? ''));
});

// Data untuk mode presensi massal harian
$dateAttMap = [];
foreach ($attendanceRecords as $r) {
    if ((string) $r['date'] === $dateParam) {
        $dateAttMap[(string) $r['studentId']] = $r;
    }
}

$hadirCount = 0; $sakitCount = 0; $izinCount = 0; $alphaCount = 0;
foreach ($students as $s) {
    $stRec = $dateAttMap[(string) $s['id']] ?? null;
    $stStatus = $stRec ? (string) $stRec['status'] : 'hadir';
    switch ($stStatus) {
        case 'sakit': $sakitCount++; break;
        case 'izin':  $izinCount++; break;
        case 'alpha': $alphaCount++; break;
        default:      $hadirCount++; break;
    }
}
$totalStudents = count($students);
$attRate = $totalStudents > 0 ? round(($hadirCount / $totalStudents) * 100, 1) : 0;

// =========================================================================
// SUB-MENU 2 DATA: REKAP BULANAN
// =========================================================================
$recapMonth = (string) ($_GET['month'] ?? $defaultMonth);
if (!isValidMonthString($recapMonth)) {
    $recapMonth = $defaultMonth;
}
$recapFilter = (string) ($_GET['filter'] ?? 'semua');
if (!in_array($recapFilter, ['semua', 'ada_absen', 'hadir_penuh'], true)) {
    $recapFilter = 'semua';
}
$recapSearch = trim((string) ($_GET['q'] ?? ''));

$monthRecords = array_values(array_filter($attendanceRecords, static function (array $r) use ($recapMonth): bool {
    return str_starts_with((string) ($r['date'] ?? ''), $recapMonth);
}));
$monthlyEffectiveDaysMap = [];
foreach ($monthRecords as $mr) {
    $monthlyEffectiveDaysMap[(string) $mr['date']] = true;
}
$monthlyEffectiveDays = count($monthlyEffectiveDaysMap);

$monthlyRows = [];
$mTotalHadir = 0; $mTotalSakit = 0; $mTotalIzin = 0; $mTotalAlpha = 0;
foreach ($students as $st) {
    $sid = (string) $st['id'];
    $hadir = 0; $sakit = 0; $izin = 0; $alpha = 0; $totalRecs = 0;
    $latestProofRec = null;
    foreach ($monthRecords as $r) {
        if ((string) $r['studentId'] !== $sid) continue;
        $totalRecs++;
        switch ((string) $r['status']) {
            case 'sakit':
                $sakit++;
                if (!empty($r['proofUrl']) && ($latestProofRec === null || (string) $r['date'] > (string) $latestProofRec['date'])) {
                    $latestProofRec = $r;
                }
                break;
            case 'izin':
                $izin++;
                if (!empty($r['proofUrl']) && ($latestProofRec === null || (string) $r['date'] > (string) $latestProofRec['date'])) {
                    $latestProofRec = $r;
                }
                break;
            case 'alpha':
                $alpha++;
                break;
            default:
                $hadir++;
                break;
        }
    }
    $totalAbsent = $sakit + $izin + $alpha;
    $rate = $totalRecs > 0 ? ($hadir / $totalRecs) * 100 : null;
    $mTotalHadir += $hadir;
    $mTotalSakit += $sakit;
    $mTotalIzin += $izin;
    $mTotalAlpha += $alpha;

    $monthlyRows[] = [
        'student' => $st,
        'hadir' => $hadir,
        'sakit' => $sakit,
        'izin' => $izin,
        'alpha' => $alpha,
        'totalAbsent' => $totalAbsent,
        'rate' => $rate,
        'latestProofRec' => $latestProofRec,
    ];
}
$mTotalAbsentAll = $mTotalSakit + $mTotalIzin + $mTotalAlpha;
$mTotalAll = $mTotalHadir + $mTotalAbsentAll;
$mOverallRate = $mTotalAll > 0 ? number_format(($mTotalHadir / $mTotalAll) * 100, 1) : '100.0';

$qMonthlyLower = strtolower($recapSearch);
$filteredMonthlyRows = array_values(array_filter($monthlyRows, static function (array $row) use ($recapFilter, $qMonthlyLower): bool {
    if ($recapFilter === 'ada_absen' && $row['totalAbsent'] === 0) return false;
    if ($recapFilter === 'hadir_penuh' && $row['totalAbsent'] > 0) return false;
    if ($qMonthlyLower !== '') {
        $name = strtolower((string) $row['student']['name']);
        $nis = strtolower((string) $row['student']['nis']);
        if (!str_contains($name, $qMonthlyLower) && !str_contains($nis, $qMonthlyLower)) {
            return false;
        }
    }
    return true;
}));

// =========================================================================
// SUB-MENU 3 DATA: REKAP TAHUNAN (SEMESTER 1 = JUL–DES, SEMESTER 2 = JAN–JUN)
// =========================================================================
$defaultStartYear = (int) date('Y');
if (preg_match('/^(\d{4})/', (string) ($settings['academicYear'] ?? ''), $ymMatch)) {
    $defaultStartYear = (int) $ymMatch[1];
} else {
    $curM = (int) date('n');
    $defaultStartYear = $curM >= 7 ? (int) date('Y') : ((int) date('Y') - 1);
}

$academicYearOptionsMap = [$defaultStartYear => true];
foreach ($availableMonths as $am) {
    if (preg_match('/^(\d{4})-(\d{2})$/', $am, $mParts)) {
        $yy = (int) $mParts[1];
        $mm = (int) $mParts[2];
        $academicYearOptionsMap[$mm >= 7 ? $yy : ($yy - 1)] = true;
    }
}
$academicYearOptions = array_keys($academicYearOptionsMap);
rsort($academicYearOptions);

$annualStartYear = (int) ($_GET['year'] ?? $defaultStartYear);
if ($annualStartYear < 2000 || $annualStartYear > 2100) {
    $annualStartYear = $defaultStartYear;
}
$annualPeriod = (string) ($_GET['period'] ?? 'semester1');
if (!in_array($annualPeriod, ['semester1', 'semester2', 'tahunan'], true)) {
    $annualPeriod = 'semester1';
}
$annualFilter = (string) ($_GET['filter'] ?? 'semua');
if (!in_array($annualFilter, ['semua', 'ada_absen', 'hadir_penuh'], true)) {
    $annualFilter = 'semua';
}
$annualSearch = trim((string) ($_GET['q'] ?? ''));

$shortMonthMap = [
    '01' => 'Jan', '02' => 'Feb', '03' => 'Mar', '04' => 'Apr', '05' => 'Mei', '06' => 'Jun',
    '07' => 'Jul', '08' => 'Agu', '09' => 'Sep', '10' => 'Okt', '11' => 'Nov', '12' => 'Des',
];
$semester1Months = array_map(static fn(string $m): string => "{$annualStartYear}-{$m}", ['07', '08', '09', '10', '11', '12']);
$semester2Months = array_map(static fn(string $m): string => ($annualStartYear + 1) . "-{$m}", ['01', '02', '03', '04', '05', '06']);
$activeAnnualMonths = $annualPeriod === 'semester1'
    ? $semester1Months
    : ($annualPeriod === 'semester2' ? $semester2Months : array_merge($semester1Months, $semester2Months));
$activeAnnualMonthSet = array_flip($activeAnnualMonths);
$sem1MonthSet = array_flip($semester1Months);
$sem2MonthSet = array_flip($semester2Months);

$annualAcademicYearLabel = "{$annualStartYear}/" . ($annualStartYear + 1);
$annualPeriodLabel = $annualPeriod === 'semester1'
    ? "Semester 1 (Juli – Desember {$annualStartYear})"
    : ($annualPeriod === 'semester2'
        ? "Semester 2 (Januari – Juni " . ($annualStartYear + 1) . ")"
        : "Satu Tahun Penuh (Juli {$annualStartYear} – Juni " . ($annualStartYear + 1) . ")");

$periodRecords = array_values(array_filter($attendanceRecords, static function (array $r) use ($activeAnnualMonthSet): bool {
    $ym = substr((string) ($r['date'] ?? ''), 0, 7);
    return isset($activeAnnualMonthSet[$ym]);
}));

$annualEffDaysMap = [];
foreach ($periodRecords as $pr) {
    $annualEffDaysMap[(string) $pr['date']] = true;
}
$annualEffectiveDays = count($annualEffDaysMap);

$monthlyBreakdown = [];
foreach ($activeAnnualMonths as $mStr) {
    $mDays = []; $mHadir = 0; $mSakit = 0; $mIzin = 0; $mAlpha = 0;
    foreach ($periodRecords as $pr) {
        if (!str_starts_with((string) $pr['date'], $mStr)) continue;
        $mDays[(string) $pr['date']] = true;
        switch ((string) $pr['status']) {
            case 'sakit': $mSakit++; break;
            case 'izin':  $mIzin++; break;
            case 'alpha': $mAlpha++; break;
            default:      $mHadir++; break;
        }
    }
    [$yPart, $mCode] = explode('-', $mStr);
    $monthlyBreakdown[] = [
        'month' => $mStr,
        'shortLabel' => $shortMonthMap[$mCode] ?? $mCode,
        'year' => $yPart,
        'days' => count($mDays),
        'hadir' => $mHadir,
        'sakit' => $mSakit,
        'izin' => $mIzin,
        'alpha' => $mAlpha,
        'totalAbsent' => $mSakit + $mIzin + $mAlpha,
    ];
}

$annualRows = [];
$aTotalHadir = 0; $aTotalSakit = 0; $aTotalIzin = 0; $aTotalAlpha = 0;
foreach ($students as $st) {
    $sid = (string) $st['id'];
    $hadir = 0; $sakit = 0; $izin = 0; $alpha = 0; $totalRecs = 0;
    $byMonth = [];
    foreach ($activeAnnualMonths as $mStr) {
        $byMonth[$mStr] = ['sakit' => 0, 'izin' => 0, 'alpha' => 0, 'absent' => 0];
    }
    $sem1 = ['sakit' => 0, 'izin' => 0, 'alpha' => 0];
    $sem2 = ['sakit' => 0, 'izin' => 0, 'alpha' => 0];

    foreach ($periodRecords as $r) {
        if ((string) $r['studentId'] !== $sid) continue;
        $totalRecs++;
        $ym = substr((string) $r['date'], 0, 7);
        $stVal = (string) $r['status'];
        if ($stVal === 'hadir') {
            $hadir++;
        } else {
            if ($stVal === 'sakit') $sakit++;
            elseif ($stVal === 'izin') $izin++;
            elseif ($stVal === 'alpha') $alpha++;

            if (isset($byMonth[$ym]) && isset($byMonth[$ym][$stVal])) {
                $byMonth[$ym][$stVal]++;
                $byMonth[$ym]['absent']++;
            }
            if (isset($sem1MonthSet[$ym]) && isset($sem1[$stVal])) {
                $sem1[$stVal]++;
            }
            if (isset($sem2MonthSet[$ym]) && isset($sem2[$stVal])) {
                $sem2[$stVal]++;
            }
        }
    }
    $totalAbsent = $sakit + $izin + $alpha;
    $rate = $totalRecs > 0 ? ($hadir / $totalRecs) * 100 : null;
    $aTotalHadir += $hadir;
    $aTotalSakit += $sakit;
    $aTotalIzin += $izin;
    $aTotalAlpha += $alpha;

    $annualRows[] = [
        'student' => $st,
        'hadir' => $hadir,
        'sakit' => $sakit,
        'izin' => $izin,
        'alpha' => $alpha,
        'totalAbsent' => $totalAbsent,
        'rate' => $rate,
        'byMonth' => $byMonth,
        'sem1' => $sem1,
        'sem2' => $sem2,
    ];
}
$aTotalAbsentAll = $aTotalSakit + $aTotalIzin + $aTotalAlpha;
$aTotalAll = $aTotalHadir + $aTotalAbsentAll;
$aOverallRate = $aTotalAll > 0 ? number_format(($aTotalHadir / $aTotalAll) * 100, 1) : '100.0';

$qAnnualLower = strtolower($annualSearch);
$filteredAnnualRows = array_values(array_filter($annualRows, static function (array $row) use ($annualFilter, $qAnnualLower): bool {
    if ($annualFilter === 'ada_absen' && $row['totalAbsent'] === 0) return false;
    if ($annualFilter === 'hadir_penuh' && $row['totalAbsent'] > 0) return false;
    if ($qAnnualLower !== '') {
        $name = strtolower((string) $row['student']['name']);
        $nis = strtolower((string) $row['student']['nis']);
        if (!str_contains($name, $qAnnualLower) && !str_contains($nis, $qAnnualLower)) {
            return false;
        }
    }
    return true;
}));
?>

<div class="rk-stack">
  <!-- Header + Sub-Menu Tabs -->
  <section class="rk-card">
    <div class="rk-card-bar <?= $activeSubMenu === 'laporan' ? 'bar-rose' : ($activeSubMenu === 'rekap_bulanan' ? 'bar-sky' : 'bar-violet') ?>"></div>
    <div style="padding:20px 24px;display:flex;flex-direction:column;gap:16px;">
      <div class="rk-page-title-wrap">
        <span class="rk-page-icon" style="background:<?= $activeSubMenu === 'laporan' ? 'linear-gradient(135deg,#f43f5e,#db2777)' : ($activeSubMenu === 'rekap_bulanan' ? 'linear-gradient(135deg,#0ea5e9,#4f46e5)' : 'linear-gradient(135deg,#7c3aed,#4338ca)') ?>;font-weight:700;">&#10003;</span>
        <div style="min-width:0;">
          <h1 class="rk-page-title">
            <?php if ($activeSubMenu === 'laporan'): ?>
              Laporan Siswa Tidak Masuk &amp; Bukti Surat
            <?php elseif ($activeSubMenu === 'rekap_bulanan'): ?>
              Rekap Ketidakhadiran Bulanan
            <?php else: ?>
              Rekap Ketidakhadiran Tahunan &amp; Semester
            <?php endif; ?>
          </h1>
          <p class="rk-page-sub tabular-nums">
            <?php if ($activeSubMenu === 'laporan'): ?>
              Pelaporan siswa Sakit, Izin, dan Alpha — unggah surat keterangan dokter atau foto wajib untuk status Sakit dan Izin
            <?php elseif ($activeSubMenu === 'rekap_bulanan'): ?>
              <?= rkEsc(rkFormatMonthId($recapMonth)) ?> ·
              <span style="font-weight:600;color:#0369a1;"><?= $mTotalSakit ?> Sakit</span> ·
              <span style="font-weight:600;color:#b45309;"><?= $mTotalIzin ?> Izin</span> ·
              <span style="font-weight:600;color:#be123c;"><?= $mTotalAlpha ?> Alpha</span>
            <?php else: ?>
              Tahun Ajaran <?= rkEsc($annualAcademicYearLabel) ?> · <?= rkEsc($annualPeriodLabel) ?> ·
              <span style="font-weight:600;color:#0369a1;"><?= $aTotalSakit ?> Sakit</span> ·
              <span style="font-weight:600;color:#b45309;"><?= $aTotalIzin ?> Izin</span> ·
              <span style="font-weight:600;color:#be123c;"><?= $aTotalAlpha ?> Alpha</span>
            <?php endif; ?>
          </p>
        </div>
      </div>

      <div style="border-top:1px solid #f1f5f9;padding-top:14px;display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;">
        <div class="rk-segmented">
          <a href="index.php?<?= rkEsc(http_build_query(['section' => 'absences', 'tab' => 'laporan', 'date' => $dateParam])) ?>"
             class="rk-seg-btn <?= $activeSubMenu === 'laporan' ? 'active-rose' : '' ?>">Laporan Absensi</a>
          <a href="index.php?<?= rkEsc(http_build_query(['section' => 'absences', 'tab' => 'rekap_bulanan', 'month' => $recapMonth])) ?>"
             class="rk-seg-btn <?= $activeSubMenu === 'rekap_bulanan' ? 'active-indigo' : '' ?>">Rekap Bulanan</a>
          <a href="index.php?<?= rkEsc(http_build_query(['section' => 'absences', 'tab' => 'rekap_tahunan', 'year' => $annualStartYear, 'period' => $annualPeriod])) ?>"
             class="rk-seg-btn <?= $activeSubMenu === 'rekap_tahunan' ? 'active-indigo' : '' ?>">Rekap Tahunan</a>
        </div>
        <?php if ($isAdmin && count($attendanceRecords) > 0): ?>
          <button type="button" onclick="openModal('modal-delete-all-attendance')" class="rk-btn rk-btn-danger-soft">Hapus Semua Data Absensi</button>
        <?php endif; ?>
      </div>
    </div>
  </section>

  <?php if ($activeSubMenu === 'laporan'): ?>
    <!-- Sub-menu 1: Laporan Siswa Tidak Masuk & Bukti Surat (2-Kolom: Form Catat + Daftar Riwayat) -->
    <div class="rk-grid-12" style="align-items:start;">
      <!-- Kolom Kiri: Catat Ketidakhadiran Baru (5 Kolom) -->
      <div class="rk-col-5">
        <section class="rk-card" style="padding:0;overflow:hidden;">
          <div class="rk-card-bar bar-rose"></div>
          <div style="padding:16px 20px;border-bottom:1px solid #f1f5f9;">
            <h2 class="font-display" style="font-size:16px;font-weight:700;color:#0f172a;">Catat Ketidakhadiran Baru</h2>
            <p style="font-size:12px;color:#64748b;margin-top:2px;">Data langsung tersinkronisasi ke Rekap Bulanan &amp; Rekap Tahunan</p>
          </div>

          <form method="POST" action="index.php?section=absences&amp;tab=laporan" enctype="multipart/form-data" style="padding:20px;display:flex;flex-direction:column;gap:16px;">
            <?= rkCsrfInput() ?>
            <input type="hidden" name="action" value="save_attendance" />
            <input type="hidden" name="single_attendance" value="1" />

            <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;">
              <div>
                <label for="form-abs-date" style="display:block;font-size:12px;font-weight:600;color:#334155;margin-bottom:6px;">Tanggal Tidak Masuk</label>
                <input id="form-abs-date" type="date" name="date" value="<?= rkEsc($dateParam) ?>" required class="rk-input font-mono tabular-nums" style="width:100%;" />
              </div>
              <div>
                <label for="form-abs-student" style="display:block;font-size:12px;font-weight:600;color:#334155;margin-bottom:6px;">Nama Siswa</label>
                <select id="form-abs-student" name="student_id" required class="rk-select" style="width:100%;">
                  <?php foreach ($students as $st): ?>
                    <option value="<?= rkEsc($st['id']) ?>">
                      <?= str_pad((string) $st['absenNo'], 2, '0', STR_PAD_LEFT) ?>. <?= rkEsc($st['name']) ?>
                    </option>
                  <?php endforeach; ?>
                </select>
              </div>
            </div>

            <div>
              <span style="display:block;font-size:12px;font-weight:600;color:#334155;margin-bottom:6px;">Status Ketidakhadiran</span>
              <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:8px;">
                <label id="opt-lbl-sakit" style="cursor:pointer;border:2px solid #0284c7;background:#f0f9ff;color:#0369a1;border-radius:8px;padding:10px 8px;text-align:left;display:block;transition:all 0.15s ease;">
                  <input type="radio" name="status" value="sakit" checked style="display:none;" onchange="onAbsenceTypeChange(this)" />
                  <span style="display:block;font-size:12px;font-weight:700;">Sakit</span>
                  <span style="display:block;font-size:10px;margin-top:2px;color:#0284c7;">Wajib bukti</span>
                </label>
                <label id="opt-lbl-izin" style="cursor:pointer;border:1px solid #cbd5e1;background:#fff;color:#475569;border-radius:8px;padding:10px 8px;text-align:left;display:block;transition:all 0.15s ease;">
                  <input type="radio" name="status" value="izin" style="display:none;" onchange="onAbsenceTypeChange(this)" />
                  <span style="display:block;font-size:12px;font-weight:700;">Izin</span>
                  <span style="display:block;font-size:10px;margin-top:2px;color:#64748b;">Wajib bukti</span>
                </label>
                <label id="opt-lbl-alpha" style="cursor:pointer;border:1px solid #cbd5e1;background:#fff;color:#475569;border-radius:8px;padding:10px 8px;text-align:left;display:block;transition:all 0.15s ease;">
                  <input type="radio" name="status" value="alpha" style="display:none;" onchange="onAbsenceTypeChange(this)" />
                  <span style="display:block;font-size:12px;font-weight:700;">Alpha</span>
                  <span style="display:block;font-size:10px;margin-top:2px;color:#64748b;">Tanpa bukti</span>
                </label>
              </div>
            </div>

            <!-- Upload Bukti Surat -->
            <div>
              <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">
                <label for="proof_file" style="font-size:12px;font-weight:600;color:#334155;">Bukti Surat / Foto Pendukung</label>
                <span id="proof-req-badge" style="font-size:11px;font-weight:600;color:#e11d48;">Wajib diunggah</span>
              </div>
              <div style="border:2px dashed #cbd5e1;border-radius:10px;background:#f8fafc;padding:16px;text-align:center;">
                <input type="file" id="proof_file" name="proof_file" accept="image/jpeg,image/png,image/webp,application/pdf" class="rk-file-input" style="width:100%;font-size:12px;" />
                <p style="font-size:11px;color:#64748b;margin-top:6px;">Format JPG, PNG, WebP, atau PDF · Maksimal 5 MB</p>
              </div>
            </div>

            <div>
              <label for="form-abs-reason" style="display:block;font-size:12px;font-weight:600;color:#334155;margin-bottom:6px;">Keterangan / Alasan</label>
              <textarea id="form-abs-reason" name="reason" rows="2" placeholder="Contoh: Demam tinggi sejak semalam, istirahat dokter klinik" class="rk-input" style="width:100%;font-size:13px;resize:vertical;"></textarea>
            </div>

            <button type="submit" class="rk-btn rk-btn-primary" style="padding:10px 16px;width:100%;background:#e11d48;border-color:#e11d48;font-size:13px;font-weight:600;">
              Simpan Laporan Ketidakhadiran
            </button>
          </form>
        </section>
      </div>

      <!-- Kolom Kanan: Daftar Siswa Tidak Masuk & Riwayat Harian (7 Kolom) -->
      <div class="rk-col-7">
        <section class="rk-card" style="padding:0;overflow:hidden;">
          <div class="rk-card-bar bar-rose"></div>

          <!-- Header Kolom Kanan: Judul & Filter Status -->
          <div style="padding:16px 20px;border-bottom:1px solid #f1f5f9;display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:12px;">
            <div>
              <h2 class="font-display" style="font-size:16px;font-weight:700;color:#0f172a;">Daftar Siswa Tidak Masuk</h2>
              <p class="font-mono tabular-nums" style="font-size:12px;color:#64748b;margin-top:2px;">
                Menampilkan <?= count($nonHadirRecords) ?> catatan ketidakhadiran <?= $filterDate !== 'semua' ? '· Tanggal ' . rkEsc(rkFormatDateId($filterDate)) : '· Riwayat Harian' ?>
              </p>
            </div>

            <!-- Filter Status Segmented Buttons -->
            <div class="rk-segmented">
              <a href="index.php?<?= rkEsc(http_build_query(['section' => 'absences', 'tab' => 'laporan', 'date' => $dateParam, 'status' => 'semua', 'filter_date' => $filterDate, 'filter_month' => $filterMonth, 'q_abs' => $absenceSearch])) ?>"
                 class="rk-seg-btn <?= $filterStatus === 'semua' ? 'active-indigo' : '' ?>">Semua</a>
              <a href="index.php?<?= rkEsc(http_build_query(['section' => 'absences', 'tab' => 'laporan', 'date' => $dateParam, 'status' => 'sakit', 'filter_date' => $filterDate, 'filter_month' => $filterMonth, 'q_abs' => $absenceSearch])) ?>"
                 class="rk-seg-btn <?= $filterStatus === 'sakit' ? 'active-sky' : '' ?>">Sakit</a>
              <a href="index.php?<?= rkEsc(http_build_query(['section' => 'absences', 'tab' => 'laporan', 'date' => $dateParam, 'status' => 'izin', 'filter_date' => $filterDate, 'filter_month' => $filterMonth, 'q_abs' => $absenceSearch])) ?>"
                 class="rk-seg-btn <?= $filterStatus === 'izin' ? 'active-amber' : '' ?>">Izin</a>
              <a href="index.php?<?= rkEsc(http_build_query(['section' => 'absences', 'tab' => 'laporan', 'date' => $dateParam, 'status' => 'alpha', 'filter_date' => $filterDate, 'filter_month' => $filterMonth, 'q_abs' => $absenceSearch])) ?>"
                 class="rk-seg-btn <?= $filterStatus === 'alpha' ? 'active-rose' : '' ?>">Alpha</a>
            </div>
          </div>

          <!-- Toolbar Pencarian & Filter Tanggal Harian / Bulan -->
          <form method="GET" action="index.php" style="padding:12px 20px;border-bottom:1px solid #f1f5f9;background:#f8fafc;display:flex;flex-wrap:wrap;align-items:center;gap:10px;">
            <input type="hidden" name="section" value="absences" />
            <input type="hidden" name="tab" value="laporan" />
            <input type="hidden" name="date" value="<?= rkEsc($dateParam) ?>" />
            <input type="hidden" name="status" value="<?= rkEsc($filterStatus) ?>" />

            <!-- Filter Tanggal Harian -->
            <div style="display:flex;align-items:center;gap:6px;">
              <span style="font-size:11.5px;font-weight:600;color:#475569;">Tanggal:</span>
              <input type="date" name="filter_date" value="<?= $filterDate !== 'semua' ? rkEsc($filterDate) : '' ?>" onchange="this.form.submit()" class="rk-input font-mono tabular-nums" style="padding:5px 8px;font-size:12px;width:138px;" />
              <?php if ($filterDate !== 'semua'): ?>
                <a href="index.php?<?= rkEsc(http_build_query(['section' => 'absences', 'tab' => 'laporan', 'date' => $dateParam, 'status' => $filterStatus, 'filter_date' => 'semua', 'filter_month' => $filterMonth, 'q_abs' => $absenceSearch])) ?>"
                   class="rk-btn rk-btn-sm rk-btn-white" style="font-size:11px;padding:4px 8px;" title="Tampilkan Semua Riwayat">&times; Semua</a>
              <?php endif; ?>
            </div>

            <!-- Filter Bulan -->
            <select name="filter_month" onchange="this.form.submit()" class="rk-select" style="padding:5px 8px;font-size:12px;width:auto;">
              <option value="semua" <?= $filterMonth === 'semua' ? 'selected' : '' ?>>Semua Bulan</option>
              <?php foreach ($availableMonths as $am): ?>
                <option value="<?= rkEsc($am) ?>" <?= $filterMonth === $am ? 'selected' : '' ?>><?= rkEsc(rkFormatMonthId($am)) ?></option>
              <?php endforeach; ?>
            </select>

            <!-- Input Pencarian -->
            <div style="flex:1;min-width:160px;display:flex;gap:6px;">
              <input type="text" name="q_abs" value="<?= rkEsc($absenceSearch) ?>" placeholder="Cari nama, NIS, atau alasan..." class="rk-input" style="flex:1;padding:5px 10px;font-size:12px;" />
              <button type="submit" class="rk-btn rk-btn-white" style="padding:5px 10px;font-size:12px;">Cari</button>
            </div>
          </form>

          <!-- Daftar Riwayat Harian Ketidakhadiran -->
          <div style="max-height:680px;overflow-y:auto;">
            <?php if (count($nonHadirRecords) === 0): ?>
              <div style="padding:48px 24px;text-align:center;color:#64748b;">
                <p style="font-size:14px;font-weight:600;color:#334155;">Tidak ada laporan ketidakhadiran yang cocok</p>
                <p style="font-size:12px;color:#94a3b8;margin-top:4px;">Coba atur ulang filter tanggal, status, atau kata kunci pencarian.</p>
              </div>
            <?php else: ?>
              <div>
                <?php foreach ($nonHadirRecords as $rec):
                  $sid = (string) $rec['studentId'];
                  $student = $studentMap[$sid] ?? null;
                  $stVal = (string) $rec['status'];
                  $stLabel = $stVal === 'sakit' ? 'Sakit' : ($stVal === 'izin' ? 'Izin' : 'Alpha');
                  $stBadgeClass = $stVal === 'sakit' ? 'rk-badge-sky' : ($stVal === 'izin' ? 'rk-badge-amber' : 'rk-badge-rose');
                  $proofUrl = (string) ($rec['proofUrl'] ?? '');
                ?>
                  <div style="padding:14px 20px;border-bottom:1px solid #f1f5f9;display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px;background:#fff;">
                    <div style="display:flex;align-items:start;gap:12px;min-width:0;flex:1;">
                      <?= rkRenderAvatar((string) ($student['name'] ?? 'Siswa'), $student['avatarUrl'] ?? null, 'sm') ?>
                      <div style="min-width:0;flex:1;">
                        <div style="display:flex;flex-wrap:wrap;align-items:center;gap:8px;">
                          <button type="button" onclick="openStudentDetailModal('<?= rkEsc($sid) ?>')" style="border:none;background:none;padding:0;font-size:13.5px;font-weight:600;color:#0f172a;cursor:pointer;text-align:left;">
                            <?= rkEsc($student['name'] ?? 'Siswa') ?>
                          </button>
                          <span class="rk-badge <?= $stBadgeClass ?>"><?= $stLabel ?></span>
                          <span class="font-mono tabular-nums" style="font-size:11.5px;font-weight:600;color:#475569;">
                            <?= rkEsc(rkFormatDateId((string) $rec['date'])) ?>
                          </span>
                        </div>
                        <p style="font-size:12px;color:#475569;margin-top:4px;line-height:1.4;">
                          <?= !empty($rec['reason']) ? rkEsc($rec['reason']) : '<span style="color:#94a3b8;font-style:italic;">Tidak ada catatan alasan tambahan.</span>' ?>
                        </p>
                      </div>
                    </div>

                    <div style="display:flex;align-items:center;gap:8px;shrink-0;">
                      <?php if ($proofUrl !== ''): ?>
                        <button type="button" onclick="openProofModal('<?= rkEsc($rec['id']) ?>')" class="rk-btn rk-btn-sm rk-btn-white" style="font-size:11px;color:#1d4ed8;font-weight:600;">
                          Lihat Bukti
                        </button>
                      <?php else: ?>
                        <span style="font-size:11px;color:#94a3b8;padding:0 4px;">Tanpa surat</span>
                      <?php endif; ?>

                      <?php if ($isAdmin): ?>
                        <form method="POST" action="index.php?section=absences&amp;tab=laporan" onsubmit="return confirm('Hapus catatan ketidakhadiran siswa ini?');" style="margin:0;">
                          <?= rkCsrfInput() ?>
                          <input type="hidden" name="action" value="delete_attendance" />
                          <input type="hidden" name="id" value="<?= rkEsc($rec['id']) ?>" />
                          <input type="hidden" name="date" value="<?= rkEsc($rec['date']) ?>" />
                          <input type="hidden" name="tab" value="laporan" />
                          <input type="hidden" name="filter_date" value="<?= rkEsc($filterDate) ?>" />
                          <button type="submit" class="rk-btn rk-btn-sm rk-btn-white" style="color:#e11d48;padding:4px 8px;font-size:12px;" title="Hapus catatan">
                            &#128465;
                          </button>
                        </form>
                      <?php endif; ?>
                    </div>
                  </div>
                <?php endforeach; ?>
              </div>
            <?php endif; ?>
          </div>
        </section>
      </div>
    </div>

    <!-- Presensi Harian Seluruh Siswa (Mode Massal Kelas - 24 Siswa) -->
    <details class="rk-card" style="padding:0;overflow:hidden;margin-top:24px;">
      <summary style="padding:16px 24px;cursor:pointer;font-size:14px;font-weight:700;color:#1e293b;background:#f8fafc;display:flex;justify-content:space-between;align-items:center;user-select:none;border-bottom:1px solid #e2e8f0;">
        <span>&#9662; Presensi Harian Seluruh Siswa (Mode Massal Kelas <?= rkEsc($settings['className']) ?> · Tanggal <?= rkEsc(rkFormatDateId($dateParam)) ?>)</span>
        <span style="font-size:12px;font-weight:500;color:#64748b;">Klik untuk buka/tutup presensi massal</span>
      </summary>

      <div style="padding:20px 24px;border-bottom:1px solid #f1f5f9;display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:16px;">
        <div style="display:flex;align-items:center;gap:12px;">
          <span class="rk-badge rk-badge-sky">Absensi Harian Kelas</span>
          <span class="font-mono text-sky" style="font-size:12.5px;font-weight:700;"><?= rkEsc($dateParam) ?></span>
        </div>

        <form method="GET" action="index.php" style="display:flex;align-items:center;gap:8px;">
          <input type="hidden" name="section" value="absences" />
          <input type="hidden" name="tab" value="laporan" />
          <label for="abs-date-picker" style="font-size:13px;font-weight:600;color:#334155;">Pilih Tanggal:</label>
          <input id="abs-date-picker" type="date" name="date" value="<?= rkEsc($dateParam) ?>" onchange="this.form.submit()" class="rk-input font-mono tabular-nums" style="max-width:160px;" />
        </form>
      </div>

      <div style="padding:16px 24px;display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:12px;background:#fff;">
        <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;padding:12px;text-align:center;">
          <p style="font-size:11px;font-weight:700;color:#64748b;">Kehadiran</p>
          <p class="font-mono tabular-nums" style="margin-top:4px;font-size:18px;font-weight:700;color:#0369a1;"><?= $attRate ?>%</p>
          <p style="font-size:11px;color:#64748b;margin-top:2px;"><?= $hadirCount ?> / <?= $totalStudents ?> hadir</p>
        </div>
        <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;padding:12px;text-align:center;">
          <p style="font-size:11px;font-weight:700;color:#0369a1;">Sakit</p>
          <p class="font-mono tabular-nums" style="margin-top:4px;font-size:18px;font-weight:700;color:#0284c7;"><?= $sakitCount ?></p>
          <p style="font-size:11px;color:#64748b;margin-top:2px;">Siswa dengan surat</p>
        </div>
        <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;padding:12px;text-align:center;">
          <p style="font-size:11px;font-weight:700;color:#b45309;">Izin</p>
          <p class="font-mono tabular-nums" style="margin-top:4px;font-size:18px;font-weight:700;color:#d97706;"><?= $izinCount ?></p>
          <p style="font-size:11px;color:#64748b;margin-top:2px;">Izin keperluan lain</p>
        </div>
        <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;padding:12px;text-align:center;">
          <p style="font-size:11px;font-weight:700;color:#be123c;">Alpha / Mangkir</p>
          <p class="font-mono tabular-nums" style="margin-top:4px;font-size:18px;font-weight:700;color:#e11d48;"><?= $alphaCount ?></p>
          <p style="font-size:11px;color:#64748b;margin-top:2px;">Tanpa keterangan</p>
        </div>
      </div>

      <div style="padding:14px 24px;border-top:1px solid #f1f5f9;border-bottom:1px solid #f1f5f9;display:flex;justify-content:space-between;align-items:center;background:#fff;">
        <p style="font-size:13px;font-weight:600;color:#475569;">Daftar 24 Siswa untuk Tanggal <?= rkEsc(rkFormatDateId($dateParam)) ?></p>
        <button type="button" onclick="setAllAttendance('hadir')" class="rk-btn rk-btn-sm rk-btn-white">Set Semua Hadir</button>
      </div>

      <form method="POST" action="index.php?section=absences&amp;tab=laporan&amp;date=<?= rkEsc($dateParam) ?>" enctype="multipart/form-data" class="rk-stack" style="padding:24px;">
        <?= rkCsrfInput() ?>
        <input type="hidden" name="action" value="save_attendance" />
        <input type="hidden" name="date" value="<?= rkEsc($dateParam) ?>" />

        <div style="overflow-x:auto;">
          <table style="width:100%;border-collapse:collapse;font-size:13.5px;">
            <thead>
              <tr style="border-bottom:2px solid #e2e8f0;text-align:left;color:#475569;font-size:12px;">
                <th style="padding:10px 12px;width:60px;">No</th>
                <th style="padding:10px 12px;">Nama Siswa &amp; NIS</th>
                <th style="padding:10px 12px;width:240px;">Status Kehadiran</th>
                <th style="padding:10px 12px;width:220px;">Keterangan / Alasan</th>
                <th style="padding:10px 12px;width:160px;">Bukti Surat</th>
              </tr>
            </thead>
            <tbody>
              <?php foreach ($students as $idx => $st):
                $sid = (string) $st['id'];
                $rec = $dateAttMap[$sid] ?? null;
                $status = $rec ? (string) $rec['status'] : 'hadir';
                $reason = $rec ? (string) ($rec['reason'] ?? '') : '';
                $proofUrl = $rec ? (string) ($rec['proofUrl'] ?? '') : '';
              ?>
                <tr style="border-bottom:1px solid #f1f5f9;background:<?= $idx % 2 === 0 ? '#fff' : '#fafafa' ?>;">
                  <td style="padding:12px;" class="font-mono tabular-nums font-bold">
                    <?= str_pad((string) $st['absenNo'], 2, '0', STR_PAD_LEFT) ?>
                  </td>
                  <td style="padding:12px;">
                    <div style="display:flex;align-items:center;gap:10px;">
                      <?= rkRenderAvatar((string) $st['name'], $st['avatarUrl'] ?? null, 'sm') ?>
                      <div>
                        <p style="font-weight:600;color:#0f172a;"><?= rkEsc($st['name']) ?></p>
                        <p class="font-mono tabular-nums" style="font-size:11.5px;color:#64748b;">NIS: <?= rkEsc($st['nis']) ?></p>
                      </div>
                    </div>
                  </td>
                  <td style="padding:12px;">
                    <div style="display:flex;gap:6px;">
                      <?php foreach (['hadir' => 'H', 'sakit' => 'S', 'izin' => 'I', 'alpha' => 'A'] as $val => $lbl):
                        $isChecked = $status === $val;
                        $toneBg = $isChecked ? ($val === 'hadir' ? '#0284c7' : ($val === 'sakit' ? '#0284c7' : ($val === 'izin' ? '#d97706' : '#e11d48'))) : '#f1f5f9';
                        $toneColor = $isChecked ? '#fff' : '#475569';
                      ?>
                        <label style="flex:1;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;padding:6px 0;border-radius:6px;font-size:12px;font-weight:700;background:<?= $toneBg ?>;color:<?= $toneColor ?>;border:1px solid <?= $isChecked ? 'transparent' : '#cbd5e1' ?>;">
                          <input type="radio" name="att[<?= rkEsc($sid) ?>][status]" value="<?= $val ?>" <?= $isChecked ? 'checked' : '' ?> style="display:none;" onchange="updateAttendanceRadioStyle(this)" />
                          <?= $lbl ?>
                        </label>
                      <?php endforeach; ?>
                    </div>
                  </td>
                  <td style="padding:12px;">
                    <input type="text" name="att[<?= rkEsc($sid) ?>][reason]" value="<?= rkEsc($reason) ?>" placeholder="Alasan (opsional)..." class="rk-input" style="font-size:12.5px;padding:6px 10px;" />
                  </td>
                  <td style="padding:12px;">
                    <?php if ($proofUrl !== '' && $rec): ?>
                      <div style="display:flex;flex-direction:column;gap:4px;">
                        <button type="button" onclick="openProofModal('<?= rkEsc($rec['id']) ?>')" class="rk-btn rk-btn-sm rk-btn-white" style="font-size:11px;color:#1d4ed8;">Lihat Bukti</button>
                        <input type="file" name="proof_<?= rkEsc($sid) ?>" accept="image/*,application/pdf" style="font-size:10px;max-width:140px;" />
                      </div>
                    <?php else: ?>
                      <input type="file" name="proof_<?= rkEsc($sid) ?>" accept="image/*,application/pdf" style="font-size:11px;max-width:140px;" />
                    <?php endif; ?>
                  </td>
                </tr>
              <?php endforeach; ?>
            </tbody>
          </table>
        </div>

        <div style="display:flex;justify-content:flex-end;gap:12px;padding-top:12px;border-top:1px solid #f1f5f9;">
          <button type="submit" class="rk-btn rk-btn-primary" style="padding:12px 24px;">Simpan Presensi Tanggal <?= rkEsc($dateParam) ?></button>
        </div>
      </form>
    </details>

  <?php elseif ($activeSubMenu === 'rekap_bulanan'): ?>
    <!-- Sub-menu 2: Rekap Bulanan -->
    <div class="rk-grid-5">
      <div class="rk-card"><div class="rk-kpi"><p class="rk-kpi-title">Hari Efektif Tercatat</p><p class="rk-kpi-value tabular-nums"><?= $monthlyEffectiveDays ?> <span style="font-size:12px;font-weight:500;color:#64748b;">hari</span></p></div></div>
      <div class="rk-card"><div class="rk-kpi"><p class="rk-kpi-title text-emerald">Persentase Kehadiran</p><p class="rk-kpi-value text-emerald tabular-nums"><?= rkEsc($mOverallRate) ?>%</p></div></div>
      <div class="rk-card"><div class="rk-kpi"><p class="rk-kpi-title text-sky">Total Sakit</p><p class="rk-kpi-value text-sky tabular-nums"><?= $mTotalSakit ?></p></div></div>
      <div class="rk-card"><div class="rk-kpi"><p class="rk-kpi-title text-amber">Total Izin</p><p class="rk-kpi-value text-amber tabular-nums"><?= $mTotalIzin ?></p></div></div>
      <div class="rk-card"><div class="rk-kpi"><p class="rk-kpi-title text-rose">Total Alpha</p><p class="rk-kpi-value text-rose tabular-nums"><?= $mTotalAlpha ?></p></div></div>
    </div>

    <section class="rk-card">
      <div class="rk-card-bar bar-multi-sky"></div>
      <form method="GET" action="index.php" class="rk-toolbar" style="border:none;border-bottom:1px solid #e0f2fe;border-radius:0;background:rgba(240,249,255,0.45);">
        <input type="hidden" name="section" value="absences" />
        <input type="hidden" name="tab" value="rekap_bulanan" />
        <input type="hidden" name="filter" value="<?= rkEsc($recapFilter) ?>" />
        <div style="display:flex;flex-wrap:wrap;align-items:center;gap:10px;">
          <input type="month" name="month" value="<?= rkEsc($recapMonth) ?>" onchange="this.form.submit()" class="rk-input rk-input-inline font-mono tabular-nums" />
          <div class="rk-segmented">
            <?php foreach (['semua' => 'Semua Siswa (' . count($students) . ')', 'ada_absen' => 'Pernah Tidak Masuk', 'hadir_penuh' => 'Nihil Absen'] as $fKey => $fLbl): ?>
              <a href="index.php?<?= rkEsc(http_build_query(['section' => 'absences', 'tab' => 'rekap_bulanan', 'month' => $recapMonth, 'filter' => $fKey, 'q' => $recapSearch])) ?>"
                 class="rk-seg-btn <?= $recapFilter === $fKey ? ($fKey === 'hadir_penuh' ? 'active-emerald' : ($fKey === 'ada_absen' ? 'active-amber' : 'active-indigo')) : '' ?>">
                <?= rkEsc($fLbl) ?>
              </a>
            <?php endforeach; ?>
          </div>
        </div>
        <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;">
          <input type="text" name="q" value="<?= rkEsc($recapSearch) ?>" placeholder="Cari nama atau NIS siswa..." class="rk-input" style="padding:7px 12px;font-size:12px;min-width:190px;" />
          <button type="submit" class="rk-btn rk-btn-white">Cari</button>
          <a href="index.php?page=report&amp;type=attendance&amp;month=<?= rkEsc($recapMonth) ?>" target="_blank" class="rk-btn rk-btn-primary">Unduh PDF</a>
        </div>
      </form>

      <div class="rk-table-wrap">
        <table class="rk-table">
          <thead>
            <tr>
              <th style="width:48px;">No</th>
              <th style="min-width:220px;">Nama Siswa</th>
              <th style="text-align:center;" class="text-emerald">Hadir</th>
              <th style="text-align:center;" class="text-sky">Sakit</th>
              <th style="text-align:center;" class="text-amber">Izin</th>
              <th style="text-align:center;" class="text-rose">Alpha</th>
              <th style="text-align:center;">% Hadir</th>
              <th style="min-width:185px;">Keterangan</th>
            </tr>
          </thead>
          <tbody>
            <?php if (count($filteredMonthlyRows) === 0): ?>
              <tr><td colspan="8" style="text-align:center;padding:36px;color:#64748b;">Tidak ada siswa yang sesuai dengan filter pada bulan ini.</td></tr>
            <?php else: ?>
              <?php foreach ($filteredMonthlyRows as $row): $st = $row['student']; ?>
                <tr style="<?= $row['alpha'] > 0 ? 'background:rgba(255,241,242,0.3);' : '' ?>">
                  <td class="font-mono tabular-nums" style="font-size:12px;color:#64748b;"><?= str_pad((string) $st['absenNo'], 2, '0', STR_PAD_LEFT) ?></td>
                  <td>
                    <div style="display:flex;align-items:center;gap:12px;">
                      <?= rkRenderAvatar((string) $st['name'], $st['avatarUrl'] ?? null, 'sm') ?>
                      <div style="min-width:0;">
                        <button type="button" onclick="openStudentDetailModal('<?= rkEsc($st['id']) ?>')" style="border:none;background:none;padding:0;font-weight:600;color:#0f172a;cursor:pointer;text-align:left;"><?= rkEsc($st['name']) ?></button>
                        <p class="tabular-nums" style="font-size:11px;color:#64748b;">NIS <?= rkEsc($st['nis']) ?><?= !empty($st['role']) ? ' · ' . rkEsc($st['role']) : '' ?></p>
                      </div>
                    </div>
                  </td>
                  <td style="text-align:center;" class="font-mono tabular-nums text-emerald"><strong><?= $row['hadir'] ?></strong></td>
                  <td style="text-align:center;<?= $row['sakit'] > 0 ? 'color:#0369a1;font-weight:700;' : 'color:#94a3b8;' ?>" class="font-mono tabular-nums"><?= $row['sakit'] ?></td>
                  <td style="text-align:center;<?= $row['izin'] > 0 ? 'color:#b45309;font-weight:700;' : 'color:#94a3b8;' ?>" class="font-mono tabular-nums"><?= $row['izin'] ?></td>
                  <td style="text-align:center;<?= $row['alpha'] > 0 ? 'color:#be123c;font-weight:700;' : 'color:#94a3b8;' ?>" class="font-mono tabular-nums"><?= $row['alpha'] ?></td>
                  <td style="text-align:center;" class="font-mono tabular-nums"><strong><?= $row['rate'] !== null ? round($row['rate']) . '%' : '—' ?></strong></td>
                  <td style="font-size:12px;">
                    <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
                      <?php if ($row['totalAbsent'] === 0): ?>
                        <span class="text-emerald" style="font-weight:600;">Hadir Penuh</span>
                      <?php else: ?>
                        <span class="tabular-nums <?= $row['alpha'] > 0 ? 'text-rose' : '' ?>" style="font-weight:600;"><?= $row['totalAbsent'] ?>x tidak masuk</span>
                      <?php endif; ?>
                      <?php if ($row['latestProofRec']): ?>
                        <button type="button" onclick="openProofModal('<?= rkEsc($row['latestProofRec']['id']) ?>')" class="rk-btn rk-btn-sm rk-btn-white" style="font-size:11px;color:#1d4ed8;">Bukti</button>
                      <?php endif; ?>
                    </div>
                  </td>
                </tr>
              <?php endforeach; ?>
            <?php endif; ?>
          </tbody>
          <tfoot>
            <tr>
              <td colspan="2">Total Keseluruhan (<?= count($students) ?> Siswa)</td>
              <td style="text-align:center;" class="font-mono tabular-nums text-emerald"><?= $mTotalHadir ?></td>
              <td style="text-align:center;" class="font-mono tabular-nums text-sky"><?= $mTotalSakit ?></td>
              <td style="text-align:center;" class="font-mono tabular-nums text-amber"><?= $mTotalIzin ?></td>
              <td style="text-align:center;" class="font-mono tabular-nums text-rose"><?= $mTotalAlpha ?></td>
              <td style="text-align:center;" class="font-mono tabular-nums text-emerald"><?= rkEsc($mOverallRate) ?>%</td>
              <td class="font-mono tabular-nums"><?= $mTotalAbsentAll ?> total ketidakhadiran</td>
            </tr>
          </tfoot>
        </table>
      </div>
    </section>

  <?php else: ?>
    <!-- Sub-menu 3: Rekap Tahunan (Semester 1: Juli–Desember & Semester 2: Januari–Juni) -->
    <div class="rk-grid-5">
      <div class="rk-card"><div class="rk-kpi"><p class="rk-kpi-title">Hari Efektif Tercatat</p><p class="rk-kpi-value tabular-nums"><?= $annualEffectiveDays ?> <span style="font-size:12px;font-weight:500;color:#64748b;">hari</span></p></div></div>
      <div class="rk-card"><div class="rk-kpi"><p class="rk-kpi-title text-emerald">Rata-rata Kehadiran</p><p class="rk-kpi-value text-emerald tabular-nums"><?= rkEsc($aOverallRate) ?>%</p></div></div>
      <div class="rk-card"><div class="rk-kpi"><p class="rk-kpi-title text-sky">Total Sakit</p><p class="rk-kpi-value text-sky tabular-nums"><?= $aTotalSakit ?></p></div></div>
      <div class="rk-card"><div class="rk-kpi"><p class="rk-kpi-title text-amber">Total Izin</p><p class="rk-kpi-value text-amber tabular-nums"><?= $aTotalIzin ?></p></div></div>
      <div class="rk-card"><div class="rk-kpi"><p class="rk-kpi-title text-rose">Total Alpha</p><p class="rk-kpi-value text-rose tabular-nums"><?= $aTotalAlpha ?></p></div></div>
    </div>

    <section class="rk-card">
      <div class="rk-card-bar bar-violet"></div>
      <form method="GET" action="index.php" class="rk-toolbar" style="border:none;border-bottom:1px solid #ede9fe;border-radius:0;background:rgba(245,243,255,0.4);">
        <input type="hidden" name="section" value="absences" />
        <input type="hidden" name="tab" value="rekap_tahunan" />
        <input type="hidden" name="period" value="<?= rkEsc($annualPeriod) ?>" />
        <input type="hidden" name="filter" value="<?= rkEsc($annualFilter) ?>" />
        <div style="display:flex;flex-wrap:wrap;align-items:center;gap:10px;">
          <select name="year" onchange="this.form.submit()" class="rk-select font-mono tabular-nums" style="width:auto;padding:7px 12px;font-size:12px;font-weight:600;">
            <?php foreach ($academicYearOptions as $yOpt): ?>
              <option value="<?= $yOpt ?>" <?= $yOpt === $annualStartYear ? 'selected' : '' ?>>TA <?= $yOpt ?>/<?= $yOpt + 1 ?></option>
            <?php endforeach; ?>
          </select>

          <div class="rk-segmented">
            <a href="index.php?<?= rkEsc(http_build_query(['section' => 'absences', 'tab' => 'rekap_tahunan', 'year' => $annualStartYear, 'period' => 'semester1', 'filter' => $annualFilter, 'q' => $annualSearch])) ?>"
               class="rk-seg-btn <?= $annualPeriod === 'semester1' ? 'active-indigo' : '' ?>">Semester 1 (Jul–Des <?= $annualStartYear ?>)</a>
            <a href="index.php?<?= rkEsc(http_build_query(['section' => 'absences', 'tab' => 'rekap_tahunan', 'year' => $annualStartYear, 'period' => 'semester2', 'filter' => $annualFilter, 'q' => $annualSearch])) ?>"
               class="rk-seg-btn <?= $annualPeriod === 'semester2' ? 'active-indigo' : '' ?>">Semester 2 (Jan–Jun <?= $annualStartYear + 1 ?>)</a>
            <a href="index.php?<?= rkEsc(http_build_query(['section' => 'absences', 'tab' => 'rekap_tahunan', 'year' => $annualStartYear, 'period' => 'tahunan', 'filter' => $annualFilter, 'q' => $annualSearch])) ?>"
               class="rk-seg-btn <?= $annualPeriod === 'tahunan' ? 'active-indigo' : '' ?>">1 Tahun (Jul–Jun)</a>
          </div>
        </div>

        <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;">
          <div class="rk-segmented">
            <?php foreach (['semua' => 'Semua (' . count($students) . ')', 'ada_absen' => 'Pernah Tidak Masuk', 'hadir_penuh' => 'Nihil Absen'] as $afKey => $afLbl): ?>
              <a href="index.php?<?= rkEsc(http_build_query(['section' => 'absences', 'tab' => 'rekap_tahunan', 'year' => $annualStartYear, 'period' => $annualPeriod, 'filter' => $afKey, 'q' => $annualSearch])) ?>"
                 class="rk-seg-btn <?= $annualFilter === $afKey ? ($afKey === 'hadir_penuh' ? 'active-emerald' : ($afKey === 'ada_absen' ? 'active-amber' : 'active-indigo')) : '' ?>">
                <?= rkEsc($afLbl) ?>
              </a>
            <?php endforeach; ?>
          </div>
          <input type="text" name="q" value="<?= rkEsc($annualSearch) ?>" placeholder="Cari nama atau NIS siswa..." class="rk-input" style="padding:7px 12px;font-size:12px;min-width:180px;" />
          <button type="submit" class="rk-btn rk-btn-white">Cari</button>
        </div>
      </form>

      <!-- Monthly Breakdown Strip -->
      <div style="padding:14px 20px;border-bottom:1px solid #f1f5f9;background:#faf5ff;">
        <p style="font-size:11.5px;font-weight:700;color:#4c1d95;margin-bottom:8px;">
          Ringkasan Bulanan · <?= rkEsc($annualPeriodLabel) ?> (klik bulan untuk membuka Rekap Bulanan)
        </p>
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(120px,1fr));gap:8px;">
          <?php foreach ($monthlyBreakdown as $mb): ?>
            <a href="index.php?<?= rkEsc(http_build_query(['section' => 'absences', 'tab' => 'rekap_bulanan', 'month' => $mb['month']])) ?>"
               style="display:block;border-radius:10px;border:1px solid <?= $mb['days'] > 0 ? '#ddd6fe' : '#e2e8f0' ?>;background:#fff;padding:10px 12px;text-decoration:none;color:#0f172a;">
              <div style="display:flex;justify-content:space-between;align-items:center;font-size:12px;font-weight:700;">
                <span><?= rkEsc($mb['shortLabel'] . ' ' . $mb['year']) ?></span>
                <span class="font-mono tabular-nums" style="font-size:10.5px;color:#64748b;"><?= $mb['days'] ?> hr</span>
              </div>
              <p class="font-mono tabular-nums" style="margin-top:4px;font-size:11px;color:#64748b;">
                <span class="text-sky">S <?= $mb['sakit'] ?></span> ·
                <span class="text-amber">I <?= $mb['izin'] ?></span> ·
                <span class="text-rose">A <?= $mb['alpha'] ?></span>
              </p>
            </a>
          <?php endforeach; ?>
        </div>
      </div>

      <div class="rk-table-wrap">
        <table class="rk-table">
          <thead>
            <tr>
              <th style="width:48px;">No</th>
              <th style="min-width:210px;">Nama Siswa</th>
              <?php if ($annualPeriod === 'tahunan'): ?>
                <th style="text-align:center;">Sem 1 (Jul–Des)<br><span style="font-weight:400;font-size:10px;color:#64748b;">S / I / A</span></th>
                <th style="text-align:center;">Sem 2 (Jan–Jun)<br><span style="font-weight:400;font-size:10px;color:#64748b;">S / I / A</span></th>
              <?php else: ?>
                <?php foreach ($monthlyBreakdown as $mb): ?>
                  <th style="text-align:center;min-width:64px;"><?= rkEsc($mb['shortLabel']) ?></th>
                <?php endforeach; ?>
              <?php endif; ?>
              <th style="text-align:center;" class="text-emerald">Hadir</th>
              <th style="text-align:center;" class="text-sky">S</th>
              <th style="text-align:center;" class="text-amber">I</th>
              <th style="text-align:center;" class="text-rose">A</th>
              <th style="text-align:center;">% Hadir</th>
            </tr>
          </thead>
          <tbody>
            <?php if (count($filteredAnnualRows) === 0): ?>
              <tr><td colspan="<?= ($annualPeriod === 'tahunan' ? 9 : 7 + count($monthlyBreakdown)) ?>" style="text-align:center;padding:36px;color:#64748b;">Tidak ada siswa yang sesuai dengan filter periode ini.</td></tr>
            <?php else: ?>
              <?php foreach ($filteredAnnualRows as $row): $st = $row['student']; ?>
                <tr style="<?= $row['alpha'] > 0 ? 'background:rgba(255,241,242,0.28);' : '' ?>">
                  <td class="font-mono tabular-nums" style="font-size:12px;color:#64748b;"><?= str_pad((string) $st['absenNo'], 2, '0', STR_PAD_LEFT) ?></td>
                  <td>
                    <div style="display:flex;align-items:center;gap:12px;">
                      <?= rkRenderAvatar((string) $st['name'], $st['avatarUrl'] ?? null, 'sm') ?>
                      <div style="min-width:0;">
                        <button type="button" onclick="openStudentDetailModal('<?= rkEsc($st['id']) ?>')" style="border:none;background:none;padding:0;font-weight:600;color:#0f172a;cursor:pointer;text-align:left;"><?= rkEsc($st['name']) ?></button>
                        <p class="tabular-nums" style="font-size:11px;color:#64748b;">NIS <?= rkEsc($st['nis']) ?></p>
                      </div>
                    </div>
                  </td>
                  <?php if ($annualPeriod === 'tahunan'): ?>
                    <td style="text-align:center;font-size:11.5px;" class="font-mono tabular-nums">
                      <?= (int) $row['sem1']['sakit'] ?> / <?= (int) $row['sem1']['izin'] ?> / <span class="<?= $row['sem1']['alpha'] > 0 ? 'text-rose' : '' ?>"><?= (int) $row['sem1']['alpha'] ?></span>
                    </td>
                    <td style="text-align:center;font-size:11.5px;" class="font-mono tabular-nums">
                      <?= (int) $row['sem2']['sakit'] ?> / <?= (int) $row['sem2']['izin'] ?> / <span class="<?= $row['sem2']['alpha'] > 0 ? 'text-rose' : '' ?>"><?= (int) $row['sem2']['alpha'] ?></span>
                    </td>
                  <?php else: ?>
                    <?php foreach ($monthlyBreakdown as $mb):
                      $cell = $row['byMonth'][$mb['month']] ?? ['sakit' => 0, 'izin' => 0, 'alpha' => 0, 'absent' => 0];
                    ?>
                      <td style="text-align:center;font-size:11.5px;<?= $cell['absent'] > 0 ? 'font-weight:700;color:#0f172a;' : 'color:#cbd5e1;' ?>" class="font-mono tabular-nums">
                        <?= $cell['absent'] > 0 ? $cell['absent'] : '·' ?>
                      </td>
                    <?php endforeach; ?>
                  <?php endif; ?>
                  <td style="text-align:center;" class="font-mono tabular-nums text-emerald"><strong><?= $row['hadir'] ?></strong></td>
                  <td style="text-align:center;<?= $row['sakit'] > 0 ? 'color:#0369a1;font-weight:700;' : 'color:#94a3b8;' ?>" class="font-mono tabular-nums"><?= $row['sakit'] ?></td>
                  <td style="text-align:center;<?= $row['izin'] > 0 ? 'color:#b45309;font-weight:700;' : 'color:#94a3b8;' ?>" class="font-mono tabular-nums"><?= $row['izin'] ?></td>
                  <td style="text-align:center;<?= $row['alpha'] > 0 ? 'color:#be123c;font-weight:700;' : 'color:#94a3b8;' ?>" class="font-mono tabular-nums"><?= $row['alpha'] ?></td>
                  <td style="text-align:center;" class="font-mono tabular-nums"><strong><?= $row['rate'] !== null ? round($row['rate']) . '%' : '—' ?></strong></td>
                </tr>
              <?php endforeach; ?>
            <?php endif; ?>
          </tbody>
          <tfoot>
            <tr>
              <td colspan="<?= ($annualPeriod === 'tahunan' ? 4 : 2 + count($monthlyBreakdown)) ?>">Total Keseluruhan (<?= count($students) ?> Siswa)</td>
              <td style="text-align:center;" class="font-mono tabular-nums text-emerald"><?= $aTotalHadir ?></td>
              <td style="text-align:center;" class="font-mono tabular-nums text-sky"><?= $aTotalSakit ?></td>
              <td style="text-align:center;" class="font-mono tabular-nums text-amber"><?= $aTotalIzin ?></td>
              <td style="text-align:center;" class="font-mono tabular-nums text-rose"><?= $aTotalAlpha ?></td>
              <td style="text-align:center;" class="font-mono tabular-nums text-emerald"><?= rkEsc($aOverallRate) ?>%</td>
            </tr>
          </tfoot>
        </table>
      </div>
    </section>
  <?php endif; ?>
</div>

<script>
function onAbsenceTypeChange(radio) {
  var val = radio.value;
  var badge = document.getElementById('proof-req-badge');
  var lblSakit = document.getElementById('opt-lbl-sakit');
  var lblIzin = document.getElementById('opt-lbl-izin');
  var lblAlpha = document.getElementById('opt-lbl-alpha');

  if (lblSakit) {
    lblSakit.style.borderColor = val === 'sakit' ? '#0284c7' : '#cbd5e1';
    lblSakit.style.borderWidth = val === 'sakit' ? '2px' : '1px';
    lblSakit.style.background = val === 'sakit' ? '#f0f9ff' : '#fff';
    lblSakit.style.color = val === 'sakit' ? '#0369a1' : '#475569';
  }
  if (lblIzin) {
    lblIzin.style.borderColor = val === 'izin' ? '#d97706' : '#cbd5e1';
    lblIzin.style.borderWidth = val === 'izin' ? '2px' : '1px';
    lblIzin.style.background = val === 'izin' ? '#fffbeb' : '#fff';
    lblIzin.style.color = val === 'izin' ? '#b45309' : '#475569';
  }
  if (lblAlpha) {
    lblAlpha.style.borderColor = val === 'alpha' ? '#e11d48' : '#cbd5e1';
    lblAlpha.style.borderWidth = val === 'alpha' ? '2px' : '1px';
    lblAlpha.style.background = val === 'alpha' ? '#fff1f2' : '#fff';
    lblAlpha.style.color = val === 'alpha' ? '#be123c' : '#475569';
  }

  if (badge) {
    if (val === 'alpha') {
      badge.textContent = 'Opsional untuk Alpha';
      badge.style.color = '#64748b';
    } else {
      badge.textContent = 'Wajib diunggah';
      badge.style.color = '#e11d48';
    }
  }
}

function setAllAttendance(status) {
  var radios = document.querySelectorAll('input[type="radio"][value="' + status + '"]');
  radios.forEach(function(r) {
    r.checked = true;
    updateAttendanceRadioStyle(r);
  });
}

function updateAttendanceRadioStyle(radio) {
  var row = radio.closest('tr');
  if (!row) return;
  var radiosInRow = row.querySelectorAll('input[type="radio"]');
  radiosInRow.forEach(function(r) {
    var lbl = r.closest('label');
    if (!lbl) return;
    if (r.checked) {
      var val = r.value;
      lbl.style.background = (val === 'hadir' || val === 'sakit') ? '#0284c7' : (val === 'izin' ? '#d97706' : '#e11d48');
      lbl.style.color = '#fff';
      lbl.style.borderColor = 'transparent';
    } else {
      lbl.style.background = '#f1f5f9';
      lbl.style.color = '#475569';
      lbl.style.borderColor = '#cbd5e1';
    }
  });
}
</script>

<?php if ($isAdmin && count($attendanceRecords) > 0):
  $totalAllAttCount = count($attendanceRecords);
  $totalAllNonHadirCount = 0;
  foreach ($attendanceRecords as $attRow) {
      if ((string) ($attRow['status'] ?? '') !== 'hadir') {
          $totalAllNonHadirCount++;
      }
  }
?>
<!-- Modal: Confirm Delete All Attendance -->
<div id="modal-delete-all-attendance" class="rk-modal-backdrop" onclick="if(event.target===this)closeModal('modal-delete-all-attendance')">
  <div class="rk-modal">
    <div class="rk-modal-head" style="background:rgba(255,241,242,0.7);border-bottom-color:#fecdd3;">
      <h3 class="font-display" style="font-size:17px;font-weight:700;color:#9f1239;">Hapus Semua Data Absensi?</h3>
      <button type="button" class="rk-close-btn" onclick="closeModal('modal-delete-all-attendance')">&times;</button>
    </div>
    <form method="POST" action="index.php?section=absences&amp;tab=laporan" class="rk-modal-body rk-stack-sm">
      <?= rkCsrfInput() ?>
      <input type="hidden" name="action" value="delete_all_attendance" />

      <p style="font-size:13.5px;color:#334155;line-height:1.55;">
        Tindakan ini akan menghapus seluruh <strong class="tabular-nums"><?= $totalAllAttCount ?> catatan absensi</strong>
        (termasuk <strong style="color:#be123c;" class="tabular-nums"><?= $totalAllNonHadirCount ?> laporan Sakit/Izin/Alpha</strong>)
        dari semua tanggal, rekap bulanan, dan rekap tahunan.
      </p>

      <div class="rk-alert rk-alert-warn" style="font-size:12px;">
        <span>
          Data absensi yang telah dihapus tidak dapat dikembalikan langsung. Sebaiknya buat cadangan di menu
          Backup &amp; Restore sebelum menghapus seluruh data.
        </span>
      </div>

      <div style="display:flex;justify-content:flex-end;gap:8px;padding-top:6px;">
        <button type="button" onclick="closeModal('modal-delete-all-attendance')" class="rk-btn rk-btn-white">Batal</button>
        <button type="submit" class="rk-btn rk-btn-danger">Ya, Hapus Semua Data Absensi</button>
      </div>
    </form>
  </div>
</div>
<?php endif; ?>
