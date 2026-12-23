import { useMemo, useState } from 'react';
import { CheckCircle2, FileSpreadsheet, Printer, Receipt, X } from 'lucide-react';
import {
  INDONESIAN_MONTHS,
  computeLedgerWithFilters,
  formatPeriodLabel,
} from '../../lib/bookkeepingEngine.ts';
import { exportReportToExcel, printReportToPdf } from '../../lib/bookkeepingExport.ts';
import { formatRupiah } from '../../lib/format.ts';
import {
  postTaxCollectionToBookkeeping,
  recordAndPostTaxDeposit,
} from '../../services/bookkeepingService.ts';
import type {
  BankAccount,
  BookkeepingEntry,
  CashAccount,
  FiscalYear,
  Profile,
  TaxRecord,
  TransactionRecord,
} from '../../types/smartbpp.ts';

interface TaxLedgerTabProps {
  profile: Profile;
  previewMode: boolean;
  fiscalYears: FiscalYear[];
  selectedFiscalYearId: string;
  bankAccounts: BankAccount[];
  cashAccounts: CashAccount[];
  taxRecords: TaxRecord[];
  transactions: TransactionRecord[];
  entries: BookkeepingEntry[];
  onDataChanged: () => Promise<void>;
}

export function TaxLedgerTab({
  profile,
  previewMode,
  fiscalYears,
  selectedFiscalYearId,
  bankAccounts,
  cashAccounts,
  taxRecords,
  transactions,
  entries,
  onDataChanged,
}: TaxLedgerTabProps) {
  const [viewTab, setViewTab] = useState<'ledger' | 'monitoring'>('ledger');
  const [month, setMonth] = useState<number | 'all'>('all');
  const [statusFilter, setStatusFilter] = useState<
    'all' | 'BELUM_DISETOR' | 'DISETOR' | 'MENDEKATI_DEADLINE' | 'TANPA_NTPN'
  >('all');
  const [search, setSearch] = useState('');
  const [depositTarget, setDepositTarget] = useState<TaxRecord | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [depositForm, setDepositForm] = useState({
    depositedAt: new Date().toISOString().slice(0, 10),
    ntpn: '',
    billingCode: '',
    depositMethod: 'Transfer Bank' as 'Transfer Bank' | 'Kas Tunai',
    bankAccountId: bankAccounts[0]?.id ?? '',
    cashAccountId: cashAccounts[0]?.id ?? '',
    notes: '',
  });

  const activeYear =
    fiscalYears.find((f) => f.id === selectedFiscalYearId)?.year ?? new Date().getFullYear();

  const txMap = useMemo(() => new Map(transactions.map((t) => [t.id, t])), [transactions]);
  const taxMap = useMemo(() => new Map(taxRecords.map((t) => [t.id, t])), [taxRecords]);

  const ledger = useMemo(
    () =>
      computeLedgerWithFilters({
        allEntries: entries,
        bookType: 'PAJAK',
        fiscalYearId: selectedFiscalYearId,
        month,
        year: activeYear,
        search,
      }),
    [entries, selectedFiscalYearId, month, activeYear, search],
  );

  const scopedTaxes = useMemo(() => {
    const today = new Date();
    return taxRecords.filter((tr) => {
      const tx = txMap.get(tr.transaction_id);
      if (tr.fiscal_year_id && tr.fiscal_year_id !== selectedFiscalYearId) return false;
      if (!tr.fiscal_year_id && tx && tx.fiscal_year_id !== selectedFiscalYearId) return false;

      if (statusFilter === 'BELUM_DISETOR' && tr.status !== 'BELUM_DISETOR') return false;
      if (statusFilter === 'DISETOR' && tr.status !== 'DISETOR') return false;
      if (statusFilter === 'TANPA_NTPN' && !(tr.status === 'DISETOR' && !tr.ntpn?.trim())) {
        return false;
      }
      if (statusFilter === 'MENDEKATI_DEADLINE') {
        if (tr.status !== 'BELUM_DISETOR') return false;
        const baseDate = tr.due_date || tr.collected_at || tx?.tx_date;
        if (!baseDate) return false;
        const d = new Date(baseDate);
        const ageDays = Math.floor((today.getTime() - d.getTime()) / (1000 * 60 * 60 * 24));
        if (ageDays < 7) return false;
      }
      return true;
    });
  }, [taxRecords, txMap, selectedFiscalYearId, statusFilter]);

  const summary = useMemo(() => {
    const all = taxRecords.filter((tr) => {
      const tx = txMap.get(tr.transaction_id);
      return (
        (!tr.fiscal_year_id || tr.fiscal_year_id === selectedFiscalYearId) &&
        (!tx || tx.fiscal_year_id === selectedFiscalYearId)
      );
    });
    const collected = all.reduce((s, t) => s + Number(t.tax_amount || 0), 0);
    const deposited = all
      .filter((t) => t.status === 'DISETOR')
      .reduce((s, t) => s + Number(t.tax_amount || 0), 0);
    const unpostedCount = all.filter(
      (t) => t.tax_amount > 0 && t.collection_bookkeeping_status !== 'SUDAH_DIBUKUKAN',
    ).length;
    return {
      collected,
      deposited,
      balance: Math.max(0, collected - deposited),
      unpostedCount,
    };
  }, [taxRecords, txMap, selectedFiscalYearId]);

  const handlePostCollection = async (taxId: string) => {
    setBusyId(taxId);
    setErrorMsg(null);
    try {
      await postTaxCollectionToBookkeeping(profile, previewMode, taxId);
      await onDataChanged();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal membukukan pemungutan pajak.');
    } finally {
      setBusyId(null);
    }
  };

  const handleSubmitDeposit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!depositTarget) return;
    setBusyId(depositTarget.id);
    setErrorMsg(null);
    try {
      await recordAndPostTaxDeposit(profile, previewMode, {
        taxId: depositTarget.id,
        depositedAt: depositForm.depositedAt,
        ntpn: depositForm.ntpn,
        billingCode: depositForm.billingCode,
        depositMethod: depositForm.depositMethod,
        bankAccountId: depositForm.bankAccountId,
        cashAccountId: depositForm.cashAccountId,
        notes: depositForm.notes,
      });
      await onDataChanged();
      setDepositTarget(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menyimpan penyetoran pajak.');
    } finally {
      setBusyId(null);
    }
  };

  const periodLabel =
    month === 'all' ? `Tahun Anggaran ${activeYear}` : formatPeriodLabel(activeYear, month);

  const buildPayload = () => ({
    title: 'BUKU PEMBANTU PAJAK BENDAHARA PENGELUARAN PEMBANTU',
    subtitle: `Tahun Anggaran ${activeYear} · Pemungutan/Pemotongan & Penyetoran NTPN`,
    periodLabel,
    unitName: profile.bidang,
    printedBy: `${profile.full_name} (${profile.nip || 'BPP'})`,
    columns: [
      { key: 'tanggal', label: 'Tanggal', align: 'left' as const },
      { key: 'bukti', label: 'No. Bukti / NTPN', align: 'left' as const },
      { key: 'uraian', label: 'Uraian', align: 'left' as const },
      { key: 'jenis', label: 'Jenis Pajak', align: 'left' as const },
      { key: 'sumber', label: 'No. Transaksi Sumber', align: 'left' as const },
      { key: 'pungut', label: 'Pajak Dipungut/Dipotong', align: 'right' as const, isCurrency: true },
      { key: 'setor', label: 'Pajak Disetor', align: 'right' as const, isCurrency: true },
      { key: 'saldo', label: 'Saldo Pajak', align: 'right' as const, isCurrency: true },
    ],
    rows: ledger.rows.map(({ entry, runningBalance }) => {
      const tr = entry.tax_record_id ? taxMap.get(entry.tax_record_id) : undefined;
      return {
        tanggal: entry.entry_date,
        bukti: entry.proof_number || entry.entry_code,
        uraian: entry.description,
        jenis: tr?.tax_type ?? '-',
        sumber: entry.source_number || '-',
        pungut: entry.receipt_amount,
        setor: entry.expense_amount,
        saldo: runningBalance,
      };
    }),
    summaryItems: [
      { label: 'Total Pajak Dipungut/Dipotong', value: ledger.totalReceipt, isCurrency: true },
      { label: 'Total Pajak Disetor', value: ledger.totalExpense, isCurrency: true },
      { label: 'Saldo Utang Pajak BPP', value: ledger.closingBalance, isCurrency: true },
    ],
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] px-6 py-4">
        <div>
          <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">Buku Pembantu Pajak</h2>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Pencatatan kronologis pajak dipungut/dipotong dan disetor ke kas negara beserta nomor NTPN & kode billing
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setViewTab('ledger')}
            className={`rounded-lg px-3.5 py-2 text-xs font-medium ${
              viewTab === 'ledger'
                ? 'bg-[#0F2544] dark:bg-[#7C3AED] text-white'
                : 'border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#242847]'
            }`}
          >
            Buku Pembantu Pajak
          </button>
          <button
            type="button"
            onClick={() => setViewTab('monitoring')}
            className={`rounded-lg px-3.5 py-2 text-xs font-medium ${
              viewTab === 'monitoring'
                ? 'bg-[#0F2544] dark:bg-[#7C3AED] text-white'
                : 'border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#242847]'
            }`}
          >
            Monitoring & Penyetoran ({scopedTaxes.filter((t) => t.status === 'BELUM_DISETOR').length})
          </button>
          <button
            type="button"
            onClick={() => printReportToPdf(buildPayload())}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#242847]"
          >
            <Printer className="h-3.5 w-3.5" />
            <span>PDF</span>
          </button>
          <button
            type="button"
            onClick={() => exportReportToExcel(buildPayload(), `Buku_Pembantu_Pajak_${activeYear}`)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#0284C7] px-3 py-2 text-xs font-medium text-white hover:bg-[#0369A1]"
          >
            <FileSpreadsheet className="h-3.5 w-3.5" />
            <span>Excel</span>
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="rounded-xl border border-red-200 dark:border-rose-500/30 bg-red-50 dark:bg-rose-500/10 px-4 py-3 text-xs text-red-900 dark:text-rose-200">
          {errorMsg}
        </div>
      )}

      {/* KPI Pajak */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
        <div className="rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] px-5 py-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">Total Pajak Dipungut</div>
          <div className="mt-1.5 font-mono text-lg font-bold text-slate-900 dark:text-white tabular-nums">
            {formatRupiah(summary.collected)}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] px-5 py-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">Total Pajak Disetor</div>
          <div className="mt-1.5 font-mono text-lg font-bold text-[#0D9488] dark:text-teal-400 tabular-nums">
            {formatRupiah(summary.deposited)}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] px-5 py-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">Saldo Pajak Belum Disetor</div>
          <div className="mt-1.5 font-mono text-lg font-bold text-[#D97706] dark:text-amber-400 tabular-nums">
            {formatRupiah(summary.balance)}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] px-5 py-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">Pemungutan Belum Dibukukan</div>
          <div className="mt-1.5 font-mono text-lg font-bold text-[#0284C7] dark:text-sky-400 tabular-nums">
            {summary.unpostedCount} daftar
          </div>
        </div>
      </div>

      {viewTab === 'ledger' ? (
        <>
          <div className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] p-4 sm:grid-cols-2">
            <label className="text-xs text-slate-600 dark:text-slate-300">
              <span className="mb-1 block font-medium">Bulan</span>
              <select
                value={month}
                onChange={(e) => setMonth(e.target.value === 'all' ? 'all' : Number(e.target.value))}
                className="w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-2.5 py-1.5 text-xs text-slate-900 dark:text-white"
              >
                <option value="all">Semua Bulan</option>
                {INDONESIAN_MONTHS.map((m, idx) => (
                  <option key={m} value={idx + 1}>
                    {m}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-xs text-slate-600 dark:text-slate-300">
              <span className="mb-1 block font-medium">Pencarian</span>
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="NTPN / bukti potong / uraian..."
                className="w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-2.5 py-1.5 text-xs text-slate-900 dark:text-white"
              />
            </label>
          </div>

          <section className="overflow-hidden rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B]">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-[#2B3052] bg-slate-50 dark:bg-[#171A30] font-semibold text-slate-700 dark:text-slate-200">
                    <th className="px-4 py-3 whitespace-nowrap">Tanggal</th>
                    <th className="px-4 py-3 whitespace-nowrap">No. Bukti</th>
                    <th className="px-4 py-3">Uraian</th>
                    <th className="px-4 py-3 whitespace-nowrap">Jenis Pajak</th>
                    <th className="px-4 py-3 whitespace-nowrap">No. Transaksi Sumber</th>
                    <th className="px-4 py-3 text-right whitespace-nowrap">Pajak Dipungut</th>
                    <th className="px-4 py-3 text-right whitespace-nowrap">Pajak Disetor</th>
                    <th className="px-4 py-3 text-right whitespace-nowrap">Saldo Pajak</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-[#272D4F]">
                  {ledger.rows.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="px-6 py-10 text-center text-slate-500 dark:text-slate-400">
                        Belum ada pencatatan Buku Pembantu Pajak pada periode ini.
                      </td>
                    </tr>
                  ) : (
                    ledger.rows.map(({ entry, runningBalance }) => {
                      const tr = entry.tax_record_id ? taxMap.get(entry.tax_record_id) : undefined;
                      return (
                        <tr key={entry.id} className="hover:bg-slate-50/80 dark:hover:bg-[#242847]/80">
                          <td className="px-4 py-3 font-mono text-slate-700 dark:text-slate-200 tabular-nums whitespace-nowrap">
                            {entry.entry_date}
                          </td>
                          <td className="px-4 py-3 font-mono font-medium text-[#0F2544] dark:text-violet-300 whitespace-nowrap">
                            {entry.proof_number || entry.entry_code}
                          </td>
                          <td className="px-4 py-3 text-slate-900 dark:text-white">{entry.description}</td>
                          <td className="px-4 py-3 font-medium text-slate-700 dark:text-slate-200 whitespace-nowrap">
                            {tr?.tax_type ?? '-'}
                          </td>
                          <td className="px-4 py-3 font-mono text-slate-600 dark:text-slate-300 whitespace-nowrap">
                            {entry.source_number || '-'}
                          </td>
                          <td className="px-4 py-3 text-right font-mono font-medium text-[#D97706] dark:text-amber-400 tabular-nums whitespace-nowrap">
                            {entry.receipt_amount > 0 ? formatRupiah(entry.receipt_amount) : '-'}
                          </td>
                          <td className="px-4 py-3 text-right font-mono font-medium text-[#0D9488] dark:text-teal-400 tabular-nums whitespace-nowrap">
                            {entry.expense_amount > 0 ? formatRupiah(entry.expense_amount) : '-'}
                          </td>
                          <td className="px-4 py-3 text-right font-mono font-bold text-[#0F2544] dark:text-violet-300 tabular-nums whitespace-nowrap">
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
        </>
      ) : (
        <section className="space-y-4">
          <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] p-3">
            {(
              [
                ['all', 'Semua Pajak'],
                ['BELUM_DISETOR', 'Pajak Belum Disetor'],
                ['DISETOR', 'Pajak Sudah Disetor'],
                ['MENDEKATI_DEADLINE', 'Melebihi 7 Hari (Batas Waktu)'],
                ['TANPA_NTPN', 'Belum Ada NTPN'],
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => setStatusFilter(val)}
                className={`rounded-lg px-3 py-1.5 text-xs font-medium ${
                  statusFilter === val
                    ? 'bg-[#0284C7] text-white'
                    : 'bg-slate-100 dark:bg-[#252A4B] text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-[#323863]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="overflow-hidden rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B]">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-[#2B3052] bg-slate-50 dark:bg-[#171A30] font-semibold text-slate-700 dark:text-slate-200">
                    <th className="px-4 py-3">Transaksi Sumber</th>
                    <th className="px-4 py-3">Jenis & Tarif</th>
                    <th className="px-4 py-3 text-right">Nilai Pajak</th>
                    <th className="px-4 py-3">Kode Billing / NTPN</th>
                    <th className="px-4 py-3">Status Pembukuan</th>
                    <th className="px-4 py-3 text-right">Aksi BPP</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-[#272D4F]">
                  {scopedTaxes.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-6 py-10 text-center text-slate-500 dark:text-slate-400">
                        Tidak ada catatan pajak pada filter ini.
                      </td>
                    </tr>
                  ) : (
                    scopedTaxes.map((tr) => {
                      const tx = txMap.get(tr.transaction_id);
                      return (
                        <tr key={tr.id} className="hover:bg-slate-50/80 dark:hover:bg-[#242847]/80">
                          <td className="px-4 py-3">
                            <div className="font-mono font-semibold text-[#0F2544] dark:text-violet-300">
                              {tx?.tx_number ?? tr.transaction_id}
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400">
                              {tx?.description ?? '-'} · Dipungut {tr.collected_at ?? tx?.tx_date ?? '-'}
                            </div>
                          </td>
                          <td className="px-4 py-3">
                            <div className="font-medium text-slate-900 dark:text-white">{tr.tax_type}</div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400">
                              Tarif {tr.tax_rate}% · DPP {formatRupiah(tr.tax_base)}
                            </div>
                          </td>
                          <td className="px-4 py-3 text-right font-mono font-bold text-slate-900 dark:text-white tabular-nums">
                            {formatRupiah(tr.tax_amount)}
                          </td>
                          <td className="px-4 py-3 font-mono text-slate-700 dark:text-slate-200">
                            <div>Billing: {tr.billing_code || '-'}</div>
                            <div>NTPN: {tr.ntpn || 'Belum disetor'}</div>
                          </td>
                          <td className="px-4 py-3">
                            <div
                              className={`font-semibold ${
                                tr.status === 'DISETOR' ? 'text-[#0D9488] dark:text-teal-400' : 'text-[#D97706] dark:text-amber-400'
                              }`}
                            >
                              {tr.status === 'DISETOR' ? 'Sudah Disetor' : 'Belum Disetor'}
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400">
                              Pungut: {tr.collection_bookkeeping_status ?? 'BELUM_DIBUKUKAN'} · Setor:{' '}
                              {tr.deposit_bookkeeping_status ?? 'BELUM_DIBUKUKAN'}
                            </div>
                          </td>
                          <td className="px-4 py-3 text-right whitespace-nowrap space-x-2">
                            {tr.collection_bookkeeping_status !== 'SUDAH_DIBUKUKAN' && (
                              <button
                                type="button"
                                onClick={() => void handlePostCollection(tr.id)}
                                disabled={busyId === tr.id}
                                className="rounded-lg border border-slate-200 dark:border-[#2B3052] px-2.5 py-1 text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#242847]"
                              >
                                Bukukan Pungut
                              </button>
                            )}
                            {tr.status === 'BELUM_DISETOR' ? (
                              <button
                                type="button"
                                onClick={() => {
                                  setErrorMsg(null);
                                  setDepositTarget(tr);
                                  setDepositForm({
                                    depositedAt: new Date().toISOString().slice(0, 10),
                                    ntpn: '',
                                    billingCode: tr.billing_code || '',
                                    depositMethod: 'Transfer Bank',
                                    bankAccountId: bankAccounts[0]?.id ?? '',
                                    cashAccountId: cashAccounts[0]?.id ?? '',
                                    notes: '',
                                  });
                                }}
                                className="inline-flex items-center gap-1 rounded-lg bg-[#0D9488] px-3 py-1 text-[11px] font-semibold text-white hover:bg-teal-700"
                              >
                                <Receipt className="h-3 w-3" />
                                <span>Setor & Bukukan</span>
                              </button>
                            ) : (
                              <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#0D9488] dark:text-teal-400">
                                <CheckCircle2 className="h-3.5 w-3.5" />
                                Selesai
                              </span>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </section>
      )}

      {/* Modal Setor Pajak & NTPN */}
      {depositTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <form
            onSubmit={(e) => void handleSubmitDeposit(e)}
            className="w-full max-w-lg rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] p-6 shadow-xl space-y-4"
          >
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-[#272D4F] pb-3">
              <div>
                <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                  Penyetoran Pajak ke Kas Negara
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {depositTarget.tax_type} · Nilai {formatRupiah(depositTarget.tax_amount)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDepositTarget(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-[#2A2F54]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {errorMsg && (
              <div className="rounded-lg border border-red-200 dark:border-rose-500/30 bg-red-50 dark:bg-rose-500/10 px-3 py-2 text-xs text-red-800 dark:text-rose-200">
                {errorMsg}
              </div>
            )}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="text-xs text-slate-700 dark:text-slate-200">
                <span className="mb-1 block font-medium">Tanggal Setor</span>
                <input
                  type="date"
                  required
                  value={depositForm.depositedAt}
                  onChange={(e) =>
                    setDepositForm((p) => ({ ...p, depositedAt: e.target.value }))
                  }
                  className="w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 text-xs"
                />
              </label>

              <label className="text-xs text-slate-700 dark:text-slate-200">
                <span className="mb-1 block font-medium">Nomor NTPN (Wajib)</span>
                <input
                  type="text"
                  required
                  value={depositForm.ntpn}
                  onChange={(e) => setDepositForm((p) => ({ ...p, ntpn: e.target.value }))}
                  placeholder="Contoh: A1B2C3D4E5F67890"
                  className="w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 font-mono text-xs"
                />
              </label>

              <label className="text-xs text-slate-700 dark:text-slate-200">
                <span className="mb-1 block font-medium">Kode Billing (Opsional)</span>
                <input
                  type="text"
                  value={depositForm.billingCode}
                  onChange={(e) => setDepositForm((p) => ({ ...p, billingCode: e.target.value }))}
                  className="w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 font-mono text-xs"
                />
              </label>

              <label className="text-xs text-slate-700 dark:text-slate-200">
                <span className="mb-1 block font-medium">Metode Penyetoran</span>
                <select
                  value={depositForm.depositMethod}
                  onChange={(e) =>
                    setDepositForm((p) => ({
                      ...p,
                      depositMethod: e.target.value as 'Transfer Bank' | 'Kas Tunai',
                    }))
                  }
                  className="w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 text-xs"
                >
                  <option value="Transfer Bank">Transfer Bank / CMS</option>
                  <option value="Kas Tunai">Setor Tunai</option>
                </select>
              </label>
            </div>

            <div className="rounded-lg bg-slate-50 dark:bg-[#171A30] p-3 text-[11px] text-slate-600 dark:text-slate-300">
              Menyimpan penyetoran otomatis memposting: BKU (Pengeluaran), Buku Pembantu Pajak (Pengeluaran), dan Buku Bank/Kas Tunai (Pengeluaran).
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDepositTarget(null)}
                className="rounded-lg border border-slate-200 dark:border-[#2B3052] px-4 py-2 text-xs font-medium"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={busyId === depositTarget.id}
                className="rounded-lg bg-[#0D9488] px-4 py-2 text-xs font-semibold text-white hover:bg-teal-700"
              >
                {busyId === depositTarget.id ? 'Membukukan...' : 'Simpan & Bukukan Setoran'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
