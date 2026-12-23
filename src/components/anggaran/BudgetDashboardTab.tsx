import { useMemo, useState } from 'react';
import {
  Activity,
  BarChart3,
  Coins,
  FolderKanban,
  Landmark,
  Percent,
  Wallet,
} from 'lucide-react';
import {
  computeSubActivityOfficialPagu,
  isInProcessTransaction,
  isRealizedTransaction,
} from '../../lib/budgetCalculations.ts';
import { formatCompactRupiah, formatRupiah } from '../../lib/format.ts';
import type {
  ActivityItem,
  BudgetAccount,
  BudgetDetail,
  FiscalYear,
  FundingSource,
  Profile,
  ProgramItem,
  SubActivityItem,
  TransactionRecord,
  UserAssignment,
} from '../../types/smartbpp.ts';
import { Pagination } from '../Pagination.tsx';

interface BudgetDashboardTabProps {
  profile: Profile;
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
}

const PAGE_SIZE = 8;

export function BudgetDashboardTab({
  profile,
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
}: BudgetDashboardTabProps) {
  const isBpp = profile.role === 'BPP';

  const [yearId, setYearId] = useState<string>(activeFiscalYear?.id ?? 'all');
  const [sourceId, setSourceId] = useState<string>('all');
  const [programId, setProgramId] = useState<string>('all');
  const [activityId, setActivityId] = useState<string>('all');
  const [subActivityId, setSubActivityId] = useState<string>('all');
  const [pptkId, setPptkId] = useState<string>('all');
  const [page, setPage] = useState(1);

  const effectiveYearId = useMemo(() => {
    if (yearId === 'all') return 'all';
    if (fiscalYears.some((y) => y.id === yearId)) return yearId;
    return activeFiscalYear?.id ?? 'all';
  }, [yearId, fiscalYears, activeFiscalYear]);

  const programMap = useMemo(() => new Map(programs.map((p) => [p.id, p])), [programs]);
  const activityMap = useMemo(() => new Map(activities.map((a) => [a.id, a])), [activities]);
  const fundingMap = useMemo(() => new Map(fundingSources.map((f) => [f.id, f])), [fundingSources]);
  const profileMap = useMemo(() => new Map(profiles.map((p) => [p.id, p])), [profiles]);
  const accountMap = useMemo(() => new Map(budgetAccounts.map((a) => [a.id, a])), [budgetAccounts]);

  const pptkOptions = useMemo(
    () => profiles.filter((p) => p.is_active && (p.role === 'PPTK' || p.role === 'BPP')),
    [profiles],
  );

  const filteredPrograms = useMemo(
    () =>
      effectiveYearId === 'all'
        ? programs
        : programs.filter((p) => p.fiscal_year_id === effectiveYearId),
    [programs, effectiveYearId],
  );

  const filteredActivities = useMemo(() => {
    const allowedProg = new Set(
      (programId === 'all' ? filteredPrograms : filteredPrograms.filter((p) => p.id === programId)).map(
        (p) => p.id,
      ),
    );
    return activities.filter((a) => allowedProg.has(a.program_id));
  }, [activities, filteredPrograms, programId]);

  const assignmentsBySub = useMemo(() => {
    const map = new Map<string, Set<string>>();
    for (const ua of userAssignments) {
      if (!ua.is_active) continue;
      if (!map.has(ua.sub_activity_id)) map.set(ua.sub_activity_id, new Set());
      map.get(ua.sub_activity_id)?.add(ua.user_id);
    }
    return map;
  }, [userAssignments]);

  const scopedSubActivities = useMemo(() => {
    const allowedAct = new Set(
      (activityId === 'all'
        ? filteredActivities
        : filteredActivities.filter((a) => a.id === activityId)
      ).map((a) => a.id),
    );

    return subActivities.filter((sub) => {
      if (!sub.is_active) return false;
      if (!allowedAct.has(sub.activity_id)) return false;
      if (subActivityId !== 'all' && sub.id !== subActivityId) return false;

      if (sourceId !== 'all') {
        const hasSourceInDetails = budgetDetails.some(
          (d) =>
            d.is_active &&
            d.sub_activity_id === sub.id &&
            d.funding_source_id === sourceId &&
            (effectiveYearId === 'all' || d.fiscal_year_id === effectiveYearId),
        );
        if (sub.funding_source_id !== sourceId && !hasSourceInDetails) return false;
      }

      if (isBpp && pptkId !== 'all') {
        const assignedSet = assignmentsBySub.get(sub.id);
        const matchesPrimary = sub.pptk_id === pptkId;
        const matchesAssigned = assignedSet?.has(pptkId) ?? false;
        if (!matchesPrimary && !matchesAssigned) return false;
      }

      return true;
    });
  }, [
    subActivities,
    filteredActivities,
    activityId,
    subActivityId,
    sourceId,
    budgetDetails,
    effectiveYearId,
    isBpp,
    pptkId,
    assignmentsBySub,
  ]);

  const scopedSubIds = useMemo(() => new Set(scopedSubActivities.map((s) => s.id)), [scopedSubActivities]);

  const scopedDetails = useMemo(
    () =>
      budgetDetails.filter(
        (d) =>
          d.is_active &&
          scopedSubIds.has(d.sub_activity_id) &&
          (effectiveYearId === 'all' || d.fiscal_year_id === effectiveYearId) &&
          (sourceId === 'all' || d.funding_source_id === sourceId),
      ),
    [budgetDetails, scopedSubIds, effectiveYearId, sourceId],
  );

  const scopedTransactions = useMemo(
    () =>
      transactions.filter(
        (t) =>
          scopedSubIds.has(t.sub_activity_id) &&
          (effectiveYearId === 'all' || t.fiscal_year_id === effectiveYearId) &&
          (sourceId === 'all' || t.funding_source_id === sourceId) &&
          (!isBpp || pptkId === 'all' || t.pptk_id === pptkId),
      ),
    [transactions, scopedSubIds, effectiveYearId, sourceId, isBpp, pptkId],
  );

  const metrics = useMemo(() => {
    const subRows = scopedSubActivities.map((sub) => {
      const subDetailsForSource = scopedDetails.filter((d) => d.sub_activity_id === sub.id);
      let pagu = 0;
      if (sourceId !== 'all') {
        pagu =
          subDetailsForSource.length > 0
            ? subDetailsForSource.reduce((sum, d) => sum + Number(d.total_amount || 0), 0)
            : sub.funding_source_id === sourceId
              ? computeSubActivityOfficialPagu(sub, budgetDetails)
              : 0;
      } else {
        pagu = computeSubActivityOfficialPagu(sub, budgetDetails);
      }

      const subTx = scopedTransactions.filter((t) => t.sub_activity_id === sub.id);
      const realized = subTx
        .filter((t) => isRealizedTransaction(t.status))
        .reduce((sum, t) => sum + Number(t.gross_amount || 0), 0);
      const inProcess = subTx
        .filter((t) => isInProcessTransaction(t.status))
        .reduce((sum, t) => sum + Number(t.gross_amount || 0), 0);
      const lsRealized = subTx
        .filter((t) => t.mechanism === 'LS' && isRealizedTransaction(t.status))
        .reduce((sum, t) => sum + Number(t.gross_amount || 0), 0);

      const sisa = pagu - realized;
      const pct = pagu > 0 ? (realized / pagu) * 100 : 0;

      const assignedPptkNames: string[] = [];
      if (sub.pptk_id && profileMap.has(sub.pptk_id)) {
        assignedPptkNames.push(profileMap.get(sub.pptk_id)!.full_name);
      }
      for (const uid of assignmentsBySub.get(sub.id) ?? []) {
        const p = profileMap.get(uid);
        if (p && !assignedPptkNames.includes(p.full_name)) {
          assignedPptkNames.push(p.full_name);
        }
      }

      const fs = fundingMap.get(sub.funding_source_id);
      const act = activityMap.get(sub.activity_id);
      const prog = act ? programMap.get(act.program_id) : undefined;

      return {
        sub,
        prog,
        act,
        fs,
        pptkLabel: assignedPptkNames.length > 0 ? assignedPptkNames.join(', ') : 'Belum ditunjuk',
        pagu,
        realized,
        inProcess,
        lsRealized,
        sisa,
        pct,
      };
    });

    const totalPagu = subRows.reduce((sum, r) => sum + r.pagu, 0);
    const totalRealisasi = subRows.reduce((sum, r) => sum + r.realized, 0);
    const totalDalamProses = subRows.reduce((sum, r) => sum + r.inProcess, 0);
    const totalLs = subRows.reduce((sum, r) => sum + r.lsRealized, 0);
    const sisaAnggaran = totalPagu - totalRealisasi;
    const pctRealisasi = totalPagu > 0 ? (totalRealisasi / totalPagu) * 100 : 0;

    // Agregasi per Sumber Dana
    const sourceStatsMap = new Map<
      string,
      { id: string; code: string; name: string; pagu: number; realisasi: number; ls: number }
    >();

    for (const sub of scopedSubActivities) {
      const details = scopedDetails.filter((d) => d.sub_activity_id === sub.id);
      if (details.length > 0) {
        for (const d of details) {
          const fs = fundingMap.get(d.funding_source_id);
          const key = d.funding_source_id;
          const prev = sourceStatsMap.get(key) ?? {
            id: key,
            code: fs?.code ?? '-',
            name: fs?.name ?? 'Sumber Dana',
            pagu: 0,
            realisasi: 0,
            ls: 0,
          };
          prev.pagu += Number(d.total_amount || 0);
          sourceStatsMap.set(key, prev);
        }
      } else {
        const fs = fundingMap.get(sub.funding_source_id);
        const key = sub.funding_source_id;
        const prev = sourceStatsMap.get(key) ?? {
          id: key,
          code: fs?.code ?? '-',
          name: fs?.name ?? 'Sumber Dana',
          pagu: 0,
          realisasi: 0,
          ls: 0,
        };
        prev.pagu += Number(sub.pagu_anggaran || 0);
        sourceStatsMap.set(key, prev);
      }
    }

    for (const tx of scopedTransactions) {
      if (!isRealizedTransaction(tx.status)) continue;
      const fs = fundingMap.get(tx.funding_source_id);
      const prev = sourceStatsMap.get(tx.funding_source_id) ?? {
        id: tx.funding_source_id,
        code: fs?.code ?? '-',
        name: fs?.name ?? 'Sumber Dana',
        pagu: 0,
        realisasi: 0,
        ls: 0,
      };
      prev.realisasi += Number(tx.gross_amount || 0);
      if (tx.mechanism === 'LS') prev.ls += Number(tx.gross_amount || 0);
      sourceStatsMap.set(tx.funding_source_id, prev);
    }

    const bySource = Array.from(sourceStatsMap.values()).filter(
      (s) => s.pagu > 0 || s.realisasi > 0,
    );

    // Komposisi per Rekening Belanja (Top 6 berdasarkan budget_details atau realisasi)
    const accountStatsMap = new Map<
      string,
      { id: string; code: string; name: string; pagu: number; realisasi: number }
    >();
    for (const d of scopedDetails) {
      const acc = accountMap.get(d.account_id);
      const prev = accountStatsMap.get(d.account_id) ?? {
        id: d.account_id,
        code: acc?.code ?? '-',
        name: acc?.name ?? 'Rekening Belanja',
        pagu: 0,
        realisasi: 0,
      };
      prev.pagu += Number(d.total_amount || 0);
      accountStatsMap.set(d.account_id, prev);
    }
    for (const tx of scopedTransactions) {
      if (!isRealizedTransaction(tx.status)) continue;
      const acc = accountMap.get(tx.account_id);
      const prev = accountStatsMap.get(tx.account_id) ?? {
        id: tx.account_id,
        code: acc?.code ?? '-',
        name: acc?.name ?? 'Rekening Belanja',
        pagu: 0,
        realisasi: 0,
      };
      prev.realisasi += Number(tx.gross_amount || 0);
      accountStatsMap.set(tx.account_id, prev);
    }

    const byAccount = Array.from(accountStatsMap.values())
      .sort((a, b) => Math.max(b.pagu, b.realisasi) - Math.max(a.pagu, a.realisasi))
      .slice(0, 6);

    return {
      subRows,
      totalPagu,
      totalRealisasi,
      totalDalamProses,
      totalLs,
      sisaAnggaran,
      pctRealisasi,
      sourceCount: bySource.length,
      bySource,
      byAccount,
    };
  }, [
    scopedSubActivities,
    scopedDetails,
    scopedTransactions,
    sourceId,
    budgetDetails,
    profileMap,
    assignmentsBySub,
    fundingMap,
    activityMap,
    programMap,
    accountMap,
  ]);

  const maxSourceVal = useMemo(
    () => Math.max(...metrics.bySource.map((s) => Math.max(s.pagu, s.realisasi)), 1),
    [metrics.bySource],
  );
  const maxSubVal = useMemo(
    () => Math.max(...metrics.subRows.map((s) => Math.max(s.pagu, s.realized)), 1),
    [metrics.subRows],
  );
  const totalAccountSum = useMemo(
    () => metrics.byAccount.reduce((sum, a) => sum + Math.max(a.pagu, a.realisasi), 0),
    [metrics.byAccount],
  );

  const paginatedRows = useMemo(
    () => metrics.subRows.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE),
    [metrics.subRows, page],
  );

  const resetFilters = () => {
    setSourceId('all');
    setProgramId('all');
    setActivityId('all');
    setSubActivityId('all');
    setPptkId('all');
    setPage(1);
  };

  return (
    <div className="space-y-6">
      {/* Filter Dashboard Anggaran */}
      <div className="rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-xs font-semibold text-slate-800 dark:text-slate-100">Filter Monitoring Anggaran DPA</h3>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Realisasi menghitung transaksi berstatus Disetujui, Dibayar, Dipertanggungjawabkan, atau Dibukukan.
            </p>
          </div>
          <button
            type="button"
            onClick={resetFilters}
            className="text-xs font-medium text-[#0284C7] dark:text-sky-400 hover:underline"
          >
            Reset Filter
          </button>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
          <select
            aria-label="Filter Tahun Anggaran"
            value={effectiveYearId}
            onChange={(e) => {
              setYearId(e.target.value);
              setProgramId('all');
              setActivityId('all');
              setSubActivityId('all');
              setPage(1);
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

          <select
            aria-label="Filter Sumber Dana"
            value={sourceId}
            onChange={(e) => {
              setSourceId(e.target.value);
              setPage(1);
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

          <select
            aria-label="Filter Program"
            value={programId}
            onChange={(e) => {
              setProgramId(e.target.value);
              setActivityId('all');
              setSubActivityId('all');
              setPage(1);
            }}
            className="rounded-lg border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] px-3 py-2 text-xs text-slate-700 dark:text-slate-200 outline-hidden focus:border-[#0284C7]"
          >
            <option value="all">Semua Program</option>
            {filteredPrograms.map((p) => (
              <option key={p.id} value={p.id}>
                {p.code} · {p.name}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter Kegiatan"
            value={activityId}
            onChange={(e) => {
              setActivityId(e.target.value);
              setSubActivityId('all');
              setPage(1);
            }}
            className="rounded-lg border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] px-3 py-2 text-xs text-slate-700 dark:text-slate-200 outline-hidden focus:border-[#0284C7]"
          >
            <option value="all">Semua Kegiatan</option>
            {filteredActivities.map((a) => (
              <option key={a.id} value={a.id}>
                {a.code} · {a.name}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter Subkegiatan"
            value={subActivityId}
            onChange={(e) => {
              setSubActivityId(e.target.value);
              setPage(1);
            }}
            className="rounded-lg border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] px-3 py-2 text-xs text-slate-700 dark:text-slate-200 outline-hidden focus:border-[#0284C7]"
          >
            <option value="all">Semua Subkegiatan</option>
            {subActivities.map((s) => (
              <option key={s.id} value={s.id}>
                {s.code} · {s.name}
              </option>
            ))}
          </select>

          {isBpp ? (
            <select
              aria-label="Filter PPTK"
              value={pptkId}
              onChange={(e) => {
                setPptkId(e.target.value);
                setPage(1);
              }}
              className="rounded-lg border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] px-3 py-2 text-xs text-slate-700 dark:text-slate-200 outline-hidden focus:border-[#0284C7]"
            >
              <option value="all">Semua PPTK</option>
              {pptkOptions.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.full_name}
                </option>
              ))}
            </select>
          ) : (
            <div className="flex items-center rounded-lg border border-slate-200 dark:border-[#2B3052] bg-slate-50 dark:bg-[#171A30] px-3 py-2 text-xs text-slate-600 dark:text-slate-300 truncate">
              PPTK: {profile.full_name}
            </div>
          )}
        </div>
      </div>

      {/* 6 Kartu Indikator Anggaran */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        <div className="rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] p-4">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>Total Pagu Anggaran</span>
            <FolderKanban className="h-4 w-4 text-[#0F2544] dark:text-violet-300" />
          </div>
          <div className="mt-2 font-mono text-lg font-bold text-[#0F2544] dark:text-violet-300 tabular-nums">
            {formatRupiah(metrics.totalPagu)}
          </div>
          <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">Pagu resmi DPA terfilter</div>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] p-4">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>Total Realisasi</span>
            <Wallet className="h-4 w-4 text-[#0284C7] dark:text-sky-400" />
          </div>
          <div className="mt-2 font-mono text-lg font-bold text-[#0284C7] dark:text-sky-400 tabular-nums">
            {formatRupiah(metrics.totalRealisasi)}
          </div>
          <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
            Termasuk LS {formatCompactRupiah(metrics.totalLs)}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] p-4">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>Sisa Anggaran</span>
            <Coins className="h-4 w-4 text-[#0D9488] dark:text-teal-400" />
          </div>
          <div
            className={`mt-2 font-mono text-lg font-bold tabular-nums ${
              metrics.sisaAnggaran < 0 ? 'text-red-600 dark:text-rose-400' : 'text-[#0D9488] dark:text-teal-400'
            }`}
          >
            {formatRupiah(metrics.sisaAnggaran)}
          </div>
          <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
            Dalam proses: {formatCompactRupiah(metrics.totalDalamProses)}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] p-4">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>Persentase Realisasi</span>
            <Percent className="h-4 w-4 text-[#0F2544] dark:text-violet-300" />
          </div>
          <div className="mt-2 font-mono text-lg font-bold text-slate-900 dark:text-white tabular-nums">
            {metrics.pctRealisasi.toFixed(1)}%
          </div>
          <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-[#252A4B]">
            <div
              className="h-full bg-[#0284C7]"
              style={{ width: `${Math.min(100, Math.max(0, metrics.pctRealisasi))}%` }}
            />
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] p-4">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>Jumlah Subkegiatan</span>
            <Activity className="h-4 w-4 text-slate-500 dark:text-slate-400" />
          </div>
          <div className="mt-2 font-mono text-lg font-bold text-slate-900 dark:text-white tabular-nums">
            {metrics.subRows.length}
          </div>
          <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">Subkegiatan aktif terfilter</div>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] p-4">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>Jumlah Sumber Dana</span>
            <Landmark className="h-4 w-4 text-[#D97706] dark:text-amber-400" />
          </div>
          <div className="mt-2 font-mono text-lg font-bold text-slate-900 dark:text-white tabular-nums">
            {metrics.sourceCount}
          </div>
          <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">Sumber pembiayaan aktif</div>
        </div>
      </div>

      {/* 4 Grafik Analitik Anggaran */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Grafik 1: Pagu & Realisasi per Sumber Dana */}
        <div className="rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] p-5">
          <div className="flex items-center justify-between border-b border-slate-100 dark:border-[#272D4F] pb-3">
            <div>
              <h3 className="font-display text-sm font-bold text-slate-900 dark:text-white">
                Pagu & Realisasi per Sumber Dana
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Perbandingan pagu APBD dan realisasi serapan lintas sumber dana
              </p>
            </div>
            <BarChart3 className="h-4 w-4 text-slate-400" />
          </div>

          {metrics.bySource.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
              Belum ada data pagu per sumber dana.
            </div>
          ) : (
            <div className="mt-4 space-y-4">
              {metrics.bySource.map((s) => {
                const paguW = Math.max(4, Math.round((s.pagu / maxSourceVal) * 100));
                const realW = Math.round((s.realisasi / maxSourceVal) * 100);
                return (
                  <div key={s.id} className="space-y-1.5">
                    <div className="flex items-baseline justify-between gap-2 text-xs">
                      <span className="font-medium text-slate-800 dark:text-slate-100 truncate">
                        <span className="font-mono font-semibold text-[#0F2544] dark:text-violet-300">{s.code}</span> ·{' '}
                        {s.name}
                      </span>
                      <span className="font-mono text-slate-700 dark:text-slate-200 tabular-nums shrink-0">
                        {formatCompactRupiah(s.realisasi)} / {formatCompactRupiah(s.pagu)}
                      </span>
                    </div>
                    <div className="space-y-1">
                      <div className="h-2 w-full overflow-hidden rounded-sm bg-slate-100 dark:bg-[#252A4B]">
                        <div className="h-full bg-[#0F2544] dark:bg-[#7C3AED]" style={{ width: `${paguW}%` }} />
                      </div>
                      <div className="h-2 w-full overflow-hidden rounded-sm bg-slate-100 dark:bg-[#252A4B]">
                        <div className="h-full bg-[#0284C7]" style={{ width: `${realW}%` }} />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Grafik 2: Pagu & Realisasi per Subkegiatan */}
        <div className="rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] p-5">
          <div className="flex items-center justify-between border-b border-slate-100 dark:border-[#272D4F] pb-3">
            <div>
              <h3 className="font-display text-sm font-bold text-slate-900 dark:text-white">
                Pagu & Realisasi per Subkegiatan
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                6 subkegiatan teratas berdasarkan besaran pagu anggaran
              </p>
            </div>
            <BarChart3 className="h-4 w-4 text-slate-400" />
          </div>

          {metrics.subRows.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
              Belum ada data subkegiatan terfilter.
            </div>
          ) : (
            <div className="mt-4 space-y-4">
              {[...metrics.subRows]
                .sort((a, b) => b.pagu - a.pagu)
                .slice(0, 6)
                .map((row) => {
                  const paguW = Math.max(4, Math.round((row.pagu / maxSubVal) * 100));
                  const realW = Math.round((row.realized / maxSubVal) * 100);
                  return (
                    <div key={row.sub.id} className="space-y-1.5">
                      <div className="flex items-baseline justify-between gap-2 text-xs">
                        <span className="font-medium text-slate-800 dark:text-slate-100 truncate">
                          <span className="font-mono text-[#0F2544] dark:text-violet-300">{row.sub.code}</span> ·{' '}
                          {row.sub.name}
                        </span>
                        <span className="font-mono text-slate-700 dark:text-slate-200 tabular-nums shrink-0">
                          {formatCompactRupiah(row.pagu)}
                        </span>
                      </div>
                      <div className="space-y-1">
                        <div className="h-2 w-full overflow-hidden rounded-sm bg-slate-100 dark:bg-[#252A4B]">
                          <div className="h-full bg-[#0F2544] dark:bg-[#7C3AED]" style={{ width: `${paguW}%` }} />
                        </div>
                        <div className="h-2 w-full overflow-hidden rounded-sm bg-slate-100 dark:bg-[#252A4B]">
                          <div className="h-full bg-[#0D9488]" style={{ width: `${realW}%` }} />
                        </div>
                      </div>
                    </div>
                  );
                })}
            </div>
          )}
        </div>

        {/* Grafik 3: Persentase Realisasi per Subkegiatan */}
        <div className="rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] p-5">
          <div className="border-b border-slate-100 dark:border-[#272D4F] pb-3">
            <h3 className="font-display text-sm font-bold text-slate-900 dark:text-white">
              Persentase Realisasi per Subkegiatan
            </h3>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Tingkat penyerapan anggaran (%) terhadap pagu masing-masing subkegiatan
            </p>
          </div>
          {metrics.subRows.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
              Belum ada subkegiatan untuk diukur.
            </div>
          ) : (
            <div className="mt-4 space-y-3.5">
              {metrics.subRows.slice(0, 6).map((row) => (
                <div key={row.sub.id} className="space-y-1">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="text-slate-700 dark:text-slate-200 truncate">{row.sub.name}</span>
                    <span
                      className={`font-mono font-semibold tabular-nums shrink-0 ${
                        row.pct > 100
                          ? 'text-red-600 dark:text-rose-400'
                          : row.pct >= 80
                            ? 'text-[#0D9488] dark:text-teal-400'
                            : 'text-[#0F2544] dark:text-violet-300'
                      }`}
                    >
                      {row.pct.toFixed(1)}%
                    </span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-sm bg-slate-100 dark:bg-[#252A4B]">
                    <div
                      className={`h-full ${
                        row.pct > 100
                          ? 'bg-red-600'
                          : row.pct >= 80
                            ? 'bg-[#0D9488]'
                            : 'bg-[#0284C7]'
                      }`}
                      style={{ width: `${Math.min(100, Math.max(0, row.pct))}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Grafik 4: Komposisi Anggaran per Rekening Belanja */}
        <div className="rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] p-5">
          <div className="border-b border-slate-100 dark:border-[#272D4F] pb-3">
            <h3 className="font-display text-sm font-bold text-slate-900 dark:text-white">
              Komposisi Anggaran per Rekening Belanja
            </h3>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Distribusi pagu rincian belanja berdasarkan kode rekening sub rincian objek
            </p>
          </div>
          {metrics.byAccount.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
              Belum ada rincian rekening belanja terdaftar pada filter ini.
            </div>
          ) : (
            <div className="mt-4 space-y-3.5">
              {metrics.byAccount.map((acc) => {
                const basis = Math.max(acc.pagu, acc.realisasi);
                const share = totalAccountSum > 0 ? (basis / totalAccountSum) * 100 : 0;
                return (
                  <div key={acc.id} className="space-y-1">
                    <div className="flex items-baseline justify-between gap-2 text-xs">
                      <span className="text-slate-800 dark:text-slate-100 truncate">
                        <span className="font-mono font-semibold text-[#0F2544] dark:text-violet-300">{acc.code}</span> ·{' '}
                        {acc.name}
                      </span>
                      <span className="font-mono text-slate-700 dark:text-slate-200 tabular-nums shrink-0">
                        {formatCompactRupiah(acc.pagu)} ({share.toFixed(1)}%)
                      </span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-sm bg-slate-100 dark:bg-[#252A4B]">
                      <div className="h-full bg-[#D97706]" style={{ width: `${share}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Tabel Monitoring Anggaran */}
      <div className="overflow-hidden rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B]">
        <div className="border-b border-slate-200 dark:border-[#2B3052] px-6 py-4">
          <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
            Tabel Monitoring Anggaran per Subkegiatan
          </h3>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Ringkasan pagu DPA, realisasi definitif, sisa anggaran, dan persentase serapan
          </p>
        </div>

        {metrics.subRows.length === 0 ? (
          <div className="px-6 py-12 text-center text-xs text-slate-500 dark:text-slate-400">
            Tidak ada data subkegiatan yang sesuai dengan filter monitoring anggaran.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 dark:border-[#2B3052] bg-slate-50 dark:bg-[#171A30] text-xs font-semibold text-slate-600 dark:text-slate-300">
                  <th className="px-6 py-3">No</th>
                  <th className="px-4 py-3">Subkegiatan</th>
                  <th className="px-4 py-3">PPTK</th>
                  <th className="px-4 py-3">Sumber Dana</th>
                  <th className="px-4 py-3 text-right">Pagu</th>
                  <th className="px-4 py-3 text-right">Realisasi</th>
                  <th className="px-4 py-3 text-right">Sisa</th>
                  <th className="px-6 py-3 text-right">Persentase</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-[#272D4F]">
                {paginatedRows.map((row, idx) => (
                  <tr key={row.sub.id} className="hover:bg-slate-50/70 dark:hover:bg-[#242847]/70">
                    <td className="px-6 py-3.5 font-mono text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                      {(page - 1) * PAGE_SIZE + idx + 1}
                    </td>
                    <td className="px-4 py-3.5">
                      <div className="font-mono text-xs font-semibold text-[#0F2544] dark:text-violet-300 tabular-nums">
                        {row.sub.code}
                      </div>
                      <div className="text-xs font-medium text-slate-900 dark:text-white">{row.sub.name}</div>
                    </td>
                    <td className="px-4 py-3.5 text-xs text-slate-700 dark:text-slate-200">{row.pptkLabel}</td>
                    <td className="px-4 py-3.5 text-xs text-slate-700 dark:text-slate-200 whitespace-nowrap">
                      {row.fs ? `${row.fs.code} · ${row.fs.name}` : '-'}
                    </td>
                    <td className="px-4 py-3.5 text-right font-mono text-xs font-semibold text-slate-900 dark:text-white tabular-nums whitespace-nowrap">
                      {formatRupiah(row.pagu)}
                    </td>
                    <td className="px-4 py-3.5 text-right font-mono text-xs font-medium text-[#0284C7] dark:text-sky-400 tabular-nums whitespace-nowrap">
                      {formatRupiah(row.realized)}
                    </td>
                    <td
                      className={`px-4 py-3.5 text-right font-mono text-xs font-semibold tabular-nums whitespace-nowrap ${
                        row.sisa < 0 ? 'text-red-600 dark:text-rose-400' : 'text-[#0D9488] dark:text-teal-400'
                      }`}
                    >
                      {formatRupiah(row.sisa)}
                    </td>
                    <td className="px-6 py-3.5 text-right font-mono text-xs font-semibold text-slate-900 dark:text-white tabular-nums whitespace-nowrap">
                      {row.pct.toFixed(1)}%
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <Pagination
          currentPage={page}
          totalItems={metrics.subRows.length}
          pageSize={PAGE_SIZE}
          onPageChange={setPage}
        />
      </div>
    </div>
  );
}
