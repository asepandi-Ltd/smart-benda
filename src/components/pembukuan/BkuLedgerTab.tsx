import { useMemo, useState } from 'react';
import { Download, Eye, FileSpreadsheet, Printer, Search, X } from 'lucide-react';
import {
  INDONESIAN_MONTHS,
  computeLedgerWithFilters,
  formatPeriodLabel,
} from '../../lib/bookkeepingEngine.ts';
import { exportReportToExcel, printReportToPdf } from '../../lib/bookkeepingExport.ts';
import { formatDateID, formatRupiah } from '../../lib/format.ts';
import type {
  BankAccount,
  BookkeepingEntry,
  CashAccount,
  FiscalYear,
  FundingSource,
  Profile,
  TransactionRecord,
} from '../../types/smartbpp.ts';

interface BkuLedgerTabProps {
  profile: Profile;
  fiscalYears: FiscalYear[];
  selectedFiscalYearId: string;
  fundingSources: FundingSource[];
  bankAccounts: BankAccount[];
  cashAccounts: CashAccount[];
  entries: BookkeepingEntry[];
  transactions: TransactionRecord[];
}

export function BkuLedgerTab({
  profile,
  fiscalYears,
  selectedFiscalYearId,
  fundingSources,
  bankAccounts,
  cashAccounts,
  entries,
  transactions,
}: BkuLedgerTabProps) {
  const [month, setMonth] = useState<number | 'all'>('all');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [fundingSourceId, setFundingSourceId] = useState('all');
  const [txKind, setTxKind] = useState('all');
  const [search, setSearch] = useState('');
  const [detailEntry, setDetailEntry] = useState<BookkeepingEntry | null>(null);

  const activeYear =
    fiscalYears.find((f) => f.id === selectedFiscalYearId)?.year ?? new Date().getFullYear();

  const openingTotal = useMemo(
    () =>
      bankAccounts
        .filter(
          (b) =>
            b.is_active &&
            (!b.fiscal_year_id || b.fiscal_year_id === selectedFiscalYearId),
        )
        .reduce((s, b) => s + Number(b.opening_balance || 0), 0) +
      cashAccounts
        .filter(
          (c) =>
            c.is_active &&
            (!c.fiscal_year_id || c.fiscal_year_id === selectedFiscalYearId),
        )
        .reduce((s, c) => s + Number(c.opening_balance || 0), 0),
    [bankAccounts, cashAccounts, selectedFiscalYearId],
  );

  const ledger = useMemo(
    () =>
      computeLedgerWithFilters({
        allEntries: entries,
        bookType: 'BKU',
        fiscalYearId: selectedFiscalYearId,
        month,
        year: activeYear,
        dateFrom,
        dateTo,
        fundingSourceId,
        txKind,
        search,
        accountOpeningBalance: openingTotal,
      }),
    [
      entries,
      selectedFiscalYearId,
      month,
      activeYear,
      dateFrom,
      dateTo,
      fundingSourceId,
      txKind,
      search,
      openingTotal,
    ],
  );

  const eventOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const e of entries) {
      if (e.book_type === 'BKU') {
        map.set(e.event_type, e.transaction_kind || e.event_type);
      }
    }
    return Array.from(map.entries());
  }, [entries]);

  const txMap = useMemo(() => new Map(transactions.map((t) => [t.id, t])), [transactions]);
  const fsMap = useMemo(() => new Map(fundingSources.map((f) => [f.id, f])), [fundingSources]);

  const periodLabel =
    month === 'all' ? `Tahun Anggaran ${activeYear}` : formatPeriodLabel(activeYear, month);

  const buildReportPayload = () => ({
    title: 'BUKU KAS UMUM (BKU) BENDAHARA PENGELUARAN PEMBANTU',
    subtitle: `Tahun Anggaran ${activeYear} · Permendagri Nomor 77 Tahun 2020`,
    periodLabel,
    unitName: profile.bidang,
    printedBy: `${profile.full_name} (${profile.nip || 'BPP'})`,
    columns: [
      { key: 'no', label: 'No. Urut', align: 'left' as const },
      { key: 'tanggal', label: 'Tanggal', align: 'left' as const },
      { key: 'bukti', label: 'No. Bukti', align: 'left' as const },
      { key: 'uraian', label: 'Uraian', align: 'left' as const },
      { key: 'penerimaan', label: 'Penerimaan', align: 'right' as const, isCurrency: true },
      { key: 'pengeluaran', label: 'Pengeluaran', align: 'right' as const, isCurrency: true },
      { key: 'saldo', label: 'Saldo', align: 'right' as const, isCurrency: true },
    ],
    rows: ledger.rows.map((r) => ({
      no: r.entry.sequence_no,
      tanggal: r.entry.entry_date,
      bukti: r.entry.proof_number || r.entry.entry_code,
      uraian: r.entry.description,
      penerimaan: r.entry.receipt_amount,
      pengeluaran: r.entry.expense_amount,
      saldo: r.runningBalance,
    })),
    summaryItems: [
      { label: 'Saldo Awal Periode', value: ledger.openingBalance, isCurrency: true },
      { label: 'Jumlah Penerimaan', value: ledger.totalReceipt, isCurrency: true },
      { label: 'Jumlah Pengeluaran', value: ledger.totalExpense, isCurrency: true },
      { label: 'Saldo Akhir Periode', value: ledger.closingBalance, isCurrency: true },
    ],
  });

  const detailSourceTx =
    detailEntry?.source_type === 'TRANSACTION' && detailEntry.source_id
      ? txMap.get(detailEntry.source_id)
      : undefined;

  return (
    <div className="space-y-6">
      {/* Header & Ekspor */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] px-6 py-4">
        <div>
          <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
            Buku Kas Umum (BKU) BPP
          </h2>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Kronologis penerimaan & pengeluaran kas, pergeseran uang, pemungutan/penyetoran pajak, serta pencatatan berpasangan LS non-kas
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => printReportToPdf(buildReportPayload())}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#242847]"
          >
            <Printer className="h-3.5 w-3.5" />
            <span>Ekspor PDF / Cetak</span>
          </button>
          <button
            type="button"
            onClick={() => exportReportToExcel(buildReportPayload(), `BKU_BPP_${activeYear}`)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F2544] dark:bg-[#7C3AED] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#16335B] dark:hover:bg-[#6D28D9]"
          >
            <FileSpreadsheet className="h-3.5 w-3.5" />
            <span>Ekspor Excel</span>
          </button>
        </div>
      </div>

      {/* Filter */}
      <div className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] p-4 sm:grid-cols-2 lg:grid-cols-6">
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
          <span className="mb-1 block font-medium">Dari Tanggal</span>
          <input
            type="date"
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
            className="w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-2.5 py-1.5 text-xs text-slate-900 dark:text-white"
          />
        </label>

        <label className="text-xs text-slate-600 dark:text-slate-300">
          <span className="mb-1 block font-medium">Sampai Tanggal</span>
          <input
            type="date"
            value={dateTo}
            onChange={(e) => setDateTo(e.target.value)}
            className="w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-2.5 py-1.5 text-xs text-slate-900 dark:text-white"
          />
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
          <span className="mb-1 block font-medium">Jenis Transaksi</span>
          <select
            value={txKind}
            onChange={(e) => setTxKind(e.target.value)}
            className="w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-2.5 py-1.5 text-xs text-slate-900 dark:text-white"
          >
            <option value="all">Semua Jenis</option>
            {eventOptions.map(([val, label]) => (
              <option key={val} value={val}>
                {label}
              </option>
            ))}
          </select>
        </label>

        <label className="text-xs text-slate-600 dark:text-slate-300">
          <span className="mb-1 block font-medium">Pencarian</span>
          <div className="relative">
            <Search className="pointer-events-none absolute top-2 left-2.5 h-3.5 w-3.5 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="No. bukti / uraian..."
              className="w-full rounded-lg border border-slate-200 dark:border-[#2B3052] py-1.5 pr-2.5 pl-8 text-xs text-slate-900 dark:text-white"
            />
          </div>
        </label>
      </div>

      {/* Ringkasan Saldo Periode */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] px-5 py-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">Saldo Awal ({periodLabel})</div>
          <div className="mt-1.5 font-mono text-lg font-bold text-slate-900 dark:text-white tabular-nums">
            {formatRupiah(ledger.openingBalance)}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] px-5 py-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">Total Penerimaan BKU</div>
          <div className="mt-1.5 font-mono text-lg font-bold text-[#0D9488] dark:text-teal-400 tabular-nums">
            {formatRupiah(ledger.totalReceipt)}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] px-5 py-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">Total Pengeluaran BKU</div>
          <div className="mt-1.5 font-mono text-lg font-bold text-slate-900 dark:text-white tabular-nums">
            {formatRupiah(ledger.totalExpense)}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] px-5 py-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">Saldo Akhir BKU</div>
          <div className="mt-1.5 font-mono text-lg font-bold text-[#0F2544] dark:text-violet-300 tabular-nums">
            {formatRupiah(ledger.closingBalance)}
          </div>
        </div>
      </div>

      {/* Tabel BKU Resmi */}
      <section className="overflow-hidden rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B]">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-[#2B3052] bg-slate-50 dark:bg-[#171A30] font-semibold text-slate-700 dark:text-slate-200">
                <th className="px-4 py-3 whitespace-nowrap">No. Urut</th>
                <th className="px-4 py-3 whitespace-nowrap">Tanggal</th>
                <th className="px-4 py-3 whitespace-nowrap">No. Bukti</th>
                <th className="px-4 py-3">Uraian & Keterangan</th>
                <th className="px-4 py-3 text-right whitespace-nowrap">Penerimaan</th>
                <th className="px-4 py-3 text-right whitespace-nowrap">Pengeluaran</th>
                <th className="px-4 py-3 text-right whitespace-nowrap">Saldo</th>
                <th className="px-4 py-3 text-center whitespace-nowrap">Sumber</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-[#272D4F]">
              <tr className="bg-slate-50/60 dark:bg-[#171A30]/80 font-medium text-slate-700 dark:text-slate-200">
                <td className="px-4 py-2.5 font-mono">-</td>
                <td className="px-4 py-2.5 font-mono">-</td>
                <td className="px-4 py-2.5 font-mono">SALDO-AWAL</td>
                <td className="px-4 py-2.5">Saldo Awal Periode {periodLabel}</td>
                <td className="px-4 py-2.5 text-right font-mono tabular-nums">-</td>
                <td className="px-4 py-2.5 text-right font-mono tabular-nums">-</td>
                <td className="px-4 py-2.5 text-right font-mono font-bold text-[#0F2544] dark:text-violet-300 tabular-nums">
                  {formatRupiah(ledger.openingBalance)}
                </td>
                <td className="px-4 py-2.5 text-center text-slate-400">-</td>
              </tr>

              {ledger.rows.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-6 py-10 text-center text-slate-500 dark:text-slate-400">
                    Belum ada mutasi pembukuan BKU pada filter periode yang dipilih.
                  </td>
                </tr>
              ) : (
                ledger.rows.map(({ entry, runningBalance }) => (
                  <tr
                    key={entry.id}
                    className={`transition-colors hover:bg-slate-50/80 dark:hover:bg-[#242847]/80 ${
                      entry.bookkeeping_status === 'DIKOREKSI' ? 'bg-amber-50/40 dark:bg-amber-500/10' : ''
                    }`}
                  >
                    <td className="px-4 py-3 font-mono font-medium text-slate-700 dark:text-slate-200 tabular-nums whitespace-nowrap">
                      {entry.sequence_no}
                    </td>
                    <td className="px-4 py-3 font-mono text-slate-700 dark:text-slate-200 tabular-nums whitespace-nowrap">
                      {entry.entry_date}
                    </td>
                    <td className="px-4 py-3 font-mono font-medium text-[#0F2544] dark:text-violet-300 whitespace-nowrap">
                      {entry.proof_number || entry.entry_code}
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-medium text-slate-900 dark:text-white">{entry.description}</div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                        <span>{entry.transaction_kind}</span>
                        <span>·</span>
                        <span>{entry.entry_code}</span>
                        {entry.funding_source_id && fsMap.get(entry.funding_source_id) && (
                          <>
                            <span>·</span>
                            <span>{fsMap.get(entry.funding_source_id)?.code}</span>
                          </>
                        )}
                        {entry.is_ls_non_cash && (
                          <>
                            <span>·</span>
                            <span className="font-semibold text-[#D97706] dark:text-amber-400">LS Non-Kas BPP</span>
                          </>
                        )}
                        {entry.is_cash_shift && (
                          <>
                            <span>·</span>
                            <span className="font-semibold text-[#0284C7] dark:text-sky-400">Pergeseran Uang</span>
                          </>
                        )}
                        {entry.bookkeeping_status === 'DIKOREKSI' && (
                          <>
                            <span>·</span>
                            <span className="font-semibold text-red-700 dark:text-rose-300">Dikoreksi / Dibalik</span>
                          </>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-right font-mono font-medium text-[#0D9488] dark:text-teal-400 tabular-nums whitespace-nowrap">
                      {entry.receipt_amount > 0 ? formatRupiah(entry.receipt_amount) : '-'}
                    </td>
                    <td className="px-4 py-3 text-right font-mono font-medium text-slate-900 dark:text-white tabular-nums whitespace-nowrap">
                      {entry.expense_amount > 0 ? formatRupiah(entry.expense_amount) : '-'}
                    </td>
                    <td className="px-4 py-3 text-right font-mono font-bold text-[#0F2544] dark:text-violet-300 tabular-nums whitespace-nowrap">
                      {formatRupiah(runningBalance)}
                    </td>
                    <td className="px-4 py-3 text-center whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => setDetailEntry(entry)}
                        className="inline-flex items-center gap-1 rounded-md border border-slate-200 dark:border-[#2B3052] px-2 py-1 text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#2A2F54]"
                      >
                        <Eye className="h-3 w-3" />
                        <span>Detail</span>
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
            <tfoot>
              <tr className="border-t-2 border-slate-200 dark:border-[#2B3052] bg-slate-50 dark:bg-[#171A30] font-bold text-slate-900 dark:text-white">
                <td colSpan={4} className="px-4 py-3 text-right">
                  JUMLAH MUTASI & SALDO AKHIR ({periodLabel})
                </td>
                <td className="px-4 py-3 text-right font-mono text-[#0D9488] dark:text-teal-400 tabular-nums whitespace-nowrap">
                  {formatRupiah(ledger.totalReceipt)}
                </td>
                <td className="px-4 py-3 text-right font-mono text-slate-900 dark:text-white tabular-nums whitespace-nowrap">
                  {formatRupiah(ledger.totalExpense)}
                </td>
                <td className="px-4 py-3 text-right font-mono text-[#0F2544] dark:text-violet-300 tabular-nums whitespace-nowrap">
                  {formatRupiah(ledger.closingBalance)}
                </td>
                <td />
              </tr>
            </tfoot>
          </table>
        </div>
      </section>

      {/* Modal Detail Transaksi Sumber */}
      {detailEntry && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <div className="w-full max-w-lg rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] p-6 shadow-xl">
            <div className="flex items-start justify-between gap-4 border-b border-slate-100 dark:border-[#272D4F] pb-3">
              <div>
                <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                  Ketelusuran Entri BKU · {detailEntry.entry_code}
                </h3>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  {formatDateID(detailEntry.entry_date)} · Bukti {detailEntry.proof_number || '-'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDetailEntry(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-[#2A2F54] hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-2.5 text-xs">
              <div className="flex justify-between">
                <span className="text-slate-500 dark:text-slate-400">Jenis Peristiwa:</span>
                <span className="font-semibold text-slate-900 dark:text-white">{detailEntry.transaction_kind}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500 dark:text-slate-400">Nomor Sumber:</span>
                <span className="font-mono font-semibold text-[#0F2544] dark:text-violet-300">
                  {detailEntry.source_number || '-'}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500 dark:text-slate-400">Mekanisme / Metode:</span>
                <span className="font-medium text-slate-800 dark:text-slate-100">
                  {detailEntry.mechanism} · {detailEntry.payment_method || '-'}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500 dark:text-slate-400">Penerimaan / Pengeluaran:</span>
                <span className="font-mono font-bold tabular-nums text-slate-900 dark:text-white">
                  +{formatRupiah(detailEntry.receipt_amount)} / -
                  {formatRupiah(detailEntry.expense_amount)}
                </span>
              </div>
              <div className="rounded-lg bg-slate-50 dark:bg-[#171A30] p-3 text-slate-700 dark:text-slate-200">
                <div className="font-semibold text-slate-900 dark:text-white">Uraian Jurnal:</div>
                <p className="mt-1">{detailEntry.description}</p>
                {detailEntry.correction_reason && (
                  <p className="mt-1.5 font-medium text-red-700 dark:text-rose-300">
                    Catatan Koreksi: {detailEntry.correction_reason}
                  </p>
                )}
              </div>

              {detailSourceTx && (
                <div className="rounded-lg border border-slate-200 dark:border-[#2B3052] p-3 space-y-1">
                  <div className="font-semibold text-slate-900 dark:text-white">
                    Detail Transaksi Belanja Sumber ({detailSourceTx.tx_number})
                  </div>
                  <div className="text-slate-600 dark:text-slate-300">Penerima: {detailSourceTx.recipient_name}</div>
                  <div className="text-slate-600 dark:text-slate-300">
                    Bruto {formatRupiah(detailSourceTx.gross_amount)} · Pajak{' '}
                    {formatRupiah(detailSourceTx.tax_amount)} · Netto{' '}
                    {formatRupiah(detailSourceTx.net_amount)}
                  </div>
                </div>
              )}
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => exportReportToExcel(buildReportPayload(), `BKU_${detailEntry.entry_code}`)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#242847]"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Unduh BKU</span>
              </button>
              <button
                type="button"
                onClick={() => setDetailEntry(null)}
                className="rounded-lg bg-[#0F2544] dark:bg-[#7C3AED] px-4 py-1.5 text-xs font-medium text-white hover:bg-[#16335B] dark:hover:bg-[#6D28D9]"
              >
                Tutup
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
