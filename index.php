<?php

declare(strict_types=1);

/**
 * Entry Point Utama RuangKelas — 100% Pure PHP & MySQL
 * Berjalan langsung di cPanel Hosting & XAMPP/Laragon htdocs tanpa Node.js atau TypeScript build.
 */

define('RUANGKELAS_API_LIBRARY_ONLY', true);

if (session_status() !== PHP_SESSION_ACTIVE) {
    @session_start();
}

require_once __DIR__ . DIRECTORY_SEPARATOR . 'config.php';
require_once __DIR__ . DIRECTORY_SEPARATOR . 'api' . DIRECTORY_SEPARATOR . 'index.php';
require_once __DIR__ . DIRECTORY_SEPARATOR . 'php' . DIRECTORY_SEPARATOR . 'helpers.php';

$dbError = null;
$pdo = null;
$dbReady = false;

$setupAction = (string) ($_POST['action'] ?? $_GET['action'] ?? '');

function rkConnectTargetMysql(): PDO
{
    try {
        return connectMysqlPdo(DB_NAME);
    } catch (PDOException $e) {
        $msg = strtolower($e->getMessage());
        if (str_contains($msg, '1049') || str_contains($msg, 'unknown database')) {
            $rootPdo = connectMysqlPdo(null);
            $safeDb = str_replace('`', '``', DB_NAME);
            $rootPdo->exec("CREATE DATABASE IF NOT EXISTS `{$safeDb}` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci");
            return connectMysqlPdo(DB_NAME);
        }
        throw $e;
    }
}

if ($setupAction === 'setup_mysql' && $_SERVER['REQUEST_METHOD'] === 'POST') {
    try {
        $pdo = rkConnectTargetMysql();
        ensureSchemaAndSeed($pdo, true);
        header('Location: index.php?connected=1');
        exit;
    } catch (Throwable $e) {
        $dbError = $e->getMessage();
    }
}

if (DB_DRIVER === 'json') {
    $pdo = null;
    $dbReady = true;
} else {
    try {
        $pdo = rkConnectTargetMysql();
        $stmt = $pdo->prepare(
            "SELECT COUNT(*) FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'class_settings'"
        );
        $stmt->execute([DB_NAME]);
        if ((int) $stmt->fetchColumn() === 0) {
            ensureSchemaAndSeed($pdo, true);
        } else {
            $rowCount = (int) $pdo->query('SELECT COUNT(*) FROM class_settings')->fetchColumn();
            if ($rowCount === 0) {
                ensureSchemaAndSeed($pdo, true);
            }
        }
        $dbReady = true;
    } catch (Throwable $e) {
        $dbReady = false;
        $dbError = $e->getMessage();
    }
}

if (!$dbReady) {
    http_response_code(503);
    header('Content-Type: text/html; charset=utf-8');
    $safeHost = rkEsc(defined('DB_HOST') ? DB_HOST : 'localhost');
    $safeUser = rkEsc(defined('DB_USER') ? DB_USER : 'root');
    $safeName = rkEsc(defined('DB_NAME') ? DB_NAME : 'ruangkelas');
    $safeErr = rkEsc($dbError ?? 'Koneksi MySQL ditolak atau database belum dibuat.');
    echo <<<HTML
<!doctype html>
<html lang="id">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>RuangKelas PHP — Konfigurasi Database MySQL Diperlukan</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; background: #f1f5f9; color: #0f172a; margin: 0; padding: 24px; display: flex; align-items: center; justify-content: center; min-height: 100vh; }
    .card { background: #fff; max-width: 620px; width: 100%; border: 1px solid #cbd5e1; border-radius: 16px; padding: 32px; box-shadow: 0 10px 25px -5px rgba(15,23,42,0.08); }
    h1 { font-size: 20px; font-weight: 700; margin: 0 0 12px; color: #1e293b; }
    p { font-size: 14px; line-height: 1.6; color: #475569; margin: 0 0 14px; }
    .badge { display: inline-block; background: #fee2e2; color: #991b1b; padding: 4px 10px; border-radius: 6px; font-size: 12px; font-weight: 600; margin-bottom: 16px; }
    .info-box { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 10px; padding: 16px; margin-bottom: 16px; font-size: 13px; font-family: monospace; color: #334155; }
    .steps { background: #eff6ff; border: 1px solid #bfdbfe; border-radius: 10px; padding: 16px 16px 16px 32px; margin-bottom: 20px; font-size: 13px; color: #1e40af; }
    .steps li { margin-bottom: 8px; line-height: 1.5; }
    .btn { display: inline-block; background: #4f46e5; color: #fff; font-weight: 600; font-size: 14px; padding: 12px 24px; border-radius: 10px; border: none; cursor: pointer; text-decoration: none; width: 100%; text-align: center; box-sizing: border-box; }
    .btn:hover { background: #4338ca; }
    .error-msg { background: #fff5f5; border: 1px solid #fed7d7; color: #c53030; padding: 12px; border-radius: 8px; font-size: 13px; margin-bottom: 16px; word-break: break-all; }
  </style>
</head>
<body>
  <div class="card">
    <span class="badge">Panduan Pembuatan Database MySQL</span>
    <h1>Database MySQL Belum Dibuat / Terhubung</h1>
    <p>Di <strong>cPanel Hosting</strong> maupun <strong>phpMyAdmin Lokal</strong>, buat database MySQL terlebih dahulu di panel hosting Anda dan pastikan kredensial di <code>database.php</code> (atau <code>.env</code>) sudah sesuai.</p>

    <div class="info-box">
      Target Database: <strong>{$safeName}</strong><br>
      User Database: <strong>{$safeUser}</strong><br>
      Host / Server: <strong>{$safeHost}</strong>
    </div>

    <div class="error-msg">
      <strong>Pesan Sistem:</strong> {$safeErr}
    </div>

    <ol class="steps">
      <li>Buka <strong>cPanel &gt; MySQL Databases</strong> (atau <strong>phpMyAdmin</strong> di localhost).</li>
      <li>Buat database baru bernama <code>{$safeName}</code> (di cPanel sesuaikan dengan prefix akun, mis. <code>username_ruangkelas</code>, lalu perbarui di <code>database.php</code>).</li>
      <li>Buat User MySQL dan berikan hak akses penuh (<strong>All Privileges</strong>) ke database tersebut.</li>
      <li>Setelah database siap, klik tombol di bawah untuk membuat seluruh tabel dan mengisi data awal secara instan.</li>
    </ol>

    <form method="POST" action="index.php">
      <input type="hidden" name="action" value="setup_mysql" />
      <button type="submit" class="btn">Buat Tabel &amp; Muat Data ke Database MySQL secara Instan</button>
    </form>
  </div>
</body>
</html>
HTML;
    exit;
}

// =========================================================================
// MUAT DATA & AUTENTIKASI SESI PHP
// =========================================================================

$authSettings = repoGetSettingsWithAuth($pdo);
$settings = $authSettings['settings'];

$loginError = null;
$loginRole = 'admin';
$studentMode = 'login';
$prefillNis = '';
$matchedStudentName = null;

// Pastikan sesi siswa masih valid
if (isset($_SESSION['rk_user']) && is_array($_SESSION['rk_user'])) {
    if (($_SESSION['rk_user']['role'] ?? '') === 'siswa' && !empty($_SESSION['rk_user']['studentId'])) {
        if (!repoVerifyStudentExists($pdo, (string) $_SESSION['rk_user']['studentId'])) {
            unset($_SESSION['rk_user']);
        }
    }
}

$authUser = (isset($_SESSION['rk_user']) && is_array($_SESSION['rk_user'])) ? $_SESSION['rk_user'] : null;

// =========================================================================
// PENANGANAN AKSI POST (LOGIN, LOGOUT, CRUD MYSQL/JSON)
// =========================================================================

if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    $postAction = (string) ($_POST['action'] ?? '');
    $redirectQuery = (string) ($_SERVER['QUERY_STRING'] ?? '');

    try {
        rkVerifyCsrf();

        if ($postAction === 'login') {
            $role = (string) ($_POST['role'] ?? 'admin');
            $password = (string) ($_POST['password'] ?? '');

            if ($role === 'admin') {
                $loginRole = 'admin';
                $storedHash = (string) ($authSettings['adminPasswordHash'] ?? '');
                $envPass = ADMIN_PASSCODE;

                if ($storedHash === '' && $envPass === '') {
                    $loginError = 'Kata sandi admin belum diatur. Silakan buat kata sandi baru.';
                } else {
                    $valid =
                        ($storedHash !== '' && verifyPasswordHash($password, $storedHash)) ||
                        ($envPass !== '' && hash_equals(hash('sha256', $password), hash('sha256', $envPass)));

                    if (!$valid) {
                        $loginError = 'Kata sandi admin salah.';
                    } else {
                        $user = [
                            'role' => 'admin',
                            'displayName' => (string) $settings['homeroomTeacher'],
                        ];
                        session_regenerate_id(true);
                        $_SESSION['rk_user'] = $user;
                        repoRecordAuthSession($pdo, 'login', $user);
                        rkSetFlash('success', 'Selamat datang kembali, ' . $user['displayName'] . '.');
                        rkRedirect();
                    }
                }
            } else {
                $loginRole = 'siswa';
                $nis = trim((string) ($_POST['nis'] ?? ''));
                $prefillNis = $nis;
                if ($nis === '') {
                    $loginError = 'NIS siswa wajib diisi.';
                } else {
                    $student = repoFindStudentByNis($pdo, $nis);
                    if (!$student) {
                        $loginError = 'NIS tidak terdaftar di daftar siswa kelas ini.';
                    } else {
                        $studentHash = (string) ($student['passwordHash'] ?? '');
                        if ($studentHash === '') {
                            $studentMode = 'activate';
                            $matchedStudentName = (string) $student['name'];
                            $loginError = 'Akun siswa ini belum diaktifkan. Buat kata sandi baru di bawah untuk masuk.';
                        } elseif (!verifyPasswordHash($password, $studentHash)) {
                            $loginError = 'Kata sandi siswa salah.';
                        } else {
                            $user = [
                                'role' => 'siswa',
                                'displayName' => (string) $student['name'],
                                'studentId' => (string) $student['id'],
                                'nis' => (string) $student['nis'],
                                'absenNo' => (int) $student['absenNo'],
                            ];
                            session_regenerate_id(true);
                            $_SESSION['rk_user'] = $user;
                            repoRecordAuthSession($pdo, 'login', $user);
                            rkSetFlash('success', 'Berhasil masuk sebagai ' . $user['displayName'] . '.');
                            rkRedirect();
                        }
                    }
                }
            }
        } elseif ($postAction === 'admin_setup') {
            $loginRole = 'admin';
            if (ADMIN_PASSCODE !== '' || !empty($authSettings['adminPasswordHash'])) {
                throw new RuntimeException('Kata sandi admin sudah dikonfigurasi.');
            }
            $password = (string) ($_POST['password'] ?? '');
            $confirm = (string) ($_POST['confirm_password'] ?? '');
            if (strlen($password) < 4 || strlen($password) > 128) {
                throw new RuntimeException('Kata sandi admin harus 4 hingga 128 karakter.');
            }
            if ($password !== $confirm) {
                throw new RuntimeException('Konfirmasi kata sandi admin tidak cocok.');
            }
            repoSetAdminPasswordHash($pdo, hashPasswordForStorage($password, $pdo));
            $user = [
                'role' => 'admin',
                'displayName' => (string) $settings['homeroomTeacher'],
            ];
            session_regenerate_id(true);
            $_SESSION['rk_user'] = $user;
            repoRecordAuthSession($pdo, 'admin-setup', $user);
            rkSetFlash('success', 'Kata sandi admin berhasil disimpan.');
            rkRedirect();
        } elseif ($postAction === 'student_setup') {
            $loginRole = 'siswa';
            $studentMode = 'activate';
            $nis = trim((string) ($_POST['nis'] ?? ''));
            $prefillNis = $nis;
            $password = (string) ($_POST['password'] ?? '');
            $confirm = (string) ($_POST['confirm_password'] ?? '');

            if ($nis === '') {
                throw new RuntimeException('NIS siswa wajib diisi.');
            }
            if (strlen($password) < 4 || strlen($password) > 128) {
                throw new RuntimeException('Kata sandi siswa harus 4 hingga 128 karakter.');
            }
            if ($password !== $confirm) {
                throw new RuntimeException('Konfirmasi kata sandi siswa tidak cocok.');
            }
            $student = repoFindStudentByNis($pdo, $nis);
            if (!$student) {
                throw new RuntimeException('NIS tidak terdaftar di kelas ini.');
            }
            if (!empty($student['passwordHash'])) {
                throw new RuntimeException('Akun siswa ini sudah aktif. Silakan masuk dengan kata sandi Anda.');
            }

            repoSetStudentPasswordHash($pdo, (string) $student['id'], hashPasswordForStorage($password, $pdo));
            $user = [
                'role' => 'siswa',
                'displayName' => (string) $student['name'],
                'studentId' => (string) $student['id'],
                'nis' => (string) $student['nis'],
                'absenNo' => (int) $student['absenNo'],
            ];
            session_regenerate_id(true);
            $_SESSION['rk_user'] = $user;
            repoRecordAuthSession($pdo, 'student-setup', $user);
            rkSetFlash('success', 'Akun siswa berhasil diaktifkan.');
            rkRedirect();
        } elseif ($postAction === 'logout') {
            unset($_SESSION['rk_user']);
            session_regenerate_id(true);
            rkSetFlash('success', 'Anda telah keluar dari portal RuangKelas.');
            rkRedirect();
        } else {
            // Semua aksi mutasi data membutuhkan sesi login aktif
            if (!$authUser) {
                throw new RuntimeException('Sesi login telah berakhir. Silakan masuk kembali.');
            }
            $isAdminPost = ($authUser['role'] ?? '') === 'admin';

            if ($postAction === 'add_cash') {
                $date = (string) ($_POST['date'] ?? date('Y-m-d'));
                $type = (string) ($_POST['type'] ?? 'masuk');
                $category = trim((string) ($_POST['category'] ?? 'Kas Harian'));
                $description = trim((string) ($_POST['description'] ?? ''));
                $amount = (int) round((float) ($_POST['amount'] ?? 0));
                $studentId = trim((string) ($_POST['student_id'] ?? ''));
                $recordedBy = trim((string) ($_POST['recorded_by'] ?? ''));

                if (!isValidDateString($date)) {
                    throw new RuntimeException('Format tanggal tidak valid.');
                }
                if ($type !== 'masuk' && $type !== 'keluar') {
                    throw new RuntimeException('Jenis transaksi tidak valid.');
                }
                if ($category === '' || $description === '' || $amount <= 0) {
                    throw new RuntimeException('Kategori, keterangan, dan nominal wajib diisi.');
                }

                $resolvedStudentId = ($type === 'masuk' && $studentId !== '') ? $studentId : null;
                $resolvedDueMonth = $resolvedStudentId !== null ? substr($date, 0, 7) : null;

                repoCreateCashTransaction($pdo, [
                    'id' => 'kas-' . substr(generateUuidV4(), 0, 8),
                    'date' => $date,
                    'type' => $type,
                    'category' => safeMbSubstr($category, 0, 60),
                    'description' => safeMbSubstr($description, 0, 240),
                    'amount' => $amount,
                    'studentId' => $resolvedStudentId,
                    'dueMonth' => $resolvedDueMonth,
                    'dueWeek' => null,
                    'recordedBy' => $recordedBy !== '' ? safeMbSubstr($recordedBy, 0, 80) : (string) $settings['treasurerName'],
                    'createdAt' => isoNow(),
                ]);
                rkSetFlash('success', 'Transaksi kas berhasil disimpan ke database.');
                $savedMonth = substr($date, 0, 7);
                $targetRedirect = str_contains($redirectQuery, 'period=harian')
                    ? ('section=cash&period=harian&date=' . urlencode($date))
                    : ('section=cash&period=bulanan&month=' . urlencode($savedMonth));
                rkRedirect($targetRedirect);
            } elseif ($postAction === 'delete_cash') {
                if (!$isAdminPost) {
                    throw new RuntimeException('Hanya Admin / Wali Kelas yang dapat menghapus transaksi kas.');
                }
                $txId = trim((string) ($_POST['tx_id'] ?? ''));
                if ($txId === '' || !repoDeleteCashTransaction($pdo, $txId)) {
                    throw new RuntimeException('Transaksi kas tidak ditemukan.');
                }
                rkSetFlash('success', 'Transaksi kas berhasil dihapus dan diarsipkan.');
                rkRedirect($redirectQuery !== '' ? $redirectQuery : 'section=cash');
            } elseif ($postAction === 'delete_all_cash') {
                if (!$isAdminPost) {
                    throw new RuntimeException('Hanya Admin / Wali Kelas yang dapat menghapus seluruh data kas.');
                }
                $delRes = repoDeleteAllCashTransactions($pdo);
                rkSetFlash(
                    'success',
                    'Berhasil menghapus ' . (int) $delRes['deletedCount'] . ' data kas (' .
                    (int) $delRes['deletedMasukCount'] . ' pemasukan & ' .
                    (int) $delRes['deletedKeluarCount'] . ' pengeluaran) dan mengarsipkannya ke riwayat hapus.'
                );
                rkRedirect('section=cash');
            } elseif ($postAction === 'update_dues_settings') {
                if (!$isAdminPost) {
                    throw new RuntimeException('Hanya Admin / Wali Kelas yang dapat mengubah pengaturan tagihan.');
                }
                $monthlyAmount = max(1000, (int) round((float) ($_POST['monthly_due_amount'] ?? $settings['monthlyDueAmount'])));
                $dueDay = min(28, max(1, (int) ($_POST['due_day_of_month'] ?? $settings['dueDayOfMonth'])));
                $template = trim((string) ($_POST['reminder_template'] ?? ''));
                if ($template === '') {
                    $template = (string) $settings['reminderTemplate'];
                }

                $nextSettings = $settings;
                $nextSettings['monthlyDueAmount'] = $monthlyAmount;
                $nextSettings['dueDayOfMonth'] = $dueDay;
                $nextSettings['reminderTemplate'] = safeMbSubstr($template, 0, 600);
                repoUpdateSettings($pdo, $nextSettings);

                rkSetFlash('success', 'Pengaturan tagihan bulanan berhasil diperbarui.');
                rkRedirect($redirectQuery !== '' ? $redirectQuery : 'section=dues');
            } elseif ($postAction === 'save_attendance') {
                $date = (string) ($_POST['date'] ?? date('Y-m-d'));
                if (!isValidDateString($date)) {
                    throw new RuntimeException('Format tanggal absensi tidak valid.');
                }

                // Mode 1: Catat Ketidakhadiran Baru (Single Student dari Form Laporan)
                if (isset($_POST['single_attendance']) || isset($_POST['student_id'])) {
                    $sidStr = trim((string) ($_POST['student_id'] ?? ''));
                    if ($sidStr === '') {
                        throw new RuntimeException('Pilih siswa terlebih dahulu.');
                    }
                    if (!repoVerifyStudentExists($pdo, $sidStr)) {
                        throw new RuntimeException('Data siswa tidak ditemukan.');
                    }
                    $status = (string) ($_POST['status'] ?? 'sakit');
                    if (!in_array($status, ['hadir', 'sakit', 'izin', 'alpha'], true)) {
                        $status = 'sakit';
                    }
                    $reason = trim((string) ($_POST['reason'] ?? ''));
                    $recId = "att-{$date}-{$sidStr}";
                    $existingRec = repoGetAttendanceById($pdo, $recId);

                    if ($existingRec !== null && !$isAdminPost) {
                        throw new RuntimeException('Catatan absensi pada tanggal tersebut sudah tersimpan. Akun siswa hanya dapat menambahkan data baru.');
                    }

                    $proofUrl = $existingRec['proofUrl'] ?? null;
                    $proofFileName = $existingRec['proofFileName'] ?? null;
                    $proofMimeType = $existingRec['proofMimeType'] ?? null;

                    if (isset($_FILES['proof_file']) && (int) ($_FILES['proof_file']['error'] ?? UPLOAD_ERR_NO_FILE) !== UPLOAD_ERR_NO_FILE) {
                        $uploaded = rkHandleUploadedFile($_FILES['proof_file'], array_keys(ALLOWED_MIME_EXTENSIONS), 5242880);
                        if ($uploaded !== null) {
                            $proofUrl = $uploaded['url'];
                            $proofFileName = $uploaded['fileName'];
                            $proofMimeType = $uploaded['mimeType'];
                        }
                    }

                    if (($status === 'sakit' || $status === 'izin') && empty($proofUrl)) {
                        throw new RuntimeException('Siswa dengan status Sakit atau Izin wajib melampirkan bukti upload surat keterangan atau foto.');
                    }

                    if ($status === 'hadir') {
                        $reason = '';
                        $proofUrl = null;
                        $proofFileName = null;
                        $proofMimeType = null;
                    }

                    repoUpsertAttendance($pdo, [
                        'id' => $recId,
                        'date' => $date,
                        'studentId' => $sidStr,
                        'status' => $status,
                        'reason' => $reason !== '' ? safeMbSubstr($reason, 0, 280) : null,
                        'proofUrl' => $proofUrl,
                        'proofFileName' => $proofFileName,
                        'proofMimeType' => $proofMimeType,
                        'recordedAt' => isoNow(),
                    ]);

                    $stFound = repoFindStudentById($pdo, $sidStr);
                    $sName = $stFound ? (string) $stFound['name'] : 'Siswa';
                    $statusLabel = $status === 'sakit' ? 'Sakit' : ($status === 'izin' ? 'Izin' : ($status === 'alpha' ? 'Alpha' : 'Hadir'));
                    rkSetFlash('success', "Laporan ketidakhadiran {$sName} ({$statusLabel}) tanggal " . rkFormatDateId($date) . " berhasil disimpan.");
                    rkRedirect('section=absences&tab=laporan&filter_date=' . urlencode($date));
                }

                // Mode 2: Presensi Massal Harian Seluruh Kelas
                $attInput = $_POST['att'] ?? [];
                if (!is_array($attInput)) {
                    throw new RuntimeException('Data presensi tidak valid.');
                }

                $savedCount = 0;
                $skippedCount = 0;
                foreach ($attInput as $sid => $info) {
                    $sidStr = trim((string) $sid);
                    if ($sidStr === '' || !is_array($info)) {
                        continue;
                    }
                    if (!repoVerifyStudentExists($pdo, $sidStr)) {
                        continue;
                    }
                    $status = (string) ($info['status'] ?? 'hadir');
                    if (!in_array($status, ['hadir', 'sakit', 'izin', 'alpha'], true)) {
                        $status = 'hadir';
                    }
                    $reason = trim((string) ($info['reason'] ?? ''));
                    $recId = "att-{$date}-{$sidStr}";
                    $existingRec = repoGetAttendanceById($pdo, $recId);

                    if ($existingRec !== null && !$isAdminPost) {
                        $skippedCount++;
                        continue;
                    }

                    $proofUrl = $existingRec['proofUrl'] ?? null;
                    $proofFileName = $existingRec['proofFileName'] ?? null;
                    $proofMimeType = $existingRec['proofMimeType'] ?? null;

                    $fileKey = 'proof_' . $sidStr;
                    if (isset($_FILES[$fileKey]) && (int) ($_FILES[$fileKey]['error'] ?? UPLOAD_ERR_NO_FILE) !== UPLOAD_ERR_NO_FILE) {
                        $uploaded = rkHandleUploadedFile($_FILES[$fileKey], array_keys(ALLOWED_MIME_EXTENSIONS), 5242880);
                        if ($uploaded !== null) {
                            $proofUrl = $uploaded['url'];
                            $proofFileName = $uploaded['fileName'];
                            $proofMimeType = $uploaded['mimeType'];
                        }
                    }

                    if ($status === 'hadir') {
                        $reason = '';
                        $proofUrl = null;
                        $proofFileName = null;
                        $proofMimeType = null;
                    }

                    repoUpsertAttendance($pdo, [
                        'id' => $recId,
                        'date' => $date,
                        'studentId' => $sidStr,
                        'status' => $status,
                        'reason' => $reason !== '' ? safeMbSubstr($reason, 0, 280) : null,
                        'proofUrl' => $proofUrl,
                        'proofFileName' => $proofFileName,
                        'proofMimeType' => $proofMimeType,
                        'recordedAt' => isoNow(),
                    ]);
                    $savedCount++;
                }

                $msg = "Presensi tanggal " . rkFormatDateId($date) . " berhasil disimpan ({$savedCount} siswa).";
                if ($skippedCount > 0) {
                    $msg .= " ({$skippedCount} data tersimpan sebelumnya tidak diubah pada mode Siswa.)";
                }
                rkSetFlash('success', $msg);
                rkRedirect('section=absences&tab=laporan&filter_date=' . urlencode($date));
            } elseif ($postAction === 'delete_attendance') {
                if (!$isAdminPost) {
                    throw new RuntimeException('Hanya Admin / Wali Kelas yang dapat menghapus catatan absensi.');
                }
                $attId = trim((string) ($_POST['id'] ?? ''));
                $dateParam = trim((string) ($_POST['date'] ?? date('Y-m-d')));
                if ($attId === '' || !repoDeleteAttendance($pdo, $attId)) {
                    throw new RuntimeException('Catatan absensi tidak ditemukan.');
                }
                rkSetFlash('success', 'Catatan absensi berhasil dihapus.');
                rkRedirect('section=absences&date=' . urlencode($dateParam));
            } elseif ($postAction === 'delete_all_attendance') {
                if (!$isAdminPost) {
                    throw new RuntimeException('Hanya Admin / Wali Kelas yang dapat menghapus seluruh data absensi.');
                }
                $delRes = repoDeleteAllAttendance($pdo);
                rkSetFlash(
                    'success',
                    'Berhasil menghapus seluruh ' . (int) $delRes['deletedCount'] . ' data absensi (' .
                    (int) $delRes['deletedAbsentCount'] . ' catatan tidak masuk).'
                );
                rkRedirect('section=absences&tab=laporan');
            } elseif ($postAction === 'add_student') {
                $name = trim((string) ($_POST['name'] ?? ''));
                $nis = trim((string) ($_POST['nis'] ?? ''));
                $gender = (string) ($_POST['gender'] ?? 'L');
                $absenNo = (int) ($_POST['absenNo'] ?? repoGetNextAbsenNo($pdo));
                $phone = trim((string) ($_POST['phone'] ?? ''));
                $parentPhone = trim((string) ($_POST['parentPhone'] ?? ''));
                $role = trim((string) ($_POST['role'] ?? ''));

                if (strlen($name) < 2) {
                    throw new RuntimeException('Nama siswa minimal 2 karakter.');
                }
                if ($gender !== 'L' && $gender !== 'P') {
                    throw new RuntimeException('Jenis kelamin harus L atau P.');
                }
                $resolvedAbsen = max(1, $absenNo);
                $resolvedNis = $nis !== '' ? $nis : ('25261' . str_pad((string) $resolvedAbsen, 3, '0', STR_PAD_LEFT));

                repoCreateStudent($pdo, [
                    'id' => 'std-' . substr(generateUuidV4(), 0, 6),
                    'absenNo' => $resolvedAbsen,
                    'nis' => safeMbSubstr($resolvedNis, 0, 20),
                    'name' => safeMbSubstr($name, 0, 80),
                    'gender' => $gender,
                    'phone' => safeMbSubstr($phone, 0, 24),
                    'parentPhone' => safeMbSubstr($parentPhone, 0, 24),
                    'role' => $role !== '' ? safeMbSubstr($role, 0, 40) : null,
                    'avatarUrl' => null,
                ]);
                rkSetFlash('success', "Siswa {$name} berhasil ditambahkan.");
                rkRedirect('section=students');
            } elseif ($postAction === 'update_student') {
                if (!$isAdminPost) {
                    throw new RuntimeException('Hanya Admin / Wali Kelas yang dapat mengubah data siswa.');
                }
                $id = trim((string) ($_POST['id'] ?? ''));
                $existing = repoFindStudentById($pdo, $id);
                if (!$existing) {
                    throw new RuntimeException('Siswa tidak ditemukan.');
                }
                $name = trim((string) ($_POST['name'] ?? ''));
                $nis = trim((string) ($_POST['nis'] ?? ''));
                $gender = (string) ($_POST['gender'] ?? $existing['gender']);
                $absenNo = (int) ($_POST['absenNo'] ?? $existing['absenNo']);
                $phone = trim((string) ($_POST['phone'] ?? ''));
                $parentPhone = trim((string) ($_POST['parentPhone'] ?? ''));
                $role = trim((string) ($_POST['role'] ?? ''));

                if (strlen($name) < 2) {
                    throw new RuntimeException('Nama siswa minimal 2 karakter.');
                }
                if ($gender !== 'L' && $gender !== 'P') {
                    throw new RuntimeException('Jenis kelamin harus L atau P.');
                }

                repoUpdateStudent($pdo, $id, [
                    'absenNo' => max(1, $absenNo),
                    'nis' => $nis !== '' ? safeMbSubstr($nis, 0, 20) : (string) $existing['nis'],
                    'name' => safeMbSubstr($name, 0, 80),
                    'gender' => $gender,
                    'phone' => safeMbSubstr($phone, 0, 24),
                    'parentPhone' => safeMbSubstr($parentPhone, 0, 24),
                    'role' => $role !== '' ? safeMbSubstr($role, 0, 40) : null,
                    'avatarUrl' => $existing['avatarUrl'] ?? null,
                ]);
                rkSetFlash('success', "Data siswa {$name} berhasil diperbarui.");
                rkRedirect('section=students');
            } elseif ($postAction === 'delete_student') {
                if (!$isAdminPost) {
                    throw new RuntimeException('Hanya Admin / Wali Kelas yang dapat menghapus data siswa.');
                }
                $id = trim((string) ($_POST['id'] ?? ''));
                if ($id === '' || !repoDeleteStudent($pdo, $id)) {
                    throw new RuntimeException('Siswa tidak ditemukan.');
                }
                rkSetFlash('success', 'Data siswa berhasil dihapus dan diarsipkan.');
                rkRedirect('section=students');
            } elseif ($postAction === 'reset_student_password') {
                if (!$isAdminPost) {
                    throw new RuntimeException('Hanya Admin / Wali Kelas yang dapat mereset sandi siswa.');
                }
                $id = trim((string) ($_POST['id'] ?? ''));
                if ($id === '' || !repoFindStudentById($pdo, $id)) {
                    throw new RuntimeException('Siswa tidak ditemukan.');
                }
                repoSetStudentPasswordHash($pdo, $id, null);
                rkSetFlash('success', 'Kata sandi siswa berhasil direset. Siswa dapat mengaktifkan kata sandi baru saat login.');
                rkRedirect('section=students');
            } elseif ($postAction === 'import_students_csv') {
                $uploaded = $_FILES['csv_file'] ?? null;
                if (!$uploaded || (int) ($uploaded['error'] ?? UPLOAD_ERR_NO_FILE) !== UPLOAD_ERR_OK) {
                    throw new RuntimeException('Berkas CSV tidak valid atau gagal diunggah.');
                }
                $parsedRows = rkParseStudentCsvFile((string) $uploaded['tmp_name']);
                $nextAbsen = repoGetNextAbsenNo($pdo);
                $added = 0;
                foreach ($parsedRows as $row) {
                    $absNo = (int) ($row['absenNo'] ?? 0) > 0 ? (int) $row['absenNo'] : $nextAbsen++;
                    $nis = trim((string) ($row['nis'] ?? ''));
                    if ($nis === '') {
                        $nis = '25261' . str_pad((string) $absNo, 3, '0', STR_PAD_LEFT);
                    }
                    repoCreateStudent($pdo, [
                        'id' => 'std-' . substr(generateUuidV4(), 0, 6),
                        'absenNo' => $absNo,
                        'nis' => safeMbSubstr($nis, 0, 20),
                        'name' => safeMbSubstr((string) $row['name'], 0, 80),
                        'gender' => (string) $row['gender'],
                        'phone' => safeMbSubstr((string) ($row['phone'] ?? ''), 0, 24),
                        'parentPhone' => safeMbSubstr((string) ($row['parentPhone'] ?? ''), 0, 24),
                        'role' => !empty($row['role']) ? safeMbSubstr((string) $row['role'], 0, 40) : null,
                        'avatarUrl' => null,
                    ]);
                    $added++;
                }
                rkSetFlash('success', "Berhasil mengimpor {$added} siswa baru dari CSV.");
                rkRedirect('section=students');
            } elseif ($postAction === 'update_profile_settings') {
                if (!$isAdminPost) {
                    throw new RuntimeException('Hanya Admin / Wali Kelas yang dapat memperbarui profil kelas.');
                }
                $nextSettings = $settings;
                $className = trim((string) ($_POST['class_name'] ?? ''));
                $schoolName = trim((string) ($_POST['school_name'] ?? ''));
                $academicYear = trim((string) ($_POST['academic_year'] ?? ''));
                $homeroomTeacher = trim((string) ($_POST['homeroom_teacher'] ?? ''));
                $treasurerName = trim((string) ($_POST['treasurer_name'] ?? ''));

                if ($className !== '') $nextSettings['className'] = safeMbSubstr($className, 0, 40);
                if ($schoolName !== '') $nextSettings['schoolName'] = safeMbSubstr($schoolName, 0, 80);
                if ($academicYear !== '') $nextSettings['academicYear'] = safeMbSubstr($academicYear, 0, 20);
                if ($homeroomTeacher !== '') $nextSettings['homeroomTeacher'] = safeMbSubstr($homeroomTeacher, 0, 80);
                if ($treasurerName !== '') $nextSettings['treasurerName'] = safeMbSubstr($treasurerName, 0, 80);

                $imgMimes = ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/svg+xml', 'image/x-icon', 'image/vnd.microsoft.icon'];
                if (isset($_FILES['homeroom_avatar_file']) && (int) ($_FILES['homeroom_avatar_file']['error'] ?? UPLOAD_ERR_NO_FILE) !== UPLOAD_ERR_NO_FILE) {
                    $up = rkHandleUploadedFile($_FILES['homeroom_avatar_file'], $imgMimes, 5242880);
                    if ($up !== null) {
                        $nextSettings['homeroomAvatarUrl'] = $up['url'];
                    }
                }
                if (isset($_FILES['school_logo_file']) && (int) ($_FILES['school_logo_file']['error'] ?? UPLOAD_ERR_NO_FILE) !== UPLOAD_ERR_NO_FILE) {
                    $up = rkHandleUploadedFile($_FILES['school_logo_file'], $imgMimes, 5242880);
                    if ($up !== null) {
                        $nextSettings['schoolLogoUrl'] = $up['url'];
                    }
                }
                if (isset($_FILES['website_icon_file']) && (int) ($_FILES['website_icon_file']['error'] ?? UPLOAD_ERR_NO_FILE) !== UPLOAD_ERR_NO_FILE) {
                    $up = rkHandleUploadedFile($_FILES['website_icon_file'], $imgMimes, 5242880);
                    if ($up !== null) {
                        $nextSettings['websiteIconUrl'] = $up['url'];
                    }
                }

                $savedSettings = repoUpdateSettings($pdo, $nextSettings);
                $_SESSION['rk_user']['displayName'] = (string) $savedSettings['homeroomTeacher'];
                rkSetFlash('success', 'Profil & identitas kelas berhasil disimpan.');
                rkRedirect($redirectQuery !== '' ? $redirectQuery : 'section=dashboard');
            } elseif ($postAction === 'change_admin_password') {
                if (!$isAdminPost) {
                    throw new RuntimeException('Hanya Admin / Wali Kelas yang dapat mengubah kata sandi admin.');
                }
                $currentPassword = (string) ($_POST['current_password'] ?? '');
                $newPassword = (string) ($_POST['new_password'] ?? '');
                $confirmPassword = (string) ($_POST['confirm_password'] ?? '');

                if (strlen($newPassword) < 4 || strlen($newPassword) > 128) {
                    throw new RuntimeException('Kata sandi baru harus terdiri dari 4 hingga 128 karakter.');
                }
                if ($newPassword !== $confirmPassword) {
                    throw new RuntimeException('Konfirmasi kata sandi baru tidak cocok.');
                }

                $storedHash = (string) ($authSettings['adminPasswordHash'] ?? '');
                $envPass = ADMIN_PASSCODE;
                $validCurrent =
                    ($storedHash !== '' && verifyPasswordHash($currentPassword, $storedHash)) ||
                    ($envPass !== '' && hash_equals(hash('sha256', $currentPassword), hash('sha256', $envPass)));

                if (!$validCurrent) {
                    throw new RuntimeException('Kata sandi admin saat ini salah.');
                }

                repoSetAdminPasswordHash($pdo, hashPasswordForStorage($newPassword, $pdo));
                rkSetFlash('success', 'Kata sandi admin berhasil diperbarui.');
                rkRedirect($redirectQuery !== '' ? $redirectQuery : 'section=dashboard');
            } elseif ($postAction === 'admin_activate_student') {
                if (!$isAdminPost) {
                    throw new RuntimeException('Hanya Admin / Wali Kelas yang dapat mengaktifkan akun siswa.');
                }
                $studentId = trim((string) ($_POST['student_id'] ?? ''));
                $newPassword = (string) ($_POST['password'] ?? '');
                $confirmPassword = (string) ($_POST['confirm_password'] ?? '');
                if ($studentId === '') {
                    throw new RuntimeException('Pilih nama siswa terlebih dahulu.');
                }
                $student = repoFindStudentById($pdo, $studentId);
                if (!$student) {
                    throw new RuntimeException('Siswa tidak ditemukan.');
                }
                if (strlen($newPassword) < 4 || strlen($newPassword) > 128) {
                    throw new RuntimeException('Kata sandi siswa harus terdiri dari 4 hingga 128 karakter.');
                }
                if ($newPassword !== $confirmPassword) {
                    throw new RuntimeException('Konfirmasi kata sandi siswa tidak cocok.');
                }
                repoSetStudentPasswordHash($pdo, $studentId, hashPasswordForStorage($newPassword, $pdo));
                rkSetFlash('success', 'Akun siswa ' . $student['name'] . ' berhasil diaktifkan dan siap digunakan untuk login.');
                rkRedirect($redirectQuery !== '' ? $redirectQuery : 'section=students');
            } elseif ($postAction === 'create_backup_snapshot') {
                if (!$isAdminPost) {
                    throw new RuntimeException('Hanya Admin / Wali Kelas yang dapat membuat snapshot cadangan.');
                }
                repoSaveServerSnapshot($pdo, 'manual');
                rkSetFlash('success', 'Snapshot cadangan data berhasil disimpan di server.');
                rkRedirect('section=backup');
            } elseif ($postAction === 'restore_backup_file') {
                if (!$isAdminPost) {
                    throw new RuntimeException('Hanya Admin / Wali Kelas yang dapat memulihkan data backup.');
                }
                if (($_POST['confirm_restore'] ?? '') !== '1') {
                    throw new RuntimeException('Centang konfirmasi pemulihan data terlebih dahulu.');
                }
                $uploaded = $_FILES['backup_file'] ?? null;
                if (!$uploaded || (int) ($uploaded['error'] ?? UPLOAD_ERR_NO_FILE) !== UPLOAD_ERR_OK) {
                    throw new RuntimeException('File backup (.json) tidak valid atau gagal diunggah.');
                }
                $fileSize = (int) ($uploaded['size'] ?? 0);
                if ($fileSize <= 0 || $fileSize > 20 * 1024 * 1024) {
                    throw new RuntimeException('Ukuran file backup maksimal 20 MB.');
                }
                $rawText = @file_get_contents((string) $uploaded['tmp_name']);
                $decoded = is_string($rawText) ? json_decode($rawText, true) : null;
                if (!is_array($decoded)) {
                    throw new RuntimeException('File backup bukan JSON yang valid.');
                }
                $normalized = repoValidateAndNormalizeBackup($decoded);
                $preserveAdmin = ($_POST['preserve_admin_password'] ?? '') === '1';
                $restoreUploads = ($_POST['restore_uploads'] ?? '') === '1';

                try {
                    repoSaveServerSnapshot($pdo, 'auto-pre-restore');
                } catch (Throwable $ignored) {
                }

                repoRestoreFullDatabase($pdo, $normalized, $preserveAdmin, $restoreUploads);
                $sum = $normalized['summary'];
                rkSetFlash(
                    'success',
                    "Data aplikasi berhasil dipulihkan ({$sum['students']} siswa, {$sum['cashTransactions']} kas, {$sum['monthlyDues']} tagihan, {$sum['attendanceRecords']} absensi)."
                );
                rkRedirect('section=backup');
            } elseif ($postAction === 'restore_backup_snapshot') {
                if (!$isAdminPost) {
                    throw new RuntimeException('Hanya Admin / Wali Kelas yang dapat memulihkan snapshot.');
                }
                $snapId = trim((string) ($_POST['snapshot_id'] ?? ''));
                $payload = repoReadServerSnapshotById($snapId);
                if ($payload === null) {
                    throw new RuntimeException('Cadangan snapshot tidak ditemukan.');
                }
                $normalized = repoValidateAndNormalizeBackup($payload);
                $preserveAdmin = ($_POST['preserve_admin_password'] ?? '') === '1';
                $restoreUploads = ($_POST['restore_uploads'] ?? '') === '1';

                try {
                    repoSaveServerSnapshot($pdo, 'auto-pre-restore');
                } catch (Throwable $ignored) {
                }

                repoRestoreFullDatabase($pdo, $normalized, $preserveAdmin, $restoreUploads);
                $sum = $normalized['summary'];
                rkSetFlash(
                    'success',
                    "Data berhasil dipulihkan ke snapshot server ({$sum['students']} siswa, {$sum['cashTransactions']} kas, {$sum['monthlyDues']} tagihan, {$sum['attendanceRecords']} absensi)."
                );
                rkRedirect('section=backup');
            } elseif ($postAction === 'delete_backup_snapshot') {
                if (!$isAdminPost) {
                    throw new RuntimeException('Hanya Admin / Wali Kelas yang dapat menghapus snapshot cadangan.');
                }
                $snapId = trim((string) ($_POST['snapshot_id'] ?? ''));
                if (!repoDeleteServerSnapshot($snapId)) {
                    throw new RuntimeException('Cadangan snapshot tidak ditemukan.');
                }
                rkSetFlash('success', 'Snapshot cadangan berhasil dihapus dari server.');
                rkRedirect('section=backup');
            }
        }
    } catch (Throwable $e) {
        if (in_array($postAction, ['login', 'admin_setup', 'student_setup'], true)) {
            $loginError = $e->getMessage();
        } else {
            rkSetFlash('error', $e->getMessage());
            rkRedirect($redirectQuery);
        }
    }
}

// =========================================================================
// HALAMAN LOGIN JIKA BELUM TERAUTENTIKASI
// =========================================================================

if (!$authUser) {
    $hasSavedHash = !empty($authSettings['adminPasswordHash']);
    $envAdminActive = !$hasSavedHash && ADMIN_PASSCODE !== '';
    $authStatus = [
        'adminConfigured' => $hasSavedHash || $envAdminActive,
        'envAdminActive' => $envAdminActive,
        'className' => (string) $settings['className'],
        'schoolName' => (string) $settings['schoolName'],
        'academicYear' => (string) $settings['academicYear'],
        'schoolLogoUrl' => $settings['schoolLogoUrl'] ?? null,
    ];
    $faviconUrl = $settings['websiteIconUrl'] ?? null;
    require __DIR__ . DIRECTORY_SEPARATOR . 'php' . DIRECTORY_SEPARATOR . 'views' . DIRECTORY_SEPARATOR . 'login.php';
    exit;
}

// =========================================================================
// MUAT DATA TERAUTENTIKASI & ROUTING TAMPILAN PHP
// =========================================================================

$db = repoGetBootstrapData($pdo);
$settings = $db['settings'];
$isAdmin = ($authUser['role'] ?? '') === 'admin';

$studentMap = [];
foreach ($db['students'] as $s) {
    $studentMap[(string) $s['id']] = $s;
}

$pageParam = (string) ($_GET['page'] ?? '');

// Ekspor CSV Kas Kelas
if ($pageParam === 'export-cash-csv') {
    $periodMode = (string) ($_GET['period'] ?? 'bulanan');
    $selectedDate = (string) ($_GET['date'] ?? date('Y-m-d'));
    $selectedMonth = (string) ($_GET['month'] ?? date('Y-m'));
    $typeFilter = (string) ($_GET['type'] ?? 'semua');
    $searchQuery = strtolower(trim((string) ($_GET['q'] ?? '')));

    $sortedAsc = $db['cashTransactions'];
    usort($sortedAsc, static function (array $a, array $b): int {
        $cmp = strcmp((string) $a['date'], (string) $b['date']);
        return $cmp !== 0 ? $cmp : strcmp((string) ($a['createdAt'] ?? ''), (string) ($b['createdAt'] ?? ''));
    });

    $running = 0;
    $rows = [];
    foreach ($sortedAsc as $tx) {
        $running += ($tx['type'] === 'masuk') ? (int) $tx['amount'] : -(int) $tx['amount'];
        if ($periodMode === 'harian' && $tx['date'] !== $selectedDate) continue;
        if ($periodMode === 'bulanan' && !str_starts_with((string) $tx['date'], $selectedMonth)) continue;
        if ($typeFilter !== 'semua' && $tx['type'] !== $typeFilter) continue;
        if ($searchQuery !== '') {
            $desc = strtolower((string) $tx['description']);
            $cat = strtolower((string) $tx['category']);
            if (!str_contains($desc, $searchQuery) && !str_contains($cat, $searchQuery)) continue;
        }
        $tx['runningBalance'] = $running;
        $rows[] = $tx;
    }

    $filename = 'kas-kelas-' . preg_replace('/[^a-zA-Z0-9_-]/', '-', $periodMode) . '.csv';
    header('Content-Type: text/csv; charset=utf-8');
    header('Content-Disposition: attachment; filename="' . $filename . '"');
    echo "\xEF\xBB\xBF";
    $out = fopen('php://output', 'w');
    if ($out !== false) {
        fputcsv($out, ['Tanggal', 'Jenis', 'Kategori', 'Keterangan', 'Nominal (Rp)', 'Saldo Berjalan (Rp)', 'Dicatat Oleh']);
        foreach (array_reverse($rows) as $tx) {
            fputcsv($out, [
                $tx['date'],
                $tx['type'] === 'masuk' ? 'Pemasukan' : 'Pengeluaran',
                $tx['category'],
                $tx['description'],
                (int) $tx['amount'],
                (int) $tx['runningBalance'],
                $tx['recordedBy'],
            ]);
        }
        fclose($out);
    }
    exit;
}

// Halaman Cetak Laporan Resmi / PDF
if ($pageParam === 'report') {
    $reportType = (string) ($_GET['type'] ?? 'combined');
    if (!in_array($reportType, ['financial', 'attendance', 'combined'], true)) {
        $reportType = 'combined';
    }
    $reportMonth = (string) ($_GET['month'] ?? date('Y-m'));
    if (!isValidMonthString($reportMonth)) {
        $reportMonth = date('Y-m');
    }
    require __DIR__ . DIRECTORY_SEPARATOR . 'php' . DIRECTORY_SEPARATOR . 'views' . DIRECTORY_SEPARATOR . 'report.php';
    exit;
}

// Unduh File Backup JSON Lengkap (Admin Only)
if ($pageParam === 'download-backup-json') {
    if (!$isAdmin) {
        http_response_code(403);
        echo 'Akses ditolak.';
        exit;
    }
    $payload = repoBuildBackupPayload($pdo);
    $slug = repoFormatSlug((string) $payload['data']['settings']['className']);
    $dateStr = date('Y-m-d');
    header('Content-Type: application/json; charset=utf-8');
    header('Content-Disposition: attachment; filename="ruangkelas-backup-' . $slug . '-' . $dateStr . '.json"');
    $flags = JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES;
    if (defined('JSON_INVALID_UTF8_SUBSTITUTE')) {
        $flags |= JSON_INVALID_UTF8_SUBSTITUTE;
    }
    echo json_encode($payload, $flags);
    exit;
}

// Unduh File Backup Database SQL (Admin Only)
if ($pageParam === 'download-backup-sql') {
    if (!$isAdmin) {
        http_response_code(403);
        echo 'Akses ditolak.';
        exit;
    }
    $sql = repoGenerateLiveMysqlSqlDump($pdo);
    $slug = repoFormatSlug((string) $settings['className']);
    $dateStr = date('Y-m-d');
    header('Content-Type: application/sql; charset=utf-8');
    header('Content-Disposition: attachment; filename="ruangkelas-backup-' . $slug . '-' . $dateStr . '.sql"');
    echo $sql;
    exit;
}

// Unduh Snapshot Cadangan dari Server (Admin Only)
if ($pageParam === 'download-backup-snapshot') {
    if (!$isAdmin) {
        http_response_code(403);
        echo 'Akses ditolak.';
        exit;
    }
    $snapId = trim((string) ($_GET['id'] ?? ''));
    $payload = repoReadServerSnapshotById($snapId);
    if ($payload === null) {
        rkSetFlash('error', 'Snapshot cadangan tidak ditemukan.');
        rkRedirect('section=backup');
    }
    header('Content-Type: application/json; charset=utf-8');
    header('Content-Disposition: attachment; filename="' . preg_replace('/[^a-zA-Z0-9._-]/', '-', $snapId) . '.json"');
    $flags = JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES;
    if (defined('JSON_INVALID_UTF8_SUBSTITUTE')) {
        $flags |= JSON_INVALID_UTF8_SUBSTITUTE;
    }
    echo json_encode($payload, $flags);
    exit;
}

// Partial AJAX Modal: Detail Siswa
$ajaxStudentId = (string) ($_GET['ajax_student_detail'] ?? '');
if ($ajaxStudentId !== '') {
    $studentId = $ajaxStudentId;
    require __DIR__ . DIRECTORY_SEPARATOR . 'php' . DIRECTORY_SEPARATOR . 'views' . DIRECTORY_SEPARATOR . 'student_modal.php';
    exit;
}

// Partial AJAX Modal: Bukti Surat Sakit / Izin
$ajaxProofId = (string) ($_GET['ajax_proof_detail'] ?? '');
if ($ajaxProofId !== '') {
    $proofRecordId = $ajaxProofId;
    require __DIR__ . DIRECTORY_SEPARATOR . 'php' . DIRECTORY_SEPARATOR . 'views' . DIRECTORY_SEPARATOR . 'proof_modal.php';
    exit;
}

$section = (string) ($_GET['section'] ?? 'dashboard');
$navItems = [
    'dashboard' => [
        'label' => 'Analitik',
        'breadcrumb' => 'Dashboard Analitik Wali Kelas',
        'icon' => '&#9636;',
        'iconBg' => 'rgba(14,165,233,0.2)',
        'iconColor' => '#7dd3fc',
    ],
    'cash' => [
        'label' => 'Kas Kelas',
        'breadcrumb' => 'Laporan Kas Harian & Rekap',
        'icon' => 'Rp',
        'iconBg' => 'rgba(16,185,129,0.2)',
        'iconColor' => '#6ee7b7',
    ],
    'dues' => [
        'label' => 'Tagihan',
        'breadcrumb' => 'Daftar Tagihan Kas Siswa',
        'icon' => '&#9873;',
        'iconBg' => 'rgba(245,158,11,0.2)',
        'iconColor' => '#fcd34d',
    ],
    'absences' => [
        'label' => 'Absensi',
        'breadcrumb' => 'Absensi & Rekap Kehadiran',
        'icon' => '&#10003;',
        'iconBg' => 'rgba(244,63,94,0.2)',
        'iconColor' => '#fda4af',
    ],
    'students' => [
        'label' => 'Kelas & Siswa',
        'breadcrumb' => 'Data Kelas & Data Siswa',
        'icon' => '&#9734;',
        'iconBg' => 'rgba(139,92,246,0.2)',
        'iconColor' => '#c4b5fd',
    ],
];
if ($isAdmin) {
    $navItems['backup'] = [
        'label' => 'Backup & Restore',
        'breadcrumb' => 'Backup & Pemulihan Data Aplikasi',
        'icon' => '&#8635;',
        'iconBg' => 'rgba(99,102,241,0.2)',
        'iconColor' => '#a5b4fc',
    ];
}
if (!isset($navItems[$section])) {
    $section = 'dashboard';
}

$totalIn = 0;
$totalOut = 0;
foreach ($db['cashTransactions'] as $tx) {
    if (($tx['type'] ?? '') === 'masuk') {
        $totalIn += (int) ($tx['amount'] ?? 0);
    } else {
        $totalOut += (int) ($tx['amount'] ?? 0);
    }
}
$classCashBalance = $totalIn - $totalOut;

$flash = rkPullFlash();
$basePath = rkGetBasePath();
$cssUrl = rkEsc(($basePath !== '' ? $basePath : '') . '/assets/ruangkelas.css');
$schoolLogo = rkResolveUrl($settings['schoolLogoUrl'] ?? '');
$resolvedFavicon = rkResolveUrl($settings['websiteIconUrl'] ?? '');
$activeNav = $navItems[$section];
?>
<!doctype html>
<html lang="id">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title><?= rkEsc($settings['className'] . ' — ' . $settings['schoolName']) ?> | RuangKelas PHP</title>
  <?php if ($resolvedFavicon !== ''): ?>
    <link rel="icon" href="<?= rkEsc($resolvedFavicon) ?>" />
  <?php endif; ?>
  <link rel="stylesheet" href="<?= $cssUrl ?>" />
</head>
<body>
<div class="rk-shell">
  <div id="rk-mobile-overlay" class="rk-mobile-overlay" onclick="toggleMobileSidebar(false)"></div>

  <!-- Sidebar Navigasi Utama -->
  <aside id="rk-sidebar" class="rk-sidebar">
    <div>
      <div class="classroom-spectrum-bar" style="height:4px;width:100%;"></div>
      <div class="rk-sidebar-brand">
        <a href="index.php" class="rk-brand-row">
          <?php if ($schoolLogo !== ''): ?>
            <img src="<?= rkEsc($schoolLogo) ?>" alt="Logo" class="rk-brand-logo" />
          <?php else: ?>
            <div class="rk-brand-mark">RK</div>
          <?php endif; ?>
          <span class="rk-brand-title">RuangKelas</span>
        </a>
        <p class="rk-brand-sub"><?= rkEsc($settings['className']) ?> · <?= rkEsc($settings['schoolName']) ?></p>
      </div>

      <nav class="rk-nav">
        <?php foreach ($navItems as $secKey => $item):
          $isActive = $section === $secKey;
          $cls = $isActive ? "rk-nav-item active active-{$secKey}" : 'rk-nav-item';
        ?>
          <a href="index.php?section=<?= rkEsc($secKey) ?>" class="<?= $cls ?>">
            <span class="rk-nav-icon" style="background:<?= rkEsc($item['iconBg']) ?>;color:<?= rkEsc($item['iconColor']) ?>;font-size:12px;font-weight:700;">
              <?= $item['icon'] ?>
            </span>
            <span><?= rkEsc($item['label']) ?></span>
          </a>
        <?php endforeach; ?>
      </nav>

      <div class="rk-sidebar-stat">
        <a href="index.php?section=cash" class="rk-sidebar-stat-btn">
          <span>Saldo Kas</span>
          <span class="font-mono tabular-nums" style="font-weight:700;color:#34d399;"><?= rkEsc(rkFormatRupiah($classCashBalance)) ?></span>
        </a>
      </div>
    </div>

    <div class="rk-sidebar-footer">
      <?php if ($isAdmin): ?>
        <button type="button" onclick="openModal('modal-profile-settings')" class="rk-profile-card">
          <div style="display:flex;align-items:center;gap:10px;min-width:0;">
            <?= rkRenderAvatar((string) $settings['homeroomTeacher'], $settings['homeroomAvatarUrl'] ?? null, 'sm', true) ?>
            <div style="min-width:0;">
              <p class="truncate" style="font-size:12.5px;font-weight:600;color:#fff;"><?= rkEsc($settings['homeroomTeacher']) ?></p>
              <p style="font-size:11px;color:#fcd34d;">Admin · Wali Kelas</p>
            </div>
          </div>
          <span style="font-size:11px;color:#cbd5e1;">Atur</span>
        </button>

        <div class="rk-sidebar-actions">
          <button type="button" onclick="openModal('modal-profile-settings')" class="rk-side-btn-sky">Identitas</button>
          <button type="button" onclick="openModal('modal-admin-password')" class="rk-side-btn-amber">Sandi</button>
          <button type="button" onclick="openModal('modal-student-activation')" class="rk-side-btn-emerald">Akun Siswa</button>
        </div>
      <?php else: ?>
        <div class="rk-profile-card" style="cursor:default;">
          <div style="display:flex;align-items:center;gap:10px;min-width:0;">
            <?= rkRenderAvatar((string) ($authUser['displayName'] ?? 'Siswa'), null, 'sm', true) ?>
            <div style="min-width:0;">
              <p class="truncate" style="font-size:12.5px;font-weight:600;color:#fff;"><?= rkEsc($authUser['displayName'] ?? 'Siswa') ?></p>
              <p style="font-size:11px;color:#6ee7b7;">Siswa · NIS <?= rkEsc($authUser['nis'] ?? '-') ?></p>
            </div>
          </div>
        </div>
      <?php endif; ?>

      <form method="POST" action="index.php">
        <?= rkCsrfInput() ?>
        <input type="hidden" name="action" value="logout" />
        <button type="submit" class="rk-logout-btn">Keluar Sesi</button>
      </form>
    </div>
  </aside>

  <!-- Konten Utama -->
  <div class="rk-main-wrap">
    <header class="rk-topbar">
      <div class="classroom-spectrum-bar" style="height:2px;width:100%;"></div>
      <div class="rk-topbar-inner">
        <div style="display:flex;align-items:center;gap:12px;min-width:0;">
          <button type="button" class="rk-mobile-toggle" onclick="toggleMobileSidebar(true)" aria-label="Buka Menu">&#9776;</button>
          <div style="min-width:0;">
            <p class="truncate" style="font-size:14px;font-weight:700;color:#0f172a;"><?= rkEsc($activeNav['breadcrumb']) ?></p>
            <p class="truncate" style="font-size:11.5px;color:#64748b;">
              <?= rkEsc($settings['className']) ?> · <?= rkEsc($settings['schoolName']) ?> · TA <?= rkEsc($settings['academicYear']) ?>
            </p>
          </div>
        </div>

        <div style="display:flex;align-items:center;gap:10px;">
          <span class="rk-badge <?= $pdo instanceof PDO ? 'rk-badge-emerald' : 'rk-badge-sky' ?>">
            <?= $pdo instanceof PDO ? 'PHP + MySQL' : 'PHP Mandiri' ?>
          </span>
        </div>
      </div>
    </header>

    <main class="rk-main">
      <?php if ($flash): ?>
        <div class="rk-alert rk-alert-<?= $flash['type'] === 'success' ? 'success' : 'error' ?>" style="margin-bottom:20px;">
          <span><?= rkEsc($flash['message']) ?></span>
          <button type="button" onclick="this.parentElement.style.display='none'" style="border:none;background:transparent;font-weight:700;cursor:pointer;font-size:16px;color:inherit;">&times;</button>
        </div>
      <?php endif; ?>

      <?php
      switch ($section) {
          case 'cash':
              require __DIR__ . DIRECTORY_SEPARATOR . 'php' . DIRECTORY_SEPARATOR . 'views' . DIRECTORY_SEPARATOR . 'cash.php';
              break;
          case 'dues':
              require __DIR__ . DIRECTORY_SEPARATOR . 'php' . DIRECTORY_SEPARATOR . 'views' . DIRECTORY_SEPARATOR . 'dues.php';
              break;
          case 'absences':
              require __DIR__ . DIRECTORY_SEPARATOR . 'php' . DIRECTORY_SEPARATOR . 'views' . DIRECTORY_SEPARATOR . 'absences.php';
              break;
          case 'students':
              require __DIR__ . DIRECTORY_SEPARATOR . 'php' . DIRECTORY_SEPARATOR . 'views' . DIRECTORY_SEPARATOR . 'students.php';
              break;
          case 'backup':
              require __DIR__ . DIRECTORY_SEPARATOR . 'php' . DIRECTORY_SEPARATOR . 'views' . DIRECTORY_SEPARATOR . 'backup.php';
              break;
          default:
              require __DIR__ . DIRECTORY_SEPARATOR . 'php' . DIRECTORY_SEPARATOR . 'views' . DIRECTORY_SEPARATOR . 'dashboard.php';
              break;
      }
      ?>
    </main>
  </div>
</div>

<!-- Modal Global: Detail Siswa -->
<div id="modal-student-detail" class="rk-modal-backdrop" onclick="if(event.target===this)closeModal('modal-student-detail')">
  <div class="rk-modal rk-modal-lg">
    <div class="rk-modal-head">
      <h3 class="font-display" style="font-size:16px;font-weight:700;">Profil &amp; Rekap Siswa</h3>
      <button type="button" class="rk-close-btn" onclick="closeModal('modal-student-detail')">&times;</button>
    </div>
    <div id="student-detail-content" class="rk-modal-body">
      <div style="padding:24px;text-align:center;color:#64748b;">Memuat data siswa...</div>
    </div>
  </div>
</div>

<!-- Modal Global: Preview Bukti Surat -->
<div id="modal-proof-detail" class="rk-modal-backdrop" onclick="if(event.target===this)closeModal('modal-proof-detail')">
  <div class="rk-modal rk-modal-lg">
    <div class="rk-modal-head">
      <h3 class="font-display" style="font-size:16px;font-weight:700;">Bukti Surat Keterangan</h3>
      <button type="button" class="rk-close-btn" onclick="closeModal('modal-proof-detail')">&times;</button>
    </div>
    <div id="proof-detail-content" class="rk-modal-body">
      <div style="padding:24px;text-align:center;color:#64748b;">Memuat dokumen bukti...</div>
    </div>
  </div>
</div>

<?php if ($isAdmin): ?>
<!-- Modal Admin: Profil & Identitas Kelas -->
<div id="modal-profile-settings" class="rk-modal-backdrop" onclick="if(event.target===this)closeModal('modal-profile-settings')">
  <div class="rk-modal rk-modal-lg">
    <div class="rk-modal-head">
      <div>
        <h3 class="font-display" style="font-size:16px;font-weight:700;">Identitas Kelas, Sekolah &amp; Branding</h3>
        <p style="font-size:12px;color:#64748b;margin-top:2px;">Perbarui informasi kelas, foto wali kelas, logo sekolah, dan ikon website</p>
      </div>
      <button type="button" class="rk-close-btn" onclick="closeModal('modal-profile-settings')">&times;</button>
    </div>
    <form method="POST" action="index.php?section=<?= rkEsc($section) ?>" enctype="multipart/form-data" class="rk-modal-body rk-stack-sm">
      <?= rkCsrfInput() ?>
      <input type="hidden" name="action" value="update_profile_settings" />

      <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;">
        <div>
          <label class="rk-label" for="prof-class-name">Nama Kelas</label>
          <input id="prof-class-name" type="text" name="class_name" value="<?= rkEsc($settings['className']) ?>" class="rk-input" required />
        </div>
        <div>
          <label class="rk-label" for="prof-academic-year">Tahun Ajaran</label>
          <input id="prof-academic-year" type="text" name="academic_year" value="<?= rkEsc($settings['academicYear']) ?>" class="rk-input" required />
        </div>
      </div>

      <div>
        <label class="rk-label" for="prof-school-name">Nama Sekolah</label>
        <input id="prof-school-name" type="text" name="school_name" value="<?= rkEsc($settings['schoolName']) ?>" class="rk-input" required />
      </div>

      <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;">
        <div>
          <label class="rk-label" for="prof-teacher">Nama Wali Kelas</label>
          <input id="prof-teacher" type="text" name="homeroom_teacher" value="<?= rkEsc($settings['homeroomTeacher']) ?>" class="rk-input" required />
        </div>
        <div>
          <label class="rk-label" for="prof-treasurer">Nama Bendahara Kelas</label>
          <input id="prof-treasurer" type="text" name="treasurer_name" value="<?= rkEsc($settings['treasurerName']) ?>" class="rk-input" required />
        </div>
      </div>

      <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:12px;">
        <div>
          <label class="rk-label" for="prof-avatar-file">Foto Wali Kelas</label>
          <input id="prof-avatar-file" type="file" name="homeroom_avatar_file" accept="image/*" class="rk-input" style="font-size:11.5px;padding:6px;" />
        </div>
        <div>
          <label class="rk-label" for="prof-logo-file">Logo Sekolah</label>
          <input id="prof-logo-file" type="file" name="school_logo_file" accept="image/*" class="rk-input" style="font-size:11.5px;padding:6px;" />
        </div>
        <div>
          <label class="rk-label" for="prof-icon-file">Ikon Tab Browser</label>
          <input id="prof-icon-file" type="file" name="website_icon_file" accept="image/*" class="rk-input" style="font-size:11.5px;padding:6px;" />
        </div>
      </div>

      <div style="display:flex;justify-content:flex-end;gap:8px;padding-top:8px;">
        <button type="button" onclick="closeModal('modal-profile-settings')" class="rk-btn rk-btn-white">Batal</button>
        <button type="submit" class="rk-btn rk-btn-primary">Simpan Perubahan</button>
      </div>
    </form>
  </div>
</div>

<!-- Modal Admin: Ubah Kata Sandi -->
<div id="modal-admin-password" class="rk-modal-backdrop" onclick="if(event.target===this)closeModal('modal-admin-password')">
  <div class="rk-modal">
    <div class="rk-modal-head">
      <h3 class="font-display" style="font-size:16px;font-weight:700;">Ubah Kata Sandi Admin</h3>
      <button type="button" class="rk-close-btn" onclick="closeModal('modal-admin-password')">&times;</button>
    </div>
    <form method="POST" action="index.php?section=<?= rkEsc($section) ?>" class="rk-modal-body rk-stack-sm">
      <?= rkCsrfInput() ?>
      <input type="hidden" name="action" value="change_admin_password" />

      <div>
        <label class="rk-label" for="pwd-current">Kata Sandi Saat Ini</label>
        <input id="pwd-current" type="password" name="current_password" class="rk-input" required autocomplete="current-password" />
      </div>
      <div>
        <label class="rk-label" for="pwd-new">Kata Sandi Baru (min. 4 karakter)</label>
        <input id="pwd-new" type="password" name="new_password" class="rk-input" required minlength="4" autocomplete="new-password" />
      </div>
      <div>
        <label class="rk-label" for="pwd-confirm">Konfirmasi Kata Sandi Baru</label>
        <input id="pwd-confirm" type="password" name="confirm_password" class="rk-input" required minlength="4" autocomplete="new-password" />
      </div>

      <div style="display:flex;justify-content:flex-end;gap:8px;padding-top:8px;">
        <button type="button" onclick="closeModal('modal-admin-password')" class="rk-btn rk-btn-white">Batal</button>
        <button type="submit" class="rk-btn rk-btn-amber">Perbarui Kata Sandi</button>
      </div>
    </form>
  </div>
</div>

<!-- Modal Admin: Aktivasi Akun Siswa -->
<div id="modal-student-activation" class="rk-modal-backdrop" onclick="if(event.target===this)closeModal('modal-student-activation')">
  <div class="rk-modal">
    <div class="rk-modal-head">
      <div>
        <h3 class="font-display" style="font-size:16px;font-weight:700;">Pengaktifan Akun Siswa</h3>
        <p style="font-size:12px;color:#64748b;margin-top:2px;">Pilih nama siswa dan tentukan kata sandi untuk mengaktifkan atau memperbarui akses login siswa</p>
      </div>
      <button type="button" class="rk-close-btn" onclick="closeModal('modal-student-activation')">&times;</button>
    </div>
    <form method="POST" action="index.php?section=<?= rkEsc($section) ?>" class="rk-modal-body rk-stack-sm">
      <?= rkCsrfInput() ?>
      <input type="hidden" name="action" value="admin_activate_student" />

      <?php
      $sortedModalStudents = $db['students'];
      usort($sortedModalStudents, static fn(array $a, array $b): int => ((int) $a['absenNo']) <=> ((int) $b['absenNo']));
      ?>
      <div>
        <label class="rk-label" for="act-student-select">Pilih Nama Siswa</label>
        <select id="act-student-select" name="student_id" class="rk-select" required>
          <?php foreach ($sortedModalStudents as $ms): ?>
            <option value="<?= rkEsc($ms['id']) ?>">
              <?= str_pad((string) $ms['absenNo'], 2, '0', STR_PAD_LEFT) ?>. <?= rkEsc($ms['name']) ?> (NIS <?= rkEsc($ms['nis']) ?> · <?= !empty($ms['hasPassword']) ? 'Aktif' : 'Belum Aktif' ?>)
            </option>
          <?php endforeach; ?>
        </select>
      </div>
      <div>
        <label class="rk-label" for="act-student-pass">Kata Sandi Akun Siswa (min. 4 karakter)</label>
        <input id="act-student-pass" type="password" name="password" class="rk-input" required minlength="4" placeholder="Buat kata sandi login siswa..." autocomplete="new-password" />
      </div>
      <div>
        <label class="rk-label" for="act-student-confirm">Konfirmasi Kata Sandi Siswa</label>
        <input id="act-student-confirm" type="password" name="confirm_password" class="rk-input" required minlength="4" placeholder="Ketik ulang kata sandi..." autocomplete="new-password" />
      </div>

      <div style="display:flex;justify-content:flex-end;gap:8px;padding-top:8px;">
        <button type="button" onclick="closeModal('modal-student-activation')" class="rk-btn rk-btn-white">Batal</button>
        <button type="submit" class="rk-btn rk-btn-emerald">Aktifkan Akun Siswa</button>
      </div>
    </form>
  </div>
</div>
<?php endif; ?>

<script>
function toggleMobileSidebar(open) {
  var sb = document.getElementById('rk-sidebar');
  var ov = document.getElementById('rk-mobile-overlay');
  if (sb) sb.classList.toggle('mobile-open', !!open);
  if (ov) ov.classList.toggle('open', !!open);
}

function openModal(id) {
  var el = document.getElementById(id);
  if (el) el.classList.add('open');
}

function closeModal(id) {
  var el = document.getElementById(id);
  if (el) el.classList.remove('open');
}

function openStudentDetailModal(studentId) {
  openModal('modal-student-detail');
  var container = document.getElementById('student-detail-content');
  container.innerHTML = '<div style="padding:24px;text-align:center;color:#64748b;">Memuat data siswa...</div>';
  fetch('index.php?ajax_student_detail=' + encodeURIComponent(studentId), { credentials: 'same-origin' })
    .then(function(res) { return res.text(); })
    .then(function(html) { container.innerHTML = html; })
    .catch(function() {
      container.innerHTML = '<div style="padding:24px;text-align:center;color:#e11d48;">Gagal memuat detail siswa.</div>';
    });
}

function openProofModal(recordId) {
  openModal('modal-proof-detail');
  var container = document.getElementById('proof-detail-content');
  container.innerHTML = '<div style="padding:24px;text-align:center;color:#64748b;">Memuat dokumen bukti...</div>';
  fetch('index.php?ajax_proof_detail=' + encodeURIComponent(recordId), { credentials: 'same-origin' })
    .then(function(res) { return res.text(); })
    .then(function(html) { container.innerHTML = html; })
    .catch(function() {
      container.innerHTML = '<div style="padding:24px;text-align:center;color:#e11d48;">Gagal memuat dokumen bukti.</div>';
    });
}

function copyTextValue(btn, text) {
  var orig = btn.textContent;
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).then(function() {
      btn.textContent = 'Tersalin!';
      setTimeout(function() { btn.textContent = orig; }, 1800);
    });
  } else {
    var ta = document.createElement('textarea');
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand('copy'); btn.textContent = 'Tersalin!'; } catch (e) {}
    document.body.removeChild(ta);
    setTimeout(function() { btn.textContent = orig; }, 1800);
  }
}
</script>
</body>
</html>
