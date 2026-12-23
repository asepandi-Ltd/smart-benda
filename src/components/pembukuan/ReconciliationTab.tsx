import { useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, FileSpreadsheet, Printer } from 'lucide-react';
import {
  INDONESIAN_MONTHS,
  computeBookkeepingBalances,
  computeClosingDiagnostics,
  formatPeriodLabel,
  getMonthDateBounds,
} from '../../lib/bookkeepingEngine.ts';
import { exportReportToExcel, printReportToPdf } from '../../lib/bookkeepingExport.ts';
import { formatRupiah } from '../../lib/format.ts';
import type {
  AdvanceAccountability,
  AdvanceRecord,
  BankAccount,
  BookkeepingEntry,
  BookkeepingPeriod,
  BookkeepingPostingBatch,
  CashAccount,
  FiscalYear,
  FundReceipt,
  Profile,
  SubActivityItem,
  TaxRecord,
  TransactionPayment,
  TransactionRecord,
} from '../../types/smartbpp.ts';

interface ReconciliationTabProps {
  profile: Profile;
  fiscalYears: FiscalYear[];
  selectedFiscalYearId: string;
  bankAccounts: BankAccount[];
  cashAccounts: CashAccount[];
  periods: BookkeepingPeriod[];
  batches: BookkeepingPostingBatch[];
  entries: BookkeepingEntry[];
  fundReceipts: FundReceipt[];
  transactions: TransactionRecord[];
  transactionPayments: TransactionPayment[];
  taxRecords: TaxRecord[];
  advanceRecords: AdvanceRecord[];
  advanceAccountabilities: AdvanceAccountability[];
  subActivities: SubActivityItem[];
}

export function ReconciliationTab({
  profile,
  fiscalYears,
  selectedFiscalYearId,
  bankAccounts,
  cashAccounts,
  periods,
  batches,
  entries,
  fundReceipts,
  transactions,
  transactionPayments,
  taxRecords,
  advanceRecords,
  advanceAccountabilities,
  subActivities,
}: ReconciliationTabProps) {
  const activeYear =
    fiscalYears.find((f) => f.id === selectedFiscalYearId)?.year ?? new Date().getFullYear();
  const [month, setMonth] = useState<number>(new Date().getMonth() + 1);

  const recon = useMemo(() => {
    const { endDate } = getMonthDateBounds(activeYear, month);
    const balances = computeBookkeepingBalances({
      entries,
      bankAccounts,
      cashAccounts,
      fiscalYearId: selectedFiscalYearId,
      upToDate: endDate,
    });
    const diag = computeClosingDiagnostics({
      fiscalYearId: selectedFiscalYearId,
      year: activeYear,
      month,
      fundReceipts,
      transactions,
      transactionPayments,
      taxRecords,
      advanceAccountabilities,
      batches,
      entries,
      subActivities,
      bankAccounts,
      cashAccounts,
    });

    const period = periods.find(
      (p) =>
        p.fiscal_year_id === selectedFiscalYearId &&
        p.period_year === activeYear &&
        p.period_month === month,
    );

    const txById = new Map(transactions.map((tx) => [tx.id, tx]));
    const taxRegisterUnremitted = taxRecords
      .filter((t) => {
        if (t.fiscal_year_id && t.fiscal_year_id !== selectedFiscalYearId) return false;
        const tx = txById.get(t.transaction_id);
        if (tx && (tx.status === 'DIBATALKAN' || tx.mechanism === 'LS')) return false;
        const collectDate = t.collected_at || tx?.tx_date || '';
        if (collectDate && collectDate > endDate) return false;
        const unremittedAsOfEnd =
          t.status === 'BELUM_DISETOR' || (Boolean(t.deposited_at) && t.deposited_at! > endDate);
        return unremittedAsOfEnd;
      })
      .reduce((s, t) => s + Number(t.tax_amount || 0), 0);

    const advanceRegisterRemaining = advanceRecords
      .filter((a) => a.fiscal_year_id === selectedFiscalYearId && a.given_date <= endDate)
      .reduce((s, a) => {
        const postedItems = advanceAccountabilities.filter(
          (aa) => aa.advance_id === a.id && aa.bookkeeping_posted && aa.record_date <= endDate,
        );
        const hasAnyPostedForAdv = advanceAccountabilities.some(
          (aa) => aa.advance_id === a.id && aa.bookkeeping_posted,
        );
        if (!hasAnyPostedForAdv) {
          return (
            s +
            (Number(a.given_amount || 0) +
              Number(a.topup_amount || 0) -
              Number(a.accounted_amount || 0) -
              Number(a.returned_amount || 0))
          );
        }
        const topup = postedItems
          .filter((aa) => aa.entry_kind === 'TAMBAHAN_PEMBAYARAN')
          .reduce((sum, aa) => sum + Number(aa.amount || 0), 0);
        const accounted = postedItems
          .filter((aa) => aa.entry_kind === 'PERTANGGUNGJAWABAN')
          .reduce((sum, aa) => sum + Number(aa.amount || 0), 0);
        const returned = postedItems
          .filter((aa) => aa.entry_kind === 'PENGEMBALIAN_SISA')
          .reduce((sum, aa) => sum + Number(aa.amount || 0), 0);
        return s + (Number(a.given_amount || 0) + topup - accounted - returned);
      }, 0);

    const paidTxSroTotal = transactions
      .filter(
        (t) =>
          t.fiscal_year_id === selectedFiscalYearId &&
          t.status !== 'DIBATALKAN' &&
          t.payment_status === 'DIBAYAR' &&
          t.tx_date <= endDate,
      )
      .reduce((s, t) => s + Number(t.gross_amount || 0), 0);

    const items = [
      {
        aspek: '1. Saldo BKU vs (Buku Bank + Buku Kas Tunai)',
        sisiA: `BKU: ${formatRupiah(balances.bkuBalance)}`,
        sisiB: `Bank + Kas Tunai: ${formatRupiah(balances.bankBalance + balances.cashBalance)}`,
        selisih: balances.bkuBalance - (balances.bankBalance + balances.cashBalance),
        catatan: 'Harus bernilai Rp 0 sesuai persamaan akuntansi Permendagri 77/2020',
      },
      {
        aspek: '2. Buku Pembantu Bank vs Rekening Koran Bank',
        sisiA: `Buku Bank: ${formatRupiah(balances.bankBalance)}`,
        sisiB: period
          ? `Rekening Koran: ${formatRupiah(period.bank_statement_balance)}`
          : 'Rekening Koran belum diinput di Penutupan Buku',
        selisih: period ? period.bank_statement_balance - balances.bankBalance : 0,
        catatan: period ? period.reconciliation_notes || 'Tercatat di periode' : 'Perlu input penutupan',
      },
      {
        aspek: '3. Buku Pembantu Kas Tunai vs Kas Fisik Brankas',
        sisiA: `Kas Tunai Sistem: ${formatRupiah(balances.cashBalance)}`,
        sisiB: period
          ? `Kas Fisik: ${formatRupiah(period.physical_cash_count)}`
          : 'Pemeriksaan kas fisik belum diinput',
        selisih: period ? period.physical_cash_count - balances.cashBalance : 0,
        catatan: period ? period.discrepancy_notes || 'Cocok' : 'Gunakan Hitung Kas Fisik',
      },
      {
        aspek: '4. Buku Pembantu Pajak vs Daftar Pajak Belum Disetor',
        sisiA: `Buku Pajak: ${formatRupiah(balances.taxBalance)}`,
        sisiB: `Register Pajak: ${formatRupiah(taxRegisterUnremitted)}`,
        selisih: balances.taxBalance - taxRegisterUnremitted,
        catatan: `${diag.unpostedTaxes.length} catatan pajak menunggu posting`,
      },
      {
        aspek: '5. Buku Pembantu Panjar vs Saldo Panjar PPTK',
        sisiA: `Buku Panjar: ${formatRupiah(balances.advanceBalance)}`,
        sisiB: `Register Panjar: ${formatRupiah(advanceRegisterRemaining)}`,
        selisih: balances.advanceBalance - advanceRegisterRemaining,
        catatan: `${diag.unverifiedAdvances.length} pengajuan SPJ panjar menunggu verifikasi`,
      },
      {
        aspek: '6. Buku Sub Rincian Objek vs Transaksi Dibayar (s.d. Periode)',
        sisiA: `Buku SRO: ${formatRupiah(balances.totalSroRealization)}`,
        sisiB: `Transaksi Dibayar: ${formatRupiah(paidTxSroTotal)}`,
        selisih: balances.totalSroRealization - paidTxSroTotal,
        catatan:
          diag.unpostedPaidTransactions.length > 0
            ? `${diag.unpostedPaidTransactions.length} transaksi dibayar belum dibukukan`
            : 'Termasuk SPJ Panjar jika ada',
      },
    ];

    return { items, diag };
  }, [
    activeYear,
    month,
    entries,
    bankAccounts,
    cashAccounts,
    selectedFiscalYearId,
    fundReceipts,
    transactions,
    transactionPayments,
    taxRecords,
    advanceRecords,
    advanceAccountabilities,
    batches,
    subActivities,
    periods,
  ]);

  const periodLabel = formatPeriodLabel(activeYear, month);
  const buildPayload = () => ({
    title: 'LAPORAN REKONSILIASI PEMBUKUAN BPP',
    subtitle: `Tahun Anggaran ${activeYear} · Pencocokan BKU, Buku Pembantu, Kas Fisik & Realisasi`,
    periodLabel,
    unitName: profile.bidang,
    printedBy: `${profile.full_name} (${profile.nip || 'BPP'})`,
    columns: [
      { key: 'aspek', label: 'Aspek Rekonsiliasi', align: 'left' as const },
      { key: 'sisiA', label: 'Buku Pembukuan', align: 'left' as const },
      { key: 'sisiB', label: 'Pembanding', align: 'left' as const },
      { key: 'selisih', label: 'Selisih', align: 'right' as const, isCurrency: true },
      { key: 'catatan', label: 'Keterangan', align: 'left' as const },
    ],
    rows: recon.items,
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] px-6 py-4">
        <div>
          <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
            Rekonsiliasi Pembukuan BPP
          </h2>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Pengujian silang otomatis antara BKU, Buku Bank, Buku Kas Tunai, Buku Pajak, Buku Panjar, dan Buku Sub Rincian Objek
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={month}
            onChange={(e) => setMonth(Number(e.target.value))}
            className="rounded-lg border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] px-3 py-2 text-xs font-semibold text-slate-900 dark:text-white"
          >
            {INDONESIAN_MONTHS.map((m, idx) => (
              <option key={m} value={idx + 1}>
                {m} {activeYear}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => printReportToPdf(buildPayload())}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200"
          >
            <Printer className="h-3.5 w-3.5" />
            <span>PDF</span>
          </button>
          <button
            type="button"
            onClick={() =>
              exportReportToExcel(buildPayload(), `Rekonsiliasi_BPP_${activeYear}_${month}`)
            }
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F2544] dark:bg-[#7C3AED] px-3.5 py-2 text-xs font-medium text-white"
          >
            <FileSpreadsheet className="h-3.5 w-3.5" />
            <span>Excel</span>
          </button>
        </div>
      </div>

      <section className="overflow-hidden rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B]">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-[#2B3052] bg-slate-50 dark:bg-[#171A30] font-semibold text-slate-700 dark:text-slate-200">
                <th className="px-4 py-3">Aspek Rekonsiliasi</th>
                <th className="px-4 py-3">Data Pembukuan</th>
                <th className="px-4 py-3">Data Pembanding</th>
                <th className="px-4 py-3 text-right">Selisih</th>
                <th className="px-4 py-3">Status & Keterangan</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-[#272D4F]">
              {recon.items.map((row) => {
                const balanced = Math.abs(row.selisih) < 0.01;
                return (
                  <tr key={row.aspek} className="hover:bg-slate-50/80 dark:hover:bg-[#242847]/80">
                    <td className="px-4 py-3 font-semibold text-slate-900 dark:text-white">{row.aspek}</td>
                    <td className="px-4 py-3 font-mono text-slate-800 dark:text-slate-100">{row.sisiA}</td>
                    <td className="px-4 py-3 font-mono text-slate-700 dark:text-slate-200">{row.sisiB}</td>
                    <td
                      className={`px-4 py-3 text-right font-mono font-bold tabular-nums ${
                        balanced ? 'text-[#0D9488] dark:text-teal-400' : 'text-[#D97706] dark:text-amber-400'
                      }`}
                    >
                      {formatRupiah(row.selisih)}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-1.5">
                        {balanced ? (
                          <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[#0D9488] dark:text-teal-400" />
                        ) : (
                          <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-[#D97706] dark:text-amber-400" />
                        )}
                        <span className="text-slate-700 dark:text-slate-200">{row.catatan}</span>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
