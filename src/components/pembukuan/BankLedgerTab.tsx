import { useMemo, useState } from 'react';
import { ArrowLeftRight, FileSpreadsheet, Plus, Printer, X } from 'lucide-react';
import {
  INDONESIAN_MONTHS,
  computeBookkeepingBalances,
  computeLedgerWithFilters,
  formatPeriodLabel,
} from '../../lib/bookkeepingEngine.ts';
import { exportReportToExcel, printReportToPdf } from '../../lib/bookkeepingExport.ts';
import { formatRupiah } from '../../lib/format.ts';
import { createBankAccount, recordAndPostCashShift } from '../../services/bookkeepingService.ts';
import type {
  BankAccount,
  BookkeepingEntry,
  CashAccount,
  FiscalYear,
  FundingSource,
  Profile,
} from '../../types/smartbpp.ts';

interface BankLedgerTabProps {
  profile: Profile;
  previewMode: boolean;
  fiscalYears: FiscalYear[];
  selectedFiscalYearId: string;
  fundingSources: FundingSource[];
  bankAccounts: BankAccount[];
  cashAccounts: CashAccount[];
  entries: BookkeepingEntry[];
  onDataChanged: () => Promise<void>;
}

export function BankLedgerTab({
  profile,
  previewMode,
  fiscalYears,
  selectedFiscalYearId,
  fundingSources,
  bankAccounts,
  cashAccounts,
  entries,
  onDataChanged,
}: BankLedgerTabProps) {
  const [month, setMonth] = useState<number | 'all'>('all');
  const [bankAccountId, setBankAccountId] = useState<string>('all');
  const [search, setSearch] = useState('');
  const [showAddBank, setShowAddBank] = useState(false);
  const [showShiftModal, setShowShiftModal] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [newBankForm, setNewBankForm] = useState({
    account_code: '',
    bank_name: '',
    account_number: '',
    account_holder: profile.bidang,
    funding_source_id: '',
    opening_balance: 0,
    is_default: false,
    notes: '',
  });

  const [shiftForm, setShiftForm] = useState({
    transferDate: new Date().toISOString().slice(0, 10),
    direction: 'BANK_TO_CASH' as 'BANK_TO_CASH' | 'CASH_TO_BANK',
    bankAccountId: bankAccounts[0]?.id ?? '',
    cashAccountId: cashAccounts[0]?.id ?? '',
    fundingSourceId: '',
    amount: 0,
    proofNumber: '',
    description: '',
  });

  const activeYear =
    fiscalYears.find((f) => f.id === selectedFiscalYearId)?.year ?? new Date().getFullYear();

  const openingBank = useMemo(
    () =>
      bankAccounts
        .filter(
          (b) =>
            b.is_active &&
            (bankAccountId === 'all' || b.id === bankAccountId) &&
            (!b.fiscal_year_id || b.fiscal_year_id === selectedFiscalYearId),
        )
        .reduce((s, b) => s + Number(b.opening_balance || 0), 0),
    [bankAccounts, bankAccountId, selectedFiscalYearId],
  );

  const ledger = useMemo(
    () =>
      computeLedgerWithFilters({
        allEntries: entries,
        bookType: 'BANK',
        fiscalYearId: selectedFiscalYearId,
        month,
        year: activeYear,
        bankAccountId,
        search,
        accountOpeningBalance: openingBank,
      }),
    [entries, selectedFiscalYearId, month, activeYear, bankAccountId, search, openingBank],
  );

  const currentBalances = useMemo(
    () =>
      computeBookkeepingBalances({
        entries,
        bankAccounts,
        cashAccounts,
        fiscalYearId: selectedFiscalYearId,
      }),
    [entries, bankAccounts, cashAccounts, selectedFiscalYearId],
  );

  const fsMap = useMemo(() => new Map(fundingSources.map((f) => [f.id, f])), [fundingSources]);

  const handleSaveBank = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErrorMsg(null);
    try {
      await createBankAccount(profile, previewMode, {
        fiscal_year_id: selectedFiscalYearId || null,
        funding_source_id: newBankForm.funding_source_id || null,
        account_code: newBankForm.account_code,
        bank_name: newBankForm.bank_name,
        account_number: newBankForm.account_number,
        account_holder: newBankForm.account_holder,
        opening_balance: Number(newBankForm.opening_balance || 0),
        is_default: newBankForm.is_default,
        notes: newBankForm.notes,
      });
      await onDataChanged();
      setShowAddBank(false);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menambah rekening bank.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveShift = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErrorMsg(null);
    try {
      await recordAndPostCashShift(profile, previewMode, {
        fiscalYearId: selectedFiscalYearId,
        transferDate: shiftForm.transferDate,
        direction: shiftForm.direction,
        bankAccountId: shiftForm.bankAccountId || bankAccounts[0]?.id || '',
        cashAccountId: shiftForm.cashAccountId || cashAccounts[0]?.id || '',
        fundingSourceId: shiftForm.fundingSourceId || null,
        amount: Number(shiftForm.amount),
        proofNumber: shiftForm.proofNumber,
        description: shiftForm.description,
      });
      await onDataChanged();
      setShowShiftModal(false);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal mencatat pergeseran uang.');
    } finally {
      setBusy(false);
    }
  };

  const periodLabel =
    month === 'all' ? `Tahun Anggaran ${activeYear}` : formatPeriodLabel(activeYear, month);

  const buildPayload = () => ({
    title: 'BUKU PEMBANTU BANK BENDAHARA PENGELUARAN PEMBANTU',
    subtitle: `Tahun Anggaran ${activeYear} · Eksklusif Rekening Bank BPP (Tanpa LS)`,
    periodLabel,
    unitName: profile.bidang,
    printedBy: `${profile.full_name} (${profile.nip || 'BPP'})`,
    columns: [
      { key: 'tanggal', label: 'Tanggal', align: 'left' as const },
      { key: 'bukti', label: 'No. Bukti', align: 'left' as const },
      { key: 'uraian', label: 'Uraian', align: 'left' as const },
      { key: 'sumber', label: 'Sumber Dana', align: 'left' as const },
      { key: 'penerimaan', label: 'Penerimaan Bank', align: 'right' as const, isCurrency: true },
      { key: 'pengeluaran', label: 'Pengeluaran Bank', align: 'right' as const, isCurrency: true },
      { key: 'saldo', label: 'Saldo Bank', align: 'right' as const, isCurrency: true },
    ],
    rows: ledger.rows.map((r) => ({
      tanggal: r.entry.entry_date,
      bukti: r.entry.proof_number || r.entry.entry_code,
      uraian: r.entry.description,
      sumber: r.entry.funding_source_id ? (fsMap.get(r.entry.funding_source_id)?.code ?? '-') : '-',
      penerimaan: r.entry.receipt_amount,
      pengeluaran: r.entry.expense_amount,
      saldo: r.runningBalance,
    })),
    summaryItems: [
      { label: 'Saldo Awal Bank', value: ledger.openingBalance, isCurrency: true },
      { label: 'Total Penerimaan Bank', value: ledger.totalReceipt, isCurrency: true },
      { label: 'Total Pengeluaran Bank', value: ledger.totalExpense, isCurrency: true },
      { label: 'Saldo Akhir Bank', value: ledger.closingBalance, isCurrency: true },
    ],
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] px-6 py-4">
        <div>
          <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">Buku Pembantu Bank</h2>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Mencatat penerimaan SP2D ke bank, pembayaran transfer belanja UP/GU/TU, setor pajak via bank, dan pergeseran Bank ↔ Kas Tunai (transaksi LS tidak dicatat di buku bank)
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setShiftForm((prev) => ({
                ...prev,
                bankAccountId: bankAccounts[0]?.id ?? prev.bankAccountId,
                cashAccountId: cashAccounts[0]?.id ?? prev.cashAccountId,
              }));
              setErrorMsg(null);
              setShowShiftModal(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#0284C7] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#0369A1]"
          >
            <ArrowLeftRight className="h-3.5 w-3.5" />
            <span>Pergeseran Bank ↔ Kas</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setErrorMsg(null);
              setShowAddBank(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#242847]"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Tambah Rekening Bank</span>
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
            onClick={() => exportReportToExcel(buildPayload(), `Buku_Pembantu_Bank_${activeYear}`)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F2544] dark:bg-[#7C3AED] px-3 py-2 text-xs font-medium text-white hover:bg-[#16335B] dark:hover:bg-[#6D28D9]"
          >
            <FileSpreadsheet className="h-3.5 w-3.5" />
            <span>Excel</span>
          </button>
        </div>
      </div>

      {/* Filter & Saldo Bank */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] p-4 sm:grid-cols-3 lg:col-span-8">
          <label className="text-xs text-slate-600 dark:text-slate-300">
            <span className="mb-1 block font-medium">Rekening Bank BPP</span>
            <select
              value={bankAccountId}
              onChange={(e) => setBankAccountId(e.target.value)}
              className="w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-2.5 py-1.5 text-xs text-slate-900 dark:text-white"
            >
              <option value="all">Semua Rekening Bank ({bankAccounts.length})</option>
              {bankAccounts.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.bank_name} · {b.account_number}
                </option>
              ))}
            </select>
          </label>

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
              placeholder="No. bukti / uraian..."
              className="w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-2.5 py-1.5 text-xs text-slate-900 dark:text-white"
            />
          </label>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] px-5 py-4 lg:col-span-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">Saldo Akhir Buku Bank ({periodLabel})</div>
          <div className="mt-1.5 font-mono text-2xl font-bold text-[#0284C7] dark:text-sky-400 tabular-nums">
            {formatRupiah(ledger.closingBalance)}
          </div>
          <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
            Masuk {formatRupiah(ledger.totalReceipt)} · Keluar {formatRupiah(ledger.totalExpense)}
          </div>
        </div>
      </div>

      {/* Tabel Buku Bank */}
      <section className="overflow-hidden rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B]">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-[#2B3052] bg-slate-50 dark:bg-[#171A30] font-semibold text-slate-700 dark:text-slate-200">
                <th className="px-4 py-3 whitespace-nowrap">Tanggal</th>
                <th className="px-4 py-3 whitespace-nowrap">No. Bukti</th>
                <th className="px-4 py-3">Uraian</th>
                <th className="px-4 py-3 whitespace-nowrap">Sumber Dana</th>
                <th className="px-4 py-3 text-right whitespace-nowrap">Penerimaan Bank</th>
                <th className="px-4 py-3 text-right whitespace-nowrap">Pengeluaran Bank</th>
                <th className="px-4 py-3 text-right whitespace-nowrap">Saldo Bank</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-[#272D4F]">
              <tr className="bg-slate-50/60 dark:bg-[#171A30]/80 font-medium text-slate-700 dark:text-slate-200">
                <td className="px-4 py-2.5 font-mono">-</td>
                <td className="px-4 py-2.5 font-mono">SALDO-AWAL</td>
                <td className="px-4 py-2.5">Saldo Awal Rekening Bank ({periodLabel})</td>
                <td className="px-4 py-2.5">-</td>
                <td className="px-4 py-2.5 text-right">-</td>
                <td className="px-4 py-2.5 text-right">-</td>
                <td className="px-4 py-2.5 text-right font-mono font-bold text-[#0284C7] dark:text-sky-400 tabular-nums">
                  {formatRupiah(ledger.openingBalance)}
                </td>
              </tr>

              {ledger.rows.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-6 py-10 text-center text-slate-500 dark:text-slate-400">
                    Belum ada mutasi Buku Pembantu Bank pada filter ini.
                  </td>
                </tr>
              ) : (
                ledger.rows.map(({ entry, runningBalance }) => (
                  <tr key={entry.id} className="hover:bg-slate-50/80 dark:hover:bg-[#242847]/80">
                    <td className="px-4 py-3 font-mono text-slate-700 dark:text-slate-200 tabular-nums whitespace-nowrap">
                      {entry.entry_date}
                    </td>
                    <td className="px-4 py-3 font-mono font-medium text-[#0F2544] dark:text-violet-300 whitespace-nowrap">
                      {entry.proof_number || entry.entry_code}
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-medium text-slate-900 dark:text-white">{entry.description}</div>
                      <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                        {entry.transaction_kind} · {entry.entry_code}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-slate-700 dark:text-slate-200 whitespace-nowrap">
                      {entry.funding_source_id
                        ? (fsMap.get(entry.funding_source_id)?.code ?? '-')
                        : '-'}
                    </td>
                    <td className="px-4 py-3 text-right font-mono font-medium text-[#0D9488] dark:text-teal-400 tabular-nums whitespace-nowrap">
                      {entry.receipt_amount > 0 ? formatRupiah(entry.receipt_amount) : '-'}
                    </td>
                    <td className="px-4 py-3 text-right font-mono font-medium text-slate-900 dark:text-white tabular-nums whitespace-nowrap">
                      {entry.expense_amount > 0 ? formatRupiah(entry.expense_amount) : '-'}
                    </td>
                    <td className="px-4 py-3 text-right font-mono font-bold text-[#0284C7] dark:text-sky-400 tabular-nums whitespace-nowrap">
                      {formatRupiah(runningBalance)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Modal Pergeseran Bank <-> Kas Tunai */}
      {showShiftModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <form
            onSubmit={(e) => void handleSaveShift(e)}
            className="w-full max-w-lg rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] p-6 shadow-xl space-y-4"
          >
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-[#272D4F] pb-3">
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                Catat Pergeseran Uang (Bank ↔ Kas Tunai)
              </h3>
              <button
                type="button"
                onClick={() => setShowShiftModal(false)}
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

            <div className="rounded-lg bg-slate-50 dark:bg-[#171A30] p-3 text-xs text-slate-700 dark:text-slate-200">
              Saldo Saat Ini: Bank{' '}
              <strong className="font-mono">{formatRupiah(currentBalances.bankBalance)}</strong> · Kas
              Tunai <strong className="font-mono">{formatRupiah(currentBalances.cashBalance)}</strong>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="text-xs text-slate-700 dark:text-slate-200">
                <span className="mb-1 block font-medium">Arah Pergeseran</span>
                <select
                  value={shiftForm.direction}
                  onChange={(e) =>
                    setShiftForm((p) => ({
                      ...p,
                      direction: e.target.value as 'BANK_TO_CASH' | 'CASH_TO_BANK',
                    }))
                  }
                  className="w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 text-xs"
                >
                  <option value="BANK_TO_CASH">Bank → Kas Tunai (Tarik Tunai)</option>
                  <option value="CASH_TO_BANK">Kas Tunai → Bank (Setor Tunai)</option>
                </select>
              </label>

              <label className="text-xs text-slate-700 dark:text-slate-200">
                <span className="mb-1 block font-medium">Tanggal Pergeseran</span>
                <input
                  type="date"
                  required
                  value={shiftForm.transferDate}
                  onChange={(e) => setShiftForm((p) => ({ ...p, transferDate: e.target.value }))}
                  className="w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 text-xs"
                />
              </label>

              <label className="text-xs text-slate-700 dark:text-slate-200">
                <span className="mb-1 block font-medium">Rekening Bank</span>
                <select
                  required
                  value={shiftForm.bankAccountId}
                  onChange={(e) => setShiftForm((p) => ({ ...p, bankAccountId: e.target.value }))}
                  className="w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 text-xs"
                >
                  {bankAccounts.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.bank_name} ({b.account_number})
                    </option>
                  ))}
                </select>
              </label>

              <label className="text-xs text-slate-700 dark:text-slate-200">
                <span className="mb-1 block font-medium">Akun Kas Tunai</span>
                <select
                  required
                  value={shiftForm.cashAccountId}
                  onChange={(e) => setShiftForm((p) => ({ ...p, cashAccountId: e.target.value }))}
                  className="w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 text-xs"
                >
                  {cashAccounts.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.code} · {c.name}
                    </option>
                  ))}
                </select>
              </label>

              <label className="text-xs text-slate-700 dark:text-slate-200">
                <span className="mb-1 block font-medium">Nominal (Rp)</span>
                <input
                  type="number"
                  min={1}
                  required
                  value={shiftForm.amount || ''}
                  onChange={(e) => setShiftForm((p) => ({ ...p, amount: Number(e.target.value) }))}
                  className="w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 font-mono text-xs"
                />
              </label>

              <label className="text-xs text-slate-700 dark:text-slate-200">
                <span className="mb-1 block font-medium">Nomor Cek / Slip</span>
                <input
                  type="text"
                  required
                  value={shiftForm.proofNumber}
                  onChange={(e) => setShiftForm((p) => ({ ...p, proofNumber: e.target.value }))}
                  placeholder="CEK-001 / SLIP-SETOR"
                  className="w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 text-xs"
                />
              </label>
            </div>

            <label className="block text-xs text-slate-700 dark:text-slate-200">
              <span className="mb-1 block font-medium">Uraian Pergeseran Uang</span>
              <input
                type="text"
                required
                value={shiftForm.description}
                onChange={(e) => setShiftForm((p) => ({ ...p, description: e.target.value }))}
                placeholder="Penarikan tunai untuk operasional kas BPP"
                className="w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 text-xs"
              />
            </label>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowShiftModal(false)}
                className="rounded-lg border border-slate-200 dark:border-[#2B3052] px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-200"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={busy}
                className="rounded-lg bg-[#0284C7] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0369A1] disabled:opacity-60"
              >
                {busy ? 'Menyimpan...' : 'Simpan & Bukukan'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal Tambah Rekening Bank */}
      {showAddBank && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <form
            onSubmit={(e) => void handleSaveBank(e)}
            className="w-full max-w-lg rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] p-6 shadow-xl space-y-4"
          >
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-[#272D4F] pb-3">
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                Tambah Master Rekening Bank BPP
              </h3>
              <button
                type="button"
                onClick={() => setShowAddBank(false)}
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
                <span className="mb-1 block font-medium">Kode Rekening Internal</span>
                <input
                  type="text"
                  required
                  value={newBankForm.account_code}
                  onChange={(e) => setNewBankForm((p) => ({ ...p, account_code: e.target.value }))}
                  placeholder="BANK-BPP-02"
                  className="w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 text-xs"
                />
              </label>

              <label className="text-xs text-slate-700 dark:text-slate-200">
                <span className="mb-1 block font-medium">Nama Bank</span>
                <input
                  type="text"
                  required
                  value={newBankForm.bank_name}
                  onChange={(e) => setNewBankForm((p) => ({ ...p, bank_name: e.target.value }))}
                  placeholder="Bank Pembangunan Daerah"
                  className="w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 text-xs"
                />
              </label>

              <label className="text-xs text-slate-700 dark:text-slate-200">
                <span className="mb-1 block font-medium">Nomor Rekening</span>
                <input
                  type="text"
                  required
                  value={newBankForm.account_number}
                  onChange={(e) =>
                    setNewBankForm((p) => ({ ...p, account_number: e.target.value }))
                  }
                  placeholder="001-01-009988-1"
                  className="w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 font-mono text-xs"
                />
              </label>

              <label className="text-xs text-slate-700 dark:text-slate-200">
                <span className="mb-1 block font-medium">Atas Nama Pemegang</span>
                <input
                  type="text"
                  required
                  value={newBankForm.account_holder}
                  onChange={(e) =>
                    setNewBankForm((p) => ({ ...p, account_holder: e.target.value }))
                  }
                  className="w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 text-xs"
                />
              </label>

              <label className="text-xs text-slate-700 dark:text-slate-200">
                <span className="mb-1 block font-medium">Saldo Awal (Rp)</span>
                <input
                  type="number"
                  min={0}
                  value={newBankForm.opening_balance}
                  onChange={(e) =>
                    setNewBankForm((p) => ({ ...p, opening_balance: Number(e.target.value) }))
                  }
                  className="w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 font-mono text-xs"
                />
              </label>

              <label className="text-xs text-slate-700 dark:text-slate-200">
                <span className="mb-1 block font-medium">Sumber Dana Terkait (Opsional)</span>
                <select
                  value={newBankForm.funding_source_id}
                  onChange={(e) =>
                    setNewBankForm((p) => ({ ...p, funding_source_id: e.target.value }))
                  }
                  className="w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 text-xs"
                >
                  <option value="">Umum / Lintas Sumber Dana</option>
                  {fundingSources.map((fs) => (
                    <option key={fs.id} value={fs.id}>
                      {fs.code} · {fs.name}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-200">
              <input
                type="checkbox"
                checked={newBankForm.is_default}
                onChange={(e) => setNewBankForm((p) => ({ ...p, is_default: e.target.checked }))}
              />
              <span>Jadikan rekening bank utama (default)</span>
            </label>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowAddBank(false)}
                className="rounded-lg border border-slate-200 dark:border-[#2B3052] px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-200"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={busy}
                className="rounded-lg bg-[#0F2544] dark:bg-[#7C3AED] px-4 py-2 text-xs font-semibold text-white hover:bg-[#16335B] dark:hover:bg-[#6D28D9] disabled:opacity-60"
              >
                {busy ? 'Menyimpan...' : 'Simpan Rekening'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
