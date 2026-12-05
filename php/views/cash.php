<?php
declare(strict_types=1);
/** @var array $db */
/** @var array $authUser */
/** @var bool $isAdmin */

$settings = $db['settings'];
$students = $db['students'];
$transactions = $db['cashTransactions'];
$treasurerName = $isAdmin ? (string) $settings['treasurerName'] : (string) $authUser['displayName'];

usort($students, static function (array $a, array $b): int {
    return ((int) $a['absenNo']) <=> ((int) $b['absenNo']);
});

$latestDate = date('Y-m-d');
if (count($transactions) > 0) {
    $latestDate = (string) $transactions[0]['date'];
    foreach ($transactions as $t) {
        if ((string) $t['date'] > $latestDate) {
            $latestDate = (string) $t['date'];
        }
    }
}

$periodMode = (string) ($_GET['period'] ?? 'bulanan');
if (!in_array($periodMode, ['harian', 'bulanan', 'semua'], true)) {
    $periodMode = 'bulanan';
}
$selectedDate = (string) ($_GET['date'] ?? $latestDate);
if (!isValidDateString($selectedDate)) {
    $selectedDate = $latestDate;
}
$selectedMonth = (string) ($_GET['month'] ?? substr($latestDate, 0, 7));
if (!isValidMonthString($selectedMonth)) {
    $selectedMonth = substr($latestDate, 0, 7);
}
$typeFilter = (string) ($_GET['type'] ?? 'semua');
if (!in_array($typeFilter, ['semua', 'masuk', 'keluar'], true)) {
    $typeFilter = 'semua';
}
$searchQuery = trim((string) ($_GET['q'] ?? ''));

// Running balance chronologically
$sortedAsc = $transactions;
usort($sortedAsc, static function (array $a, array $b): int {
    $cmp = strcmp((string) $a['date'], (string) $b['date']);
    return $cmp !== 0 ? $cmp : strcmp((string) ($a['createdAt'] ?? ''), (string) ($b['createdAt'] ?? ''));
});

$running = 0;
$withBalance = [];
foreach ($sortedAsc as $tx) {
    $running += ($tx['type'] === 'masuk') ? (int) $tx['amount'] : -(int) $tx['amount'];
    $tx['runningBalance'] = $running;
    $withBalance[] = $tx;
}
$totalBalance = $running;
$descending = array_reverse($withBalance);

$qLower = strtolower($searchQuery);
$filteredTransactions = array_values(array_filter($descending, static function (array $tx) use ($periodMode, $selectedDate, $selectedMonth, $typeFilter, $qLower): bool {
    if ($periodMode === 'harian' && $tx['date'] !== $selectedDate) return false;
    if ($periodMode === 'bulanan' && !str_starts_with((string) $tx['date'], $selectedMonth)) return false;
    if ($typeFilter !== 'semua' && $tx['type'] !== $typeFilter) return false;
    if ($qLower !== '') {
        $desc = strtolower((string) $tx['description']);
        $cat = strtolower((string) $tx['category']);
        if (!str_contains($desc, $qLower) && !str_contains($cat, $qLower)) {
            return false;
        }
    }
    return true;
}));

$periodMasuk = 0; $periodKeluar = 0; $countMasuk = 0; $countKeluar = 0;
foreach ($filteredTransactions as $tx) {
    if ($tx['type'] === 'masuk') {
        $periodMasuk += (int) $tx['amount'];
        $countMasuk++;
    } else {
        $periodKeluar += (int) $tx['amount'];
        $countKeluar++;
    }
}
$periodNet = $periodMasuk - $periodKeluar;

// Daily recaps
$recapMap = [];
foreach ($transactions as $tx) {
    if ($periodMode === 'harian' && $tx['date'] !== $selectedDate) continue;
    if ($periodMode === 'bulanan' && !str_starts_with((string) $tx['date'], $selectedMonth)) continue;
    $d = (string) $tx['date'];
    if (!isset($recapMap[$d])) {
        $recapMap[$d] = ['date' => $d, 'masuk' => 0, 'keluar' => 0, 'count' => 0];
    }
    if ($tx['type'] === 'masuk') $recapMap[$d]['masuk'] += (int) $tx['amount'];
    else $recapMap[$d]['keluar'] += (int) $tx['amount'];
    $recapMap[$d]['count']++;
}
krsort($recapMap);
$dailyRecaps = array_values($recapMap);

$periodTitle = $periodMode === 'harian'
    ? rkFormatDateId($selectedDate)
    : ($periodMode === 'bulanan' ? rkFormatMonthId($selectedMonth) : 'Seluruh Periode');

$recapLines = [
    "REKAP KAS KELAS ({$periodTitle})",
    'Pemasukan: ' . rkFormatRupiah($periodMasuk),
    'Pengeluaran: ' . rkFormatRupiah($periodKeluar),
    'Selisih Periode: ' . rkFormatRupiah($periodNet),
    'Saldo Kas Saat Ini: ' . rkFormatRupiah($totalBalance),
    '',
    'Rincian Transaksi:',
];
foreach (array_slice($filteredTransactions, 0, 15) as $tx) {
    $sign = $tx['type'] === 'masuk' ? '+' : '-';
    $recapLines[] = "- {$tx['date']} | {$sign}" . rkFormatRupiah($tx['amount']) . " | {$tx['category']}: {$tx['description']}";
}
$recapText = implode("\n", $recapLines);

$exportQuery = http_build_query([
    'page' => 'export-cash-csv',
    'period' => $periodMode,
    'date' => $selectedDate,
    'month' => $selectedMonth,
    'type' => $typeFilter,
    'q' => $searchQuery,
]);
$pdfReportMonth = $periodMode === 'harian' ? substr($selectedDate, 0, 7) : $selectedMonth;

$totalAllMasukCount = 0;
$totalAllKeluarCount = 0;
foreach ($transactions as $t) {
    if (($t['type'] ?? 'masuk') === 'masuk') {
        $totalAllMasukCount++;
    } else {
        $totalAllKeluarCount++;
    }
}
$totalAllCashCount = count($transactions);
?>

<div class="rk-stack">
  <section class="rk-card">
    <div class="rk-card-bar bar-emerald"></div>
    <div style="padding:20px 24px;display:flex;flex-direction:column;gap:16px;">
      <div class="rk-page-title-wrap">
        <span class="rk-page-icon" style="background:linear-gradient(135deg,#10b981,#0d9488);font-weight:700;">Rp</span>
        <div style="min-width:0;">
          <h1 class="rk-page-title">Laporan Kas Kelas Harian &amp; Rekapitulasi</h1>
          <p class="rk-page-sub">Pencatatan kas masuk/keluar setiap hari lengkap dengan rekap saldo berjalan</p>
        </div>
      </div>
      <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;border-top:1px solid #f1f5f9;padding-top:14px;">
        <div style="display:flex;flex-wrap:wrap;gap:8px;">
          <button type="button" onclick="copyTextValue(this, <?= rkEsc(json_encode($recapText)) ?>)" class="rk-btn rk-btn-white">Salin Rekap</button>
          <a href="index.php?<?= rkEsc($exportQuery) ?>" class="rk-btn rk-btn-white">Unduh CSV</a>
          <a href="index.php?page=report&amp;type=financial&amp;month=<?= rkEsc($pdfReportMonth) ?>" target="_blank" class="rk-btn rk-btn-sky-soft">Unduh PDF</a>
        </div>
        <div style="display:flex;flex-wrap:wrap;gap:8px;">
          <button type="button" onclick="openModal('modal-add-cash')" class="rk-btn rk-btn-emerald">+ Catat Transaksi Kas</button>
          <?php if ($isAdmin && $totalAllCashCount > 0): ?>
            <button type="button" onclick="openModal('modal-delete-all-cash')" class="rk-btn rk-btn-danger-soft">Hapus Semua Data Kas</button>
          <?php endif; ?>
        </div>
      </div>
    </div>
  </section>

  <!-- KPI Strip -->
  <div class="rk-grid-4">
    <div class="rk-card">
      <div class="rk-card-bar bar-indigo"></div>
      <div class="rk-kpi">
        <p class="rk-kpi-title">Saldo Kas Total</p>
        <p class="rk-kpi-value text-indigo tabular-nums"><?= rkEsc(rkFormatRupiah($totalBalance)) ?></p>
        <p class="rk-kpi-sub">Akumulasi kas kelas aktif</p>
      </div>
    </div>
    <div class="rk-card">
      <div class="rk-card-bar bar-emerald"></div>
      <div class="rk-kpi">
        <p class="rk-kpi-title">Pemasukan (<?= rkEsc($periodTitle) ?>)</p>
        <p class="rk-kpi-value text-emerald tabular-nums">+<?= rkEsc(rkFormatRupiah($periodMasuk)) ?></p>
        <p class="rk-kpi-sub tabular-nums">Dari <?= $countMasuk ?> transaksi masuk</p>
      </div>
    </div>
    <div class="rk-card">
      <div class="rk-card-bar bar-rose"></div>
      <div class="rk-kpi">
        <p class="rk-kpi-title">Pengeluaran (<?= rkEsc($periodTitle) ?>)</p>
        <p class="rk-kpi-value text-rose tabular-nums">-<?= rkEsc(rkFormatRupiah($periodKeluar)) ?></p>
        <p class="rk-kpi-sub tabular-nums">Dari <?= $countKeluar ?> transaksi keluar</p>
      </div>
    </div>
    <div class="rk-card">
      <div class="rk-card-bar bar-amber"></div>
      <div class="rk-kpi">
        <p class="rk-kpi-title">Selisih Bersih Periode</p>
        <p class="rk-kpi-value tabular-nums <?= $periodNet >= 0 ? 'text-amber' : 'text-rose' ?>">
          <?= ($periodNet >= 0 ? '+' : '') . rkEsc(rkFormatRupiah($periodNet)) ?>
        </p>
        <p class="rk-kpi-sub tabular-nums"><?= count($filteredTransactions) ?> total mutasi tercatat</p>
      </div>
    </div>
  </div>

  <!-- Filter Toolbar -->
  <form method="GET" action="index.php" class="rk-toolbar">
    <input type="hidden" name="section" value="cash" />
    <input type="hidden" name="period" value="<?= rkEsc($periodMode) ?>" />
    <input type="hidden" name="type" value="<?= rkEsc($typeFilter) ?>" />
    <div style="display:flex;flex-wrap:wrap;align-items:center;gap:10px;">
      <div class="rk-segmented">
        <?php foreach (['harian' => 'Laporan Harian', 'bulanan' => 'Rekap Bulanan', 'semua' => 'Semua'] as $mKey => $mLabel): ?>
          <a href="index.php?<?= rkEsc(http_build_query(['section' => 'cash', 'period' => $mKey, 'date' => $selectedDate, 'month' => $selectedMonth, 'type' => $typeFilter, 'q' => $searchQuery])) ?>"
             class="rk-seg-btn <?= $periodMode === $mKey ? 'active' : '' ?>"><?= rkEsc($mLabel) ?></a>
        <?php endforeach; ?>
      </div>

      <?php if ($periodMode === 'harian'): ?>
        <input type="date" name="date" value="<?= rkEsc($selectedDate) ?>" onchange="this.form.submit()" class="rk-input rk-input-inline font-mono tabular-nums" />
      <?php elseif ($periodMode === 'bulanan'): ?>
        <input type="month" name="month" value="<?= rkEsc($selectedMonth) ?>" onchange="this.form.submit()" class="rk-input rk-input-inline font-mono tabular-nums" />
      <?php endif; ?>

      <div class="rk-segmented">
        <?php foreach (['semua' => 'Semua Tipe', 'masuk' => 'Pemasukan', 'keluar' => 'Pengeluaran'] as $tKey => $tLabel): ?>
          <a href="index.php?<?= rkEsc(http_build_query(['section' => 'cash', 'period' => $periodMode, 'date' => $selectedDate, 'month' => $selectedMonth, 'type' => $tKey, 'q' => $searchQuery])) ?>"
             class="rk-seg-btn <?= $typeFilter === $tKey ? 'active' : '' ?>"><?= rkEsc($tLabel) ?></a>
        <?php endforeach; ?>
      </div>
    </div>

    <div style="display:flex;gap:8px;align-items:center;min-width:240px;">
      <input type="text" name="q" value="<?= rkEsc($searchQuery) ?>" placeholder="Cari keterangan atau pos..." class="rk-input" style="padding:7px 12px;font-size:12px;" />
      <button type="submit" class="rk-btn rk-btn-white">Cari</button>
    </div>
  </form>

  <!-- Main Ledger & Daily Recap -->
  <div class="rk-grid-12" style="align-items:start;">
    <section class="rk-card rk-col-8">
      <div class="rk-card-bar bar-multi-cash"></div>
      <div style="display:flex;justify-content:space-between;align-items:center;padding:16px 24px;border-bottom:1px solid #d1fae5;background:rgba(236,253,245,0.4);">
        <div>
          <h2 class="font-display" style="font-size:16px;font-weight:700;">Buku Kas — <?= rkEsc($periodTitle) ?></h2>
          <?php if (!$isAdmin): ?>
            <p style="font-size:11.5px;color:#64748b;margin-top:2px;">Mode Siswa: dapat menambah transaksi kas baru, data tersimpan tidak dapat dihapus.</p>
          <?php endif; ?>
        </div>
        <span class="tabular-nums" style="font-size:12px;font-weight:600;color:#065f46;"><?= count($filteredTransactions) ?> transaksi</span>
      </div>

      <?php if (count($filteredTransactions) === 0): ?>
        <div style="padding:48px 24px;text-align:center;">
          <p style="font-size:14px;font-weight:600;color:#1e293b;">Belum ada transaksi pada periode <?= rkEsc($periodTitle) ?></p>
          <p style="margin-top:4px;font-size:12.5px;color:#64748b;">Catat pemasukan iuran harian atau pengeluaran kebutuhan kelas untuk memperbarui rekap.</p>
          <button type="button" onclick="openModal('modal-add-cash')" class="rk-btn rk-btn-primary" style="margin-top:16px;">+ Catat Transaksi Pertama</button>
        </div>
      <?php else: ?>
        <div class="rk-table-wrap">
          <table class="rk-table">
            <thead>
              <tr>
                <th>Tanggal</th>
                <th>Pos &amp; Keterangan</th>
                <th style="text-align:right;">Masuk</th>
                <th style="text-align:right;">Keluar</th>
                <th style="text-align:right;">Saldo</th>
                <?php if ($isAdmin): ?><th style="text-align:right;">Aksi</th><?php endif; ?>
              </tr>
            </thead>
            <tbody>
              <?php foreach ($filteredTransactions as $tx): ?>
                <tr>
                  <td class="tabular-nums" style="font-size:12px;color:#475569;white-space:nowrap;"><?= rkEsc(rkFormatDateId((string) $tx['date'])) ?></td>
                  <td>
                    <p style="font-weight:600;color:#0f172a;"><?= rkEsc($tx['description']) ?></p>
                    <p style="font-size:12px;color:#64748b;"><?= rkEsc($tx['category']) ?> · Dicatat <?= rkEsc($tx['recordedBy']) ?></p>
                  </td>
                  <td class="font-mono tabular-nums" style="text-align:right;font-size:12.5px;font-weight:600;color:#047857;white-space:nowrap;">
                    <?= $tx['type'] === 'masuk' ? '+' . rkEsc(rkFormatRupiah($tx['amount'])) : '—' ?>
                  </td>
                  <td class="font-mono tabular-nums" style="text-align:right;font-size:12.5px;font-weight:600;color:#be123c;white-space:nowrap;">
                    <?= $tx['type'] === 'keluar' ? '-' . rkEsc(rkFormatRupiah($tx['amount'])) : '—' ?>
                  </td>
                  <td class="font-mono tabular-nums" style="text-align:right;font-size:12.5px;font-weight:700;color:#0f172a;white-space:nowrap;">
                    <?= rkEsc(rkFormatRupiah($tx['runningBalance'])) ?>
                  </td>
                  <?php if ($isAdmin): ?>
                    <td style="text-align:right;">
                      <form method="POST" action="index.php?<?= rkEsc(http_build_query(['section' => 'cash', 'period' => $periodMode, 'date' => $selectedDate, 'month' => $selectedMonth, 'type' => $typeFilter, 'q' => $searchQuery])) ?>" onsubmit="return confirm('Hapus transaksi ini? Data akan diarsipkan ke tabel hapus.');" style="display:inline;">
                        <?= rkCsrfInput() ?>
                        <input type="hidden" name="action" value="delete_cash" />
                        <input type="hidden" name="tx_id" value="<?= rkEsc($tx['id']) ?>" />
                        <button type="submit" class="rk-btn rk-btn-icon rk-btn-danger-ghost" title="Hapus transaksi">&times;</button>
                      </form>
                    </td>
                  <?php endif; ?>
                </tr>
              <?php endforeach; ?>
            </tbody>
          </table>
        </div>
      <?php endif; ?>
    </section>

    <section class="rk-card rk-col-4">
      <div class="rk-card-bar bar-indigo"></div>
      <div style="padding:16px 24px;border-bottom:1px solid #e0e7ff;background:rgba(238,242,255,0.45);">
        <h2 class="font-display" style="font-size:16px;font-weight:700;">Rekapan Harian</h2>
        <p style="font-size:12px;color:#64748b;margin-top:2px;">Klik tanggal untuk melihat detail mutasi harian</p>
      </div>
      <div class="rk-divider-list">
        <?php if (count($dailyRecaps) === 0): ?>
          <div style="padding:32px;text-align:center;font-size:12.5px;color:#64748b;">Tidak ada rekapan harian pada filter ini.</div>
        <?php else: ?>
          <?php foreach ($dailyRecaps as $day):
            $net = $day['masuk'] - $day['keluar'];
          ?>
            <a href="index.php?<?= rkEsc(http_build_query(['section' => 'cash', 'period' => 'harian', 'date' => $day['date'], 'month' => $selectedMonth, 'type' => $typeFilter])) ?>" class="rk-list-row">
              <div>
                <p class="tabular-nums" style="font-size:13.5px;font-weight:600;color:#0f172a;"><?= rkEsc(rkFormatDateId($day['date'])) ?></p>
                <p class="tabular-nums" style="font-size:12px;color:#64748b;">
                  <?= (int) $day['count'] ?> mutasi
                  <?php if ($day['masuk'] > 0): ?><span class="text-emerald"> · +<?= rkEsc(rkFormatRupiah($day['masuk'])) ?></span><?php endif; ?>
                  <?php if ($day['keluar'] > 0): ?><span class="text-rose"> · -<?= rkEsc(rkFormatRupiah($day['keluar'])) ?></span><?php endif; ?>
                </p>
              </div>
              <span class="font-mono tabular-nums <?= $net >= 0 ? 'text-emerald' : 'text-rose' ?>" style="font-size:12px;font-weight:700;">
                <?= ($net >= 0 ? '+' : '') . rkEsc(rkFormatRupiah($net)) ?>
              </span>
            </a>
          <?php endforeach; ?>
        <?php endif; ?>
      </div>
    </section>
  </div>
</div>

<!-- Modal: Add Cash Transaction -->
<div id="modal-add-cash" class="rk-modal-backdrop" onclick="if(event.target===this)closeModal('modal-add-cash')">
  <div class="rk-modal">
    <div class="rk-modal-head">
      <h3 class="font-display" style="font-size:17px;font-weight:700;">Catat Transaksi Kas Harian</h3>
      <button type="button" class="rk-close-btn" onclick="closeModal('modal-add-cash')">&times;</button>
    </div>
    <form method="POST" action="index.php?<?= rkEsc(http_build_query(['section' => 'cash', 'period' => $periodMode, 'date' => $selectedDate, 'month' => $selectedMonth])) ?>" class="rk-modal-body rk-stack-sm">
      <?= rkCsrfInput() ?>
      <input type="hidden" name="action" value="add_cash" />
      <input type="hidden" name="recorded_by" value="<?= rkEsc($treasurerName) ?>" />

      <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;">
        <div>
          <label class="rk-label" for="cash-type-select">Jenis Transaksi</label>
          <select id="cash-type-select" name="type" class="rk-select" onchange="onCashTypeChange(this.value)">
            <option value="masuk">Pemasukan</option>
            <option value="keluar">Pengeluaran</option>
          </select>
        </div>
        <div>
          <label class="rk-label" for="cash-date-input">Tanggal</label>
          <input id="cash-date-input" type="date" name="date" value="<?= rkEsc($periodMode === 'harian' ? $selectedDate : $latestDate) ?>" class="rk-input font-mono tabular-nums" required />
        </div>
      </div>

      <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;">
        <div>
          <label class="rk-label" for="cash-cat-select">Pos / Kategori</label>
          <select id="cash-cat-select" name="category" class="rk-select">
            <option value="Iuran Kas Bulanan">Iuran Kas Bulanan</option>
            <option value="Kas Harian" selected>Kas Harian</option>
            <option value="Sumbangan">Sumbangan</option>
            <option value="Lainnya">Lainnya</option>
          </select>
        </div>
        <div>
          <label class="rk-label" for="cash-amount-input">Nominal (Rp)</label>
          <input id="cash-amount-input" type="number" name="amount" min="500" step="500" placeholder="Contoh: 25000" class="rk-input font-mono tabular-nums" required />
        </div>
      </div>

      <div id="cash-student-wrap">
        <label class="rk-label" for="cash-student-select">Terkait Anggota Kelas (Opsional)</label>
        <select id="cash-student-select" name="student_id" class="rk-select" onchange="if(this.value && document.getElementById('cash-cat-select').value==='Kas Harian'){document.getElementById('cash-cat-select').value='Iuran Kas Bulanan';}">
          <option value="">— Umum / Kolektif Kelas —</option>
          <?php foreach ($students as $s): ?>
            <option value="<?= rkEsc($s['id']) ?>"><?= str_pad((string) $s['absenNo'], 2, '0', STR_PAD_LEFT) ?>. <?= rkEsc($s['name']) ?></option>
          <?php endforeach; ?>
        </select>
        <p style="margin-top:4px;font-size:11px;color:#64748b;">Jika memilih nama siswa, pemasukan otomatis terbaca di menu Tagihan pada minggu terkait.</p>
      </div>

      <div>
        <label class="rk-label" for="cash-desc-input">Keterangan Transaksi</label>
        <textarea id="cash-desc-input" name="description" rows="2" class="rk-textarea" placeholder="Contoh: Pembelian spidol &amp; tisu kelas, atau setoran kas piket hari Senin" required></textarea>
      </div>

      <div style="display:flex;justify-content:flex-end;gap:8px;padding-top:6px;">
        <button type="button" onclick="closeModal('modal-add-cash')" class="rk-btn rk-btn-white">Batal</button>
        <button type="submit" class="rk-btn rk-btn-primary">Simpan Transaksi</button>
      </div>
    </form>
  </div>
</div>

<script>
function onCashTypeChange(val) {
  var catSel = document.getElementById('cash-cat-select');
  var stWrap = document.getElementById('cash-student-wrap');
  var inOpts = ['Iuran Kas Bulanan', 'Kas Harian', 'Sumbangan', 'Lainnya'];
  var outOpts = ['Perlengkapan Kelas', 'Fotokopi & Modul', 'Kegiatan Kelas', 'Kebersihan', 'Lainnya'];
  var opts = (val === 'masuk') ? inOpts : outOpts;
  catSel.innerHTML = '';
  opts.forEach(function(o) {
    var opt = document.createElement('option');
    opt.value = o;
    opt.textContent = o;
    catSel.appendChild(opt);
  });
  stWrap.style.display = (val === 'masuk') ? 'block' : 'none';
}
</script>

<?php if ($isAdmin && $totalAllCashCount > 0): ?>
<!-- Modal: Confirm Delete All Cash Transactions -->
<div id="modal-delete-all-cash" class="rk-modal-backdrop" onclick="if(event.target===this)closeModal('modal-delete-all-cash')">
  <div class="rk-modal">
    <div class="rk-modal-head" style="background:rgba(255,241,242,0.7);border-bottom-color:#fecdd3;">
      <h3 class="font-display" style="font-size:17px;font-weight:700;color:#9f1239;">Hapus Semua Data Kas Kelas?</h3>
      <button type="button" class="rk-close-btn" onclick="closeModal('modal-delete-all-cash')">&times;</button>
    </div>
    <form method="POST" action="index.php?section=cash" class="rk-modal-body rk-stack-sm">
      <?= rkCsrfInput() ?>
      <input type="hidden" name="action" value="delete_all_cash" />

      <p style="font-size:13.5px;color:#334155;line-height:1.55;">
        Tindakan ini akan menghapus seluruh <strong class="tabular-nums"><?= $totalAllCashCount ?> transaksi kas</strong>
        (<?= $totalAllMasukCount ?> pemasukan dan <?= $totalAllKeluarCount ?> pengeluaran) dengan total saldo saat ini
        <strong class="font-mono tabular-nums"><?= rkEsc(rkFormatRupiah($totalBalance)) ?></strong>.
      </p>

      <div class="rk-alert rk-alert-warn" style="font-size:12px;">
        <span>
          Semua transaksi yang dihapus akan otomatis diarsipkan ke tabel <code>hapus_pemasukan</code> dan
          <code>hapus_pengeluaran</code>. Sebaiknya buat cadangan di menu Backup &amp; Restore sebelum menghapus seluruh data.
        </span>
      </div>

      <div style="display:flex;justify-content:flex-end;gap:8px;padding-top:6px;">
        <button type="button" onclick="closeModal('modal-delete-all-cash')" class="rk-btn rk-btn-white">Batal</button>
        <button type="submit" class="rk-btn rk-btn-danger">Ya, Hapus Semua Data Kas</button>
      </div>
    </form>
  </div>
</div>
<?php endif; ?>

