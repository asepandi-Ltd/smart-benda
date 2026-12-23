import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardCheck,
  Lock,
  Printer,
  Unlock,
  X,
} from 'lucide-react';
import {
  INDONESIAN_MONTHS,
  computeBookkeepingBalances,
  computeClosingDiagnostics,
  formatPeriodLabel,
  getMonthDateBounds,
} from '../../lib/bookkeepingEngine.ts';
import { printReportToPdf } from '../../lib/bookkeepingExport.ts';
import { formatDateTimeID, formatRupiah } from '../../lib/format.ts';
import {
  closeBookkeepingPeriod,
  reopenBookkeepingPeriod,
  saveCashExamination,
} from '../../services/bookkeepingService.ts';
import type {
  AdvanceAccountability,
  AdvanceRecord,
  BankAccount,
  BookkeepingEntry,
  BookkeepingPeriod,
  BookkeepingPostingBatch,
  CashAccount,
  CashExamination,
  FiscalYear,
  FundReceipt,
  Profile,
  SubActivityItem,
  TaxRecord,
  TransactionPayment,
  TransactionRecord,
} from '../../types/smartbpp.ts';

interface ClosingPeriodTabProps {
  profile: Profile;
  previewMode: boolean;
  fiscalYears: FiscalYear[];
  selectedFiscalYearId: string;
  bankAccounts: BankAccount[];
  cashAccounts: CashAccount[];
  periods: BookkeepingPeriod[];
  cashExaminations: CashExamination[];
  batches: BookkeepingPostingBatch[];
  entries: BookkeepingEntry[];
  fundReceipts: FundReceipt[];
  transactions: TransactionRecord[];
  transactionPayments: TransactionPayment[];
  taxRecords: TaxRecord[];
  advanceRecords: AdvanceRecord[];
  advanceAccountabilities: AdvanceAccountability[];
  subActivities: SubActivityItem[];
  onDataChanged: () => Promise<void>;
}

const DENOMINATIONS = [100_000, 50_000, 20_000, 10_000, 5_000, 2_000, 1_000, 500, 200, 100];

export function ClosingPeriodTab({
  profile,
  previewMode,
  fiscalYears,
  selectedFiscalYearId,
  bankAccounts,
  cashAccounts,
  periods,
  cashExaminations,
  batches,
  entries,
  fundReceipts,
  transactions,
  transactionPayments,
  taxRecords,
  advanceAccountabilities,
  subActivities,
  onDataChanged,
}: ClosingPeriodTabProps) {
  const activeYear =
    fiscalYears.find((f) => f.id === selectedFiscalYearId)?.year ?? new Date().getFullYear();

  const [month, setMonth] = useState<number>(new Date().getMonth() + 1);
  const [bankStatementBalance, setBankStatementBalance] = useState<string>('');
  const [physicalCashCount, setPhysicalCashCount] = useState<string>('');
  const [reconciliationNotes, setReconciliationNotes] = useState('');
  const [discrepancyNotes, setDiscrepancyNotes] = useState('');
  const [checks, setChecks] = useState({
    bankMatched: false,
    cashCounted: false,
    taxVerified: false,
    advanceVerified: false,
    proofChecked: false,
    noDuplicate: true,
  });
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [showReopenModal, setShowReopenModal] = useState(false);
  const [reopenReason, setReopenReason] = useState('');
  const [showExamModal, setShowExamModal] = useState(false);
  const [denomCounts, setDenomCounts] = useState<Record<string, number>>({});
  const [supervisorName, setSupervisorName] = useState('Kepala Bidang / Atasan Langsung');
  const [supervisorNip, setSupervisorNip] = useState('');
  const [examNotes, setExamNotes] = useState('');

  const periodRecord = useMemo(
    () =>
      periods.find(
        (p) =>
          p.fiscal_year_id === selectedFiscalYearId &&
          p.period_year === activeYear &&
          p.period_month === month,
      ) ?? null,
    [periods, selectedFiscalYearId, activeYear, month],
  );

  const summaryNumbers = useMemo(() => {
    const { startDate, endDate } = getMonthDateBounds(activeYear, month);
    const prevDate = (() => {
      const d = new Date(`${startDate}T00:00:00Z`);
      d.setUTCDate(d.getUTCDate() - 1);
      return d.toISOString().slice(0, 10);
    })();

    const openBal = computeBookkeepingBalances({
      entries,
      bankAccounts,
      cashAccounts,
      fiscalYearId: selectedFiscalYearId,
      upToDate: prevDate,
    });

    const endBal = computeBookkeepingBalances({
      entries,
      bankAccounts,
      cashAccounts,
      fiscalYearId: selectedFiscalYearId,
      upToDate: endDate,
    });

    const monthBku = entries.filter(
      (e) =>
        e.fiscal_year_id === selectedFiscalYearId &&
        e.book_type === 'BKU' &&
        e.entry_date >= startDate &&
        e.entry_date <= endDate,
    );
    const monthReceipts = monthBku.reduce((s, e) => s + e.receipt_amount, 0);
    const monthExpenses = monthBku.reduce((s, e) => s + e.expense_amount, 0);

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

    return {
      openBal,
      endBal,
      monthReceipts,
      monthExpenses,
      diag,
    };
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
    advanceAccountabilities,
    batches,
    subActivities,
  ]);

  const effectiveBankStmt =
    bankStatementBalance !== ''
      ? Number(bankStatementBalance)
      : periodRecord?.bank_statement_balance ?? summaryNumbers.endBal.bankBalance;
  const effectivePhysicalCash =
    physicalCashCount !== ''
      ? Number(physicalCashCount)
      : periodRecord?.physical_cash_count ?? summaryNumbers.endBal.cashBalance;

  const bankDiff = effectiveBankStmt - summaryNumbers.endBal.bankBalance;
  const cashDiff = effectivePhysicalCash - summaryNumbers.endBal.cashBalance;

  const denomTotal = useMemo(
    () =>
      DENOMINATIONS.reduce((sum, d) => sum + d * Number(denomCounts[String(d)] || 0), 0),
    [denomCounts],
  );

  const isLocked = periodRecord?.status === 'DITUTUP';

  const handleClosePeriod = async (lockNow: boolean) => {
    setFeedback(null);
    if (lockNow) {
      const unchecked = Object.values(checks).some((v) => !v);
      if (unchecked) {
        setFeedback({
          type: 'err',
          text: 'Lengkapi seluruh 6 checklist pemeriksaan wajib sebelum menutup dan mengunci periode.',
        });
        return;
      }
      if ((Math.abs(bankDiff) >= 0.01 || Math.abs(cashDiff) >= 0.01) && discrepancyNotes.trim().length < 5) {
        setFeedback({
          type: 'err',
          text: 'Terdapat selisih saldo Bank atau Kas Fisik. Wajib isi penjelasan selisih minimal 5 karakter sebelum mengunci periode.',
        });
        return;
      }
      if (summaryNumbers.diag.potentialDuplicateIds.length > 0) {
        setFeedback({
          type: 'err',
          text: `Ditemukan ${summaryNumbers.diag.potentialDuplicateIds.length} indikasi pembukuan ganda. Selesaikan koreksi pembalikan terlebih dahulu sebelum mengunci periode.`,
        });
        return;
      }
      const pendingPostCount =
        summaryNumbers.diag.unpostedReceipts.length +
        summaryNumbers.diag.unpostedPaidTransactions.length +
        summaryNumbers.diag.unpostedTuRefunds.length;
      if (pendingPostCount > 0) {
        setFeedback({
          type: 'err',
          text: `Masih terdapat ${pendingPostCount} dokumen (SP2D/Transaksi/Pengembalian TU) yang belum dibukukan hingga akhir periode ini.`,
        });
        return;
      }
    }

    setBusy(true);
    try {
      await closeBookkeepingPeriod(profile, previewMode, {
        fiscalYearId: selectedFiscalYearId,
        year: activeYear,
        month,
        bankStatementBalance: effectiveBankStmt,
        physicalCashCount: effectivePhysicalCash,
        reconciliationNotes,
        discrepancyNotes,
        lockNow,
      });
      await onDataChanged();
      setFeedback({
        type: 'ok',
        text: lockNow
          ? `Periode ${formatPeriodLabel(activeYear, month)} berhasil ditutup dan dikunci.`
          : `Draft penutupan ${formatPeriodLabel(activeYear, month)} berhasil disimpan.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal memproses penutupan buku.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleReopen = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!periodRecord) return;
    setBusy(true);
    setFeedback(null);
    try {
      await reopenBookkeepingPeriod(profile, previewMode, periodRecord.id, reopenReason);
      await onDataChanged();
      setShowReopenModal(false);
      setReopenReason('');
      setFeedback({
        type: 'ok',
        text: `Periode ${periodRecord.period_label} berhasil dibuka kembali dengan catatan audit.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal membuka kembali periode.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleSaveCashExam = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setFeedback(null);
    try {
      const targetPeriod =
        periodRecord ??
        (await closeBookkeepingPeriod(profile, previewMode, {
          fiscalYearId: selectedFiscalYearId,
          year: activeYear,
          month,
          bankStatementBalance: effectiveBankStmt,
          physicalCashCount: denomTotal,
          reconciliationNotes,
          discrepancyNotes,
          lockNow: false,
        }));

      const today = new Date().toISOString().slice(0, 10);
      await saveCashExamination(profile, previewMode, {
        period_id: targetPeriod.id,
        fiscal_year_id: selectedFiscalYearId,
        examination_date: today,
        document_number: `BAP-KAS/${activeYear}/${String(month).padStart(2, '0')}`,
        system_cash_balance: summaryNumbers.endBal.cashBalance,
        physical_cash_total: denomTotal,
        system_bank_balance: summaryNumbers.endBal.bankBalance,
        bank_statement_balance: effectiveBankStmt,
        cash_difference: denomTotal - summaryNumbers.endBal.cashBalance,
        bank_difference: effectiveBankStmt - summaryNumbers.endBal.bankBalance,
        denomination_breakdown: denomCounts,
        discrepancy_explanation: examNotes,
        bpp_name: profile.full_name,
        bpp_nip: profile.nip,
        supervisor_name: supervisorName,
        supervisor_nip: supervisorNip,
        notes: examNotes,
        status: 'FINAL',
      });
      setPhysicalCashCount(String(denomTotal));
      await onDataChanged();
      setShowExamModal(false);
      setFeedback({
        type: 'ok',
        text: `Berita Acara Pemeriksaan Kas ${formatPeriodLabel(activeYear, month)} berhasil disimpan.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal menyimpan pemeriksaan kas.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handlePrintClosingReport = () => {
    printReportToPdf({
      title: 'LAPORAN PENUTUPAN BUKU BULANAN & REGISTER KAS BPP',
      subtitle: `Permendagri Nomor 77 Tahun 2020 · Status: ${periodRecord?.status ?? 'TERBUKA'}`,
      periodLabel: formatPeriodLabel(activeYear, month),
      unitName: profile.bidang,
      printedBy: `${profile.full_name} (${profile.nip || 'BPP'})`,
      columns: [
        { key: 'komponen', label: 'Komponen Penutupan Buku', align: 'left' },
        { key: 'nilai', label: 'Nilai / Saldo', align: 'right', isCurrency: true },
        { key: 'keterangan', label: 'Catatan Verifikasi', align: 'left' },
      ],
      rows: [
        {
          komponen: 'Saldo Awal BKU Periode',
          nilai: summaryNumbers.openBal.bkuBalance,
          keterangan: 'Saldo pindahan bulan sebelumnya',
        },
        {
          komponen: 'Total Penerimaan Bulan Berjalan',
          nilai: summaryNumbers.monthReceipts,
          keterangan: 'Termasuk SP2D, pemungutan pajak & LS berpasangan',
        },
        {
          komponen: 'Total Pengeluaran Bulan Berjalan',
          nilai: summaryNumbers.monthExpenses,
          keterangan: 'Termasuk belanja UP/GU/TU, panjar, setor pajak & LS',
        },
        {
          komponen: 'Saldo Akhir BKU Sistem',
          nilai: summaryNumbers.endBal.bkuBalance,
          keterangan: `Selisih BKU vs (Bank+Kas Tunai): ${formatRupiah(summaryNumbers.diag.bkuVsActualCashGap)}`,
        },
        {
          komponen: 'Saldo Akhir Buku Pembantu Bank',
          nilai: summaryNumbers.endBal.bankBalance,
          keterangan: `Rekening Koran: ${formatRupiah(effectiveBankStmt)} (Selisih ${formatRupiah(bankDiff)})`,
        },
        {
          komponen: 'Saldo Akhir Buku Pembantu Kas Tunai',
          nilai: summaryNumbers.endBal.cashBalance,
          keterangan: `Kas Fisik Brankas: ${formatRupiah(effectivePhysicalCash)} (Selisih ${formatRupiah(cashDiff)})`,
        },
        {
          komponen: 'Saldo Pajak Belum Disetor',
          nilai: summaryNumbers.endBal.taxBalance,
          keterangan: `${summaryNumbers.diag.unpostedTaxes.length} catatan pajak perlu tindak lanjut`,
        },
        {
          komponen: 'Saldo Panjar Belum Dipertanggungjawabkan',
          nilai: summaryNumbers.endBal.advanceBalance,
          keterangan: `${summaryNumbers.diag.unverifiedAdvances.length} SPJ panjar menunggu verifikasi`,
        },
        {
          komponen: 'Total Realisasi Sub Rincian Objek (s.d. Bulan Ini)',
          nilai: summaryNumbers.endBal.totalSroRealization,
          keterangan: `UP/GU/TU ${formatRupiah(summaryNumbers.endBal.totalSroUpGuTu)} · LS ${formatRupiah(summaryNumbers.endBal.totalSroLs)}`,
        },
      ],
      summaryItems: [
        {
          label: 'Transaksi Belum Dibukukan',
          value: `${summaryNumbers.diag.unpostedPaidTransactions.length} transaksi`,
        },
        {
          label: 'Transaksi SPJ Belum Lengkap',
          value: `${summaryNumbers.diag.incompleteSpjTransactions.length} transaksi`,
        },
      ],
    });
  };

  const monthExaminations = cashExaminations.filter(
    (ce) =>
      ce.fiscal_year_id === selectedFiscalYearId &&
      (!periodRecord || ce.period_id === periodRecord.id),
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] px-6 py-4">
        <div>
          <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
            Penutupan Buku Bulanan & Pemeriksaan Kas
          </h2>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Pemeriksaan kelengkapan BKU, rekonsiliasi saldo Bank & Kas Fisik, Berita Acara Pemeriksaan Kas, serta penguncian periode bulanan
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={month}
            onChange={(e) => {
              setMonth(Number(e.target.value));
              setBankStatementBalance('');
              setPhysicalCashCount('');
            }}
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
            onClick={() => setShowExamModal(true)}
            disabled={isLocked}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#0284C7] bg-sky-50 dark:bg-sky-500/10 px-3.5 py-2 text-xs font-semibold text-[#0284C7] dark:text-sky-400 hover:bg-sky-100 dark:hover:bg-sky-500/20 disabled:opacity-50"
          >
            <ClipboardCheck className="h-3.5 w-3.5" />
            <span>Hitung Kas Fisik (BAP Kas)</span>
          </button>

          <button
            type="button"
            onClick={handlePrintClosingReport}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#242847]"
          >
            <Printer className="h-3.5 w-3.5" />
            <span>Cetak Penutupan</span>
          </button>
        </div>
      </div>

      {feedback && (
        <div
          className={`flex items-start gap-2.5 rounded-xl border px-4 py-3 text-xs ${
            feedback.type === 'ok'
              ? 'border-teal-200 dark:border-teal-500/30 bg-teal-50 dark:bg-teal-500/10 text-teal-900 dark:text-teal-200'
              : 'border-red-200 dark:border-rose-500/30 bg-red-50 dark:bg-rose-500/10 text-red-900 dark:text-rose-200'
          }`}
        >
          {feedback.type === 'ok' ? (
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#0D9488] dark:text-teal-400" />
          ) : (
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-600 dark:text-rose-400" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* Status Penguncian Periode */}
      <div
        className={`flex flex-wrap items-center justify-between gap-4 rounded-xl border px-6 py-4 ${
          isLocked ? 'border-slate-300 dark:border-[#373E6B] bg-slate-100 dark:bg-[#252A4B]' : 'border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B]'
        }`}
      >
        <div className="flex items-center gap-3 text-xs">
          {isLocked ? (
            <Lock className="h-5 w-5 text-[#0F2544] dark:text-violet-300" />
          ) : (
            <Unlock className="h-5 w-5 text-[#0D9488] dark:text-teal-400" />
          )}
          <div>
            <div className="font-semibold text-slate-900 dark:text-white">
              Status Periode {formatPeriodLabel(activeYear, month)}:{' '}
              <span className="font-mono text-[#0F2544] dark:text-violet-300">
                {periodRecord?.status ?? 'TERBUKA'}
              </span>
            </div>
            <div className="text-slate-500 dark:text-slate-400">
              {isLocked && periodRecord?.closed_at
                ? `Ditutup pada ${formatDateTimeID(periodRecord.closed_at)}. Entri baru & koreksi pada bulan ini diblokir.`
                : 'Periode masih terbuka untuk posting dan koreksi pembukuan sebelum dikunci.'}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isLocked ? (
            <button
              type="button"
              onClick={() => setShowReopenModal(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 dark:border-amber-500/40 bg-amber-50 dark:bg-amber-500/10 px-3.5 py-2 text-xs font-semibold text-[#D97706] dark:text-amber-400 hover:bg-amber-100 dark:hover:bg-amber-500/20"
            >
              <Unlock className="h-3.5 w-3.5" />
              <span>Buka Kembali Periode</span>
            </button>
          ) : (
            <>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleClosePeriod(false)}
                className="rounded-lg border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#242847]"
              >
                Simpan Draft Penutupan
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleClosePeriod(true)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F2544] dark:bg-[#7C3AED] px-4 py-2 text-xs font-semibold text-white hover:bg-[#16335B] dark:hover:bg-[#6D28D9]"
              >
                <Lock className="h-3.5 w-3.5" />
                <span>Tutup & Kunci Periode</span>
              </button>
            </>
          )}
        </div>
      </div>

      {/* 11 Komponen Wajib Penutupan Bulanan */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[
          ['1. Saldo Awal BKU', summaryNumbers.openBal.bkuBalance],
          ['2. Penerimaan Bulan Berjalan', summaryNumbers.monthReceipts],
          ['3. Pengeluaran Bulan Berjalan', summaryNumbers.monthExpenses],
          ['4. Saldo Akhir BKU', summaryNumbers.endBal.bkuBalance],
          ['5. Saldo Akhir Bank', summaryNumbers.endBal.bankBalance],
          ['6. Saldo Akhir Kas Tunai', summaryNumbers.endBal.cashBalance],
          ['7. Pajak Belum Disetor', summaryNumbers.endBal.taxBalance],
          ['8. Panjar Belum Selesai', summaryNumbers.endBal.advanceBalance],
        ].map(([label, val]) => (
          <div key={String(label)} className="rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] px-5 py-4">
            <div className="text-xs text-slate-500 dark:text-slate-400">{label}</div>
            <div className="mt-1.5 font-mono text-base font-bold text-[#0F2544] dark:text-violet-300 tabular-nums">
              {formatRupiah(Number(val))}
            </div>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] px-5 py-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">9. Total Realisasi Belanja per SRO (s.d. Bulan Ini)</div>
          <div className="mt-1.5 font-mono text-base font-bold text-[#0284C7] dark:text-sky-400 tabular-nums">
            {formatRupiah(summaryNumbers.endBal.totalSroRealization)}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] px-5 py-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">10. Transaksi Dibayar Belum Dibukukan</div>
          <div className="mt-1.5 font-mono text-base font-bold text-[#D97706] dark:text-amber-400 tabular-nums">
            {summaryNumbers.diag.unpostedPaidTransactions.length +
              summaryNumbers.diag.unpostedReceipts.length}{' '}
            dokumen
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] px-5 py-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">11. Transaksi SPJ Belum Lengkap</div>
          <div className="mt-1.5 font-mono text-base font-bold text-slate-900 dark:text-white tabular-nums">
            {summaryNumbers.diag.incompleteSpjTransactions.length} transaksi
          </div>
        </div>
      </div>

      {/* Rekonsiliasi & Pemeriksaan 6 Poin */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <section className="rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] p-6 space-y-4 lg:col-span-6">
          <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
            Input Pembanding Bank & Kas Fisik
          </h3>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="text-xs text-slate-700 dark:text-slate-200">
              <span className="mb-1 block font-medium">Saldo Rekening Koran Bank (Rp)</span>
              <input
                type="number"
                disabled={isLocked}
                value={effectiveBankStmt}
                onChange={(e) => setBankStatementBalance(e.target.value)}
                className="w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 font-mono text-xs"
              />
              <span
                className={`mt-1 block text-[11px] font-mono ${
                  bankDiff === 0 ? 'text-[#0D9488] dark:text-teal-400' : 'text-[#D97706] dark:text-amber-400'
                }`}
              >
                Selisih Bank: {formatRupiah(bankDiff)}
              </span>
            </label>

            <label className="text-xs text-slate-700 dark:text-slate-200">
              <span className="mb-1 block font-medium">Hasil Hitung Kas Tunai Fisik (Rp)</span>
              <input
                type="number"
                disabled={isLocked}
                value={effectivePhysicalCash}
                onChange={(e) => setPhysicalCashCount(e.target.value)}
                className="w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 font-mono text-xs"
              />
              <span
                className={`mt-1 block text-[11px] font-mono ${
                  cashDiff === 0 ? 'text-[#0D9488] dark:text-teal-400' : 'text-[#D97706] dark:text-amber-400'
                }`}
              >
                Selisih Kas Fisik: {formatRupiah(cashDiff)}
              </span>
            </label>
          </div>

          <label className="block text-xs text-slate-700 dark:text-slate-200">
            <span className="mb-1 block font-medium">Catatan Rekonsiliasi</span>
            <textarea
              rows={2}
              disabled={isLocked}
              value={reconciliationNotes}
              onChange={(e) => setReconciliationNotes(e.target.value)}
              placeholder="Catatan hasil pencocokan rekening koran dan kas fisik..."
              className="w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 text-xs"
            />
          </label>

          <label className="block text-xs text-slate-700 dark:text-slate-200">
            <span className="mb-1 block font-medium">Penjelasan Selisih (jika ada)</span>
            <textarea
              rows={2}
              disabled={isLocked}
              value={discrepancyNotes}
              onChange={(e) => setDiscrepancyNotes(e.target.value)}
              placeholder="Wajib diisi apabila terdapat selisih kas atau bank..."
              className="w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 text-xs"
            />
          </label>
        </section>

        <section className="rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] p-6 space-y-3 lg:col-span-6">
          <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
            Pemeriksaan Wajib Sebelum Penutupan Buku
          </h3>
          {[
            [
              'bankMatched',
              'Saldo Buku Pembantu Bank telah dicocokkan dengan rekening koran',
            ],
            ['cashCounted', 'Saldo Kas Tunai telah dicocokkan dengan kas fisik brankas'],
            ['taxVerified', 'Seluruh bukti pungut dan NTPN pajak telah diperiksa'],
            ['advanceVerified', 'Saldo Buku Panjar cocok dengan rekap panjar PPTK'],
            [
              'proofChecked',
              `Pemeriksaan bukti transaksi kosong: ${summaryNumbers.diag.missingProofTransactions.length} transaksi tanpa nomor bukti`,
            ],
            [
              'noDuplicate',
              `Pemeriksaan pembukuan ganda: ${summaryNumbers.diag.potentialDuplicateIds.length} indikasi duplikasi`,
            ],
          ].map(([key, label]) => (
            <label
              key={key}
              className="flex items-start gap-2.5 rounded-lg border border-slate-100 dark:border-[#272D4F] bg-slate-50/60 dark:bg-[#171A30]/80 px-3 py-2.5 text-xs text-slate-800 dark:text-slate-100"
            >
              <input
                type="checkbox"
                disabled={isLocked}
                checked={checks[key as keyof typeof checks]}
                onChange={(e) =>
                  setChecks((prev) => ({ ...prev, [key]: e.target.checked }))
                }
                className="mt-0.5"
              />
              <span>{label}</span>
            </label>
          ))}

          {monthExaminations.length > 0 && (
            <div className="mt-3 border-t border-slate-100 dark:border-[#272D4F] pt-3 text-xs">
              <div className="font-semibold text-slate-900 dark:text-white">
                Berita Acara Pemeriksaan Kas Tersimpan ({monthExaminations.length})
              </div>
              {monthExaminations.slice(0, 2).map((ce) => (
                <div key={ce.id} className="mt-1 flex justify-between text-slate-600 dark:text-slate-300">
                  <span>
                    {ce.document_number} ({ce.examination_date})
                  </span>
                  <span className="font-mono font-semibold text-slate-900 dark:text-white">
                    Fisik {formatRupiah(ce.physical_cash_total)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Modal Hitung Kas Fisik / BAP Kas */}
      {showExamModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <form
            onSubmit={(e) => void handleSaveCashExam(e)}
            className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] p-6 shadow-xl space-y-4"
          >
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-[#272D4F] pb-3">
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                Berita Acara Pemeriksaan Kas Fisik · {formatPeriodLabel(activeYear, month)}
              </h3>
              <button
                type="button"
                onClick={() => setShowExamModal(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-[#2A2F54]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-5">
              {DENOMINATIONS.map((d) => (
                <label key={d} className="rounded-lg border border-slate-200 dark:border-[#2B3052] p-2 text-xs">
                  <span className="block font-mono font-semibold text-slate-800 dark:text-slate-100">
                    {formatRupiah(d)}
                  </span>
                  <input
                    type="number"
                    min={0}
                    value={denomCounts[String(d)] || ''}
                    onChange={(e) =>
                      setDenomCounts((p) => ({
                        ...p,
                        [String(d)]: Number(e.target.value || 0),
                      }))
                    }
                    placeholder="0 lbr/kpg"
                    className="mt-1 w-full rounded border border-slate-200 dark:border-[#2B3052] px-2 py-1 font-mono text-xs"
                  />
                </label>
              ))}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 dark:bg-[#171A30] px-4 py-3 text-xs">
              <div>
                Saldo Kas Sistem:{' '}
                <strong className="font-mono">
                  {formatRupiah(summaryNumbers.endBal.cashBalance)}
                </strong>
              </div>
              <div>
                Total Kas Fisik:{' '}
                <strong className="font-mono text-[#0D9488] dark:text-teal-400">{formatRupiah(denomTotal)}</strong>
              </div>
              <div>
                Selisih:{' '}
                <strong className="font-mono">
                  {formatRupiah(denomTotal - summaryNumbers.endBal.cashBalance)}
                </strong>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="text-xs text-slate-700 dark:text-slate-200">
                <span className="mb-1 block font-medium">Nama Atasan / Pemeriksa</span>
                <input
                  type="text"
                  required
                  value={supervisorName}
                  onChange={(e) => setSupervisorName(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 text-xs"
                />
              </label>
              <label className="text-xs text-slate-700 dark:text-slate-200">
                <span className="mb-1 block font-medium">NIP Pemeriksa</span>
                <input
                  type="text"
                  value={supervisorNip}
                  onChange={(e) => setSupervisorNip(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 font-mono text-xs"
                />
              </label>
            </div>

            <label className="block text-xs text-slate-700 dark:text-slate-200">
              <span className="mb-1 block font-medium">Catatan Pemeriksaan Kas</span>
              <input
                type="text"
                value={examNotes}
                onChange={(e) => setExamNotes(e.target.value)}
                className="w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 text-xs"
              />
            </label>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowExamModal(false)}
                className="rounded-lg border border-slate-200 dark:border-[#2B3052] px-4 py-2 text-xs font-medium"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={busy}
                className="rounded-lg bg-[#0F2544] dark:bg-[#7C3AED] px-4 py-2 text-xs font-semibold text-white"
              >
                {busy ? 'Menyimpan...' : 'Simpan BAP Kas'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal Buka Kembali Periode */}
      {showReopenModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <form
            onSubmit={(e) => void handleReopen(e)}
            className="w-full max-w-md rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] p-6 shadow-xl space-y-4"
          >
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-[#272D4F] pb-3">
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                Buka Kembali Periode Terkunci
              </h3>
              <button
                type="button"
                onClick={() => setShowReopenModal(false)}
                className="rounded-lg p-1 text-slate-400"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <label className="block text-xs text-slate-700 dark:text-slate-200">
              <span className="mb-1 block font-medium">
                Alasan Audit Pembukaan Kembali (Min. 8 karakter)
              </span>
              <textarea
                rows={3}
                required
                minLength={8}
                value={reopenReason}
                onChange={(e) => setReopenReason(e.target.value)}
                placeholder="Contoh: Koreksi bukti setor NTPN pajak bulan berjalan berdasarkan temuan rekonsiliasi..."
                className="w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 text-xs"
              />
            </label>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowReopenModal(false)}
                className="rounded-lg border border-slate-200 dark:border-[#2B3052] px-4 py-2 text-xs font-medium"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={busy}
                className="rounded-lg bg-[#D97706] px-4 py-2 text-xs font-semibold text-white"
              >
                {busy ? 'Membuka...' : 'Buka Kembali Periode'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
