import { useMemo, useState } from 'react';
import { FileSpreadsheet, Printer } from 'lucide-react';
import {
  INDONESIAN_MONTHS,
  computeLedgerWithFilters,
  formatPeriodLabel,
} from '../../lib/bookkeepingEngine.ts';
import { exportReportToExcel, printReportToPdf } from '../../lib/bookkeepingExport.ts';
import { formatRupiah } from '../../lib/format.ts';
import type {
  ActivityItem,
  BookkeepingEntry,
  BudgetAccount,
  BudgetDetail,
  FiscalYear,
  FundingSource,
  Profile,
  ProgramItem,
  SubActivityItem,
} from '../../types/smartbpp.ts';

interface SubRincianObjekTabProps {
  profile: Profile;
  fiscalYears: FiscalYear[];
  selectedFiscalYearId: string;
  fundingSources: FundingSource[];
  programs: ProgramItem[];
  activities: ActivityItem[];
  subActivities: SubActivityItem[];
  budgetAccounts: BudgetAccount[];
  budgetDetails: BudgetDetail[];
  entries: BookkeepingEntry[];
}

export function SubRincianObjekTab({
  profile,
  fiscalYears,
  selectedFiscalYearId,
  fundingSources,
  programs,
  activities,
  subActivities,
  budgetAccounts,
  budgetDetails,
  entries,
}: SubRincianObjekTabProps) {
  const [month, setMonth] = useState<number | 'all'>('all');
  const [fundingSourceId, setFundingSourceId] = useState('all');
  const [subActivityId, setSubActivityId] = useState('all');
  const [accountId, setAccountId] = useState('all');
  const [viewType, setViewType] = useState<'summary' | 'detail'>('summary');

  const activeYear =
    fiscalYears.find((f) => f.id === selectedFiscalYearId)?.year ?? new Date().getFullYear();

  const progMap = useMemo(() => new Map(programs.map((p) => [p.id, p])), [programs]);
  const actMap = useMemo(() => new Map(activities.map((a) => [a.id, a])), [activities]);
  const subMap = useMemo(() => new Map(subActivities.map((s) => [s.id, s])), [subActivities]);
  const accMap = useMemo(() => new Map(budgetAccounts.map((a) => [a.id, a])), [budgetAccounts]);
  const fsMap = useMemo(() => new Map(fundingSources.map((f) => [f.id, f])), [fundingSources]);

  const sroLedger = useMemo(
    () =>
      computeLedgerWithFilters({
        allEntries: entries,
        bookType: 'SUB_RINCIAN_OBJEK',
        fiscalYearId: selectedFiscalYearId,
        month,
        year: activeYear,
        fundingSourceId,
        subActivityId,
        accountId,
      }),
    [entries, selectedFiscalYearId, month, activeYear, fundingSourceId, subActivityId, accountId],
  );

  const groupedSummary = useMemo(() => {
    const paguMap = new Map<string, number>();
    for (const bd of budgetDetails) {
      if (bd.fiscal_year_id !== selectedFiscalYearId || !bd.is_active) continue;
      if (fundingSourceId !== 'all' && bd.funding_source_id !== fundingSourceId) continue;
      if (subActivityId !== 'all' && bd.sub_activity_id !== subActivityId) continue;
      if (accountId !== 'all' && bd.account_id !== accountId) continue;
      const key = `${bd.funding_source_id}::${bd.sub_activity_id}::${bd.account_id}`;
      paguMap.set(key, (paguMap.get(key) ?? 0) + Number(bd.total_amount || 0));
    }

    const realizedMap = new Map<
      string,
      {
        fundingSourceId: string;
        subActivityId: string;
        accountId: string;
        upGuTu: number;
        ls: number;
      }
    >();

    for (const { entry } of sroLedger.rows) {
      if (entry.is_cash_shift) continue;
      const fsId = entry.funding_source_id ?? '';
      const subId = entry.sub_activity_id ?? '';
      const accId = entry.account_id ?? '';
      const key = `${fsId}::${subId}::${accId}`;
      const existing = realizedMap.get(key) ?? {
        fundingSourceId: fsId,
        subActivityId: subId,
        accountId: accId,
        upGuTu: 0,
        ls: 0,
      };
      const delta = Number(entry.expense_amount || 0) - Number(entry.receipt_amount || 0);
      if (entry.mechanism === 'LS' || entry.is_ls_non_cash) {
        existing.ls += delta;
      } else {
        existing.upGuTu += delta;
      }
      realizedMap.set(key, existing);
    }

    const allKeys = new Set([...paguMap.keys(), ...realizedMap.keys()]);
    return Array.from(allKeys)
      .map((key) => {
        const [fsId, subId, accId] = key.split('::');
        const r = realizedMap.get(key);
        const pagu = paguMap.get(key) ?? 0;
        const upGuTu = r?.upGuTu ?? 0;
        const ls = r?.ls ?? 0;
        const total = upGuTu + ls;
        const sub = subMap.get(subId);
        const act = sub ? actMap.get(sub.activity_id) : undefined;
        const prog = act ? progMap.get(act.program_id) : undefined;
        return {
          key,
          fs: fsMap.get(fsId),
          prog,
          act,
          sub,
          acc: accMap.get(accId),
          pagu,
          upGuTu,
          ls,
          total,
          remaining: pagu - total,
        };
      })
      .sort((a, b) =>
        `${a.sub?.code ?? ''}${a.acc?.code ?? ''}`.localeCompare(
          `${b.sub?.code ?? ''}${b.acc?.code ?? ''}`,
        ),
      );
  }, [
    budgetDetails,
    selectedFiscalYearId,
    fundingSourceId,
    subActivityId,
    accountId,
    sroLedger.rows,
    subMap,
    actMap,
    progMap,
    fsMap,
    accMap,
  ]);

  const totals = useMemo(
    () =>
      groupedSummary.reduce(
        (acc, row) => ({
          pagu: acc.pagu + row.pagu,
          upGuTu: acc.upGuTu + row.upGuTu,
          ls: acc.ls + row.ls,
          total: acc.total + row.total,
        }),
        { pagu: 0, upGuTu: 0, ls: 0, total: 0 },
      ),
    [groupedSummary],
  );

  const periodLabel =
    month === 'all' ? `Tahun Anggaran ${activeYear}` : formatPeriodLabel(activeYear, month);

  const buildPayload = () => ({
    title: 'BUKU PEMBANTU PER SUB RINCIAN OBJEK BELANJA',
    subtitle: `Tahun Anggaran ${activeYear} · Realisasi Bruto UP/GU/TU dan LS vs Pagu DPA`,
    periodLabel,
    unitName: profile.bidang,
    printedBy: `${profile.full_name} (${profile.nip || 'BPP'})`,
    columns: [
      { key: 'sumber', label: 'Sumber Dana', align: 'left' as const },
      { key: 'subkegiatan', label: 'Subkegiatan', align: 'left' as const },
      { key: 'kodeRekening', label: 'Kode Rekening', align: 'left' as const },
      { key: 'uraianRekening', label: 'Uraian Rekening Belanja', align: 'left' as const },
      { key: 'pagu', label: 'Pagu Anggaran', align: 'right' as const, isCurrency: true },
      { key: 'upgutu', label: 'Belanja UP/GU/TU', align: 'right' as const, isCurrency: true },
      { key: 'ls', label: 'Belanja LS', align: 'right' as const, isCurrency: true },
      { key: 'total', label: 'Total Realisasi', align: 'right' as const, isCurrency: true },
      { key: 'sisa', label: 'Sisa Anggaran', align: 'right' as const, isCurrency: true },
    ],
    rows: groupedSummary.map((r) => ({
      sumber: r.fs?.code ?? '-',
      subkegiatan: r.sub ? `${r.sub.code} · ${r.sub.name}` : '-',
      kodeRekening: r.acc?.code ?? '-',
      uraianRekening: r.acc?.name ?? '-',
      pagu: r.pagu,
      upgutu: r.upGuTu,
      ls: r.ls,
      total: r.total,
      sisa: r.remaining,
    })),
    summaryItems: [
      { label: 'Total Pagu Terfilter', value: totals.pagu, isCurrency: true },
      { label: 'Realisasi UP/GU/TU', value: totals.upGuTu, isCurrency: true },
      { label: 'Realisasi LS (Non-Kas BPP)', value: totals.ls, isCurrency: true },
      { label: 'Total Realisasi Bruto', value: totals.total, isCurrency: true },
    ],
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] px-6 py-4">
        <div>
          <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
            Buku Pembantu Sub Rincian Objek Belanja
          </h2>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Rekapitulasi & buku rincian realisasi bruto belanja UP/GU/TU dan LS per Subkegiatan serta Kode Rekening (tidak memasukkan transaksi belum dibayar maupun pergeseran kas)
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setViewType('summary')}
            className={`rounded-lg px-3 py-2 text-xs font-medium ${
              viewType === 'summary'
                ? 'bg-[#0F2544] dark:bg-[#7C3AED] text-white'
                : 'border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] text-slate-700 dark:text-slate-200'
            }`}
          >
            Rekap per Rekening
          </button>
          <button
            type="button"
            onClick={() => setViewType('detail')}
            className={`rounded-lg px-3 py-2 text-xs font-medium ${
              viewType === 'detail'
                ? 'bg-[#0F2544] dark:bg-[#7C3AED] text-white'
                : 'border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] text-slate-700 dark:text-slate-200'
            }`}
          >
            Rincian Transaksi SRO ({sroLedger.rows.length})
          </button>
          <button
            type="button"
            onClick={() => printReportToPdf(buildPayload())}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200"
          >
            <Printer className="h-3.5 w-3.5" />
            <span>PDF</span>
          </button>
          <button
            type="button"
            onClick={() =>
              exportReportToExcel(buildPayload(), `Buku_Sub_Rincian_Objek_${activeYear}`)
            }
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#0284C7] px-3 py-2 text-xs font-medium text-white"
          >
            <FileSpreadsheet className="h-3.5 w-3.5" />
            <span>Excel</span>
          </button>
        </div>
      </div>

      {/* Filter */}
      <div className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] p-4 sm:grid-cols-2 lg:grid-cols-4">
        <label className="text-xs text-slate-600 dark:text-slate-300">
          <span className="mb-1 block font-medium">Bulan</span>
          <select
            value={month}
            onChange={(e) => setMonth(e.target.value === 'all' ? 'all' : Number(e.target.value))}
            className="w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-2.5 py-1.5 text-xs text-slate-900 dark:text-white"
          >
            <option value="all">Semua Bulan ({activeYear})</option>
            {INDONESIAN_MONTHS.map((m, idx) => (
              <option key={m} value={idx + 1}>
                {m}
              </option>
            ))}
          </select>
        </label>

        <label className="text-xs text-slate-600 dark:text-slate-300">
          <span className="mb-1 block font-medium">Sumber Dana</span>
          <select
            value={fundingSourceId}
            onChange={(e) => setFundingSourceId(e.target.value)}
            className="w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-2.5 py-1.5 text-xs text-slate-900 dark:text-white"
          >
            <option value="all">Semua Sumber Dana</option>
            {fundingSources.map((fs) => (
              <option key={fs.id} value={fs.id}>
                {fs.code} · {fs.name}
              </option>
            ))}
          </select>
        </label>

        <label className="text-xs text-slate-600 dark:text-slate-300">
          <span className="mb-1 block font-medium">Subkegiatan</span>
          <select
            value={subActivityId}
            onChange={(e) => setSubActivityId(e.target.value)}
            className="w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-2.5 py-1.5 text-xs text-slate-900 dark:text-white"
          >
            <option value="all">Semua Subkegiatan</option>
            {subActivities.map((s) => (
              <option key={s.id} value={s.id}>
                {s.code} · {s.name}
              </option>
            ))}
          </select>
        </label>

        <label className="text-xs text-slate-600 dark:text-slate-300">
          <span className="mb-1 block font-medium">Kode Rekening</span>
          <select
            value={accountId}
            onChange={(e) => setAccountId(e.target.value)}
            className="w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-2.5 py-1.5 text-xs text-slate-900 dark:text-white"
          >
            <option value="all">Semua Rekening Belanja</option>
            {budgetAccounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.code} · {a.name}
              </option>
            ))}
          </select>
        </label>
      </div>

      {/* Ringkasan KPI SRO */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
        <div className="rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] px-5 py-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">Total Pagu Rincian</div>
          <div className="mt-1.5 font-mono text-lg font-bold text-slate-900 dark:text-white tabular-nums">
            {formatRupiah(totals.pagu)}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] px-5 py-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">Realisasi UP / GU / TU</div>
          <div className="mt-1.5 font-mono text-lg font-bold text-[#0284C7] dark:text-sky-400 tabular-nums">
            {formatRupiah(totals.upGuTu)}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] px-5 py-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">Realisasi LS</div>
          <div className="mt-1.5 font-mono text-lg font-bold text-[#D97706] dark:text-amber-400 tabular-nums">
            {formatRupiah(totals.ls)}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] px-5 py-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">Sisa Anggaran DPA</div>
          <div className="mt-1.5 font-mono text-lg font-bold text-[#0D9488] dark:text-teal-400 tabular-nums">
            {formatRupiah(totals.pagu - totals.total)}
          </div>
        </div>
      </div>

      {viewType === 'summary' ? (
        <section className="overflow-hidden rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B]">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-[#2B3052] bg-slate-50 dark:bg-[#171A30] font-semibold text-slate-700 dark:text-slate-200">
                  <th className="px-4 py-3">Sumber / Subkegiatan</th>
                  <th className="px-4 py-3">Kode & Uraian Rekening</th>
                  <th className="px-4 py-3 text-right whitespace-nowrap">Pagu Anggaran</th>
                  <th className="px-4 py-3 text-right whitespace-nowrap">Belanja UP/GU/TU</th>
                  <th className="px-4 py-3 text-right whitespace-nowrap">Belanja LS</th>
                  <th className="px-4 py-3 text-right whitespace-nowrap">Total Realisasi</th>
                  <th className="px-4 py-3 text-right whitespace-nowrap">Sisa Anggaran</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-[#272D4F]">
                {groupedSummary.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-6 py-10 text-center text-slate-500 dark:text-slate-400">
                      Belum ada data anggaran maupun realisasi Sub Rincian Objek pada filter ini.
                    </td>
                  </tr>
                ) : (
                  groupedSummary.map((row) => (
                    <tr key={row.key} className="hover:bg-slate-50/80 dark:hover:bg-[#242847]/80">
                      <td className="px-4 py-3">
                        <div className="font-semibold text-[#0F2544] dark:text-violet-300">
                          {row.fs?.code ?? '-'} · {row.sub?.code ?? '-'}
                        </div>
                        <div className="text-[11px] text-slate-600 dark:text-slate-300">{row.sub?.name ?? '-'}</div>
                        {row.prog && (
                          <div className="text-[10px] text-slate-400">
                            {row.prog.code} / {row.act?.code}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-mono font-semibold text-slate-900 dark:text-white">
                          {row.acc?.code ?? '-'}
                        </div>
                        <div className="text-[11px] text-slate-600 dark:text-slate-300">{row.acc?.name ?? '-'}</div>
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-slate-700 dark:text-slate-200 tabular-nums whitespace-nowrap">
                        {formatRupiah(row.pagu)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono font-medium text-[#0284C7] dark:text-sky-400 tabular-nums whitespace-nowrap">
                        {formatRupiah(row.upGuTu)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono font-medium text-[#D97706] dark:text-amber-400 tabular-nums whitespace-nowrap">
                        {formatRupiah(row.ls)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono font-bold text-[#0F2544] dark:text-violet-300 tabular-nums whitespace-nowrap">
                        {formatRupiah(row.total)}
                      </td>
                      <td
                        className={`px-4 py-3 text-right font-mono font-semibold tabular-nums whitespace-nowrap ${
                          row.remaining < 0 ? 'text-red-700 dark:text-rose-300' : 'text-[#0D9488] dark:text-teal-400'
                        }`}
                      >
                        {formatRupiah(row.remaining)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      ) : (
        <section className="overflow-hidden rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B]">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-[#2B3052] bg-slate-50 dark:bg-[#171A30] font-semibold text-slate-700 dark:text-slate-200">
                  <th className="px-4 py-3">Tanggal</th>
                  <th className="px-4 py-3">No. Bukti</th>
                  <th className="px-4 py-3">Subkegiatan & Rekening</th>
                  <th className="px-4 py-3">Uraian Realisasi</th>
                  <th className="px-4 py-3 text-right">UP / GU / TU</th>
                  <th className="px-4 py-3 text-right">LS</th>
                  <th className="px-4 py-3 text-right">Akumulasi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-[#272D4F]">
                {sroLedger.rows.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-6 py-10 text-center text-slate-500 dark:text-slate-400">
                      Belum ada entri buku pembantu Sub Rincian Objek pada filter ini.
                    </td>
                  </tr>
                ) : (
                  sroLedger.rows.map(({ entry, runningBalance }) => {
                    const isLs = entry.mechanism === 'LS' || entry.is_ls_non_cash;
                    const sub = entry.sub_activity_id ? subMap.get(entry.sub_activity_id) : undefined;
                    const acc = entry.account_id ? accMap.get(entry.account_id) : undefined;
                    return (
                      <tr key={entry.id} className="hover:bg-slate-50/80 dark:hover:bg-[#242847]/80">
                        <td className="px-4 py-3 font-mono text-slate-700 dark:text-slate-200 tabular-nums whitespace-nowrap">
                          {entry.entry_date}
                        </td>
                        <td className="px-4 py-3 font-mono font-medium text-[#0F2544] dark:text-violet-300 whitespace-nowrap">
                          {entry.proof_number || entry.source_number}
                        </td>
                        <td className="px-4 py-3">
                          <div className="font-mono font-semibold text-slate-900 dark:text-white">
                            {acc?.code ?? '-'}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">{sub?.name ?? '-'}</div>
                        </td>
                        <td className="px-4 py-3 text-slate-800 dark:text-slate-100">{entry.description}</td>
                        <td className="px-4 py-3 text-right font-mono text-[#0284C7] dark:text-sky-400 tabular-nums">
                          {!isLs ? formatRupiah(entry.expense_amount - entry.receipt_amount) : '-'}
                        </td>
                        <td className="px-4 py-3 text-right font-mono text-[#D97706] dark:text-amber-400 tabular-nums">
                          {isLs ? formatRupiah(entry.expense_amount - entry.receipt_amount) : '-'}
                        </td>
                        <td className="px-4 py-3 text-right font-mono font-bold text-[#0F2544] dark:text-violet-300 tabular-nums">
                          {formatRupiah(runningBalance)}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
