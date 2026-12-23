import { useMemo, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FileCheck,
  Pencil,
  Plus,
  Search,
  ShieldCheck,
  X,
} from 'lucide-react';
import { computeTransactionBudgetReference } from '../lib/budgetCalculations.ts';
import { formatDateID, formatRupiah } from '../lib/format.ts';
import { calculateTaxFromMasterRate } from '../services/phase4MasterService.ts';
import {
  createTransaction,
  updateTransactionContent,
  updateTransactionStatusByBpp,
} from '../services/transactionService.ts';
import type {
  ActivityItem,
  BudgetAccount,
  BudgetDetail,
  ExpenseCategoryItem,
  ExpenseProposal,
  ExpenseType,
  FiscalYear,
  FundingSource,
  PaymentMechanism,
  PaymentMethod,
  Profile,
  ProgramItem,
  SubActivityItem,
  TaxRateItem,
  TransactionRecord,
  TransactionStatus,
} from '../types/smartbpp.ts';
import { Pagination } from './Pagination.tsx';

interface TransactionsViewProps {
  profile: Profile;
  mode: 'all' | 'pptk';
  activeFiscalYear: FiscalYear | null;
  fiscalYears: FiscalYear[];
  programs: ProgramItem[];
  activities: ActivityItem[];
  subActivities: SubActivityItem[];
  budgetAccounts: BudgetAccount[];
  budgetDetails: BudgetDetail[];
  fundingSources: FundingSource[];
  profiles: Profile[];
  transactions: TransactionRecord[];
  expenseProposals: ExpenseProposal[];
  expenseCategories: ExpenseCategoryItem[];
  taxRates: TaxRateItem[];
  onDataChanged: () => Promise<void>;
}

const PAGE_SIZE = 8;

const FALLBACK_CATEGORIES = [
  'Perjalanan Dinas',
  'ATK dan Bahan Habis Pakai',
  'Makan/Minum Rapat',
  'Honorarium',
  'Kegiatan/Program',
  'Jasa dan Lainnya',
  'Belanja Modal',
];

export function TransactionsView({
  profile,
  mode,
  activeFiscalYear,
  fiscalYears,
  programs,
  activities,
  subActivities,
  budgetAccounts,
  budgetDetails,
  fundingSources,
  profiles,
  transactions,
  expenseProposals,
  expenseCategories,
  taxRates,
  onDataChanged,
}: TransactionsViewProps) {
  const isBpp = profile.role === 'BPP';

  const [search, setSearch] = useState('');
  const [filterMech, setFilterMech] = useState<'all' | PaymentMechanism>('all');
  const [filterStatus, setFilterStatus] = useState<'all' | TransactionStatus>('all');
  const [page, setPage] = useState(1);

  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null,
  );
  const [submitting, setSubmitting] = useState(false);

  // Modal Form Transaksi
  const [formOpen, setFormOpen] = useState(false);
  const [editingTx, setEditingTx] = useState<TransactionRecord | null>(null);
  const [selectedProposalId, setSelectedProposalId] = useState('');
  const [txFiscalYearId, setTxFiscalYearId] = useState('');
  const [txFundingSourceId, setTxFundingSourceId] = useState('');
  const [txSubId, setTxSubId] = useState('');
  const [txAccId, setTxAccId] = useState('');
  const [txDetailId, setTxDetailId] = useState('');
  const [txDate, setTxDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [txType, setTxType] = useState<ExpenseType>('ATK dan Bahan Habis Pakai');
  const [txMech, setTxMech] = useState<PaymentMechanism>('UP/GU');
  const [txMethod, setTxMethod] = useState<PaymentMethod>('Transfer Bank');
  const [txDesc, setTxDesc] = useState('');
  const [txRecipient, setTxRecipient] = useState('');
  const [txRecipientIdentity, setTxRecipientIdentity] = useState('');
  const [txVendor, setTxVendor] = useState('');
  const [txInvoiceNo, setTxInvoiceNo] = useState('');
  const [txTransferRef, setTxTransferRef] = useState('');
  const [txDestAccount, setTxDestAccount] = useState('');
  const [txGross, setTxGross] = useState('');
  const [txTaxRateId, setTxTaxRateId] = useState('');
  const [txTaxType, setTxTaxType] = useState('Bebas Pajak');
  const [txTaxBase, setTxTaxBase] = useState('0');
  const [txTaxRatePercent, setTxTaxRatePercent] = useState('0');
  const [txTax, setTxTax] = useState('0');
  const [txNotes, setTxNotes] = useState('');
  const [txSubmitStatus, setTxSubmitStatus] = useState<'DRAFT' | 'DIAJUKAN'>('DIAJUKAN');

  // Modal Verifikasi BPP
  const [verifyTarget, setVerifyTarget] = useState<TransactionRecord | null>(null);
  const [verifyStatus, setVerifyStatus] = useState<TransactionStatus>('TERVERIFIKASI');
  const [verifyNote, setVerifyNote] = useState('');

  const subMap = useMemo(() => new Map(subActivities.map((s) => [s.id, s])), [subActivities]);
  const actMap = useMemo(() => new Map(activities.map((a) => [a.id, a])), [activities]);
  const progMap = useMemo(() => new Map(programs.map((p) => [p.id, p])), [programs]);
  const accMap = useMemo(() => new Map(budgetAccounts.map((a) => [a.id, a])), [budgetAccounts]);
  const fsMap = useMemo(() => new Map(fundingSources.map((fs) => [fs.id, fs])), [fundingSources]);
  const profileMap = useMemo(() => new Map(profiles.map((p) => [p.id, p])), [profiles]);
  const proposalMap = useMemo(
    () => new Map(expenseProposals.map((p) => [p.id, p])),
    [expenseProposals],
  );

  const activeCategoryNames = useMemo(() => {
    const active = expenseCategories.filter((c) => c.is_active).map((c) => c.name);
    return active.length > 0 ? active : FALLBACK_CATEGORIES;
  }, [expenseCategories]);

  const activeTaxRates = useMemo(() => taxRates.filter((t) => t.is_active), [taxRates]);

  // Pengajuan yang sudah DISETUJUI dan belum menjadi transaksi aktif
  const availableApprovedProposals = useMemo(() => {
    const usedIds = new Set(
      transactions
        .filter((t) => t.proposal_id && t.status !== 'DIBATALKAN')
        .map((t) => t.proposal_id as string),
    );
    return expenseProposals.filter(
      (p) =>
        p.status === 'DISETUJUI' &&
        !usedIds.has(p.id) &&
        (isBpp || p.pptk_id === profile.id || subMap.has(p.sub_activity_id)),
    );
  }, [expenseProposals, transactions, isBpp, profile.id, subMap]);

  const matchingDpaDetails = useMemo(
    () =>
      budgetDetails.filter(
        (d) =>
          d.is_active &&
          (!txFiscalYearId || d.fiscal_year_id === txFiscalYearId) &&
          (!txSubId || d.sub_activity_id === txSubId) &&
          (!txAccId || d.account_id === txAccId) &&
          (!txFundingSourceId || d.funding_source_id === txFundingSourceId),
      ),
    [budgetDetails, txFiscalYearId, txSubId, txAccId, txFundingSourceId],
  );

  const budgetRef = useMemo(
    () =>
      computeTransactionBudgetReference({
        fiscalYearId: txFiscalYearId,
        fundingSourceId: txFundingSourceId,
        subActivity: subMap.get(txSubId),
        accountId: txAccId,
        budgetDetails,
        transactions,
        proposals: expenseProposals,
        excludeTransactionId: editingTx?.id ?? null,
        excludeProposalId: selectedProposalId || editingTx?.proposal_id || null,
      }),
    [
      txFiscalYearId,
      txFundingSourceId,
      txSubId,
      txAccId,
      subMap,
      budgetDetails,
      transactions,
      expenseProposals,
      editingTx,
      selectedProposalId,
    ],
  );

  const parsedGross = Number(txGross || 0);
  const exceedsRemaining =
    Number.isFinite(parsedGross) &&
    parsedGross > 0 &&
    parsedGross > budgetRef.effectiveRemainingPagu;
  const exceedsWithInProcess =
    Number.isFinite(parsedGross) &&
    parsedGross > 0 &&
    !exceedsRemaining &&
    parsedGross >
      budgetRef.effectiveRemainingPagu -
        (budgetRef.hasDetailLineMatch
          ? budgetRef.inProcessAccountTotal
          : budgetRef.inProcessSubTotal);

  const applyTaxRule = (grossValue: number, rateId: string, manualBase?: number) => {
    const rate = activeTaxRates.find((r) => r.id === rateId);
    if (!rate) {
      return;
    }
    const calc = calculateTaxFromMasterRate(grossValue, rate, manualBase);
    setTxTaxType(rate.tax_type);
    setTxTaxBase(String(calc.taxBase));
    setTxTaxRatePercent(String(calc.taxRate));
    setTxTax(String(calc.taxAmount));
  };

  const handleSelectProposal = (proposalId: string) => {
    setSelectedProposalId(proposalId);
    if (!proposalId) return;
    const prop = proposalMap.get(proposalId);
    if (!prop) return;
    setTxFiscalYearId(prop.fiscal_year_id);
    setTxFundingSourceId(prop.funding_source_id);
    setTxSubId(prop.sub_activity_id);
    setTxAccId(prop.account_id);
    setTxDetailId(prop.budget_detail_id ?? '');
    setTxMech(prop.proposed_mechanism);
    setTxMethod(prop.proposed_mechanism === 'LS' ? 'LS BUD' : 'Transfer Bank');
    setTxDesc(prop.title);
    setTxGross(String(prop.total_amount));
    if (txTaxRateId) {
      applyTaxRule(prop.total_amount, txTaxRateId);
    }
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return transactions.filter((t) => {
      if (mode === 'pptk' && !isBpp && t.pptk_id !== profile.id) return false;
      if (filterMech !== 'all' && t.mechanism !== filterMech) return false;
      if (filterStatus !== 'all' && t.status !== filterStatus) return false;
      if (!q) return true;
      return (
        t.tx_number.toLowerCase().includes(q) ||
        t.description.toLowerCase().includes(q) ||
        t.recipient_name.toLowerCase().includes(q) ||
        (t.vendor_name ?? '').toLowerCase().includes(q)
      );
    });
  }, [transactions, mode, isBpp, profile.id, filterMech, filterStatus, search]);

  const paginated = useMemo(
    () => filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE),
    [filtered, page],
  );

  const openCreateModal = (preselectedProposalId = '') => {
    const defaultSub = subActivities[0];
    const defaultTax = activeTaxRates.find((r) => r.code === 'NON_PAJAK') ?? activeTaxRates[0];
    setEditingTx(null);
    setSelectedProposalId('');
    setTxFiscalYearId(activeFiscalYear?.id ?? fiscalYears[0]?.id ?? '');
    setTxSubId(defaultSub?.id ?? '');
    setTxFundingSourceId(defaultSub?.funding_source_id ?? fundingSources[0]?.id ?? '');
    setTxAccId(budgetAccounts[0]?.id ?? '');
    setTxDetailId('');
    setTxDate(new Date().toISOString().slice(0, 10));
    setTxType(activeCategoryNames[0] ?? 'ATK dan Bahan Habis Pakai');
    setTxMech('UP/GU');
    setTxMethod('Transfer Bank');
    setTxDesc('');
    setTxRecipient('');
    setTxRecipientIdentity('');
    setTxVendor('');
    setTxInvoiceNo('');
    setTxTransferRef('');
    setTxDestAccount('');
    setTxGross('');
    setTxTaxRateId(defaultTax?.id ?? '');
    setTxTaxType(defaultTax?.tax_type ?? 'Bebas Pajak');
    setTxTaxBase('0');
    setTxTaxRatePercent(String(defaultTax?.rate_percent ?? 0));
    setTxTax('0');
    setTxNotes('');
    setTxSubmitStatus('DIAJUKAN');
    if (preselectedProposalId) {
      handleSelectProposal(preselectedProposalId);
    }
    setFormOpen(true);
  };

  const openEditModal = (t: TransactionRecord) => {
    setEditingTx(t);
    setSelectedProposalId(t.proposal_id ?? '');
    setTxFiscalYearId(t.fiscal_year_id);
    setTxSubId(t.sub_activity_id);
    setTxFundingSourceId(t.funding_source_id);
    setTxAccId(t.account_id);
    setTxDetailId(t.budget_detail_id ?? '');
    setTxDate(t.tx_date);
    setTxType(t.expense_type);
    setTxMech(t.mechanism);
    setTxMethod(t.payment_method);
    setTxDesc(t.description);
    setTxRecipient(t.recipient_name);
    setTxRecipientIdentity(t.recipient_identity ?? '');
    setTxVendor(t.vendor_name ?? '');
    setTxInvoiceNo(t.invoice_number ?? '');
    setTxTransferRef(t.transfer_reference ?? '');
    setTxDestAccount(t.destination_account ?? '');
    setTxGross(String(t.gross_amount));
    setTxTaxRateId('');
    setTxTaxType(t.tax_type ?? '');
    setTxTaxBase(String(t.tax_base ?? 0));
    setTxTaxRatePercent(String(t.tax_rate ?? 0));
    setTxTax(String(t.tax_amount));
    setTxNotes(t.notes ?? '');
    setTxSubmitStatus('DIAJUKAN');
    setFormOpen(true);
  };

  const handleSaveTransaction = async (e: FormEvent) => {
    e.preventDefault();
    setFeedback(null);

    const gross = Number(txGross);
    const tax = Number(txTax || 0);
    const taxBase = Number(txTaxBase || 0);
    const taxRate = Number(txTaxRatePercent || 0);

    if (!Number.isFinite(gross) || gross <= 0) {
      setFeedback({ type: 'error', text: 'Nilai bruto transaksi harus lebih dari 0.' });
      return;
    }
    if (!Number.isFinite(tax) || tax < 0 || tax > gross) {
      setFeedback({ type: 'error', text: 'Nilai pajak tidak boleh negatif atau melebihi bruto.' });
      return;
    }
    if (!txDesc.trim() || !txRecipient.trim()) {
      setFeedback({ type: 'error', text: 'Uraian belanja dan nama penerima wajib diisi.' });
      return;
    }

    const sub = subMap.get(txSubId);
    const fyId = txFiscalYearId || activeFiscalYear?.id || fiscalYears[0]?.id;
    const fsId = txFundingSourceId || sub?.funding_source_id || fundingSources[0]?.id;
    if (!sub || !txAccId || !fyId || !fsId) {
      setFeedback({
        type: 'error',
        text: 'Pastikan Tahun Anggaran, Sumber Dana, Subkegiatan, dan Rekening Belanja tersedia.',
      });
      return;
    }

    const act = actMap.get(sub.activity_id);
    const progId = act ? progMap.get(act.program_id)?.id ?? null : null;

    setSubmitting(true);
    try {
      if (editingTx) {
        await updateTransactionContent(profile, editingTx, {
          fiscal_year_id: fyId,
          program_id: progId,
          activity_id: sub.activity_id,
          sub_activity_id: sub.id,
          budget_detail_id: txDetailId || null,
          account_id: txAccId,
          funding_source_id: fsId,
          tx_date: txDate,
          expense_type: txType,
          mechanism: txMech,
          description: txDesc,
          recipient_name: txRecipient,
          recipient_identity: txRecipientIdentity,
          vendor_name: txVendor,
          invoice_number: txInvoiceNo,
          transfer_reference: txTransferRef,
          destination_account: txDestAccount,
          gross_amount: gross,
          tax_type: txTaxType,
          tax_base: taxBase,
          tax_rate: taxRate,
          tax_amount: tax,
          payment_method: txMethod,
          notes: txNotes,
          status: txSubmitStatus,
        });
        setFeedback({ type: 'success', text: `Transaksi ${editingTx.tx_number} diperbarui.` });
      } else {
        const chosenProposal = selectedProposalId ? proposalMap.get(selectedProposalId) : undefined;
        const created = await createTransaction(profile, {
          proposal_id: selectedProposalId || null,
          fiscal_year_id: fyId,
          program_id: progId,
          activity_id: sub.activity_id,
          sub_activity_id: sub.id,
          budget_detail_id: txDetailId || null,
          account_id: txAccId,
          funding_source_id: fsId,
          pptk_id: chosenProposal?.pptk_id ?? (isBpp ? sub.pptk_id || profile.id : profile.id),
          tx_date: txDate,
          expense_type: txType,
          mechanism: txMech,
          description: txDesc,
          recipient_name: txRecipient,
          recipient_identity: txRecipientIdentity,
          vendor_name: txVendor,
          invoice_number: txInvoiceNo,
          transfer_reference: txTransferRef,
          destination_account: txDestAccount,
          gross_amount: gross,
          tax_type: txTaxType,
          tax_base: taxBase,
          tax_rate: taxRate,
          tax_amount: tax,
          payment_method: txMethod,
          notes: txNotes,
          status: txSubmitStatus,
        });
        setFeedback({
          type: 'success',
          text: `Transaksi ${created.tx_number} berhasil disimpan.`,
        });
      }
      await onDataChanged();
      setFormOpen(false);
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal menyimpan transaksi.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleVerifySubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!verifyTarget) return;
    setFeedback(null);
    if ((verifyStatus === 'DIKEMBALIKAN' || verifyStatus === 'DIBATALKAN') && !verifyNote.trim()) {
      setFeedback({
        type: 'error',
        text: 'Catatan wajib diisi saat mengembalikan atau membatalkan transaksi.',
      });
      return;
    }

    setSubmitting(true);
    try {
      await updateTransactionStatusByBpp(profile, verifyTarget, verifyStatus, verifyNote);
      await onDataChanged();
      setVerifyTarget(null);
      setVerifyNote('');
      setFeedback({
        type: 'success',
        text: `Status transaksi ${verifyTarget.tx_number} diperbarui menjadi ${verifyStatus}.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal memverifikasi transaksi.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 border-b border-slate-200 dark:border-[#2B3052] pb-5 sm:flex-row sm:items-center">
        <div>
          <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white">
            {mode === 'pptk'
              ? 'Usulan & Realisasi Kegiatan PPTK'
              : 'Transaksi Belanja (UP/GU, TU, LS)'}
          </h2>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {isBpp
              ? 'Catat transaksi langsung atau konversi dari pengajuan PPTK yang telah disetujui. Transaksi dibayar/dipertanggungjawabkan tidak dapat dihapus permanen.'
              : 'Pantau dan lengkapi transaksi kegiatan subkegiatan Anda, atau ajukan dari pengajuan yang telah disetujui BPP.'}
          </p>
        </div>

        <button
          type="button"
          onClick={() => openCreateModal()}
          disabled={subActivities.length === 0 || budgetAccounts.length === 0}
          className="inline-flex items-center gap-1.5 rounded-lg bg-[#0284C7] px-4 py-2.5 text-xs font-medium text-white transition-colors hover:bg-[#0369A1] disabled:opacity-50 whitespace-nowrap shrink-0"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>{isBpp ? 'Input Transaksi' : 'Buat Transaksi'}</span>
        </button>
      </div>

      {/* Banner Pengajuan Disetujui Siap Ditransaksikan */}
      {availableApprovedProposals.length > 0 && (
        <div className="rounded-xl border border-teal-200 dark:border-teal-500/30 bg-teal-50/70 dark:bg-teal-500/10 p-4 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-semibold text-teal-950 dark:text-teal-100">
              <FileCheck className="h-4 w-4 text-[#0D9488] dark:text-teal-400" />
              <span>
                {availableApprovedProposals.length} Pengajuan Disetujui Siap Diproses Menjadi
                Transaksi Belanja
              </span>
            </div>
          </div>
          <div className="mt-2.5 flex flex-wrap gap-2">
            {availableApprovedProposals.slice(0, 5).map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => openCreateModal(p.id)}
                className="inline-flex items-center gap-2 rounded-lg border border-teal-200 dark:border-teal-500/30 bg-white dark:bg-[#1D213B] px-3 py-1.5 text-xs font-medium text-slate-800 dark:text-slate-100 hover:border-[#0D9488] hover:bg-teal-50 dark:hover:bg-teal-500/15"
              >
                <span className="font-mono font-semibold text-[#0F2544] dark:text-violet-300">{p.proposal_number}</span>
                <span className="max-w-[200px] truncate">{p.title}</span>
                <span className="font-mono text-[#0D9488] dark:text-teal-400">{formatRupiah(p.total_amount)}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {feedback && (
        <div
          className={`flex items-start justify-between gap-3 rounded-lg border px-4 py-3 text-xs ${
            feedback.type === 'success'
              ? 'border-teal-200 dark:border-teal-500/30 bg-teal-50 dark:bg-teal-500/10 text-teal-900 dark:text-teal-200'
              : 'border-red-200 dark:border-rose-500/30 bg-red-50 dark:bg-rose-500/10 text-red-800 dark:text-rose-200'
          }`}
          role="status"
        >
          <div className="flex items-start gap-2.5">
            {feedback.type === 'success' ? (
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#0D9488] dark:text-teal-400" />
            ) : (
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-600 dark:text-rose-400" />
            )}
            <span>{feedback.text}</span>
          </div>
          <button type="button" onClick={() => setFeedback(null)} className="text-slate-400">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Filter & Search */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] p-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Cari nomor transaksi, uraian, vendor, penerima..."
              className="w-72 rounded-lg border border-slate-200 dark:border-[#2B3052] bg-slate-50 dark:bg-[#171A30] py-2 pr-3 pl-9 text-xs text-slate-900 dark:text-white outline-hidden focus:border-[#0284C7] focus:bg-white"
            />
          </div>

          <select
            value={filterStatus}
            onChange={(e) => {
              setFilterStatus(e.target.value as 'all' | TransactionStatus);
              setPage(1);
            }}
            className="rounded-lg border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] px-3 py-2 text-xs text-slate-700 dark:text-slate-200 outline-hidden"
          >
            <option value="all">Semua Status</option>
            <option value="DRAFT">DRAFT</option>
            <option value="DIAJUKAN">DIAJUKAN</option>
            <option value="DIKEMBALIKAN">DIKEMBALIKAN</option>
            <option value="TERVERIFIKASI">TERVERIFIKASI</option>
            <option value="DISETUJUI">DISETUJUI</option>
            <option value="DIBAYAR">DIBAYAR</option>
            <option value="DIPERTANGGUNGJAWABKAN">DIPERTANGGUNGJAWABKAN</option>
            <option value="DIBUKUKAN">DIBUKUKAN</option>
            <option value="DIBATALKAN">DIBATALKAN</option>
          </select>
        </div>

        <div className="flex items-center gap-1 rounded-lg bg-slate-100 dark:bg-[#252A4B] p-1">
          {(['all', 'UP/GU', 'TU', 'LS'] as const).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => {
                setFilterMech(m);
                setPage(1);
              }}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                filterMech === m
                  ? 'bg-white dark:bg-[#1D213B] text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {m === 'all' ? 'Semua Mekanisme' : m}
            </button>
          ))}
        </div>
      </div>

      {/* Tabel Transaksi */}
      <div className="overflow-hidden rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B]">
        {filtered.length === 0 ? (
          <div className="px-6 py-12 text-center text-xs text-slate-500 dark:text-slate-400">
            Belum ada data transaksi sesuai filter saat ini.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 dark:border-[#2B3052] bg-slate-50 dark:bg-[#171A30] text-xs font-semibold text-slate-600 dark:text-slate-300">
                  <th className="px-6 py-3">No. Transaksi & Tgl</th>
                  <th className="px-4 py-3">Uraian, Rekening & Penerima</th>
                  <th className="px-4 py-3">Mekanisme</th>
                  <th className="px-4 py-3">Status & Pembayaran</th>
                  <th className="px-4 py-3">Status SPJ</th>
                  <th className="px-4 py-3 text-right">Bruto / Pajak / Netto</th>
                  <th className="px-6 py-3 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-[#272D4F]">
                {paginated.map((t) => {
                  const sub = subMap.get(t.sub_activity_id);
                  const acc = accMap.get(t.account_id);
                  const fs = fsMap.get(t.funding_source_id);
                  const pptk = profileMap.get(t.pptk_id);
                  const linkedProp = t.proposal_id ? proposalMap.get(t.proposal_id) : undefined;
                  const canEditOwn =
                    (t.status === 'DRAFT' || t.status === 'DIKEMBALIKAN') &&
                    t.payment_status !== 'DIBAYAR' &&
                    (isBpp || t.pptk_id === profile.id);

                  const isRealizedColor =
                    t.status === 'DIBUKUKAN' ||
                    t.status === 'DISETUJUI' ||
                    t.status === 'DIBAYAR' ||
                    t.status === 'DIPERTANGGUNGJAWABKAN';

                  const payStatus = t.payment_status ?? 'BELUM_DIBAYAR';
                  const spjStatus = t.spj_status ?? 'BELUM_LENGKAP';

                  return (
                    <tr key={t.id} className="hover:bg-slate-50/70 dark:hover:bg-[#242847]/70">
                      <td className="px-6 py-3.5 align-top whitespace-nowrap">
                        <div className="font-mono text-xs font-semibold text-[#0F2544] dark:text-violet-300">
                          {t.tx_number}
                        </div>
                        <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                          {formatDateID(t.tx_date)}
                        </div>
                        {linkedProp && (
                          <div className="mt-0.5 font-mono text-[11px] text-[#0284C7] dark:text-sky-400">
                            Ref: {linkedProp.proposal_number}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3.5 align-top">
                        <div className="text-xs font-semibold text-slate-900 dark:text-white">{t.description}</div>
                        <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                          {sub ? `${sub.code} · ${sub.name}` : '-'}
                          {acc ? ` · Rek ${acc.code}` : ''}
                          {fs ? ` · ${fs.code}` : ''}
                        </div>
                        <div className="mt-0.5 text-[11px] text-slate-600 dark:text-slate-300">
                          Penerima: {t.recipient_name}
                          {t.vendor_name ? ` (${t.vendor_name})` : ''} · {t.expense_type}
                        </div>
                        <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                          PPTK: {pptk?.full_name ?? '-'}
                          {t.invoice_number ? ` · Invoice: ${t.invoice_number}` : ''}
                        </div>
                        {t.verifier_note && (
                          <div className="mt-1 text-[11px] font-medium text-[#D97706] dark:text-amber-400">
                            Catatan Verifikator: {t.verifier_note}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3.5 align-top text-xs whitespace-nowrap">
                        <div className="font-mono font-semibold text-[#0F2544] dark:text-violet-300">{t.mechanism}</div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">{t.payment_method}</div>
                      </td>
                      <td className="px-4 py-3.5 align-top text-xs whitespace-nowrap">
                        <div
                          className={`font-semibold ${
                            isRealizedColor
                              ? 'text-[#0D9488] dark:text-teal-400'
                              : t.status === 'DIKEMBALIKAN'
                                ? 'text-[#D97706] dark:text-amber-400'
                                : t.status === 'DIBATALKAN'
                                  ? 'text-red-600 dark:text-rose-400'
                                  : 'text-[#0284C7] dark:text-sky-400'
                          }`}
                        >
                          {t.status}
                        </div>
                        <div
                          className={`mt-0.5 text-[11px] font-medium ${
                            payStatus === 'DIBAYAR' ? 'text-[#0D9488] dark:text-teal-400' : 'text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          Bayar: {payStatus}
                        </div>
                      </td>
                      <td className="px-4 py-3.5 align-top text-xs whitespace-nowrap">
                        <span
                          className={`font-medium ${
                            spjStatus === 'LENGKAP_ADMINISTRASI' || spjStatus === 'DITUTUP'
                              ? 'text-[#0D9488] dark:text-teal-400'
                              : spjStatus === 'DALAM_PERBAIKAN'
                                ? 'text-[#D97706] dark:text-amber-400'
                                : 'text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          {spjStatus}
                        </span>
                      </td>
                      <td className="px-4 py-3.5 align-top text-right font-mono text-xs tabular-nums whitespace-nowrap">
                        <div className="font-semibold text-slate-900 dark:text-white">
                          {formatRupiah(t.gross_amount)}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          Pajak {formatRupiah(t.tax_amount)}
                          {t.tax_type ? ` (${t.tax_type})` : ''}
                        </div>
                        <div className="text-[11px] font-medium text-[#0F2544] dark:text-violet-300">
                          Netto {formatRupiah(t.net_amount)}
                        </div>
                      </td>
                      <td className="px-6 py-3.5 align-top text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-2">
                          {canEditOwn && (
                            <button
                              type="button"
                              onClick={() => openEditModal(t)}
                              className="inline-flex items-center gap-1 rounded-md border border-slate-200 dark:border-[#2B3052] px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#2A2F54]"
                            >
                              <Pencil className="h-3 w-3" />
                              <span>{t.status === 'DIKEMBALIKAN' ? 'Perbaiki' : 'Ubah'}</span>
                            </button>
                          )}
                          {isBpp && t.status !== 'DIBATALKAN' && (
                            <button
                              type="button"
                              onClick={() => {
                                setVerifyTarget(t);
                                setVerifyStatus(
                                  t.status === 'TERVERIFIKASI'
                                    ? 'DISETUJUI'
                                    : t.status === 'DISETUJUI'
                                      ? 'TERVERIFIKASI'
                                      : 'TERVERIFIKASI',
                                );
                                setVerifyNote(t.verifier_note ?? '');
                              }}
                              className="inline-flex items-center gap-1 rounded-md bg-[#0F2544] dark:bg-[#7C3AED] px-2.5 py-1.5 text-xs font-medium text-white hover:bg-[#16335B] dark:hover:bg-[#6D28D9]"
                            >
                              <ShieldCheck className="h-3 w-3" />
                              <span>Keputusan</span>
                            </button>
                          )}
                        </div>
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
          totalItems={filtered.length}
          pageSize={PAGE_SIZE}
          onPageChange={setPage}
        />
      </div>

      {/* MODAL BUAT / PERBAIKI TRANSAKSI */}
      {formOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
        >
          <div className="max-h-[92vh] w-full max-w-3xl overflow-y-auto rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] p-6 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-[#272D4F] pb-3">
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                {editingTx
                  ? `Perbarui Transaksi ${editingTx.tx_number}`
                  : 'Catat Transaksi Belanja'}
              </h3>
              <button
                type="button"
                onClick={() => setFormOpen(false)}
                className="rounded-md p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSaveTransaction} className="mt-4 space-y-4">
              {!editingTx && availableApprovedProposals.length > 0 && (
                <div className="rounded-lg border border-sky-200 dark:border-sky-500/30 bg-sky-50/70 dark:bg-sky-500/10 p-3">
                  <label className="block text-xs font-semibold text-[#0F2544] dark:text-violet-300">
                    Tautkan dari Pengajuan Disetujui (Opsional — Otomatis Mengisi Data)
                  </label>
                  <select
                    value={selectedProposalId}
                    onChange={(e) => handleSelectProposal(e.target.value)}
                    className="mt-1.5 w-full rounded-lg border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] px-3 py-2 text-xs text-slate-900 dark:text-white outline-hidden focus:border-[#0284C7]"
                  >
                    <option value="">-- Input Transaksi Langsung Tanpa Pengajuan --</option>
                    {availableApprovedProposals.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.proposal_number} · {p.title} ({formatRupiah(p.total_amount)})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
                    Tahun Anggaran
                  </label>
                  <select
                    required
                    value={txFiscalYearId}
                    onChange={(e) => {
                      setTxFiscalYearId(e.target.value);
                      setTxDetailId('');
                    }}
                    className="mt-1.5 w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 text-xs text-slate-900 dark:text-white outline-hidden focus:border-[#0284C7]"
                  >
                    {fiscalYears.map((fy) => (
                      <option key={fy.id} value={fy.id}>
                        TA {fy.year} {fy.is_active ? '(Aktif)' : ''}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">Sumber Dana</label>
                  <select
                    required
                    value={txFundingSourceId}
                    onChange={(e) => {
                      setTxFundingSourceId(e.target.value);
                      setTxDetailId('');
                    }}
                    className="mt-1.5 w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 text-xs text-slate-900 dark:text-white outline-hidden focus:border-[#0284C7]"
                  >
                    {fundingSources.map((fs) => (
                      <option key={fs.id} value={fs.id}>
                        {fs.code} — {fs.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">Subkegiatan</label>
                  <select
                    required
                    value={txSubId}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      setTxSubId(nextId);
                      setTxDetailId('');
                      const chosen = subMap.get(nextId);
                      if (chosen?.funding_source_id) {
                        setTxFundingSourceId(chosen.funding_source_id);
                      }
                    }}
                    className="mt-1.5 w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 text-xs text-slate-900 dark:text-white outline-hidden focus:border-[#0284C7]"
                  >
                    {subActivities.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.code} — {s.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
                    Rekening Belanja
                  </label>
                  <select
                    required
                    value={txAccId}
                    onChange={(e) => {
                      setTxAccId(e.target.value);
                      setTxDetailId('');
                    }}
                    className="mt-1.5 w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 text-xs text-slate-900 dark:text-white outline-hidden focus:border-[#0284C7]"
                  >
                    {budgetAccounts.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.code} — {a.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {matchingDpaDetails.length > 0 && (
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
                    Rincian Objek Anggaran DPA (Opsional)
                  </label>
                  <select
                    value={txDetailId}
                    onChange={(e) => setTxDetailId(e.target.value)}
                    className="mt-1.5 w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 text-xs text-slate-900 dark:text-white outline-hidden focus:border-[#0284C7]"
                  >
                    <option value="">Otomatis (Akumulasi Pagu Rekening / Subkegiatan)</option>
                    {matchingDpaDetails.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.description} — Pagu {formatRupiah(d.total_amount)}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {/* Panel Referensi Anggaran */}
              <div className="rounded-lg border border-slate-200 dark:border-[#2B3052] bg-slate-50 dark:bg-[#171A30] p-3.5 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-[#2B3052] pb-2">
                  <span className="font-semibold text-slate-800 dark:text-slate-100">
                    Referensi Pagu & Realisasi Anggaran
                  </span>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    {budgetRef.hasDetailLineMatch
                      ? 'Basis: Pagu Rincian Rekening'
                      : 'Basis: Pagu Subkegiatan'}
                  </span>
                </div>
                <div className="mt-2.5 grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">Pagu Anggaran</div>
                    <div className="mt-0.5 font-mono font-bold text-[#0F2544] dark:text-violet-300 tabular-nums">
                      {formatRupiah(budgetRef.effectivePagu)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">Realisasi Sebelumnya</div>
                    <div className="mt-0.5 font-mono font-semibold text-slate-800 dark:text-slate-100 tabular-nums">
                      {formatRupiah(
                        budgetRef.hasDetailLineMatch
                          ? budgetRef.realizedAccountTotal
                          : budgetRef.realizedSubTotal,
                      )}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">Dalam Proses</div>
                    <div className="mt-0.5 font-mono font-semibold text-[#0284C7] dark:text-sky-400 tabular-nums">
                      {formatRupiah(
                        (budgetRef.hasDetailLineMatch
                          ? budgetRef.inProcessAccountTotal
                          : budgetRef.inProcessSubTotal) + budgetRef.pendingProposalTotal,
                      )}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">Sisa Anggaran</div>
                    <div
                      className={`mt-0.5 font-mono font-bold tabular-nums ${
                        budgetRef.effectiveRemainingPagu < 0 ? 'text-red-600 dark:text-rose-400' : 'text-[#0D9488] dark:text-teal-400'
                      }`}
                    >
                      {formatRupiah(budgetRef.effectiveRemainingPagu)}
                    </div>
                  </div>
                </div>
              </div>

              {(exceedsRemaining || exceedsWithInProcess) && (
                <div
                  className="flex items-start gap-2.5 rounded-lg border border-amber-300 dark:border-amber-500/40 bg-amber-50 dark:bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-900 dark:text-amber-200"
                  role="alert"
                >
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#D97706] dark:text-amber-400" />
                  <span>
                    {exceedsRemaining
                      ? `Peringatan Pagu: Nilai bruto (${formatRupiah(parsedGross)}) melebihi sisa pagu anggaran (${formatRupiah(budgetRef.effectiveRemainingPagu)}).`
                      : `Peringatan Komitmen: Nilai bruto ditambah transaksi dalam proses melebihi sisa pagu (${formatRupiah(budgetRef.effectiveRemainingPagu)}).`}
                  </span>
                </div>
              )}

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">Tanggal</label>
                  <input
                    type="date"
                    required
                    value={txDate}
                    onChange={(e) => setTxDate(e.target.value)}
                    className="mt-1.5 w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 text-xs text-slate-900 dark:text-white outline-hidden focus:border-[#0284C7]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">Mekanisme</label>
                  <select
                    value={txMech}
                    onChange={(e) => {
                      const m = e.target.value as PaymentMechanism;
                      setTxMech(m);
                      if (m === 'LS') setTxMethod('LS BUD');
                      else if (txMethod === 'LS BUD') setTxMethod('Transfer Bank');
                    }}
                    className="mt-1.5 w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 text-xs text-slate-900 dark:text-white outline-hidden focus:border-[#0284C7]"
                  >
                    <option value="UP/GU">UP / GU</option>
                    <option value="TU">TU</option>
                    <option value="LS">LS (Langsung BUD)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">Metode Bayar</label>
                  <select
                    disabled={txMech === 'LS'}
                    value={txMech === 'LS' ? 'LS BUD' : txMethod}
                    onChange={(e) => setTxMethod(e.target.value as PaymentMethod)}
                    className="mt-1.5 w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 text-xs text-slate-900 dark:text-white outline-hidden focus:border-[#0284C7] disabled:bg-slate-50"
                  >
                    <option value="Transfer Bank">Transfer Bank</option>
                    <option value="Kas Tunai">Kas Tunai</option>
                    {txMech === 'LS' && <option value="LS BUD">LS BUD</option>}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
                    Kategori / Jenis Belanja
                  </label>
                  <select
                    value={txType}
                    onChange={(e) => setTxType(e.target.value)}
                    className="mt-1.5 w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 text-xs text-slate-900 dark:text-white outline-hidden focus:border-[#0284C7]"
                  >
                    {activeCategoryNames.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
                    Uraian Transaksi Belanja
                  </label>
                  <input
                    type="text"
                    required
                    value={txDesc}
                    onChange={(e) => setTxDesc(e.target.value)}
                    placeholder="Uraian lengkap belanja"
                    className="mt-1.5 w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 text-xs text-slate-900 dark:text-white outline-hidden focus:border-[#0284C7]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
                    Nama Penerima
                  </label>
                  <input
                    type="text"
                    required
                    value={txRecipient}
                    onChange={(e) => setTxRecipient(e.target.value)}
                    placeholder="Nama penerima / bendahara / pegawai"
                    className="mt-1.5 w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 text-xs text-slate-900 dark:text-white outline-hidden focus:border-[#0284C7]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
                    NIK / NPWP Penerima
                  </label>
                  <input
                    type="text"
                    value={txRecipientIdentity}
                    onChange={(e) => setTxRecipientIdentity(e.target.value)}
                    placeholder="Opsional untuk pajak & transfer"
                    className="mt-1.5 w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 font-mono text-xs text-slate-900 dark:text-white outline-hidden focus:border-[#0284C7]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
                    Vendor / Penyedia
                  </label>
                  <input
                    type="text"
                    value={txVendor}
                    onChange={(e) => setTxVendor(e.target.value)}
                    placeholder="CV / PT / Toko penyedia"
                    className="mt-1.5 w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 text-xs text-slate-900 dark:text-white outline-hidden focus:border-[#0284C7]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
                    Nomor Nota / Invoice
                  </label>
                  <input
                    type="text"
                    value={txInvoiceNo}
                    onChange={(e) => setTxInvoiceNo(e.target.value)}
                    placeholder="INV-..."
                    className="mt-1.5 w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 font-mono text-xs text-slate-900 dark:text-white outline-hidden focus:border-[#0284C7]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
                    Rekening Tujuan
                  </label>
                  <input
                    type="text"
                    value={txDestAccount}
                    onChange={(e) => setTxDestAccount(e.target.value)}
                    placeholder="Nama Bank & No. Rekening"
                    className="mt-1.5 w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 font-mono text-xs text-slate-900 dark:text-white outline-hidden focus:border-[#0284C7]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
                    Referensi Transfer / Kuitansi
                  </label>
                  <input
                    type="text"
                    value={txTransferRef}
                    onChange={(e) => setTxTransferRef(e.target.value)}
                    placeholder="No. Ref / Kuitansi"
                    className="mt-1.5 w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 font-mono text-xs text-slate-900 dark:text-white outline-hidden focus:border-[#0284C7]"
                  />
                </div>
              </div>

              {/* Perhitungan Pajak Dinamis dari Master Tarif */}
              <div className="rounded-xl border border-slate-200 dark:border-[#2B3052] bg-slate-50/70 dark:bg-[#171A30]/90 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs font-semibold text-[#0F2544] dark:text-violet-300">
                    Nilai Bruto & Pajak (Mengacu Master Tarif Pajak)
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    Tarif dapat disesuaikan BPP di Verifikasi SPJ & Master
                  </div>
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-700 dark:text-slate-200">
                      Nilai Bruto (Rp)
                    </label>
                    <input
                      type="number"
                      min={1}
                      required
                      value={txGross}
                      onChange={(e) => {
                        const val = e.target.value;
                        setTxGross(val);
                        if (txTaxRateId) {
                          applyTaxRule(Number(val || 0), txTaxRateId);
                        }
                      }}
                      className="mt-1 w-full rounded-lg border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] px-3 py-2 font-mono text-xs text-slate-900 dark:text-white tabular-nums outline-hidden focus:border-[#0284C7]"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-[11px] font-medium text-slate-700 dark:text-slate-200">
                      Aturan Tarif Pajak (Master)
                    </label>
                    <select
                      value={txTaxRateId}
                      onChange={(e) => {
                        const id = e.target.value;
                        setTxTaxRateId(id);
                        applyTaxRule(Number(txGross || 0), id);
                      }}
                      className="mt-1 w-full rounded-lg border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] px-3 py-2 text-xs text-slate-900 dark:text-white outline-hidden focus:border-[#0284C7]"
                    >
                      <option value="">-- Atur Manual / Pertahankan Nilai --</option>
                      {activeTaxRates.map((tr) => (
                        <option key={tr.id} value={tr.id}>
                          {tr.name} ({tr.rate_percent}% · {tr.dpp_formula})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-700 dark:text-slate-200">
                      Potongan Pajak (Rp)
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={txTax}
                      onChange={(e) => setTxTax(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] px-3 py-2 font-mono text-xs text-slate-900 dark:text-white tabular-nums outline-hidden focus:border-[#0284C7]"
                    />
                  </div>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 dark:border-[#2B3052] pt-2.5 text-xs">
                  <span className="text-slate-600 dark:text-slate-300">
                    Jenis: <strong>{txTaxType || '-'}</strong> · DPP{' '}
                    <span className="font-mono">{formatRupiah(Number(txTaxBase || 0))}</span> ·
                    Tarif <span className="font-mono">{txTaxRatePercent}%</span>
                  </span>
                  <span className="font-mono text-sm font-bold text-[#0F2544] dark:text-violet-300 tabular-nums">
                    Netto: {formatRupiah(Math.max(0, Number(txGross || 0) - Number(txTax || 0)))}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
                    Catatan Transaksi
                  </label>
                  <input
                    type="text"
                    value={txNotes}
                    onChange={(e) => setTxNotes(e.target.value)}
                    placeholder="Keterangan tambahan transaksi..."
                    className="mt-1.5 w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 text-xs text-slate-900 dark:text-white outline-hidden focus:border-[#0284C7]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
                    Status Pengajuan Transaksi
                  </label>
                  <select
                    value={txSubmitStatus}
                    onChange={(e) => setTxSubmitStatus(e.target.value as 'DRAFT' | 'DIAJUKAN')}
                    className="mt-1.5 w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 text-xs text-slate-900 dark:text-white outline-hidden focus:border-[#0284C7]"
                  >
                    <option value="DIAJUKAN">Ajukan untuk Verifikasi & Pembayaran</option>
                    <option value="DRAFT">Simpan sebagai Draft</option>
                  </select>
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setFormOpen(false)}
                  className="rounded-lg border border-slate-200 dark:border-[#2B3052] px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#242847]"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="rounded-lg bg-[#0284C7] px-4 py-2 text-xs font-medium text-white hover:bg-[#0369A1] disabled:opacity-60"
                >
                  {submitting ? 'Menyimpan...' : 'Simpan Transaksi'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL KEPUTUSAN BPP */}
      {verifyTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] p-6 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-[#272D4F] pb-3">
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                Keputusan Administrasi Transaksi
              </h3>
              <button
                type="button"
                onClick={() => setVerifyTarget(null)}
                className="rounded-md p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleVerifySubmit} className="mt-4 space-y-4">
              <div className="rounded-lg bg-slate-50 dark:bg-[#171A30] p-3 text-xs text-slate-700 dark:text-slate-200">
                <div className="font-mono font-semibold text-[#0F2544] dark:text-violet-300">
                  {verifyTarget.tx_number}
                </div>
                <div className="mt-1">{verifyTarget.description}</div>
                <div className="mt-1 font-mono font-bold text-slate-900 dark:text-white">
                  {formatRupiah(verifyTarget.gross_amount)} ({verifyTarget.mechanism})
                </div>
                {verifyTarget.mechanism === 'LS' && (
                  <div className="mt-2 rounded border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] px-2.5 py-1.5 text-[11px] text-slate-600 dark:text-slate-300">
                    Catatan LS: Dibayarkan langsung oleh BUD ke pihak ketiga, tidak mengubah saldo
                    kas/bank BPP.
                  </div>
                )}
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">Keputusan BPP</label>
                <select
                  value={verifyStatus}
                  onChange={(e) => setVerifyStatus(e.target.value as TransactionStatus)}
                  className="mt-1.5 w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 text-xs text-slate-900 dark:text-white outline-hidden focus:border-[#0284C7]"
                >
                  <option value="TERVERIFIKASI">TERVERIFIKASI — Memenuhi Syarat</option>
                  <option value="DISETUJUI">DISETUJUI — Siap Dibayarkan</option>
                  <option value="DIKEMBALIKAN">DIKEMBALIKAN — Perlu Perbaikan PPTK</option>
                  {verifyTarget.payment_status !== 'DIBAYAR' && (
                    <option value="DIBATALKAN">DIBATALKAN — Pembatalan Lunak</option>
                  )}
                </select>
                <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                  Untuk mencatat pembayaran, gunakan menu <strong>Pembayaran</strong>; untuk SPJ,
                  gunakan menu <strong>Verifikasi SPJ</strong>.
                </p>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
                  Catatan Pemeriksaan
                </label>
                <textarea
                  rows={3}
                  value={verifyNote}
                  onChange={(e) => setVerifyNote(e.target.value)}
                  placeholder="Isi alasan jika dikembalikan atau dibatalkan..."
                  className="mt-1.5 w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 text-xs text-slate-900 dark:text-white outline-hidden focus:border-[#0284C7]"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setVerifyTarget(null)}
                  className="rounded-lg border border-slate-200 dark:border-[#2B3052] px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#242847]"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="rounded-lg bg-[#0F2544] dark:bg-[#7C3AED] px-4 py-2 text-xs font-medium text-white hover:bg-[#16335B] dark:hover:bg-[#6D28D9] disabled:opacity-60"
                >
                  {submitting ? 'Memproses...' : 'Simpan Keputusan'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
