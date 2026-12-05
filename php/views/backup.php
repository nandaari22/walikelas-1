<?php
declare(strict_types=1);
/** @var array $db */
/** @var array $authUser */
/** @var bool $isAdmin */

if (!$isAdmin) {
    echo '<div class="rk-alert rk-alert-error">Halaman Backup &amp; Restore hanya dapat diakses oleh Admin / Wali Kelas.</div>';
    return;
}

$settings = $db['settings'];
$studentsCount = count($db['students']);
$cashCount = count($db['cashTransactions']);
$duesCount = count($db['monthlyDues']);
$attCount = count($db['attendanceRecords']);
$snapshots = repoListServerSnapshots();

$formatBytesPhp = static function (int $bytes): string {
    if ($bytes <= 0) return '0 B';
    if ($bytes < 1024) return $bytes . ' B';
    if ($bytes < 1048576) return number_format($bytes / 1024, 1) . ' KB';
    return number_format($bytes / 1048576, 2) . ' MB';
};

$formatSnapshotTimePhp = static function (?string $iso): string {
    if ($iso === null || $iso === '') return '—';
    try {
        $dt = new DateTimeImmutable($iso);
        $tz = new DateTimeZone('Asia/Jakarta');
        $local = $dt->setTimezone($tz);
        $months = ['', 'Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
        $m = (int) $local->format('n');
        return $local->format('d') . ' ' . ($months[$m] ?? $local->format('M')) . ' ' . $local->format('Y, H:i');
    } catch (Throwable $e) {
        return $iso;
    }
};
?>

<div class="rk-stack">
  <!-- Header Card -->
  <section class="rk-card">
    <div class="rk-card-bar bar-indigo"></div>
    <div style="padding:24px;display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:16px;">
      <div>
        <p style="font-size:12px;color:#64748b;">
          <?= rkEsc($settings['className']) ?> · <?= rkEsc($settings['schoolName']) ?> · Tahun Ajaran <?= rkEsc($settings['academicYear']) ?>
        </p>
        <h1 class="font-display" style="margin-top:4px;font-size:22px;font-weight:700;color:#0f172a;">
          Backup &amp; Restore Data Aplikasi
        </h1>
        <p style="margin-top:4px;max-width:680px;font-size:13.5px;color:#475569;">
          Cadangkan seluruh data kelas, transaksi kas, tagihan bulanan, catatan absensi, akun siswa,
          dan lampiran sebelum melakukan perbaikan sistem agar data dapat dipulihkan kapan saja.
        </p>
      </div>
      <form method="POST" action="index.php?section=backup" style="flex-shrink:0;">
        <?= rkCsrfInput() ?>
        <input type="hidden" name="action" value="create_backup_snapshot" />
        <button type="submit" class="rk-btn rk-btn-indigo">Buat Snapshot Server</button>
      </form>
    </div>
  </section>

  <!-- Summary Strip -->
  <section class="rk-grid-4">
    <div class="rk-card">
      <div class="rk-card-bar bar-violet"></div>
      <div class="rk-kpi">
        <p class="rk-kpi-title">Data Siswa Aktif</p>
        <p class="rk-kpi-value tabular-nums"><?= $studentsCount ?></p>
        <p class="rk-kpi-sub">Termasuk akun &amp; profil</p>
      </div>
    </div>
    <div class="rk-card">
      <div class="rk-card-bar bar-emerald"></div>
      <div class="rk-kpi">
        <p class="rk-kpi-title">Transaksi Kas Kelas</p>
        <p class="rk-kpi-value tabular-nums"><?= $cashCount ?></p>
        <p class="rk-kpi-sub">Pemasukan &amp; pengeluaran</p>
      </div>
    </div>
    <div class="rk-card">
      <div class="rk-card-bar bar-amber"></div>
      <div class="rk-kpi">
        <p class="rk-kpi-title">Tagihan Bulanan</p>
        <p class="rk-kpi-value tabular-nums"><?= $duesCount ?></p>
        <p class="rk-kpi-sub">Status lunas &amp; mingguan</p>
      </div>
    </div>
    <div class="rk-card">
      <div class="rk-card-bar bar-rose"></div>
      <div class="rk-kpi">
        <p class="rk-kpi-title">Catatan Absensi</p>
        <p class="rk-kpi-value tabular-nums"><?= $attCount ?></p>
        <p class="rk-kpi-sub">Kehadiran &amp; bukti izin</p>
      </div>
    </div>
  </section>

  <!-- Two-Column Backup & Restore Panels -->
  <section class="rk-grid-12" style="align-items:stretch;">
    <!-- Left: Export / Backup -->
    <div class="rk-card rk-col-6" style="display:flex;flex-direction:column;justify-content:space-between;">
      <div>
        <div class="rk-card-bar bar-indigo"></div>
        <div style="padding:24px;">
          <h2 class="font-display" style="font-size:16px;font-weight:700;color:#0f172a;">
            Cadangkan Data ke Perangkat
          </h2>
          <p style="margin-top:2px;font-size:12.5px;color:#64748b;">
            Simpan salinan data lengkap agar aman jika sistem diperbarui atau terhapus
          </p>

          <div style="margin-top:18px;border-top:1px solid #f1f5f9;padding-top:14px;font-size:12.5px;color:#475569;">
            <p style="font-weight:600;color:#1e293b;margin-bottom:8px;">Isi paket backup lengkap (.json):</p>
            <ul style="padding-left:18px;margin:0;display:flex;flex-direction:column;gap:6px;">
              <li>Pengaturan kelas, nama wali kelas, bendahara, logo sekolah, dan ikon website</li>
              <li>Daftar seluruh siswa beserta status aktivasi akun dan kata sandi siswa</li>
              <li>Seluruh riwayat kas pemasukan/pengeluaran, tagihan bulanan, dan absensi</li>
              <li>File lampiran bukti izin/sakit dan foto yang tersimpan di server</li>
            </ul>
          </div>
        </div>
      </div>

      <div style="padding:16px 24px 24px;border-top:1px solid #f1f5f9;display:flex;flex-wrap:wrap;gap:10px;">
        <a href="index.php?page=download-backup-json" class="rk-btn rk-btn-indigo">
          Unduh Backup Lengkap (.json)
        </a>
        <a href="index.php?page=download-backup-sql" class="rk-btn rk-btn-white">
          Unduh Database SQL (.sql)
        </a>
      </div>
    </div>

    <!-- Right: Restore from File -->
    <div class="rk-card rk-col-6" style="display:flex;flex-direction:column;justify-content:space-between;">
      <form method="POST" action="index.php?section=backup" enctype="multipart/form-data" style="display:flex;flex-direction:column;justify-content:space-between;height:100%;">
        <?= rkCsrfInput() ?>
        <input type="hidden" name="action" value="restore_backup_file" />

        <div>
          <div class="rk-card-bar bar-emerald"></div>
          <div style="padding:24px;">
            <h2 class="font-display" style="font-size:16px;font-weight:700;color:#0f172a;">
              Pulihkan Data dari File Backup
            </h2>
            <p style="margin-top:2px;font-size:12.5px;color:#64748b;">
              Unggah file <code>.json</code> hasil backup untuk mengembalikan seluruh data
            </p>

            <div style="margin-top:16px;border-radius:12px;border:1px dashed #cbd5e1;background:#f8fafc;padding:16px;">
              <label class="rk-label" for="restore-backup-file">Pilih File Backup (.json, maks 20 MB)</label>
              <input
                id="restore-backup-file"
                type="file"
                name="backup_file"
                accept=".json,application/json"
                class="rk-input"
                style="padding:7px;font-size:12px;"
                required
                onchange="previewPhpBackupFile(this)"
              />
              <div id="php-backup-preview" style="display:none;margin-top:12px;padding-top:10px;border-top:1px solid #e2e8f0;font-size:12px;color:#334155;"></div>
              <p style="margin-top:8px;font-size:11.5px;color:#64748b;">
                Sebelum data diganti, sistem otomatis membuat snapshot cadangan di server sebagai pengaman.
              </p>
            </div>

            <div style="margin-top:14px;display:flex;flex-direction:column;gap:8px;font-size:12.5px;color:#334155;">
              <label style="display:flex;align-items:center;gap:8px;cursor:pointer;">
                <input type="checkbox" name="preserve_admin_password" value="1" checked />
                <span>Pertahankan kata sandi Admin yang sedang aktif saat ini</span>
              </label>
              <label style="display:flex;align-items:center;gap:8px;cursor:pointer;">
                <input type="checkbox" name="restore_uploads" value="1" checked />
                <span>Pulihkan file lampiran bukti izin/sakit dan foto</span>
              </label>
              <label style="display:flex;align-items:flex-start;gap:8px;cursor:pointer;color:#92400e;font-weight:600;padding-top:4px;">
                <input type="checkbox" name="confirm_restore" value="1" required style="margin-top:2px;" />
                <span>Saya mengerti data kelas saat ini akan diganti dengan isi file backup ini.</span>
              </label>
            </div>
          </div>
        </div>

        <div style="padding:16px 24px 24px;border-top:1px solid #f1f5f9;display:flex;justify-content:flex-end;">
          <button type="submit" class="rk-btn rk-btn-emerald">
            Pulihkan Data Sekarang
          </button>
        </div>
      </form>
    </div>
  </section>

  <!-- Server Snapshot History -->
  <section class="rk-card">
    <div class="rk-card-bar bar-sky"></div>
    <div style="padding:18px 24px;border-bottom:1px solid #e2e8f0;display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px;">
      <div>
        <h2 class="font-display" style="font-size:16px;font-weight:700;color:#0f172a;">
          Riwayat Snapshot Cadangan di Server
        </h2>
        <p style="margin-top:2px;font-size:12.5px;color:#64748b;">
          Menyimpan hingga 12 titik pemulihan otomatis maupun manual langsung di server
        </p>
      </div>
      <a href="index.php?section=backup" class="rk-btn rk-btn-white">Muat Ulang Daftar</a>
    </div>

    <?php if (count($snapshots) === 0): ?>
      <div style="padding:40px 24px;text-align:center;">
        <p style="font-size:14px;font-weight:600;color:#1e293b;">Belum ada snapshot cadangan di server</p>
        <p style="margin-top:4px;font-size:12.5px;color:#64748b;">
          Klik <strong>Buat Snapshot Server</strong> di kanan atas untuk menyimpan titik pemulihan pertama.
        </p>
      </div>
    <?php else: ?>
      <div class="rk-table-wrap">
        <table class="rk-table">
          <thead>
            <tr>
              <th>Waktu Dibuat</th>
              <th>Jenis</th>
              <th>Ringkasan Data</th>
              <th style="text-align:right;">Ukuran</th>
              <th style="text-align:right;">Aksi</th>
            </tr>
          </thead>
          <tbody>
            <?php foreach ($snapshots as $snap):
              $sId = (string) ($snap['id'] ?? '');
              $sReason = ($snap['reason'] ?? 'manual') === 'auto-pre-restore' ? 'Pra-Pemulihan' : 'Manual';
              $sSummary = is_array($snap['summary'] ?? null) ? $snap['summary'] : [];
              $sTimeLabel = $formatSnapshotTimePhp((string) ($snap['createdAt'] ?? ''));
              $sSizeLabel = $formatBytesPhp((int) ($snap['sizeBytes'] ?? 0));
            ?>
              <tr>
                <td>
                  <p class="tabular-nums" style="font-weight:600;color:#0f172a;"><?= rkEsc($sTimeLabel) ?></p>
                  <p class="font-mono" style="font-size:11px;color:#64748b;"><?= rkEsc($sId) ?></p>
                </td>
                <td>
                  <span class="rk-badge <?= ($snap['reason'] ?? 'manual') === 'auto-pre-restore' ? 'rk-badge-amber' : 'rk-badge-indigo' ?>">
                    <?= rkEsc($sReason) ?>
                  </span>
                </td>
                <td class="tabular-nums" style="font-size:12.5px;color:#475569;">
                  <?= (int) ($sSummary['students'] ?? 0) ?> siswa ·
                  <?= (int) ($sSummary['cashTransactions'] ?? 0) ?> kas ·
                  <?= (int) ($sSummary['monthlyDues'] ?? 0) ?> tagihan ·
                  <?= (int) ($sSummary['attendanceRecords'] ?? 0) ?> absensi ·
                  <?= (int) ($sSummary['uploads'] ?? 0) ?> lampiran
                </td>
                <td class="font-mono tabular-nums" style="text-align:right;font-size:12px;color:#475569;">
                  <?= rkEsc($sSizeLabel) ?>
                </td>
                <td style="text-align:right;white-space:nowrap;">
                  <div style="display:inline-flex;gap:6px;align-items:center;">
                    <a
                      href="index.php?page=download-backup-snapshot&amp;id=<?= rkEsc(urlencode($sId)) ?>"
                      class="rk-btn rk-btn-sm rk-btn-white"
                    >Unduh</a>
                    <button
                      type="button"
                      onclick="openRestoreSnapshotModal(<?= rkEsc(json_encode($sId)) ?>, <?= rkEsc(json_encode($sTimeLabel)) ?>)"
                      class="rk-btn rk-btn-sm rk-btn-emerald-soft"
                    >Pulihkan</button>
                    <button
                      type="button"
                      onclick="openDeleteSnapshotModal(<?= rkEsc(json_encode($sId)) ?>, <?= rkEsc(json_encode($sTimeLabel)) ?>)"
                      class="rk-btn rk-btn-sm rk-btn-danger-soft"
                    >Hapus</button>
                  </div>
                </td>
              </tr>
            <?php endforeach; ?>
          </tbody>
        </table>
      </div>
    <?php endif; ?>
  </section>
</div>

<!-- Modal: Confirm Snapshot Restore -->
<div id="modal-restore-snapshot" class="rk-modal-backdrop" onclick="if(event.target===this)closeModal('modal-restore-snapshot')">
  <div class="rk-modal">
    <div class="rk-modal-head">
      <h3 class="font-display" style="font-size:16px;font-weight:700;">Pulihkan Snapshot Server?</h3>
      <button type="button" class="rk-close-btn" onclick="closeModal('modal-restore-snapshot')">&times;</button>
    </div>
    <form method="POST" action="index.php?section=backup" class="rk-modal-body rk-stack-sm">
      <?= rkCsrfInput() ?>
      <input type="hidden" name="action" value="restore_backup_snapshot" />
      <input type="hidden" id="restore-snap-id" name="snapshot_id" value="" />

      <p style="font-size:13.5px;color:#334155;line-height:1.5;">
        Data aplikasi saat ini akan dipulihkan ke kondisi snapshot tanggal
        <strong id="restore-snap-label"></strong>. Snapshot otomatis sebelum pemulihan akan dibuat sebagai cadangan pengaman.
      </p>

      <div style="display:flex;flex-direction:column;gap:8px;font-size:12.5px;color:#334155;">
        <label style="display:flex;align-items:center;gap:8px;cursor:pointer;">
          <input type="checkbox" name="preserve_admin_password" value="1" checked />
          <span>Pertahankan kata sandi Admin saat ini</span>
        </label>
        <label style="display:flex;align-items:center;gap:8px;cursor:pointer;">
          <input type="checkbox" name="restore_uploads" value="1" checked />
          <span>Pulihkan file lampiran bukti izin/sakit dan foto</span>
        </label>
      </div>

      <div style="display:flex;justify-content:flex-end;gap:8px;padding-top:6px;">
        <button type="button" onclick="closeModal('modal-restore-snapshot')" class="rk-btn rk-btn-white">Batal</button>
        <button type="submit" class="rk-btn rk-btn-emerald">Ya, Pulihkan Snapshot</button>
      </div>
    </form>
  </div>
</div>

<!-- Modal: Confirm Snapshot Delete -->
<div id="modal-delete-snapshot" class="rk-modal-backdrop" onclick="if(event.target===this)closeModal('modal-delete-snapshot')">
  <div class="rk-modal">
    <div class="rk-modal-head">
      <h3 class="font-display" style="font-size:16px;font-weight:700;">Hapus Snapshot Cadangan?</h3>
      <button type="button" class="rk-close-btn" onclick="closeModal('modal-delete-snapshot')">&times;</button>
    </div>
    <form method="POST" action="index.php?section=backup" class="rk-modal-body rk-stack-sm">
      <?= rkCsrfInput() ?>
      <input type="hidden" name="action" value="delete_backup_snapshot" />
      <input type="hidden" id="delete-snap-id" name="snapshot_id" value="" />

      <p style="font-size:13.5px;color:#334155;line-height:1.5;">
        Snapshot cadangan tanggal <strong id="delete-snap-label"></strong> akan dihapus permanen dari server.
      </p>

      <div style="display:flex;justify-content:flex-end;gap:8px;padding-top:6px;">
        <button type="button" onclick="closeModal('modal-delete-snapshot')" class="rk-btn rk-btn-white">Batal</button>
        <button type="submit" class="rk-btn rk-btn-danger">Hapus Snapshot</button>
      </div>
    </form>
  </div>
</div>

<script>
function openRestoreSnapshotModal(id, label) {
  var idEl = document.getElementById('restore-snap-id');
  var lblEl = document.getElementById('restore-snap-label');
  if (idEl) idEl.value = id;
  if (lblEl) lblEl.textContent = label;
  openModal('modal-restore-snapshot');
}

function openDeleteSnapshotModal(id, label) {
  var idEl = document.getElementById('delete-snap-id');
  var lblEl = document.getElementById('delete-snap-label');
  if (idEl) idEl.value = id;
  if (lblEl) lblEl.textContent = label;
  openModal('modal-delete-snapshot');
}

function previewPhpBackupFile(input) {
  var box = document.getElementById('php-backup-preview');
  if (!box) return;
  var file = input.files && input.files[0];
  if (!file) {
    box.style.display = 'none';
    box.innerHTML = '';
    return;
  }
  if (file.size > 20 * 1024 * 1024) {
    box.style.display = 'block';
    box.innerHTML = '<span style="color:#be123c;font-weight:600;">Ukuran file melebihi batas 20 MB.</span>';
    return;
  }
  var reader = new FileReader();
  reader.onload = function() {
    try {
      var parsed = JSON.parse(String(reader.result || '{}'));
      var root = (parsed && parsed.data && typeof parsed.data === 'object') ? parsed.data : parsed;
      var s = root && root.settings ? root.settings : null;
      if (!s || !Array.isArray(root.students) || !Array.isArray(root.cashTransactions)) {
        box.style.display = 'block';
        box.innerHTML = '<span style="color:#be123c;font-weight:600;">Format file backup tidak lengkap.</span>';
        return;
      }
      var uploadsCount = Array.isArray(parsed.uploads) ? parsed.uploads.length : 0;
      box.style.display = 'block';
      box.textContent =
        (s.className || '-') + ' · ' + (s.schoolName || '-') + ' — ' +
        root.students.length + ' siswa, ' +
        root.cashTransactions.length + ' kas, ' +
        (Array.isArray(root.monthlyDues) ? root.monthlyDues.length : 0) + ' tagihan, ' +
        (Array.isArray(root.attendanceRecords) ? root.attendanceRecords.length : 0) + ' absensi, ' +
        uploadsCount + ' lampiran.';
    } catch (err) {
      box.style.display = 'block';
      box.innerHTML = '<span style="color:#be123c;font-weight:600;">File JSON tidak valid atau rusak.</span>';
    }
  };
  reader.readAsText(file);
}
</script>
