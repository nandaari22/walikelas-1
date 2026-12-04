<?php
declare(strict_types=1);
/** @var array $authStatus */
/** @var string|null $loginError */
/** @var string $loginRole */
/** @var string $studentMode */
/** @var string $prefillNis */
/** @var string|null $matchedStudentName */
/** @var string|null $faviconUrl */

$isAdminFirstRun = empty($authStatus['adminConfigured']);
$basePath = rkGetBasePath();
$cssUrl = rkEsc(($basePath !== '' ? $basePath : '') . '/assets/ruangkelas.css');
$heroUrl = rkEsc(rkResolveUrl('/assets/images/class_banner_editorial_1795950776925.jpg'));
$schoolLogo = rkResolveUrl($authStatus['schoolLogoUrl'] ?? '');
$resolvedFavicon = rkResolveUrl($faviconUrl ?? '');
?>
<!doctype html>
<html lang="id">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title><?= rkEsc($authStatus['className'] . ' — ' . $authStatus['schoolName']) ?> | RuangKelas</title>
  <?php if ($resolvedFavicon !== ''): ?>
    <link rel="icon" href="<?= rkEsc($resolvedFavicon) ?>" />
  <?php endif; ?>
  <link rel="stylesheet" href="<?= $cssUrl ?>" />
</head>
<body>
<div class="rk-login-page">
  <div class="classroom-spectrum-bar" style="height:6px;width:100%;"></div>

  <main class="rk-login-main">
    <div class="rk-login-card">
      <!-- Left Classroom Showcase -->
      <section class="rk-login-left">
        <img src="<?= $heroUrl ?>" alt="Suasana kelas <?= rkEsc($authStatus['className']) ?>" class="rk-hero-img" onerror="this.style.display='none'" />
        <div class="rk-hero-overlay"></div>

        <div style="position:relative;z-index:2;">
          <div style="display:flex;align-items:center;gap:12px;">
            <?php if ($schoolLogo !== ''): ?>
              <img src="<?= rkEsc($schoolLogo) ?>" alt="Logo Sekolah" class="rk-brand-logo" style="width:40px;height:40px;" />
            <?php else: ?>
              <div class="rk-brand-mark" style="width:40px;height:40px;font-size:16px;">RK</div>
            <?php endif; ?>
            <div>
              <span class="font-display" style="font-size:20px;font-weight:700;color:#fff;">RuangKelas</span>
              <p style="font-size:12px;color:rgba(186,230,253,0.92);">
                <?= rkEsc($authStatus['className']) ?> · <?= rkEsc($authStatus['schoolName']) ?>
              </p>
            </div>
          </div>

          <h1 class="font-display" style="margin-top:32px;font-size:28px;font-weight:700;line-height:1.25;color:#fff;">
            Portal Administrasi Kas, Tagihan &amp; Kehadiran Kelas
          </h1>
          <p style="margin-top:12px;font-size:14px;line-height:1.6;color:rgba(224,242,254,0.9);">
            Masuk sesuai peran Anda untuk memantau keuangan kas, daftar tagihan mingguan, serta rekap ketidakhadiran siswa Tahun Ajaran <?= rkEsc($authStatus['academicYear']) ?>.
          </p>
        </div>

        <div style="position:relative;z-index:2;margin-top:32px;display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:12px;">
          <div style="border-radius:16px;border:1px solid rgba(125,211,252,0.25);background:rgba(255,255,255,0.1);padding:16px;">
            <p style="font-size:12px;font-weight:700;color:#fcd34d;">Akses Admin / Wali Kelas</p>
            <p style="margin-top:6px;font-size:12px;line-height:1.5;color:rgba(224,242,254,0.88);">
              Kontrol penuh menambah, mengubah, dan menghapus data kelas, kas, tagihan, serta absensi.
            </p>
          </div>
          <div style="border-radius:16px;border:1px solid rgba(110,231,183,0.25);background:rgba(255,255,255,0.1);padding:16px;">
            <p style="font-size:12px;font-weight:700;color:#6ee7b7;">Akses Akun Siswa</p>
            <p style="margin-top:6px;font-size:12px;line-height:1.5;color:rgba(224,242,254,0.88);">
              Melihat rekap dan menambahkan setoran kas, laporan izin/sakit, atau siswa baru tanpa hak hapus data.
            </p>
          </div>
        </div>
      </section>

      <!-- Right Login Form -->
      <section class="rk-login-right">
        <div style="max-width:420px;width:100%;margin:0 auto;">
          <p style="font-size:12px;font-weight:700;color:#4f46e5;">Masuk ke RuangKelas (PHP &amp; MySQL)</p>
          <h2 class="font-display" style="margin-top:4px;font-size:24px;font-weight:700;color:#0f172a;">
            Pilih Peran Pengguna
          </h2>
          <p style="margin-top:4px;font-size:12.5px;color:#64748b;">
            Silakan masuk sebagai Admin (Wali Kelas) atau Siswa menggunakan NIS Anda.
          </p>

          <!-- Role Switcher -->
          <div style="margin-top:20px;display:grid;grid-template-columns:1fr 1fr;gap:6px;border-radius:12px;border:1px solid #e2e8f0;background:#f1f5f9;padding:4px;">
            <button type="button" id="tab-role-admin" onclick="switchLoginRole('admin')"
              style="padding:10px 12px;border-radius:8px;border:none;font-size:12px;font-weight:600;cursor:pointer;<?= $loginRole === 'admin' ? 'background:linear-gradient(90deg,#4f46e5,#7c3aed);color:#fff;' : 'background:transparent;color:#475569;' ?>">
              Admin / Wali Kelas
            </button>
            <button type="button" id="tab-role-siswa" onclick="switchLoginRole('siswa')"
              style="padding:10px 12px;border-radius:8px;border:none;font-size:12px;font-weight:600;cursor:pointer;<?= $loginRole === 'siswa' ? 'background:linear-gradient(90deg,#10b981,#0d9488);color:#fff;' : 'background:transparent;color:#475569;' ?>">
              Akun Siswa
            </button>
          </div>

          <?php if (!empty($loginError)): ?>
            <div class="rk-alert rk-alert-error" style="margin-top:16px;">
              <span><?= rkEsc($loginError) ?></span>
            </div>
          <?php endif; ?>

          <!-- Admin Form -->
          <form method="POST" action="index.php" id="form-login-admin" style="margin-top:20px;display:<?= $loginRole === 'admin' ? 'flex' : 'none' ?>;flex-direction:column;gap:16px;">
            <?= rkCsrfInput() ?>
            <input type="hidden" name="action" value="<?= $isAdminFirstRun ? 'admin_setup' : 'login' ?>" />
            <input type="hidden" name="role" value="admin" />

            <?php if ($isAdminFirstRun): ?>
              <div class="rk-alert rk-alert-warn" style="display:block;">
                <p style="font-weight:700;">Pengaturan Pertama Kata Sandi Admin</p>
                <p style="margin-top:4px;font-size:12px;">Kata sandi admin belum dibuat. Tentukan kata sandi baru untuk mengamankan akses Wali Kelas.</p>
              </div>
            <?php endif; ?>

            <div>
              <label class="rk-label" for="admin-password"><?= $isAdminFirstRun ? 'Buat Kata Sandi Admin Baru' : 'Kata Sandi Admin' ?></label>
              <input id="admin-password" type="password" name="password" class="rk-input" placeholder="Masukkan kata sandi admin..." required autocomplete="<?= $isAdminFirstRun ? 'new-password' : 'current-password' ?>" />
              <?php if (!$isAdminFirstRun && empty($authStatus['envAdminActive'])): ?>
                <p style="margin-top:6px;font-size:11.5px;color:#64748b;">
                  Kata sandi awal bawaan: <span class="font-mono" style="font-weight:700;color:#334155;">Admin</span> (dapat diubah setelah masuk di menu profil).
                </p>
              <?php endif; ?>
            </div>

            <?php if ($isAdminFirstRun): ?>
              <div>
                <label class="rk-label" for="admin-confirm">Ulangi Kata Sandi Admin</label>
                <input id="admin-confirm" type="password" name="confirm_password" class="rk-input" placeholder="Ketik ulang kata sandi..." required autocomplete="new-password" />
              </div>
            <?php endif; ?>

            <button type="submit" class="rk-btn rk-btn-primary" style="width:100%;padding:12px 16px;font-size:14px;">
              <?= $isAdminFirstRun ? 'Simpan Sandi & Masuk Admin' : 'Masuk sebagai Admin' ?> &rarr;
            </button>
          </form>

          <!-- Siswa Form -->
          <form method="POST" action="index.php" id="form-login-siswa" style="margin-top:20px;display:<?= $loginRole === 'siswa' ? 'flex' : 'none' ?>;flex-direction:column;gap:16px;">
            <?= rkCsrfInput() ?>
            <input type="hidden" id="siswa-action-input" name="action" value="<?= $studentMode === 'activate' ? 'student_setup' : 'login' ?>" />
            <input type="hidden" name="role" value="siswa" />

            <div id="siswa-mode-banner" class="rk-alert rk-alert-success" style="display:<?= $studentMode === 'activate' ? 'flex' : 'none' ?>;">
              <span id="siswa-mode-label">
                <?= $matchedStudentName ? 'Aktivasi akun: ' . rkEsc($matchedStudentName) : 'Aktivasi akun siswa' ?>
              </span>
              <button type="button" id="siswa-toggle-mode" onclick="toggleStudentMode()" style="border:none;background:transparent;color:#047857;font-weight:700;text-decoration:underline;cursor:pointer;font-size:12px;">
                Kembali ke Login
              </button>
            </div>

            <div>
              <label class="rk-label" for="siswa-nis">Nomor Induk Siswa (NIS)</label>
              <input id="siswa-nis" type="text" name="nis" value="<?= rkEsc($prefillNis) ?>" class="rk-input font-mono tabular-nums" placeholder="Contoh: 25261001" required />
            </div>

            <div>
              <label class="rk-label" id="siswa-pass-label" for="siswa-password">
                <?= $studentMode === 'activate' ? 'Buat Kata Sandi Siswa' : 'Kata Sandi Siswa' ?>
              </label>
              <input id="siswa-password" type="password" name="password" class="rk-input" placeholder="<?= $studentMode === 'activate' ? 'Minimal 4 karakter...' : 'Masukkan kata sandi siswa...' ?>" required />
            </div>

            <div id="siswa-confirm-wrap" style="display:<?= $studentMode === 'activate' ? 'block' : 'none' ?>;">
              <label class="rk-label" for="siswa-confirm">Konfirmasi Kata Sandi Siswa</label>
              <input id="siswa-confirm" type="password" name="confirm_password" class="rk-input" placeholder="Ketik ulang kata sandi..." <?= $studentMode === 'activate' ? 'required' : '' ?> />
            </div>

            <button type="submit" id="siswa-submit-btn" class="rk-btn rk-btn-emerald" style="width:100%;padding:12px 16px;font-size:14px;">
              <?= $studentMode === 'activate' ? 'Aktifkan Akun & Masuk' : 'Masuk sebagai Siswa' ?> &rarr;
            </button>
          </form>
        </div>
      </section>
    </div>
  </main>
</div>

<script>
var currentStudentMode = <?= json_encode($studentMode) ?>;
function switchLoginRole(role) {
  var adminForm = document.getElementById('form-login-admin');
  var siswaForm = document.getElementById('form-login-siswa');
  var tabAdmin = document.getElementById('tab-role-admin');
  var tabSiswa = document.getElementById('tab-role-siswa');
  if (role === 'admin') {
    adminForm.style.display = 'flex';
    siswaForm.style.display = 'none';
    tabAdmin.style.background = 'linear-gradient(90deg,#4f46e5,#7c3aed)';
    tabAdmin.style.color = '#fff';
    tabSiswa.style.background = 'transparent';
    tabSiswa.style.color = '#475569';
  } else {
    adminForm.style.display = 'none';
    siswaForm.style.display = 'flex';
    tabSiswa.style.background = 'linear-gradient(90deg,#10b981,#0d9488)';
    tabSiswa.style.color = '#fff';
    tabAdmin.style.background = 'transparent';
    tabAdmin.style.color = '#475569';
  }
}
function toggleStudentMode() {
  currentStudentMode = (currentStudentMode === 'login') ? 'activate' : 'login';
  var isAct = currentStudentMode === 'activate';
  document.getElementById('siswa-action-input').value = isAct ? 'student_setup' : 'login';
  document.getElementById('siswa-mode-banner').style.display = isAct ? 'flex' : 'none';
  document.getElementById('siswa-mode-label').textContent = 'Aktivasi akun siswa';
  document.getElementById('siswa-pass-label').textContent = isAct ? 'Buat Kata Sandi Siswa' : 'Kata Sandi Siswa';
  document.getElementById('siswa-confirm-wrap').style.display = isAct ? 'block' : 'none';
  document.getElementById('siswa-confirm').required = isAct;
  document.getElementById('siswa-submit-btn').innerHTML = (isAct ? 'Aktifkan Akun &amp; Masuk' : 'Masuk sebagai Siswa') + ' &rarr;';
}
</script>
</body>
</html>
