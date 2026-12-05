<?php
declare(strict_types=1);
/** @var array $db */
/** @var array $authUser */

$settings = $db['settings'];
$students = $db['students'];

// Sort students by absenNo
usort($students, static function (array $a, array $b): int {
    return ((int) $a['absenNo']) <=> ((int) $b['absenNo']);
});
?>

<div class="rk-stack">
  <!-- Header & Action Buttons -->
  <section class="rk-card">
    <div class="rk-card-bar bar-violet"></div>
    <div style="padding:20px 24px;display:flex;flex-direction:column;gap:16px;">
      <div class="rk-page-title-wrap">
        <span class="rk-page-icon" style="background:linear-gradient(135deg,#8b5cf6,#9333ea);font-weight:700;">&#9787;</span>
        <div style="min-width:0;">
          <h1 class="rk-page-title">Data Kelas &amp; Data Siswa</h1>
          <p class="rk-page-sub">
            Kelola identitas kelas, foto profil wali kelas maupun siswa, serta direktori lengkap anggota kelas
          </p>
        </div>
      </div>

      <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px;border-top:1px solid #f1f5f9;padding-top:14px;">
        <div style="display:flex;flex-wrap:wrap;align-items:center;gap:8px;">
          <span class="rk-badge rk-badge-violet"><?= rkEsc($settings['className']) ?> · <?= count($students) ?> Siswa</span>
          <span style="font-size:12px;color:#64748b;">Wali Kelas: <?= rkEsc($settings['homeroomTeacher']) ?> · TA <?= rkEsc($settings['academicYear']) ?></span>
        </div>
        <div style="display:flex;flex-wrap:wrap;gap:8px;">
          <button type="button" onclick="openModal('modal-import-csv')" class="rk-btn rk-btn-white">Impor CSV / Excel</button>
          <button type="button" onclick="openModal('modal-add-student')" class="rk-btn rk-btn-violet">+ Tambah Siswa Baru</button>
        </div>
      </div>
    </div>
  </section>

  <!-- Students Table -->
  <section class="rk-card">
    <div style="padding:16px 24px;border-bottom:1px solid #f1f5f9;display:flex;justify-content:space-between;align-items:center;">
      <h2 class="font-display" style="font-size:16px;font-weight:700;">Direktori Siswa &amp; Peran Kelas</h2>
      <input type="text" id="student-search-input" onkeyup="filterStudentsTable()" placeholder="Cari nama atau NIS siswa..." class="rk-input" style="max-width:260px;font-size:12.5px;padding:6px 12px;" />
    </div>

    <div style="overflow-x:auto;">
      <table id="students-table" style="width:100%;border-collapse:collapse;font-size:13.5px;">
        <thead>
          <tr style="border-bottom:2px solid #e2e8f0;text-align:left;color:#475569;font-size:12px;">
            <th style="padding:12px 16px;width:60px;">No Absen</th>
            <th style="padding:12px 16px;">Nama Lengkap &amp; NIS</th>
            <th style="padding:12px 16px;width:100px;">L/P</th>
            <th style="padding:12px 16px;width:160px;">Jabatan / Peran</th>
            <th style="padding:12px 16px;width:180px;">Kontak WhatsApp</th>
            <th style="padding:12px 16px;width:160px;text-align:right;">Aksi</th>
          </tr>
        </thead>
        <tbody>
          <?php foreach ($students as $idx => $st):
            $sid = (string) $st['id'];
            $roleBadge = !empty($st['role']) ? '<span class="rk-badge rk-badge-amber" style="font-size:11px;">' . rkEsc($st['role']) . '</span>' : '<span style="color:#94a3b8;font-size:12px;">Anggota</span>';
          ?>
            <tr style="border-bottom:1px solid #f1f5f9;background:<?= $idx % 2 === 0 ? '#fff' : '#fafafa' ?>;" data-search="<?= strtolower(rkEsc($st['name'] . ' ' . $st['nis'] . ' ' . ($st['role'] ?? ''))) ?>">
              <td style="padding:12px 16px;" class="font-mono tabular-nums font-bold">
                <?= str_pad((string) $st['absenNo'], 2, '0', STR_PAD_LEFT) ?>
              </td>
              <td style="padding:12px 16px;">
                <div style="display:flex;align-items:center;gap:12px;">
                  <?= rkRenderAvatar((string) $st['name'], $st['avatarUrl'] ?? null, 'md') ?>
                  <div>
                    <button type="button" onclick="openStudentDetailModal('<?= rkEsc($sid) ?>')" style="border:none;background:none;padding:0;font-weight:600;font-size:14px;color:#0f172a;cursor:pointer;text-align:left;">
                      <?= rkEsc($st['name']) ?>
                    </button>
                    <p class="font-mono tabular-nums" style="font-size:12px;color:#64748b;">NIS: <?= rkEsc($st['nis']) ?></p>
                    <?php if (($authUser['role'] ?? '') === 'admin'): ?>
                      <p style="font-size:11px;font-weight:600;margin-top:2px;color:<?= !empty($st['hasPassword']) ? '#047857' : '#94a3b8' ?>;">
                        <?= !empty($st['hasPassword']) ? 'Akun Aktif' : 'Belum Aktivasi' ?>
                      </p>
                    <?php endif; ?>
                  </div>
                </div>
              </td>
              <td style="padding:12px 16px;font-weight:600;color:#334155;">
                <?= rkEsc($st['gender']) ?>
              </td>
              <td style="padding:12px 16px;">
                <?= $roleBadge ?>
              </td>
              <td style="padding:12px 16px;font-size:12.5px;" class="font-mono tabular-nums">
                <?php if (!empty($st['phone'])): ?>
                  <div>Siswa: <?= rkEsc($st['phone']) ?></div>
                <?php endif; ?>
                <?php if (!empty($st['parentPhone'])): ?>
                  <div style="color:#64748b;">Ortu: <?= rkEsc($st['parentPhone']) ?></div>
                <?php endif; ?>
                <?php if (empty($st['phone']) && empty($st['parentPhone'])): ?>
                  <span style="color:#94a3b8;font-size:12px;">Belum ada kontak</span>
                <?php endif; ?>
              </td>
              <td style="padding:12px 16px;text-align:right;">
                <div style="display:flex;justify-content:flex-end;gap:6px;">
                  <button type="button" onclick="openStudentDetailModal('<?= rkEsc($sid) ?>')" class="rk-btn rk-btn-sm rk-btn-white" style="color:#1d4ed8;">Detail</button>
                  <?php if (($authUser['role'] ?? '') === 'admin'): ?>
                    <button type="button" onclick="openEditStudentModal(<?= htmlspecialchars(json_encode($st, JSON_UNESCAPED_UNICODE), ENT_QUOTES, 'UTF-8') ?>)" class="rk-btn rk-btn-sm rk-btn-white">Edit</button>
                    <form method="POST" action="index.php?section=students" onsubmit="return confirm('Reset kata sandi akun siswa <?= rkEsc($st['name']) ?>?')" style="display:inline;">
                      <?= rkCsrfInput() ?>
                      <input type="hidden" name="action" value="reset_student_password" />
                      <input type="hidden" name="id" value="<?= rkEsc($sid) ?>" />
                      <button type="submit" class="rk-btn rk-btn-sm rk-btn-white" style="color:#b45309;">Reset</button>
                    </form>
                    <form method="POST" action="index.php?section=students" onsubmit="return confirm('Hapus siswa <?= rkEsc($st['name']) ?> beserta riwayat kas &amp; absensinya?')" style="display:inline;">
                      <?= rkCsrfInput() ?>
                      <input type="hidden" name="action" value="delete_student" />
                      <input type="hidden" name="id" value="<?= rkEsc($sid) ?>" />
                      <button type="submit" class="rk-btn rk-btn-sm rk-btn-danger">Hapus</button>
                    </form>
                  <?php endif; ?>
                </div>
              </td>
            </tr>
          <?php endforeach; ?>
        </tbody>
      </table>
    </div>
  </section>
</div>

<!-- Modal: Tambah Siswa Baru -->
<div id="modal-add-student" class="rk-modal-backdrop" onclick="if(event.target===this)closeModal('modal-add-student')">
  <div class="rk-modal">
    <div class="rk-modal-head">
      <div>
        <h3 class="font-display" style="font-size:16px;font-weight:700;">Tambah Siswa Baru</h3>
        <p style="font-size:12px;color:#64748b;margin-top:2px;">Masukkan data lengkap anggota kelas</p>
      </div>
      <button type="button" class="rk-close-btn" onclick="closeModal('modal-add-student')">&times;</button>
    </div>
    <form method="POST" action="index.php?section=students" class="rk-modal-body rk-stack-sm">
      <?= rkCsrfInput() ?>
      <input type="hidden" name="action" value="add_student" />
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;">
        <div>
          <label class="rk-label" for="add-absen">No. Absen</label>
          <input id="add-absen" type="number" name="absenNo" value="<?= count($students) + 1 ?>" class="rk-input font-mono tabular-nums" required min="1" />
        </div>
        <div>
          <label class="rk-label" for="add-nis">Nomor Induk Siswa (NIS)</label>
          <input id="add-nis" type="text" name="nis" placeholder="Contoh: 25261025" class="rk-input font-mono tabular-nums" required />
        </div>
      </div>
      <div>
        <label class="rk-label" for="add-name">Nama Lengkap Siswa</label>
        <input id="add-name" type="text" name="name" placeholder="Nama lengkap siswa..." class="rk-input" required />
      </div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;">
        <div>
          <label class="rk-label" for="add-gender">Jenis Kelamin</label>
          <select id="add-gender" name="gender" class="rk-select">
            <option value="L">Laki-laki (L)</option>
            <option value="P">Perempuan (P)</option>
          </select>
        </div>
        <div>
          <label class="rk-label" for="add-role">Jabatan / Peran (Opsional)</label>
          <input id="add-role" type="text" name="role" placeholder="Contoh: Ketua Kelas, Bendahara..." class="rk-input" />
        </div>
      </div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;">
        <div>
          <label class="rk-label" for="add-phone">WhatsApp Siswa</label>
          <input id="add-phone" type="text" name="phone" placeholder="08xxxxxxxxxx" class="rk-input font-mono tabular-nums" />
        </div>
        <div>
          <label class="rk-label" for="add-parent">WhatsApp Orang Tua</label>
          <input id="add-parent" type="text" name="parentPhone" placeholder="08xxxxxxxxxx" class="rk-input font-mono tabular-nums" />
        </div>
      </div>
      <div style="display:flex;justify-content:flex-end;gap:8px;padding-top:8px;">
        <button type="button" onclick="closeModal('modal-add-student')" class="rk-btn rk-btn-white">Batal</button>
        <button type="submit" class="rk-btn rk-btn-emerald">Simpan Siswa Baru</button>
      </div>
    </form>
  </div>
</div>

<!-- Modal: Impor CSV Siswa -->
<div id="modal-import-csv" class="rk-modal-backdrop" onclick="if(event.target===this)closeModal('modal-import-csv')">
  <div class="rk-modal">
    <div class="rk-modal-head">
      <div>
        <h3 class="font-display" style="font-size:16px;font-weight:700;">Impor Data Siswa dari CSV</h3>
        <p style="font-size:12px;color:#64748b;margin-top:2px;">Unggah file CSV dengan kolom: absen, nis, nama, jenis_kelamin, jabatan, wa</p>
      </div>
      <button type="button" class="rk-close-btn" onclick="closeModal('modal-import-csv')">&times;</button>
    </div>
    <form method="POST" action="index.php?section=students" enctype="multipart/form-data" class="rk-modal-body rk-stack-sm">
      <?= rkCsrfInput() ?>
      <input type="hidden" name="action" value="import_students_csv" />
      <div>
        <label class="rk-label" for="csv-file-input">Pilih Berkas CSV (.csv)</label>
        <input id="csv-file-input" type="file" name="csv_file" accept=".csv,text/csv" class="rk-input" required />
      </div>
      <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:12px;font-size:12px;color:#475569;">
        <strong>Format Kolom Header Contoh:</strong><br>
        <code>no_absen,nis,nama,jenis_kelamin,jabatan,wa</code>
      </div>
      <div style="display:flex;justify-content:flex-end;gap:8px;padding-top:8px;">
        <button type="button" onclick="closeModal('modal-import-csv')" class="rk-btn rk-btn-white">Batal</button>
        <button type="submit" class="rk-btn rk-btn-primary">Unggah &amp; Impor Siswa</button>
      </div>
    </form>
  </div>
</div>

<!-- Modal: Edit Siswa -->
<div id="modal-edit-student" class="rk-modal-backdrop" onclick="if(event.target===this)closeModal('modal-edit-student')">
  <div class="rk-modal">
    <div class="rk-modal-head">
      <div>
        <h3 class="font-display" style="font-size:16px;font-weight:700;">Ubah Data Siswa</h3>
        <p style="font-size:12px;color:#64748b;margin-top:2px;">Perbarui informasi siswa</p>
      </div>
      <button type="button" class="rk-close-btn" onclick="closeModal('modal-edit-student')">&times;</button>
    </div>
    <form method="POST" action="index.php?section=students" class="rk-modal-body rk-stack-sm">
      <?= rkCsrfInput() ?>
      <input type="hidden" name="action" value="update_student" />
      <input type="hidden" name="id" id="edit-student-id" />
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;">
        <div>
          <label class="rk-label" for="edit-absen">No. Absen</label>
          <input id="edit-absen" type="number" name="absenNo" class="rk-input font-mono tabular-nums" required min="1" />
        </div>
        <div>
          <label class="rk-label" for="edit-nis">Nomor Induk Siswa (NIS)</label>
          <input id="edit-nis" type="text" name="nis" class="rk-input font-mono tabular-nums" required />
        </div>
      </div>
      <div>
        <label class="rk-label" for="edit-name">Nama Lengkap Siswa</label>
        <input id="edit-name" type="text" name="name" class="rk-input" required />
      </div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;">
        <div>
          <label class="rk-label" for="edit-gender">Jenis Kelamin</label>
          <select id="edit-gender" name="gender" class="rk-select">
            <option value="L">Laki-laki (L)</option>
            <option value="P">Perempuan (P)</option>
          </select>
        </div>
        <div>
          <label class="rk-label" for="edit-role">Jabatan / Peran</label>
          <input id="edit-role" type="text" name="role" class="rk-input" />
        </div>
      </div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;">
        <div>
          <label class="rk-label" for="edit-phone">WhatsApp Siswa</label>
          <input id="edit-phone" type="text" name="phone" class="rk-input font-mono tabular-nums" />
        </div>
        <div>
          <label class="rk-label" for="edit-parent">WhatsApp Orang Tua</label>
          <input id="edit-parent" type="text" name="parentPhone" class="rk-input font-mono tabular-nums" />
        </div>
      </div>
      <div style="display:flex;justify-content:flex-end;gap:8px;padding-top:8px;">
        <button type="button" onclick="closeModal('modal-edit-student')" class="rk-btn rk-btn-white">Batal</button>
        <button type="submit" class="rk-btn rk-btn-primary">Simpan Perubahan</button>
      </div>
    </form>
  </div>
</div>

<script>
function filterStudentsTable() {
  var q = document.getElementById('student-search-input').value.toLowerCase();
  var rows = document.querySelectorAll('#students-table tbody tr');
  rows.forEach(function(r) {
    var txt = r.getAttribute('data-search') || '';
    if (txt.indexOf(q) !== -1) {
      r.style.display = '';
    } else {
      r.style.display = 'none';
    }
  });
}

function openEditStudentModal(st) {
  document.getElementById('edit-student-id').value = st.id;
  document.getElementById('edit-absen').value = st.absenNo;
  document.getElementById('edit-nis').value = st.nis;
  document.getElementById('edit-name').value = st.name;
  document.getElementById('edit-gender').value = st.gender;
  document.getElementById('edit-role').value = st.role || '';
  document.getElementById('edit-phone').value = st.phone || '';
  document.getElementById('edit-parent').value = st.parentPhone || '';
  openModal('modal-edit-student');
}
</script>
<?php
