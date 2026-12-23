import { useMemo, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardCheck,
  Download,
  Eye,
  FileCheck2,
  FileText,
  Info,
  Plus,
  Search,
  ShieldAlert,
  Trash2,
  X,
} from 'lucide-react';
import { isDocumentReturned, isDocumentVerified } from '../lib/budgetCalculations.ts';
import { formatDateID, formatRupiah } from '../lib/format.ts';
import {
  createPrivateSignedUrl,
  updateTransactionSpjStatusRpc,
  verifySpjDocumentByBpp,
} from '../services/documentService.ts';
import {
  createDocumentType,
  createExpenseCategory,
  deleteSpjChecklistItem,
  upsertSpjChecklistItem,
  upsertTaxRate,
} from '../services/phase4MasterService.ts';
import type {
  DocumentGroupName,
  DocumentTypeItem,
  DocumentVerificationStatus,
  ExpenseCategoryItem,
  PaymentMechanism,
  Profile,
  SpjChecklistItem,
  SpjDocument,
  SubActivityItem,
  TaxDppFormula,
  TaxRateItem,
  TransactionRecord,
  TransactionSpjStatus,
} from '../types/smartbpp.ts';
import { Pagination } from './Pagination.tsx';

interface SpjVerificationViewProps {
  profile: Profile;
  subActivities: SubActivityItem[];
  transactions: TransactionRecord[];
  documents: SpjDocument[];
  expenseCategories: ExpenseCategoryItem[];
  taxRates: TaxRateItem[];
  documentTypes: DocumentTypeItem[];
  spjChecklists: SpjChecklistItem[];
  profiles: Profile[];
  onDataChanged: () => Promise<void>;
}

const PAGE_SIZE = 8;

type SpjTab = 'documents' | 'transactions' | 'masters';

export function SpjVerificationView({
  profile,
  subActivities,
  transactions,
  documents,
  expenseCategories,
  taxRates,
  documentTypes,
  spjChecklists,
  profiles,
  onDataChanged,
}: SpjVerificationViewProps) {
  const isBpp = profile.role === 'BPP';

  const [tab, setTab] = useState<SpjTab>('documents');
  const [search, setSearch] = useState('');
  const [docStatusFilter, setDocStatusFilter] = useState<'all' | DocumentVerificationStatus>(
    'MENUNGGU',
  );
  const [page, setPage] = useState(1);

  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null,
  );
  const [submitting, setSubmitting] = useState(false);

  // Modal Verifikasi Dokumen
  const [verifyDoc, setVerifyDoc] = useState<SpjDocument | null>(null);
  const [verifyDocStatus, setVerifyDocStatus] = useState<DocumentVerificationStatus>('LENGKAP');
  const [verifyDocNote, setVerifyDocNote] = useState('');
  const [previewDoc, setPreviewDoc] = useState<{ doc: SpjDocument; signedUrl: string } | null>(
    null,
  );

  // Modal Penetapan Status SPJ Transaksi
  const [spjTxTarget, setSpjTxTarget] = useState<TransactionRecord | null>(null);
  const [spjTxNextStatus, setSpjTxNextStatus] =
    useState<TransactionSpjStatus>('LENGKAP_ADMINISTRASI');
  const [spjTxNote, setSpjTxNote] = useState('');

  // Form Master Kategori, Tarif Pajak, Jenis Dokumen & Checklist
  const [newCatName, setNewCatName] = useState('');
  const [newCatDesc, setNewCatDesc] = useState('');

  const [taxCode, setTaxCode] = useState('');
  const [taxName, setTaxName] = useState('');
  const [taxType, setTaxType] = useState('PPh 23');
  const [taxRatePct, setTaxRatePct] = useState('2');
  const [taxFormula, setTaxFormula] = useState<TaxDppFormula>('BRUTO');
  const [taxDefaultCat, setTaxDefaultCat] = useState('');

  const [dtCode, setDtCode] = useState('');
  const [dtName, setDtName] = useState('');
  const [dtGroup, setDtGroup] = useState<DocumentGroupName>('Dokumen Pertanggungjawaban');

  const [ckCategory, setCkCategory] = useState(expenseCategories[0]?.name ?? 'Perjalanan Dinas');
  const [ckMech, setCkMech] = useState<'ALL' | PaymentMechanism>('ALL');
  const [ckDocTypeId, setCkDocTypeId] = useState(documentTypes[0]?.id ?? '');
  const [ckRequired, setCkRequired] = useState(true);

  const subMap = useMemo(() => new Map(subActivities.map((s) => [s.id, s])), [subActivities]);
  const txMap = useMemo(() => new Map(transactions.map((t) => [t.id, t])), [transactions]);
  const profileMap = useMemo(() => new Map(profiles.map((p) => [p.id, p])), [profiles]);
  const docTypeMap = useMemo(
    () => new Map(documentTypes.map((d) => [d.id, d])),
    [documentTypes],
  );

  const filteredDocs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return documents.filter((d) => {
      if (docStatusFilter !== 'all' && d.verification_status !== docStatusFilter) return false;
      if (!q) return true;
      return (
        d.file_name.toLowerCase().includes(q) ||
        d.category.toLowerCase().includes(q) ||
        (d.verifier_note ?? '').toLowerCase().includes(q)
      );
    });
  }, [documents, docStatusFilter, search]);

  const filteredTxs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return transactions.filter((t) => {
      if (t.status === 'DIBATALKAN' || t.status === 'DRAFT') return false;
      if (!q) return true;
      return (
        t.tx_number.toLowerCase().includes(q) ||
        t.description.toLowerCase().includes(q) ||
        t.recipient_name.toLowerCase().includes(q)
      );
    });
  }, [transactions, search]);

  const paginatedDocs = useMemo(
    () => filteredDocs.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE),
    [filteredDocs, page],
  );
  const paginatedTxs = useMemo(
    () => filteredTxs.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE),
    [filteredTxs, page],
  );

  if (!isBpp) {
    return (
      <div className="mx-auto max-w-2xl rounded-xl border border-amber-200 dark:border-amber-500/30 bg-amber-50/70 dark:bg-amber-500/10 p-6 text-xs text-slate-800 dark:text-slate-100">
        <div className="flex items-start gap-3">
          <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-[#D97706] dark:text-amber-400" />
          <div>
            <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
              Akses Terbatas untuk Bendahara Pengeluaran Pembantu (BPP)
            </h2>
            <p className="mt-1 leading-relaxed text-slate-600 dark:text-slate-300">
              Verifikasi keabsahan dokumen SPJ, penetapan status pertanggungjawaban transaksi, serta
              pengaturan checklist & tarif pajak hanya dapat dikelola oleh BPP. Silakan gunakan menu{' '}
              <em>Dokumen SPJ</em> untuk mengunggah atau memperbaiki dokumen.
            </p>
          </div>
        </div>
      </div>
    );
  }

  const evaluateTxChecklist = (tx: TransactionRecord) => {
    const rules = spjChecklists.filter(
      (c) =>
        c.is_active &&
        c.expense_category === tx.expense_type &&
        (c.mechanism === 'ALL' || c.mechanism === tx.mechanism),
    );
    const txDocs = documents.filter((d) => d.transaction_id === tx.id);
    const requiredRules = rules.filter((r) => r.is_required);
    let satisfiedRequired = 0;

    for (const r of requiredRules) {
      const dt = docTypeMap.get(r.document_type_id);
      const ok = txDocs.some(
        (d) =>
          isDocumentVerified(d.verification_status) &&
          (d.document_type_id === r.document_type_id ||
            (dt && d.category.toLowerCase() === dt.name.toLowerCase())),
      );
      if (ok) satisfiedRequired += 1;
    }

    return {
      totalDocs: txDocs.length,
      verifiedDocs: txDocs.filter((d) => isDocumentVerified(d.verification_status)).length,
      returnedDocs: txDocs.filter((d) => isDocumentReturned(d.verification_status)).length,
      requiredTotal: requiredRules.length,
      satisfiedRequired,
    };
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

  const handleVerifyDocument = async (e: FormEvent) => {
    e.preventDefault();
    if (!verifyDoc) return;
    setFeedback(null);
    if (isDocumentReturned(verifyDocStatus) && !verifyDocNote.trim()) {
      setFeedback({
        type: 'error',
        text: 'Catatan pemeriksaan wajib diisi saat menandai dokumen TIDAK_SESUAI atau PERLU_PERBAIKAN.',
      });
      return;
    }
    setSubmitting(true);
    try {
      await verifySpjDocumentByBpp(profile, verifyDoc, verifyDocStatus, verifyDocNote);
      await onDataChanged();
      setVerifyDoc(null);
      setVerifyDocNote('');
      setFeedback({
        type: 'success',
        text: `Dokumen ${verifyDoc.file_name} diverifikasi sebagai ${verifyDocStatus}.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal memverifikasi dokumen.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleUpdateTxSpjStatus = async (e: FormEvent) => {
    e.preventDefault();
    if (!spjTxTarget) return;
    setFeedback(null);
    if (spjTxNextStatus === 'DALAM_PERBAIKAN' && !spjTxNote.trim()) {
      setFeedback({
        type: 'error',
        text: 'Catatan perbaikan SPJ wajib diisi saat status ditetapkan DALAM_PERBAIKAN.',
      });
      return;
    }

    setSubmitting(true);
    try {
      await updateTransactionSpjStatusRpc({
        transactionId: spjTxTarget.id,
        spjStatus: spjTxNextStatus,
        note: spjTxNote,
      });
      await onDataChanged();
      setSpjTxTarget(null);
      setSpjTxNote('');
      setFeedback({
        type: 'success',
        text: `Status SPJ transaksi ${spjTxTarget.tx_number} ditetapkan menjadi ${spjTxNextStatus}.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal menetapkan status SPJ transaksi.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleAddCategory = async (e: FormEvent) => {
    e.preventDefault();
    if (!newCatName.trim()) return;
    setSubmitting(true);
    try {
      await createExpenseCategory(profile, { name: newCatName, description: newCatDesc });
      await onDataChanged();
      setNewCatName('');
      setNewCatDesc('');
      setFeedback({ type: 'success', text: 'Kategori belanja baru berhasil ditambahkan.' });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal menambah kategori belanja.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleAddTaxRate = async (e: FormEvent) => {
    e.preventDefault();
    if (!taxCode.trim() || !taxName.trim()) return;
    setSubmitting(true);
    try {
      await upsertTaxRate(profile, {
        code: taxCode,
        name: taxName,
        tax_type: taxType,
        rate_percent: Number(taxRatePct || 0),
        dpp_formula: taxFormula,
        default_expense_category: taxDefaultCat,
        description: '',
        is_active: true,
      });
      await onDataChanged();
      setTaxCode('');
      setTaxName('');
      setFeedback({ type: 'success', text: 'Tarif pajak dinamis berhasil disimpan.' });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal menyimpan tarif pajak.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleAddDocType = async (e: FormEvent) => {
    e.preventDefault();
    if (!dtCode.trim() || !dtName.trim()) return;
    setSubmitting(true);
    try {
      await createDocumentType(profile, {
        code: dtCode,
        name: dtName,
        document_group: dtGroup,
        description: '',
      });
      await onDataChanged();
      setDtCode('');
      setDtName('');
      setFeedback({ type: 'success', text: 'Jenis dokumen SPJ baru berhasil ditambahkan.' });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal menambahkan jenis dokumen.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleAddChecklistRule = async (e: FormEvent) => {
    e.preventDefault();
    if (!ckCategory || !ckDocTypeId) return;
    setSubmitting(true);
    try {
      await upsertSpjChecklistItem(profile, {
        expense_category: ckCategory,
        mechanism: ckMech,
        document_type_id: ckDocTypeId,
        is_required: ckRequired,
        is_active: true,
        notes: '',
      });
      await onDataChanged();
      setFeedback({ type: 'success', text: 'Aturan checklist SPJ berhasil disimpan.' });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal menyimpan checklist SPJ.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="border-b border-slate-200 dark:border-[#2B3052] pb-5">
        <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white">
          Verifikasi SPJ & Pengaturan Master Operasional
        </h2>
        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
          Pemeriksaan dokumen SPJ, penetapan status kelengkapan pertanggungjawaban per transaksi,
          serta konfigurasi dinamis kategori belanja, tarif pajak, dan checklist SPJ.
        </p>
      </div>

      <div className="flex items-start gap-2.5 rounded-xl border border-sky-200 dark:border-sky-500/30 bg-sky-50/70 dark:bg-sky-500/10 px-4 py-3 text-xs text-slate-800 dark:text-slate-100">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#0284C7] dark:text-sky-400" />
        <span>
          <strong>Ketentuan Kepatuhan:</strong> Penetapan status{' '}
          <span className="font-mono font-semibold">LENGKAP_ADMINISTRASI</span> /{' '}
          <span className="font-mono font-semibold">DITUTUP</span> hanya menyatakan kelengkapan
          dokumen digital secara administratif di SMART BENDA dan tetap mengacu pada pemeriksaan
          keabsahan fisik sesuai ketentuan keuangan daerah.
        </span>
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

      {/* Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] p-4">
        <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 dark:bg-[#252A4B] p-1">
          <button
            type="button"
            onClick={() => {
              setTab('documents');
              setPage(1);
            }}
            className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
              tab === 'documents'
                ? 'bg-white dark:bg-[#1D213B] text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            Verifikasi Dokumen ({documents.length})
          </button>
          <button
            type="button"
            onClick={() => {
              setTab('transactions');
              setPage(1);
            }}
            className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
              tab === 'transactions'
                ? 'bg-white dark:bg-[#1D213B] text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            Status SPJ per Transaksi ({filteredTxs.length})
          </button>
          <button
            type="button"
            onClick={() => {
              setTab('masters');
              setPage(1);
            }}
            className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
              tab === 'masters'
                ? 'bg-white dark:bg-[#1D213B] text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            Master Kategori, Tarif Pajak & Checklist
          </button>
        </div>

        {tab !== 'masters' && (
          <div className="flex flex-wrap items-center gap-2">
            {tab === 'documents' && (
              <select
                value={docStatusFilter}
                onChange={(e) => {
                  setDocStatusFilter(e.target.value as 'all' | DocumentVerificationStatus);
                  setPage(1);
                }}
                className="rounded-lg border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] px-3 py-2 text-xs text-slate-700 dark:text-slate-200 outline-hidden"
              >
                <option value="all">Semua Status</option>
                <option value="MENUNGGU">MENUNGGU</option>
                <option value="LENGKAP">LENGKAP</option>
                <option value="PERLU_PERBAIKAN">PERLU_PERBAIKAN</option>
                <option value="TIDAK_SESUAI">TIDAK_SESUAI</option>
              </select>
            )}
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                placeholder="Cari dokumen atau transaksi..."
                className="w-60 rounded-lg border border-slate-200 dark:border-[#2B3052] bg-slate-50 dark:bg-[#171A30] py-2 pr-3 pl-9 text-xs text-slate-900 dark:text-white outline-hidden focus:border-[#0284C7] focus:bg-white"
              />
            </div>
          </div>
        )}
      </div>

      {/* TAB 1: VERIFIKASI DOKUMEN */}
      {tab === 'documents' && (
        <div className="overflow-hidden rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B]">
          {filteredDocs.length === 0 ? (
            <div className="px-6 py-12 text-center text-xs text-slate-500 dark:text-slate-400">
              Tidak ada dokumen SPJ sesuai filter saat ini.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-[#2B3052] bg-slate-50 dark:bg-[#171A30] text-xs font-semibold text-slate-600 dark:text-slate-300">
                    <th className="px-6 py-3">Dokumen & Kelompok</th>
                    <th className="px-4 py-3">Subkegiatan & Transaksi</th>
                    <th className="px-4 py-3">Pengunggah</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-6 py-3 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-[#272D4F]">
                  {paginatedDocs.map((doc) => {
                    const sub = subMap.get(doc.sub_activity_id);
                    const tx = doc.transaction_id ? txMap.get(doc.transaction_id) : undefined;
                    const uploader = profileMap.get(doc.uploaded_by);
                    return (
                      <tr key={doc.id} className="hover:bg-slate-50/70 dark:hover:bg-[#242847]/70">
                        <td className="px-6 py-3.5 align-top">
                          <div className="text-xs font-semibold text-slate-900 dark:text-white">
                            {doc.file_name} (v{doc.version_number ?? 1})
                          </div>
                          <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                            {doc.document_group ?? 'Dokumen Pembayaran'} · {doc.category}
                          </div>
                        </td>
                        <td className="px-4 py-3.5 align-top text-xs text-slate-700 dark:text-slate-200">
                          <div>{sub ? `${sub.code} · ${sub.name}` : '-'}</div>
                          {tx && (
                            <div className="font-mono text-[11px] text-[#0284C7] dark:text-sky-400">
                              {tx.tx_number}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3.5 align-top text-xs text-slate-700 dark:text-slate-200">
                          {uploader?.full_name ?? '-'}
                        </td>
                        <td className="px-4 py-3.5 align-top text-xs">
                          <span
                            className={`font-semibold ${
                              isDocumentVerified(doc.verification_status)
                                ? 'text-[#0D9488] dark:text-teal-400'
                                : isDocumentReturned(doc.verification_status)
                                  ? 'text-[#D97706] dark:text-amber-400'
                                  : 'text-[#0284C7] dark:text-sky-400'
                            }`}
                          >
                            {doc.verification_status}
                          </span>
                          {doc.verifier_note && (
                            <div className="mt-0.5 text-[11px] text-slate-600 dark:text-slate-300">
                              {doc.verifier_note}
                            </div>
                          )}
                        </td>
                        <td className="px-6 py-3.5 align-top text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => void handleViewDoc(doc)}
                              className="inline-flex items-center gap-1 rounded-md border border-slate-200 dark:border-[#2B3052] px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#2A2F54]"
                            >
                              <Eye className="h-3 w-3" />
                              <span>Lihat</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setVerifyDoc(doc);
                                setVerifyDocStatus('LENGKAP');
                                setVerifyDocNote(doc.verifier_note ?? '');
                              }}
                              className="inline-flex items-center gap-1 rounded-md bg-[#0F2544] dark:bg-[#7C3AED] px-2.5 py-1.5 text-xs font-medium text-white hover:bg-[#16335B] dark:hover:bg-[#6D28D9]"
                            >
                              <ClipboardCheck className="h-3 w-3" />
                              <span>Periksa</span>
                            </button>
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
            totalItems={filteredDocs.length}
            pageSize={PAGE_SIZE}
            onPageChange={setPage}
          />
        </div>
      )}

      {/* TAB 2: STATUS PERTANGGUNGJAWABAN TRANSAKSI */}
      {tab === 'transactions' && (
        <div className="overflow-hidden rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B]">
          {filteredTxs.length === 0 ? (
            <div className="px-6 py-12 text-center text-xs text-slate-500 dark:text-slate-400">
              Belum ada transaksi aktif untuk dievaluasi kelengkapan SPJ.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-[#2B3052] bg-slate-50 dark:bg-[#171A30] text-xs font-semibold text-slate-600 dark:text-slate-300">
                    <th className="px-6 py-3">No. Transaksi & Tgl</th>
                    <th className="px-4 py-3">Uraian & Kategori</th>
                    <th className="px-4 py-3">Checklist Dokumen</th>
                    <th className="px-4 py-3">Status SPJ Transaksi</th>
                    <th className="px-4 py-3 text-right">Nilai</th>
                    <th className="px-6 py-3 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-[#272D4F]">
                  {paginatedTxs.map((tx) => {
                    const stats = evaluateTxChecklist(tx);
                    const spjStatus = tx.spj_status ?? 'BELUM_LENGKAP';
                    return (
                      <tr key={tx.id} className="hover:bg-slate-50/70 dark:hover:bg-[#242847]/70">
                        <td className="px-6 py-3.5 align-top whitespace-nowrap">
                          <div className="font-mono text-xs font-semibold text-[#0F2544] dark:text-violet-300">
                            {tx.tx_number}
                          </div>
                          <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                            {formatDateID(tx.tx_date)} · {tx.mechanism}
                          </div>
                        </td>
                        <td className="px-4 py-3.5 align-top">
                          <div className="text-xs font-semibold text-slate-900 dark:text-white">
                            {tx.description}
                          </div>
                          <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                            Kategori: {tx.expense_type} · Bayar: {tx.payment_status ?? 'BELUM_DIBAYAR'}
                          </div>
                          {tx.spj_note && (
                            <div className="mt-1 text-[11px] text-[#D97706] dark:text-amber-400">
                              Catatan SPJ: {tx.spj_note}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3.5 align-top text-xs">
                          <div className="font-mono font-semibold text-slate-800 dark:text-slate-100 tabular-nums">
                            {stats.satisfiedRequired} / {stats.requiredTotal} syarat wajib lengkap
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">
                            Total file: {stats.totalDocs} ({stats.verifiedDocs} sah
                            {stats.returnedDocs > 0 ? `, ${stats.returnedDocs} revisi` : ''})
                          </div>
                        </td>
                        <td className="px-4 py-3.5 align-top text-xs whitespace-nowrap">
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
                        <td className="px-4 py-3.5 align-top text-right font-mono text-xs font-semibold text-slate-900 dark:text-white tabular-nums whitespace-nowrap">
                          {formatRupiah(tx.gross_amount)}
                        </td>
                        <td className="px-6 py-3.5 align-top text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => {
                              setSpjTxTarget(tx);
                              setSpjTxNextStatus(tx.spj_status ?? 'LENGKAP_ADMINISTRASI');
                              setSpjTxNote(tx.spj_note ?? '');
                            }}
                            className="inline-flex items-center gap-1.5 rounded-md bg-[#0F2544] dark:bg-[#7C3AED] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#16335B] dark:hover:bg-[#6D28D9]"
                          >
                            <FileCheck2 className="h-3.5 w-3.5" />
                            <span>Tetapkan Status SPJ</span>
                          </button>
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
            totalItems={filteredTxs.length}
            pageSize={PAGE_SIZE}
            onPageChange={setPage}
          />
        </div>
      )}

      {/* TAB 3: PENGATURAN MASTER KATEGORI, PAJAK & CHECKLIST */}
      {tab === 'masters' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          {/* Master Kategori Belanja */}
          <div className="rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] p-5 space-y-4">
            <div>
              <h3 className="font-display text-sm font-bold text-slate-900 dark:text-white">
                Master Kategori Belanja Dinamis
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Digunakan pada form transaksi dan aturan checklist SPJ.
              </p>
            </div>
            <form onSubmit={handleAddCategory} className="flex flex-wrap gap-2">
              <input
                type="text"
                required
                value={newCatName}
                onChange={(e) => setNewCatName(e.target.value)}
                placeholder="Nama kategori belanja"
                className="min-w-[160px] flex-1 rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-1.5 text-xs outline-hidden focus:border-[#0284C7]"
              />
              <input
                type="text"
                value={newCatDesc}
                onChange={(e) => setNewCatDesc(e.target.value)}
                placeholder="Deskripsi singkat"
                className="min-w-[140px] flex-1 rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-1.5 text-xs outline-hidden focus:border-[#0284C7]"
              />
              <button
                type="submit"
                disabled={submitting}
                className="inline-flex items-center gap-1 rounded-lg bg-[#0284C7] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#0369A1]"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Tambah</span>
              </button>
            </form>
            <div className="max-h-48 overflow-y-auto divide-y divide-slate-100 dark:divide-[#272D4F] rounded-lg border border-slate-200 dark:border-[#2B3052]">
              {expenseCategories.map((c) => (
                <div key={c.id} className="px-3 py-2 text-xs">
                  <div className="font-medium text-slate-900 dark:text-white">{c.name}</div>
                  {c.description && <div className="text-[11px] text-slate-500 dark:text-slate-400">{c.description}</div>}
                </div>
              ))}
            </div>
          </div>

          {/* Master Tarif Pajak Dinamis */}
          <div className="rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] p-5 space-y-4">
            <div>
              <h3 className="font-display text-sm font-bold text-slate-900 dark:text-white">
                Master Tarif Pajak (Tidak Terkunci di Frontend)
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Atur tarif PPh/PPN & rumus DPP sesuai ketentuan perpajakan berlaku.
              </p>
            </div>
            <form onSubmit={handleAddTaxRate} className="grid grid-cols-2 gap-2">
              <input
                type="text"
                required
                value={taxCode}
                onChange={(e) => setTaxCode(e.target.value)}
                placeholder="Kode (mis. PPH23_2)"
                className="rounded-lg border border-slate-200 dark:border-[#2B3052] px-2.5 py-1.5 font-mono text-xs outline-hidden"
              />
              <input
                type="text"
                required
                value={taxName}
                onChange={(e) => setTaxName(e.target.value)}
                placeholder="Nama tarif"
                className="rounded-lg border border-slate-200 dark:border-[#2B3052] px-2.5 py-1.5 text-xs outline-hidden"
              />
              <input
                type="text"
                required
                value={taxType}
                onChange={(e) => setTaxType(e.target.value)}
                placeholder="Jenis (PPh 21/22/23/PPN)"
                className="rounded-lg border border-slate-200 dark:border-[#2B3052] px-2.5 py-1.5 text-xs outline-hidden"
              />
              <input
                type="number"
                step="0.01"
                min={0}
                max={100}
                required
                value={taxRatePct}
                onChange={(e) => setTaxRatePct(e.target.value)}
                placeholder="Tarif %"
                className="rounded-lg border border-slate-200 dark:border-[#2B3052] px-2.5 py-1.5 font-mono text-xs outline-hidden"
              />
              <select
                value={taxFormula}
                onChange={(e) => setTaxFormula(e.target.value as TaxDppFormula)}
                className="rounded-lg border border-slate-200 dark:border-[#2B3052] px-2.5 py-1.5 text-xs outline-hidden"
              >
                <option value="BRUTO">Basis: Nilai Bruto</option>
                <option value="DPP_PPN_11_12">Basis: DPP Nilai Lain (11/12 · PMK 131/2024)</option>
                <option value="MANUAL">Basis: Input Manual</option>
              </select>
              <button
                type="submit"
                disabled={submitting}
                className="inline-flex items-center justify-center gap-1 rounded-lg bg-[#0F2544] dark:bg-[#7C3AED] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#16335B] dark:hover:bg-[#6D28D9]"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Simpan Tarif</span>
              </button>
            </form>
            <div className="max-h-48 overflow-y-auto divide-y divide-slate-100 dark:divide-[#272D4F] rounded-lg border border-slate-200 dark:border-[#2B3052]">
              {taxRates.map((tr) => (
                <div
                  key={tr.id}
                  className="flex items-center justify-between gap-2 px-3 py-2 text-xs"
                >
                  <div>
                    <span className="font-mono font-semibold text-[#0F2544] dark:text-violet-300">{tr.code}</span> ·{' '}
                    {tr.name}
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      {tr.tax_type} · {tr.dpp_formula}
                    </div>
                  </div>
                  <span className="font-mono font-bold text-[#0284C7] dark:text-sky-400">{tr.rate_percent}%</span>
                </div>
              ))}
            </div>
          </div>

          {/* Master Jenis Dokumen */}
          <div className="rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] p-5 space-y-4">
            <div>
              <h3 className="font-display text-sm font-bold text-slate-900 dark:text-white">
                Master Jenis Dokumen SPJ
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Dikelompokkan menjadi Dokumen Pengajuan, Pelaksanaan, Pembayaran, dan
                Pertanggungjawaban.
              </p>
            </div>
            <form onSubmit={handleAddDocType} className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              <input
                type="text"
                required
                value={dtCode}
                onChange={(e) => setDtCode(e.target.value)}
                placeholder="Kode (mis. SPPD)"
                className="rounded-lg border border-slate-200 dark:border-[#2B3052] px-2.5 py-1.5 font-mono text-xs outline-hidden"
              />
              <input
                type="text"
                required
                value={dtName}
                onChange={(e) => setDtName(e.target.value)}
                placeholder="Nama dokumen"
                className="rounded-lg border border-slate-200 dark:border-[#2B3052] px-2.5 py-1.5 text-xs outline-hidden"
              />
              <select
                value={dtGroup}
                onChange={(e) => setDtGroup(e.target.value as DocumentGroupName)}
                className="rounded-lg border border-slate-200 dark:border-[#2B3052] px-2.5 py-1.5 text-xs outline-hidden"
              >
                <option value="Dokumen Pengajuan">Dokumen Pengajuan</option>
                <option value="Dokumen Pelaksanaan">Dokumen Pelaksanaan</option>
                <option value="Dokumen Pembayaran">Dokumen Pembayaran</option>
                <option value="Dokumen Pertanggungjawaban">Dokumen Pertanggungjawaban</option>
              </select>
              <button
                type="submit"
                disabled={submitting}
                className="sm:col-span-3 inline-flex items-center justify-center gap-1 rounded-lg bg-[#0284C7] px-3 py-1.5 text-xs font-medium text-white"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Tambah Jenis Dokumen</span>
              </button>
            </form>
            <div className="max-h-48 overflow-y-auto divide-y divide-slate-100 dark:divide-[#272D4F] rounded-lg border border-slate-200 dark:border-[#2B3052]">
              {documentTypes.map((dt) => (
                <div key={dt.id} className="px-3 py-2 text-xs">
                  <span className="font-mono font-semibold text-[#0F2544] dark:text-violet-300">{dt.code}</span> ·{' '}
                  {dt.name}
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">{dt.document_group}</div>
                </div>
              ))}
            </div>
          </div>

          {/* Checklist SPJ per Kategori & Mekanisme */}
          <div className="rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] p-5 space-y-4">
            <div>
              <h3 className="font-display text-sm font-bold text-slate-900 dark:text-white">
                Checklist Dokumen per Kategori & Mekanisme
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Menentukan dokumen wajib dan opsional pada setiap jenis belanja.
              </p>
            </div>
            <form onSubmit={handleAddChecklistRule} className="grid grid-cols-2 gap-2">
              <select
                value={ckCategory}
                onChange={(e) => setCkCategory(e.target.value)}
                className="rounded-lg border border-slate-200 dark:border-[#2B3052] px-2.5 py-1.5 text-xs outline-hidden"
              >
                {expenseCategories.map((c) => (
                  <option key={c.id} value={c.name}>
                    {c.name}
                  </option>
                ))}
              </select>
              <select
                value={ckMech}
                onChange={(e) => setCkMech(e.target.value as 'ALL' | PaymentMechanism)}
                className="rounded-lg border border-slate-200 dark:border-[#2B3052] px-2.5 py-1.5 text-xs outline-hidden"
              >
                <option value="ALL">Semua Mekanisme</option>
                <option value="UP/GU">UP / GU</option>
                <option value="TU">TU</option>
                <option value="LS">LS</option>
              </select>
              <select
                value={ckDocTypeId}
                onChange={(e) => setCkDocTypeId(e.target.value)}
                className="rounded-lg border border-slate-200 dark:border-[#2B3052] px-2.5 py-1.5 text-xs outline-hidden"
              >
                {documentTypes.map((dt) => (
                  <option key={dt.id} value={dt.id}>
                    {dt.name}
                  </option>
                ))}
              </select>
              <select
                value={ckRequired ? 'required' : 'optional'}
                onChange={(e) => setCkRequired(e.target.value === 'required')}
                className="rounded-lg border border-slate-200 dark:border-[#2B3052] px-2.5 py-1.5 text-xs outline-hidden"
              >
                <option value="required">Dokumen Wajib</option>
                <option value="optional">Dokumen Opsional</option>
              </select>
              <button
                type="submit"
                disabled={submitting}
                className="col-span-2 inline-flex items-center justify-center gap-1 rounded-lg bg-[#0F2544] dark:bg-[#7C3AED] px-3 py-1.5 text-xs font-medium text-white"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Simpan Aturan Checklist</span>
              </button>
            </form>
            <div className="max-h-48 overflow-y-auto divide-y divide-slate-100 dark:divide-[#272D4F] rounded-lg border border-slate-200 dark:border-[#2B3052]">
              {spjChecklists.map((item) => {
                const dt = docTypeMap.get(item.document_type_id);
                return (
                  <div
                    key={item.id}
                    className="flex items-center justify-between gap-2 px-3 py-2 text-xs"
                  >
                    <div>
                      <div className="font-medium text-slate-900 dark:text-white">
                        {item.expense_category} ({item.mechanism}) → {dt?.name ?? '-'}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        {item.is_required ? 'Wajib' : 'Opsional'}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={async () => {
                        setSubmitting(true);
                        try {
                          await deleteSpjChecklistItem(profile, item);
                          await onDataChanged();
                        } finally {
                          setSubmitting(false);
                        }
                      }}
                      className="rounded p-1 text-slate-400 hover:bg-red-50 dark:hover:bg-rose-500/15 hover:text-red-600"
                      aria-label="Hapus aturan"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* MODAL VERIFIKASI DOKUMEN */}
      {verifyDoc && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] p-6 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-[#272D4F] pb-3">
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                Verifikasi Dokumen SPJ
              </h3>
              <button
                type="button"
                onClick={() => setVerifyDoc(null)}
                className="rounded-md p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleVerifyDocument} className="mt-4 space-y-4">
              <div className="rounded-lg bg-slate-50 dark:bg-[#171A30] p-3 text-xs">
                <div className="font-semibold text-slate-900 dark:text-white">{verifyDoc.file_name}</div>
                <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">{verifyDoc.category}</div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
                  Hasil Verifikasi BPP
                </label>
                <select
                  value={verifyDocStatus}
                  onChange={(e) => setVerifyDocStatus(e.target.value as DocumentVerificationStatus)}
                  className="mt-1.5 w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 text-xs outline-hidden focus:border-[#0284C7]"
                >
                  <option value="LENGKAP">LENGKAP — Dokumen Sah & Sesuai</option>
                  <option value="PERLU_PERBAIKAN">
                    PERLU_PERBAIKAN — Wajib Direvisi PPTK
                  </option>
                  <option value="TIDAK_SESUAI">TIDAK_SESUAI — Dokumen Tidak Valid</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
                  Catatan Pemeriksaan
                </label>
                <textarea
                  rows={3}
                  value={verifyDocNote}
                  onChange={(e) => setVerifyDocNote(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 text-xs outline-hidden focus:border-[#0284C7]"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setVerifyDoc(null)}
                  className="rounded-lg border border-slate-200 dark:border-[#2B3052] px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-200"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="rounded-lg bg-[#0F2544] dark:bg-[#7C3AED] px-4 py-2 text-xs font-medium text-white"
                >
                  {submitting ? 'Menyimpan...' : 'Simpan'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL PENETAPAN STATUS SPJ TRANSAKSI */}
      {spjTxTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] p-6 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-[#272D4F] pb-3">
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                Tetapkan Status SPJ Transaksi
              </h3>
              <button
                type="button"
                onClick={() => setSpjTxTarget(null)}
                className="rounded-md p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleUpdateTxSpjStatus} className="mt-4 space-y-4">
              <div className="rounded-lg bg-slate-50 dark:bg-[#171A30] p-3 text-xs">
                <div className="font-mono font-semibold text-[#0F2544] dark:text-violet-300">
                  {spjTxTarget.tx_number}
                </div>
                <div className="mt-0.5 text-slate-800 dark:text-slate-100">{spjTxTarget.description}</div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
                  Status Pertanggungjawaban Transaksi
                </label>
                <select
                  value={spjTxNextStatus}
                  onChange={(e) => setSpjTxNextStatus(e.target.value as TransactionSpjStatus)}
                  className="mt-1.5 w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 text-xs outline-hidden focus:border-[#0284C7]"
                >
                  <option value="BELUM_LENGKAP">BELUM_LENGKAP</option>
                  <option value="MENUNGGU_PEMERIKSAAN">MENUNGGU_PEMERIKSAAN</option>
                  <option value="DALAM_PERBAIKAN">DALAM_PERBAIKAN (Kembalikan ke PPTK)</option>
                  <option value="LENGKAP_ADMINISTRASI">
                    LENGKAP_ADMINISTRASI (Memenuhi Checklist Digital)
                  </option>
                  <option value="DITUTUP">DITUTUP (SPJ Selesai & Siap Tahap Pembukuan)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
                  Catatan Kelengkapan SPJ
                </label>
                <textarea
                  rows={3}
                  value={spjTxNote}
                  onChange={(e) => setSpjTxNote(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 text-xs outline-hidden focus:border-[#0284C7]"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setSpjTxTarget(null)}
                  className="rounded-lg border border-slate-200 dark:border-[#2B3052] px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-200"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="rounded-lg bg-[#0D9488] px-4 py-2 text-xs font-medium text-white hover:bg-teal-700"
                >
                  {submitting ? 'Menyimpan...' : 'Tetapkan Status SPJ'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* PREVIEW SIGNED URL */}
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
                <p className="text-[11px] text-slate-500 dark:text-slate-400">Signed URL Privat · {previewDoc.doc.category}</p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleDownloadDoc(previewDoc.doc)}
                  className="inline-flex items-center gap-1 rounded-lg bg-[#0284C7] px-3 py-1.5 text-xs font-medium text-white"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Unduh</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewDoc(null)}
                  className="rounded-lg border border-slate-200 dark:border-[#2B3052] p-1.5 text-slate-500 dark:text-slate-400"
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
                    Unduh file untuk membuka dokumen DOCX/XLSX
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
