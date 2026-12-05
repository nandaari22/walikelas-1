<?php
declare(strict_types=1);
/** @var array $db */
/** @var array $authUser */
/** @var bool $isAdmin */

$settings = $db['settings'];
$students = $db['students'];
$cashTransactions = $db['cashTransactions'];

usort($students, static function (array $a, array $b): int {
    return ((int) $a['absenNo']) <=> ((int) $b['absenNo']);
});

$latestMonth = date('Y-m');
$allMonths = [];
foreach ($cashTransactions as $tx) {
    $d = (string) ($tx['date'] ?? '');
    if (strlen($d) >= 7) {
        $allMonths[] = substr($d, 0, 7);
    }
}
foreach ($db['monthlyDues'] ?? [] as $due) {
    $m = (string) ($due['month'] ?? '');
    if (isValidMonthString($m)) {
        $allMonths[] = $m;
    }
}
if (count($allMonths) > 0) {
    rsort($allMonths);
    $latestMonth = $allMonths[0];
}

$selectedMonth = (string) ($_GET['month'] ?? $latestMonth);
if (!isValidMonthString($selectedMonth)) {
    $selectedMonth = $latestMonth;
}
$statusFilter = (string) ($_GET['status'] ?? 'semua');
if (!in_array($statusFilter, ['semua', 'lunas', 'belum_lunas'], true)) {
    $statusFilter = 'semua';
}
$searchQuery = trim((string) ($_GET['q'] ?? ''));

$monthWeeks = getMonthWeeksShared($selectedMonth);
$wc = count($monthWeeks) > 0 ? count($monthWeeks) : 4;
$weeklyNominal = max(1000, (int) round((int) $settings['monthlyDueAmount'] / $wc));

$allStudentRows = [];
$paidCount = 0; $unpaidCount = 0; $totalCollected = 0;
$unpaidRows = [];

foreach ($students as $st) {
    $sid = (string) $st['id'];
    $derived = deriveStudentMonthPaymentFromCash($sid, $selectedMonth, (int) $settings['monthlyDueAmount'], $cashTransactions);
    $isPaid = $derived['status'] === 'lunas';
    if ($isPaid) $paidCount++; else $unpaidCount++;
    $totalCollected += (int) $derived['paidAmount'];

    $row = [
        'student' => $st,
        'status' => $derived['status'],
        'paidWeeks' => $derived['paidWeeks'],
        'paidSet' => array_flip($derived['paidWeeks']),
        'paidAmount' => $derived['paidAmount'],
        'activeRemaining' => $derived['remainingAmount'],
        'paidAt' => $derived['paidAt'],
    ];
    if (!$isPaid) {
        $unpaidRows[] = $row;
    }
    $allStudentRows[] = $row;
}

$qLower = strtolower($searchQuery);
$filteredRows = array_values(array_filter($allStudentRows, static function (array $row) use ($statusFilter, $qLower): bool {
    if ($statusFilter !== 'semua' && $row['status'] !== $statusFilter) return false;
    if ($qLower !== '') {
        $name = strtolower((string) $row['student']['name']);
        $nis = strtolower((string) $row['student']['nis']);
        if (!str_contains($name, $qLower) && !str_contains($nis, $qLower)) {
            return false;
        }
    }
    return true;
}));

// Bulk reminder message template preview
$listLines = [];
foreach ($unpaidRows as $idx => $r) {
    $listLines[] = ($idx + 1) . '. ' . $r['student']['name'] . ' (' . count($r['paidWeeks']) . '/' . $wc . ' minggu) — Sisa ' . rkFormatRupiah($r['activeRemaining']);
}
$bulkReminderMessage = [
    'PENGINGAT TAGIHAN KAS BULAN ' . strtoupper(rkFormatMonthId($selectedMonth)),
    'Kelas ' . $settings['className'] . ' · ' . $settings['schoolName'],
    'Nominal: ' . rkFormatRupiah($settings['monthlyDueAmount']) . ' / bulan (' . $wc . ' minggu · Jatuh tempo tgl ' . $settings['dueDayOfMonth'] . ')',
    '',
    'Daftar anggota yang tercatat belum melunasi seluruh minggu:',
    ...$listLines,
    '',
    'Mohon segera melakukan pembayaran kepada Bendahara (' . $settings['treasurerName'] . '). Terima kasih.',
];
$bulkMsgText = implode("\n", $bulkReminderMessage);
?>

<div class="rk-stack">
  <section class="rk-card">
    <div class="rk-card-bar bar-amber"></div>
    <div style="padding:20px 24px;display:flex;flex-direction:column;gap:16px;">
      <div class="rk-page-title-wrap">
        <span class="rk-page-icon" style="background:linear-gradient(135deg,#f59e0b,#ea580c);font-weight:700;">&#9873;</span>
        <div style="min-width:0;">
          <h1 class="rk-page-title">Daftar Tagihan Kas Seluruh Siswa</h1>
          <p class="rk-page-sub tabular-nums">
            <?= rkEsc(rkFormatMonthId($selectedMonth)) ?> (<?= $wc ?> Minggu) ·
            <?= rkEsc(rkFormatRupiah((int) $settings['monthlyDueAmount'])) ?> / bulan (<?= rkEsc(rkFormatRupiah($weeklyNominal)) ?> / minggu) ·
            <span style="font-weight:600;color:#047857;"><?= $paidCount ?> Sudah Membayar</span> ·
            <span style="font-weight:600;color:#be123c;"><?= $unpaidCount ?> Belum Membayar</span>
          </p>
        </div>
      </div>

      <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;border-top:1px solid #f1f5f9;padding-top:14px;">
        <form method="GET" action="index.php" style="display:inline-flex;align-items:center;gap:6px;">
          <input type="hidden" name="section" value="dues" />
          <input type="hidden" name="status" value="<?= rkEsc($statusFilter) ?>" />
          <input type="hidden" name="q" value="<?= rkEsc($searchQuery) ?>" />
          <input type="month" name="month" value="<?= rkEsc($selectedMonth) ?>" onchange="this.form.submit()" class="rk-input font-mono tabular-nums" style="padding:7px 12px;font-size:12px;" />
        </form>
        <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;">
          <?php if ($isAdmin): ?>
            <button type="button" onclick="openModal('modal-dues-config')" class="rk-btn rk-btn-white">Atur Tagihan</button>
          <?php endif; ?>
          <button type="button" <?= $unpaidCount === 0 ? 'disabled' : '' ?> onclick="openModal('modal-reminder-preview')" class="rk-btn rk-btn-amber">
            Ingatkan Belum Membayar (<?= $unpaidCount ?>)
          </button>
        </div>
      </div>
    </div>
  </section>

  <!-- Tagihan Table Card -->
  <section class="rk-card">
    <div class="rk-card-bar bar-multi-warn"></div>
    <div class="rk-toolbar" style="border:none;border-bottom:1px solid #fef3c7;border-radius:0;background:rgba(255,251,235,0.35);">
      <div style="display:flex;flex-wrap:wrap;align-items:center;gap:12px;">
        <div class="rk-segmented">
          <?php foreach (['semua' => 'Semua Siswa (' . count($students) . ')', 'lunas' => 'Sudah Membayar (' . $paidCount . ')', 'belum_lunas' => 'Belum Membayar (' . $unpaidCount . ')'] as $sKey => $sLabel): ?>
            <a href="index.php?<?= rkEsc(http_build_query(['section' => 'dues', 'month' => $selectedMonth, 'status' => $sKey, 'q' => $searchQuery])) ?>"
               class="rk-seg-btn <?= $statusFilter === $sKey ? ($sKey === 'lunas' ? 'active-emerald' : ($sKey === 'belum_lunas' ? 'active-rose' : 'active-indigo')) : '' ?>">
              <?= rkEsc($sLabel) ?>
            </a>
          <?php endforeach; ?>
        </div>
        <span style="font-size:11.5px;color:#64748b;">Status minggu ditampilkan otomatis dari pemasukan Kas Kelas (hanya lihat)</span>
      </div>

      <form method="GET" action="index.php" style="display:flex;gap:6px;min-width:240px;">
        <input type="hidden" name="section" value="dues" />
        <input type="hidden" name="month" value="<?= rkEsc($selectedMonth) ?>" />
        <input type="hidden" name="status" value="<?= rkEsc($statusFilter) ?>" />
        <input type="text" name="q" value="<?= rkEsc($searchQuery) ?>" placeholder="Cari nama atau NIS siswa..." class="rk-input" style="padding:7px 12px;font-size:12px;" />
        <button type="submit" class="rk-btn rk-btn-white">Cari</button>
      </form>
    </div>

    <div class="rk-table-wrap">
      <table class="rk-table">
        <thead>
          <tr>
            <th style="width:48px;">No</th>
            <th style="min-width:210px;">Nama Siswa</th>
            <?php foreach ($monthWeeks as $idx => $wk):
              $wkColors = ['text-sky', 'text-indigo', 'text-violet', 'text-emerald', 'text-amber'];
              $cName = $wkColors[$idx % count($wkColors)];
            ?>
              <th style="text-align:center;white-space:nowrap;min-width:92px;">
                <span class="<?= $cName ?>" style="font-weight:700;"><?= rkEsc($wk['label']) ?></span>
                <span style="display:block;font-size:10px;font-weight:400;color:#64748b;"><?= rkEsc($wk['dateRange']) ?></span>
              </th>
            <?php endforeach; ?>
            <th style="min-width:175px;">Status <?= rkEsc(rkFormatShortMonthId($selectedMonth)) ?></th>
          </tr>
        </thead>
        <tbody>
          <?php if (count($filteredRows) === 0): ?>
            <tr>
              <td colspan="<?= count($monthWeeks) + 3 ?>" style="text-align:center;padding:36px;color:#64748b;">
                Tidak ada siswa yang sesuai dengan filter atau pencarian.
              </td>
            </tr>
          <?php else: ?>
            <?php foreach ($filteredRows as $row):
              $st = $row['student'];
              $isPaid = $row['status'] === 'lunas';
            ?>
              <tr style="<?= $isPaid ? '' : 'background:rgba(255,241,242,0.25);' ?>">
                <td class="font-mono tabular-nums" style="font-size:12px;color:#64748b;">
                  <?= str_pad((string) $st['absenNo'], 2, '0', STR_PAD_LEFT) ?>
                </td>
                <td>
                  <div style="display:flex;align-items:center;gap:12px;">
                    <?= rkRenderAvatar((string) $st['name'], $st['avatarUrl'] ?? null, 'sm') ?>
                    <div style="min-width:0;">
                      <button type="button" onclick="openStudentDetailModal('<?= rkEsc($st['id']) ?>')" style="border:none;background:none;padding:0;font-weight:600;color:#0f172a;cursor:pointer;text-align:left;" class="truncate">
                        <?= rkEsc($st['name']) ?>
                      </button>
                      <p class="tabular-nums" style="font-size:11px;color:#64748b;">
                        NIS <?= rkEsc($st['nis']) ?><?= !empty($st['role']) ? ' · ' . rkEsc($st['role']) : '' ?>
                      </p>
                    </div>
                  </div>
                </td>

                <?php foreach ($monthWeeks as $wk):
                  $weekPaid = isset($row['paidSet'][$wk['weekNumber']]);
                ?>
                  <td style="text-align:center;padding:8px;">
                    <span class="rk-week-badge <?= $weekPaid ? 'rk-week-paid' : 'rk-week-unpaid' ?>" title="<?= rkEsc($wk['label'] . ' (' . $wk['dateRange'] . '): ' . ($weekPaid ? 'Sudah Membayar' : 'Belum Membayar')) ?>">
                      <?= $weekPaid ? '✓ Sudah' : 'Belum' ?>
                    </span>
                  </td>
                <?php endforeach; ?>

                <td>
                  <?php if ($isPaid): ?>
                    <div style="font-size:12px;">
                      <span style="font-weight:700;color:#047857;">Sudah Membayar</span>
                      <span class="tabular-nums" style="display:block;font-size:11px;color:#64748b;">
                        <?= rkEsc(rkFormatRupiah($row['paidAmount'])) ?><?= !empty($row['paidAt']) ? ' · ' . rkEsc(rkFormatDateId((string) $row['paidAt'])) : '' ?>
                      </span>
                    </div>
                  <?php else: ?>
                    <div style="font-size:12px;">
                      <span style="font-weight:700;color:#be123c;">Belum Membayar</span>
                      <span class="tabular-nums" style="display:block;font-size:11px;color:#64748b;">
                        <?= count($row['paidWeeks']) ?> / <?= $wc ?> minggu · Sisa <?= rkEsc(rkFormatRupiah($row['activeRemaining'])) ?>
                      </span>
                    </div>
                  <?php endif; ?>
                </td>
              </tr>
            <?php endforeach; ?>
          <?php endif; ?>
        </tbody>
        <tfoot>
          <tr>
            <td colspan="2">Total Keseluruhan (<?= count($students) ?> Siswa)</td>
            <?php foreach ($monthWeeks as $wk):
              $paidInWeek = 0;
              foreach ($allStudentRows as $r) {
                if (isset($r['paidSet'][$wk['weekNumber']])) $paidInWeek++;
              }
            ?>
              <td style="text-align:center;" class="font-mono tabular-nums"><?= $paidInWeek ?>/<?= count($students) ?></td>
            <?php endforeach; ?>
            <td class="font-mono tabular-nums"><?= $paidCount ?>/<?= count($students) ?> Lunas · <?= rkEsc(rkFormatRupiah($totalCollected)) ?></td>
          </tr>
        </tfoot>
      </table>
    </div>
  </section>
</div>

<!-- Modal: Reminder Message Preview -->
<div id="modal-reminder-preview" class="rk-modal-backdrop" onclick="if(event.target===this)closeModal('modal-reminder-preview')">
  <div class="rk-modal rk-modal-lg">
    <div class="rk-modal-head">
      <h3 class="font-display" style="font-size:16px;font-weight:700;">Pengingat Massal (<?= $unpaidCount ?> Siswa Belum Membayar)</h3>
      <button type="button" class="rk-close-btn" onclick="closeModal('modal-reminder-preview')">&times;</button>
    </div>
    <div class="rk-modal-body rk-stack-sm">
      <p style="font-size:12.5px;color:#475569;">
        Salin pesan di bawah ini untuk dikirimkan melalui grup kelas atau WhatsApp pribadi:
      </p>
      <textarea readonly rows="10" class="rk-textarea font-mono" style="font-size:12px;background:#f8fafc;"><?= rkEsc($bulkMsgText) ?></textarea>
      <div style="display:flex;justify-content:flex-end;gap:8px;">
        <button type="button" onclick="closeModal('modal-reminder-preview')" class="rk-btn rk-btn-white">Tutup</button>
        <button type="button" onclick="copyTextValue(this, <?= rkEsc(json_encode($bulkMsgText)) ?>)" class="rk-btn rk-btn-primary">Salin Pesan</button>
      </div>
    </div>
  </div>
</div>

<?php if ($isAdmin): ?>
<!-- Modal: Dues Config Settings -->
<div id="modal-dues-config" class="rk-modal-backdrop" onclick="if(event.target===this)closeModal('modal-dues-config')">
  <div class="rk-modal">
    <div class="rk-modal-head">
      <h3 class="font-display" style="font-size:16px;font-weight:700;">Pengaturan Tagihan Bulanan &amp; Template</h3>
      <button type="button" class="rk-close-btn" onclick="closeModal('modal-dues-config')">&times;</button>
    </div>
    <form method="POST" action="index.php?section=dues&amp;month=<?= rkEsc($selectedMonth) ?>" class="rk-modal-body rk-stack-sm">
      <?= rkCsrfInput() ?>
      <input type="hidden" name="action" value="update_dues_settings" />

      <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;">
        <div>
          <label class="rk-label" for="cfg-amount">Nominal Kas Bulanan (Rp)</label>
          <input id="cfg-amount" type="number" name="monthly_due_amount" min="1000" step="1000" value="<?= (int) $settings['monthlyDueAmount'] ?>" class="rk-input font-mono tabular-nums" required />
        </div>
        <div>
          <label class="rk-label" for="cfg-dueday">Jatuh Tempo (1–28)</label>
          <input id="cfg-dueday" type="number" name="due_day_of_month" min="1" max="28" value="<?= (int) $settings['dueDayOfMonth'] ?>" class="rk-input font-mono tabular-nums" required />
        </div>
      </div>

      <div>
        <label class="rk-label" for="cfg-template">Template Pesan Pengingat Personal</label>
        <textarea id="cfg-template" name="reminder_template" rows="4" class="rk-textarea" style="font-size:12px;" required><?= rkEsc($settings['reminderTemplate']) ?></textarea>
        <p style="margin-top:4px;font-size:11px;color:#64748b;">Variabel tersedia: {nama}, {bulan}, {nominal}, {jatuh_tempo}</p>
      </div>

      <div style="display:flex;justify-content:flex-end;gap:8px;padding-top:6px;">
        <button type="button" onclick="closeModal('modal-dues-config')" class="rk-btn rk-btn-white">Batal</button>
        <button type="submit" class="rk-btn rk-btn-primary">Simpan Pengaturan</button>
      </div>
    </form>
  </div>
</div>
<?php endif; ?>
