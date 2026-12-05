import { useEffect, useMemo, useState } from 'react';
import { Award, Download, FileSpreadsheet, GraduationCap, KeyRound, Pencil, Plus, Search, Trash2, Upload, Users, Wallet, X } from 'lucide-react';
import { classApi } from '../api/client';
import type { ClassSettings, Gender, Student } from '../shared/types';
import { formatRupiah } from '../utils/formatters';
import { AvatarCircle, AvatarPicker } from './AvatarField';

interface ClassStudentsViewProps {
  isAdmin?: boolean;
  settings: ClassSettings;
  students: Student[];
  onSettingsUpdated: (settings: ClassSettings) => void;
  onStudentAdded: (student: Student) => void;
  onStudentUpdated: (student: Student) => void;
  onStudentDeleted: (id: string) => void;
  onSelectStudent: (student: Student) => void;
}

const ROLE_PRESETS = [
  '',
  'Ketua Kelas',
  'Wakil Ketua Kelas',
  'Sekretaris',
  'Bendahara',
  'Sie Kebersihan',
  'Sie Keamanan',
  'Sie Rohani',
];

export function ClassStudentsView({
  isAdmin = true,
  settings,
  students,
  onSettingsUpdated,
  onStudentAdded,
  onStudentUpdated,
  onStudentDeleted,
  onSelectStudent,
}: ClassStudentsViewProps) {
  const [filterMode, setFilterMode] = useState<'semua' | 'L' | 'P' | 'pengurus'>('semua');
  const [searchQuery, setSearchQuery] = useState('');
  const [visibleLimit, setVisibleLimit] = useState(40);
  const [notice, setNotice] = useState<string | null>(null);

  // Edit Class Settings Modal
  const [showClassModal, setShowClassModal] = useState(false);
  const [clsName, setClsName] = useState(settings.className);
  const [clsSchool, setClsSchool] = useState(settings.schoolName);
  const [clsYear, setClsYear] = useState(settings.academicYear);
  const [clsTeacher, setClsTeacher] = useState(settings.homeroomTeacher);
  const [clsTeacherAvatar, setClsTeacherAvatar] = useState(settings.homeroomAvatarUrl || '');
  const [clsTreasurer, setClsTreasurer] = useState(settings.treasurerName);
  const [clsDueAmount, setClsDueAmount] = useState(String(settings.monthlyDueAmount));
  const [clsDueDay, setClsDueDay] = useState(String(settings.dueDayOfMonth));
  const [clsWebsiteIcon, setClsWebsiteIcon] = useState(settings.websiteIconUrl || '');
  const [clsSchoolLogo, setClsSchoolLogo] = useState(settings.schoolLogoUrl || '');
  const [savingClass, setSavingClass] = useState(false);
  const [classError, setClassError] = useState<string | null>(null);

  useEffect(() => {
    if (!showClassModal) {
      setClsName(settings.className);
      setClsSchool(settings.schoolName);
      setClsYear(settings.academicYear);
      setClsTeacher(settings.homeroomTeacher);
      setClsTeacherAvatar(settings.homeroomAvatarUrl || '');
      setClsTreasurer(settings.treasurerName);
      setClsDueAmount(String(settings.monthlyDueAmount));
      setClsDueDay(String(settings.dueDayOfMonth));
      setClsWebsiteIcon(settings.websiteIconUrl || '');
      setClsSchoolLogo(settings.schoolLogoUrl || '');
    }
  }, [settings, showClassModal]);

  // Add / Edit Student Modal
  const [studentModalMode, setStudentModalMode] = useState<'add' | 'edit' | null>(null);
  const [editingStudentId, setEditingStudentId] = useState<string | null>(null);
  const [stAbsenNo, setStAbsenNo] = useState('');
  const [stNis, setStNis] = useState('');
  const [stName, setStName] = useState('');
  const [stGender, setStGender] = useState<Gender>('L');
  const [stRole, setStRole] = useState('');
  const [stPhone, setStPhone] = useState('');
  const [stParentPhone, setStParentPhone] = useState('');
  const [stAvatarUrl, setStAvatarUrl] = useState('');
  const [savingStudent, setSavingStudent] = useState(false);
  const [studentError, setStudentError] = useState<string | null>(null);

  // Excel Upload Modal
  const [showExcelModal, setShowExcelModal] = useState(false);
  const [excelRows, setExcelRows] = useState<Array<{
    absenNo: number;
    nis: string;
    name: string;
    gender: Gender;
    role?: string;
    phone?: string;
    parentPhone?: string;
  }>>([]);
  const [importingExcel, setImportingExcel] = useState(false);
  const [excelError, setExcelError] = useState<string | null>(null);

  // Delete confirmation modal
  const [confirmDeleteStudent, setConfirmDeleteStudent] = useState<Student | null>(null);
  const [deletingStudent, setDeletingStudent] = useState(false);
  const [resettingPassword, setResettingPassword] = useState(false);

  const stats = useMemo(() => {
    const male = students.filter((s) => s.gender === 'L').length;
    const female = students.filter((s) => s.gender === 'P').length;
    const officers = students.filter((s) => Boolean(s.role)).length;
    return { total: students.length, male, female, officers };
  }, [students]);

  const filteredStudents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return [...students]
      .sort((a, b) => a.absenNo - b.absenNo)
      .filter((s) => {
        if (filterMode === 'L' && s.gender !== 'L') return false;
        if (filterMode === 'P' && s.gender !== 'P') return false;
        if (filterMode === 'pengurus' && !s.role) return false;
        if (
          q &&
          !s.name.toLowerCase().includes(q) &&
          !s.nis.toLowerCase().includes(q) &&
          !s.phone.includes(q) &&
          !s.parentPhone.includes(q)
        ) {
          return false;
        }
        return true;
      });
  }, [students, filterMode, searchQuery]);

  useEffect(() => {
    setVisibleLimit(40);
  }, [filterMode, searchQuery]);

  const visibleStudents = useMemo(
    () => filteredStudents.slice(0, visibleLimit),
    [filteredStudents, visibleLimit]
  );

  const openEditClassModal = () => {
    setClsName(settings.className);
    setClsSchool(settings.schoolName);
    setClsYear(settings.academicYear);
    setClsTeacher(settings.homeroomTeacher);
    setClsTeacherAvatar(settings.homeroomAvatarUrl || '');
    setClsTreasurer(settings.treasurerName);
    setClsDueAmount(String(settings.monthlyDueAmount));
    setClsDueDay(String(settings.dueDayOfMonth));
    setClsWebsiteIcon(settings.websiteIconUrl || '');
    setClsSchoolLogo(settings.schoolLogoUrl || '');
    setClassError(null);
    setShowClassModal(true);
  };

  const handleSaveClass = async (e: React.FormEvent) => {
    e.preventDefault();
    setClassError(null);
    if (clsName.trim().length === 0 || clsSchool.trim().length === 0) {
      setClassError('Nama kelas dan nama sekolah wajib diisi.');
      return;
    }
    setSavingClass(true);
    try {
      const updated = await classApi.updateSettings({
        className: clsName.trim(),
        schoolName: clsSchool.trim(),
        academicYear: clsYear.trim(),
        homeroomTeacher: clsTeacher.trim(),
        homeroomAvatarUrl: clsTeacherAvatar,
        treasurerName: clsTreasurer.trim(),
        monthlyDueAmount: Number(clsDueAmount),
        dueDayOfMonth: Number(clsDueDay),
        schoolLogoUrl: clsSchoolLogo,
        websiteIconUrl: clsWebsiteIcon,
      });
      onSettingsUpdated(updated);
      setShowClassModal(false);
      setNotice('Data kelas dan foto profil wali kelas berhasil diperbarui.');
    } catch (err) {
      setClassError(err instanceof Error ? err.message : 'Gagal menyimpan data kelas.');
    } finally {
      setSavingClass(false);
    }
  };

  const openAddStudentModal = () => {
    const nextAbsen = students.reduce((m, s) => Math.max(m, s.absenNo), 0) + 1;
    setStudentModalMode('add');
    setEditingStudentId(null);
    setStAbsenNo(String(nextAbsen));
    setStNis('');
    setStName('');
    setStGender('L');
    setStRole('');
    setStPhone('');
    setStParentPhone('');
    setStAvatarUrl('');
    setStudentError(null);
  };

  const openEditStudentModal = (student: Student) => {
    setStudentModalMode('edit');
    setEditingStudentId(student.id);
    setStAbsenNo(String(student.absenNo));
    setStNis(student.nis);
    setStName(student.name);
    setStGender(student.gender);
    setStRole(student.role || '');
    setStPhone(student.phone || '');
    setStParentPhone(student.parentPhone || '');
    setStAvatarUrl(student.avatarUrl || '');
    setStudentError(null);
  };

  const handleSaveStudent = async (e: React.FormEvent) => {
    e.preventDefault();
    setStudentError(null);
    if (stName.trim().length < 2) {
      setStudentError('Nama lengkap siswa minimal 2 karakter.');
      return;
    }

    const parsedAbsen = Number(stAbsenNo);
    setSavingStudent(true);
    try {
      if (studentModalMode === 'add') {
        const created = await classApi.addStudent({
          name: stName.trim(),
          absenNo: Number.isInteger(parsedAbsen) && parsedAbsen >= 1 ? parsedAbsen : undefined,
          nis: stNis.trim() || undefined,
          gender: stGender,
          phone: stPhone.trim() || undefined,
          parentPhone: stParentPhone.trim() || undefined,
          role: stRole.trim() || undefined,
          avatarUrl: stAvatarUrl || undefined,
        });
        onStudentAdded(created);
        setNotice(`Siswa baru "${created.name}" berhasil ditambahkan ke kelas.`);
      } else if (studentModalMode === 'edit' && editingStudentId) {
        const updated = await classApi.updateStudent(editingStudentId, {
          name: stName.trim(),
          absenNo: Number.isInteger(parsedAbsen) && parsedAbsen >= 1 ? parsedAbsen : 1,
          nis: stNis.trim() || '—',
          gender: stGender,
          phone: stPhone.trim(),
          parentPhone: stParentPhone.trim(),
          role: stRole.trim() || undefined,
          avatarUrl: stAvatarUrl,
        });
        onStudentUpdated(updated);
        setNotice(`Data siswa "${updated.name}" berhasil diperbarui.`);
      }
      setStudentModalMode(null);
    } catch (err) {
      setStudentError(err instanceof Error ? err.message : 'Gagal menyimpan data siswa.');
    } finally {
      setSavingStudent(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!confirmDeleteStudent) return;
    setDeletingStudent(true);
    try {
      await classApi.deleteStudent(confirmDeleteStudent.id);
      onStudentDeleted(confirmDeleteStudent.id);
      setNotice(`Siswa "${confirmDeleteStudent.name}" telah dihapus dari daftar kelas.`);
      setConfirmDeleteStudent(null);
    } catch {
      setNotice('Gagal menghapus data siswa.');
    } finally {
      setDeletingStudent(false);
    }
  };

  const handleResetStudentPassword = async () => {
    if (!editingStudentId) return;
    setResettingPassword(true);
    setStudentError(null);
    try {
      await classApi.resetStudentPassword(editingStudentId);
      setNotice(
        `Kata sandi akun siswa "${stName}" direset. Siswa dapat membuat sandi baru saat login berikutnya.`
      );
      setStudentModalMode(null);
    } catch (err) {
      setStudentError(
        err instanceof Error ? err.message : 'Gagal mereset kata sandi siswa.'
      );
    } finally {
      setResettingPassword(false);
    }
  };

  const handleExportStudentsCsv = () => {
    const header = ['No Absen', 'NIS', 'Nama Siswa', 'Jenis Kelamin', 'Jabatan', 'WA Siswa', 'WA Orang Tua'];
    const rows = filteredStudents.map((s) => [
      String(s.absenNo),
      `"${s.nis.replace(/"/g, '""')}"`,
      `"${s.name.replace(/"/g, '""')}"`,
      s.gender === 'L' ? 'Laki-laki' : 'Perempuan',
      `"${(s.role || 'Anggota').replace(/"/g, '""')}"`,
      `"${s.phone || ''}"`,
      `"${s.parentPhone || ''}"`,
    ]);
    const csv = [header.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `data-siswa-${settings.className.toLowerCase().replace(/\s+/g, '-')}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleDownloadExcelTemplate = async () => {
    const XLSX = await import('xlsx');
    const templateData = [
      {
        'No Absen': 1,
        'NIS': '25261001',
        'Nama Siswa': 'Contoh Nama Siswa',
        'Jenis Kelamin': 'L',
        'Jabatan': 'Ketua Kelas',
        'WA Siswa': '6281234567890',
        'WA Orang Tua': '6281987654321',
      },
    ];
    const ws = XLSX.utils.json_to_sheet(templateData);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Data Siswa');
    XLSX.writeFile(wb, 'template_impor_siswa_ruangkelas.xlsx');
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setExcelError(null);

    const reader = new FileReader();
    reader.onload = async (evt) => {
      try {
        const XLSX = await import('xlsx');
        const data = new Uint8Array(evt.target?.result as ArrayBuffer);
        const workbook = XLSX.read(data, { type: 'array' });
        const firstSheetName = workbook.SheetNames[0];
        const worksheet = workbook.Sheets[firstSheetName];
        const rawJson = XLSX.utils.sheet_to_json<Record<string, unknown>>(worksheet, { defval: '' });

        if (rawJson.length === 0) {
          setExcelError('File Excel tidak berisi data siswa.');
          return;
        }

        const parsed = rawJson.map((row, idx) => {
          // Normalize column keys case-insensitively
          const getVal = (keys: string[]) => {
            for (const k of keys) {
              for (const rk of Object.keys(row)) {
                if (rk.trim().toLowerCase() === k.toLowerCase()) {
                  return String(row[rk]).trim();
                }
              }
            }
            return '';
          };

          const absenStr = getVal(['no absen', 'absen', 'no', 'nomor']);
          const absenNo = Number.parseInt(absenStr, 10) || idx + 1;
          const nis = getVal(['nis', 'nomor induk', 'nisn']);
          const name = getVal(['nama', 'nama siswa', 'nama lengkap', 'student name']);
          const genderRaw = getVal(['jenis kelamin', 'jk', 'gender']).toLowerCase();
          const gender: Gender = genderRaw.startsWith('p') || genderRaw.startsWith('wanita') ? 'P' : 'L';
          const role = getVal(['jabatan', 'peran', 'role', 'posisi']);
          const phone = getVal(['wa siswa', 'whatsapp siswa', 'telepon siswa', 'hp', 'phone']);
          const parentPhone = getVal(['wa orang tua', 'wa ortu', 'telepon orang tua', 'parent phone']);

          return {
            absenNo,
            nis: nis || `2526${String(1001 + idx).padStart(4, '0')}`,
            name: name || `Siswa ${idx + 1}`,
            gender,
            role: role || undefined,
            phone,
            parentPhone,
          };
        }).filter((s) => Boolean(s.name) && s.name !== 'Siswa 1');

        if (parsed.length === 0) {
          // Fallback if filter was too strict
          const fallback = rawJson.map((row, idx) => {
            const keys = Object.keys(row);
            return {
              absenNo: idx + 1,
              nis: String(row[keys[1]] || `2526${String(1001 + idx).padStart(4, '0')}`),
              name: String(row[keys[2]] || row[keys[0]] || `Siswa ${idx + 1}`),
              gender: String(row[keys[3]] || 'L').toUpperCase().startsWith('P') ? 'P' : 'L' as Gender,
              role: String(row[keys[4]] || ''),
              phone: String(row[keys[5]] || ''),
              parentPhone: String(row[keys[6]] || ''),
            };
          });
          setExcelRows(fallback);
        } else {
          setExcelRows(parsed);
        }
      } catch (err) {
        setExcelError(err instanceof Error ? err.message : 'Gagal membaca file Excel.');
      }
    };
    reader.onerror = () => setExcelError('Gagal membaca file.');
    reader.readAsArrayBuffer(file);
  };

  const handleImportExcelSubmit = async () => {
    if (excelRows.length === 0) return;
    setImportingExcel(true);
    setExcelError(null);
    try {
      let count = 0;
      for (const row of excelRows) {
        const created = await classApi.addStudent({
          name: row.name,
          absenNo: row.absenNo,
          nis: row.nis,
          gender: row.gender,
          phone: row.phone || undefined,
          parentPhone: row.parentPhone || undefined,
          role: row.role || undefined,
        });
        onStudentAdded(created);
        count++;
      }
      setNotice(`Berhasil mengimpor ${count} data siswa baru dari Excel.`);
      setShowExcelModal(false);
      setExcelRows([]);
    } catch (err) {
      setExcelError(err instanceof Error ? err.message : 'Gagal mengimpor data siswa.');
    } finally {
      setImportingExcel(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6 space-y-4">
        <div className="flex items-start gap-3.5">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-violet-600 text-white">
            <Users className="h-5 w-5" />
          </span>
          <div className="min-w-0">
            <h1 className="font-display text-xl sm:text-2xl font-semibold tracking-tight text-slate-900">
              Data Kelas & Data Siswa
            </h1>
            <p className="mt-1 text-sm text-slate-600">
              Kelola identitas kelas, foto profil wali kelas maupun siswa, serta direktori lengkap anggota kelas
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-4">
          <div className="flex flex-wrap items-center gap-2">
            {isAdmin && (
              <button
                type="button"
                onClick={openEditClassModal}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
              >
                <Pencil className="h-3.5 w-3.5 text-violet-600" />
                Edit Data Kelas
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setExcelRows([]);
                setExcelError(null);
                setShowExcelModal(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-600" />
              Upload Excel / CSV
            </button>
            <button
              type="button"
              onClick={handleExportStudentsCsv}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <Download className="h-3.5 w-3.5 text-amber-600" />
              Unduh CSV
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={openAddStudentModal}
              className="inline-flex items-center gap-1.5 rounded-lg bg-violet-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-violet-700 whitespace-nowrap shrink-0"
            >
              <Plus className="h-3.5 w-3.5" />
              Tambah Siswa
            </button>
          </div>
        </div>
      </div>

      {notice && (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-indigo-200 bg-indigo-50 px-4 py-3 text-xs font-medium text-indigo-900">
          <span>{notice}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="text-indigo-700 hover:text-indigo-900"
            aria-label="Tutup pemberitahuan"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Data Kelas Card */}
      <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 px-6 py-4">
          <div className="flex items-center gap-3.5">
            <AvatarCircle
              name={settings.homeroomTeacher}
              src={settings.homeroomAvatarUrl}
              size="lg"
            />
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900">
                Identitas Kelas {settings.className}
              </h2>
              <p className="mt-0.5 text-xs text-slate-600">
                {settings.schoolName} · Tahun Ajaran {settings.academicYear}
              </p>
            </div>
          </div>
          {isAdmin && (
            <button
              type="button"
              onClick={openEditClassModal}
              className="rounded-lg border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-semibold text-violet-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              Ubah Identitas & Foto Profil
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200">
          <div className="p-5">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-medium text-slate-600">Wali Kelas</p>
              <GraduationCap className="h-4 w-4 text-indigo-500" />
            </div>
            <p className="mt-1.5 text-sm font-semibold text-slate-900">
              {settings.homeroomTeacher}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Bendahara: {settings.treasurerName}
            </p>
          </div>

          <div className="p-5">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-medium text-slate-600">Jumlah Anggota Kelas</p>
              <Users className="h-4 w-4 text-sky-500" />
            </div>
            <p className="mt-1.5 font-mono text-xl font-semibold text-slate-900 tabular-nums">
              {stats.total} Siswa
            </p>
            <p className="mt-1 text-xs text-slate-500 tabular-nums">
              <span className="text-sky-700 font-medium">{stats.male} Laki-laki</span>
              {' · '}
              <span className="text-rose-700 font-medium">{stats.female} Perempuan</span>
            </p>
          </div>

          <div className="p-5">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-medium text-slate-600">Pengurus Kelas</p>
              <Award className="h-4 w-4 text-amber-500" />
            </div>
            <p className="mt-1.5 font-mono text-xl font-semibold text-slate-900 tabular-nums">
              {stats.officers} Siswa
            </p>
            <p className="mt-1 text-xs text-slate-500 truncate">
              {students
                .filter((s) => s.role)
                .map((s) => `${s.role}`)
                .join(' · ') || 'Belum ditetapkan'}
            </p>
          </div>

          <div className="p-5">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-medium text-slate-600">Ketentuan Kas Bulanan</p>
              <Wallet className="h-4 w-4 text-emerald-500" />
            </div>
            <p className="mt-1.5 font-mono text-xl font-semibold text-slate-900 tabular-nums">
              {formatRupiah(settings.monthlyDueAmount)}
            </p>
            <p className="mt-1 text-xs text-slate-500 tabular-nums">
              Jatuh tempo setiap tanggal {settings.dueDayOfMonth}
            </p>
          </div>
        </div>
      </section>

      {/* Filter & Search Toolbar */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between rounded-xl border border-slate-200 bg-white p-4">
        <div className="inline-flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1">
          <button
            type="button"
            onClick={() => setFilterMode('semua')}
            className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
              filterMode === 'semua'
                ? 'bg-violet-600 text-white shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Semua ({stats.total})
          </button>
          <button
            type="button"
            onClick={() => setFilterMode('L')}
            className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
              filterMode === 'L'
                ? 'bg-sky-600 text-white shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Laki-laki ({stats.male})
          </button>
          <button
            type="button"
            onClick={() => setFilterMode('P')}
            className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
              filterMode === 'P'
                ? 'bg-rose-600 text-white shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Perempuan ({stats.female})
          </button>
          <button
            type="button"
            onClick={() => setFilterMode('pengurus')}
            className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
              filterMode === 'pengurus'
                ? 'bg-amber-500 text-white shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Pengurus ({stats.officers})
          </button>
        </div>

        <div className="relative w-full sm:w-72">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Cari nama, NIS, atau no. WA..."
            className="w-full rounded-lg border border-slate-200 bg-white py-2 pl-8 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-violet-500 focus:outline-none"
          />
        </div>
      </div>

      {/* Data Siswa Table */}
      <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-6 py-4">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900">
              Daftar Data Siswa
            </h2>
            {!isAdmin && (
              <p className="mt-0.5 text-[11px] text-slate-600">
                Mode Siswa: dapat menambahkan siswa baru, data siswa tersimpan tidak dapat diubah atau dihapus.
              </p>
            )}
          </div>
          <span className="text-xs font-medium text-slate-600 tabular-nums">
            Menampilkan {filteredStudents.length} dari {stats.total} siswa
          </span>
        </div>

        {filteredStudents.length === 0 ? (
          <div className="px-6 py-12 text-center">
            <p className="text-sm font-medium text-slate-800">
              Tidak ada data siswa yang sesuai dengan pencarian
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Ubah kata kunci pencarian atau tambahkan siswa baru ke kelas.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                <tr>
                  <th className="px-5 py-3 w-16">Absen</th>
                  <th className="px-4 py-3">NIS</th>
                  <th className="px-4 py-3">Nama Lengkap</th>
                  <th className="px-4 py-3">L/P</th>
                  <th className="px-4 py-3">WA Siswa</th>
                  <th className="px-4 py-3">WA Orang Tua</th>
                  <th className="px-5 py-3 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {visibleStudents.map((student) => (
                  <tr key={student.id} className="hover:bg-slate-50 transition-colors">
                    <td className="px-5 py-3 font-mono text-xs text-slate-500 tabular-nums">
                      {String(student.absenNo).padStart(2, '0')}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-slate-700 tabular-nums">
                      <div>{student.nis}</div>
                      {isAdmin && (
                        <div
                          className={`mt-0.5 font-sans text-[11px] font-medium ${
                            student.hasPassword ? 'text-emerald-700' : 'text-slate-400'
                          }`}
                        >
                          {student.hasPassword ? 'Akun Aktif' : 'Belum Aktivasi'}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-3">
                        <AvatarCircle
                          name={student.name}
                          src={student.avatarUrl}
                          size="sm"
                        />
                        <div className="min-w-0">
                          <button
                            type="button"
                            onClick={() => onSelectStudent(student)}
                            className="font-medium text-slate-900 hover:text-blue-600 text-left block truncate"
                          >
                            {student.name}
                          </button>
                          {student.role && (
                            <p className="mt-0.5 text-xs font-medium text-blue-700">
                              {student.role}
                            </p>
                          )}
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600">
                      {student.gender === 'L' ? 'Laki-laki' : 'Perempuan'}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-slate-600 tabular-nums">
                      {student.phone || '—'}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-slate-600 tabular-nums">
                      {student.parentPhone || '—'}
                    </td>
                    <td className="px-5 py-3 text-right">
                      <div className="inline-flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => onSelectStudent(student)}
                          className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                        >
                          Detail
                        </button>
                        {isAdmin && (
                          <>
                            <button
                              type="button"
                              onClick={() => openEditStudentModal(student)}
                              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 hover:text-slate-900"
                              title="Ubah data & foto siswa"
                              aria-label={`Ubah data ${student.name}`}
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteStudent(student)}
                              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-400 hover:bg-red-50 hover:text-red-600 hover:border-red-200"
                              title="Hapus siswa"
                              aria-label={`Hapus ${student.name}`}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {filteredStudents.length > visibleLimit && (
          <div className="border-t border-slate-200 bg-slate-50/60 px-6 py-3 text-center">
            <button
              type="button"
              onClick={() => setVisibleLimit((n) => n + 40)}
              className="rounded-lg border border-slate-200 bg-white px-4 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Tampilkan {Math.min(40, filteredStudents.length - visibleLimit)} siswa lainnya (
              {filteredStudents.length - visibleLimit} tersisa)
            </button>
          </div>
        )}
      </section>

      {/* Edit Class Modal */}
      {isAdmin && showClassModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => setShowClassModal(false)}
        >
          <div
            className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-lg"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
              <h3 className="font-display text-base font-semibold text-slate-900">
                Edit Data & Identitas Kelas
              </h3>
              <button
                type="button"
                onClick={() => setShowClassModal(false)}
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-500 hover:bg-slate-100"
                aria-label="Tutup modal data kelas"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSaveClass} className="p-6 space-y-4">
              <AvatarPicker
                name={clsTeacher || 'Wali Kelas'}
                value={clsTeacherAvatar}
                onChange={setClsTeacherAvatar}
                label="Foto Profil Wali Kelas"
              />

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">
                    Nama Kelas
                  </label>
                  <input
                    type="text"
                    value={clsName}
                    onChange={(e) => setClsName(e.target.value)}
                    required
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">
                    Tahun Ajaran
                  </label>
                  <input
                    type="text"
                    value={clsYear}
                    onChange={(e) => setClsYear(e.target.value)}
                    required
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Nama Sekolah
                </label>
                <input
                  type="text"
                  value={clsSchool}
                  onChange={(e) => setClsSchool(e.target.value)}
                  required
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">
                    Nama Wali Kelas
                  </label>
                  <input
                    type="text"
                    value={clsTeacher}
                    onChange={(e) => setClsTeacher(e.target.value)}
                    required
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">
                    Nama Bendahara Kelas
                  </label>
                  <input
                    type="text"
                    value={clsTreasurer}
                    onChange={(e) => setClsTreasurer(e.target.value)}
                    required
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">
                    Nominal Kas Bulanan (Rp)
                  </label>
                  <input
                    type="number"
                    min="1000"
                    step="1000"
                    value={clsDueAmount}
                    onChange={(e) => setClsDueAmount(e.target.value)}
                    required
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-sm tabular-nums focus:border-blue-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">
                    Tanggal Jatuh Tempo
                  </label>
                  <input
                    type="number"
                    min="1"
                    max="28"
                    value={clsDueDay}
                    onChange={(e) => setClsDueDay(e.target.value)}
                    required
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-sm tabular-nums focus:border-blue-600 focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-3 border-t border-slate-200">
                <AvatarPicker
                  name="Website Icon"
                  value={clsWebsiteIcon}
                  onChange={setClsWebsiteIcon}
                  label="Icon Website (Favicon)"
                />
                <AvatarPicker
                  name="School Logo"
                  value={clsSchoolLogo}
                  onChange={setClsSchoolLogo}
                  label="Logo Sekolah"
                />
              </div>

              {classError && (
                <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700">
                  {classError}
                </p>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowClassModal(false)}
                  className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={savingClass}
                  className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-700"
                >
                  {savingClass ? 'Menyimpan...' : 'Simpan Data Kelas'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Add / Edit Student Modal */}
      {studentModalMode && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => setStudentModalMode(null)}
        >
          <div
            className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-lg"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
              <h3 className="font-display text-base font-semibold text-slate-900">
                {studentModalMode === 'add' ? 'Tambah Siswa Baru' : 'Edit Data Siswa'}
              </h3>
              <button
                type="button"
                onClick={() => setStudentModalMode(null)}
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-500 hover:bg-slate-100"
                aria-label="Tutup modal siswa"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSaveStudent} className="p-6 space-y-4">
              <AvatarPicker
                name={stName || 'Siswa'}
                value={stAvatarUrl}
                onChange={setStAvatarUrl}
                label="Foto Profil Siswa"
              />

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Nama Lengkap Siswa
                </label>
                <input
                  type="text"
                  value={stName}
                  onChange={(e) => setStName(e.target.value)}
                  placeholder="Contoh: Ardiansyah Pratama"
                  required
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">
                    No. Absen
                  </label>
                  <input
                    type="number"
                    min="1"
                    value={stAbsenNo}
                    onChange={(e) => setStAbsenNo(e.target.value)}
                    required
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-sm tabular-nums focus:border-blue-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">
                    NIS
                  </label>
                  <input
                    type="text"
                    value={stNis}
                    onChange={(e) => setStNis(e.target.value)}
                    placeholder="Otomatis jika kosong"
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-sm focus:border-blue-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">
                    Jenis Kelamin
                  </label>
                  <select
                    value={stGender}
                    onChange={(e) => setStGender(e.target.value as Gender)}
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
                  >
                    <option value="L">Laki-laki</option>
                    <option value="P">Perempuan</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Jabatan di Kelas (Opsional)
                </label>
                <select
                  value={stRole}
                  onChange={(e) => setStRole(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
                >
                  {ROLE_PRESETS.map((r) => (
                    <option key={r || 'none'} value={r}>
                      {r || 'Anggota Biasa'}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">
                    No. WhatsApp Siswa
                  </label>
                  <input
                    type="text"
                    value={stPhone}
                    onChange={(e) => setStPhone(e.target.value)}
                    placeholder="62812..."
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-sm focus:border-blue-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">
                    No. WhatsApp Orang Tua
                  </label>
                  <input
                    type="text"
                    value={stParentPhone}
                    onChange={(e) => setStParentPhone(e.target.value)}
                    placeholder="62811..."
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-sm focus:border-blue-600 focus:outline-none"
                  />
                </div>
              </div>

              {studentError && (
                <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700">
                  {studentError}
                </p>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                {isAdmin && studentModalMode === 'edit' ? (
                  <button
                    type="button"
                    disabled={resettingPassword}
                    onClick={handleResetStudentPassword}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-800 hover:bg-amber-100 disabled:opacity-60"
                  >
                    <KeyRound className="h-3.5 w-3.5" />
                    {resettingPassword ? 'Mereset...' : 'Reset Sandi Login'}
                  </button>
                ) : (
                  <span />
                )}
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setStudentModalMode(null)}
                    className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    disabled={savingStudent}
                    className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-700"
                  >
                    {savingStudent
                      ? 'Menyimpan...'
                      : studentModalMode === 'add'
                      ? 'Tambah Siswa'
                      : 'Simpan Perubahan'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {isAdmin && confirmDeleteStudent && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => setConfirmDeleteStudent(null)}
        >
          <div
            className="w-full max-w-md rounded-xl border border-slate-200 bg-white overflow-hidden p-6 space-y-4 shadow-lg"
            onClick={(e) => e.stopPropagation()}
          >
            <div>
              <h3 className="font-display text-base font-semibold text-slate-900">
                Hapus Data Siswa?
              </h3>
              <p className="mt-1.5 text-sm text-slate-600">
                Siswa <strong className="text-slate-900">{confirmDeleteStudent.name}</strong> (NIS{' '}
                {confirmDeleteStudent.nis}) beserta catatan absensi dan tagihan miliknya akan dihapus dari daftar kelas.
              </p>
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setConfirmDeleteStudent(null)}
                className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={deletingStudent}
                onClick={handleConfirmDelete}
                className="rounded-lg bg-red-600 px-4 py-2 text-xs font-medium text-white hover:bg-red-700"
              >
                {deletingStudent ? 'Menghapus...' : 'Ya, Hapus Siswa'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Excel Upload Modal */}
      {showExcelModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => setShowExcelModal(false)}
        >
          <div
            className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-lg"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
              <div className="flex items-center gap-2">
                <FileSpreadsheet className="h-5 w-5 text-emerald-600" />
                <h3 className="font-display text-base font-semibold text-slate-900">
                  Impor Data Siswa dari Excel / CSV
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowExcelModal(false)}
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-500 hover:bg-slate-100"
                aria-label="Tutup modal upload excel"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="p-6 space-y-4">
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-4 text-xs text-emerald-900 space-y-2">
                <p className="font-semibold text-emerald-950">Petunjuk Impor:</p>
                <ul className="list-disc pl-4 space-y-1 text-emerald-900">
                  <li>Unduh template file Excel terlebih dahulu untuk format kolom yang sesuai.</li>
                  <li>Kolom yang didukung: <strong>No Absen</strong>, <strong>NIS</strong>, <strong>Nama Siswa</strong>, <strong>Jenis Kelamin</strong> (L/P), <strong>Jabatan</strong>, <strong>WA Siswa</strong>, <strong>WA Orang Tua</strong>.</li>
                </ul>
                <div className="pt-1">
                  <button
                    type="button"
                    onClick={handleDownloadExcelTemplate}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-white px-3 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
                  >
                    <Download className="h-3.5 w-3.5 text-emerald-600" />
                    Unduh Template Contoh Excel (.xlsx)
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Pilih File Excel (.xlsx, .xls) atau CSV
                </label>
                <div className="flex items-center gap-3">
                  <label className="flex-1 flex flex-col items-center justify-center rounded-xl border-2 border-dashed border-slate-300 bg-slate-50 py-6 px-4 text-center cursor-pointer hover:bg-slate-100 transition-colors">
                    <Upload className="h-6 w-6 text-slate-400 mb-2" />
                    <span className="text-xs font-medium text-slate-700">
                      Klik untuk memilih file dari komputer
                    </span>
                    <span className="mt-1 text-[11px] text-slate-500">
                      Mendukung format .xlsx, .xls, dan .csv
                    </span>
                    <input
                      type="file"
                      accept=".xlsx, .xls, .csv"
                      onChange={handleFileUpload}
                      className="hidden"
                    />
                  </label>
                </div>
              </div>

              {excelError && (
                <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700">
                  {excelError}
                </p>
              )}

              {excelRows.length > 0 && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-semibold text-slate-800">
                      Pratinjau Data ({excelRows.length} siswa siap diimpor):
                    </p>
                    <span className="text-[11px] text-emerald-700 font-medium">Valid</span>
                  </div>
                  <div className="max-h-60 overflow-y-auto rounded-xl border border-slate-200">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-100 text-slate-600 sticky top-0">
                        <tr>
                          <th className="px-3 py-2">Absen</th>
                          <th className="px-3 py-2">NIS</th>
                          <th className="px-3 py-2">Nama Siswa</th>
                          <th className="px-3 py-2">L/P</th>
                          <th className="px-3 py-2">Jabatan</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200">
                        {excelRows.map((r, idx) => (
                          <tr key={idx} className="hover:bg-slate-50">
                            <td className="px-3 py-2 font-mono">{r.absenNo}</td>
                            <td className="px-3 py-2 font-mono">{r.nis}</td>
                            <td className="px-3 py-2 font-medium text-slate-900">{r.name}</td>
                            <td className="px-3 py-2">{r.gender}</td>
                            <td className="px-3 py-2 text-slate-600">{r.role || '—'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowExcelModal(false)}
                  className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  Batal
                </button>
                <button
                  type="button"
                  disabled={importingExcel || excelRows.length === 0}
                  onClick={handleImportExcelSubmit}
                  className="rounded-lg bg-emerald-600 px-4 py-2 text-xs font-medium text-white hover:bg-emerald-700 disabled:opacity-50"
                >
                  {importingExcel ? 'Mengimpor...' : `Impor ${excelRows.length} Siswa`}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
