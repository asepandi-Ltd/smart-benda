import { useMemo, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  Database,
  Eye,
  EyeOff,
  Link2,
  Lock,
  Pencil,
  Plus,
  Search,
  ShieldCheck,
  Trash2,
  Unlock,
  UserPlus,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext.tsx';
import { formatDateTimeID } from '../lib/format.ts';
import {
  activateFiscalYear,
  createFiscalYear,
  createFundingSource,
  toggleFiscalYearLock,
  toggleFundingSourceActive,
  updateFundingSource,
  updateUserAccessByBpp,
} from '../services/masterService.ts';
import {
  previewActivateFiscalYear,
  previewCreateFiscalYear,
  previewCreateUserAccount,
  previewDeleteUserAccount,
  previewToggleFiscalYearLock,
  previewUpdateUserAccess,
} from '../services/previewStore.ts';
import {
  createUserAccountByBpp,
  createUserAssignment,
  deleteUserAssignment,
  toggleUserAssignmentActive,
} from '../services/userService.ts';
import type {
  AuditLog,
  FiscalYear,
  FundingCategory,
  FundingSource,
  Profile,
  SubActivityItem,
  UserAssignment,
  UserRole,
} from '../types/smartbpp.ts';
import { Pagination } from './Pagination.tsx';

interface SettingsViewProps {
  profile: Profile;
  previewMode: boolean;
  usingLocalWorkflow?: boolean;
  fiscalYears: FiscalYear[];
  fundingSources: FundingSource[];
  subActivities: SubActivityItem[];
  profiles: Profile[];
  userAssignments: UserAssignment[];
  auditLogs: AuditLog[];
  onDataChanged: () => Promise<void>;
  onOpenSqlModal: () => void;
}

const BIDANG_SUGGESTIONS = [
  'Bidang Sumber Daya Kesehatan',
  'Bidang Pelayanan Kesehatan',
  'Bidang Kesehatan Masyarakat',
  'Bidang Pencegahan & Pengendalian Penyakit',
  'Sekretariat Dinas Kesehatan',
];

type SettingsTab = 'tahun' | 'sumber-dana' | 'pengguna' | 'penugasan' | 'audit-panduan';
const PAGE_SIZE = 8;

export function SettingsView({
  profile,
  previewMode,
  usingLocalWorkflow = false,
  fiscalYears,
  fundingSources,
  subActivities,
  profiles,
  userAssignments,
  auditLogs,
  onDataChanged,
  onOpenSqlModal,
}: SettingsViewProps) {
  const { refreshProfile } = useAuth();
  const isBpp = profile.role === 'BPP';
  const [activeTab, setActiveTab] = useState<SettingsTab>('tahun');
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null,
  );
  const [submitting, setSubmitting] = useState(false);

  // Pencarian, filter & pagination
  const [userSearch, setUserSearch] = useState('');
  const [userRoleFilter, setUserRoleFilter] = useState<'all' | UserRole>('all');
  const [assignSearch, setAssignSearch] = useState('');
  const [auditSearch, setAuditSearch] = useState('');
  const [auditModuleFilter, setAuditModuleFilter] = useState('all');

  const [pageUsers, setPageUsers] = useState(1);
  const [pageAssign, setPageAssign] = useState(1);
  const [pageAudit, setPageAudit] = useState(1);

  // State Form Tahun Anggaran
  const [newYear, setNewYear] = useState(String(new Date().getFullYear()));
  const [newYearDesc, setNewYearDesc] = useState('APBD Murni Dinas Kesehatan');
  const [newYearActive, setNewYearActive] = useState(fiscalYears.length === 0);

  // State Form Sumber Dana
  const [editingSource, setEditingSource] = useState<FundingSource | null>(null);
  const [sourceCode, setSourceCode] = useState('');
  const [sourceName, setSourceName] = useState('');
  const [sourceCategory, setSourceCategory] = useState<FundingCategory>('APBD Murni');
  const [sourceDesc, setSourceDesc] = useState('');

  // State Tambah Akun Login
  const [createUserOpen, setCreateUserOpen] = useState(false);
  const [newUserName, setNewUserName] = useState('');
  const [newUserEmail, setNewUserEmail] = useState('');
  const [newUserPassword, setNewUserPassword] = useState('');
  const [showNewUserPassword, setShowNewUserPassword] = useState(false);
  const [newUserNip, setNewUserNip] = useState('');
  const [newUserBidang, setNewUserBidang] = useState(profile.bidang);
  const [newUserRole, setNewUserRole] = useState<UserRole>('PPTK');
  const [newUserActive, setNewUserActive] = useState(true);

  // State Edit Akun Pengguna (RBAC)
  const [editingUser, setEditingUser] = useState<Profile | null>(null);
  const [editUserEmail, setEditUserEmail] = useState('');
  const [editUserPassword, setEditUserPassword] = useState('');
  const [showEditUserPassword, setShowEditUserPassword] = useState(false);
  const [editUserName, setEditUserName] = useState('');
  const [editUserNip, setEditUserNip] = useState('');
  const [editUserBidang, setEditUserBidang] = useState('');
  const [editUserRole, setEditUserRole] = useState<UserRole>('PPTK');
  const [editUserActive, setEditUserActive] = useState(true);

  // State Penugasan PPTK
  const [assignUserId, setAssignUserId] = useState('');
  const [assignSubId, setAssignSubId] = useState('');
  const [assignFiscalYearId, setAssignFiscalYearId] = useState(
    fiscalYears.find((f) => f.is_active)?.id ?? fiscalYears[0]?.id ?? '',
  );
  const [assignNotes, setAssignNotes] = useState('');

  // Detail Audit Trail Modal (Before / After JSON)
  const [selectedAudit, setSelectedAudit] = useState<AuditLog | null>(null);

  const profileMap = useMemo(() => new Map(profiles.map((p) => [p.id, p])), [profiles]);
  const subMap = useMemo(() => new Map(subActivities.map((s) => [s.id, s])), [subActivities]);
  const yearMap = useMemo(() => new Map(fiscalYears.map((y) => [y.id, y])), [fiscalYears]);

  const pptkList = useMemo(
    () => profiles.filter((p) => p.is_active && p.role === 'PPTK'),
    [profiles],
  );

  const filteredProfiles = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    return profiles.filter((u) => {
      if (userRoleFilter !== 'all' && u.role !== userRoleFilter) return false;
      if (!q) return true;
      return (
        u.full_name.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        (u.nip ?? '').toLowerCase().includes(q)
      );
    });
  }, [profiles, userSearch, userRoleFilter]);

  const filteredAssignments = useMemo(() => {
    const q = assignSearch.trim().toLowerCase();
    return userAssignments.filter((ua) => {
      if (!q) return true;
      const u = profileMap.get(ua.user_id);
      const s = subMap.get(ua.sub_activity_id);
      return (
        (u?.full_name.toLowerCase().includes(q) ?? false) ||
        (u?.email.toLowerCase().includes(q) ?? false) ||
        (s?.code.toLowerCase().includes(q) ?? false) ||
        (s?.name.toLowerCase().includes(q) ?? false)
      );
    });
  }, [userAssignments, assignSearch, profileMap, subMap]);

  const auditModules = useMemo(() => {
    const set = new Set<string>();
    for (const log of auditLogs) {
      if (log.module) set.add(log.module);
    }
    return Array.from(set).sort();
  }, [auditLogs]);

  const filteredAuditLogs = useMemo(() => {
    const q = auditSearch.trim().toLowerCase();
    return auditLogs.filter((log) => {
      if (auditModuleFilter !== 'all' && (log.module ?? 'Umum') !== auditModuleFilter) {
        return false;
      }
      if (!q) return true;
      return (
        log.actor_email.toLowerCase().includes(q) ||
        log.action.toLowerCase().includes(q) ||
        log.summary.toLowerCase().includes(q) ||
        (log.module ?? '').toLowerCase().includes(q)
      );
    });
  }, [auditLogs, auditSearch, auditModuleFilter]);

  const paginatedUsers = useMemo(
    () => filteredProfiles.slice((pageUsers - 1) * PAGE_SIZE, pageUsers * PAGE_SIZE),
    [filteredProfiles, pageUsers],
  );
  const paginatedAssign = useMemo(
    () => filteredAssignments.slice((pageAssign - 1) * PAGE_SIZE, pageAssign * PAGE_SIZE),
    [filteredAssignments, pageAssign],
  );
  const paginatedAudit = useMemo(
    () => filteredAuditLogs.slice((pageAudit - 1) * PAGE_SIZE, pageAudit * PAGE_SIZE),
    [filteredAuditLogs, pageAudit],
  );

  const handleCreateFiscalYear = async (e: FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    const parsedYear = Number(newYear);
    if (!Number.isInteger(parsedYear) || parsedYear < 2020 || parsedYear > 2100) {
      setFeedback({ type: 'error', text: 'Tahun anggaran harus berupa angka antara 2020 s.d. 2100.' });
      return;
    }

    setSubmitting(true);
    try {
      if (previewMode) {
        previewCreateFiscalYear(profile, {
          year: parsedYear,
          description: newYearDesc,
          is_active: newYearActive,
        });
      } else {
        await createFiscalYear(profile, {
          year: parsedYear,
          description: newYearDesc,
          is_active: newYearActive,
        });
      }
      await onDataChanged();
      setNewYear(String(parsedYear + 1));
      setFeedback({ type: 'success', text: `Tahun Anggaran ${parsedYear} berhasil disimpan.` });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal menyimpan tahun anggaran.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleActivateYear = async (fy: FiscalYear) => {
    setFeedback(null);
    setSubmitting(true);
    try {
      if (previewMode) {
        previewActivateFiscalYear(profile, fy);
      } else {
        await activateFiscalYear(profile, fy);
      }
      await onDataChanged();
      setFeedback({ type: 'success', text: `Tahun Anggaran ${fy.year} kini aktif.` });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal mengaktifkan tahun anggaran.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleLockYear = async (fy: FiscalYear) => {
    setFeedback(null);
    setSubmitting(true);
    try {
      if (previewMode) {
        previewToggleFiscalYearLock(profile, fy);
      } else {
        await toggleFiscalYearLock(profile, fy);
      }
      await onDataChanged();
      setFeedback({
        type: 'success',
        text: `Tahun Anggaran ${fy.year} berhasil ${fy.is_locked ? 'dibuka kuncinya' : 'dikunci'}.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal memperbarui status kunci tahun.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveFundingSource = async (e: FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    if (!sourceCode.trim() || !sourceName.trim()) {
      setFeedback({ type: 'error', text: 'Kode dan nama sumber dana wajib diisi.' });
      return;
    }

    setSubmitting(true);
    try {
      if (editingSource) {
        await updateFundingSource(
          profile,
          editingSource.id,
          {
            code: sourceCode,
            name: sourceName,
            category: sourceCategory,
            description: sourceDesc,
          },
          editingSource,
        );
        setFeedback({ type: 'success', text: `Sumber dana ${sourceCode.toUpperCase()} diperbarui.` });
      } else {
        await createFundingSource(profile, {
          code: sourceCode,
          name: sourceName,
          category: sourceCategory,
          description: sourceDesc,
        });
        setFeedback({ type: 'success', text: `Sumber dana ${sourceCode.toUpperCase()} ditambahkan.` });
      }
      setEditingSource(null);
      setSourceCode('');
      setSourceName('');
      setSourceCategory('APBD Murni');
      setSourceDesc('');
      await onDataChanged();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal menyimpan sumber dana.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleFundingActive = async (source: FundingSource) => {
    setFeedback(null);
    setSubmitting(true);
    try {
      await toggleFundingSourceActive(profile, source);
      await onDataChanged();
      setFeedback({
        type: 'success',
        text: `Sumber dana ${source.code} sekarang ${source.is_active ? 'nonaktif' : 'aktif'}.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal mengubah status sumber dana.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const openCreateUser = () => {
    setFeedback(null);
    setNewUserName('');
    setNewUserEmail('');
    setNewUserPassword('');
    setShowNewUserPassword(false);
    setNewUserNip('');
    setNewUserBidang(profile.bidang);
    setNewUserRole('PPTK');
    setNewUserActive(true);
    setCreateUserOpen(true);
  };

  const handleCreateUserAccount = async (e: FormEvent) => {
    e.preventDefault();
    setFeedback(null);

    if (!newUserName.trim() || !newUserEmail.trim() || !newUserBidang.trim()) {
      setFeedback({ type: 'error', text: 'Nama lengkap, email login, dan bidang wajib diisi.' });
      return;
    }
    if (newUserPassword.trim().length < 6) {
      setFeedback({ type: 'error', text: 'Kata sandi awal minimal 6 karakter.' });
      return;
    }

    setSubmitting(true);
    try {
      if (previewMode) {
        const created = previewCreateUserAccount(profile, {
          email: newUserEmail,
          password: newUserPassword,
          full_name: newUserName,
          nip: newUserNip,
          role: newUserRole,
          bidang: newUserBidang,
          is_active: newUserActive,
        });
        await onDataChanged();
        setCreateUserOpen(false);
        setFeedback({
          type: 'success',
          text: `Akun ${created.full_name} (${created.email}) berhasil ditambahkan dan langsung dapat digunakan untuk login.`,
        });
      } else {
        const res = await createUserAccountByBpp(profile, {
          email: newUserEmail,
          password: newUserPassword,
          full_name: newUserName,
          nip: newUserNip,
          role: newUserRole,
          bidang: newUserBidang,
          is_active: newUserActive,
        });
        await onDataChanged();
        setCreateUserOpen(false);
        setFeedback({
          type: 'success',
          text:
            res.warning ??
            `Akun login ${newUserEmail.trim().toLowerCase()} berhasil dibuat dengan peran ${newUserRole}.`,
        });
      }
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal menambahkan akun pengguna.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const startEditUser = (target: Profile) => {
    setEditingUser(target);
    setEditUserEmail(target.email);
    setEditUserPassword('');
    setShowEditUserPassword(false);
    setEditUserName(target.full_name);
    setEditUserNip(target.nip ?? '');
    setEditUserBidang(target.bidang);
    setEditUserRole(target.role);
    setEditUserActive(target.is_active);
  };

  const handleDeleteUserAccount = async (target: Profile) => {
    if (target.id === profile.id) {
      setFeedback({
        type: 'error',
        text: 'Anda tidak dapat menghapus akun Anda sendiri yang sedang login.',
      });
      return;
    }
    const ok = window.confirm(
      `Hapus akun pengguna "${target.full_name}" (${target.email}) secara permanen?`,
    );
    if (!ok) return;
    setFeedback(null);
    setSubmitting(true);
    try {
      if (previewMode) {
        previewDeleteUserAccount(profile, target);
        await onDataChanged();
        setFeedback({
          type: 'success',
          text: `Akun pengguna ${target.full_name} (${target.email}) berhasil dihapus.`,
        });
      }
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal menghapus akun pengguna.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveUserAccess = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingUser) return;
    setFeedback(null);

    if (editingUser.id === profile.id && (!editUserActive || editUserRole !== 'BPP')) {
      setFeedback({
        type: 'error',
        text: 'Anda tidak dapat menonaktifkan akun sendiri atau menurunkan peran BPP Anda sendiri.',
      });
      return;
    }

    setSubmitting(true);
    try {
      if (previewMode) {
        previewUpdateUserAccess(profile, editingUser, {
          email: editUserEmail,
          password: editUserPassword,
          role: editUserRole,
          bidang: editUserBidang,
          is_active: editUserActive,
          full_name: editUserName,
          nip: editUserNip,
        });
      } else {
        await updateUserAccessByBpp(profile, editingUser, {
          role: editUserRole,
          bidang: editUserBidang,
          is_active: editUserActive,
          full_name: editUserName,
          nip: editUserNip,
        });
      }
      if (editingUser.id === profile.id) {
        await refreshProfile();
      }
      await onDataChanged();
      setEditingUser(null);
      setFeedback({
        type: 'success',
        text: `Akun ${previewMode ? editUserEmail.trim().toLowerCase() : editingUser.email} berhasil diperbarui.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal memperbarui akun pengguna.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleCreateAssignment = async (e: FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    const fyId = assignFiscalYearId || fiscalYears.find((f) => f.is_active)?.id || fiscalYears[0]?.id;
    if (!assignUserId || !assignSubId || !fyId) {
      setFeedback({
        type: 'error',
        text: 'Pilih PPTK, Subkegiatan, dan Tahun Anggaran terlebih dahulu.',
      });
      return;
    }

    setSubmitting(true);
    try {
      await createUserAssignment(profile, {
        user_id: assignUserId,
        sub_activity_id: assignSubId,
        fiscal_year_id: fyId,
        notes: assignNotes,
      });
      await onDataChanged();
      setAssignNotes('');
      setFeedback({ type: 'success', text: 'Penugasan PPTK ke subkegiatan berhasil disimpan.' });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal menyimpan penugasan PPTK.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleAssignment = async (ua: UserAssignment) => {
    setFeedback(null);
    setSubmitting(true);
    try {
      await toggleUserAssignmentActive(profile, ua);
      await onDataChanged();
      setFeedback({ type: 'success', text: 'Status penugasan PPTK diperbarui.' });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal memperbarui penugasan.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteAssignment = async (ua: UserAssignment) => {
    setFeedback(null);
    setSubmitting(true);
    try {
      await deleteUserAssignment(profile, ua);
      await onDataChanged();
      setFeedback({ type: 'success', text: 'Penugasan PPTK dihapus.' });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal menghapus penugasan.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header & Navigasi Tab Pengaturan */}
      <div className="flex flex-col justify-between gap-4 border-b border-slate-200 dark:border-[#2B3052] pb-5 xl:flex-row xl:items-center">
        <div>
          <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white">
            Pengaturan, Pengguna, Penugasan PPTK & Audit Trail
          </h2>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Kelola Master Tahun Anggaran, Sumber Dana, Manajemen Pengguna, Penugasan PPTK, dan
            riwayat perubahan data.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1 self-start rounded-lg bg-slate-100 dark:bg-[#252A4B] p-1">
          <button
            type="button"
            onClick={() => setActiveTab('tahun')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
              activeTab === 'tahun'
                ? 'bg-white dark:bg-[#1D213B] text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Calendar className="h-3.5 w-3.5" />
            <span>Tahun Anggaran</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('sumber-dana')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
              activeTab === 'sumber-dana'
                ? 'bg-white dark:bg-[#1D213B] text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Wallet className="h-3.5 w-3.5" />
            <span>Sumber Dana</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('pengguna')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
              activeTab === 'pengguna'
                ? 'bg-white dark:bg-[#1D213B] text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Users className="h-3.5 w-3.5" />
            <span>Manajemen Pengguna</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('penugasan')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
              activeTab === 'penugasan'
                ? 'bg-white dark:bg-[#1D213B] text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Link2 className="h-3.5 w-3.5" />
            <span>Penugasan PPTK</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('audit-panduan')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
              activeTab === 'audit-panduan'
                ? 'bg-white dark:bg-[#1D213B] text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <ShieldCheck className="h-3.5 w-3.5" />
            <span>Audit Trail & SQL</span>
          </button>
        </div>
      </div>

      {usingLocalWorkflow && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-300/60 bg-amber-50/80 px-4 py-3 text-xs text-slate-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-100">
          <span>
            {previewMode ? (
              <>
                <strong>Mode Cepat Aktif</strong> ({profile.role} · {profile.bidang}) — Data
                Database Master, LRA, BKU, dan akun lokal tersimpan otomatis di penyimpanan lokal
                browser.
              </>
            ) : (
              <>
                Tabel migrasi <strong>010 · Alur Master-LRA-BKU</strong> belum dijalankan di
                Supabase — data saat ini tersimpan aman di penyimpanan lokal browser.
              </>
            )}
          </span>
          <button
            type="button"
            onClick={onOpenSqlModal}
            className="font-semibold text-[#7C3AED] underline hover:opacity-80 dark:text-amber-200"
          >
            Lihat Skrip SQL 010
          </button>
        </div>
      )}

      {feedback && (
        <div
          className={`flex items-start justify-between gap-3 rounded-lg border px-4 py-3 text-xs ${
            feedback.type === 'success'
              ? 'border-teal-200 dark:border-teal-500/30 bg-teal-50 dark:bg-teal-500/10 text-teal-900 dark:text-teal-200'
              : 'border-red-200 dark:border-rose-500/30 bg-red-50 dark:bg-rose-500/10 text-red-800 dark:text-rose-200'
          }`}
          role="status"
        >
          <div className="flex items-start gap-2.5">
            {feedback.type === 'success' ? (
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#0D9488] dark:text-teal-400" />
            ) : (
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-600 dark:text-rose-400" />
            )}
            <span>{feedback.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {!isBpp && activeTab !== 'audit-panduan' && (
        <div className="flex items-start gap-2.5 rounded-xl border border-slate-200 dark:border-[#2B3052] bg-slate-50 dark:bg-[#171A30] px-4 py-3 text-xs text-slate-700 dark:text-slate-200">
          <Lock className="mt-0.5 h-4 w-4 shrink-0 text-[#0F2544] dark:text-violet-300" />
          <span>
            Anda masuk sebagai <strong>PPTK</strong>. Master Tahun Anggaran, Sumber Dana,
            Manajemen Pengguna, dan Penugasan PPTK bersifat baca-saja sesuai kebijakan RLS Supabase.
          </span>
        </div>
      )}

      {/* TAB 1: MASTER TAHUN ANGGARAN */}
      {activeTab === 'tahun' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {isBpp && (
            <div className="rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] p-6 lg:col-span-4">
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                Tambah Tahun Anggaran
              </h3>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Hanya satu tahun anggaran yang aktif pada satu waktu.
              </p>

              <form onSubmit={handleCreateFiscalYear} className="mt-5 space-y-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">Tahun</label>
                  <input
                    type="number"
                    min={2020}
                    max={2100}
                    required
                    value={newYear}
                    onChange={(e) => setNewYear(e.target.value)}
                    className="mt-1.5 w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 font-mono text-sm text-slate-900 dark:text-white tabular-nums outline-hidden focus:border-[#0284C7]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">Keterangan</label>
                  <input
                    type="text"
                    required
                    value={newYearDesc}
                    onChange={(e) => setNewYearDesc(e.target.value)}
                    placeholder="Contoh: APBD Tahun Anggaran 2026"
                    className="mt-1.5 w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 text-sm text-slate-900 dark:text-white outline-hidden focus:border-[#0284C7]"
                  />
                </div>
                <label className="flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-200">
                  <input
                    type="checkbox"
                    checked={newYearActive}
                    onChange={(e) => setNewYearActive(e.target.checked)}
                    className="h-4 w-4 rounded-sm border-slate-300 dark:border-[#373E6B] text-[#0284C7] dark:text-sky-400"
                  />
                  <span>Langsung jadikan Tahun Anggaran aktif</span>
                </label>

                <button
                  type="submit"
                  disabled={submitting}
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-[#0284C7] px-4 py-2.5 text-xs font-medium text-white transition-colors hover:bg-[#0369A1] disabled:opacity-60"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>{submitting ? 'Menyimpan...' : 'Simpan Tahun Anggaran'}</span>
                </button>
              </form>
            </div>
          )}

          <div
            className={`overflow-hidden rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] ${
              isBpp ? 'lg:col-span-8' : 'lg:col-span-12'
            }`}
          >
            <div className="border-b border-slate-200 dark:border-[#2B3052] px-6 py-4">
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                Daftar Tahun Anggaran
              </h3>
            </div>
            {fiscalYears.length === 0 ? (
              <div className="px-6 py-12 text-center text-xs text-slate-500 dark:text-slate-400">
                Belum ada Tahun Anggaran tersimpan di Supabase.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-[#2B3052] bg-slate-50 dark:bg-[#171A30] text-xs font-semibold text-slate-600 dark:text-slate-300">
                      <th className="px-6 py-3">Tahun</th>
                      <th className="px-4 py-3">Keterangan</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3">Kunci Periode</th>
                      {isBpp && <th className="px-6 py-3 text-right">Aksi</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-[#272D4F]">
                    {fiscalYears.map((fy) => (
                      <tr key={fy.id} className="hover:bg-slate-50/70 dark:hover:bg-[#242847]/70">
                        <td className="px-6 py-3.5 font-mono text-sm font-bold text-[#0F2544] dark:text-violet-300 tabular-nums">
                          {fy.year}
                        </td>
                        <td className="px-4 py-3.5 text-xs text-slate-700 dark:text-slate-200">{fy.description || '-'}</td>
                        <td className="px-4 py-3.5 text-xs whitespace-nowrap">
                          <span
                            className={`font-medium ${
                              fy.is_active ? 'text-[#0D9488] dark:text-teal-400' : 'text-slate-500 dark:text-slate-400'
                            }`}
                          >
                            {fy.is_active ? 'Aktif' : 'Nonaktif'}
                          </span>
                        </td>
                        <td className="px-4 py-3.5 text-xs whitespace-nowrap">
                          <span
                            className={`font-medium ${
                              fy.is_locked ? 'text-[#D97706] dark:text-amber-400' : 'text-slate-600 dark:text-slate-300'
                            }`}
                          >
                            {fy.is_locked ? 'Terkunci' : 'Terbuka'}
                          </span>
                        </td>
                        {isBpp && (
                          <td className="px-6 py-3.5 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-2">
                              {!fy.is_active && (
                                <button
                                  type="button"
                                  disabled={submitting}
                                  onClick={() => void handleActivateYear(fy)}
                                  className="rounded-md bg-[#0284C7] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#0369A1]"
                                >
                                  Aktifkan
                                </button>
                              )}
                              <button
                                type="button"
                                disabled={submitting}
                                onClick={() => void handleToggleLockYear(fy)}
                                className="inline-flex items-center gap-1 rounded-md border border-slate-200 dark:border-[#2B3052] px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#2A2F54]"
                              >
                                {fy.is_locked ? (
                                  <>
                                    <Unlock className="h-3 w-3" />
                                    <span>Buka</span>
                                  </>
                                ) : (
                                  <>
                                    <Lock className="h-3 w-3" />
                                    <span>Kunci</span>
                                  </>
                                )}
                              </button>
                            </div>
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: MASTER SUMBER DANA */}
      {activeTab === 'sumber-dana' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {isBpp && (
            <div className="rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] p-6 lg:col-span-4">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                  {editingSource ? 'Ubah Sumber Dana' : 'Tambah Sumber Dana'}
                </h3>
                {editingSource && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingSource(null);
                      setSourceCode('');
                      setSourceName('');
                      setSourceCategory('APBD Murni');
                      setSourceDesc('');
                    }}
                    className="text-xs text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-white"
                  >
                    Batal
                  </button>
                )}
              </div>

              <form onSubmit={handleSaveFundingSource} className="mt-5 space-y-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
                    Kode Sumber Dana
                  </label>
                  <input
                    type="text"
                    required
                    value={sourceCode}
                    onChange={(e) => setSourceCode(e.target.value)}
                    placeholder="Contoh: DAU, DAK-NF, PAD, DBHCHT"
                    className="mt-1.5 w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 font-mono text-xs uppercase text-slate-900 dark:text-white outline-hidden focus:border-[#0284C7]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
                    Nama Sumber Dana
                  </label>
                  <input
                    type="text"
                    required
                    value={sourceName}
                    onChange={(e) => setSourceName(e.target.value)}
                    placeholder="Contoh: Dana Alokasi Khusus Nonfisik (BOK)"
                    className="mt-1.5 w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 text-sm text-slate-900 dark:text-white outline-hidden focus:border-[#0284C7]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">Kategori APBD</label>
                  <select
                    value={sourceCategory}
                    onChange={(e) => setSourceCategory(e.target.value as FundingCategory)}
                    className="mt-1.5 w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 text-sm text-slate-900 dark:text-white outline-hidden focus:border-[#0284C7]"
                  >
                    <option value="APBD Murni">APBD Murni</option>
                    <option value="Transfer Pusat">Transfer Pusat</option>
                    <option value="BLUD">BLUD</option>
                    <option value="Lainnya">Lainnya</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">Keterangan</label>
                  <input
                    type="text"
                    value={sourceDesc}
                    onChange={(e) => setSourceDesc(e.target.value)}
                    placeholder="Catatan ringkas penggunaan dana"
                    className="mt-1.5 w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 text-sm text-slate-900 dark:text-white outline-hidden focus:border-[#0284C7]"
                  />
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-[#0284C7] px-4 py-2.5 text-xs font-medium text-white transition-colors hover:bg-[#0369A1] disabled:opacity-60"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>
                    {submitting
                      ? 'Menyimpan...'
                      : editingSource
                        ? 'Perbarui Sumber Dana'
                        : 'Simpan Sumber Dana'}
                  </span>
                </button>
              </form>
            </div>
          )}

          <div
            className={`overflow-hidden rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] ${
              isBpp ? 'lg:col-span-8' : 'lg:col-span-12'
            }`}
          >
            <div className="border-b border-slate-200 dark:border-[#2B3052] px-6 py-4">
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                Daftar Sumber Dana APBD
              </h3>
            </div>
            {fundingSources.length === 0 ? (
              <div className="px-6 py-12 text-center text-xs text-slate-500 dark:text-slate-400">
                Belum ada Sumber Dana terdaftar di Supabase.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-[#2B3052] bg-slate-50 dark:bg-[#171A30] text-xs font-semibold text-slate-600 dark:text-slate-300">
                      <th className="px-6 py-3">Kode</th>
                      <th className="px-4 py-3">Nama Sumber Dana</th>
                      <th className="px-4 py-3">Kategori</th>
                      <th className="px-4 py-3">Status</th>
                      {isBpp && <th className="px-6 py-3 text-right">Aksi</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-[#272D4F]">
                    {fundingSources.map((fs) => (
                      <tr key={fs.id} className="hover:bg-slate-50/70 dark:hover:bg-[#242847]/70">
                        <td className="px-6 py-3.5 font-mono text-xs font-bold text-[#0F2544] dark:text-violet-300">
                          {fs.code}
                        </td>
                        <td className="px-4 py-3.5">
                          <div className="text-xs font-semibold text-slate-900 dark:text-white">{fs.name}</div>
                          {fs.description && (
                            <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">{fs.description}</div>
                          )}
                        </td>
                        <td className="px-4 py-3.5 text-xs text-slate-700 dark:text-slate-200 whitespace-nowrap">
                          {fs.category}
                        </td>
                        <td className="px-4 py-3.5 text-xs whitespace-nowrap">
                          <span
                            className={`font-medium ${
                              fs.is_active ? 'text-[#0D9488] dark:text-teal-400' : 'text-slate-400'
                            }`}
                          >
                            {fs.is_active ? 'Aktif' : 'Nonaktif'}
                          </span>
                        </td>
                        {isBpp && (
                          <td className="px-6 py-3.5 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingSource(fs);
                                  setSourceCode(fs.code);
                                  setSourceName(fs.name);
                                  setSourceCategory(fs.category);
                                  setSourceDesc(fs.description ?? '');
                                }}
                                className="inline-flex items-center gap-1 rounded-md border border-slate-200 dark:border-[#2B3052] px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#2A2F54]"
                              >
                                <Pencil className="h-3 w-3" />
                                <span>Ubah</span>
                              </button>
                              <button
                                type="button"
                                disabled={submitting}
                                onClick={() => void handleToggleFundingActive(fs)}
                                className="rounded-md border border-slate-200 dark:border-[#2B3052] px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#2A2F54]"
                              >
                                {fs.is_active ? 'Nonaktifkan' : 'Aktifkan'}
                              </button>
                            </div>
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: MANAJEMEN PENGGUNA */}
      {activeTab === 'pengguna' && (
        <div className="overflow-hidden rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B]">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 dark:border-[#2B3052] px-6 py-4">
            <div>
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                Manajemen Pengguna & Kontrol Role (BPP / PPTK)
              </h3>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Pengguna tidak dapat mengubah role sendiri; hanya BPP yang berwenang menetapkan
                peran BPP atau PPTK.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <input
                  type="search"
                  value={userSearch}
                  onChange={(e) => {
                    setUserSearch(e.target.value);
                    setPageUsers(1);
                  }}
                  placeholder="Cari nama, email, atau NIP..."
                  className="w-56 rounded-lg border border-slate-200 dark:border-[#2B3052] bg-slate-50 dark:bg-[#171A30] py-1.5 pr-3 pl-8 text-xs text-slate-900 dark:text-white outline-hidden focus:border-[#0284C7] focus:bg-white dark:focus:bg-[#1D213B]"
                />
              </div>
              <select
                value={userRoleFilter}
                onChange={(e) => {
                  setUserRoleFilter(e.target.value as 'all' | UserRole);
                  setPageUsers(1);
                }}
                className="rounded-lg border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] px-3 py-1.5 text-xs text-slate-700 dark:text-slate-200 outline-hidden"
              >
                <option value="all">Semua Role</option>
                <option value="BPP">BPP</option>
                <option value="PPTK">PPTK</option>
              </select>
              {isBpp && (
                <button
                  type="button"
                  onClick={openCreateUser}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#0284C7] px-3.5 py-1.5 text-xs font-medium text-white hover:bg-[#0369A1] whitespace-nowrap shrink-0"
                >
                  <UserPlus className="h-3.5 w-3.5" />
                  <span>Tambah Akun</span>
                </button>
              )}
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 dark:border-[#2B3052] bg-slate-50 dark:bg-[#171A30] text-xs font-semibold text-slate-600 dark:text-slate-300">
                  <th className="px-6 py-3">Nama & Email</th>
                  <th className="px-4 py-3">NIP</th>
                  <th className="px-4 py-3">Bidang</th>
                  <th className="px-4 py-3">Role</th>
                  <th className="px-4 py-3">Status</th>
                  {isBpp && <th className="px-6 py-3 text-right">Aksi</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-[#272D4F]">
                {paginatedUsers.map((u) => (
                  <tr key={u.id} className="hover:bg-slate-50/70 dark:hover:bg-[#242847]/70">
                    <td className="px-6 py-3.5">
                      <div className="text-xs font-semibold text-slate-900 dark:text-white">{u.full_name}</div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">{u.email}</div>
                    </td>
                    <td className="px-4 py-3.5 font-mono text-xs text-slate-700 dark:text-slate-200 tabular-nums">
                      {u.nip || '-'}
                    </td>
                    <td className="px-4 py-3.5 text-xs text-slate-700 dark:text-slate-200">{u.bidang}</td>
                    <td className="px-4 py-3.5 text-xs font-semibold text-[#0F2544] dark:text-violet-300">{u.role}</td>
                    <td className="px-4 py-3.5 text-xs">
                      <span
                        className={`font-medium ${
                          u.is_active ? 'text-[#0D9488] dark:text-teal-400' : 'text-red-600 dark:text-rose-400'
                        }`}
                      >
                        {u.is_active ? 'Aktif' : 'Nonaktif'}
                      </span>
                    </td>
                    {isBpp && (
                      <td className="px-6 py-3.5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => startEditUser(u)}
                            className="inline-flex items-center gap-1 rounded-md border border-slate-200 dark:border-[#2B3052] px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#2A2F54]"
                          >
                            <Pencil className="h-3 w-3" />
                            <span>Edit Akun</span>
                          </button>
                          {previewMode && u.id !== profile.id && (
                            <button
                              type="button"
                              disabled={submitting}
                              onClick={() => void handleDeleteUserAccount(u)}
                              aria-label={`Hapus akun ${u.full_name}`}
                              className="inline-flex items-center gap-1 rounded-md border border-rose-200 dark:border-rose-500/30 px-2.5 py-1.5 text-xs font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-500/15 disabled:opacity-50"
                            >
                              <Trash2 className="h-3 w-3" />
                              <span>Hapus</span>
                            </button>
                          )}
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pagination
            currentPage={pageUsers}
            totalItems={filteredProfiles.length}
            pageSize={PAGE_SIZE}
            onPageChange={setPageUsers}
          />
        </div>
      )}

      {/* TAB 4: PENUGASAN PPTK */}
      {activeTab === 'penugasan' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {isBpp && (
            <div className="rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] p-6 lg:col-span-4">
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                Hubungkan PPTK ke Subkegiatan
              </h3>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Menentukan subkegiatan dan anggaran yang dapat diakses oleh akun PPTK sesuai RLS.
              </p>

              <form onSubmit={handleCreateAssignment} className="mt-5 space-y-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">Akun PPTK</label>
                  <select
                    required
                    value={assignUserId}
                    onChange={(e) => setAssignUserId(e.target.value)}
                    className="mt-1.5 w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 text-sm text-slate-900 dark:text-white outline-hidden focus:border-[#0284C7]"
                  >
                    <option value="">-- Pilih PPTK --</option>
                    {pptkList.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.full_name} ({p.email})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">Subkegiatan</label>
                  <select
                    required
                    value={assignSubId}
                    onChange={(e) => setAssignSubId(e.target.value)}
                    className="mt-1.5 w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 text-sm text-slate-900 dark:text-white outline-hidden focus:border-[#0284C7]"
                  >
                    <option value="">-- Pilih Subkegiatan --</option>
                    {subActivities.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.code} — {s.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
                    Tahun Anggaran
                  </label>
                  <select
                    required
                    value={assignFiscalYearId}
                    onChange={(e) => setAssignFiscalYearId(e.target.value)}
                    className="mt-1.5 w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 text-sm text-slate-900 dark:text-white outline-hidden focus:border-[#0284C7]"
                  >
                    {fiscalYears.map((fy) => (
                      <option key={fy.id} value={fy.id}>
                        TA {fy.year} {fy.is_active ? '(Aktif)' : ''}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
                    Nomor SK / Catatan Tugas
                  </label>
                  <input
                    type="text"
                    value={assignNotes}
                    onChange={(e) => setAssignNotes(e.target.value)}
                    placeholder="Contoh: SK Kadinkes No. 800/12/2026"
                    className="mt-1.5 w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 text-sm text-slate-900 dark:text-white outline-hidden focus:border-[#0284C7]"
                  />
                </div>

                <button
                  type="submit"
                  disabled={submitting || pptkList.length === 0 || subActivities.length === 0}
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-[#0284C7] px-4 py-2.5 text-xs font-medium text-white transition-colors hover:bg-[#0369A1] disabled:opacity-50"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>{submitting ? 'Menyimpan...' : 'Simpan Penugasan PPTK'}</span>
                </button>
              </form>
            </div>
          )}

          <div
            className={`overflow-hidden rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] ${
              isBpp ? 'lg:col-span-8' : 'lg:col-span-12'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-[#2B3052] px-6 py-4">
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                Daftar Penugasan PPTK (user_assignments)
              </h3>
              <div className="relative">
                <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <input
                  type="search"
                  value={assignSearch}
                  onChange={(e) => {
                    setAssignSearch(e.target.value);
                    setPageAssign(1);
                  }}
                  placeholder="Cari PPTK atau subkegiatan..."
                  className="w-56 rounded-lg border border-slate-200 dark:border-[#2B3052] bg-slate-50 dark:bg-[#171A30] py-1.5 pr-3 pl-8 text-xs text-slate-900 dark:text-white outline-hidden focus:border-[#0284C7] focus:bg-white dark:focus:bg-[#1D213B]"
                />
              </div>
            </div>

            {filteredAssignments.length === 0 ? (
              <div className="px-6 py-12 text-center text-xs text-slate-500 dark:text-slate-400">
                Belum ada penugasan PPTK pada tabel user_assignments.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-[#2B3052] bg-slate-50 dark:bg-[#171A30] text-xs font-semibold text-slate-600 dark:text-slate-300">
                      <th className="px-6 py-3">PPTK</th>
                      <th className="px-4 py-3">Subkegiatan</th>
                      <th className="px-4 py-3">Tahun</th>
                      <th className="px-4 py-3">Status</th>
                      {isBpp && <th className="px-6 py-3 text-right">Aksi</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-[#272D4F]">
                    {paginatedAssign.map((ua) => {
                      const u = profileMap.get(ua.user_id);
                      const sub = subMap.get(ua.sub_activity_id);
                      const fy = yearMap.get(ua.fiscal_year_id);
                      return (
                        <tr key={ua.id} className="hover:bg-slate-50/70 dark:hover:bg-[#242847]/70">
                          <td className="px-6 py-3.5">
                            <div className="text-xs font-semibold text-slate-900 dark:text-white">
                              {u ? u.full_name : ua.user_id}
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400">{u?.email ?? ''}</div>
                          </td>
                          <td className="px-4 py-3.5">
                            <div className="text-xs font-medium text-slate-900 dark:text-white">
                              {sub ? `${sub.code} · ${sub.name}` : ua.sub_activity_id}
                            </div>
                            {ua.notes && (
                              <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">{ua.notes}</div>
                            )}
                          </td>
                          <td className="px-4 py-3.5 font-mono text-xs text-slate-700 dark:text-slate-200 tabular-nums whitespace-nowrap">
                            {fy ? `TA ${fy.year}` : '-'}
                          </td>
                          <td className="px-4 py-3.5 text-xs whitespace-nowrap">
                            <span
                              className={`font-medium ${
                                ua.is_active ? 'text-[#0D9488] dark:text-teal-400' : 'text-slate-400'
                              }`}
                            >
                              {ua.is_active ? 'Aktif' : 'Nonaktif'}
                            </span>
                          </td>
                          {isBpp && (
                            <td className="px-6 py-3.5 text-right whitespace-nowrap">
                              <div className="inline-flex items-center gap-2">
                                <button
                                  type="button"
                                  disabled={submitting}
                                  onClick={() => void handleToggleAssignment(ua)}
                                  className="rounded-md border border-slate-200 dark:border-[#2B3052] px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#2A2F54]"
                                >
                                  {ua.is_active ? 'Nonaktifkan' : 'Aktifkan'}
                                </button>
                                <button
                                  type="button"
                                  disabled={submitting}
                                  onClick={() => void handleDeleteAssignment(ua)}
                                  className="inline-flex items-center gap-1 rounded-md border border-red-200 dark:border-rose-500/30 px-2 py-1.5 text-xs font-medium text-red-700 dark:text-rose-300 hover:bg-red-50 dark:hover:bg-rose-500/15"
                                  aria-label="Hapus penugasan"
                                >
                                  <Trash2 className="h-3 w-3" />
                                </button>
                              </div>
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
            <Pagination
              currentPage={pageAssign}
              totalItems={filteredAssignments.length}
              pageSize={PAGE_SIZE}
              onPageChange={setPageAssign}
            />
          </div>
        </div>
      )}

      {/* TAB 5: AUDIT TRAIL LENGKAP (BEFORE / AFTER) & PANDUAN SQL */}
      {activeTab === 'audit-panduan' && (
        <div className="space-y-6">
          <div className="flex flex-col justify-between gap-4 rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] p-5 sm:flex-row sm:items-center">
            <div>
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                Migrasi Skema & Pengujian Dua Akun (BPP & PPTK)
              </h3>
              <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
                Audit trail bersifat append-only (tidak dapat diubah oleh PPTK) dan merekam data
                sebelum serta sesudah perubahan.
              </p>
            </div>
            <button
              type="button"
              onClick={onOpenSqlModal}
              className="inline-flex items-center gap-2 rounded-lg bg-[#0F2544] dark:bg-[#7C3AED] px-4 py-2 text-xs font-medium text-white hover:bg-[#16335B] dark:hover:bg-[#6D28D9] whitespace-nowrap shrink-0"
            >
              <Database className="h-3.5 w-3.5" />
              <span>Buka Skrip SQL Fase 1 & 2</span>
            </button>
          </div>

          <div className="overflow-hidden rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B]">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-[#2B3052] px-6 py-4">
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                Riwayat Audit Trail Transaksi & Master Data
              </h3>
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                  <input
                    type="search"
                    value={auditSearch}
                    onChange={(e) => {
                      setAuditSearch(e.target.value);
                      setPageAudit(1);
                    }}
                    placeholder="Cari pengguna, aksi, atau ringkasan..."
                    className="w-60 rounded-lg border border-slate-200 dark:border-[#2B3052] bg-slate-50 dark:bg-[#171A30] py-1.5 pr-3 pl-8 text-xs text-slate-900 dark:text-white outline-hidden focus:border-[#0284C7] focus:bg-white dark:focus:bg-[#1D213B]"
                  />
                </div>
                <select
                  value={auditModuleFilter}
                  onChange={(e) => {
                    setAuditModuleFilter(e.target.value);
                    setPageAudit(1);
                  }}
                  className="rounded-lg border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] px-3 py-1.5 text-xs text-slate-700 dark:text-slate-200 outline-hidden"
                >
                  <option value="all">Semua Modul</option>
                  {auditModules.map((mod) => (
                    <option key={mod} value={mod}>
                      {mod}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {filteredAuditLogs.length === 0 ? (
              <div className="px-6 py-12 text-center text-xs text-slate-500 dark:text-slate-400">
                Belum ada riwayat audit trail sesuai filter.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-[#2B3052] bg-slate-50 dark:bg-[#171A30] text-xs font-semibold text-slate-600 dark:text-slate-300">
                      <th className="px-6 py-3">Waktu</th>
                      <th className="px-4 py-3">Pengguna</th>
                      <th className="px-4 py-3">Modul · Aktivitas</th>
                      <th className="px-4 py-3">Ringkasan Perubahan</th>
                      <th className="px-6 py-3 text-right">Perbandingan Data</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-[#272D4F]">
                    {paginatedAudit.map((log) => (
                      <tr key={log.id} className="hover:bg-slate-50/70 dark:hover:bg-[#242847]/70">
                        <td className="px-6 py-3.5 font-mono text-[11px] text-slate-600 dark:text-slate-300 tabular-nums whitespace-nowrap">
                          {formatDateTimeID(log.created_at)}
                        </td>
                        <td className="px-4 py-3.5 text-xs">
                          <div className="font-medium text-slate-900 dark:text-white">{log.actor_email}</div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">{log.actor_role}</div>
                        </td>
                        <td className="px-4 py-3.5 text-xs whitespace-nowrap">
                          <div className="font-medium text-slate-800 dark:text-slate-100">{log.module || 'Umum'}</div>
                          <div className="font-mono text-[11px] text-[#0F2544] dark:text-violet-300">{log.action}</div>
                        </td>
                        <td className="px-4 py-3.5 text-xs text-slate-700 dark:text-slate-200">{log.summary}</td>
                        <td className="px-6 py-3.5 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => setSelectedAudit(log)}
                            className="rounded-md border border-slate-200 dark:border-[#2B3052] px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#2A2F54]"
                          >
                            Sebelum / Sesudah
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <Pagination
              currentPage={pageAudit}
              totalItems={filteredAuditLogs.length}
              pageSize={PAGE_SIZE}
              onPageChange={setPageAudit}
            />
          </div>
        </div>
      )}

      {/* MODAL TAMBAH AKUN LOGIN */}
      {createUserOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] p-6 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-[#272D4F] pb-3">
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                Tambah Akun Login
              </h3>
              <button
                type="button"
                onClick={() => setCreateUserOpen(false)}
                className="rounded-md p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleCreateUserAccount} className="mt-4 space-y-3.5">
              {previewMode ? (
                <div className="rounded-lg border border-amber-300/60 bg-amber-50/80 px-3 py-2 text-[11px] leading-relaxed text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
                  Mode Lokal aktif: akun dan kata sandi yang dibuat langsung tersimpan di browser dan
                  dapat digunakan untuk login melalui tab <strong>Masuk Akun</strong> maupun{' '}
                  <strong>Demo Cepat</strong>.
                </div>
              ) : (
                <div className="rounded-lg border border-sky-200 bg-sky-50/80 px-3 py-2 text-[11px] leading-relaxed text-sky-800 dark:border-sky-500/30 dark:bg-sky-500/10 dark:text-sky-200">
                  Pendaftaran akun berjalan lewat sesi terpisah sehingga akun BPP Anda tetap masuk.
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
                  Nama Lengkap &amp; Gelar
                </label>
                <input
                  type="text"
                  required
                  value={newUserName}
                  onChange={(e) => setNewUserName(e.target.value)}
                  placeholder="Contoh: dr. Rina Kusuma"
                  className="mt-1.5 w-full rounded-lg border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#171A30] px-3 py-2 text-sm text-slate-900 dark:text-white outline-hidden focus:border-[#0284C7]"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
                  Email Login
                </label>
                <input
                  type="email"
                  required
                  value={newUserEmail}
                  onChange={(e) => setNewUserEmail(e.target.value)}
                  placeholder="nama@dinkes.go.id"
                  className="mt-1.5 w-full rounded-lg border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#171A30] px-3 py-2 text-sm text-slate-900 dark:text-white outline-hidden focus:border-[#0284C7]"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
                  Kata Sandi Awal (min. 6 karakter)
                </label>
                <div className="relative mt-1.5">
                  <input
                    type={showNewUserPassword ? 'text' : 'password'}
                    required
                    minLength={6}
                    autoComplete="new-password"
                    value={newUserPassword}
                    onChange={(e) => setNewUserPassword(e.target.value)}
                    placeholder="Minimal 6 karakter"
                    className="w-full rounded-lg border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#171A30] py-2 pr-10 pl-3 text-sm text-slate-900 dark:text-white outline-hidden focus:border-[#0284C7]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowNewUserPassword((prev) => !prev)}
                    aria-label={showNewUserPassword ? 'Sembunyikan kata sandi' : 'Lihat kata sandi'}
                    className="absolute top-1/2 right-3 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-white"
                  >
                    {showNewUserPassword ? (
                      <EyeOff className="h-4 w-4" />
                    ) : (
                      <Eye className="h-4 w-4" />
                    )}
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
                  NIP (Opsional)
                </label>
                <input
                  type="text"
                  value={newUserNip}
                  onChange={(e) => setNewUserNip(e.target.value)}
                  placeholder="198501012010011001"
                  className="mt-1.5 w-full rounded-lg border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#171A30] px-3 py-2 font-mono text-xs text-slate-900 dark:text-white outline-hidden focus:border-[#0284C7]"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
                  Bidang
                </label>
                <input
                  type="text"
                  required
                  list="settings-bidang-list"
                  value={newUserBidang}
                  onChange={(e) => setNewUserBidang(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#171A30] px-3 py-2 text-sm text-slate-900 dark:text-white outline-hidden focus:border-[#0284C7]"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
                  Role Sistem
                </label>
                <select
                  value={newUserRole}
                  onChange={(e) => setNewUserRole(e.target.value as UserRole)}
                  className="mt-1.5 w-full rounded-lg border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#171A30] px-3 py-2 text-sm text-slate-900 dark:text-white outline-hidden focus:border-[#0284C7]"
                >
                  <option value="PPTK">PPTK — Pejabat Pelaksana Teknis Kegiatan</option>
                  <option value="BPP">BPP — Bendahara Pengeluaran Pembantu</option>
                </select>
              </div>

              <label className="flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-200">
                <input
                  type="checkbox"
                  checked={newUserActive}
                  onChange={(e) => setNewUserActive(e.target.checked)}
                  className="h-4 w-4 rounded-sm border-slate-300 dark:border-[#373E6B] text-[#0284C7] dark:text-sky-400"
                />
                <span>Langsung aktifkan akun untuk masuk</span>
              </label>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setCreateUserOpen(false)}
                  className="rounded-lg border border-slate-200 dark:border-[#2B3052] px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#242847]"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="rounded-lg bg-[#0284C7] px-4 py-2 text-xs font-medium text-white hover:bg-[#0369A1] disabled:opacity-60"
                >
                  {submitting ? 'Menyimpan...' : 'Buat Akun'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL EDIT AKUN PENGGUNA */}
      {editingUser && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] p-6 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-[#272D4F] pb-3">
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                Edit Akun Pengguna
              </h3>
              <button
                type="button"
                onClick={() => setEditingUser(null)}
                className="rounded-md p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleSaveUserAccess} className="mt-4 space-y-3.5">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
                  Email Login
                </label>
                <input
                  type="email"
                  required
                  disabled={!previewMode}
                  value={editUserEmail}
                  onChange={(e) => setEditUserEmail(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#171A30] px-3 py-2 text-sm text-slate-900 dark:text-white outline-hidden focus:border-[#0284C7] disabled:bg-slate-100 disabled:text-slate-500 dark:disabled:bg-[#14172B] dark:disabled:text-slate-400"
                />
                {!previewMode && (
                  <p className="mt-1 text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
                    Perubahan email atau reset kata sandi akun lain dikelola melalui Dashboard
                    Supabase Auth demi keamanan sistem.
                  </p>
                )}
              </div>
              {previewMode && (
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
                    Kata Sandi Baru (Opsional, min. 6 karakter)
                  </label>
                  <div className="relative mt-1.5">
                    <input
                      type={showEditUserPassword ? 'text' : 'password'}
                      minLength={6}
                      autoComplete="new-password"
                      value={editUserPassword}
                      onChange={(e) => setEditUserPassword(e.target.value)}
                      placeholder="Kosongkan jika tidak ingin mengubah kata sandi"
                      className="w-full rounded-lg border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#171A30] py-2 pr-10 pl-3 text-sm text-slate-900 dark:text-white outline-hidden focus:border-[#0284C7]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowEditUserPassword((prev) => !prev)}
                      aria-label={showEditUserPassword ? 'Sembunyikan kata sandi' : 'Lihat kata sandi'}
                      className="absolute top-1/2 right-3 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-white"
                    >
                      {showEditUserPassword ? (
                        <EyeOff className="h-4 w-4" />
                      ) : (
                        <Eye className="h-4 w-4" />
                      )}
                    </button>
                  </div>
                </div>
              )}
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">Nama Lengkap</label>
                <input
                  type="text"
                  required
                  value={editUserName}
                  onChange={(e) => setEditUserName(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#171A30] px-3 py-2 text-sm text-slate-900 dark:text-white outline-hidden focus:border-[#0284C7]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">NIP</label>
                <input
                  type="text"
                  value={editUserNip}
                  onChange={(e) => setEditUserNip(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#171A30] px-3 py-2 font-mono text-xs text-slate-900 dark:text-white outline-hidden focus:border-[#0284C7]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">Bidang</label>
                <input
                  type="text"
                  required
                  list="settings-bidang-list"
                  value={editUserBidang}
                  onChange={(e) => setEditUserBidang(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#171A30] px-3 py-2 text-sm text-slate-900 dark:text-white outline-hidden focus:border-[#0284C7]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">Role Sistem</label>
                <select
                  value={editUserRole}
                  onChange={(e) => setEditUserRole(e.target.value as UserRole)}
                  className="mt-1.5 w-full rounded-lg border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#171A30] px-3 py-2 text-sm text-slate-900 dark:text-white outline-hidden focus:border-[#0284C7]"
                >
                  <option value="PPTK">PPTK — Pejabat Pelaksana Teknis Kegiatan</option>
                  <option value="BPP">BPP — Bendahara Pengeluaran Pembantu</option>
                </select>
              </div>
              <label className="flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-200">
                <input
                  type="checkbox"
                  checked={editUserActive}
                  onChange={(e) => setEditUserActive(e.target.checked)}
                  className="h-4 w-4 rounded-sm border-slate-300 dark:border-[#373E6B] text-[#0284C7] dark:text-sky-400"
                />
                <span>Pengguna aktif dan diizinkan mengakses sistem</span>
              </label>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingUser(null)}
                  className="rounded-lg border border-slate-200 dark:border-[#2B3052] px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#242847]"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="rounded-lg bg-[#0284C7] px-4 py-2 text-xs font-medium text-white hover:bg-[#0369A1] disabled:opacity-60"
                >
                  {submitting ? 'Menyimpan...' : 'Simpan Perubahan'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <datalist id="settings-bidang-list">
        {BIDANG_SUGGESTIONS.map((item) => (
          <option key={item} value={item} />
        ))}
      </datalist>

      {/* MODAL DETAIL BEFORE/AFTER AUDIT LOG */}
      {selectedAudit && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-3xl overflow-hidden rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-[#2B3052] px-6 py-4">
              <div>
                <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                  Detail Perubahan Audit Trail
                </h3>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  {selectedAudit.actor_email} · {selectedAudit.action} ·{' '}
                  {formatDateTimeID(selectedAudit.created_at)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedAudit(null)}
                className="rounded-md p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="grid grid-cols-1 gap-4 p-6 md:grid-cols-2">
              <div>
                <div className="mb-2 text-xs font-semibold text-slate-700 dark:text-slate-200">
                  Data Sebelum Perubahan
                </div>
                <pre className="max-h-72 overflow-auto rounded-lg border border-slate-200 dark:border-[#2B3052] bg-slate-50 dark:bg-[#171A30] p-3 font-mono text-[11px] text-slate-800 dark:text-slate-100">
                  {selectedAudit.before_data
                    ? JSON.stringify(selectedAudit.before_data, null, 2)
                    : 'Tidak ada (data baru)'}
                </pre>
              </div>
              <div>
                <div className="mb-2 text-xs font-semibold text-slate-700 dark:text-slate-200">
                  Data Sesudah Perubahan
                </div>
                <pre className="max-h-72 overflow-auto rounded-lg border border-slate-200 dark:border-[#2B3052] bg-slate-950 p-3 font-mono text-[11px] text-slate-100">
                  {selectedAudit.after_data
                    ? JSON.stringify(selectedAudit.after_data, null, 2)
                    : 'Tidak ada (penghapusan)'}
                </pre>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
