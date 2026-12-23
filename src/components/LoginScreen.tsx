import { useMemo, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Building2,
  CheckCircle2,
  ChevronDown,
  Database,
  Eye,
  EyeOff,
  FileCode2,
  IdCard,
  Loader2,
  Lock,
  LogOut,
  Mail,
  Moon,
  RefreshCw,
  Sun,
  User,
  UserCheck,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext.tsx';
import { useTheme } from '../contexts/ThemeContext.tsx';
import { getLocalAuthAccounts, getPreviewProfiles } from '../services/previewStore.ts';
import { SqlSetupModal } from './SqlSetupModal.tsx';

type WelcomeMode = 'login' | 'register' | 'preview';

const DEFAULT_BIDANG_OPTIONS = [
  'Bidang Sumber Daya Kesehatan',
  'Bidang Pelayanan Kesehatan',
  'Bidang Kesehatan Masyarakat',
  'Bidang Pencegahan & Pengendalian Penyakit',
  'Sekretariat Dinas Kesehatan',
];

export function LoginScreen() {
  const {
    configured,
    user,
    profile,
    schemaMissing,
    authError,
    signIn,
    signUp,
    enterPreviewAs,
    enterPreviewAsProfile,
    signOut,
    refreshProfile,
  } = useAuth();
  const { isDark, setTheme } = useTheme();

  const quickAccounts = useMemo(
    () =>
      getPreviewProfiles()
        .filter((p) => p.is_active)
        .map((p) => ({
          id: p.id,
          role: p.role,
          bidang: p.bidang,
          label: `${p.role} · ${p.full_name}`,
          subtitle:
            p.role === 'BPP'
              ? `${p.email} · Bendahara Pengeluaran Pembantu (Akses Penuh & Pembukuan)`
              : `${p.email} · Pejabat Pelaksana Teknis Kegiatan (Subkegiatan Tugas)`,
        })),
    [],
  );

  const bidangOptions = useMemo(() => {
    const unique = new Set<string>(DEFAULT_BIDANG_OPTIONS);
    for (const acc of quickAccounts) {
      if (acc.bidang.trim()) unique.add(acc.bidang.trim());
    }
    return Array.from(unique);
  }, [quickAccounts]);

  const localAccounts = useMemo(() => getLocalAuthAccounts(), []);
  const [mode, setMode] = useState<WelcomeMode>('login');
  const [selectedBidang, setSelectedBidang] = useState<string>(DEFAULT_BIDANG_OPTIONS[0]);
  const [selectedAccountId, setSelectedAccountId] = useState<string>(
    quickAccounts[0]?.id ?? '',
  );
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [nip, setNip] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [formInfo, setFormInfo] = useState<string | null>(null);
  const [sqlModalOpen, setSqlModalOpen] = useState(false);

  const selectedAccount =
    quickAccounts.find((a) => a.id === selectedAccountId) ?? quickAccounts[0];

  const switchMode = (next: WelcomeMode) => {
    setFormError(null);
    setFormInfo(null);
    setMode(next);
  };

  const handleQuickEnter = (e: FormEvent) => {
    e.preventDefault();
    if (!selectedAccount) return;
    enterPreviewAsProfile(selectedAccount.id, selectedBidang);
  };

  const handleSignIn = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setFormInfo(null);
    setSubmitting(true);
    const res = await signIn(email.trim(), password, selectedBidang);
    setSubmitting(false);
    if (res.error) {
      setFormError(res.error);
    }
  };

  const handleSignUp = async (e: FormEvent) => {
    e.preventDefault();
    if (password.length < 6) {
      setFormError('Kata sandi minimal 6 karakter.');
      return;
    }
    setFormError(null);
    setFormInfo(null);
    setSubmitting(true);
    const res = await signUp({
      email: email.trim(),
      password,
      fullName: fullName.trim(),
      nip: nip.trim(),
      bidang: selectedBidang,
    });
    setSubmitting(false);
    if (res.error) {
      setFormError(res.error);
      return;
    }
    if (res.needsEmailConfirmation) {
      setFormInfo(
        'Pendaftaran berhasil. Periksa kotak masuk email Anda untuk konfirmasi sebelum masuk.',
      );
      setPassword('');
    } else {
      setFormInfo('Akun berhasil dibuat. Mengarahkan ke aplikasi...');
    }
  };

  const displayError = formError || authError;

  return (
    <div
      className="relative flex min-h-screen flex-col items-center justify-between overflow-hidden px-4 py-8 text-slate-900 transition-colors duration-200 dark:text-white sm:px-6"
      style={{
        background: isDark
          ? 'linear-gradient(135deg, #131629 0%, #191D36 42%, #2B1F58 76%, #451B8B 100%)'
          : 'linear-gradient(135deg, #F3F5FA 0%, #ECEFFE 45%, #E8E2FD 78%, #E0F2FE 100%)',
      }}
    >
      {/* Latar Geometri Melengkung Selaras Warna Aplikasi */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
        <svg
          className="absolute top-0 right-0 h-full w-full"
          viewBox="0 0 1440 900"
          preserveAspectRatio="none"
        >
          <path
            d="M840,-40 C1060,180 1120,520 960,940 L1440,940 L1440,-40 Z"
            fill={isDark ? 'rgba(124, 58, 237, 0.14)' : 'rgba(124, 58, 237, 0.08)'}
          />
          <path
            d="M1040,-40 C1200,220 1240,560 1100,940 L1440,940 L1440,-40 Z"
            fill={isDark ? 'rgba(6, 182, 212, 0.08)' : 'rgba(6, 182, 212, 0.06)'}
          />
        </svg>

        <div
          className={`absolute -bottom-32 -left-32 h-[420px] w-[420px] rounded-full ${
            isDark ? 'bg-[#7C3AED]/12' : 'bg-[#7C3AED]/8'
          }`}
        />
        <div
          className={`absolute -bottom-24 -left-24 h-[310px] w-[310px] rounded-full ${
            isDark ? 'bg-[#9333EA]/12' : 'bg-[#9333EA]/8'
          }`}
        />
        <div
          className={`absolute -bottom-16 -left-16 h-[200px] w-[200px] rounded-full ${
            isDark ? 'bg-[#06B6D4]/14' : 'bg-[#06B6D4]/10'
          }`}
        />
      </div>

      {/* Bar Atas: Sakelar Tema Gelap / Terang Selaras Sidebar */}
      <div className="relative z-10 flex w-full max-w-5xl items-center justify-end">
        <div className="flex items-center gap-1.5 rounded-xl border border-slate-200/80 bg-white/80 p-1 shadow-xs backdrop-blur-sm dark:border-[#2B3052] dark:bg-[#1D213B]/85">
          <button
            type="button"
            onClick={() => setTheme('dark')}
            aria-label="Tema Gelap"
            className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[11px] font-medium transition-colors ${
              isDark
                ? 'bg-[#2B3052] text-amber-300'
                : 'text-slate-500 hover:text-slate-900'
            }`}
          >
            <Moon className="h-3.5 w-3.5" />
            <span>Gelap</span>
          </button>
          <button
            type="button"
            onClick={() => setTheme('light')}
            aria-label="Tema Terang"
            className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[11px] font-medium transition-colors ${
              !isDark
                ? 'bg-linear-to-r from-[#7C3AED] to-[#9333EA] text-white shadow-xs'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            <Sun className="h-3.5 w-3.5" />
            <span>Terang</span>
          </button>
        </div>
      </div>

      {/* Konten Utama Terpusat */}
      <main className="relative z-10 flex w-full max-w-[420px] flex-col items-center text-center">
        {/* Kartu Logo Kemenkes */}
        <div className="flex h-24 w-28 items-center justify-center rounded-2xl border border-slate-200/80 bg-white p-3 shadow-xl shadow-violet-950/15 dark:border-white/10 dark:shadow-black/35">
          <img
            src="/assets/aistudio/logo_kemenkes_e6b44fd4.webp"
            alt="Logo Kementerian Kesehatan Republik Indonesia"
            className="h-full w-full object-contain"
          />
        </div>

        {/* Konteks Regulasi */}
        <div className="mt-4 inline-flex items-center gap-2 rounded-lg border border-violet-200/90 bg-white/85 px-3.5 py-1 text-[11px] font-medium text-slate-700 shadow-xs backdrop-blur-xs dark:border-[#2B3052] dark:bg-[#1D213B]/90 dark:text-slate-200">
          <span className="h-1.5 w-1.5 rounded-full bg-[#06B6D4]" />
          <span>TA 2026 · PP 12/2019 &amp; Permendagri 77/2020</span>
        </div>

        {/* Judul & Subjudul Selamat Datang */}
        <h1 className="mt-3.5 font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white sm:text-[28px] [text-wrap:balance]">
          Selamat Datang di SMART BENDA
        </h1>
        <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-slate-300 sm:text-[13px]">
          Sistem Manajemen Administrasi dan Realisasi Transaksi Bendahara
        </p>

        {user && (schemaMissing || !profile) ? (
          <div className="mt-6 w-full rounded-xl border border-slate-200 bg-white/90 p-5 text-left shadow-lg shadow-violet-950/5 backdrop-blur-md dark:border-[#2B3052] dark:bg-[#1D213B]/90 dark:shadow-black/25">
            <div className="flex items-center gap-2 text-xs font-semibold text-amber-600 dark:text-amber-300">
              <Database className="h-4 w-4 shrink-0" />
              <span>
                {schemaMissing
                  ? 'Skema Database Belum Terpasang'
                  : 'Profil Pengguna Belum Tersedia'}
              </span>
            </div>
            <p className="mt-2 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
              Akun{' '}
              <span className="font-semibold text-slate-900 dark:text-white">{user.email}</span>{' '}
              {schemaMissing
                ? 'sudah terautentikasi, tetapi tabel database belum ditemukan. Jalankan migrasi SQL 001–006 atau masuk lewat Mode Demo Cepat.'
                : 'sudah terautentikasi, tetapi baris profil belum ditemukan di tabel profiles. Periksa trigger migrasi 001 atau hubungi BPP.'}
            </p>
            <div className="mt-4 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => enterPreviewAs('BPP', selectedBidang)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-linear-to-r from-[#7C3AED] to-[#9333EA] px-3.5 py-2 text-xs font-bold text-white shadow-sm shadow-violet-600/25 hover:from-[#6D28D9] hover:to-[#7E22CE]"
              >
                <span>Mode Demo Cepat</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setSqlModalOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-[#2B3052] dark:bg-[#171A30] dark:text-slate-200 dark:hover:bg-[#252A4B]"
              >
                <FileCode2 className="h-3.5 w-3.5" />
                <span>Skrip SQL</span>
              </button>
              <button
                type="button"
                onClick={() => void refreshProfile()}
                aria-label="Muat ulang profil"
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-[#2B3052] dark:bg-[#171A30] dark:text-slate-200 dark:hover:bg-[#252A4B]"
              >
                <RefreshCw className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => void signOut()}
                aria-label="Keluar"
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-[#2B3052] dark:bg-[#171A30] dark:text-slate-200 dark:hover:bg-[#252A4B]"
              >
                <LogOut className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        ) : (
          <div className="mt-6 w-full text-left">
            {/* Pengalih Mode Utama */}
            <div className="mb-4 grid grid-cols-2 gap-1 rounded-xl border border-slate-200/90 bg-white/75 p-1 backdrop-blur-sm dark:border-[#2B3052] dark:bg-[#1D213B]/80">
              <button
                type="button"
                onClick={() => switchMode('login')}
                className={`rounded-lg px-3 py-2 text-xs font-semibold transition-colors ${
                  mode === 'login' || mode === 'register'
                    ? 'bg-linear-to-r from-[#7C3AED] to-[#9333EA] text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                }`}
              >
                Masuk Akun
              </button>
              <button
                type="button"
                onClick={() => switchMode('preview')}
                className={`rounded-lg px-3 py-2 text-xs font-semibold transition-colors ${
                  mode === 'preview'
                    ? 'bg-linear-to-r from-[#7C3AED] to-[#9333EA] text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                }`}
              >
                Demo Cepat
              </button>
            </div>

            {displayError && mode !== 'preview' && (
              <div
                role="alert"
                className="mb-3 flex items-start gap-2 rounded-lg border border-rose-300/80 bg-rose-50/95 px-3.5 py-2.5 text-xs text-rose-800 dark:border-rose-500/40 dark:bg-rose-950/60 dark:text-rose-200"
              >
                <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>{displayError}</span>
              </div>
            )}

            {formInfo && mode !== 'preview' && (
              <div className="mb-3 flex items-start gap-2 rounded-lg border border-emerald-300/80 bg-emerald-50/95 px-3.5 py-2.5 text-xs text-emerald-800 dark:border-emerald-500/40 dark:bg-emerald-950/60 dark:text-emerald-200">
                <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>{formInfo}</span>
              </div>
            )}

            {mode === 'login' && (
              <form onSubmit={handleSignIn} className="space-y-3">
                {/* Pilih Bidang / Unit Kerja */}
                <div className="relative">
                  <label htmlFor="login-bidang-select" className="sr-only">
                    Pilih Bidang Dinas Kesehatan
                  </label>
                  <Building2 className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[#7C3AED] dark:text-violet-300" />
                  <select
                    id="login-bidang-select"
                    value={selectedBidang}
                    onChange={(e) => setSelectedBidang(e.target.value)}
                    className="w-full appearance-none rounded-lg border border-slate-200/90 bg-white/90 py-3 pr-10 pl-10 text-xs font-medium text-slate-800 shadow-xs backdrop-blur-sm transition-colors hover:border-violet-300 focus:border-[#7C3AED] focus:outline-none dark:border-[#2B3052] dark:bg-[#1D213B]/90 dark:text-white dark:hover:border-violet-500/60 sm:text-[13px]"
                  >
                    {bidangOptions.map((unit) => (
                      <option
                        key={unit}
                        value={unit}
                        className="bg-white text-slate-900 dark:bg-[#1D213B] dark:text-white"
                      >
                        {unit}
                      </option>
                    ))}
                  </select>
                  <ChevronDown className="pointer-events-none absolute top-1/2 right-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
                </div>

                <div className="relative">
                  <label htmlFor="auth-email" className="sr-only">
                    Username atau Email Pengguna
                  </label>
                  <Mail className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[#7C3AED] dark:text-violet-300" />
                  <input
                    id="auth-email"
                    type="text"
                    required
                    autoComplete="username"
                    placeholder="Username atau Email (mis. bpp.sdk)"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full rounded-lg border border-slate-200/90 bg-white/90 py-3 pr-4 pl-10 text-xs font-medium text-slate-800 placeholder:text-slate-400 shadow-xs backdrop-blur-sm transition-colors hover:border-violet-300 focus:border-[#7C3AED] focus:outline-none dark:border-[#2B3052] dark:bg-[#1D213B]/90 dark:text-white dark:placeholder:text-slate-400 dark:hover:border-violet-500/60 sm:text-[13px]"
                  />
                </div>

                <div className="relative">
                  <label htmlFor="auth-password" className="sr-only">
                    Kata Sandi
                  </label>
                  <Lock className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[#06B6D4] dark:text-cyan-400" />
                  <input
                    id="auth-password"
                    type={showPassword ? 'text' : 'password'}
                    required
                    autoComplete="current-password"
                    placeholder="Kata Sandi"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full rounded-lg border border-slate-200/90 bg-white/90 py-3 pr-10 pl-10 text-xs font-medium text-slate-800 placeholder:text-slate-400 shadow-xs backdrop-blur-sm transition-colors hover:border-violet-300 focus:border-[#7C3AED] focus:outline-none dark:border-[#2B3052] dark:bg-[#1D213B]/90 dark:text-white dark:placeholder:text-slate-400 dark:hover:border-violet-500/60 sm:text-[13px]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Sembunyikan kata sandi' : 'Lihat kata sandi'}
                    className="absolute top-1/2 right-3 -translate-y-1/2 text-slate-400 transition-colors hover:text-slate-700 dark:hover:text-white"
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="mt-1 flex w-full items-center justify-center gap-2 rounded-lg bg-linear-to-r from-[#7C3AED] to-[#9333EA] px-5 py-3 text-xs font-bold tracking-wider text-white uppercase shadow-lg shadow-violet-600/25 transition-all duration-150 hover:from-[#6D28D9] hover:to-[#7E22CE] disabled:cursor-not-allowed disabled:opacity-60 active:scale-[0.99] whitespace-nowrap"
                >
                  {submitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  <span>{submitting ? 'MEMVERIFIKASI...' : 'MASUK'}</span>
                </button>

                {!configured && (
                  <div className="rounded-xl border border-violet-200/80 bg-white/80 p-3 text-[11px] text-slate-700 backdrop-blur-xs dark:border-[#2B3052] dark:bg-[#1D213B]/80 dark:text-slate-300">
                    <div className="mb-1.5 font-semibold text-slate-900 dark:text-white">
                      Akun Login &amp; Password Lokal (Klik untuk isi otomatis):
                    </div>
                    <div className="space-y-1">
                      {localAccounts.map((acc) => (
                        <button
                          key={acc.id}
                          type="button"
                          onClick={() => {
                            setEmail(acc.username);
                            setPassword(acc.password);
                            setSelectedBidang(acc.bidang);
                          }}
                          className="flex w-full items-center justify-between rounded-lg border border-slate-200/70 bg-slate-50/80 px-2.5 py-1.5 text-left transition-colors hover:border-violet-300 hover:bg-violet-50/60 dark:border-[#2B3052] dark:bg-[#15182D] dark:hover:border-violet-500/50"
                        >
                          <span className="min-w-0 truncate">
                            <strong className="text-[#7C3AED] dark:text-violet-300">
                              {acc.role}
                            </strong>{' '}
                            · {acc.bidang.replace('Bidang ', '')}
                          </span>
                          <span className="ml-2 shrink-0 font-mono text-[10px] text-slate-500 dark:text-slate-400">
                            {acc.username} / {acc.password}
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <div className="flex items-center justify-between pt-1.5 text-xs font-medium">
                  <button
                    type="button"
                    onClick={() => switchMode('register')}
                    className="text-[#7C3AED] transition-colors hover:text-[#6D28D9] dark:text-violet-300 dark:hover:text-white whitespace-nowrap"
                  >
                    Daftar Akun Baru
                  </button>
                  <button
                    type="button"
                    onClick={() => setSqlModalOpen(true)}
                    className="inline-flex items-center gap-1.5 text-slate-500 transition-colors hover:text-slate-900 dark:text-slate-400 dark:hover:text-white whitespace-nowrap"
                  >
                    <FileCode2 className="h-3.5 w-3.5" />
                    <span>Skema SQL</span>
                  </button>
                </div>
              </form>
            )}

            {mode === 'register' && (
              <form onSubmit={handleSignUp} className="space-y-2.5">
                <div className="relative">
                  <label htmlFor="reg-fullname" className="sr-only">
                    Nama Lengkap
                  </label>
                  <User className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[#7C3AED] dark:text-violet-300" />
                  <input
                    id="reg-fullname"
                    type="text"
                    required
                    placeholder="Nama Lengkap & Gelar"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    className="w-full rounded-lg border border-slate-200/90 bg-white/90 py-2.5 pr-4 pl-10 text-xs font-medium text-slate-800 placeholder:text-slate-400 shadow-xs backdrop-blur-sm focus:border-[#7C3AED] focus:outline-none dark:border-[#2B3052] dark:bg-[#1D213B]/90 dark:text-white dark:placeholder:text-slate-400 sm:text-[13px]"
                  />
                </div>

                <div className="relative">
                  <label htmlFor="reg-nip" className="sr-only">
                    NIP
                  </label>
                  <IdCard className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    id="reg-nip"
                    type="text"
                    placeholder="NIP (opsional)"
                    value={nip}
                    onChange={(e) => setNip(e.target.value)}
                    className="w-full rounded-lg border border-slate-200/90 bg-white/90 py-2.5 pr-4 pl-10 text-xs font-medium text-slate-800 placeholder:text-slate-400 shadow-xs backdrop-blur-sm focus:border-[#7C3AED] focus:outline-none dark:border-[#2B3052] dark:bg-[#1D213B]/90 dark:text-white dark:placeholder:text-slate-400 sm:text-[13px]"
                  />
                </div>

                <div className="relative">
                  <label htmlFor="reg-bidang" className="sr-only">
                    Bidang
                  </label>
                  <Building2 className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[#7C3AED] dark:text-violet-300" />
                  <select
                    id="reg-bidang"
                    value={selectedBidang}
                    onChange={(e) => setSelectedBidang(e.target.value)}
                    className="w-full appearance-none rounded-lg border border-slate-200/90 bg-white/90 py-2.5 pr-10 pl-10 text-xs font-medium text-slate-800 shadow-xs backdrop-blur-sm focus:border-[#7C3AED] focus:outline-none dark:border-[#2B3052] dark:bg-[#1D213B]/90 dark:text-white sm:text-[13px]"
                  >
                    {bidangOptions.map((unit) => (
                      <option
                        key={unit}
                        value={unit}
                        className="bg-white text-slate-900 dark:bg-[#1D213B] dark:text-white"
                      >
                        {unit}
                      </option>
                    ))}
                  </select>
                  <ChevronDown className="pointer-events-none absolute top-1/2 right-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
                </div>

                <div className="relative">
                  <label htmlFor="reg-email" className="sr-only">
                    Email
                  </label>
                  <Mail className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[#7C3AED] dark:text-violet-300" />
                  <input
                    id="reg-email"
                    type="email"
                    required
                    autoComplete="email"
                    placeholder="Email (nama@dinkes.go.id)"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full rounded-lg border border-slate-200/90 bg-white/90 py-2.5 pr-4 pl-10 text-xs font-medium text-slate-800 placeholder:text-slate-400 shadow-xs backdrop-blur-sm focus:border-[#7C3AED] focus:outline-none dark:border-[#2B3052] dark:bg-[#1D213B]/90 dark:text-white dark:placeholder:text-slate-400 sm:text-[13px]"
                  />
                </div>

                <div className="relative">
                  <label htmlFor="reg-password" className="sr-only">
                    Kata Sandi
                  </label>
                  <Lock className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[#06B6D4] dark:text-cyan-400" />
                  <input
                    id="reg-password"
                    type={showPassword ? 'text' : 'password'}
                    required
                    minLength={6}
                    autoComplete="new-password"
                    placeholder="Kata Sandi (minimal 6 karakter)"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full rounded-lg border border-slate-200/90 bg-white/90 py-2.5 pr-10 pl-10 text-xs font-medium text-slate-800 placeholder:text-slate-400 shadow-xs backdrop-blur-sm focus:border-[#7C3AED] focus:outline-none dark:border-[#2B3052] dark:bg-[#1D213B]/90 dark:text-white dark:placeholder:text-slate-400 sm:text-[13px]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Sembunyikan kata sandi' : 'Lihat kata sandi'}
                    className="absolute top-1/2 right-3 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-white"
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="mt-1 flex w-full items-center justify-center gap-2 rounded-lg bg-linear-to-r from-[#7C3AED] to-[#9333EA] px-5 py-3 text-xs font-bold tracking-wider text-white uppercase shadow-lg shadow-violet-600/25 transition-all duration-150 hover:from-[#6D28D9] hover:to-[#7E22CE] disabled:cursor-not-allowed disabled:opacity-60 active:scale-[0.99] whitespace-nowrap"
                >
                  {submitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  <span>{submitting ? 'MENDAFTARKAN...' : 'DAFTAR AKUN'}</span>
                </button>

                <div className="flex items-center justify-between pt-1 text-xs font-medium">
                  <button
                    type="button"
                    onClick={() => switchMode('login')}
                    className="inline-flex items-center gap-1 text-[#7C3AED] transition-colors hover:text-[#6D28D9] dark:text-violet-300 dark:hover:text-white"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" />
                    <span>Kembali ke Login</span>
                  </button>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    Role awal: PPTK
                  </span>
                </div>
              </form>
            )}

            {mode === 'preview' && (
              <form onSubmit={handleQuickEnter} className="space-y-3">
                <div className="rounded-lg border border-amber-300/80 bg-amber-50/90 px-3.5 py-2 text-[11px] leading-relaxed text-amber-800 dark:border-amber-500/35 dark:bg-amber-950/45 dark:text-amber-200">
                  Mode Pratinjau / Simulasi (data contoh di memori). Untuk penyimpanan &amp; hak
                  akses database nyata, gunakan tab <span className="font-semibold">Masuk Akun</span>.
                </div>

                {/* Pemilihan Bidang / Unit Kerja */}
                <div className="relative">
                  <label htmlFor="welcome-bidang-select" className="sr-only">
                    Pilih Bidang Dinas Kesehatan
                  </label>
                  <Building2 className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[#7C3AED] dark:text-violet-300" />
                  <select
                    id="welcome-bidang-select"
                    value={selectedBidang}
                    onChange={(e) => setSelectedBidang(e.target.value)}
                    className="w-full appearance-none rounded-lg border border-slate-200/90 bg-white/90 py-3 pr-10 pl-10 text-xs font-medium text-slate-800 shadow-xs backdrop-blur-sm transition-colors hover:border-violet-300 focus:border-[#7C3AED] focus:outline-none dark:border-[#2B3052] dark:bg-[#1D213B]/90 dark:text-white dark:hover:border-violet-500/60 dark:focus:border-[#7C3AED] sm:text-[13px]"
                  >
                    {bidangOptions.map((unit) => (
                      <option
                        key={unit}
                        value={unit}
                        className="bg-white text-slate-900 dark:bg-[#1D213B] dark:text-white"
                      >
                        {unit}
                      </option>
                    ))}
                  </select>
                  <ChevronDown className="pointer-events-none absolute top-1/2 right-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
                </div>

                {/* Pemilihan Akun Pengguna Simulasi */}
                <div className="relative">
                  <label htmlFor="welcome-account-select" className="sr-only">
                    Pilih Akun Pengguna
                  </label>
                  <UserCheck className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[#06B6D4] dark:text-cyan-400" />
                  <select
                    id="welcome-account-select"
                    value={selectedAccount?.id ?? ''}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      setSelectedAccountId(nextId);
                      const nextAcc = quickAccounts.find((a) => a.id === nextId);
                      if (nextAcc?.bidang) {
                        setSelectedBidang(nextAcc.bidang);
                      }
                    }}
                    className="w-full appearance-none rounded-lg border border-slate-200/90 bg-white/90 py-3 pr-10 pl-10 text-xs font-medium text-slate-800 shadow-xs backdrop-blur-sm transition-colors hover:border-violet-300 focus:border-[#7C3AED] focus:outline-none dark:border-[#2B3052] dark:bg-[#1D213B]/90 dark:text-white dark:hover:border-violet-500/60 dark:focus:border-[#7C3AED] sm:text-[13px]"
                  >
                    {quickAccounts.map((acc) => (
                      <option
                        key={acc.id}
                        value={acc.id}
                        className="bg-white text-slate-900 dark:bg-[#1D213B] dark:text-white"
                      >
                        {acc.label}
                      </option>
                    ))}
                  </select>
                  <ChevronDown className="pointer-events-none absolute top-1/2 right-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
                </div>

                <div className="rounded-lg border border-slate-200/90 bg-white/75 px-3.5 py-2.5 text-[11px] leading-relaxed text-slate-600 backdrop-blur-xs dark:border-[#2B3052] dark:bg-[#1D213B]/75 dark:text-slate-300">
                  {selectedAccount?.subtitle ?? 'Belum ada akun aktif tersedia.'}
                </div>

                <button
                  type="submit"
                  className="mt-1 flex w-full items-center justify-center gap-2 rounded-lg bg-linear-to-r from-[#7C3AED] to-[#9333EA] px-5 py-3 text-xs font-bold tracking-wider text-white uppercase shadow-lg shadow-violet-600/25 transition-all duration-150 hover:from-[#6D28D9] hover:to-[#7E22CE] active:scale-[0.99] whitespace-nowrap"
                >
                  <span>MASUK DEMO SIMULASI</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>

                <div className="flex items-center justify-between pt-1.5 text-xs font-medium">
                  <button
                    type="button"
                    onClick={() => switchMode('login')}
                    className="inline-flex items-center gap-1.5 text-[#7C3AED] transition-colors hover:text-[#6D28D9] dark:text-violet-300 dark:hover:text-white whitespace-nowrap"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" />
                    <span>Login Akun Database</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setSqlModalOpen(true)}
                    className="inline-flex items-center gap-1.5 text-slate-500 transition-colors hover:text-slate-900 dark:text-slate-400 dark:hover:text-white whitespace-nowrap"
                  >
                    <FileCode2 className="h-3.5 w-3.5" />
                    <span>Skema SQL</span>
                  </button>
                </div>
              </form>
            )}
          </div>
        )}
      </main>

      {/* Footer Bawah */}
      <footer className="relative z-10 mt-8 text-center text-[11px] text-slate-500 dark:text-slate-400">
        SMART BENDA · Sistem Manajemen Administrasi dan Realisasi Transaksi Bendahara
      </footer>

      <SqlSetupModal open={sqlModalOpen} onClose={() => setSqlModalOpen(false)} />
    </div>
  );
}
