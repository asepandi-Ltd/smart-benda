import { useMemo, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  Download,
  Eye,
  FileText,
  Paperclip,
  Pencil,
  Plus,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { computeTransactionBudgetReference } from '../lib/budgetCalculations.ts';
import { formatDateID, formatDateTimeID, formatRupiah } from '../lib/format.ts';
import {
  createPrivateSignedUrl,
  uploadSpjDocument,
  validateSpjFile,
} from '../services/documentService.ts';
import {
  cancelExpenseProposal,
  createExpenseProposal,
  updateExpenseProposal,
  type ProposalItemDraft,
} from '../services/proposalService.ts';
import type {
  ActivityItem,
  BudgetAccount,
  BudgetDetail,
  DocumentTypeItem,
  ExpenseProposal,
  ExpenseProposalItem,
  ExpenseProposalLog,
  ExpenseProposalStatus,
  FiscalYear,
  FundingSource,
  PaymentMechanism,
  Profile,
  ProgramItem,
  SpjDocument,
  SubActivityItem,
  TransactionRecord,
} from '../types/smartbpp.ts';
import { Pagination } from './Pagination.tsx';

interface ExpenseProposalsViewProps {
  profile: Profile;
  activeFiscalYear: FiscalYear | null;
  fiscalYears: FiscalYear[];
  fundingSources: FundingSource[];
  programs: ProgramItem[];
  activities: ActivityItem[];
  subActivities: SubActivityItem[];
  budgetAccounts: BudgetAccount[];
  budgetDetails: BudgetDetail[];
  profiles: Profile[];
  proposals: ExpenseProposal[];
  proposalItems: ExpenseProposalItem[];
  proposalLogs: ExpenseProposalLog[];
  transactions: TransactionRecord[];
  documents: SpjDocument[];
  documentTypes: DocumentTypeItem[];
  onDataChanged: () => Promise<void>;
}

const PAGE_SIZE = 8;

const EMPTY_ITEM = (): ProposalItemDraft => ({
  item_name: '',
  volume: 1,
  unit: 'Paket',
  unit_price: 0,
  notes: '',
});

function statusTextClass(status: ExpenseProposalStatus): string {
  switch (status) {
    case 'DISETUJUI':
      return 'text-[#0D9488] dark:text-teal-400';
    case 'DIKEMBALIKAN':
      return 'text-[#D97706] dark:text-amber-400';
    case 'DITOLAK':
    case 'DIBATALKAN':
      return 'text-red-600 dark:text-rose-400';
    case 'DALAM_PEMERIKSAAN':
    case 'DIAJUKAN':
      return 'text-[#0284C7] dark:text-sky-400';
    default:
      return 'text-slate-600 dark:text-slate-300';
  }
}

export function ExpenseProposalsView({
  profile,
  activeFiscalYear,
  fiscalYears,
  fundingSources,
  programs,
  activities,
  subActivities,
  budgetAccounts,
  budgetDetails,
  profiles,
  proposals,
  proposalItems,
  proposalLogs,
  transactions,
  documents,
  documentTypes,
  onDataChanged,
}: ExpenseProposalsViewProps) {
  const isBpp = profile.role === 'BPP';

  const [search, setSearch] = useState('');
  const [filterStatus, setFilterStatus] = useState<'all' | ExpenseProposalStatus>('all');
  const [filterMechanism, setFilterMechanism] = useState<'all' | PaymentMechanism>('all');
  const [page, setPage] = useState(1);

  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null,
  );
  const [submitting, setSubmitting] = useState(false);

  // Form Modal
  const [formOpen, setFormOpen] = useState(false);
  const [editingProp, setEditingProp] = useState<ExpenseProposal | null>(null);
  const [propDate, setPropDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [neededDate, setNeededDate] = useState('');
  const [propFiscalYearId, setPropFiscalYearId] = useState('');
  const [propFundingSourceId, setPropFundingSourceId] = useState('');
  const [propSubId, setPropSubId] = useState('');
  const [propAccId, setPropAccId] = useState('');
  const [propDetailId, setPropDetailId] = useState('');
  const [propTitle, setPropTitle] = useState('');
  const [propMechanism, setPropMechanism] = useState<PaymentMechanism>('UP/GU');
  const [propNotes, setPropNotes] = useState('');
  const [propSubmitStatus, setPropSubmitStatus] = useState<'DRAFT' | 'DIAJUKAN'>('DIAJUKAN');
  const [items, setItems] = useState<ProposalItemDraft[]>([EMPTY_ITEM()]);
  const [initialDocFile, setInitialDocFile] = useState<File | null>(null);
  const [initialDocTypeId, setInitialDocTypeId] = useState('');

  // Detail & Supporting Doc Modal
  const [detailProp, setDetailProp] = useState<ExpenseProposal | null>(null);
  const [attachFile, setAttachFile] = useState<File | null>(null);
  const [attachTypeId, setAttachTypeId] = useState('');
  const [previewDoc, setPreviewDoc] = useState<{ doc: SpjDocument; signedUrl: string } | null>(
    null,
  );

  // Cancel Modal
  const [cancelTarget, setCancelTarget] = useState<ExpenseProposal | null>(null);
  const [cancelReason, setCancelReason] = useState('');

  const subMap = useMemo(() => new Map(subActivities.map((s) => [s.id, s])), [subActivities]);
  const actMap = useMemo(() => new Map(activities.map((a) => [a.id, a])), [activities]);
  const progMap = useMemo(() => new Map(programs.map((p) => [p.id, p])), [programs]);
  const accMap = useMemo(() => new Map(budgetAccounts.map((a) => [a.id, a])), [budgetAccounts]);
  const fsMap = useMemo(() => new Map(fundingSources.map((f) => [f.id, f])), [fundingSources]);
  const profileMap = useMemo(() => new Map(profiles.map((p) => [p.id, p])), [profiles]);

  const proposalDocs = useMemo(
    () => documentTypes.filter((dt) => dt.is_active && dt.document_group === 'Dokumen Pengajuan'),
    [documentTypes],
  );

  const selectedSub = subMap.get(propSubId);
  const selectedAct = selectedSub ? actMap.get(selectedSub.activity_id) : undefined;
  const selectedProg = selectedAct ? progMap.get(selectedAct.program_id) : undefined;
  const selectedPptk = selectedSub?.pptk_id
    ? profileMap.get(selectedSub.pptk_id)
    : !isBpp
      ? profile
      : undefined;

  // Rekening tersedia berdasarkan DPA subkegiatan terpilih (jika ada), atau semua rekening aktif
  const availableAccounts = useMemo(() => {
    if (!propSubId) return budgetAccounts.filter((a) => a.is_active);
    const dpaAccountIds = new Set(
      budgetDetails
        .filter(
          (d) =>
            d.is_active &&
            d.sub_activity_id === propSubId &&
            (!propFiscalYearId || d.fiscal_year_id === propFiscalYearId),
        )
        .map((d) => d.account_id),
    );
    const filteredAcc = budgetAccounts.filter((a) => a.is_active && dpaAccountIds.has(a.id));
    return filteredAcc.length > 0 ? filteredAcc : budgetAccounts.filter((a) => a.is_active);
  }, [budgetAccounts, budgetDetails, propSubId, propFiscalYearId]);

  const matchingDetails = useMemo(
    () =>
      budgetDetails.filter(
        (d) =>
          d.is_active &&
          (!propFiscalYearId || d.fiscal_year_id === propFiscalYearId) &&
          (!propSubId || d.sub_activity_id === propSubId) &&
          (!propAccId || d.account_id === propAccId) &&
          (!propFundingSourceId || d.funding_source_id === propFundingSourceId),
      ),
    [budgetDetails, propFiscalYearId, propSubId, propAccId, propFundingSourceId],
  );

  const budgetRef = useMemo(
    () =>
      computeTransactionBudgetReference({
        fiscalYearId: propFiscalYearId,
        fundingSourceId: propFundingSourceId,
        subActivity: selectedSub,
        accountId: propAccId,
        budgetDetails,
        transactions,
        proposals,
        excludeProposalId: editingProp?.id ?? null,
      }),
    [
      propFiscalYearId,
      propFundingSourceId,
      selectedSub,
      propAccId,
      budgetDetails,
      transactions,
      proposals,
      editingProp,
    ],
  );

  const formTotal = useMemo(
    () => items.reduce((sum, item) => sum + Number(item.volume || 0) * Number(item.unit_price || 0), 0),
    [items],
  );

  const availableAfterPending =
    budgetRef.effectiveRemainingPagu -
    (budgetRef.hasDetailLineMatch ? budgetRef.inProcessAccountTotal : budgetRef.inProcessSubTotal) -
    budgetRef.pendingProposalTotal;
  const exceedsPagu = formTotal > 0 && formTotal > availableAfterPending;

  const convertedProposalMap = useMemo(() => {
    const map = new Map<string, TransactionRecord>();
    for (const t of transactions) {
      if (t.proposal_id && t.status !== 'DIBATALKAN') {
        map.set(t.proposal_id, t);
      }
    }
    return map;
  }, [transactions]);

  const filteredProposals = useMemo(() => {
    const q = search.trim().toLowerCase();
    return proposals.filter((p) => {
      if (!isBpp && p.pptk_id !== profile.id && !subMap.has(p.sub_activity_id)) return false;
      if (filterStatus !== 'all' && p.status !== filterStatus) return false;
      if (filterMechanism !== 'all' && p.proposed_mechanism !== filterMechanism) return false;
      if (!q) return true;
      const sub = subMap.get(p.sub_activity_id);
      const pptk = profileMap.get(p.pptk_id);
      return (
        p.proposal_number.toLowerCase().includes(q) ||
        p.title.toLowerCase().includes(q) ||
        (sub?.name.toLowerCase().includes(q) ?? false) ||
        (pptk?.full_name.toLowerCase().includes(q) ?? false)
      );
    });
  }, [proposals, isBpp, profile.id, subMap, filterStatus, filterMechanism, search, profileMap]);

  const paginated = useMemo(
    () => filteredProposals.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE),
    [filteredProposals, page],
  );

  const summary = useMemo(() => {
    const draftCount = filteredProposals.filter((p) => p.status === 'DRAFT').length;
    const waitingCount = filteredProposals.filter(
      (p) => p.status === 'DIAJUKAN' || p.status === 'DALAM_PEMERIKSAAN',
    ).length;
    const returnedCount = filteredProposals.filter((p) => p.status === 'DIKEMBALIKAN').length;
    const approvedTotal = filteredProposals
      .filter((p) => p.status === 'DISETUJUI')
      .reduce((s, p) => s + Number(p.total_amount || 0), 0);
    return { draftCount, waitingCount, returnedCount, approvedTotal };
  }, [filteredProposals]);

  const openCreateModal = () => {
    const defaultSub = subActivities.find((s) => s.is_active) ?? subActivities[0];
    setEditingProp(null);
    setPropDate(new Date().toISOString().slice(0, 10));
    setNeededDate('');
    setPropFiscalYearId(activeFiscalYear?.id ?? fiscalYears[0]?.id ?? '');
    setPropSubId(defaultSub?.id ?? '');
    setPropFundingSourceId(defaultSub?.funding_source_id ?? fundingSources[0]?.id ?? '');
    const dpaFirstAcc = budgetDetails.find(
      (d) => d.is_active && defaultSub && d.sub_activity_id === defaultSub.id,
    )?.account_id;
    setPropAccId(dpaFirstAcc ?? budgetAccounts[0]?.id ?? '');
    setPropDetailId('');
    setPropTitle('');
    setPropMechanism('UP/GU');
    setPropNotes('');
    setPropSubmitStatus('DIAJUKAN');
    setItems([EMPTY_ITEM()]);
    setInitialDocFile(null);
    setInitialDocTypeId(proposalDocs[0]?.id ?? '');
    setFormOpen(true);
  };

  const openEditModal = (prop: ExpenseProposal) => {
    const existingItems = proposalItems
      .filter((i) => i.proposal_id === prop.id)
      .sort((a, b) => a.line_no - b.line_no)
      .map((i) => ({
        item_name: i.item_name,
        volume: i.volume,
        unit: i.unit,
        unit_price: i.unit_price,
        notes: i.notes,
      }));
    setEditingProp(prop);
    setPropDate(prop.proposal_date);
    setNeededDate(prop.needed_date ?? '');
    setPropFiscalYearId(prop.fiscal_year_id);
    setPropSubId(prop.sub_activity_id);
    setPropFundingSourceId(prop.funding_source_id);
    setPropAccId(prop.account_id);
    setPropDetailId(prop.budget_detail_id ?? '');
    setPropTitle(prop.title);
    setPropMechanism(prop.proposed_mechanism);
    setPropNotes(prop.pptk_notes);
    setPropSubmitStatus('DIAJUKAN');
    setItems(existingItems.length > 0 ? existingItems : [EMPTY_ITEM()]);
    setInitialDocFile(null);
    setInitialDocTypeId(proposalDocs[0]?.id ?? '');
    setFormOpen(true);
  };

  const handleSaveProposal = async (e: FormEvent) => {
    e.preventDefault();
    setFeedback(null);

    if (!propTitle.trim()) {
      setFeedback({ type: 'error', text: 'Tujuan/judul kebutuhan belanja wajib diisi.' });
      return;
    }
    const validItems = items.filter(
      (i) => i.item_name.trim() && Number(i.volume) > 0 && Number(i.unit_price) >= 0,
    );
    if (validItems.length === 0) {
      setFeedback({
        type: 'error',
        text: 'Tambahkan minimal 1 rincian kebutuhan belanja dengan volume > 0.',
      });
      return;
    }
    if (initialDocFile) {
      const fileErr = validateSpjFile(initialDocFile);
      if (fileErr) {
        setFeedback({ type: 'error', text: fileErr });
        return;
      }
    }

    const sub = subMap.get(propSubId);
    if (!sub || !propFiscalYearId || !propFundingSourceId || !propAccId) {
      setFeedback({
        type: 'error',
        text: 'Tahun Anggaran, Sumber Dana, Subkegiatan, dan Rekening Belanja wajib lengkap.',
      });
      return;
    }

    setSubmitting(true);
    try {
      const act = actMap.get(sub.activity_id);
      const progId = act?.program_id ?? null;

      let savedProposal: ExpenseProposal;
      if (editingProp) {
        savedProposal = await updateExpenseProposal(profile, editingProp, {
          proposal_date: propDate,
          needed_date: neededDate || null,
          fiscal_year_id: propFiscalYearId,
          funding_source_id: propFundingSourceId,
          program_id: progId,
          activity_id: sub.activity_id,
          sub_activity_id: sub.id,
          account_id: propAccId,
          budget_detail_id: propDetailId || null,
          title: propTitle,
          proposed_mechanism: propMechanism,
          pptk_notes: propNotes,
          status: propSubmitStatus,
          items: validItems,
        });
      } else {
        savedProposal = await createExpenseProposal(profile, {
          proposal_date: propDate,
          needed_date: neededDate || null,
          fiscal_year_id: propFiscalYearId,
          funding_source_id: propFundingSourceId,
          program_id: progId,
          activity_id: sub.activity_id,
          sub_activity_id: sub.id,
          account_id: propAccId,
          budget_detail_id: propDetailId || null,
          pptk_id: isBpp ? sub.pptk_id || profile.id : profile.id,
          title: propTitle,
          proposed_mechanism: propMechanism,
          pptk_notes: propNotes,
          status: propSubmitStatus,
          items: validItems,
        });
      }

      if (initialDocFile) {
        const dt = documentTypes.find((d) => d.id === initialDocTypeId);
        await uploadSpjDocument(profile, {
          file: initialDocFile,
          subActivityId: sub.id,
          transactionId: null,
          proposalId: savedProposal.id,
          documentTypeId: dt?.id ?? null,
          documentGroup: dt?.document_group ?? 'Dokumen Pengajuan',
          category: dt?.name ?? 'Nota Dinas / Surat Pengajuan',
        });
      }

      await onDataChanged();
      setFormOpen(false);
      setFeedback({
        type: 'success',
        text: `Pengajuan ${savedProposal.proposal_number} berhasil disimpan (${savedProposal.status}).`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal menyimpan pengajuan belanja.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleAttachSupportingDoc = async (e: FormEvent) => {
    e.preventDefault();
    if (!detailProp || !attachFile) return;
    setFeedback(null);
    const errMsg = validateSpjFile(attachFile);
    if (errMsg) {
      setFeedback({ type: 'error', text: errMsg });
      return;
    }

    setSubmitting(true);
    try {
      const dt = documentTypes.find((d) => d.id === attachTypeId);
      await uploadSpjDocument(profile, {
        file: attachFile,
        subActivityId: detailProp.sub_activity_id,
        transactionId: null,
        proposalId: detailProp.id,
        documentTypeId: dt?.id ?? null,
        documentGroup: dt?.document_group ?? 'Dokumen Pengajuan',
        category: dt?.name ?? 'Dokumen Pendukung Kegiatan',
      });
      await onDataChanged();
      setAttachFile(null);
      setFeedback({
        type: 'success',
        text: `Dokumen pendukung ${attachFile.name} berhasil diunggah ke pengajuan ${detailProp.proposal_number}.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal mengunggah dokumen pendukung.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleCancelProposal = async (e: FormEvent) => {
    e.preventDefault();
    if (!cancelTarget) return;
    setFeedback(null);
    if (!cancelReason.trim()) {
      setFeedback({ type: 'error', text: 'Alasan pembatalan pengajuan wajib diisi.' });
      return;
    }
    setSubmitting(true);
    try {
      await cancelExpenseProposal(profile, cancelTarget, cancelReason);
      await onDataChanged();
      setCancelTarget(null);
      setCancelReason('');
      setFeedback({
        type: 'success',
        text: `Pengajuan ${cancelTarget.proposal_number} telah dibatalkan.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal membatalkan pengajuan.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleViewDoc = async (doc: SpjDocument) => {
    setSubmitting(true);
    try {
      const signedUrl = await createPrivateSignedUrl(doc.storage_path, 120);
      setPreviewDoc({ doc, signedUrl });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal membuka dokumen privat.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleDownloadDoc = async (doc: SpjDocument) => {
    setSubmitting(true);
    try {
      const signedUrl = await createPrivateSignedUrl(doc.storage_path, 120);
      const link = document.createElement('a');
      link.href = signedUrl;
      link.download = doc.file_name;
      link.rel = 'noopener noreferrer';
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal mengunduh dokumen privat.',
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
            Pengajuan Belanja PPTK
          </h2>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {isBpp
              ? 'Daftar seluruh usulan kebutuhan belanja dari PPTK beserta rincian item dan dokumen pendukung.'
              : 'Ajukan kebutuhan belanja sesuai DPA pada subkegiatan Anda, lengkapi rincian volume/harga, dan pantau status pemeriksaan BPP.'}
          </p>
        </div>

        <button
          type="button"
          onClick={openCreateModal}
          disabled={subActivities.length === 0 || budgetAccounts.length === 0}
          className="inline-flex items-center gap-1.5 rounded-lg bg-[#0284C7] px-4 py-2.5 text-xs font-medium text-white transition-colors hover:bg-[#0369A1] disabled:opacity-50 whitespace-nowrap shrink-0"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>Buat Pengajuan Belanja</span>
        </button>
      </div>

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

      {/* Ringkasan */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] p-4">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Draft Pengajuan</div>
          <div className="mt-2 font-mono text-xl font-bold text-slate-900 dark:text-white tabular-nums">
            {summary.draftCount} usulan
          </div>
          <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">Belum mengunci sisa pagu DPA</div>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] p-4">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Menunggu Verifikasi BPP</div>
          <div className="mt-2 font-mono text-xl font-bold text-[#0284C7] dark:text-sky-400 tabular-nums">
            {summary.waitingCount} usulan
          </div>
          <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">Status Diajukan / Dalam Pemeriksaan</div>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] p-4">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Dikembalikan ke PPTK</div>
          <div className="mt-2 font-mono text-xl font-bold text-[#D97706] dark:text-amber-400 tabular-nums">
            {summary.returnedCount} usulan
          </div>
          <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">Perlu perbaikan rincian/dokumen</div>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] p-4">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Nilai Pengajuan Disetujui</div>
          <div className="mt-2 font-mono text-xl font-bold text-[#0D9488] dark:text-teal-400 tabular-nums">
            {formatRupiah(summary.approvedTotal)}
          </div>
          <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">Siap diproses ke Transaksi Belanja</div>
        </div>
      </div>

      {/* Filter */}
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
              placeholder="Cari nomor pengajuan, judul, subkegiatan..."
              className="w-72 rounded-lg border border-slate-200 dark:border-[#2B3052] bg-slate-50 dark:bg-[#171A30] py-2 pr-3 pl-9 text-xs text-slate-900 dark:text-white outline-hidden focus:border-[#0284C7] focus:bg-white"
            />
          </div>
          <select
            value={filterStatus}
            onChange={(e) => {
              setFilterStatus(e.target.value as 'all' | ExpenseProposalStatus);
              setPage(1);
            }}
            className="rounded-lg border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] px-3 py-2 text-xs text-slate-700 dark:text-slate-200 outline-hidden"
          >
            <option value="all">Semua Status</option>
            <option value="DRAFT">DRAFT</option>
            <option value="DIAJUKAN">DIAJUKAN</option>
            <option value="DALAM_PEMERIKSAAN">DALAM_PEMERIKSAAN</option>
            <option value="DIKEMBALIKAN">DIKEMBALIKAN</option>
            <option value="DISETUJUI">DISETUJUI</option>
            <option value="DITOLAK">DITOLAK</option>
            <option value="DIBATALKAN">DIBATALKAN</option>
          </select>
        </div>

        <div className="flex items-center gap-1 rounded-lg bg-slate-100 dark:bg-[#252A4B] p-1">
          {(['all', 'UP/GU', 'TU', 'LS'] as const).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => {
                setFilterMechanism(m);
                setPage(1);
              }}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                filterMechanism === m
                  ? 'bg-white dark:bg-[#1D213B] text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {m === 'all' ? 'Semua Mekanisme' : m}
            </button>
          ))}
        </div>
      </div>

      {/* Tabel Pengajuan */}
      <div className="overflow-hidden rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B]">
        {filteredProposals.length === 0 ? (
          <div className="px-6 py-12 text-center text-xs text-slate-500 dark:text-slate-400">
            Belum ada pengajuan belanja sesuai filter saat ini.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 dark:border-[#2B3052] bg-slate-50 dark:bg-[#171A30] text-xs font-semibold text-slate-600 dark:text-slate-300">
                  <th className="px-6 py-3">Nomor & Tanggal</th>
                  <th className="px-4 py-3">Kebutuhan & DPA Subkegiatan</th>
                  <th className="px-4 py-3">PPTK</th>
                  <th className="px-4 py-3">Mekanisme</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Total Nilai</th>
                  <th className="px-6 py-3 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-[#272D4F]">
                {paginated.map((prop) => {
                  const sub = subMap.get(prop.sub_activity_id);
                  const acc = accMap.get(prop.account_id);
                  const fs = fsMap.get(prop.funding_source_id);
                  const pptk = profileMap.get(prop.pptk_id);
                  const docCount = documents.filter((d) => d.proposal_id === prop.id).length;
                  const convertedTx = convertedProposalMap.get(prop.id);

                  const canEdit =
                    (prop.status === 'DRAFT' || prop.status === 'DIKEMBALIKAN') &&
                    (isBpp || prop.pptk_id === profile.id);
                  const canCancel =
                    (prop.status === 'DRAFT' ||
                      prop.status === 'DIAJUKAN' ||
                      prop.status === 'DIKEMBALIKAN') &&
                    (isBpp || prop.pptk_id === profile.id);

                  return (
                    <tr key={prop.id} className="hover:bg-slate-50/70 dark:hover:bg-[#242847]/70">
                      <td className="px-6 py-3.5 align-top whitespace-nowrap">
                        <div className="font-mono text-xs font-semibold text-[#0F2544] dark:text-violet-300">
                          {prop.proposal_number}
                        </div>
                        <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                          {formatDateID(prop.proposal_date)}
                        </div>
                        {prop.needed_date && (
                          <div className="text-[11px] text-slate-400">
                            Butuh: {formatDateID(prop.needed_date)}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3.5 align-top">
                        <div className="text-xs font-semibold text-slate-900 dark:text-white">{prop.title}</div>
                        <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                          {sub ? `${sub.code} · ${sub.name}` : '-'}
                          {acc ? ` · Rek ${acc.code}` : ''}
                          {fs ? ` · ${fs.code}` : ''}
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-3 text-[11px] text-slate-500 dark:text-slate-400">
                          <span className="inline-flex items-center gap-1">
                            <Paperclip className="h-3 w-3" />
                            {docCount} dokumen pendukung
                          </span>
                          {convertedTx && (
                            <span className="font-mono font-medium text-[#0D9488] dark:text-teal-400">
                              Transaksi: {convertedTx.tx_number}
                            </span>
                          )}
                        </div>
                        {prop.verifier_note && (
                          <div className="mt-1 text-[11px] font-medium text-[#D97706] dark:text-amber-400">
                            Catatan BPP: {prop.verifier_note}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3.5 align-top text-xs text-slate-700 dark:text-slate-200 whitespace-nowrap">
                        {pptk?.full_name ?? '-'}
                      </td>
                      <td className="px-4 py-3.5 align-top font-mono text-xs font-semibold text-[#0F2544] dark:text-violet-300 whitespace-nowrap">
                        {prop.proposed_mechanism}
                      </td>
                      <td className="px-4 py-3.5 align-top text-xs whitespace-nowrap">
                        <span className={`font-semibold ${statusTextClass(prop.status)}`}>
                          {prop.status}
                        </span>
                      </td>
                      <td className="px-4 py-3.5 align-top text-right font-mono text-xs font-semibold text-slate-900 dark:text-white tabular-nums whitespace-nowrap">
                        {formatRupiah(prop.total_amount)}
                      </td>
                      <td className="px-6 py-3.5 align-top text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setDetailProp(prop);
                              setAttachFile(null);
                              setAttachTypeId(proposalDocs[0]?.id ?? '');
                            }}
                            className="inline-flex items-center gap-1 rounded-md border border-slate-200 dark:border-[#2B3052] px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#2A2F54]"
                          >
                            <Eye className="h-3 w-3" />
                            <span>Detail</span>
                          </button>
                          {canEdit && (
                            <button
                              type="button"
                              onClick={() => openEditModal(prop)}
                              className="inline-flex items-center gap-1 rounded-md border border-slate-200 dark:border-[#2B3052] px-2.5 py-1.5 text-xs font-medium text-[#0284C7] dark:text-sky-400 hover:bg-sky-50 dark:hover:bg-sky-500/15"
                            >
                              <Pencil className="h-3 w-3" />
                              <span>{prop.status === 'DIKEMBALIKAN' ? 'Perbaiki' : 'Ubah'}</span>
                            </button>
                          )}
                          {canCancel && (
                            <button
                              type="button"
                              onClick={() => {
                                setCancelTarget(prop);
                                setCancelReason('');
                              }}
                              className="inline-flex items-center gap-1 rounded-md border border-slate-200 dark:border-[#2B3052] px-2.5 py-1.5 text-xs font-medium text-red-600 dark:text-rose-400 hover:bg-red-50 dark:hover:bg-rose-500/15"
                            >
                              <Ban className="h-3 w-3" />
                              <span>Batalkan</span>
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
          totalItems={filteredProposals.length}
          pageSize={PAGE_SIZE}
          onPageChange={setPage}
        />
      </div>

      {/* MODAL BUAT / EDIT PENGAJUAN */}
      {formOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
        >
          <div className="max-h-[92vh] w-full max-w-4xl overflow-y-auto rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] p-6 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-[#272D4F] pb-3">
              <div>
                <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                  {editingProp
                    ? `Perbarui Pengajuan ${editingProp.proposal_number}`
                    : 'Form Pengajuan Belanja PPTK'}
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Nomor pengajuan dibuat otomatis saat penyimpanan · Data mengacu ke DPA aktif
                </p>
              </div>
              <button
                type="button"
                onClick={() => setFormOpen(false)}
                className="rounded-md p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSaveProposal} className="mt-5 space-y-5">
              {/* A. Informasi Pengajuan */}
              <div className="rounded-xl border border-slate-200 dark:border-[#2B3052] bg-slate-50/50 dark:bg-[#171A30]/70 p-4 space-y-4">
                <div className="text-xs font-semibold text-[#0F2544] dark:text-violet-300">
                  A. Informasi Pengajuan & Referensi DPA
                </div>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
                      Tanggal Pengajuan
                    </label>
                    <input
                      type="date"
                      required
                      value={propDate}
                      onChange={(e) => setPropDate(e.target.value)}
                      className="mt-1.5 w-full rounded-lg border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] px-3 py-2 text-xs text-slate-900 dark:text-white outline-hidden focus:border-[#0284C7]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
                      Tanggal Dibutuhkan (Opsional)
                    </label>
                    <input
                      type="date"
                      value={neededDate}
                      onChange={(e) => setNeededDate(e.target.value)}
                      className="mt-1.5 w-full rounded-lg border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] px-3 py-2 text-xs text-slate-900 dark:text-white outline-hidden focus:border-[#0284C7]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
                      Tahun Anggaran
                    </label>
                    <select
                      required
                      value={propFiscalYearId}
                      onChange={(e) => {
                        setPropFiscalYearId(e.target.value);
                        setPropDetailId('');
                      }}
                      className="mt-1.5 w-full rounded-lg border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] px-3 py-2 text-xs text-slate-900 dark:text-white outline-hidden focus:border-[#0284C7]"
                    >
                      {fiscalYears.map((fy) => (
                        <option key={fy.id} value={fy.id}>
                          TA {fy.year} {fy.is_active ? '(Aktif)' : ''}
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
                      value={propSubId}
                      onChange={(e) => {
                        const nextId = e.target.value;
                        setPropSubId(nextId);
                        setPropDetailId('');
                        const chosen = subMap.get(nextId);
                        if (chosen?.funding_source_id) {
                          setPropFundingSourceId(chosen.funding_source_id);
                        }
                      }}
                      className="mt-1.5 w-full rounded-lg border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] px-3 py-2 text-xs text-slate-900 dark:text-white outline-hidden focus:border-[#0284C7]"
                    >
                      {subActivities.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.code} — {s.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">Sumber Dana</label>
                    <select
                      required
                      value={propFundingSourceId}
                      onChange={(e) => {
                        setPropFundingSourceId(e.target.value);
                        setPropDetailId('');
                      }}
                      className="mt-1.5 w-full rounded-lg border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] px-3 py-2 text-xs text-slate-900 dark:text-white outline-hidden focus:border-[#0284C7]"
                    >
                      {fundingSources.map((fs) => (
                        <option key={fs.id} value={fs.id}>
                          {fs.code} — {fs.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 rounded-lg border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] p-3 text-xs sm:grid-cols-3">
                  <div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">Program</div>
                    <div className="mt-0.5 font-medium text-slate-800 dark:text-slate-100">
                      {selectedProg ? `${selectedProg.code} · ${selectedProg.name}` : '-'}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">Kegiatan</div>
                    <div className="mt-0.5 font-medium text-slate-800 dark:text-slate-100">
                      {selectedAct ? `${selectedAct.code} · ${selectedAct.name}` : '-'}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">PPTK Penanggung Jawab</div>
                    <div className="mt-0.5 font-medium text-slate-800 dark:text-slate-100">
                      {selectedPptk?.full_name ?? profile.full_name}
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
                      Kode & Uraian Rekening Belanja
                    </label>
                    <select
                      required
                      value={propAccId}
                      onChange={(e) => {
                        setPropAccId(e.target.value);
                        setPropDetailId('');
                      }}
                      className="mt-1.5 w-full rounded-lg border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] px-3 py-2 text-xs text-slate-900 dark:text-white outline-hidden focus:border-[#0284C7]"
                    >
                      {availableAccounts.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.code} — {a.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
                      Rincian Objek DPA (Opsional)
                    </label>
                    <select
                      value={propDetailId}
                      onChange={(e) => setPropDetailId(e.target.value)}
                      className="mt-1.5 w-full rounded-lg border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] px-3 py-2 text-xs text-slate-900 dark:text-white outline-hidden focus:border-[#0284C7]"
                    >
                      <option value="">Otomatis (Mengacu Akumulasi Rekening/Subkegiatan)</option>
                      {matchingDetails.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.description} ({formatRupiah(d.total_amount)})
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>

              {/* D. Panel Pengecekan Anggaran Real-Time */}
              <div className="rounded-xl border border-slate-200 dark:border-[#2B3052] bg-slate-50 dark:bg-[#171A30] p-4 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-[#2B3052] pb-2">
                  <span className="font-semibold text-slate-800 dark:text-slate-100">
                    Validasi Ketersediaan Pagu Anggaran (DPA)
                  </span>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    Status DRAFT tidak mengurangi pagu tersedia
                  </span>
                </div>
                <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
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
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">Pengajuan/Tx Berjalan</div>
                    <div className="mt-0.5 font-mono font-semibold text-[#0284C7] dark:text-sky-400 tabular-nums">
                      {formatRupiah(
                        (budgetRef.hasDetailLineMatch
                          ? budgetRef.inProcessAccountTotal
                          : budgetRef.inProcessSubTotal) + budgetRef.pendingProposalTotal,
                      )}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">Sisa Anggaran Tersedia</div>
                    <div
                      className={`mt-0.5 font-mono font-bold tabular-nums ${
                        availableAfterPending < 0 ? 'text-red-600 dark:text-rose-400' : 'text-[#0D9488] dark:text-teal-400'
                      }`}
                    >
                      {formatRupiah(availableAfterPending)}
                    </div>
                  </div>
                </div>
                {exceedsPagu && (
                  <div className="mt-3 flex items-start gap-2 rounded-lg border border-amber-300 dark:border-amber-500/40 bg-amber-50 dark:bg-amber-500/10 px-3 py-2 text-amber-900 dark:text-amber-200">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#D97706] dark:text-amber-400" />
                    <span>
                      Peringatan: Total pengajuan ({formatRupiah(formTotal)}) melebihi sisa pagu
                      anggaran tersedia ({formatRupiah(availableAfterPending)}).
                    </span>
                  </div>
                )}
              </div>

              {/* C. Informasi Kebutuhan & Mekanisme */}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
                    Tujuan / Kebutuhan Pengajuan Belanja
                  </label>
                  <input
                    type="text"
                    required
                    value={propTitle}
                    onChange={(e) => setPropTitle(e.target.value)}
                    placeholder="Contoh: Pengadaan ATK & Bahan Rapat Koordinasi Kesehatan Ibu Hamil"
                    className="mt-1.5 w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 text-xs text-slate-900 dark:text-white outline-hidden focus:border-[#0284C7]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
                    Rencana Mekanisme
                  </label>
                  <select
                    value={propMechanism}
                    onChange={(e) => setPropMechanism(e.target.value as PaymentMechanism)}
                    className="mt-1.5 w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 text-xs text-slate-900 dark:text-white outline-hidden focus:border-[#0284C7]"
                  >
                    <option value="UP/GU">UP / GU</option>
                    <option value="TU">TU (Tambahan Uang)</option>
                    <option value="LS">LS (Langsung BUD)</option>
                  </select>
                </div>
              </div>

              {/* B. Rincian Kebutuhan Belanja */}
              <div className="rounded-xl border border-slate-200 dark:border-[#2B3052] p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <div className="text-xs font-semibold text-[#0F2544] dark:text-violet-300">
                      B. Rincian Kebutuhan Belanja
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      Subtotal dihitung otomatis dari Volume × Harga Satuan
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setItems((prev) => [...prev, EMPTY_ITEM()])}
                    className="inline-flex items-center gap-1 rounded-md border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] px-2.5 py-1.5 text-xs font-medium text-[#0284C7] dark:text-sky-400 hover:bg-sky-50 dark:hover:bg-sky-500/15"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Tambah Baris</span>
                  </button>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-[#2B3052] text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                        <th className="py-2 pr-2">Nama Item / Kebutuhan</th>
                        <th className="w-24 py-2 px-2">Volume</th>
                        <th className="w-24 py-2 px-2">Satuan</th>
                        <th className="w-36 py-2 px-2">Harga Satuan (Rp)</th>
                        <th className="w-36 py-2 px-2 text-right">Subtotal</th>
                        <th className="w-40 py-2 px-2">Keterangan</th>
                        <th className="w-10 py-2 pl-2 text-right"></th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-[#272D4F]">
                      {items.map((row, idx) => {
                        const subtotal = Number(row.volume || 0) * Number(row.unit_price || 0);
                        return (
                          <tr key={idx}>
                            <td className="py-2 pr-2">
                              <input
                                type="text"
                                required
                                value={row.item_name}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  setItems((prev) =>
                                    prev.map((r, i) => (i === idx ? { ...r, item_name: val } : r)),
                                  );
                                }}
                                placeholder="Nama barang/jasa"
                                className="w-full rounded-md border border-slate-200 dark:border-[#2B3052] px-2.5 py-1.5 text-xs text-slate-900 dark:text-white outline-hidden focus:border-[#0284C7]"
                              />
                            </td>
                            <td className="py-2 px-2">
                              <input
                                type="number"
                                min={0.01}
                                step="any"
                                required
                                value={row.volume}
                                onChange={(e) => {
                                  const val = Number(e.target.value);
                                  setItems((prev) =>
                                    prev.map((r, i) => (i === idx ? { ...r, volume: val } : r)),
                                  );
                                }}
                                className="w-full rounded-md border border-slate-200 dark:border-[#2B3052] px-2.5 py-1.5 font-mono text-xs tabular-nums outline-hidden focus:border-[#0284C7]"
                              />
                            </td>
                            <td className="py-2 px-2">
                              <input
                                type="text"
                                required
                                value={row.unit}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  setItems((prev) =>
                                    prev.map((r, i) => (i === idx ? { ...r, unit: val } : r)),
                                  );
                                }}
                                className="w-full rounded-md border border-slate-200 dark:border-[#2B3052] px-2.5 py-1.5 text-xs outline-hidden focus:border-[#0284C7]"
                              />
                            </td>
                            <td className="py-2 px-2">
                              <input
                                type="number"
                                min={0}
                                required
                                value={row.unit_price}
                                onChange={(e) => {
                                  const val = Number(e.target.value);
                                  setItems((prev) =>
                                    prev.map((r, i) => (i === idx ? { ...r, unit_price: val } : r)),
                                  );
                                }}
                                className="w-full rounded-md border border-slate-200 dark:border-[#2B3052] px-2.5 py-1.5 font-mono text-xs tabular-nums outline-hidden focus:border-[#0284C7]"
                              />
                            </td>
                            <td className="py-2 px-2 text-right font-mono font-semibold text-slate-900 dark:text-white tabular-nums whitespace-nowrap">
                              {formatRupiah(subtotal)}
                            </td>
                            <td className="py-2 px-2">
                              <input
                                type="text"
                                value={row.notes}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  setItems((prev) =>
                                    prev.map((r, i) => (i === idx ? { ...r, notes: val } : r)),
                                  );
                                }}
                                placeholder="Catatan item"
                                className="w-full rounded-md border border-slate-200 dark:border-[#2B3052] px-2.5 py-1.5 text-xs outline-hidden focus:border-[#0284C7]"
                              />
                            </td>
                            <td className="py-2 pl-2 text-right">
                              <button
                                type="button"
                                disabled={items.length <= 1}
                                onClick={() =>
                                  setItems((prev) => prev.filter((_, i) => i !== idx))
                                }
                                className="rounded p-1 text-slate-400 hover:bg-red-50 dark:hover:bg-rose-500/15 hover:text-red-600 disabled:opacity-30"
                                aria-label="Hapus baris"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                <div className="flex items-center justify-between border-t border-slate-100 dark:border-[#272D4F] pt-3 text-xs">
                  <span className="font-medium text-slate-600 dark:text-slate-300">Total Nilai Pengajuan Belanja</span>
                  <span className="font-mono text-base font-bold text-[#0F2544] dark:text-violet-300 tabular-nums">
                    {formatRupiah(formTotal)}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
                    Catatan Tambahan PPTK
                  </label>
                  <textarea
                    rows={2}
                    value={propNotes}
                    onChange={(e) => setPropNotes(e.target.value)}
                    placeholder="Urgensi kegiatan, estimasi jadwal pelaksanaan, atau keterangan lain..."
                    className="mt-1.5 w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 text-xs text-slate-900 dark:text-white outline-hidden focus:border-[#0284C7]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
                    Dokumen Pendukung Pengajuan (Opsional, Maks 10 MB)
                  </label>
                  <div className="mt-1.5 space-y-2">
                    <select
                      value={initialDocTypeId}
                      onChange={(e) => setInitialDocTypeId(e.target.value)}
                      className="w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-1.5 text-xs text-slate-800 dark:text-slate-100 outline-hidden"
                    >
                      {proposalDocs.map((dt) => (
                        <option key={dt.id} value={dt.id}>
                          {dt.name}
                        </option>
                      ))}
                    </select>
                    <input
                      type="file"
                      accept=".pdf,.jpg,.jpeg,.png,.webp,.docx,.xlsx"
                      onChange={(e) => setInitialDocFile(e.target.files?.[0] ?? null)}
                      className="block w-full rounded-lg border border-slate-200 dark:border-[#2B3052] bg-slate-50 dark:bg-[#171A30] p-1.5 text-xs text-slate-700 dark:text-slate-200"
                    />
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 dark:border-[#272D4F] pt-4">
                <div className="flex items-center gap-3">
                  <label className="text-xs font-medium text-slate-700 dark:text-slate-200">Tindakan Simpan:</label>
                  <select
                    value={propSubmitStatus}
                    onChange={(e) => setPropSubmitStatus(e.target.value as 'DRAFT' | 'DIAJUKAN')}
                    className="rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-1.5 text-xs text-slate-900 dark:text-white outline-hidden focus:border-[#0284C7]"
                  >
                    <option value="DIAJUKAN">Ajukan ke BPP (Verifikasi)</option>
                    <option value="DRAFT">Simpan sebagai Draft</option>
                  </select>
                </div>

                <div className="flex items-center gap-2">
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
                    {submitting ? 'Menyimpan...' : 'Simpan Pengajuan'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL DETAIL PENGAJUAN & DOKUMEN PENDUKUNG */}
      {detailProp && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
        >
          <div className="max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] p-6 shadow-xl space-y-5">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-[#272D4F] pb-3">
              <div>
                <div className="font-mono text-xs font-semibold text-[#0284C7] dark:text-sky-400">
                  {detailProp.proposal_number} · {detailProp.proposed_mechanism}
                </div>
                <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                  {detailProp.title}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setDetailProp(null)}
                className="rounded-md p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3 rounded-lg border border-slate-200 dark:border-[#2B3052] bg-slate-50 dark:bg-[#171A30] p-4 text-xs sm:grid-cols-4">
              <div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">Status</div>
                <div className={`mt-0.5 font-semibold ${statusTextClass(detailProp.status)}`}>
                  {detailProp.status}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">Tanggal Pengajuan</div>
                <div className="mt-0.5 font-medium text-slate-800 dark:text-slate-100">
                  {formatDateID(detailProp.proposal_date)}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">PPTK</div>
                <div className="mt-0.5 font-medium text-slate-800 dark:text-slate-100">
                  {profileMap.get(detailProp.pptk_id)?.full_name ?? '-'}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">Total Pengajuan</div>
                <div className="mt-0.5 font-mono font-bold text-[#0F2544] dark:text-violet-300 tabular-nums">
                  {formatRupiah(detailProp.total_amount)}
                </div>
              </div>
            </div>

            {detailProp.verifier_note && (
              <div className="rounded-lg border border-amber-200 dark:border-amber-500/30 bg-amber-50 dark:bg-amber-500/10 px-4 py-2.5 text-xs text-amber-900 dark:text-amber-200">
                <strong>Catatan Verifikator BPP:</strong> {detailProp.verifier_note}
              </div>
            )}

            {/* Rincian Kebutuhan */}
            <div>
              <h4 className="text-xs font-semibold text-slate-800 dark:text-slate-100">Rincian Kebutuhan Belanja</h4>
              <div className="mt-2 overflow-x-auto rounded-lg border border-slate-200 dark:border-[#2B3052]">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-[#2B3052] bg-slate-50 dark:bg-[#171A30] text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                      <th className="px-3 py-2">No</th>
                      <th className="px-3 py-2">Item Kebutuhan</th>
                      <th className="px-3 py-2 text-right">Volume</th>
                      <th className="px-3 py-2 text-right">Harga Satuan</th>
                      <th className="px-3 py-2 text-right">Subtotal</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-[#272D4F]">
                    {proposalItems
                      .filter((i) => i.proposal_id === detailProp.id)
                      .sort((a, b) => a.line_no - b.line_no)
                      .map((item) => (
                        <tr key={item.id}>
                          <td className="px-3 py-2 font-mono text-slate-500 dark:text-slate-400">{item.line_no}</td>
                          <td className="px-3 py-2">
                            <div className="font-medium text-slate-900 dark:text-white">{item.item_name}</div>
                            {item.notes && (
                              <div className="text-[11px] text-slate-500 dark:text-slate-400">{item.notes}</div>
                            )}
                          </td>
                          <td className="px-3 py-2 text-right font-mono tabular-nums">
                            {item.volume} {item.unit}
                          </td>
                          <td className="px-3 py-2 text-right font-mono tabular-nums">
                            {formatRupiah(item.unit_price)}
                          </td>
                          <td className="px-3 py-2 text-right font-mono font-semibold tabular-nums">
                            {formatRupiah(item.subtotal)}
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Dokumen Pendukung */}
            <div className="space-y-3">
              <h4 className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                Dokumen Pendukung Pengajuan
              </h4>
              {documents.filter((d) => d.proposal_id === detailProp.id).length === 0 ? (
                <div className="rounded-lg border border-dashed border-slate-200 dark:border-[#2B3052] px-4 py-4 text-center text-xs text-slate-500 dark:text-slate-400">
                  Belum ada dokumen pendukung yang diunggah untuk pengajuan ini.
                </div>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-[#272D4F] rounded-lg border border-slate-200 dark:border-[#2B3052]">
                  {documents
                    .filter((d) => d.proposal_id === detailProp.id)
                    .map((doc) => (
                      <div
                        key={doc.id}
                        className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 text-xs"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <FileText className="h-4 w-4 shrink-0 text-[#0F2544] dark:text-violet-300" />
                          <div className="min-w-0">
                            <div className="font-medium text-slate-900 dark:text-white truncate">
                              {doc.file_name}
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400">
                              {doc.category} · Status: {doc.verification_status}
                            </div>
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => void handleViewDoc(doc)}
                            className="inline-flex items-center gap-1 rounded border border-slate-200 dark:border-[#2B3052] px-2 py-1 text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#242847]"
                          >
                            <Eye className="h-3 w-3" />
                            <span>Lihat</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDownloadDoc(doc)}
                            className="inline-flex items-center gap-1 rounded border border-slate-200 dark:border-[#2B3052] px-2 py-1 text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#242847]"
                          >
                            <Download className="h-3 w-3" />
                          </button>
                        </div>
                      </div>
                    ))}
                </div>
              )}

              {(detailProp.status === 'DRAFT' ||
                detailProp.status === 'DIAJUKAN' ||
                detailProp.status === 'DIKEMBALIKAN') && (
                <form
                  onSubmit={handleAttachSupportingDoc}
                  className="flex flex-wrap items-end gap-2 rounded-lg border border-slate-200 dark:border-[#2B3052] bg-slate-50 dark:bg-[#171A30] p-3"
                >
                  <div className="min-w-[180px] flex-1">
                    <label className="block text-[11px] font-medium text-slate-700 dark:text-slate-200">
                      Jenis Dokumen
                    </label>
                    <select
                      value={attachTypeId}
                      onChange={(e) => setAttachTypeId(e.target.value)}
                      className="mt-1 w-full rounded-md border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] px-2.5 py-1.5 text-xs outline-hidden"
                    >
                      {proposalDocs.map((dt) => (
                        <option key={dt.id} value={dt.id}>
                          {dt.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="min-w-[200px] flex-1">
                    <label className="block text-[11px] font-medium text-slate-700 dark:text-slate-200">
                      File (PDF/Gambar/DOCX/XLSX · Maks 10 MB)
                    </label>
                    <input
                      type="file"
                      required
                      accept=".pdf,.jpg,.jpeg,.png,.webp,.docx,.xlsx"
                      onChange={(e) => setAttachFile(e.target.files?.[0] ?? null)}
                      className="mt-1 block w-full rounded-md border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] p-1 text-xs"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={submitting || !attachFile}
                    className="inline-flex items-center gap-1.5 rounded-md bg-[#0284C7] px-3 py-2 text-xs font-medium text-white hover:bg-[#0369A1] disabled:opacity-50"
                  >
                    <Upload className="h-3.5 w-3.5" />
                    <span>Unggah</span>
                  </button>
                </form>
              )}
            </div>

            {/* Riwayat Status Pengajuan */}
            <div>
              <h4 className="text-xs font-semibold text-slate-800 dark:text-slate-100">Riwayat Pemeriksaan Pengajuan</h4>
              <div className="mt-2 divide-y divide-slate-100 dark:divide-[#272D4F] rounded-lg border border-slate-200 dark:border-[#2B3052]">
                {proposalLogs.filter((l) => l.proposal_id === detailProp.id).length === 0 ? (
                  <div className="px-4 py-3 text-xs text-slate-500 dark:text-slate-400">Belum ada riwayat perubahan.</div>
                ) : (
                  proposalLogs
                    .filter((l) => l.proposal_id === detailProp.id)
                    .map((log) => (
                      <div key={log.id} className="px-3 py-2.5 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-medium text-slate-900 dark:text-white">
                            {log.actor_name || 'Sistem'} ({log.actor_role || '-'}) ·{' '}
                            <span className="font-mono text-[#0284C7] dark:text-sky-400">
                              {log.from_status ? `${log.from_status} -> ` : ''}
                              {log.to_status}
                            </span>
                          </span>
                          <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                            {formatDateTimeID(log.created_at)}
                          </span>
                        </div>
                        {log.note && <div className="mt-0.5 text-slate-600 dark:text-slate-300">{log.note}</div>}
                      </div>
                    ))
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL PEMBATALAN PENGAJUAN */}
      {cancelTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] p-6 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-[#272D4F] pb-3">
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                Batalkan Pengajuan {cancelTarget.proposal_number}
              </h3>
              <button
                type="button"
                onClick={() => setCancelTarget(null)}
                className="rounded-md p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleCancelProposal} className="mt-4 space-y-4">
              <p className="text-xs text-slate-600 dark:text-slate-300">
                Pembatalan bersifat lunak dan tetap tercatat di riwayat pengajuan serta audit log.
              </p>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
                  Alasan Pembatalan
                </label>
                <textarea
                  rows={3}
                  required
                  value={cancelReason}
                  onChange={(e) => setCancelReason(e.target.value)}
                  placeholder="Jelaskan alasan pembatalan pengajuan ini..."
                  className="mt-1.5 w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 text-xs text-slate-900 dark:text-white outline-hidden focus:border-[#0284C7]"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setCancelTarget(null)}
                  className="rounded-lg border border-slate-200 dark:border-[#2B3052] px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#242847]"
                >
                  Tutup
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="rounded-lg bg-red-600 px-4 py-2 text-xs font-medium text-white hover:bg-red-700 disabled:opacity-60"
                >
                  {submitting ? 'Memproses...' : 'Konfirmasi Batalkan'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL PREVIEW DOKUMEN SIGNED URL */}
      {previewDoc && (
        <div
          className="fixed inset-0 z-60 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
        >
          <div className="flex h-[84vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-[#2B3052] px-6 py-3">
              <div className="min-w-0">
                <h3 className="font-display text-sm font-bold text-slate-900 dark:text-white truncate">
                  {previewDoc.doc.file_name}
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Signed URL Privat · {previewDoc.doc.category}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleDownloadDoc(previewDoc.doc)}
                  className="inline-flex items-center gap-1 rounded-lg bg-[#0284C7] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#0369A1]"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Unduh</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewDoc(null)}
                  className="rounded-lg border border-slate-200 dark:border-[#2B3052] p-1.5 text-slate-500 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-[#242847]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
            <div className="flex-1 overflow-auto bg-slate-100 dark:bg-[#252A4B] p-4">
              {previewDoc.doc.mime_type === 'application/pdf' ? (
                <iframe
                  title={previewDoc.doc.file_name}
                  src={previewDoc.signedUrl}
                  className="h-full w-full rounded-lg border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B]"
                />
              ) : previewDoc.doc.mime_type.startsWith('image/') ? (
                <div className="flex h-full items-center justify-center">
                  <img
                    src={previewDoc.signedUrl}
                    alt={previewDoc.doc.file_name}
                    referrerPolicy="no-referrer"
                    className="max-h-full max-w-full rounded-lg border border-slate-200 dark:border-[#2B3052] object-contain"
                  />
                </div>
              ) : (
                <div className="flex h-full flex-col items-center justify-center rounded-lg border border-dashed border-slate-300 dark:border-[#373E6B] bg-white dark:bg-[#1D213B] p-8 text-center">
                  <FileText className="h-10 w-10 text-slate-400" />
                  <p className="mt-3 text-sm font-semibold text-slate-900 dark:text-white">
                    Pratinjau langsung tidak tersedia untuk format DOCX/XLSX
                  </p>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                    Klik tombol Unduh di kanan atas untuk membuka file secara aman melalui Signed
                    URL privat.
                  </p>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
