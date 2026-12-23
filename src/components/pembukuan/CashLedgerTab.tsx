import { useMemo, useState } from 'react';
import { ArrowLeftRight, FileSpreadsheet, Plus, Printer, X } from 'lucide-react';
import {
  INDONESIAN_MONTHS,
  computeLedgerWithFilters,
  formatPeriodLabel,
} from '../../lib/bookkeepingEngine.ts';
import { exportReportToExcel, printReportToPdf } from '../../lib/bookkeepingExport.ts';
import { formatRupiah } from '../../lib/format.ts';
import { createCashAccount, recordAndPostCashShift } from '../../services/bookkeepingService.ts';
import type {
  BankAccount,
  BookkeepingEntry,
  CashAccount,
  CashExamination,
  FiscalYear,
  Profile,
} from '../../types/smartbpp.ts';

interface CashLedgerTabProps {
  profile: Profile;
  previewMode: boolean;
  fiscalYears: FiscalYear[];
  selectedFiscalYearId: string;
  bankAccounts: BankAccount[];
  cashAccounts: CashAccount[];
  cashExaminations: CashExamination[];
  entries: BookkeepingEntry[];
  onDataChanged: () => Promise<void>;
  onOpenClosingExam: () => void;
}

export function CashLedgerTab({
  profile,
  previewMode,
  fiscalYears,
  selectedFiscalYearId,
  bankAccounts,
  cashAccounts,
  cashExaminations,
  entries,
  onDataChanged,
  onOpenClosingExam,
}: CashLedgerTabProps) {
  const [month, setMonth] = useState<number | 'all'>('all');
  const [cashAccountId, setCashAccountId] = useState<string>('all');
  const [search, setSearch] = useState('');
  const [showAddCash, setShowAddCash] = useState(false);
  const [showShiftModal, setShowShiftModal] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [newCashForm, setNewCashForm] = useState({
    code: '',
    name: '',
    opening_balance: 0,
    is_default: false,
    notes: '',
  });

  const [shiftForm, setShiftForm] = useState({
    transferDate: new Date().toISOString().slice(0, 10),
    direction: 'BANK_TO_CASH' as 'BANK_TO_CASH' | 'CASH_TO_BANK',
    bankAccountId: bankAccounts[0]?.id ?? '',
    cashAccountId: cashAccounts[0]?.id ?? '',
    amount: 0,
    proofNumber: '',
    description: '',
  });

  const activeYear =
    fiscalYears.find((f) => f.id === selectedFiscalYearId)?.year ?? new Date().getFullYear();

  const openingCash = useMemo(
    () =>
      cashAccounts
        .filter(
          (c) =>
            c.is_active &&
            (cashAccountId === 'all' || c.id === cashAccountId) &&
            (!c.fiscal_year_id || c.fiscal_year_id === selectedFiscalYearId),
        )
        .reduce((s, c) => s + Number(c.opening_balance || 0), 0),
    [cashAccounts, cashAccountId, selectedFiscalYearId],
  );

  const ledger = useMemo(
    () =>
      computeLedgerWithFilters({
        allEntries: entries,
        bookType: 'KAS_TUNAI',
        fiscalYearId: selectedFiscalYearId,
        month,
        year: activeYear,
        cashAccountId,
        search,
        accountOpeningBalance: openingCash,
      }),
    [entries, selectedFiscalYearId, month, activeYear, cashAccountId, search, openingCash],
  );

  const latestExam = useMemo(
    () =>
      cashExaminations.find((ce) => ce.fiscal_year_id === selectedFiscalYearId) ?? null,
    [cashExaminations, selectedFiscalYearId],
  );

  const handleSaveCashAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErrorMsg(null);
    try {
      await createCashAccount(profile, previewMode, {
        fiscal_year_id: selectedFiscalYearId || null,
        code: newCashForm.code,
        name: newCashForm.name,
        opening_balance: Number(newCashForm.opening_balance || 0),
        is_default: newCashForm.is_default,
        notes: newCashForm.notes,
      });
      await onDataChanged();
      setShowAddCash(false);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menambah akun kas tunai.');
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
        amount: Number(shiftForm.amount),
        proofNumber: shiftForm.proofNumber,
        description: shiftForm.description,
      });
      await onDataChanged();
      setShowShiftModal(false);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal mencatat pergeseran kas.');
    } finally {
      setBusy(false);
    }
  };

  const periodLabel =
    month === 'all' ? `Tahun Anggaran ${activeYear}` : formatPeriodLabel(activeYear, month);

  const buildPayload = () => ({
    title: 'BUKU PEMBANTU KAS TUNAI BENDAHARA PENGELUARAN PEMBANTU',
    subtitle: `Tahun Anggaran ${activeYear} · Pengelolaan Brankas Kas Tunai BPP`,
    periodLabel,
    unitName: profile.bidang,
    printedBy: `${profile.full_name} (${profile.nip || 'BPP'})`,
    columns: [
      { key: 'tanggal', label: 'Tanggal', align: 'left' as const },
      { key: 'bukti', label: 'No. Bukti', align: 'left' as const },
      { key: 'uraian', label: 'Uraian', align: 'left' as const },
      { key: 'penerimaan', label: 'Penerimaan Tunai', align: 'right' as const, isCurrency: true },
      { key: 'pengeluaran', label: 'Pengeluaran Tunai', align: 'right' as const, isCurrency: true },
      { key: 'saldo', label: 'Saldo Kas Tunai', align: 'right' as const, isCurrency: true },
    ],
    rows: ledger.rows.map((r) => ({
      tanggal: r.entry.entry_date,
      bukti: r.entry.proof_number || r.entry.entry_code,
      uraian: r.entry.description,
      penerimaan: r.entry.receipt_amount,
      pengeluaran: r.entry.expense_amount,
      saldo: r.runningBalance,
    })),
    summaryItems: [
      { label: 'Saldo Awal Kas Tunai', value: ledger.openingBalance, isCurrency: true },
      { label: 'Total Penerimaan Tunai', value: ledger.totalReceipt, isCurrency: true },
      { label: 'Total Pengeluaran Tunai', value: ledger.totalExpense, isCurrency: true },
      { label: 'Saldo Akhir Kas Tunai', value: ledger.closingBalance, isCurrency: true },
    ],
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] px-6 py-4">
        <div>
          <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
            Buku Pembantu Kas Tunai
          </h2>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Mencatat penarikan tunai dari bank, pengeluaran belanja tunai, panjar tunai, serta perbandingan saldo sistem terhadap pemeriksaan kas fisik
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setShiftForm((p) => ({
                ...p,
                bankAccountId: bankAccounts[0]?.id ?? p.bankAccountId,
                cashAccountId: cashAccounts[0]?.id ?? p.cashAccountId,
              }));
              setErrorMsg(null);
              setShowShiftModal(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#0D9488] px-3.5 py-2 text-xs font-medium text-white hover:bg-teal-700"
          >
            <ArrowLeftRight className="h-3.5 w-3.5" />
            <span>Tarik / Setor Kas</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setErrorMsg(null);
              setShowAddCash(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#242847]"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Tambah Akun Kas</span>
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
            onClick={() =>
              exportReportToExcel(buildPayload(), `Buku_Pembantu_Kas_Tunai_${activeYear}`)
            }
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F2544] dark:bg-[#7C3AED] px-3 py-2 text-xs font-medium text-white hover:bg-[#16335B] dark:hover:bg-[#6D28D9]"
          >
            <FileSpreadsheet className="h-3.5 w-3.5" />
            <span>Excel</span>
          </button>
        </div>
      </div>

      {/* Filter & Perbandingan Kas Fisik */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] p-4 sm:grid-cols-3 lg:col-span-7">
          <label className="text-xs text-slate-600 dark:text-slate-300">
            <span className="mb-1 block font-medium">Akun Kas Tunai</span>
            <select
              value={cashAccountId}
              onChange={(e) => setCashAccountId(e.target.value)}
              className="w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-2.5 py-1.5 text-xs text-slate-900 dark:text-white"
            >
              <option value="all">Semua Akun Kas ({cashAccounts.length})</option>
              {cashAccounts.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.code} · {c.name}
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
            <span className="mb-1 block font-medium">Cari Transaksi</span>
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="No. bukti / uraian..."
              className="w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-2.5 py-1.5 text-xs text-slate-900 dark:text-white"
            />
          </label>
        </div>

        <div className="flex items-center justify-between gap-4 rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] px-5 py-4 lg:col-span-5">
          <div>
            <div className="text-xs text-slate-500 dark:text-slate-400">Saldo Kas Tunai Sistem</div>
            <div className="mt-1 font-mono text-xl font-bold text-[#0D9488] dark:text-teal-400 tabular-nums">
              {formatRupiah(ledger.closingBalance)}
            </div>
            <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
              {latestExam
                ? `Kas Fisik (${latestExam.examination_date}): ${formatRupiah(latestExam.physical_cash_total)} · Selisih ${formatRupiah(latestExam.cash_difference)}`
                : 'Belum ada Berita Acara Pemeriksaan Kas pada periode ini'}
            </div>
          </div>
          <button
            type="button"
            onClick={onOpenClosingExam}
            className="rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#242847] shrink-0"
          >
            Hitung Kas Fisik
          </button>
        </div>
      </div>

      {/* Tabel Kas Tunai */}
      <section className="overflow-hidden rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B]">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-[#2B3052] bg-slate-50 dark:bg-[#171A30] font-semibold text-slate-700 dark:text-slate-200">
                <th className="px-4 py-3 whitespace-nowrap">Tanggal</th>
                <th className="px-4 py-3 whitespace-nowrap">No. Bukti</th>
                <th className="px-4 py-3">Uraian</th>
                <th className="px-4 py-3 text-right whitespace-nowrap">Penerimaan Tunai</th>
                <th className="px-4 py-3 text-right whitespace-nowrap">Pengeluaran Tunai</th>
                <th className="px-4 py-3 text-right whitespace-nowrap">Saldo Kas Tunai</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-[#272D4F]">
              <tr className="bg-slate-50/60 dark:bg-[#171A30]/80 font-medium text-slate-700 dark:text-slate-200">
                <td className="px-4 py-2.5 font-mono">-</td>
                <td className="px-4 py-2.5 font-mono">SALDO-AWAL</td>
                <td className="px-4 py-2.5">Saldo Awal Kas Tunai ({periodLabel})</td>
                <td className="px-4 py-2.5 text-right">-</td>
                <td className="px-4 py-2.5 text-right">-</td>
                <td className="px-4 py-2.5 text-right font-mono font-bold text-[#0D9488] dark:text-teal-400 tabular-nums">
                  {formatRupiah(ledger.openingBalance)}
                </td>
              </tr>
              {ledger.rows.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-6 py-10 text-center text-slate-500 dark:text-slate-400">
                    Belum ada mutasi Buku Pembantu Kas Tunai pada filter ini.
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
                    <td className="px-4 py-3 text-right font-mono font-medium text-[#0D9488] dark:text-teal-400 tabular-nums whitespace-nowrap">
                      {entry.receipt_amount > 0 ? formatRupiah(entry.receipt_amount) : '-'}
                    </td>
                    <td className="px-4 py-3 text-right font-mono font-medium text-slate-900 dark:text-white tabular-nums whitespace-nowrap">
                      {entry.expense_amount > 0 ? formatRupiah(entry.expense_amount) : '-'}
                    </td>
                    <td className="px-4 py-3 text-right font-mono font-bold text-[#0D9488] dark:text-teal-400 tabular-nums whitespace-nowrap">
                      {formatRupiah(runningBalance)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Modal Pergeseran Cepat */}
      {showShiftModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <form
            onSubmit={(e) => void handleSaveShift(e)}
            className="w-full max-w-md rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] p-6 shadow-xl space-y-4"
          >
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-[#272D4F] pb-3">
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                Pergeseran Kas Tunai ↔ Bank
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
            <label className="block text-xs text-slate-700 dark:text-slate-200">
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
            <div className="grid grid-cols-2 gap-3">
              <label className="text-xs text-slate-700 dark:text-slate-200">
                <span className="mb-1 block font-medium">Tanggal</span>
                <input
                  type="date"
                  required
                  value={shiftForm.transferDate}
                  onChange={(e) => setShiftForm((p) => ({ ...p, transferDate: e.target.value }))}
                  className="w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 text-xs"
                />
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
            </div>
            <label className="block text-xs text-slate-700 dark:text-slate-200">
              <span className="mb-1 block font-medium">No. Bukti</span>
              <input
                type="text"
                required
                value={shiftForm.proofNumber}
                onChange={(e) => setShiftForm((p) => ({ ...p, proofNumber: e.target.value }))}
                className="w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 text-xs"
              />
            </label>
            <label className="block text-xs text-slate-700 dark:text-slate-200">
              <span className="mb-1 block font-medium">Uraian</span>
              <input
                type="text"
                required
                value={shiftForm.description}
                onChange={(e) => setShiftForm((p) => ({ ...p, description: e.target.value }))}
                className="w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 text-xs"
              />
            </label>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowShiftModal(false)}
                className="rounded-lg border border-slate-200 dark:border-[#2B3052] px-4 py-2 text-xs font-medium"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={busy}
                className="rounded-lg bg-[#0D9488] px-4 py-2 text-xs font-semibold text-white"
              >
                {busy ? 'Memproses...' : 'Simpan & Bukukan'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal Tambah Akun Kas Tunai */}
      {showAddCash && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <form
            onSubmit={(e) => void handleSaveCashAccount(e)}
            className="w-full max-w-md rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] p-6 shadow-xl space-y-4"
          >
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-[#272D4F] pb-3">
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                Tambah Akun Kas Tunai BPP
              </h3>
              <button
                type="button"
                onClick={() => setShowAddCash(false)}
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
            <label className="block text-xs text-slate-700 dark:text-slate-200">
              <span className="mb-1 block font-medium">Kode Akun Kas</span>
              <input
                type="text"
                required
                value={newCashForm.code}
                onChange={(e) => setNewCashForm((p) => ({ ...p, code: e.target.value }))}
                placeholder="KAS-BPP-02"
                className="w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 text-xs"
              />
            </label>
            <label className="block text-xs text-slate-700 dark:text-slate-200">
              <span className="mb-1 block font-medium">Nama Akun Kas</span>
              <input
                type="text"
                required
                value={newCashForm.name}
                onChange={(e) => setNewCashForm((p) => ({ ...p, name: e.target.value }))}
                placeholder="Kas Kecil Operasional Bidang"
                className="w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 text-xs"
              />
            </label>
            <label className="block text-xs text-slate-700 dark:text-slate-200">
              <span className="mb-1 block font-medium">Saldo Awal (Rp)</span>
              <input
                type="number"
                min={0}
                value={newCashForm.opening_balance}
                onChange={(e) =>
                  setNewCashForm((p) => ({ ...p, opening_balance: Number(e.target.value) }))
                }
                className="w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 font-mono text-xs"
              />
            </label>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowAddCash(false)}
                className="rounded-lg border border-slate-200 dark:border-[#2B3052] px-4 py-2 text-xs font-medium"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={busy}
                className="rounded-lg bg-[#0F2544] dark:bg-[#7C3AED] px-4 py-2 text-xs font-semibold text-white"
              >
                {busy ? 'Menyimpan...' : 'Simpan Akun Kas'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
