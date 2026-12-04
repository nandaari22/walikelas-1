<?php
declare(strict_types=1);
/** @var array $db */
/** @var string $studentId */

$settings = $db['settings'];
$students = $db['students'];
$cashTransactions = $db['cashTransactions'];
$attendanceRecords = $db['attendanceRecords'];

$targetStudent = null;
foreach ($students as $s) {
    if ((string) $s['id'] === $studentId) {
        $targetStudent = $s;
        break;
    }
}
if (!$targetStudent) {
    echo '<div style="padding:24px;text-align:center;color:#e11d48;">Siswa tidak ditemukan.</div>';
    return;
}

$sid = (string) $targetStudent['id'];
$stAtt = array_values(array_filter($attendanceRecords, static function (array $r) use ($sid): bool {
    return (string) $r['studentId'] === $sid;
}));
usort($stAtt, static function (array $a, array $b): int {
    return strcmp((string) $b['date'], (string) $a['date']);
});

$hadirCount = 0; $sakitCount = 0; $izinCount = 0; $alphaCount = 0;
foreach ($stAtt as $r) {
    switch ($r['status']) {
        case 'hadir': $hadirCount++; break;
        case 'sakit': $sakitCount++; break;
        case 'izin':  $izinCount++; break;
        case 'alpha': $alphaCount++; break;
    }
}
$totalAtt = count($stAtt);
$attRate = $totalAtt > 0 ? round(($hadirCount / $totalAtt) * 100, 1) : 100;

$stCash = array_values(array_filter($cashTransactions, static function (array $tx) use ($sid): bool {
    return (string) ($tx['studentId'] ?? '') === $sid;
}));
$totalPaidCash = 0;
foreach ($stCash as $tx) {
    if ($tx['type'] === 'masuk') {
        $totalPaidCash += (int) $tx['amount'];
    }
}
?>
<div class="rk-stack-sm">
  <div style="display:flex;align-items:center;gap:16px;padding-bottom:16px;border-bottom:1px solid #f1f5f9;">
    <?= rkRenderAvatar((string) $targetStudent['name'], $targetStudent['avatarUrl'] ?? null, 'lg') ?>
    <div>
      <span class="rk-badge rk-badge-emerald">No. Absen <?= str_pad((string) $targetStudent['absenNo'], 2, '0', STR_PAD_LEFT) ?></span>
      <h2 class="font-display" style="margin-top:4px;font-size:20px;font-weight:700;color:#0f172a;">
        <?= rkEsc($targetStudent['name']) ?>
      </h2>
      <p class="font-mono tabular-nums" style="font-size:12.5px;color:#64748b;">
        NIS: <?= rkEsc($targetStudent['nis']) ?> · <?= $targetStudent['gender'] === 'L' ? 'Laki-laki' : 'Perempuan' ?>
        <?php if (!empty($targetStudent['role'])): ?>
          · <strong style="color:#0f172a;"><?= rkEsc($targetStudent['role']) ?></strong>
        <?php endif; ?>
      </p>
    </div>
  </div>

  <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:12px;">
    <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;padding:12px;text-align:center;">
      <p style="font-size:11px;font-weight:700;color:#64748b;">Persentase Hadir</p>
      <p class="font-mono tabular-nums" style="margin-top:2px;font-size:16px;font-weight:700;color:#0284c7;"><?= $attRate ?>%</p>
      <p style="font-size:11px;color:#64748b;"><?= $hadirCount ?> / <?= $totalAtt ?> tercatat</p>
    </div>
    <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;padding:12px;text-align:center;">
      <p style="font-size:11px;font-weight:700;color:#64748b;">Ketidakhadiran</p>
      <p class="font-mono tabular-nums" style="margin-top:2px;font-size:16px;font-weight:700;color:#e11d48;"><?= $sakitCount + $izinCount + $alphaCount ?></p>
      <p style="font-size:11px;color:#64748b;">S: <?= $sakitCount ?> | I: <?= $izinCount ?> | A: <?= $alphaCount ?></p>
    </div>
    <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;padding:12px;text-align:center;">
      <p style="font-size:11px;font-weight:700;color:#64748b;">Total Setoran Kas</p>
      <p class="font-mono tabular-nums" style="margin-top:2px;font-size:15px;font-weight:700;color:#059669;"><?= rkEsc(rkFormatRupiah($totalPaidCash)) ?></p>
      <p style="font-size:11px;color:#64748b;"><?= count($stCash) ?> transaksi</p>
    </div>
  </div>

  <div style="margin-top:8px;">
    <h3 class="font-display" style="font-size:14px;font-weight:700;margin-bottom:8px;">Riwayat Ketidakhadiran Terbaru</h3>
    <?php if (count($stAtt) === 0): ?>
      <p style="font-size:13px;color:#64748b;padding:12px;text-align:center;background:#f8fafc;border-radius:8px;">Belum ada catatan ketidakhadiran.</p>
    <?php else: ?>
      <div style="max-height:180px;overflow-y:auto;border:1px solid #e2e8f0;border-radius:8px;">
        <table style="width:100%;border-collapse:collapse;font-size:12.5px;">
          <tbody>
            <?php foreach (array_slice($stAtt, 0, 10) as $r):
              if ($r['status'] === 'hadir') continue;
              $clr = $r['status'] === 'sakit' ? 'text-sky' : ($r['status'] === 'izin' ? 'text-amber' : 'text-rose');
            ?>
              <tr style="border-bottom:1px solid #f1f5f9;">
                <td style="padding:8px 12px;" class="font-mono tabular-nums"><?= rkEsc(rkFormatDateId((string) $r['date'])) ?></td>
                <td style="padding:8px 12px;font-weight:600;" class="<?= $clr ?>"><?= ucfirst((string) $r['status']) ?></td>
                <td style="padding:8px 12px;color:#64748b;"><?= rkEsc((string) ($r['reason'] ?? 'Tanpa alasan')) ?></td>
              </tr>
            <?php endforeach; ?>
          </tbody>
        </table>
      </div>
    <?php endif; ?>
  </div>

  <div style="margin-top:12px;padding-top:12px;border-top:1px solid #f1f5f9;display:flex;justify-content:flex-end;">
    <button type="button" onclick="closeModal('modal-student-detail')" class="rk-btn rk-btn-primary" style="padding:8px 16px;">Tutup</button>
  </div>
</div>
<?php
