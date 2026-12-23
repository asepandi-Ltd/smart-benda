import { useMemo, useState } from 'react';
import { RotateCcw, Search } from 'lucide-react';
import { formatDateID, formatRupiah } from '../lib/format.ts';
import type {
  BudgetAccount,
  ExpenseCategoryItem,
  ExpenseProposal,
  FiscalYear,
  FundingSource,
  PaymentMechanism,
  Profile,
  SubActivityItem,
  TransactionRecord,
  TransactionSpjStatus,
  TransactionStatus,
} from '../types/smartbpp.ts';
import { Pagination } from './Pagination.tsx';

interface MonitoringTransaksiViewProps {
  profile: Profile;
  activeFiscalYear: FiscalYear | null;
  fiscalYears: FiscalYear[];
  fundingSources: FundingSource[];
  subActivities: SubActivityItem[];
  budgetAccounts: BudgetAccount[];
  profiles: Profile[];
  expenseCategories: ExpenseCategoryItem[];
  proposals: ExpenseProposal[];
  transactions: TransactionRecord[];
}

const PAGE_SIZE = 10;

const MONTHS = [
  { value: '01', label: 'Januari' },
  { value: '02', label: 'Februari' },
  { value: '03', label: 'Maret' },
  { value: '04', label: 'April' },
  { value: '05', label: 'Mei' },
  { value: '06', label: 'Juni' },
  { value: '07', label: 'Juli' },
  { value: '08', label: 'Agustus' },
  { value: '09', label: 'September' },
  { value: '10', label: 'Oktober' },
  { value: '11', label: 'November' },
  { value: '12', label: 'Desember' },
];

export function MonitoringTransaksiView({
  profile,
  activeFiscalYear,
  fiscalYears,
  fundingSources,
  subActivities,
  budgetAccounts,
  profiles,
  expenseCategories,
  proposals,
  transactions,
}: MonitoringTransaksiViewProps) {
  const isBpp = profile.role === 'BPP';

  const [search, setSearch] = useState('');
  const [filterFiscalYearId, setFilterFiscalYearId] = useState(activeFiscalYear?.id ?? 'all');
  const [filterMonth, setFilterMonth] = useState('all');
  const [filterFundingSourceId, setFilterFundingSourceId] = useState('all');
  const [filterPptkId, setFilterPptkId] = useState('all');
  const [filterSubId, setFilterSubId] = useState('all');
  const [filterAccountId, setFilterAccountId] = useState('all');
  const [filterCategory, setFilterCategory] = useState('all');
  const [filterMechanism, setFilterMechanism] = useState<'all' | PaymentMechanism>('all');
  const [filterTxStatus, setFilterTxStatus] = useState<'all' | TransactionStatus>('all');
  const [filterSpjStatus, setFilterSpjStatus] = useState<'all' | TransactionSpjStatus>('all');
  const [page, setPage] = useState(1);

  const subMap = useMemo(() => new Map(subActivities.map((s) => [s.id, s])), [subActivities]);
  const accMap = useMemo(() => new Map(budgetAccounts.map((a) => [a.id, a])), [budgetAccounts]);
  const profileMap = useMemo(() => new Map(profiles.map((p) => [p.id, p])), [profiles]);

  const scopedProposals = useMemo(
    () =>
      proposals.filter((p) => {
        if (!isBpp && p.pptk_id !== profile.id && !subMap.has(p.sub_activity_id)) return false;
        if (filterFiscalYearId !== 'all' && p.fiscal_year_id !== filterFiscalYearId) return false;
        if (filterFundingSourceId !== 'all' && p.funding_source_id !== filterFundingSourceId)
          return false;
        if (filterPptkId !== 'all' && p.pptk_id !== filterPptkId) return false;
        if (filterSubId !== 'all' && p.sub_activity_id !== filterSubId) return false;
        if (filterAccountId !== 'all' && p.account_id !== filterAccountId) return false;
        if (filterMechanism !== 'all' && p.proposed_mechanism !== filterMechanism) return false;
        return true;
      }),
    [
      proposals,
      isBpp,
      profile.id,
      subMap,
      filterFiscalYearId,
      filterFundingSourceId,
      filterPptkId,
      filterSubId,
      filterAccountId,
      filterMechanism,
    ],
  );

  const filteredTransactions = useMemo(() => {
    const q = search.trim().toLowerCase();
    return transactions.filter((t) => {
      if (!isBpp && t.pptk_id !== profile.id && !subMap.has(t.sub_activity_id)) return false;
      if (filterFiscalYearId !== 'all' && t.fiscal_year_id !== filterFiscalYearId) return false;
      if (filterMonth !== 'all' && t.tx_date.slice(5, 7) !== filterMonth) return false;
      if (filterFundingSourceId !== 'all' && t.funding_source_id !== filterFundingSourceId)
        return false;
      if (filterPptkId !== 'all' && t.pptk_id !== filterPptkId) return false;
      if (filterSubId !== 'all' && t.sub_activity_id !== filterSubId) return false;
      if (filterAccountId !== 'all' && t.account_id !== filterAccountId) return false;
      if (filterCategory !== 'all' && t.expense_type !== filterCategory) return false;
      if (filterMechanism !== 'all' && t.mechanism !== filterMechanism) return false;
      if (filterTxStatus !== 'all' && t.status !== filterTxStatus) return false;
      const spj = t.spj_status ?? 'BELUM_LENGKAP';
      if (filterSpjStatus !== 'all' && spj !== filterSpjStatus) return false;
      if (!q) return true;
      const pptk = profileMap.get(t.pptk_id);
      return (
        t.tx_number.toLowerCase().includes(q) ||
        t.description.toLowerCase().includes(q) ||
        t.recipient_name.toLowerCase().includes(q) ||
        (pptk?.full_name.toLowerCase().includes(q) ?? false)
      );
    });
  }, [
    transactions,
    isBpp,
    profile.id,
    subMap,
    filterFiscalYearId,
    filterMonth,
    filterFundingSourceId,
    filterPptkId,
    filterSubId,
    filterAccountId,
    filterCategory,
    filterMechanism,
    filterTxStatus,
    filterSpjStatus,
    search,
    profileMap,
  ]);

  const kpis = useMemo(() => {
    const totalProposals = scopedProposals.length;
    const waitingProposals = scopedProposals.filter(
      (p) => p.status === 'DIAJUKAN' || p.status === 'DALAM_PEMERIKSAAN',
    ).length;
    const approvedProposals = scopedProposals.filter((p) => p.status === 'DISETUJUI').length;

    const activeTx = filteredTransactions.filter((t) => t.status !== 'DIBATALKAN');
    const paidTx = activeTx.filter((t) => (t.payment_status ?? 'BELUM_DIBAYAR') === 'DIBAYAR');
    const unpaidTx = activeTx.filter(
      (t) => t.status !== 'DRAFT' && (t.payment_status ?? 'BELUM_DIBAYAR') !== 'DIBAYAR',
    );
    const incompleteSpj = activeTx.filter((t) => {
      const spj = t.spj_status ?? 'BELUM_LENGKAP';
      return spj !== 'LENGKAP_ADMINISTRASI' && spj !== 'DITUTUP';
    });
    const completedSpj = activeTx.filter((t) => {
      const spj = t.spj_status ?? 'BELUM_LENGKAP';
      return (
        spj === 'LENGKAP_ADMINISTRASI' ||
        spj === 'DITUTUP' ||
        t.status === 'DIPERTANGGUNGJAWABKAN'
      );
    });

    return {
      totalProposals,
      waitingProposals,
      approvedProposals,
      paidCount: paidTx.length,
      paidAmount: paidTx.reduce((s, t) => s + Number(t.gross_amount || 0), 0),
      unpaidCount: unpaidTx.length,
      incompleteSpjCount: incompleteSpj.length,
      completedSpjCount: completedSpj.length,
    };
  }, [scopedProposals, filteredTransactions]);

  const paginated = useMemo(
    () => filteredTransactions.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE),
    [filteredTransactions, page],
  );

  const resetFilters = () => {
    setSearch('');
    setFilterFiscalYearId(activeFiscalYear?.id ?? 'all');
    setFilterMonth('all');
    setFilterFundingSourceId('all');
    setFilterPptkId('all');
    setFilterSubId('all');
    setFilterAccountId('all');
    setFilterCategory('all');
    setFilterMechanism('all');
    setFilterTxStatus('all');
    setFilterSpjStatus('all');
    setPage(1);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 border-b border-slate-200 dark:border-[#2B3052] pb-5 sm:flex-row sm:items-center">
        <div>
          <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white">
            Monitoring Transaksi & Pertanggungjawaban
          </h2>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Pemantauan menyeluruh siklus pengajuan PPTK, transaksi belanja, realisasi pembayaran,
            hingga status kelengkapan SPJ lintas sumber dana.
          </p>
        </div>

        <button
          type="button"
          onClick={resetFilters}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#242847] whitespace-nowrap shrink-0"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          <span>Reset Filter</span>
        </button>
      </div>

      {/* 7 KPI Cards */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 xl:grid-cols-7">
        <div className="rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] p-4">
          <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Total Pengajuan</div>
          <div className="mt-2 font-mono text-lg font-bold text-[#0F2544] dark:text-violet-300 tabular-nums">
            {kpis.totalProposals}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] p-4">
          <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Menunggu Verifikasi</div>
          <div className="mt-2 font-mono text-lg font-bold text-[#0284C7] dark:text-sky-400 tabular-nums">
            {kpis.waitingProposals}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] p-4">
          <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Pengajuan Disetujui</div>
          <div className="mt-2 font-mono text-lg font-bold text-[#0D9488] dark:text-teal-400 tabular-nums">
            {kpis.approvedProposals}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] p-4">
          <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Sudah Dibayar</div>
          <div className="mt-2 font-mono text-lg font-bold text-[#0D9488] dark:text-teal-400 tabular-nums">
            {kpis.paidCount}
          </div>
          <div className="mt-0.5 font-mono text-[10px] text-slate-500 dark:text-slate-400 truncate">
            {formatRupiah(kpis.paidAmount)}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] p-4">
          <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Belum Dibayar</div>
          <div className="mt-2 font-mono text-lg font-bold text-[#D97706] dark:text-amber-400 tabular-nums">
            {kpis.unpaidCount}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] p-4">
          <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">SPJ Belum Lengkap</div>
          <div className="mt-2 font-mono text-lg font-bold text-[#D97706] dark:text-amber-400 tabular-nums">
            {kpis.incompleteSpjCount}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] p-4">
          <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Dipertanggungjawabkan</div>
          <div className="mt-2 font-mono text-lg font-bold text-slate-900 dark:text-white tabular-nums">
            {kpis.completedSpjCount}
          </div>
        </div>
      </div>

      {/* 10 Filter + Search */}
      <div className="rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] p-4 space-y-3">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <div className="relative lg:col-span-2">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Cari no. transaksi, PPTK, penerima, uraian..."
              className="w-full rounded-lg border border-slate-200 dark:border-[#2B3052] bg-slate-50 dark:bg-[#171A30] py-2 pr-3 pl-9 text-xs text-slate-900 dark:text-white outline-hidden focus:border-[#0284C7] focus:bg-white"
            />
          </div>

          <select
            value={filterFiscalYearId}
            onChange={(e) => {
              setFilterFiscalYearId(e.target.value);
              setPage(1);
            }}
            className="rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 text-xs text-slate-700 dark:text-slate-200 outline-hidden"
          >
            <option value="all">Semua Tahun Anggaran</option>
            {fiscalYears.map((fy) => (
              <option key={fy.id} value={fy.id}>
                TA {fy.year}
              </option>
            ))}
          </select>

          <select
            value={filterMonth}
            onChange={(e) => {
              setFilterMonth(e.target.value);
              setPage(1);
            }}
            className="rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 text-xs text-slate-700 dark:text-slate-200 outline-hidden"
          >
            <option value="all">Semua Bulan</option>
            {MONTHS.map((m) => (
              <option key={m.value} value={m.value}>
                {m.label}
              </option>
            ))}
          </select>

          <select
            value={filterFundingSourceId}
            onChange={(e) => {
              setFilterFundingSourceId(e.target.value);
              setPage(1);
            }}
            className="rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 text-xs text-slate-700 dark:text-slate-200 outline-hidden"
          >
            <option value="all">Semua Sumber Dana</option>
            {fundingSources.map((fs) => (
              <option key={fs.id} value={fs.id}>
                {fs.code} — {fs.name}
              </option>
            ))}
          </select>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-6">
          <select
            value={filterPptkId}
            onChange={(e) => {
              setFilterPptkId(e.target.value);
              setPage(1);
            }}
            className="rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 text-xs text-slate-700 dark:text-slate-200 outline-hidden"
          >
            <option value="all">Semua PPTK</option>
            {profiles
              .filter((p) => p.role === 'PPTK' || p.role === 'BPP')
              .map((p) => (
                <option key={p.id} value={p.id}>
                  {p.full_name}
                </option>
              ))}
          </select>

          <select
            value={filterSubId}
            onChange={(e) => {
              setFilterSubId(e.target.value);
              setPage(1);
            }}
            className="rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 text-xs text-slate-700 dark:text-slate-200 outline-hidden"
          >
            <option value="all">Semua Subkegiatan</option>
            {subActivities.map((s) => (
              <option key={s.id} value={s.id}>
                {s.code} — {s.name}
              </option>
            ))}
          </select>

          <select
            value={filterAccountId}
            onChange={(e) => {
              setFilterAccountId(e.target.value);
              setPage(1);
            }}
            className="rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 text-xs text-slate-700 dark:text-slate-200 outline-hidden"
          >
            <option value="all">Semua Rekening</option>
            {budgetAccounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.code} — {a.name}
              </option>
            ))}
          </select>

          <select
            value={filterCategory}
            onChange={(e) => {
              setFilterCategory(e.target.value);
              setPage(1);
            }}
            className="rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 text-xs text-slate-700 dark:text-slate-200 outline-hidden"
          >
            <option value="all">Semua Kategori</option>
            {expenseCategories.map((c) => (
              <option key={c.id} value={c.name}>
                {c.name}
              </option>
            ))}
          </select>

          <select
            value={filterMechanism}
            onChange={(e) => {
              setFilterMechanism(e.target.value as 'all' | PaymentMechanism);
              setPage(1);
            }}
            className="rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 text-xs text-slate-700 dark:text-slate-200 outline-hidden"
          >
            <option value="all">Semua Mekanisme</option>
            <option value="UP/GU">UP/GU</option>
            <option value="TU">TU</option>
            <option value="LS">LS</option>
          </select>

          <div className="grid grid-cols-2 gap-2">
            <select
              value={filterTxStatus}
              onChange={(e) => {
                setFilterTxStatus(e.target.value as 'all' | TransactionStatus);
                setPage(1);
              }}
              className="rounded-lg border border-slate-200 dark:border-[#2B3052] px-2 py-2 text-xs text-slate-700 dark:text-slate-200 outline-hidden"
            >
              <option value="all">Status Trx</option>
              <option value="DRAFT">DRAFT</option>
              <option value="DIAJUKAN">DIAJUKAN</option>
              <option value="DIKEMBALIKAN">DIKEMBALIKAN</option>
              <option value="TERVERIFIKASI">TERVERIFIKASI</option>
              <option value="DISETUJUI">DISETUJUI</option>
              <option value="DIBAYAR">DIBAYAR</option>
              <option value="DIPERTANGGUNGJAWABKAN">SPJ OK</option>
              <option value="DIBATALKAN">DIBATALKAN</option>
            </select>

            <select
              value={filterSpjStatus}
              onChange={(e) => {
                setFilterSpjStatus(e.target.value as 'all' | TransactionSpjStatus);
                setPage(1);
              }}
              className="rounded-lg border border-slate-200 dark:border-[#2B3052] px-2 py-2 text-xs text-slate-700 dark:text-slate-200 outline-hidden"
            >
              <option value="all">Status SPJ</option>
              <option value="BELUM_LENGKAP">BELUM_LENGKAP</option>
              <option value="MENUNGGU_PEMERIKSAAN">MENUNGGU</option>
              <option value="DALAM_PERBAIKAN">PERBAIKAN</option>
              <option value="LENGKAP_ADMINISTRASI">LENGKAP_ADMIN</option>
              <option value="DITUTUP">DITUTUP</option>
            </select>
          </div>
        </div>
      </div>

      {/* Tabel Monitoring */}
      <div className="overflow-hidden rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B]">
        {filteredTransactions.length === 0 ? (
          <div className="px-6 py-12 text-center text-xs text-slate-500 dark:text-slate-400">
            Tidak ada data transaksi yang cocok dengan kombinasi filter Anda.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-[#2B3052] bg-slate-50 dark:bg-[#171A30] font-semibold text-slate-600 dark:text-slate-300">
                  <th className="px-4 py-3">Nomor Transaksi</th>
                  <th className="px-3 py-3">Tanggal</th>
                  <th className="px-3 py-3">PPTK</th>
                  <th className="px-3 py-3">Subkegiatan</th>
                  <th className="px-3 py-3">Rekening</th>
                  <th className="px-3 py-3">Uraian</th>
                  <th className="px-3 py-3">Mekanisme</th>
                  <th className="px-3 py-3 text-right">Nilai</th>
                  <th className="px-3 py-3">Status Pembayaran</th>
                  <th className="px-4 py-3">Status SPJ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-[#272D4F]">
                {paginated.map((t) => {
                  const sub = subMap.get(t.sub_activity_id);
                  const acc = accMap.get(t.account_id);
                  const pptk = profileMap.get(t.pptk_id);
                  const payStatus = t.payment_status ?? 'BELUM_DIBAYAR';
                  const spjStatus = t.spj_status ?? 'BELUM_LENGKAP';
                  return (
                    <tr key={t.id} className="hover:bg-slate-50/70 dark:hover:bg-[#242847]/70">
                      <td className="px-4 py-3 align-top font-mono font-semibold text-[#0F2544] dark:text-violet-300 whitespace-nowrap">
                        {t.tx_number}
                      </td>
                      <td className="px-3 py-3 align-top text-slate-600 dark:text-slate-300 whitespace-nowrap">
                        {formatDateID(t.tx_date)}
                      </td>
                      <td className="px-3 py-3 align-top text-slate-700 dark:text-slate-200 whitespace-nowrap">
                        {pptk?.full_name ?? '-'}
                      </td>
                      <td className="px-3 py-3 align-top text-slate-700 dark:text-slate-200">
                        {sub ? `${sub.code} · ${sub.name}` : '-'}
                      </td>
                      <td className="px-3 py-3 align-top font-mono text-slate-700 dark:text-slate-200">
                        {acc ? acc.code : '-'}
                      </td>
                      <td className="px-3 py-3 align-top text-slate-900 dark:text-white">
                        <div className="font-medium">{t.description}</div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          {t.recipient_name} · {t.expense_type}
                        </div>
                      </td>
                      <td className="px-3 py-3 align-top font-mono font-semibold text-[#0F2544] dark:text-violet-300 whitespace-nowrap">
                        {t.mechanism}
                      </td>
                      <td className="px-3 py-3 align-top text-right font-mono font-semibold text-slate-900 dark:text-white tabular-nums whitespace-nowrap">
                        {formatRupiah(t.gross_amount)}
                      </td>
                      <td className="px-3 py-3 align-top whitespace-nowrap">
                        <span
                          className={`font-semibold ${
                            payStatus === 'DIBAYAR' ? 'text-[#0D9488] dark:text-teal-400' : 'text-[#D97706] dark:text-amber-400'
                          }`}
                        >
                          {payStatus}
                        </span>
                      </td>
                      <td className="px-4 py-3 align-top whitespace-nowrap">
                        <span
                          className={`font-semibold ${
                            spjStatus === 'LENGKAP_ADMINISTRASI' || spjStatus === 'DITUTUP'
                              ? 'text-[#0D9488] dark:text-teal-400'
                              : spjStatus === 'DALAM_PERBAIKAN'
                                ? 'text-[#D97706] dark:text-amber-400'
                                : 'text-[#0284C7] dark:text-sky-400'
                          }`}
                        >
                          {spjStatus}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <Pagination
          currentPage={page}
          totalItems={filteredTransactions.length}
          pageSize={PAGE_SIZE}
          onPageChange={setPage}
        />
      </div>
    </div>
  );
}
