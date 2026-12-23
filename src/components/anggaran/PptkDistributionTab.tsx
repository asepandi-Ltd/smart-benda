import { useMemo, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Pencil,
  Search,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import {
  computeSubActivityOfficialPagu,
  isRealizedTransaction,
} from '../../lib/budgetCalculations.ts';
import { formatRupiah } from '../../lib/format.ts';
import {
  deletePptkBudgetAllocation,
  upsertPptkBudgetAllocation,
} from '../../services/budgetService.ts';
import type {
  BudgetAccount,
  BudgetDetail,
  FiscalYear,
  FundingSource,
  PptkBudgetAllocation,
  Profile,
  SubActivityItem,
  TransactionRecord,
  UserAssignment,
} from '../../types/smartbpp.ts';
import { Pagination } from '../Pagination.tsx';

interface PptkDistributionTabProps {
  profile: Profile;
  fiscalYears: FiscalYear[];
  activeFiscalYear: FiscalYear | null;
  subActivities: SubActivityItem[];
  fundingSources: FundingSource[];
  budgetAccounts: BudgetAccount[];
  budgetDetails: BudgetDetail[];
  transactions: TransactionRecord[];
  profiles: Profile[];
  userAssignments: UserAssignment[];
  pptkAllocations: PptkBudgetAllocation[];
  onDataChanged: () => Promise<void>;
}

const PAGE_SIZE = 8;

export function PptkDistributionTab({
  profile,
  fiscalYears,
  activeFiscalYear,
  subActivities,
  fundingSources,
  budgetAccounts,
  budgetDetails,
  transactions,
  profiles,
  userAssignments,
  pptkAllocations,
  onDataChanged,
}: PptkDistributionTabProps) {
  const isBpp = profile.role === 'BPP';

  const [selectedPptkId, setSelectedPptkId] = useState<string>(isBpp ? 'all' : profile.id);
  const [search, setSearch] = useState('');
  const [expandedSubId, setExpandedSubId] = useState<string | null>(null);
  const [page, setPage] = useState(1);

  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null,
  );
  const [submitting, setSubmitting] = useState(false);

  // Modal Alokasi Internal PPTK
  const [allocModalOpen, setAllocModalOpen] = useState(false);
  const [allocSub, setAllocSub] = useState<SubActivityItem | null>(null);
  const [allocPptkId, setAllocPptkId] = useState('');
  const [allocAmount, setAllocAmount] = useState('');
  const [allocNotes, setAllocNotes] = useState('');

  const profileMap = useMemo(() => new Map(profiles.map((p) => [p.id, p])), [profiles]);
  const fundingMap = useMemo(() => new Map(fundingSources.map((f) => [f.id, f])), [fundingSources]);
  const accountMap = useMemo(() => new Map(budgetAccounts.map((a) => [a.id, a])), [budgetAccounts]);

  const pptkList = useMemo(
    () => profiles.filter((p) => p.is_active && (p.role === 'PPTK' || p.role === 'BPP')),
    [profiles],
  );

  // Bangun daftar PPTK per subkegiatan tanpa menggandakan pagu resmi DPA
  const subDistribution = useMemo(() => {
    const q = search.trim().toLowerCase();

    return subActivities
      .filter((s) => s.is_active)
      .map((sub) => {
        const officialPagu = computeSubActivityOfficialPagu(sub, budgetDetails);
        const fs = fundingMap.get(sub.funding_source_id);

        const linkedPptkIds = new Set<string>();
        if (sub.pptk_id) linkedPptkIds.add(sub.pptk_id);
        for (const ua of userAssignments) {
          if (ua.is_active && ua.sub_activity_id === sub.id) {
            linkedPptkIds.add(ua.user_id);
          }
        }
        for (const al of pptkAllocations) {
          if (al.is_active && al.sub_activity_id === sub.id) {
            linkedPptkIds.add(al.pptk_id);
          }
        }

        const subAllocations = pptkAllocations.filter(
          (a) => a.is_active && a.sub_activity_id === sub.id,
        );
        const totalInternalAllocated = subAllocations.reduce(
          (sum, a) => sum + Number(a.allocated_amount || 0),
          0,
        );

        const subTx = transactions.filter((t) => t.sub_activity_id === sub.id);
        const realizedTotal = subTx
          .filter((t) => isRealizedTransaction(t.status))
          .reduce((sum, t) => sum + Number(t.gross_amount || 0), 0);

        const pptkEntries = Array.from(linkedPptkIds).map((pid) => {
          const person = profileMap.get(pid);
          const alloc = subAllocations.find((a) => a.pptk_id === pid) ?? null;
          const pptkRealized = subTx
            .filter((t) => t.pptk_id === pid && isRealizedTransaction(t.status))
            .reduce((sum, t) => sum + Number(t.gross_amount || 0), 0);

          return {
            pptkId: pid,
            pptk: person,
            isPrimary: sub.pptk_id === pid,
            allocation: alloc,
            realized: pptkRealized,
          };
        });

        const details = budgetDetails.filter(
          (d) => d.is_active && d.sub_activity_id === sub.id,
        );

        const accountBreakdown = details.map((d) => {
          const acc = accountMap.get(d.account_id);
          const accRealized = subTx
            .filter((t) => t.account_id === d.account_id && isRealizedTransaction(t.status))
            .reduce((sum, t) => sum + Number(t.gross_amount || 0), 0);
          return {
            detail: d,
            account: acc,
            realized: accRealized,
            remaining: Number(d.total_amount || 0) - accRealized,
          };
        });

        return {
          sub,
          fs,
          officialPagu,
          realizedTotal,
          remainingOfficial: officialPagu - realizedTotal,
          totalInternalAllocated,
          pptkEntries,
          accountBreakdown,
        };
      })
      .filter((item) => {
        if (!isBpp) {
          const hasMe = item.pptkEntries.some((p) => p.pptkId === profile.id);
          if (!hasMe) return false;
        } else if (selectedPptkId !== 'all') {
          const hasTarget = item.pptkEntries.some((p) => p.pptkId === selectedPptkId);
          if (!hasTarget) return false;
        }

        if (!q) return true;
        return (
          item.sub.code.toLowerCase().includes(q) ||
          item.sub.name.toLowerCase().includes(q) ||
          item.pptkEntries.some((p) => p.pptk?.full_name.toLowerCase().includes(q))
        );
      });
  }, [
    subActivities,
    budgetDetails,
    fundingMap,
    userAssignments,
    pptkAllocations,
    transactions,
    profileMap,
    accountMap,
    search,
    isBpp,
    profile.id,
    selectedPptkId,
  ]);

  // Total pagu resmi DPA unik (tanpa duplikasi meskipun > 1 PPTK pada subkegiatan sama)
  const summaryTotals = useMemo(() => {
    const uniqueSubPagu = subDistribution.reduce((sum, item) => sum + item.officialPagu, 0);
    const uniqueSubRealized = subDistribution.reduce((sum, item) => sum + item.realizedTotal, 0);
    const totalAllocated = subDistribution.reduce(
      (sum, item) => sum + item.totalInternalAllocated,
      0,
    );
    return {
      uniqueSubCount: subDistribution.length,
      uniqueSubPagu,
      uniqueSubRealized,
      uniqueSubRemaining: uniqueSubPagu - uniqueSubRealized,
      totalAllocated,
    };
  }, [subDistribution]);

  const paginated = useMemo(
    () => subDistribution.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE),
    [subDistribution, page],
  );

  const openAllocationModal = (
    sub: SubActivityItem,
    existingPptkId?: string,
    existingAlloc?: PptkBudgetAllocation | null,
  ) => {
    setAllocSub(sub);
    setAllocPptkId(existingPptkId ?? sub.pptk_id ?? pptkList[0]?.id ?? '');
    setAllocAmount(existingAlloc ? String(existingAlloc.allocated_amount) : '');
    setAllocNotes(existingAlloc?.notes ?? '');
    setAllocModalOpen(true);
  };

  const handleSaveAllocation = async (e: FormEvent) => {
    e.preventDefault();
    if (!allocSub || !allocPptkId) return;
    setFeedback(null);

    const parsed = Number(allocAmount);
    if (!Number.isFinite(parsed) || parsed < 0) {
      setFeedback({ type: 'error', text: 'Nominal alokasi internal harus 0 atau lebih.' });
      return;
    }

    const officialPagu = computeSubActivityOfficialPagu(allocSub, budgetDetails);
    const otherAllocations = pptkAllocations
      .filter(
        (a) =>
          a.is_active &&
          a.sub_activity_id === allocSub.id &&
          a.pptk_id !== allocPptkId,
      )
      .reduce((sum, a) => sum + Number(a.allocated_amount || 0), 0);

    if (otherAllocations + parsed > officialPagu) {
      setFeedback({
        type: 'error',
        text: `Total alokasi internal (${formatRupiah(otherAllocations + parsed)}) tidak boleh melebihi pagu resmi DPA subkegiatan (${formatRupiah(officialPagu)}).`,
      });
      return;
    }

    const fyId = activeFiscalYear?.id ?? fiscalYears[0]?.id;
    if (!fyId) {
      setFeedback({ type: 'error', text: 'Belum ada Tahun Anggaran tersedia.' });
      return;
    }

    setSubmitting(true);
    try {
      await upsertPptkBudgetAllocation(profile, {
        fiscal_year_id: fyId,
        sub_activity_id: allocSub.id,
        pptk_id: allocPptkId,
        allocated_amount: parsed,
        notes: allocNotes,
        is_active: true,
      });
      await onDataChanged();
      setAllocModalOpen(false);
      setFeedback({
        type: 'success',
        text: 'Alokasi internal PPTK tersimpan tanpa mengubah pagu resmi DPA.',
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal menyimpan alokasi PPTK.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteAllocation = async (alloc: PptkBudgetAllocation) => {
    setFeedback(null);
    setSubmitting(true);
    try {
      await deletePptkBudgetAllocation(profile, alloc);
      await onDataChanged();
      setFeedback({ type: 'success', text: 'Alokasi internal PPTK dihapus.' });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal menghapus alokasi.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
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

      {/* Ringkasan Anti-Duplikasi Pagu DPA */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">Subkegiatan Unik Terkelola</div>
          <div className="mt-1.5 font-mono text-xl font-bold text-slate-900 dark:text-white tabular-nums">
            {summaryTotals.uniqueSubCount}
          </div>
          <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">Tidak terganda meski multi-PPTK</div>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">Total Pagu Resmi DPA (Unik)</div>
          <div className="mt-1.5 font-mono text-xl font-bold text-[#0F2544] dark:text-violet-300 tabular-nums">
            {formatRupiah(summaryTotals.uniqueSubPagu)}
          </div>
          <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">Acuan batas atas anggaran</div>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">Alokasi Internal PPTK Terpetakan</div>
          <div className="mt-1.5 font-mono text-xl font-bold text-[#0284C7] dark:text-sky-400 tabular-nums">
            {formatRupiah(summaryTotals.totalAllocated)}
          </div>
          <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">Batas kerja internal per PPTK</div>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">Sisa Anggaran DPA</div>
          <div className="mt-1.5 font-mono text-xl font-bold text-[#0D9488] dark:text-teal-400 tabular-nums">
            {formatRupiah(summaryTotals.uniqueSubRemaining)}
          </div>
          <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
            Realisasi: {formatRupiah(summaryTotals.uniqueSubRealized)}
          </div>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] p-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Cari subkegiatan atau nama PPTK..."
              className="w-72 rounded-lg border border-slate-200 dark:border-[#2B3052] bg-slate-50 dark:bg-[#171A30] py-2 pr-3 pl-9 text-xs text-slate-900 dark:text-white outline-hidden focus:border-[#0284C7] focus:bg-white"
            />
          </div>

          {isBpp && (
            <select
              aria-label="Filter PPTK"
              value={selectedPptkId}
              onChange={(e) => {
                setSelectedPptkId(e.target.value);
                setPage(1);
              }}
              className="rounded-lg border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] px-3 py-2 text-xs text-slate-700 dark:text-slate-200 outline-hidden focus:border-[#0284C7]"
            >
              <option value="all">Semua PPTK Bidang</option>
              {pptkList.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.full_name} ({p.role})
                </option>
              ))}
            </select>
          )}
        </div>

        <div className="text-xs text-slate-500 dark:text-slate-400">
          Alokasi internal PPTK disimpan terpisah pada tabel{' '}
          <span className="font-mono text-slate-700 dark:text-slate-200">pptk_budget_allocations</span> tanpa mengubah
          pagu DPA.
        </div>
      </div>

      {/* Tabel Distribusi Subkegiatan & PPTK */}
      <div className="overflow-hidden rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B]">
        <div className="border-b border-slate-200 dark:border-[#2B3052] px-6 py-4">
          <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
            Distribusi Anggaran per Subkegiatan & PPTK Penanggung Jawab
          </h3>
        </div>

        {subDistribution.length === 0 ? (
          <div className="px-6 py-12 text-center text-xs text-slate-500 dark:text-slate-400">
            Belum ada subkegiatan atau penugasan PPTK sesuai filter saat ini.
          </div>
        ) : (
          <div className="divide-y divide-slate-200 dark:divide-[#2B3052]">
            {paginated.map((item) => {
              const isExpanded = expandedSubId === item.sub.id;
              return (
                <div key={item.sub.id} className="p-5">
                  <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-start">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setExpandedSubId(isExpanded ? null : item.sub.id)}
                          className="rounded-md border border-slate-200 dark:border-[#2B3052] p-1 text-slate-500 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-[#242847] hover:text-slate-900 dark:hover:text-white"
                          aria-label="Lihat rincian rekening belanja"
                        >
                          {isExpanded ? (
                            <ChevronDown className="h-3.5 w-3.5" />
                          ) : (
                            <ChevronRight className="h-3.5 w-3.5" />
                          )}
                        </button>
                        <span className="font-mono text-xs font-semibold text-[#0F2544] dark:text-violet-300 tabular-nums">
                          {item.sub.code}
                        </span>
                        <span className="text-slate-300" aria-hidden="true">
                          ·
                        </span>
                        <span className="text-xs text-slate-500 dark:text-slate-400">
                          {item.fs ? `${item.fs.code} (${item.fs.name})` : '-'}
                        </span>
                      </div>
                      <h4 className="mt-1.5 text-sm font-semibold text-slate-900 dark:text-white">
                        {item.sub.name}
                      </h4>

                      {/* Daftar PPTK Penanggung Jawab & Alokasi Internal */}
                      <div className="mt-3 space-y-2">
                        {item.pptkEntries.length === 0 ? (
                          <div className="text-xs text-[#D97706] dark:text-amber-400">
                            Belum ada PPTK ditugaskan pada subkegiatan ini.
                          </div>
                        ) : (
                          item.pptkEntries.map((entry) => (
                            <div
                              key={entry.pptkId}
                              className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-slate-50 dark:bg-[#171A30] px-3 py-2 text-xs"
                            >
                              <div className="flex items-center gap-2">
                                <Users className="h-3.5 w-3.5 text-[#0284C7] dark:text-sky-400" />
                                <span className="font-medium text-slate-900 dark:text-white">
                                  {entry.pptk?.full_name ?? 'PPTK'}
                                </span>
                                <span className="text-slate-400" aria-hidden="true">
                                  ·
                                </span>
                                <span className="text-slate-500 dark:text-slate-400">
                                  {entry.isPrimary ? 'PPTK Utama' : 'Penugasan Tim'}
                                </span>
                              </div>

                              <div className="flex flex-wrap items-center gap-4">
                                <span className="font-mono text-slate-700 dark:text-slate-200 tabular-nums">
                                  Alokasi Internal:{' '}
                                  <strong>
                                    {entry.allocation
                                      ? formatRupiah(entry.allocation.allocated_amount)
                                      : 'Belum diatur (mengacu pagu subkegiatan)'}
                                  </strong>
                                </span>
                                <span className="font-mono text-[#0284C7] dark:text-sky-400 tabular-nums">
                                  Realisasi: {formatRupiah(entry.realized)}
                                </span>
                                {isBpp && (
                                  <div className="flex items-center gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() =>
                                        openAllocationModal(
                                          item.sub,
                                          entry.pptkId,
                                          entry.allocation,
                                        )
                                      }
                                      className="inline-flex items-center gap-1 rounded-md border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] px-2 py-1 text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#2A2F54]"
                                    >
                                      <Pencil className="h-3 w-3" />
                                      <span>Atur Pagu Internal</span>
                                    </button>
                                    {entry.allocation && (
                                      <button
                                        type="button"
                                        disabled={submitting}
                                        onClick={() => void handleDeleteAllocation(entry.allocation!)}
                                        className="rounded-md border border-red-200 dark:border-rose-500/30 bg-white dark:bg-[#1D213B] p-1 text-red-600 dark:text-rose-400 hover:bg-red-50 dark:hover:bg-rose-500/15"
                                        title="Hapus alokasi internal"
                                      >
                                        <Trash2 className="h-3 w-3" />
                                      </button>
                                    )}
                                  </div>
                                )}
                              </div>
                            </div>
                          ))
                        )}
                      </div>
                    </div>

                    <div className="flex flex-row justify-between gap-4 border-t border-slate-100 dark:border-[#272D4F] pt-3 lg:w-72 lg:flex-col lg:border-t-0 lg:border-l lg:pt-0 lg:pl-5">
                      <div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">Pagu Resmi DPA</div>
                        <div className="font-mono text-base font-bold text-[#0F2544] dark:text-violet-300 tabular-nums">
                          {formatRupiah(item.officialPagu)}
                        </div>
                      </div>
                      <div className="flex gap-4 text-xs">
                        <div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">Realisasi</div>
                          <div className="font-mono font-semibold text-[#0284C7] dark:text-sky-400 tabular-nums">
                            {formatRupiah(item.realizedTotal)}
                          </div>
                        </div>
                        <div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">Sisa DPA</div>
                          <div className="font-mono font-semibold text-[#0D9488] dark:text-teal-400 tabular-nums">
                            {formatRupiah(item.remainingOfficial)}
                          </div>
                        </div>
                      </div>
                      {isBpp && (
                        <button
                          type="button"
                          onClick={() => openAllocationModal(item.sub)}
                          className="rounded-lg border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#242847]"
                        >
                          + Tambah Alokasi PPTK
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Rincian Rekening Belanja & Sisa Anggaran (Expandable) */}
                  {isExpanded && (
                    <div className="mt-4 overflow-hidden rounded-lg border border-slate-200 dark:border-[#2B3052]">
                      <div className="bg-slate-50 dark:bg-[#171A30] px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200">
                        Rincian Rekening Belanja & Sisa Anggaran ({item.accountBreakdown.length} baris)
                      </div>
                      {item.accountBreakdown.length === 0 ? (
                        <div className="p-4 text-xs text-slate-500 dark:text-slate-400">
                          Belum ada rincian rekening belanja (budget_details) pada subkegiatan ini.
                        </div>
                      ) : (
                        <div className="overflow-x-auto">
                          <table className="w-full text-left text-xs">
                            <thead>
                              <tr className="border-t border-b border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] text-slate-500 dark:text-slate-400">
                                <th className="px-4 py-2">Kode Rekening</th>
                                <th className="px-4 py-2">Uraian Rincian Belanja</th>
                                <th className="px-4 py-2 text-right">Pagu DPA</th>
                                <th className="px-4 py-2 text-right">Realisasi</th>
                                <th className="px-4 py-2 text-right">Sisa</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 dark:divide-[#272D4F] bg-white dark:bg-[#1D213B]">
                              {item.accountBreakdown.map((ab) => (
                                <tr key={ab.detail.id}>
                                  <td className="px-4 py-2 font-mono text-[#0F2544] dark:text-violet-300 tabular-nums whitespace-nowrap">
                                    {ab.account?.code ?? '-'}
                                  </td>
                                  <td className="px-4 py-2">
                                    <div className="font-medium text-slate-900 dark:text-white">
                                      {ab.detail.description}
                                    </div>
                                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                                      {ab.account?.name ?? ''}
                                    </div>
                                  </td>
                                  <td className="px-4 py-2 text-right font-mono tabular-nums">
                                    {formatRupiah(ab.detail.total_amount)}
                                  </td>
                                  <td className="px-4 py-2 text-right font-mono text-[#0284C7] dark:text-sky-400 tabular-nums">
                                    {formatRupiah(ab.realized)}
                                  </td>
                                  <td className="px-4 py-2 text-right font-mono font-semibold text-[#0D9488] dark:text-teal-400 tabular-nums">
                                    {formatRupiah(ab.remaining)}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        <Pagination
          currentPage={page}
          totalItems={subDistribution.length}
          pageSize={PAGE_SIZE}
          onPageChange={setPage}
        />
      </div>

      {/* Modal Alokasi Internal PPTK */}
      {allocModalOpen && allocSub && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] p-6 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-[#272D4F] pb-3">
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                Atur Alokasi Internal PPTK
              </h3>
              <button
                type="button"
                onClick={() => setAllocModalOpen(false)}
                className="rounded-md p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleSaveAllocation} className="mt-4 space-y-4">
              <div className="rounded-lg bg-slate-50 dark:bg-[#171A30] p-3 text-xs">
                <div className="font-mono font-semibold text-[#0F2544] dark:text-violet-300">{allocSub.code}</div>
                <div className="mt-0.5 font-medium text-slate-900 dark:text-white">{allocSub.name}</div>
                <div className="mt-1 text-slate-600 dark:text-slate-300">
                  Pagu Resmi DPA:{' '}
                  <strong className="font-mono">
                    {formatRupiah(computeSubActivityOfficialPagu(allocSub, budgetDetails))}
                  </strong>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">PPTK</label>
                <select
                  required
                  value={allocPptkId}
                  onChange={(e) => setAllocPptkId(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 text-sm text-slate-900 dark:text-white outline-hidden focus:border-[#0284C7]"
                >
                  {pptkList.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.full_name} ({p.role})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
                  Nominal Alokasi Internal (Rp)
                </label>
                <input
                  type="number"
                  min={0}
                  required
                  value={allocAmount}
                  onChange={(e) => setAllocAmount(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 font-mono text-sm text-slate-900 dark:text-white tabular-nums outline-hidden focus:border-[#0284C7]"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">Catatan Pembagian</label>
                <input
                  type="text"
                  value={allocNotes}
                  onChange={(e) => setAllocNotes(e.target.value)}
                  placeholder="Misal: Alokasi pelaksanaan triwulan I-II"
                  className="mt-1.5 w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 text-sm text-slate-900 dark:text-white outline-hidden focus:border-[#0284C7]"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setAllocModalOpen(false)}
                  className="rounded-lg border border-slate-200 dark:border-[#2B3052] px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#242847]"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="rounded-lg bg-[#0284C7] px-4 py-2 text-xs font-medium text-white hover:bg-[#0369A1] disabled:opacity-60"
                >
                  {submitting ? 'Menyimpan...' : 'Simpan Alokasi'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
