import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  ArrowUpRight,
  Banknote,
  BookOpen,
  CheckCircle2,
  Database,
  Landmark,
  Lock,
  Receipt,
  Sparkles,
  Wallet,
} from 'lucide-react';
import {
  INDONESIAN_MONTHS,
  computeAdvanceRemaining,
  computeBookkeepingBalances,
} from '../../lib/bookkeepingEngine.ts';
import { formatCompactRupiah, formatRupiah } from '../../lib/format.ts';
import {
  postFundReceiptToBookkeeping,
  postTransactionToBookkeeping,
  postTuRefundToBookkeeping,
} from '../../services/bookkeepingService.ts';
import { previewSeedPhase5SampleDataset } from '../../services/previewStore.ts';
import type {
  AdvanceRecord,
  BankAccount,
  BookkeepingEntry,
  BookkeepingPeriod,
  BookkeepingPostingBatch,
  CashAccount,
  FiscalYear,
  FundReceipt,
  PembukuanSubMenuId,
  Profile,
  TaxRecord,
  TransactionPayment,
  TransactionRecord,
} from '../../types/smartbpp.ts';

interface DashboardPembukuanTabProps {
  profile: Profile;
  previewMode: boolean;
  fiscalYears: FiscalYear[];
  selectedFiscalYearId: string;
  onSelectFiscalYear: (fyId: string) => void;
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
  onDataChanged: () => Promise<void>;
  onNavigateSubMenu: (sub: PembukuanSubMenuId) => void;
}

export function DashboardPembukuanTab({
  profile,
  previewMode,
  fiscalYears,
  selectedFiscalYearId,
  onSelectFiscalYear,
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
  onDataChanged,
  onNavigateSubMenu,
}: DashboardPembukuanTabProps) {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const now = new Date();
  const currentMonth = now.getMonth() + 1;
  const currentYear = fiscalYears.find((f) => f.id === selectedFiscalYearId)?.year ?? now.getFullYear();

  const metrics = useMemo(() => {
    const balances = computeBookkeepingBalances({
      entries,
      bankAccounts,
      cashAccounts,
      fiscalYearId: selectedFiscalYearId,
    });

    const ymPrefix = `${currentYear}-${String(currentMonth).padStart(2, '0')}`;
    const currentMonthBku = entries.filter(
      (e) =>
        e.fiscal_year_id === selectedFiscalYearId &&
        e.book_type === 'BKU' &&
        e.entry_date.startsWith(ymPrefix),
    );
    const monthReceipts = currentMonthBku
      .filter((e) => !e.is_cash_shift && !e.is_ls_non_cash)
      .reduce((s, e) => s + e.receipt_amount, 0);
    const monthExpenses = currentMonthBku
      .filter((e) => !e.is_cash_shift && !e.is_ls_non_cash)
      .reduce((s, e) => s + e.expense_amount, 0);

    const taxPaidTotal = taxRecords
      .filter(
        (t) =>
          (!t.fiscal_year_id || t.fiscal_year_id === selectedFiscalYearId) &&
          t.status === 'DISETOR',
      )
      .reduce((s, t) => s + Number(t.tax_amount || 0), 0);
    const taxCollectedTotal = taxRecords
      .filter((t) => !t.fiscal_year_id || t.fiscal_year_id === selectedFiscalYearId)
      .reduce((s, t) => s + Number(t.tax_amount || 0), 0);
    const taxUnremitted = Math.max(0, taxCollectedTotal - taxPaidTotal);

    const advScoped = advanceRecords.filter((a) => a.fiscal_year_id === selectedFiscalYearId);
    const advUnsettled = advScoped.reduce((s, a) => s + Math.max(0, computeAdvanceRemaining(a)), 0);
    const advGivenTotal = advScoped.reduce((s, a) => s + a.given_amount + a.topup_amount, 0);
    const advAccountedTotal = advScoped.reduce(
      (s, a) => s + a.accounted_amount + a.returned_amount,
      0,
    );

    const postedReceiptIds = new Set(
      batches
        .filter((b) => b.source_type === 'FUND_RECEIPT' && b.bookkeeping_status === 'SUDAH_DIBUKUKAN')
        .map((b) => b.source_id),
    );
    const postedTxIds = new Set(
      batches
        .filter((b) => b.source_type === 'TRANSACTION' && b.bookkeeping_status === 'SUDAH_DIBUKUKAN')
        .map((b) => b.source_id),
    );
    const postedTuRefundIds = new Set(
      batches
        .filter((b) => b.source_type === 'TU_REFUND' && b.bookkeeping_status === 'SUDAH_DIBUKUKAN')
        .map((b) => b.source_id),
    );

    const pendingReceipts = fundReceipts.filter(
      (r) =>
        r.fiscal_year_id === selectedFiscalYearId &&
        r.status === 'TERCATAT' &&
        !postedReceiptIds.has(r.id) &&
        r.bookkeeping_status !== 'SUDAH_DIBUKUKAN',
    );
    const pendingTransactions = transactions.filter(
      (t) =>
        t.fiscal_year_id === selectedFiscalYearId &&
        t.status !== 'DIBATALKAN' &&
        t.payment_status === 'DIBAYAR' &&
        !postedTxIds.has(t.id) &&
        t.bookkeeping_status !== 'SUDAH_DIBUKUKAN',
    );
    const pendingTuRefunds = transactionPayments.filter(
      (p) =>
        p.fiscal_year_id === selectedFiscalYearId &&
        p.status === 'TERCATAT' &&
        p.payment_type === 'PENGEMBALIAN_SISA_TU' &&
        !postedTuRefundIds.has(p.id),
    );

    const openPeriods = periods.filter(
      (p) => p.fiscal_year_id === selectedFiscalYearId && p.status !== 'DITUTUP',
    ).length;

    // Grafik 12 bulan: Penerimaan vs Pengeluaran Riil (non-LS, non-pergeseran) & Tren Saldo Kas+Bank
    const monthlySeries = Array.from({ length: 12 }, (_, idx) => {
      const m = idx + 1;
      const prefix = `${currentYear}-${String(m).padStart(2, '0')}`;
      const bkuRows = entries.filter(
        (e) =>
          e.fiscal_year_id === selectedFiscalYearId &&
          e.book_type === 'BKU' &&
          e.entry_date.startsWith(prefix) &&
          !e.is_cash_shift &&
          !e.is_ls_non_cash,
      );
      const receipts = bkuRows.reduce((s, e) => s + e.receipt_amount, 0);
      const expenses = bkuRows.reduce((s, e) => s + e.expense_amount, 0);

      const monthEnd = `${prefix}-31`;
      const balToMonth = computeBookkeepingBalances({
        entries,
        bankAccounts,
        cashAccounts,
        fiscalYearId: selectedFiscalYearId,
        upToDate: monthEnd,
      });

      return {
        month: m,
        shortLabel: INDONESIAN_MONTHS[idx].slice(0, 3),
        receipts,
        expenses,
        bankBalance: balToMonth.bankBalance,
        cashBalance: balToMonth.cashBalance,
      };
    });

    const maxMonthlyFlow = Math.max(
      1,
      ...monthlySeries.map((s) => Math.max(s.receipts, s.expenses)),
    );
    const maxTrendBalance = Math.max(
      1,
      ...monthlySeries.map((s) => Math.max(s.bankBalance, s.cashBalance)),
    );

    return {
      balances,
      monthReceipts,
      monthExpenses,
      taxCollectedTotal,
      taxPaidTotal,
      taxUnremitted,
      advUnsettled,
      advGivenTotal,
      advAccountedTotal,
      pendingReceipts,
      pendingTransactions,
      pendingTuRefunds,
      pendingCount: pendingReceipts.length + pendingTransactions.length + pendingTuRefunds.length,
      openPeriods,
      monthlySeries,
      maxMonthlyFlow,
      maxTrendBalance,
    };
  }, [
    entries,
    bankAccounts,
    cashAccounts,
    selectedFiscalYearId,
    currentYear,
    currentMonth,
    taxRecords,
    advanceRecords,
    batches,
    fundReceipts,
    transactions,
    transactionPayments,
    periods,
  ]);

  const handlePostReceipt = async (receiptId: string) => {
    setBusyId(receiptId);
    setFeedback(null);
    try {
      await postFundReceiptToBookkeeping(profile, previewMode, receiptId);
      await onDataChanged();
      setFeedback({ type: 'ok', text: 'Penerimaan SP2D berhasil dibukukan ke BKU dan Buku Bank.' });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Gagal membukukan SP2D.' });
    } finally {
      setBusyId(null);
    }
  };

  const handlePostTx = async (txId: string) => {
    setBusyId(txId);
    setFeedback(null);
    try {
      await postTransactionToBookkeeping(profile, previewMode, txId);
      await onDataChanged();
      setFeedback({ type: 'ok', text: 'Transaksi belanja berhasil dibukukan ke BKU dan buku pembantu terkait.' });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Gagal membukukan transaksi.' });
    } finally {
      setBusyId(null);
    }
  };

  const handlePostTuRefund = async (paymentId: string) => {
    setBusyId(paymentId);
    setFeedback(null);
    try {
      await postTuRefundToBookkeeping(profile, previewMode, paymentId);
      await onDataChanged();
      setFeedback({ type: 'ok', text: 'Pengembalian sisa TU berhasil dibukukan ke BKU dan Buku Bank.' });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Gagal membukukan pengembalian TU.' });
    } finally {
      setBusyId(null);
    }
  };

  const handlePostAllQueue = async () => {
    setBulkBusy(true);
    setFeedback(null);
    let posted = 0;
    try {
      for (const r of metrics.pendingReceipts) {
        await postFundReceiptToBookkeeping(profile, previewMode, r.id);
        posted += 1;
      }
      for (const t of metrics.pendingTransactions) {
        await postTransactionToBookkeeping(profile, previewMode, t.id);
        posted += 1;
      }
      for (const p of metrics.pendingTuRefunds) {
        await postTuRefundToBookkeeping(profile, previewMode, p.id);
        posted += 1;
      }
      await onDataChanged();
      setFeedback({
        type: 'ok',
        text: `${posted} dokumen antrean berhasil dibukukan secara kronologis ke BKU dan buku pembantu.`,
      });
    } catch (err) {
      await onDataChanged();
      setFeedback({
        type: 'err',
        text: `${posted} dokumen terposting sebelum berhenti: ${err instanceof Error ? err.message : 'Kesalahan pembukuan'}`,
      });
    } finally {
      setBulkBusy(false);
    }
  };

  const handleLoadPreviewSample = async () => {
    setBulkBusy(true);
    setFeedback(null);
    try {
      previewSeedPhase5SampleDataset(profile);
      await onDataChanged();
      setFeedback({
        type: 'ok',
        text: 'Data simulasi operasional BPP (UP, TU, Pergeseran Uang, Belanja Tunai/Transfer, Pajak, Panjar, dan LS) berhasil dimuat.',
      });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Gagal memuat simulasi.' });
    } finally {
      setBulkBusy(false);
    }
  };

  const sroTotal = Math.max(1, metrics.balances.totalSroRealization);
  const upGuTuPct = Math.round((metrics.balances.totalSroUpGuTu / sroTotal) * 100);
  const lsPct = Math.max(0, 100 - upGuTuPct);

  return (
    <div className="space-y-6">
      {/* Header & Filter Tahun Anggaran */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] px-6 py-4">
        <div>
          <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
            Dashboard Pembukuan Bendahara Pengeluaran Pembantu
          </h2>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Ikhtisar likuiditas kas, realisasi belanja berpasangan Permendagri 77/2020, antrean posting, dan kepatuhan penutupan bulanan
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {previewMode && entries.length === 0 && fundReceipts.length === 0 && (
            <button
              type="button"
              onClick={() => void handleLoadPreviewSample()}
              disabled={bulkBusy}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#0284C7]/30 bg-sky-50 dark:bg-sky-500/10 px-3.5 py-2 text-xs font-semibold text-[#0284C7] dark:text-sky-400 hover:bg-sky-100 dark:hover:bg-sky-500/20 disabled:opacity-60"
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>Muat Data Contoh Simulasi</span>
            </button>
          )}
          <label className="flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-200">
            <span>Tahun Anggaran:</span>
            <select
              value={selectedFiscalYearId}
              onChange={(e) => onSelectFiscalYear(e.target.value)}
              className="rounded-lg border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] px-3 py-1.5 text-xs font-semibold text-slate-900 dark:text-white focus:border-[#0284C7] focus:outline-none"
            >
              {fiscalYears.map((fy) => (
                <option key={fy.id} value={fy.id}>
                  TA {fy.year} {fy.is_active ? '(Aktif)' : ''}
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>

      {feedback && (
        <div
          className={`flex items-start gap-2.5 rounded-xl border px-4 py-3 text-xs ${
            feedback.type === 'ok'
              ? 'border-teal-200 dark:border-teal-500/30 bg-teal-50 dark:bg-teal-500/10 text-teal-900 dark:text-teal-200'
              : 'border-red-200 dark:border-rose-500/30 bg-red-50 dark:bg-rose-500/10 text-red-900 dark:text-rose-200'
          }`}
          role="status"
        >
          {feedback.type === 'ok' ? (
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#0D9488] dark:text-teal-400" />
          ) : (
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-600 dark:text-rose-400" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* KPI UTAMA PEMBUKUAN BPP */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>Saldo Buku Kas Umum (BKU)</span>
            <BookOpen className="h-4 w-4 text-[#0F2544] dark:text-violet-300" />
          </div>
          <div className="mt-2.5 font-mono text-xl font-bold text-[#0F2544] dark:text-violet-300 tabular-nums">
            {formatRupiah(metrics.balances.bkuBalance)}
          </div>
          <div className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400">
            Setara Bank + Kas Tunai (transaksi LS tidak mengubah saldo kas)
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>Saldo Buku Pembantu Bank</span>
            <Landmark className="h-4 w-4 text-[#0284C7] dark:text-sky-400" />
          </div>
          <div className="mt-2.5 font-mono text-xl font-bold text-[#0284C7] dark:text-sky-400 tabular-nums">
            {formatRupiah(metrics.balances.bankBalance)}
          </div>
          <button
            type="button"
            onClick={() => onNavigateSubMenu('buku-bank')}
            className="mt-1.5 inline-flex items-center gap-1 text-[11px] font-medium text-[#0284C7] dark:text-sky-400 hover:underline"
          >
            <span>Lihat Buku Pembantu Bank</span>
            <ArrowUpRight className="h-3 w-3" />
          </button>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>Saldo Buku Pembantu Kas Tunai</span>
            <Banknote className="h-4 w-4 text-[#0D9488] dark:text-teal-400" />
          </div>
          <div className="mt-2.5 font-mono text-xl font-bold text-[#0D9488] dark:text-teal-400 tabular-nums">
            {formatRupiah(metrics.balances.cashBalance)}
          </div>
          <button
            type="button"
            onClick={() => onNavigateSubMenu('buku-kas-tunai')}
            className="mt-1.5 inline-flex items-center gap-1 text-[11px] font-medium text-[#0D9488] dark:text-teal-400 hover:underline"
          >
            <span>Lihat Buku Kas Tunai</span>
            <ArrowUpRight className="h-3 w-3" />
          </button>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>Mutasi Bulan Berjalan ({INDONESIAN_MONTHS[currentMonth - 1]})</span>
            <Wallet className="h-4 w-4 text-slate-500 dark:text-slate-400" />
          </div>
          <div className="mt-2.5 space-y-1 text-xs">
            <div className="flex items-center justify-between">
              <span className="text-slate-500 dark:text-slate-400">Penerimaan:</span>
              <span className="font-mono font-semibold text-[#0D9488] dark:text-teal-400 tabular-nums">
                {formatCompactRupiah(metrics.monthReceipts)}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-slate-500 dark:text-slate-400">Pengeluaran:</span>
              <span className="font-mono font-semibold text-slate-900 dark:text-white tabular-nums">
                {formatCompactRupiah(metrics.monthExpenses)}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* BARIS KPI KEPATUHAN PAJAK, PANJAR, ANTREAN POSTING, PENUTUPAN */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>Pajak Belum Disetor</span>
            <Receipt className="h-4 w-4 text-[#D97706] dark:text-amber-400" />
          </div>
          <div className="mt-2 font-mono text-lg font-bold text-[#D97706] dark:text-amber-400 tabular-nums">
            {formatRupiah(metrics.taxUnremitted)}
          </div>
          <button
            type="button"
            onClick={() => onNavigateSubMenu('buku-pajak')}
            className="mt-1.5 inline-flex items-center gap-1 text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:text-[#0F2544] dark:hover:text-violet-300"
          >
            <span>Kelola Buku Pajak</span>
            <ArrowRight className="h-3 w-3" />
          </button>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>Panjar Belum Dipertanggungjawabkan</span>
            <Wallet className="h-4 w-4 text-[#D97706] dark:text-amber-400" />
          </div>
          <div className="mt-2 font-mono text-lg font-bold text-slate-900 dark:text-white tabular-nums">
            {formatRupiah(metrics.advUnsettled)}
          </div>
          <button
            type="button"
            onClick={() => onNavigateSubMenu('buku-panjar')}
            className="mt-1.5 inline-flex items-center gap-1 text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:text-[#0F2544] dark:hover:text-violet-300"
          >
            <span>Buka Buku Panjar</span>
            <ArrowRight className="h-3 w-3" />
          </button>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>Transaksi Siap / Belum Dibukukan</span>
            <Database className="h-4 w-4 text-[#0284C7] dark:text-sky-400" />
          </div>
          <div className="mt-2 font-mono text-lg font-bold text-[#0284C7] dark:text-sky-400 tabular-nums">
            {metrics.pendingCount} dokumen
          </div>
          <div className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400">
            {metrics.pendingReceipts.length} SP2D · {metrics.pendingTransactions.length} Belanja ·{' '}
            {metrics.pendingTuRefunds.length} Sisa TU
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>Periode Belum Ditutup</span>
            <Lock className="h-4 w-4 text-slate-500 dark:text-slate-400" />
          </div>
          <div className="mt-2 font-mono text-lg font-bold text-slate-900 dark:text-white tabular-nums">
            {metrics.openPeriods} periode
          </div>
          <button
            type="button"
            onClick={() => onNavigateSubMenu('penutupan-buku')}
            className="mt-1.5 inline-flex items-center gap-1 text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:text-[#0F2544] dark:hover:text-violet-300"
          >
            <span>Buka Penutupan Bulanan</span>
            <ArrowRight className="h-3 w-3" />
          </button>
        </div>
      </div>

      {/* ANTREAN POSTING OTOMATIS DARI FASE 4 KE PEMBUKUAN */}
      <section className="rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B]">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-[#2B3052] px-6 py-4">
          <div>
            <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
              Antrean Posting Pembukuan (Sumber Fase 2–4 yang Sudah Dibayar / Tercatat)
            </h3>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Hanya transaksi dengan status pembayaran DIBAYAR dan penerimaan SP2D TERCATAT yang dapat dibukukan. Pencegahan pembukuan ganda aktif.
            </p>
          </div>
          {metrics.pendingCount > 0 && (
            <button
              type="button"
              onClick={() => void handlePostAllQueue()}
              disabled={bulkBusy}
              className="rounded-lg bg-[#0F2544] dark:bg-[#7C3AED] px-4 py-2 text-xs font-semibold text-white hover:bg-[#16335B] dark:hover:bg-[#6D28D9] disabled:opacity-60 whitespace-nowrap"
            >
              {bulkBusy ? 'Memposting...' : `Bukukan Semua Antrean (${metrics.pendingCount})`}
            </button>
          )}
        </div>

        {metrics.pendingCount === 0 ? (
          <div className="px-6 py-8 text-center text-xs text-slate-500 dark:text-slate-400">
            Seluruh penerimaan SP2D dan transaksi belanja yang sudah dibayar telah dibukukan ke BKU dan buku pembantu.
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-[#272D4F]">
            {metrics.pendingReceipts.map((r) => (
              <div
                key={r.id}
                className="flex flex-wrap items-center justify-between gap-3 px-6 py-3.5 text-xs"
              >
                <div className="min-w-0">
                  <div className="font-medium text-slate-900 dark:text-white">
                    <span className="font-mono font-semibold text-[#0284C7] dark:text-sky-400">{r.sp2d_number}</span> ·{' '}
                    Penerimaan {r.mechanism} · {r.description}
                  </div>
                  <div className="mt-0.5 text-slate-500 dark:text-slate-400">
                    Tanggal {r.receipt_date} · Target Buku: BKU (Penerimaan) & Buku Pembantu Bank
                  </div>
                </div>
                <div className="flex items-center gap-4 shrink-0">
                  <span className="font-mono font-bold text-[#0D9488] dark:text-teal-400 tabular-nums">
                    {formatRupiah(r.amount)}
                  </span>
                  <button
                    type="button"
                    onClick={() => void handlePostReceipt(r.id)}
                    disabled={busyId === r.id || bulkBusy}
                    className="rounded-lg bg-[#0284C7] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#0369A1] disabled:opacity-60"
                  >
                    {busyId === r.id ? 'Memproses...' : 'Bukukan SP2D'}
                  </button>
                </div>
              </div>
            ))}

            {metrics.pendingTransactions.map((t) => (
              <div
                key={t.id}
                className="flex flex-wrap items-center justify-between gap-3 px-6 py-3.5 text-xs"
              >
                <div className="min-w-0">
                  <div className="font-medium text-slate-900 dark:text-white">
                    <span className="font-mono font-semibold text-[#0F2544] dark:text-violet-300">{t.tx_number}</span> ·{' '}
                    Belanja {t.mechanism} ({t.payment_method}) · {t.description}
                  </div>
                  <div className="mt-0.5 text-slate-500 dark:text-slate-400">
                    Tanggal {t.tx_date} · Penerima: {t.recipient_name} ·{' '}
                    {t.mechanism === 'LS'
                      ? 'Non-Kas BPP (BKU berpasangan + SRO Kolom LS)'
                      : `BKU + ${t.payment_method} + SRO${t.tax_amount > 0 ? ' + Buku Pajak' : ''}`}
                  </div>
                </div>
                <div className="flex items-center gap-4 shrink-0">
                  <span className="font-mono font-bold text-slate-900 dark:text-white tabular-nums">
                    {formatRupiah(t.gross_amount)}
                  </span>
                  <button
                    type="button"
                    onClick={() => void handlePostTx(t.id)}
                    disabled={busyId === t.id || bulkBusy}
                    className="rounded-lg bg-[#0F2544] dark:bg-[#7C3AED] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#16335B] dark:hover:bg-[#6D28D9] disabled:opacity-60"
                  >
                    {busyId === t.id ? 'Memproses...' : 'Bukukan Transaksi'}
                  </button>
                </div>
              </div>
            ))}

            {metrics.pendingTuRefunds.map((p) => (
              <div
                key={p.id}
                className="flex flex-wrap items-center justify-between gap-3 px-6 py-3.5 text-xs"
              >
                <div className="min-w-0">
                  <div className="font-medium text-slate-900 dark:text-white">
                    <span className="font-mono font-semibold text-[#D97706] dark:text-amber-400">{p.payment_number}</span> ·{' '}
                    Pengembalian Sisa TU ke RKUD
                  </div>
                  <div className="mt-0.5 text-slate-500 dark:text-slate-400">
                    Tanggal {p.payment_date} · Target Buku: BKU (Pengeluaran) & Buku Bank (Pengeluaran)
                  </div>
                </div>
                <div className="flex items-center gap-4 shrink-0">
                  <span className="font-mono font-bold text-slate-900 dark:text-white tabular-nums">
                    {formatRupiah(p.net_amount)}
                  </span>
                  <button
                    type="button"
                    onClick={() => void handlePostTuRefund(p.id)}
                    disabled={busyId === p.id || bulkBusy}
                    className="rounded-lg bg-[#D97706] px-3 py-1.5 text-xs font-medium text-white hover:bg-amber-700 disabled:opacity-60"
                  >
                    {busyId === p.id ? 'Memproses...' : 'Bukukan Sisa TU'}
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* ANALITIK GRAFIK PEMBUKUAN */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* Grafik 1: Penerimaan vs Pengeluaran Riil Bulanan */}
        <section className="rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] p-6 xl:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                Grafik Penerimaan dan Pengeluaran Bulanan (Kas BPP)
              </h3>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Arus kas BKU TA {currentYear} (mengecualikan pergeseran kas internal dan LS non-kas)
              </p>
            </div>
            <div className="flex items-center gap-4 text-[11px] text-slate-600 dark:text-slate-300">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-xs bg-[#0D9488]" />
                Penerimaan
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-xs bg-[#0F2544] dark:bg-[#7C3AED]" />
                Pengeluaran
              </span>
            </div>
          </div>

          <div className="mt-6 grid grid-cols-12 items-end gap-2 h-48 border-b border-slate-200 dark:border-[#2B3052] pb-2">
            {metrics.monthlySeries.map((m) => {
              const recH = Math.round((m.receipts / metrics.maxMonthlyFlow) * 100);
              const expH = Math.round((m.expenses / metrics.maxMonthlyFlow) * 100);
              return (
                <div key={m.month} className="flex h-full flex-col items-center justify-end gap-1.5">
                  <div className="flex h-full w-full items-end justify-center gap-1">
                    <div
                      className="w-2.5 rounded-t-xs bg-[#0D9488] transition-all"
                      style={{ height: `${m.receipts > 0 ? Math.max(4, recH) : 0}%` }}
                      title={`${m.shortLabel} Penerimaan: ${formatRupiah(m.receipts)}`}
                    />
                    <div
                      className="w-2.5 rounded-t-xs bg-[#0F2544] dark:bg-[#7C3AED] transition-all"
                      style={{ height: `${m.expenses > 0 ? Math.max(4, expH) : 0}%` }}
                      title={`${m.shortLabel} Pengeluaran: ${formatRupiah(m.expenses)}`}
                    />
                  </div>
                  <span className="text-[10px] font-medium text-slate-500 dark:text-slate-400">{m.shortLabel}</span>
                </div>
              );
            })}
          </div>
        </section>

        {/* Grafik 2: Realisasi UP/GU/TU vs LS + Pajak + Panjar */}
        <section className="space-y-5 rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] p-6 xl:col-span-5">
          <div>
            <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
              Komposisi Belanja, Pajak & Panjar
            </h3>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Pemisahan tegas realisasi kas BPP (UP/GU/TU) terhadap non-kas BUD (LS)
            </p>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-slate-700 dark:text-slate-200">Realisasi UP/GU/TU vs LS</span>
              <span className="font-mono font-semibold text-slate-900 dark:text-white tabular-nums">
                {formatCompactRupiah(metrics.balances.totalSroRealization)}
              </span>
            </div>
            <div className="flex h-3 w-full overflow-hidden rounded-sm bg-slate-100 dark:bg-[#252A4B]">
              {metrics.balances.totalSroUpGuTu > 0 && (
                <div
                  className="h-full bg-[#0284C7]"
                  style={{ width: `${upGuTuPct}%` }}
                  title={`UP/GU/TU: ${formatRupiah(metrics.balances.totalSroUpGuTu)}`}
                />
              )}
              {metrics.balances.totalSroLs > 0 && (
                <div
                  className="h-full bg-[#D97706]"
                  style={{ width: `${lsPct}%` }}
                  title={`LS: ${formatRupiah(metrics.balances.totalSroLs)}`}
                />
              )}
            </div>
            <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
              <span>UP/GU/TU: {formatCompactRupiah(metrics.balances.totalSroUpGuTu)}</span>
              <span>LS Non-Kas: {formatCompactRupiah(metrics.balances.totalSroLs)}</span>
            </div>
          </div>

          <div className="space-y-2 border-t border-slate-100 dark:border-[#272D4F] pt-4">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-slate-700 dark:text-slate-200">Pajak Dipungut vs Disetor</span>
              <span className="font-mono text-xs text-slate-600 dark:text-slate-300 tabular-nums">
                {formatCompactRupiah(metrics.taxPaidTotal)} / {formatCompactRupiah(metrics.taxCollectedTotal)}
              </span>
            </div>
            <div className="h-2.5 w-full overflow-hidden rounded-sm bg-slate-100 dark:bg-[#252A4B]">
              <div
                className="h-full bg-[#0D9488]"
                style={{
                  width: `${
                    metrics.taxCollectedTotal > 0
                      ? Math.round((metrics.taxPaidTotal / metrics.taxCollectedTotal) * 100)
                      : 0
                  }%`,
                }}
              />
            </div>
          </div>

          <div className="space-y-2 border-t border-slate-100 dark:border-[#272D4F] pt-4">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-slate-700 dark:text-slate-200">Panjar Diberikan vs Dipertanggungjawabkan</span>
              <span className="font-mono text-xs text-slate-600 dark:text-slate-300 tabular-nums">
                {formatCompactRupiah(metrics.advAccountedTotal)} / {formatCompactRupiah(metrics.advGivenTotal)}
              </span>
            </div>
            <div className="h-2.5 w-full overflow-hidden rounded-sm bg-slate-100 dark:bg-[#252A4B]">
              <div
                className="h-full bg-[#0F2544] dark:bg-[#7C3AED]"
                style={{
                  width: `${
                    metrics.advGivenTotal > 0
                      ? Math.min(100, Math.round((metrics.advAccountedTotal / metrics.advGivenTotal) * 100))
                      : 0
                  }%`,
                }}
              />
            </div>
          </div>
        </section>
      </div>

      {/* GRAFIK 3: TREN SALDO BANK & KAS TUNAI TANPA MENCAMPUR LS */}
      <section className="rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
              Tren Saldo Akhir Bulan Bank & Kas Tunai BPP (Tanpa Transaksi LS)
            </h3>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Posisi likuiditas akhir setiap bulan yang benar-benar berada dalam penguasaan BPP
            </p>
          </div>
          <div className="flex items-center gap-4 text-[11px] text-slate-600 dark:text-slate-300">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-xs bg-[#0284C7]" />
              Saldo Bank
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-xs bg-[#0D9488]" />
              Saldo Kas Tunai
            </span>
          </div>
        </div>
        <div className="mt-5 grid grid-cols-12 items-end gap-2 h-36 border-b border-slate-200 dark:border-[#2B3052] pb-2">
          {metrics.monthlySeries.map((m) => {
            const bH = Math.round((Math.max(0, m.bankBalance) / metrics.maxTrendBalance) * 100);
            const cH = Math.round((Math.max(0, m.cashBalance) / metrics.maxTrendBalance) * 100);
            return (
              <div key={m.month} className="flex h-full flex-col items-center justify-end gap-1">
                <div className="flex h-full w-full items-end justify-center gap-1">
                  <div
                    className="w-2.5 rounded-t-xs bg-[#0284C7]"
                    style={{ height: `${m.bankBalance > 0 ? Math.max(4, bH) : 0}%` }}
                    title={`${m.shortLabel} Saldo Bank: ${formatRupiah(m.bankBalance)}`}
                  />
                  <div
                    className="w-2.5 rounded-t-xs bg-[#0D9488]"
                    style={{ height: `${m.cashBalance > 0 ? Math.max(4, cH) : 0}%` }}
                    title={`${m.shortLabel} Saldo Kas Tunai: ${formatRupiah(m.cashBalance)}`}
                  />
                </div>
                <span className="text-[10px] text-slate-500 dark:text-slate-400">{m.shortLabel}</span>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
