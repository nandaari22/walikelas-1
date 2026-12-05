import { useState } from 'react';
import {
  ArrowRight,
  Eye,
  EyeOff,
  GraduationCap,
  KeyRound,
  Lock,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import { ApiError, classApi, setAuthToken } from '../api/client';
import type { AuthStatus, AuthUser, UserRole } from '../shared/types';
import { resolveAppUrl } from '../utils/formatters';

const CLASS_HERO_URL = '/src/assets/images/class_banner_editorial_1795950776925.jpg';

interface LoginViewProps {
  authStatus: AuthStatus;
  onAuthenticated: (token: string, user: AuthUser) => void;
  onAdminConfigured: () => void;
}

export function LoginView({
  authStatus,
  onAuthenticated,
  onAdminConfigured,
}: LoginViewProps) {
  const [role, setRole] = useState<UserRole>('admin');
  const [studentMode, setStudentMode] = useState<'login' | 'activate'>('login');
  const [nis, setNis] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [matchedStudentName, setMatchedStudentName] = useState<string | null>(null);
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [bannerFailed, setBannerFailed] = useState(false);

  const isAdminFirstRun = role === 'admin' && !authStatus.adminConfigured;
  const isStudentActivate = role === 'siswa' && studentMode === 'activate';

  const switchRole = (nextRole: UserRole) => {
    setRole(nextRole);
    setError(null);
    setPassword('');
    setConfirmPassword('');
    setMatchedStudentName(null);
    setStudentMode('login');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (isAdminFirstRun) {
      if (password.length < 4) {
        setError('Kata sandi admin minimal 4 karakter.');
        return;
      }
      if (password !== confirmPassword) {
        setError('Konfirmasi kata sandi admin tidak cocok.');
        return;
      }
      setSubmitting(true);
      try {
        const res = await classApi.setupAdminPassword(password);
        setAuthToken(res.token);
        onAdminConfigured();
        onAuthenticated(res.token, res.user);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Gagal mengatur kata sandi admin.');
      } finally {
        setSubmitting(false);
      }
      return;
    }

    if (role === 'siswa' && studentMode === 'activate') {
      if (!nis.trim()) {
        setError('Masukkan NIS siswa terlebih dahulu.');
        return;
      }
      if (password.length < 4) {
        setError('Kata sandi siswa minimal 4 karakter.');
        return;
      }
      if (password !== confirmPassword) {
        setError('Konfirmasi kata sandi siswa tidak cocok.');
        return;
      }
      setSubmitting(true);
      try {
        const res = await classApi.setupStudentPassword({
          nis: nis.trim(),
          password,
        });
        setAuthToken(res.token);
        onAuthenticated(res.token, res.user);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Gagal mengaktifkan akun siswa.');
      } finally {
        setSubmitting(false);
      }
      return;
    }

    // Standard login for Admin or Siswa
    if (role === 'siswa' && !nis.trim()) {
      setError('Masukkan NIS siswa Anda.');
      return;
    }
    if (!password) {
      setError('Masukkan kata sandi Anda.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await classApi.login({
        role,
        nis: role === 'siswa' ? nis.trim() : undefined,
        password,
      });
      setAuthToken(res.token);
      onAuthenticated(res.token, res.user);
    } catch (err) {
      if (err instanceof ApiError && err.code === 'STUDENT_SETUP_REQUIRED') {
        setStudentMode('activate');
        setMatchedStudentName(err.studentName || null);
        setConfirmPassword('');
        setError(
          `Akun siswa ${err.studentName ? `(${err.studentName}) ` : ''}belum memiliki kata sandi. Silakan konfirmasi kata sandi baru untuk aktivasi.`
        );
      } else {
        setError(err instanceof Error ? err.message : 'Gagal masuk ke sistem.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col">
      <div className="h-1.5 w-full classroom-spectrum-bar" />

      <main className="flex-1 flex items-center justify-center p-4 sm:p-8">
        <div className="w-full max-w-5xl grid grid-cols-1 lg:grid-cols-12 items-stretch overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          {/* Left: Classroom Showcase */}
          <section className="lg:col-span-6 relative overflow-hidden bg-slate-900 text-white p-8 sm:p-10 flex flex-col justify-between min-h-[340px]">
            {!bannerFailed && (
              <img
                src={resolveAppUrl(CLASS_HERO_URL)}
                alt={`Suasana kelas ${authStatus.className}`}
                width={960}
                height={536}
                loading="lazy"
                decoding="async"
                referrerPolicy="no-referrer"
                onError={() => setBannerFailed(true)}
                className="absolute inset-0 h-full w-full object-cover opacity-25"
              />
            )}
            <div className="absolute inset-0 bg-slate-900/80" />

            <div className="relative z-10">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-sky-400 via-emerald-400 to-amber-400 text-slate-950 font-display text-base font-bold shadow-sm">
                  RK
                </div>
                <div>
                  <span className="font-display text-xl font-bold tracking-tight text-white">
                    RuangKelas
                  </span>
                  <p className="text-xs text-sky-200/90">
                    {authStatus.className} · {authStatus.schoolName}
                  </p>
                </div>
              </div>

              <h1 className="mt-8 font-display text-2xl sm:text-3xl font-semibold tracking-tight text-white">
                Portal Administrasi Kas, Tagihan & Kehadiran Kelas
              </h1>
              <p className="mt-3 text-sm leading-relaxed text-sky-100/90">
                Masuk sesuai peran Anda untuk memantau keuangan kas, daftar tagihan mingguan, serta rekap ketidakhadiran siswa Tahun Ajaran {authStatus.academicYear}.
              </p>
            </div>

            <div className="relative z-10 mt-8 grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="rounded-xl border border-white/15 bg-slate-800/75 p-4">
                <div className="flex items-center gap-2 text-amber-300 text-xs font-semibold">
                  <ShieldCheck className="h-4 w-4 shrink-0" />
                  <span>Akses Admin / Wali Kelas</span>
                </div>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-200">
                  Kontrol penuh menambah, mengubah, dan menghapus data kelas, kas, tagihan, serta absensi.
                </p>
              </div>

              <div className="rounded-xl border border-white/15 bg-slate-800/75 p-4">
                <div className="flex items-center gap-2 text-emerald-300 text-xs font-semibold">
                  <UserCheck className="h-4 w-4 shrink-0" />
                  <span>Akses Akun Siswa</span>
                </div>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-200">
                  Melihat rekap dan menambahkan setoran kas, laporan izin/sakit, atau siswa baru tanpa hak hapus data.
                </p>
              </div>
            </div>
          </section>

          {/* Right: Interactive Login Form */}
          <section className="lg:col-span-6 p-7 sm:p-10 flex flex-col justify-center bg-white">
            <div className="max-w-md w-full mx-auto">
              <p className="text-xs font-semibold text-indigo-600">
                Masuk ke RuangKelas
              </p>
              <h2 className="mt-1 font-display text-2xl font-semibold text-slate-900">
                Pilih Peran Pengguna
              </h2>
              <p className="mt-1 text-xs text-slate-500">
                Silakan masuk sebagai Admin (Wali Kelas) atau Siswa menggunakan NIS Anda.
              </p>

              {/* Role Switcher */}
              <div
                className="mt-5 grid grid-cols-2 gap-1.5 rounded-xl border border-slate-200 bg-slate-100 p-1"
                role="tablist"
                aria-label="Pilih peran login"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={role === 'admin'}
                  onClick={() => switchRole('admin')}
                  className={`flex items-center justify-center gap-2 rounded-lg px-3 py-2.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                    role === 'admin'
                      ? 'bg-indigo-600 text-white'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <ShieldCheck className="h-3.5 w-3.5" />
                  Admin / Wali Kelas
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={role === 'siswa'}
                  onClick={() => switchRole('siswa')}
                  className={`flex items-center justify-center gap-2 rounded-lg px-3 py-2.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                    role === 'siswa'
                      ? 'bg-emerald-600 text-white'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <GraduationCap className="h-3.5 w-3.5" />
                  Akun Siswa
                </button>
              </div>

              <form onSubmit={handleSubmit} className="mt-6 space-y-4">
                {role === 'admin' ? (
                  <>
                    {isAdminFirstRun && (
                      <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
                        <p className="font-semibold">Pengaturan Pertama Kata Sandi Admin</p>
                        <p className="mt-0.5 text-amber-800">
                          Kata sandi admin belum dibuat. Silakan tentukan kata sandi baru untuk mengamankan akses Admin / Wali Kelas.
                        </p>
                      </div>
                    )}

                    <div>
                      <label
                        htmlFor="login-admin-password"
                        className="block text-xs font-medium text-slate-700 mb-1.5"
                      >
                        {isAdminFirstRun ? 'Buat Kata Sandi Admin Baru' : 'Kata Sandi Admin'}
                      </label>
                      <div className="relative">
                        <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                        <input
                          id="login-admin-password"
                          type={showPassword ? 'text' : 'password'}
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          placeholder="Masukkan kata sandi admin..."
                          autoComplete={isAdminFirstRun ? 'new-password' : 'current-password'}
                          required
                          className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-10 pr-10 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword((v) => !v)}
                          className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                          aria-label={showPassword ? 'Sembunyikan sandi' : 'Lihat sandi'}
                        >
                          {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                        </button>
                      </div>
                      {!isAdminFirstRun && !authStatus.envAdminActive && (
                        <p className="mt-1.5 text-[11px] text-slate-500">
                          Kata sandi awal bawaan: <span className="font-mono font-semibold text-slate-700">Admin</span> (dapat diubah setelah masuk di menu profil).
                        </p>
                      )}
                    </div>

                    {isAdminFirstRun && (
                      <div>
                        <label
                          htmlFor="login-admin-confirm"
                          className="block text-xs font-medium text-slate-700 mb-1.5"
                        >
                          Ulangi Kata Sandi Admin
                        </label>
                        <div className="relative">
                          <KeyRound className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                          <input
                            id="login-admin-confirm"
                            type={showPassword ? 'text' : 'password'}
                            value={confirmPassword}
                            onChange={(e) => setConfirmPassword(e.target.value)}
                            placeholder="Ketik ulang kata sandi..."
                            autoComplete="new-password"
                            required
                            className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-10 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none"
                          />
                        </div>
                      </div>
                    )}
                  </>
                ) : (
                  <>
                    {isStudentActivate && (
                      <div className="flex items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50/70 px-3.5 py-2.5 text-xs text-emerald-900">
                        <span>
                          {matchedStudentName
                            ? `Aktivasi akun: ${matchedStudentName}`
                            : 'Aktivasi akun siswa'}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setStudentMode('login');
                            setError(null);
                            setMatchedStudentName(null);
                            setConfirmPassword('');
                          }}
                          className="font-semibold text-emerald-700 hover:text-emerald-900 whitespace-nowrap shrink-0 underline underline-offset-2"
                        >
                          Kembali ke Login
                        </button>
                      </div>
                    )}

                    <div>
                      <label
                        htmlFor="login-student-nis"
                        className="block text-xs font-medium text-slate-700 mb-1.5"
                      >
                        Nomor Induk Siswa (NIS)
                      </label>
                      <input
                        id="login-student-nis"
                        type="text"
                        value={nis}
                        onChange={(e) => {
                          setNis(e.target.value);
                          setMatchedStudentName(null);
                        }}
                        placeholder="Contoh: 25261001"
                        required
                        className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 font-mono text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-500 focus:outline-none tabular-nums"
                      />

                    </div>

                    <div>
                      <label
                        htmlFor="login-student-password"
                        className="block text-xs font-medium text-slate-700 mb-1.5"
                      >
                        {isStudentActivate ? 'Buat Kata Sandi Siswa' : 'Kata Sandi Siswa'}
                      </label>
                      <div className="relative">
                        <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                        <input
                          id="login-student-password"
                          type={showPassword ? 'text' : 'password'}
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          placeholder={
                            isStudentActivate
                              ? 'Minimal 4 karakter...'
                              : 'Masukkan kata sandi siswa...'
                          }
                          autoComplete={isStudentActivate ? 'new-password' : 'current-password'}
                          required
                          className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-10 pr-10 text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-500 focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword((v) => !v)}
                          className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                          aria-label={showPassword ? 'Sembunyikan sandi' : 'Lihat sandi'}
                        >
                          {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                        </button>
                      </div>
                    </div>

                    {isStudentActivate && (
                      <div>
                        <label
                          htmlFor="login-student-confirm"
                          className="block text-xs font-medium text-slate-700 mb-1.5"
                        >
                          Konfirmasi Kata Sandi Siswa
                        </label>
                        <div className="relative">
                          <KeyRound className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                          <input
                            id="login-student-confirm"
                            type={showPassword ? 'text' : 'password'}
                            value={confirmPassword}
                            onChange={(e) => setConfirmPassword(e.target.value)}
                            placeholder="Ketik ulang kata sandi..."
                            autoComplete="new-password"
                            required
                            className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-10 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-500 focus:outline-none"
                          />
                        </div>
                      </div>
                    )}
                  </>
                )}

                {error && (
                  <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700">
                    {error}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={submitting}
                  className={`flex w-full items-center justify-center gap-2 rounded-xl px-4 py-3 text-sm font-semibold text-white transition-colors disabled:opacity-60 ${
                    role === 'admin'
                      ? 'bg-indigo-600 hover:bg-indigo-700'
                      : 'bg-emerald-600 hover:bg-emerald-700'
                  }`}
                >
                  <span>
                    {submitting
                      ? 'Memproses...'
                      : isAdminFirstRun
                      ? 'Simpan Sandi & Masuk Admin'
                      : isStudentActivate
                      ? 'Aktifkan Akun & Masuk'
                      : role === 'admin'
                      ? 'Masuk sebagai Admin'
                      : 'Masuk sebagai Siswa'}
                  </span>
                  <ArrowRight className="h-4 w-4" />
                </button>
              </form>
            </div>
          </section>
        </div>
      </main>
    </div>
  );
}
