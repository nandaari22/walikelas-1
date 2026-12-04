<?php
declare(strict_types=1);
/** @var array $db */
/** @var array $studentMap */
/** @var string $proofRecordId */

$targetRec = null;
foreach ($db['attendanceRecords'] as $r) {
    if ((string) $r['id'] === $proofRecordId) {
        $targetRec = $r;
        break;
    }
}

if (!$targetRec) {
    echo '<div style="padding:24px;text-align:center;color:#e11d48;">Catatan absensi tidak ditemukan.</div>';
    return;
}

$student = $studentMap[(string) $targetRec['studentId']] ?? null;
$studentName = $student ? (string) $student['name'] : 'Siswa';
$proofUrl = rkResolveUrl($targetRec['proofUrl'] ?? '');
$proofMime = (string) ($targetRec['proofMimeType'] ?? '');
$isPdf = $proofMime === 'application/pdf' || str_ends_with(strtolower($proofUrl), '.pdf');
$statusLbl = ucfirst((string) $targetRec['status']);
?>
<div class="rk-stack-sm">
  <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;padding-bottom:12px;border-bottom:1px solid #e2e8f0;">
    <div>
      <p style="font-size:12px;font-weight:700;color:#4f46e5;"><?= rkEsc($statusLbl) ?> · <?= rkEsc(rkFormatDateId((string) $targetRec['date'])) ?></p>
      <h4 class="font-display" style="font-size:17px;font-weight:700;color:#0f172a;margin-top:2px;"><?= rkEsc($studentName) ?></h4>
      <?php if (!empty($targetRec['reason'])): ?>
        <p style="font-size:13px;color:#475569;margin-top:4px;"><?= rkEsc($targetRec['reason']) ?></p>
      <?php endif; ?>
    </div>
    <?php if ($proofUrl !== ''): ?>
      <a href="<?= rkEsc($proofUrl) ?>" target="_blank" class="rk-btn rk-btn-sm rk-btn-sky-soft">Buka di Tab Baru</a>
    <?php endif; ?>
  </div>

  <?php if ($proofUrl === ''): ?>
    <div style="padding:32px;text-align:center;color:#64748b;background:#f8fafc;border-radius:10px;">
      Tidak ada lampiran bukti surat pada catatan ini.
    </div>
  <?php elseif ($isPdf): ?>
    <iframe src="<?= rkEsc($proofUrl) ?>" style="width:100%;height:420px;border:1px solid #e2e8f0;border-radius:10px;" title="Bukti Surat PDF"></iframe>
  <?php else: ?>
    <div style="text-align:center;background:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;padding:12px;">
      <img src="<?= rkEsc($proofUrl) ?>" alt="Bukti Surat <?= rkEsc($studentName) ?>" style="max-width:100%;max-height:420px;border-radius:8px;object-fit:contain;" />
    </div>
  <?php endif; ?>

  <div style="display:flex;justify-content:flex-end;padding-top:8px;">
    <button type="button" onclick="closeModal('modal-proof-detail')" class="rk-btn rk-btn-primary">Tutup</button>
  </div>
</div>
