import { useMemo, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  BookMarked,
  CheckCircle2,
  FolderPlus,
  History,
  Layers,
  Pencil,
  Plus,
  Search,
  X,
} from 'lucide-react';
import { formatRupiah } from '../lib/format.ts';
import {
  createBudgetAccount,
  createBudgetDetail,
  updateBudgetAccount,
  updateBudgetDetailWithRevision,
} from '../services/budgetService.ts';
import {
  createActivity,
  createProgram,
  createSubActivity,
  updateActivity,
  updateSubActivity,
} from '../services/masterService.ts';
import type {
  ActivityItem,
  AnggaranSubMenuId,
  BudgetAccount,
  BudgetDetail,
  BudgetRevision,
  BudgetRevisionType,
  DpaImportBatch,
  ExpenseAccountCategory,
  FiscalYear,
  FundingSource,
  PptkBudgetAllocation,
  Profile,
  ProgramItem,
  SubActivityItem,
  TransactionRecord,
  UserAssignment,
} from '../types/smartbpp.ts';
import { BudgetDashboardTab } from './anggaran/BudgetDashboardTab.tsx';
import { BudgetRevisionsTab } from './anggaran/BudgetRevisionsTab.tsx';
import { DpaImportTab } from './anggaran/DpaImportTab.tsx';
import { PptkDistributionTab } from './anggaran/PptkDistributionTab.tsx';
import { Pagination } from './Pagination.tsx';

interface AnggaranViewProps {
  profile: Profile;
  previewMode: boolean;
  subMenu: AnggaranSubMenuId;
  onSelectSubMenu: (subMenu: AnggaranSubMenuId) => void;
  fiscalYears: FiscalYear[];
  activeFiscalYear: FiscalYear | null;
  fundingSources: FundingSource[];
  programs: ProgramItem[];
  activities: ActivityItem[];
  subActivities: SubActivityItem[];
  budgetAccounts: BudgetAccount[];
  budgetDetails: BudgetDetail[];
  transactions: TransactionRecord[];
  profiles: Profile[];
  userAssignments: UserAssignment[];
  dpaImportBatches: DpaImportBatch[];
  budgetRevisions: BudgetRevision[];
  pptkAllocations: PptkBudgetAllocation[];
  onDataChanged: () => Promise<void>;
}

const PAGE_SIZE = 8;

export function AnggaranView({
  profile,
  previewMode,
  subMenu,
  onSelectSubMenu,
  fiscalYears,
  activeFiscalYear,
  fundingSources,
  programs,
  activities,
  subActivities,
  budgetAccounts,
  budgetDetails,
  transactions,
  profiles,
  userAssignments,
  dpaImportBatches,
  budgetRevisions,
  pptkAllocations,
  onDataChanged,
}: AnggaranViewProps) {
  const isBpp = profile.role === 'BPP';

  const [selectedYearId, setSelectedYearId] = useState<string>(activeFiscalYear?.id ?? 'all');
  const [searchQuery, setSearchQuery] = useState('');
  const [filterSourceId, setFilterSourceId] = useState<string>('all');
  const [filterAccountCategory, setFilterAccountCategory] = useState<string>('all');
  const [pageSub, setPageSub] = useState(1);
  const [pageProg, setPageProg] = useState(1);
  const [pageAct, setPageAct] = useState(1);
  const [pageAcc, setPageAcc] = useState(1);
  const [pageDet, setPageDet] = useState(1);

  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null,
  );
  const [submitting, setSubmitting] = useState(false);

  // Modal Program
  const [programModalOpen, setProgramModalOpen] = useState(false);
  const [progYearId, setProgYearId] = useState(activeFiscalYear?.id ?? fiscalYears[0]?.id ?? '');
  const [progCode, setProgCode] = useState('');
  const [progName, setProgName] = useState('');
  const [progBidang, setProgBidang] = useState(profile.bidang);

  // Modal Kegiatan
  const [activityModalOpen, setActivityModalOpen] = useState(false);
  const [editingActivity, setEditingActivity] = useState<ActivityItem | null>(null);
  const [actProgramId, setActProgramId] = useState('');
  const [actCode, setActCode] = useState('');
  const [actName, setActName] = useState('');

  // Modal Subkegiatan
  const [subModalOpen, setSubModalOpen] = useState(false);
  const [editingSub, setEditingSub] = useState<SubActivityItem | null>(null);
  const [subActivityId, setSubActivityId] = useState('');
  const [subFundingId, setSubFundingId] = useState('');
  const [subPptkId, setSubPptkId] = useState('');
  const [subCode, setSubCode] = useState('');
  const [subName, setSubName] = useState('');
  const [subPagu, setSubPagu] = useState('');
  const [subIsActive, setSubIsActive] = useState(true);

  // Modal Rekening Belanja
  const [accountModalOpen, setAccountModalOpen] = useState(false);
  const [editingAccount, setEditingAccount] = useState<BudgetAccount | null>(null);
  const [accCode, setAccCode] = useState('');
  const [accName, setAccName] = useState('');
  const [accCategory, setAccCategory] = useState<ExpenseAccountCategory>('Belanja Barang dan Jasa');
  const [accDesc, setAccDesc] = useState('');
  const [accActive, setAccActive] = useState(true);

  // Modal Tambah Rincian Anggaran
  const [detailModalOpen, setDetailModalOpen] = useState(false);
  const [detSubId, setDetSubId] = useState('');
  const [detAccountId, setDetAccountId] = useState('');
  const [detFundingId, setDetFundingId] = useState('');
  const [detDesc, setDetDesc] = useState('');
  const [detVol, setDetVol] = useState('1');
  const [detUnit, setDetUnit] = useState('Paket');
  const [detPrice, setDetPrice] = useState('0');

  // Modal Revisi Rincian Anggaran
  const [reviseTarget, setReviseTarget] = useState<BudgetDetail | null>(null);
  const [revDesc, setRevDesc] = useState('');
  const [revVol, setRevVol] = useState('1');
  const [revUnit, setRevUnit] = useState('Paket');
  const [revPrice, setRevPrice] = useState('0');
  const [revActive, setRevActive] = useState(true);
  const [revType, setRevType] = useState<BudgetRevisionType>('PERGESERAN_PAGU');
  const [revReason, setRevReason] = useState('');

  const effectiveYearId = useMemo(() => {
    if (selectedYearId === 'all') return 'all';
    if (fiscalYears.some((fy) => fy.id === selectedYearId)) return selectedYearId;
    return activeFiscalYear?.id ?? 'all';
  }, [selectedYearId, fiscalYears, activeFiscalYear]);

  const activeFundingSources = useMemo(
    () => fundingSources.filter((fs) => fs.is_active),
    [fundingSources],
  );

  const pptkProfiles = useMemo(
    () => profiles.filter((p) => p.is_active && (p.role === 'PPTK' || p.role === 'BPP')),
    [profiles],
  );

  const yearMap = useMemo(() => new Map(fiscalYears.map((y) => [y.id, y])), [fiscalYears]);
  const programMap = useMemo(() => new Map(programs.map((p) => [p.id, p])), [programs]);
  const activityMap = useMemo(() => new Map(activities.map((a) => [a.id, a])), [activities]);
  const subMap = useMemo(() => new Map(subActivities.map((s) => [s.id, s])), [subActivities]);
  const fundingMap = useMemo(() => new Map(fundingSources.map((f) => [f.id, f])), [fundingSources]);
  const profileMap = useMemo(() => new Map(profiles.map((p) => [p.id, p])), [profiles]);
  const accountMap = useMemo(() => new Map(budgetAccounts.map((a) => [a.id, a])), [budgetAccounts]);

  const filteredPrograms = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return programs.filter((p) => {
      if (effectiveYearId !== 'all' && p.fiscal_year_id !== effectiveYearId) return false;
      if (!q) return true;
      return p.code.toLowerCase().includes(q) || p.name.toLowerCase().includes(q);
    });
  }, [programs, effectiveYearId, searchQuery]);

  const filteredActivities = useMemo(() => {
    const allowedProgIds = new Set(
      (effectiveYearId === 'all'
        ? programs
        : programs.filter((p) => p.fiscal_year_id === effectiveYearId)
      ).map((p) => p.id),
    );
    const q = searchQuery.trim().toLowerCase();
    return activities.filter((a) => {
      if (!allowedProgIds.has(a.program_id)) return false;
      if (!q) return true;
      const prog = programMap.get(a.program_id);
      return (
        a.code.toLowerCase().includes(q) ||
        a.name.toLowerCase().includes(q) ||
        (prog?.name.toLowerCase().includes(q) ?? false)
      );
    });
  }, [activities, programs, effectiveYearId, searchQuery, programMap]);

  const filteredSubActivities = useMemo(() => {
    const allowedProgIds = new Set(
      (effectiveYearId === 'all'
        ? programs
        : programs.filter((p) => p.fiscal_year_id === effectiveYearId)
      ).map((p) => p.id),
    );
    const allowedActIds = new Set(
      activities.filter((a) => allowedProgIds.has(a.program_id)).map((a) => a.id),
    );
    const q = searchQuery.trim().toLowerCase();

    return subActivities.filter((sub) => {
      if (!allowedActIds.has(sub.activity_id)) return false;
      if (filterSourceId !== 'all' && sub.funding_source_id !== filterSourceId) return false;
      if (!q) return true;
      const act = activityMap.get(sub.activity_id);
      const prog = act ? programMap.get(act.program_id) : undefined;
      return (
        sub.code.toLowerCase().includes(q) ||
        sub.name.toLowerCase().includes(q) ||
        (act?.name.toLowerCase().includes(q) ?? false) ||
        (prog?.name.toLowerCase().includes(q) ?? false)
      );
    });
  }, [
    subActivities,
    programs,
    effectiveYearId,
    activities,
    filterSourceId,
    searchQuery,
    activityMap,
    programMap,
  ]);

  const filteredAccounts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return budgetAccounts.filter((acc) => {
      if (filterAccountCategory !== 'all' && acc.expense_category !== filterAccountCategory) {
        return false;
      }
      if (!q) return true;
      return acc.code.toLowerCase().includes(q) || acc.name.toLowerCase().includes(q);
    });
  }, [budgetAccounts, filterAccountCategory, searchQuery]);

  const filteredDetails = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return budgetDetails.filter((d) => {
      if (effectiveYearId !== 'all' && d.fiscal_year_id !== effectiveYearId) return false;
      if (filterSourceId !== 'all' && d.funding_source_id !== filterSourceId) return false;
      if (!q) return true;
      const sub = subMap.get(d.sub_activity_id);
      const acc = accountMap.get(d.account_id);
      return (
        d.description.toLowerCase().includes(q) ||
        (sub?.code.toLowerCase().includes(q) ?? false) ||
        (sub?.name.toLowerCase().includes(q) ?? false) ||
        (acc?.code.toLowerCase().includes(q) ?? false)
      );
    });
  }, [budgetDetails, effectiveYearId, filterSourceId, searchQuery, subMap, accountMap]);

  const paginatedProgs = useMemo(
    () => filteredPrograms.slice((pageProg - 1) * PAGE_SIZE, pageProg * PAGE_SIZE),
    [filteredPrograms, pageProg],
  );
  const paginatedActs = useMemo(
    () => filteredActivities.slice((pageAct - 1) * PAGE_SIZE, pageAct * PAGE_SIZE),
    [filteredActivities, pageAct],
  );
  const paginatedSubs = useMemo(
    () => filteredSubActivities.slice((pageSub - 1) * PAGE_SIZE, pageSub * PAGE_SIZE),
    [filteredSubActivities, pageSub],
  );
  const paginatedAccs = useMemo(
    () => filteredAccounts.slice((pageAcc - 1) * PAGE_SIZE, pageAcc * PAGE_SIZE),
    [filteredAccounts, pageAcc],
  );
  const paginatedDetails = useMemo(
    () => filteredDetails.slice((pageDet - 1) * PAGE_SIZE, pageDet * PAGE_SIZE),
    [filteredDetails, pageDet],
  );

  const openCreateProgram = () => {
    setProgYearId(activeFiscalYear?.id ?? fiscalYears[0]?.id ?? '');
    setProgCode('');
    setProgName('');
    setProgBidang(profile.bidang);
    setProgramModalOpen(true);
  };

  const openCreateActivity = () => {
    setEditingActivity(null);
    setActProgramId(filteredPrograms[0]?.id ?? programs[0]?.id ?? '');
    setActCode('');
    setActName('');
    setActivityModalOpen(true);
  };

  const openEditActivity = (act: ActivityItem) => {
    setEditingActivity(act);
    setActProgramId(act.program_id);
    setActCode(act.code);
    setActName(act.name);
    setActivityModalOpen(true);
  };

  const openCreateSubActivity = () => {
    setEditingSub(null);
    setSubActivityId(filteredActivities[0]?.id ?? activities[0]?.id ?? '');
    setSubFundingId(activeFundingSources[0]?.id ?? '');
    setSubPptkId('');
    setSubCode('');
    setSubName('');
    setSubPagu('0');
    setSubIsActive(true);
    setSubModalOpen(true);
  };

  const openEditSubActivity = (sub: SubActivityItem) => {
    setEditingSub(sub);
    setSubActivityId(sub.activity_id);
    setSubFundingId(sub.funding_source_id);
    setSubPptkId(sub.pptk_id ?? '');
    setSubCode(sub.code);
    setSubName(sub.name);
    setSubPagu(String(sub.pagu_anggaran ?? 0));
    setSubIsActive(sub.is_active);
    setSubModalOpen(true);
  };

  const openCreateAccount = () => {
    setEditingAccount(null);
    setAccCode('');
    setAccName('');
    setAccCategory('Belanja Barang dan Jasa');
    setAccDesc('');
    setAccActive(true);
    setAccountModalOpen(true);
  };

  const openEditAccount = (acc: BudgetAccount) => {
    setEditingAccount(acc);
    setAccCode(acc.code);
    setAccName(acc.name);
    setAccCategory(acc.expense_category);
    setAccDesc(acc.description ?? '');
    setAccActive(acc.is_active);
    setAccountModalOpen(true);
  };

  const openCreateDetail = () => {
    const firstSub = filteredSubActivities[0] ?? subActivities[0];
    setDetSubId(firstSub?.id ?? '');
    setDetAccountId(budgetAccounts[0]?.id ?? '');
    setDetFundingId(firstSub?.funding_source_id ?? activeFundingSources[0]?.id ?? '');
    setDetDesc('');
    setDetVol('1');
    setDetUnit('Paket');
    setDetPrice('0');
    setDetailModalOpen(true);
  };

  const openReviseDetail = (detail: BudgetDetail) => {
    setReviseTarget(detail);
    setRevDesc(detail.description);
    setRevVol(String(detail.volume));
    setRevUnit(detail.unit);
    setRevPrice(String(detail.unit_price));
    setRevActive(detail.is_active);
    setRevType('PERGESERAN_PAGU');
    setRevReason('');
  };

  const handleSaveProgram = async (e: FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    if (!progYearId || !progCode.trim() || !progName.trim()) {
      setFeedback({ type: 'error', text: 'Tahun anggaran, kode program, dan nama program wajib diisi.' });
      return;
    }
    const targetYear = yearMap.get(progYearId);
    if (targetYear?.is_locked) {
      setFeedback({
        type: 'error',
        text: `Tahun Anggaran ${targetYear.year} sedang terkunci. Buka kunci terlebih dahulu di Pengaturan.`,
      });
      return;
    }

    setSubmitting(true);
    try {
      await createProgram(profile, {
        fiscal_year_id: progYearId,
        code: progCode,
        name: progName,
        bidang: progBidang,
      });
      await onDataChanged();
      setProgramModalOpen(false);
      setFeedback({ type: 'success', text: `Program ${progCode.trim()} berhasil disimpan ke Supabase.` });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal menyimpan Program.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveActivity = async (e: FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    if (!actProgramId || !actCode.trim() || !actName.trim()) {
      setFeedback({ type: 'error', text: 'Program induk, kode kegiatan, dan nama kegiatan wajib diisi.' });
      return;
    }

    setSubmitting(true);
    try {
      if (editingActivity) {
        await updateActivity(profile, editingActivity, { code: actCode, name: actName });
        setFeedback({ type: 'success', text: `Kegiatan ${actCode.trim()} berhasil diperbarui.` });
      } else {
        await createActivity(profile, {
          program_id: actProgramId,
          code: actCode,
          name: actName,
        });
        setFeedback({ type: 'success', text: `Kegiatan ${actCode.trim()} berhasil disimpan.` });
      }
      await onDataChanged();
      setActivityModalOpen(false);
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal menyimpan Kegiatan.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveSubActivity = async (e: FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    const parsedPagu = Number(subPagu);

    if (!subActivityId || !subFundingId || !subCode.trim() || !subName.trim()) {
      setFeedback({
        type: 'error',
        text: 'Kegiatan induk, sumber dana, kode subkegiatan, dan nama subkegiatan wajib diisi.',
      });
      return;
    }
    if (!Number.isFinite(parsedPagu) || parsedPagu < 0) {
      setFeedback({ type: 'error', text: 'Pagu anggaran harus berupa angka bernilai 0 atau lebih.' });
      return;
    }

    setSubmitting(true);
    try {
      if (editingSub) {
        await updateSubActivity(
          profile,
          editingSub.id,
          {
            funding_source_id: subFundingId,
            pptk_id: subPptkId || null,
            code: subCode,
            name: subName,
            pagu_anggaran: parsedPagu,
            is_active: subIsActive,
          },
          editingSub,
        );
        setFeedback({ type: 'success', text: `Subkegiatan ${subCode.trim()} berhasil diperbarui.` });
      } else {
        await createSubActivity(profile, {
          activity_id: subActivityId,
          funding_source_id: subFundingId,
          pptk_id: subPptkId || null,
          code: subCode,
          name: subName,
          pagu_anggaran: parsedPagu,
        });
        setFeedback({ type: 'success', text: `Subkegiatan ${subCode.trim()} berhasil ditambahkan.` });
      }
      await onDataChanged();
      setSubModalOpen(false);
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal menyimpan Subkegiatan.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveAccount = async (e: FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    if (!accCode.trim() || !accName.trim()) {
      setFeedback({ type: 'error', text: 'Kode rekening dan uraian rekening belanja wajib diisi.' });
      return;
    }
    setSubmitting(true);
    try {
      if (editingAccount) {
        await updateBudgetAccount(profile, editingAccount, {
          code: accCode,
          name: accName,
          expense_category: accCategory,
          description: accDesc,
          is_active: accActive,
        });
        setFeedback({ type: 'success', text: `Rekening ${accCode.trim()} diperbarui.` });
      } else {
        await createBudgetAccount(profile, {
          code: accCode,
          name: accName,
          expense_category: accCategory,
          description: accDesc,
        });
        setFeedback({ type: 'success', text: `Rekening ${accCode.trim()} berhasil ditambahkan.` });
      }
      await onDataChanged();
      setAccountModalOpen(false);
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal menyimpan Rekening Belanja.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveDetail = async (e: FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    const vol = Number(detVol);
    const price = Number(detPrice);
    if (!detSubId || !detAccountId || !detFundingId || !detDesc.trim()) {
      setFeedback({ type: 'error', text: 'Subkegiatan, rekening, sumber dana, dan uraian wajib diisi.' });
      return;
    }
    if (!Number.isFinite(vol) || vol <= 0 || !Number.isFinite(price) || price < 0) {
      setFeedback({ type: 'error', text: 'Volume harus lebih dari 0 dan harga satuan valid.' });
      return;
    }
    const targetYearId = activeFiscalYear?.id ?? fiscalYears[0]?.id;
    if (!targetYearId) {
      setFeedback({ type: 'error', text: 'Belum ada Tahun Anggaran tersedia.' });
      return;
    }

    setSubmitting(true);
    try {
      await createBudgetDetail(profile, {
        fiscal_year_id: targetYearId,
        sub_activity_id: detSubId,
        account_id: detAccountId,
        funding_source_id: detFundingId,
        description: detDesc,
        volume: vol,
        unit: detUnit,
        unit_price: price,
      });
      await onDataChanged();
      setDetailModalOpen(false);
      setFeedback({ type: 'success', text: 'Rincian anggaran belanja ditambahkan & riwayat versi dicatat.' });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal menyimpan rincian anggaran.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveRevision = async (e: FormEvent) => {
    e.preventDefault();
    if (!reviseTarget) return;
    setFeedback(null);
    const vol = Number(revVol);
    const price = Number(revPrice);
    if (!revDesc.trim() || !revReason.trim()) {
      setFeedback({ type: 'error', text: 'Uraian komponen dan alasan revisi wajib diisi.' });
      return;
    }
    if (!Number.isFinite(vol) || vol <= 0 || !Number.isFinite(price) || price < 0) {
      setFeedback({ type: 'error', text: 'Volume harus > 0 dan harga satuan valid.' });
      return;
    }

    setSubmitting(true);
    try {
      await updateBudgetDetailWithRevision(profile, reviseTarget, {
        description: revDesc,
        volume: vol,
        unit: revUnit,
        unit_price: price,
        is_active: revActive,
        change_type: revType,
        reason: revReason,
      });
      await onDataChanged();
      setReviseTarget(null);
      setFeedback({
        type: 'success',
        text: 'Revisi rincian anggaran berhasil disimpan dan versi riwayat baru telah dicatat.',
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal merevisi rincian anggaran.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const isMasterSubmenu =
    subMenu === 'program-kegiatan' ||
    subMenu === 'subkegiatan' ||
    subMenu === 'rekening-belanja' ||
    subMenu === 'rincian-anggaran';

  return (
    <div className="space-y-6">
      {/* Header Manajemen Anggaran */}
      <div className="border-b border-slate-200 dark:border-[#2B3052] pb-5">
        <div className="flex flex-col justify-between gap-3 lg:flex-row lg:items-center">
          <div>
            <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white">
              Manajemen Anggaran & DPA APBD
            </h2>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              {isBpp
                ? 'Monitoring realisasi pagu, import DPA multi-sheet, rincian objek belanja, distribusi PPTK, dan riwayat revisi anggaran.'
                : 'Menampilkan monitoring pagu, rincian belanja, dan distribusi subkegiatan yang ditugaskan kepada Anda melalui RLS Supabase.'}
            </p>
          </div>
          {isBpp && subMenu !== 'import-dpa' && (
            <button
              type="button"
              onClick={() => onSelectSubMenu('import-dpa')}
              className="inline-flex items-center gap-1.5 self-start rounded-lg bg-[#0F2544] dark:bg-[#7C3AED] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#16335B] dark:hover:bg-[#6D28D9] whitespace-nowrap shrink-0"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Import DPA Excel</span>
            </button>
          )}
        </div>
      </div>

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
          <button type="button" onClick={() => setFeedback(null)} className="text-slate-400">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* 1. DASHBOARD ANGGARAN */}
      {subMenu === 'dashboard-anggaran' && (
        <BudgetDashboardTab
          profile={profile}
          fiscalYears={fiscalYears}
          activeFiscalYear={activeFiscalYear}
          fundingSources={fundingSources}
          programs={programs}
          activities={activities}
          subActivities={subActivities}
          budgetAccounts={budgetAccounts}
          budgetDetails={budgetDetails}
          transactions={transactions}
          profiles={profiles}
          userAssignments={userAssignments}
        />
      )}

      {/* 2. IMPORT DPA */}
      {subMenu === 'import-dpa' && (
        <DpaImportTab
          profile={profile}
          previewMode={previewMode}
          fiscalYears={fiscalYears}
          activeFiscalYear={activeFiscalYear}
          fundingSources={fundingSources}
          subActivities={subActivities}
          budgetAccounts={budgetAccounts}
          budgetDetails={budgetDetails}
          dpaImportBatches={dpaImportBatches}
          onDataChanged={onDataChanged}
        />
      )}

      {/* 7. DISTRIBUSI ANGGARAN PPTK */}
      {subMenu === 'distribusi-pptk' && (
        <PptkDistributionTab
          profile={profile}
          fiscalYears={fiscalYears}
          activeFiscalYear={activeFiscalYear}
          subActivities={subActivities}
          fundingSources={fundingSources}
          budgetAccounts={budgetAccounts}
          budgetDetails={budgetDetails}
          transactions={transactions}
          profiles={profiles}
          userAssignments={userAssignments}
          pptkAllocations={pptkAllocations}
          onDataChanged={onDataChanged}
        />
      )}

      {/* 8. RIWAYAT PERUBAHAN ANGGARAN */}
      {subMenu === 'riwayat-perubahan' && (
        <BudgetRevisionsTab
          fiscalYears={fiscalYears}
          subActivities={subActivities}
          budgetAccounts={budgetAccounts}
          budgetRevisions={budgetRevisions}
        />
      )}

      {/* TOOLBAR MASTER (SUBMENU 3, 4, 5, 6) */}
      {isMasterSubmenu && (
        <div className="flex flex-col justify-between gap-4 rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] p-4 lg:flex-row lg:items-center">
          <div className="flex flex-wrap items-center gap-3">
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setPageProg(1);
                  setPageAct(1);
                  setPageSub(1);
                  setPageAcc(1);
                  setPageDet(1);
                }}
                placeholder="Cari kode, nama, atau uraian..."
                className="w-64 rounded-lg border border-slate-200 dark:border-[#2B3052] bg-slate-50 dark:bg-[#171A30] py-2 pr-3 pl-9 text-xs text-slate-900 dark:text-white outline-hidden focus:border-[#0284C7] focus:bg-white"
              />
            </div>

            {subMenu !== 'rekening-belanja' && (
              <select
                aria-label="Filter Tahun Anggaran"
                value={effectiveYearId}
                onChange={(e) => {
                  setSelectedYearId(e.target.value);
                  setPageProg(1);
                  setPageAct(1);
                  setPageSub(1);
                  setPageDet(1);
                }}
                className="rounded-lg border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] px-3 py-2 text-xs text-slate-700 dark:text-slate-200 outline-hidden focus:border-[#0284C7]"
              >
                <option value="all">Semua Tahun Anggaran</option>
                {fiscalYears.map((fy) => (
                  <option key={fy.id} value={fy.id}>
                    TA {fy.year} {fy.is_active ? '(Aktif)' : ''}
                  </option>
                ))}
              </select>
            )}

            {(subMenu === 'subkegiatan' || subMenu === 'rincian-anggaran') && (
              <select
                aria-label="Filter Sumber Dana"
                value={filterSourceId}
                onChange={(e) => {
                  setFilterSourceId(e.target.value);
                  setPageSub(1);
                  setPageDet(1);
                }}
                className="rounded-lg border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] px-3 py-2 text-xs text-slate-700 dark:text-slate-200 outline-hidden focus:border-[#0284C7]"
              >
                <option value="all">Semua Sumber Dana</option>
                {fundingSources.map((fs) => (
                  <option key={fs.id} value={fs.id}>
                    {fs.code} · {fs.name}
                  </option>
                ))}
              </select>
            )}

            {subMenu === 'rekening-belanja' && (
              <select
                aria-label="Filter Kategori Rekening"
                value={filterAccountCategory}
                onChange={(e) => {
                  setFilterAccountCategory(e.target.value);
                  setPageAcc(1);
                }}
                className="rounded-lg border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] px-3 py-2 text-xs text-slate-700 dark:text-slate-200 outline-hidden focus:border-[#0284C7]"
              >
                <option value="all">Semua Kategori Belanja</option>
                <option value="Belanja Pegawai">Belanja Pegawai</option>
                <option value="Belanja Barang dan Jasa">Belanja Barang dan Jasa</option>
                <option value="Belanja Modal">Belanja Modal</option>
                <option value="Perjalanan Dinas">Perjalanan Dinas</option>
                <option value="Lainnya">Lainnya</option>
              </select>
            )}
          </div>

          {isBpp && (
            <div className="flex flex-wrap items-center gap-2">
              {subMenu === 'program-kegiatan' && (
                <>
                  <button
                    type="button"
                    onClick={openCreateProgram}
                    disabled={fiscalYears.length === 0}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#242847] disabled:opacity-50 whitespace-nowrap shrink-0"
                  >
                    <FolderPlus className="h-3.5 w-3.5 text-[#0F2544] dark:text-violet-300" />
                    <span>Tambah Program</span>
                  </button>
                  <button
                    type="button"
                    onClick={openCreateActivity}
                    disabled={programs.length === 0}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#0284C7] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#0369A1] disabled:opacity-50 whitespace-nowrap shrink-0"
                  >
                    <Layers className="h-3.5 w-3.5" />
                    <span>Tambah Kegiatan</span>
                  </button>
                </>
              )}
              {subMenu === 'subkegiatan' && (
                <button
                  type="button"
                  onClick={openCreateSubActivity}
                  disabled={activities.length === 0 || activeFundingSources.length === 0}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#0284C7] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#0369A1] disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Tambah Subkegiatan</span>
                </button>
              )}
              {subMenu === 'rekening-belanja' && (
                <button
                  type="button"
                  onClick={openCreateAccount}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#0284C7] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#0369A1] whitespace-nowrap shrink-0"
                >
                  <BookMarked className="h-3.5 w-3.5" />
                  <span>Tambah Rekening Belanja</span>
                </button>
              )}
              {subMenu === 'rincian-anggaran' && (
                <button
                  type="button"
                  onClick={openCreateDetail}
                  disabled={subActivities.length === 0 || budgetAccounts.length === 0}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#0284C7] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#0369A1] disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Tambah Rincian DPA</span>
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {/* 3. DATA PROGRAM DAN KEGIATAN */}
      {subMenu === 'program-kegiatan' && (
        <div className="space-y-6">
          <div className="overflow-hidden rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B]">
            <div className="border-b border-slate-200 dark:border-[#2B3052] px-6 py-4">
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                Data Master Program ({filteredPrograms.length})
              </h3>
            </div>
            {filteredPrograms.length === 0 ? (
              <div className="px-6 py-10 text-center text-xs text-slate-500 dark:text-slate-400">
                Belum ada Program terdaftar sesuai filter tahun anggaran.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-[#2B3052] bg-slate-50 dark:bg-[#171A30] text-xs font-semibold text-slate-600 dark:text-slate-300">
                      <th className="px-6 py-3">Kode Program</th>
                      <th className="px-4 py-3">Nama Program</th>
                      <th className="px-4 py-3">Bidang</th>
                      <th className="px-6 py-3">Tahun</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-[#272D4F]">
                    {paginatedProgs.map((prog) => {
                      const fy = yearMap.get(prog.fiscal_year_id);
                      return (
                        <tr key={prog.id} className="hover:bg-slate-50/70 dark:hover:bg-[#242847]/70">
                          <td className="px-6 py-3.5 font-mono text-xs font-semibold text-[#0F2544] dark:text-violet-300 tabular-nums whitespace-nowrap">
                            {prog.code}
                          </td>
                          <td className="px-4 py-3.5 text-xs font-medium text-slate-900 dark:text-white">
                            {prog.name}
                          </td>
                          <td className="px-4 py-3.5 text-xs text-slate-600 dark:text-slate-300">{prog.bidang}</td>
                          <td className="px-6 py-3.5 font-mono text-xs text-slate-700 dark:text-slate-200 tabular-nums whitespace-nowrap">
                            {fy ? `TA ${fy.year}` : '-'}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
            <Pagination
              currentPage={pageProg}
              totalItems={filteredPrograms.length}
              pageSize={PAGE_SIZE}
              onPageChange={setPageProg}
            />
          </div>

          <div className="overflow-hidden rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B]">
            <div className="border-b border-slate-200 dark:border-[#2B3052] px-6 py-4">
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                Data Master Kegiatan ({filteredActivities.length})
              </h3>
            </div>
            {filteredActivities.length === 0 ? (
              <div className="px-6 py-10 text-center text-xs text-slate-500 dark:text-slate-400">
                Belum ada Kegiatan terdaftar sesuai filter tahun anggaran.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-[#2B3052] bg-slate-50 dark:bg-[#171A30] text-xs font-semibold text-slate-600 dark:text-slate-300">
                      <th className="px-6 py-3">Kode Kegiatan</th>
                      <th className="px-4 py-3">Nama Kegiatan</th>
                      <th className="px-4 py-3">Program Induk</th>
                      <th className="px-4 py-3">Tahun</th>
                      {isBpp && <th className="px-6 py-3 text-right">Aksi</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-[#272D4F]">
                    {paginatedActs.map((act) => {
                      const prog = programMap.get(act.program_id);
                      const fy = prog ? yearMap.get(prog.fiscal_year_id) : undefined;
                      return (
                        <tr key={act.id} className="hover:bg-slate-50/70 dark:hover:bg-[#242847]/70">
                          <td className="px-6 py-3.5 font-mono text-xs font-semibold text-[#0F2544] dark:text-violet-300 tabular-nums whitespace-nowrap">
                            {act.code}
                          </td>
                          <td className="px-4 py-3.5 text-xs font-medium text-slate-900 dark:text-white">
                            {act.name}
                          </td>
                          <td className="px-4 py-3.5 text-xs text-slate-600 dark:text-slate-300">
                            {prog ? `${prog.code} · ${prog.name}` : '-'}
                          </td>
                          <td className="px-4 py-3.5 font-mono text-xs text-slate-700 dark:text-slate-200 tabular-nums whitespace-nowrap">
                            {fy ? `TA ${fy.year}` : '-'}
                          </td>
                          {isBpp && (
                            <td className="px-6 py-3.5 text-right whitespace-nowrap">
                              <button
                                type="button"
                                onClick={() => openEditActivity(act)}
                                className="inline-flex items-center gap-1 rounded-md border border-slate-200 dark:border-[#2B3052] px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#2A2F54]"
                              >
                                <Pencil className="h-3 w-3" />
                                <span>Ubah</span>
                              </button>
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
              currentPage={pageAct}
              totalItems={filteredActivities.length}
              pageSize={PAGE_SIZE}
              onPageChange={setPageAct}
            />
          </div>
        </div>
      )}

      {/* 4. DATA SUBKEGIATAN */}
      {subMenu === 'subkegiatan' && (
        <div className="overflow-hidden rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B]">
          <div className="border-b border-slate-200 dark:border-[#2B3052] px-6 py-4">
            <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
              Data Subkegiatan & Penanggung Jawab PPTK
            </h3>
          </div>
          {filteredSubActivities.length === 0 ? (
            <div className="px-6 py-12 text-center text-xs text-slate-500 dark:text-slate-400">
              Belum ada data Subkegiatan sesuai filter saat ini.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-[#2B3052] bg-slate-50 dark:bg-[#171A30] text-xs font-semibold text-slate-600 dark:text-slate-300">
                    <th className="px-6 py-3">Kode Subkegiatan</th>
                    <th className="px-4 py-3">Subkegiatan / Hierarki</th>
                    <th className="px-4 py-3">Sumber Dana</th>
                    <th className="px-4 py-3">PPTK Utama</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3 text-right">Pagu DPA</th>
                    {isBpp && <th className="px-6 py-3 text-right">Aksi</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-[#272D4F]">
                  {paginatedSubs.map((sub) => {
                    const act = activityMap.get(sub.activity_id);
                    const prog = act ? programMap.get(act.program_id) : undefined;
                    const fy = prog ? yearMap.get(prog.fiscal_year_id) : undefined;
                    const fs = fundingMap.get(sub.funding_source_id);
                    const pptk = sub.pptk_id ? profileMap.get(sub.pptk_id) : undefined;

                    return (
                      <tr key={sub.id} className="hover:bg-slate-50/70 dark:hover:bg-[#242847]/70">
                        <td className="px-6 py-3.5 align-top font-mono text-xs font-semibold text-[#0F2544] dark:text-violet-300 tabular-nums whitespace-nowrap">
                          {sub.code}
                        </td>
                        <td className="px-4 py-3.5 align-top">
                          <div className="text-xs font-semibold text-slate-900 dark:text-white">{sub.name}</div>
                          <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                            {fy ? `TA ${fy.year}` : ''}
                            {prog ? ` · ${prog.code} ${prog.name}` : ''}
                            {act ? ` · ${act.code} ${act.name}` : ''}
                          </div>
                        </td>
                        <td className="px-4 py-3.5 align-top text-xs text-slate-700 dark:text-slate-200 whitespace-nowrap">
                          {fs ? `${fs.code} · ${fs.name}` : '-'}
                        </td>
                        <td className="px-4 py-3.5 align-top text-xs text-slate-700 dark:text-slate-200">
                          {pptk ? pptk.full_name : <span className="text-[#D97706] dark:text-amber-400">Belum ditunjuk</span>}
                        </td>
                        <td className="px-4 py-3.5 align-top text-xs whitespace-nowrap">
                          <span
                            className={`font-medium ${
                              sub.is_active ? 'text-[#0D9488] dark:text-teal-400' : 'text-slate-400'
                            }`}
                          >
                            {sub.is_active ? 'Aktif' : 'Nonaktif'}
                          </span>
                        </td>
                        <td className="px-4 py-3.5 align-top text-right font-mono text-xs font-semibold text-slate-900 dark:text-white tabular-nums whitespace-nowrap">
                          {formatRupiah(sub.pagu_anggaran)}
                        </td>
                        {isBpp && (
                          <td className="px-6 py-3.5 align-top text-right whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => openEditSubActivity(sub)}
                              className="inline-flex items-center gap-1 rounded-md border border-slate-200 dark:border-[#2B3052] px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#2A2F54]"
                            >
                              <Pencil className="h-3 w-3" />
                              <span>Ubah</span>
                            </button>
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
            currentPage={pageSub}
            totalItems={filteredSubActivities.length}
            pageSize={PAGE_SIZE}
            onPageChange={setPageSub}
          />
        </div>
      )}

      {/* 5. REKENING BELANJA */}
      {subMenu === 'rekening-belanja' && (
        <div className="overflow-hidden rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B]">
          <div className="border-b border-slate-200 dark:border-[#2B3052] px-6 py-4">
            <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
              Master Rekening Belanja (Sub Rincian Objek)
            </h3>
          </div>
          {filteredAccounts.length === 0 ? (
            <div className="px-6 py-12 text-center text-xs text-slate-500 dark:text-slate-400">
              Belum ada kode rekening belanja terdaftar.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-[#2B3052] bg-slate-50 dark:bg-[#171A30] text-xs font-semibold text-slate-600 dark:text-slate-300">
                    <th className="px-6 py-3">Kode Rekening</th>
                    <th className="px-4 py-3">Uraian Rekening</th>
                    <th className="px-4 py-3">Kategori Belanja</th>
                    <th className="px-4 py-3">Status</th>
                    {isBpp && <th className="px-6 py-3 text-right">Aksi</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-[#272D4F]">
                  {paginatedAccs.map((acc) => (
                    <tr key={acc.id} className="hover:bg-slate-50/70 dark:hover:bg-[#242847]/70">
                      <td className="px-6 py-3.5 font-mono text-xs font-semibold text-[#0F2544] dark:text-violet-300 tabular-nums whitespace-nowrap">
                        {acc.code}
                      </td>
                      <td className="px-4 py-3.5">
                        <div className="text-xs font-medium text-slate-900 dark:text-white">{acc.name}</div>
                        {acc.description && (
                          <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">{acc.description}</div>
                        )}
                      </td>
                      <td className="px-4 py-3.5 text-xs text-slate-700 dark:text-slate-200 whitespace-nowrap">
                        {acc.expense_category}
                      </td>
                      <td className="px-4 py-3.5 text-xs whitespace-nowrap">
                        <span
                          className={`font-medium ${
                            acc.is_active ? 'text-[#0D9488] dark:text-teal-400' : 'text-slate-400'
                          }`}
                        >
                          {acc.is_active ? 'Aktif' : 'Nonaktif'}
                        </span>
                      </td>
                      {isBpp && (
                        <td className="px-6 py-3.5 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => openEditAccount(acc)}
                            className="inline-flex items-center gap-1 rounded-md border border-slate-200 dark:border-[#2B3052] px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#2A2F54]"
                          >
                            <Pencil className="h-3 w-3" />
                            <span>Ubah</span>
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <Pagination
            currentPage={pageAcc}
            totalItems={filteredAccounts.length}
            pageSize={PAGE_SIZE}
            onPageChange={setPageAcc}
          />
        </div>
      )}

      {/* 6. RINCIAN ANGGARAN */}
      {subMenu === 'rincian-anggaran' && (
        <div className="overflow-hidden rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B]">
          <div className="border-b border-slate-200 dark:border-[#2B3052] px-6 py-4">
            <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
              Rincian Anggaran DPA per Subkegiatan & Rekening
            </h3>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Setiap revisi pagu mempertahankan histori versi di Riwayat Perubahan Anggaran tanpa
              menghapus transaksi yang sudah berjalan.
            </p>
          </div>
          {filteredDetails.length === 0 ? (
            <div className="px-6 py-12 text-center text-xs text-slate-500 dark:text-slate-400">
              Belum ada rincian anggaran sesuai filter saat ini. Gunakan Import DPA Excel atau
              tombol Tambah Rincian DPA.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-[#2B3052] bg-slate-50 dark:bg-[#171A30] text-xs font-semibold text-slate-600 dark:text-slate-300">
                    <th className="px-6 py-3">Subkegiatan</th>
                    <th className="px-4 py-3">Rekening & Sumber Dana</th>
                    <th className="px-4 py-3">Uraian Objek Belanja</th>
                    <th className="px-4 py-3 text-right">Vol · Satuan</th>
                    <th className="px-4 py-3 text-right">Harga Satuan</th>
                    <th className="px-4 py-3 text-right">Total Pagu</th>
                    <th className="px-4 py-3">Versi</th>
                    {isBpp && <th className="px-6 py-3 text-right">Revisi</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-[#272D4F]">
                  {paginatedDetails.map((d) => {
                    const sub = subMap.get(d.sub_activity_id);
                    const acc = accountMap.get(d.account_id);
                    const fs = fundingMap.get(d.funding_source_id);
                    return (
                      <tr key={d.id} className="hover:bg-slate-50/70 dark:hover:bg-[#242847]/70">
                        <td className="px-6 py-3.5 align-top text-xs text-slate-700 dark:text-slate-200">
                          <div className="font-mono font-semibold text-[#0F2544] dark:text-violet-300">
                            {sub ? sub.code : '-'}
                          </div>
                          <div className="max-w-52 truncate text-[11px] text-slate-500 dark:text-slate-400">
                            {sub ? sub.name : '-'}
                          </div>
                        </td>
                        <td className="px-4 py-3.5 align-top text-xs">
                          <div className="font-mono font-semibold text-[#0F2544] dark:text-violet-300">
                            {acc ? acc.code : '-'}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">
                            {fs ? `${fs.code} · ${fs.name}` : '-'}
                          </div>
                        </td>
                        <td className="px-4 py-3.5 align-top text-xs font-medium text-slate-900 dark:text-white">
                          {d.description}
                        </td>
                        <td className="px-4 py-3.5 align-top text-right font-mono text-xs text-slate-700 dark:text-slate-200 tabular-nums whitespace-nowrap">
                          {d.volume} {d.unit}
                        </td>
                        <td className="px-4 py-3.5 align-top text-right font-mono text-xs text-slate-700 dark:text-slate-200 tabular-nums whitespace-nowrap">
                          {formatRupiah(d.unit_price)}
                        </td>
                        <td className="px-4 py-3.5 align-top text-right font-mono text-xs font-semibold text-slate-900 dark:text-white tabular-nums whitespace-nowrap">
                          {formatRupiah(d.total_amount)}
                        </td>
                        <td className="px-4 py-3.5 align-top font-mono text-xs text-slate-600 dark:text-slate-300 tabular-nums">
                          v{d.revision_version ?? 1}
                        </td>
                        {isBpp && (
                          <td className="px-6 py-3.5 align-top text-right whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => openReviseDetail(d)}
                              className="inline-flex items-center gap-1 rounded-md border border-slate-200 dark:border-[#2B3052] px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#2A2F54]"
                            >
                              <History className="h-3 w-3" />
                              <span>Revisi</span>
                            </button>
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
            currentPage={pageDet}
            totalItems={filteredDetails.length}
            pageSize={PAGE_SIZE}
            onPageChange={setPageDet}
          />
        </div>
      )}

      {/* MODAL TAMBAH PROGRAM */}
      {programModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-lg rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] p-6 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-[#272D4F] pb-3">
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                Tambah Master Program
              </h3>
              <button
                type="button"
                onClick={() => setProgramModalOpen(false)}
                className="rounded-md p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleSaveProgram} className="mt-4 space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">Tahun Anggaran</label>
                <select
                  required
                  value={progYearId}
                  onChange={(e) => setProgYearId(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 text-sm text-slate-900 dark:text-white outline-hidden focus:border-[#0284C7]"
                >
                  {fiscalYears.map((fy) => (
                    <option key={fy.id} value={fy.id}>
                      TA {fy.year} {fy.is_active ? '(Aktif)' : ''} {fy.is_locked ? '[Terkunci]' : ''}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">Kode Program</label>
                <input
                  type="text"
                  required
                  value={progCode}
                  onChange={(e) => setProgCode(e.target.value)}
                  placeholder="Contoh: 1.02.02"
                  className="mt-1.5 w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 font-mono text-xs text-slate-900 dark:text-white outline-hidden focus:border-[#0284C7]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">Nama Program</label>
                <input
                  type="text"
                  required
                  value={progName}
                  onChange={(e) => setProgName(e.target.value)}
                  placeholder="Contoh: Program Pemenuhan Upaya Kesehatan Perorangan dan UKM"
                  className="mt-1.5 w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 text-sm text-slate-900 dark:text-white outline-hidden focus:border-[#0284C7]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">Bidang Pengampu</label>
                <input
                  type="text"
                  required
                  value={progBidang}
                  onChange={(e) => setProgBidang(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 text-sm text-slate-900 dark:text-white outline-hidden focus:border-[#0284C7]"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setProgramModalOpen(false)}
                  className="rounded-lg border border-slate-200 dark:border-[#2B3052] px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#242847]"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="rounded-lg bg-[#0284C7] px-4 py-2 text-xs font-medium text-white hover:bg-[#0369A1] disabled:opacity-60"
                >
                  {submitting ? 'Menyimpan...' : 'Simpan Program'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL TAMBAH / EDIT KEGIATAN */}
      {activityModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-lg rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] p-6 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-[#272D4F] pb-3">
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                {editingActivity ? 'Ubah Master Kegiatan' : 'Tambah Master Kegiatan'}
              </h3>
              <button
                type="button"
                onClick={() => setActivityModalOpen(false)}
                className="rounded-md p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleSaveActivity} className="mt-4 space-y-4">
              {!editingActivity && (
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">Program Induk</label>
                  <select
                    required
                    value={actProgramId}
                    onChange={(e) => setActProgramId(e.target.value)}
                    className="mt-1.5 w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 text-sm text-slate-900 dark:text-white outline-hidden focus:border-[#0284C7]"
                  >
                    {programs.map((p) => {
                      const fy = yearMap.get(p.fiscal_year_id);
                      return (
                        <option key={p.id} value={p.id}>
                          {fy ? `[TA ${fy.year}] ` : ''}
                          {p.code} — {p.name}
                        </option>
                      );
                    })}
                  </select>
                </div>
              )}
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">Kode Kegiatan</label>
                <input
                  type="text"
                  required
                  value={actCode}
                  onChange={(e) => setActCode(e.target.value)}
                  placeholder="Contoh: 1.02.02.2.01"
                  className="mt-1.5 w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 font-mono text-xs text-slate-900 dark:text-white outline-hidden focus:border-[#0284C7]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">Nama Kegiatan</label>
                <input
                  type="text"
                  required
                  value={actName}
                  onChange={(e) => setActName(e.target.value)}
                  placeholder="Contoh: Penyediaan Fasilitas Pelayanan Kesehatan untuk UKM & UKP"
                  className="mt-1.5 w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 text-sm text-slate-900 dark:text-white outline-hidden focus:border-[#0284C7]"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setActivityModalOpen(false)}
                  className="rounded-lg border border-slate-200 dark:border-[#2B3052] px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#242847]"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="rounded-lg bg-[#0284C7] px-4 py-2 text-xs font-medium text-white hover:bg-[#0369A1] disabled:opacity-60"
                >
                  {submitting ? 'Menyimpan...' : 'Simpan Kegiatan'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL TAMBAH / EDIT SUBKEGIATAN */}
      {subModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-xl rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] p-6 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-[#272D4F] pb-3">
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                {editingSub ? 'Ubah Subkegiatan' : 'Tambah Subkegiatan'}
              </h3>
              <button
                type="button"
                onClick={() => setSubModalOpen(false)}
                className="rounded-md p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSaveSubActivity} className="mt-4 space-y-4">
              {!editingSub && (
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">Kegiatan Induk</label>
                  <select
                    required
                    value={subActivityId}
                    onChange={(e) => setSubActivityId(e.target.value)}
                    className="mt-1.5 w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 text-sm text-slate-900 dark:text-white outline-hidden focus:border-[#0284C7]"
                  >
                    {activities.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.code} — {a.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
                    Kode Subkegiatan
                  </label>
                  <input
                    type="text"
                    required
                    value={subCode}
                    onChange={(e) => setSubCode(e.target.value)}
                    placeholder="Contoh: 1.02.02.2.01.0002"
                    className="mt-1.5 w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 font-mono text-xs text-slate-900 dark:text-white outline-hidden focus:border-[#0284C7]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">Sumber Dana</label>
                  <select
                    required
                    value={subFundingId}
                    onChange={(e) => setSubFundingId(e.target.value)}
                    className="mt-1.5 w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 text-sm text-slate-900 dark:text-white outline-hidden focus:border-[#0284C7]"
                  >
                    {fundingSources
                      .filter((fs) => fs.is_active || fs.id === subFundingId)
                      .map((fs) => (
                        <option key={fs.id} value={fs.id}>
                          {fs.code} — {fs.name}
                        </option>
                      ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">Nama Subkegiatan</label>
                <input
                  type="text"
                  required
                  value={subName}
                  onChange={(e) => setSubName(e.target.value)}
                  placeholder="Contoh: Pengelolaan Pelayanan Kesehatan Ibu Hamil"
                  className="mt-1.5 w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 text-sm text-slate-900 dark:text-white outline-hidden focus:border-[#0284C7]"
                />
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
                    Pagu Anggaran (Rp)
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="1000"
                    required
                    value={subPagu}
                    onChange={(e) => setSubPagu(e.target.value)}
                    className="mt-1.5 w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 font-mono text-sm text-slate-900 dark:text-white tabular-nums outline-hidden focus:border-[#0284C7]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
                    PPTK Penanggung Jawab
                  </label>
                  <select
                    value={subPptkId}
                    onChange={(e) => setSubPptkId(e.target.value)}
                    className="mt-1.5 w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 text-sm text-slate-900 dark:text-white outline-hidden focus:border-[#0284C7]"
                  >
                    <option value="">-- Belum ditunjuk --</option>
                    {pptkProfiles.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.full_name} ({u.role})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {editingSub && (
                <label className="flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-200">
                  <input
                    type="checkbox"
                    checked={subIsActive}
                    onChange={(e) => setSubIsActive(e.target.checked)}
                    className="h-4 w-4 rounded-sm border-slate-300 dark:border-[#373E6B] text-[#0284C7] dark:text-sky-400"
                  />
                  <span>Subkegiatan berstatus aktif</span>
                </label>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setSubModalOpen(false)}
                  className="rounded-lg border border-slate-200 dark:border-[#2B3052] px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#242847]"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="rounded-lg bg-[#0284C7] px-4 py-2 text-xs font-medium text-white hover:bg-[#0369A1] disabled:opacity-60"
                >
                  {submitting ? 'Menyimpan...' : 'Simpan Subkegiatan'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL MASTER REKENING BELANJA */}
      {accountModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-lg rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] p-6 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-[#272D4F] pb-3">
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                {editingAccount ? 'Ubah Rekening Belanja' : 'Tambah Rekening Belanja'}
              </h3>
              <button
                type="button"
                onClick={() => setAccountModalOpen(false)}
                className="rounded-md p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleSaveAccount} className="mt-4 space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">Kode Rekening</label>
                <input
                  type="text"
                  required
                  value={accCode}
                  onChange={(e) => setAccCode(e.target.value)}
                  placeholder="Contoh: 5.1.02.01.01.0024"
                  className="mt-1.5 w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 font-mono text-xs text-slate-900 dark:text-white outline-hidden focus:border-[#0284C7]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
                  Uraian Rekening Belanja
                </label>
                <input
                  type="text"
                  required
                  value={accName}
                  onChange={(e) => setAccName(e.target.value)}
                  placeholder="Contoh: Belanja Alat/Bahan untuk Kegiatan Kantor - Alat Tulis Kantor"
                  className="mt-1.5 w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 text-sm text-slate-900 dark:text-white outline-hidden focus:border-[#0284C7]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">Kategori Belanja</label>
                <select
                  value={accCategory}
                  onChange={(e) => setAccCategory(e.target.value as ExpenseAccountCategory)}
                  className="mt-1.5 w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 text-sm text-slate-900 dark:text-white outline-hidden focus:border-[#0284C7]"
                >
                  <option value="Belanja Pegawai">Belanja Pegawai</option>
                  <option value="Belanja Barang dan Jasa">Belanja Barang dan Jasa</option>
                  <option value="Belanja Modal">Belanja Modal</option>
                  <option value="Perjalanan Dinas">Perjalanan Dinas</option>
                  <option value="Lainnya">Lainnya</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">Keterangan</label>
                <input
                  type="text"
                  value={accDesc}
                  onChange={(e) => setAccDesc(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 text-sm text-slate-900 dark:text-white outline-hidden focus:border-[#0284C7]"
                />
              </div>
              {editingAccount && (
                <label className="flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-200">
                  <input
                    type="checkbox"
                    checked={accActive}
                    onChange={(e) => setAccActive(e.target.checked)}
                    className="h-4 w-4 rounded-sm border-slate-300 dark:border-[#373E6B] text-[#0284C7] dark:text-sky-400"
                  />
                  <span>Rekening aktif digunakan</span>
                </label>
              )}
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setAccountModalOpen(false)}
                  className="rounded-lg border border-slate-200 dark:border-[#2B3052] px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#242847]"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="rounded-lg bg-[#0284C7] px-4 py-2 text-xs font-medium text-white hover:bg-[#0369A1] disabled:opacity-60"
                >
                  {submitting ? 'Menyimpan...' : 'Simpan Rekening'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL TAMBAH RINCIAN ANGGARAN */}
      {detailModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-lg rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] p-6 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-[#272D4F] pb-3">
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                Tambah Rincian Anggaran DPA
              </h3>
              <button
                type="button"
                onClick={() => setDetailModalOpen(false)}
                className="rounded-md p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleSaveDetail} className="mt-4 space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">Subkegiatan</label>
                <select
                  required
                  value={detSubId}
                  onChange={(e) => setDetSubId(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 text-sm text-slate-900 dark:text-white outline-hidden focus:border-[#0284C7]"
                >
                  {subActivities.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.code} — {s.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">Rekening Belanja</label>
                  <select
                    required
                    value={detAccountId}
                    onChange={(e) => setDetAccountId(e.target.value)}
                    className="mt-1.5 w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 text-sm text-slate-900 dark:text-white outline-hidden focus:border-[#0284C7]"
                  >
                    {budgetAccounts.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.code} — {a.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">Sumber Dana</label>
                  <select
                    required
                    value={detFundingId}
                    onChange={(e) => setDetFundingId(e.target.value)}
                    className="mt-1.5 w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 text-sm text-slate-900 dark:text-white outline-hidden focus:border-[#0284C7]"
                  >
                    {activeFundingSources.map((fs) => (
                      <option key={fs.id} value={fs.id}>
                        {fs.code} — {fs.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">Uraian Komponen</label>
                <input
                  type="text"
                  required
                  value={detDesc}
                  onChange={(e) => setDetDesc(e.target.value)}
                  placeholder="Contoh: Kertas HVS F4 70gr & Tinta Printer"
                  className="mt-1.5 w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 text-sm text-slate-900 dark:text-white outline-hidden focus:border-[#0284C7]"
                />
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">Volume</label>
                  <input
                    type="number"
                    min={1}
                    required
                    value={detVol}
                    onChange={(e) => setDetVol(e.target.value)}
                    className="mt-1.5 w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 font-mono text-xs text-slate-900 dark:text-white tabular-nums outline-hidden focus:border-[#0284C7]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">Satuan</label>
                  <input
                    type="text"
                    required
                    value={detUnit}
                    onChange={(e) => setDetUnit(e.target.value)}
                    className="mt-1.5 w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 text-xs text-slate-900 dark:text-white outline-hidden focus:border-[#0284C7]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">Harga Satuan</label>
                  <input
                    type="number"
                    min={0}
                    required
                    value={detPrice}
                    onChange={(e) => setDetPrice(e.target.value)}
                    className="mt-1.5 w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 font-mono text-xs text-slate-900 dark:text-white tabular-nums outline-hidden focus:border-[#0284C7]"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setDetailModalOpen(false)}
                  className="rounded-lg border border-slate-200 dark:border-[#2B3052] px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#242847]"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="rounded-lg bg-[#0284C7] px-4 py-2 text-xs font-medium text-white hover:bg-[#0369A1] disabled:opacity-60"
                >
                  {submitting ? 'Menyimpan...' : 'Simpan Rincian'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL REVISI RINCIAN ANGGARAN */}
      {reviseTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-lg rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] p-6 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-[#272D4F] pb-3">
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                Revisi Pagu Rincian Anggaran (v{(reviseTarget.revision_version ?? 1) + 1})
              </h3>
              <button
                type="button"
                onClick={() => setReviseTarget(null)}
                className="rounded-md p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleSaveRevision} className="mt-4 space-y-4">
              <div className="rounded-lg bg-slate-50 dark:bg-[#171A30] p-3 text-xs text-slate-700 dark:text-slate-200">
                <div>
                  Pagu Saat Ini:{' '}
                  <strong className="font-mono">{formatRupiah(reviseTarget.total_amount)}</strong>
                </div>
                <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                  Perubahan ini akan mencatat versi baru ke tabel budget_revisions tanpa menghapus
                  transaksi yang sudah berjalan.
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">Jenis Perubahan</label>
                <select
                  value={revType}
                  onChange={(e) => setRevType(e.target.value as BudgetRevisionType)}
                  className="mt-1.5 w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 text-sm text-slate-900 dark:text-white outline-hidden focus:border-[#0284C7]"
                >
                  <option value="PERGESERAN_PAGU">Pergeseran Pagu</option>
                  <option value="PERUBAHAN_DPA">Perubahan DPA (APBD-P)</option>
                  <option value="KOREKSI_MANUAL">Koreksi Manual</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">Uraian Komponen</label>
                <input
                  type="text"
                  required
                  value={revDesc}
                  onChange={(e) => setRevDesc(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 text-sm text-slate-900 dark:text-white outline-hidden focus:border-[#0284C7]"
                />
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">Volume</label>
                  <input
                    type="number"
                    min={1}
                    required
                    value={revVol}
                    onChange={(e) => setRevVol(e.target.value)}
                    className="mt-1.5 w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 font-mono text-xs text-slate-900 dark:text-white tabular-nums outline-hidden focus:border-[#0284C7]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">Satuan</label>
                  <input
                    type="text"
                    required
                    value={revUnit}
                    onChange={(e) => setRevUnit(e.target.value)}
                    className="mt-1.5 w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 text-xs text-slate-900 dark:text-white outline-hidden focus:border-[#0284C7]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">Harga Satuan</label>
                  <input
                    type="number"
                    min={0}
                    required
                    value={revPrice}
                    onChange={(e) => setRevPrice(e.target.value)}
                    className="mt-1.5 w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 font-mono text-xs text-slate-900 dark:text-white tabular-nums outline-hidden focus:border-[#0284C7]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
                  Dasar / Alasan Perubahan Pagu
                </label>
                <input
                  type="text"
                  required
                  value={revReason}
                  onChange={(e) => setRevReason(e.target.value)}
                  placeholder="Misal: Pergeseran DPA sesuai Nota Dinas Kepala Bidang"
                  className="mt-1.5 w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 text-sm text-slate-900 dark:text-white outline-hidden focus:border-[#0284C7]"
                />
              </div>

              <label className="flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-200">
                <input
                  type="checkbox"
                  checked={revActive}
                  onChange={(e) => setRevActive(e.target.checked)}
                  className="h-4 w-4 rounded-sm border-slate-300 dark:border-[#373E6B] text-[#0284C7] dark:text-sky-400"
                />
                <span>Rincian anggaran tetap aktif</span>
              </label>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setReviseTarget(null)}
                  className="rounded-lg border border-slate-200 dark:border-[#2B3052] px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#242847]"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="rounded-lg bg-[#0F2544] dark:bg-[#7C3AED] px-4 py-2 text-xs font-medium text-white hover:bg-[#16335B] dark:hover:bg-[#6D28D9] disabled:opacity-60"
                >
                  {submitting ? 'Menyimpan Revisi...' : 'Simpan Revisi Anggaran'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
