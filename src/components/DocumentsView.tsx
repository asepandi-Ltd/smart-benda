import { useMemo, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  Eye,
  FileText,
  History,
  Info,
  RefreshCw,
  Search,
  ShieldCheck,
  Upload,
  X,
} from 'lucide-react';
import { isDocumentReturned, isDocumentVerified } from '../lib/budgetCalculations.ts';
import { formatDateTimeID } from '../lib/format.ts';
import {
  createPrivateSignedUrl,
  replaceReturnedSpjDocument,
  uploadSpjDocument,
  validateSpjFile,
  verifySpjDocumentByBpp,
} from '../services/documentService.ts';
import type {
  DocumentCategory,
  DocumentGroupName,
  DocumentTypeItem,
  DocumentVerificationStatus,
  ExpenseProposal,
  Profile,
  SpjChecklistItem,
  SpjDocument,
  SubActivityItem,
  TransactionRecord,
} from '../types/smartbpp.ts';
import { Pagination } from './Pagination.tsx';

interface DocumentsViewProps {
  profile: Profile;
  subActivities: SubActivityItem[];
  transactions: TransactionRecord[];
  expenseProposals: ExpenseProposal[];
  documents: SpjDocument[];
  documentTypes: DocumentTypeItem[];
  spjChecklists: SpjChecklistItem[];
  profiles: Profile[];
  onDataChanged: () => Promise<void>;
}

const PAGE_SIZE = 8;

const FALLBACK_DOC_GROUPS: DocumentGroupName[] = [
  'Dokumen Pengajuan',
  'Dokumen Pelaksanaan',
  'Dokumen Pembayaran',
  'Dokumen Pertanggungjawaban',
];

function formatFileSize(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${bytes} B`;
}

export function DocumentsView({
  profile,
  subActivities,
  transactions,
  expenseProposals,
  documents,
  documentTypes,
  spjChecklists,
  profiles,
  onDataChanged,
}: DocumentsViewProps) {
  const isBpp = profile.role === 'BPP';

  const [search, setSearch] = useState('');
  const [filterGroup, setFilterGroup] = useState<'all' | DocumentGroupName>('all');
  const [filterTxId, setFilterTxId] = useState<string>('all');
  const [filterStatus, setFilterStatus] = useState<'all' | DocumentVerificationStatus>('all');
  const [page, setPage] = useState(1);
  const [expandedHistoryId, setExpandedHistoryId] = useState<string | null>(null);

  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null,
  );
  const [submitting, setSubmitting] = useState(false);

  // Modal Upload / Perbaiki Dokumen
  const [uploadOpen, setUploadOpen] = useState(false);
  const [replacingDoc, setReplacingDoc] = useState<SpjDocument | null>(null);
  const [docSubId, setDocSubId] = useState('');
  const [docTxId, setDocTxId] = useState('');
  const [docProposalId, setDocProposalId] = useState('');
  const [docTypeId, setDocTypeId] = useState('');
  const [docCategory, setDocCategory] = useState<DocumentCategory>('Kuitansi');
  const [docGroup, setDocGroup] = useState<DocumentGroupName>('Dokumen Pembayaran');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);

  // Modal Preview Signed URL
  const [previewDoc, setPreviewDoc] = useState<{
    doc: SpjDocument;
    signedUrl: string;
  } | null>(null);

  // Modal Verifikasi BPP
  const [verifyDoc, setVerifyDoc] = useState<SpjDocument | null>(null);
  const [verifyStatus, setVerifyStatus] = useState<DocumentVerificationStatus>('LENGKAP');
  const [verifyNote, setVerifyNote] = useState('');

  const subMap = useMemo(() => new Map(subActivities.map((s) => [s.id, s])), [subActivities]);
  const txMap = useMemo(() => new Map(transactions.map((t) => [t.id, t])), [transactions]);
  const propMap = useMemo(
    () => new Map(expenseProposals.map((p) => [p.id, p])),
    [expenseProposals],
  );
  const profileMap = useMemo(() => new Map(profiles.map((p) => [p.id, p])), [profiles]);
  const docTypeMap = useMemo(
    () => new Map(documentTypes.map((dt) => [dt.id, dt])),
    [documentTypes],
  );

  const activeDocTypes = useMemo(
    () => documentTypes.filter((dt) => dt.is_active),
    [documentTypes],
  );

  const selectedTxForChecklist = filterTxId !== 'all' ? txMap.get(filterTxId) : undefined;
  const txChecklistEvaluation = useMemo(() => {
    if (!selectedTxForChecklist) return [];
    const rules = spjChecklists.filter(
      (c) =>
        c.is_active &&
        c.expense_category === selectedTxForChecklist.expense_type &&
        (c.mechanism === 'ALL' || c.mechanism === selectedTxForChecklist.mechanism),
    );
    const txDocs = documents.filter((d) => d.transaction_id === selectedTxForChecklist.id);
    return rules.map((rule) => {
      const dt = docTypeMap.get(rule.document_type_id);
      const matched = txDocs.filter(
        (d) =>
          d.document_type_id === rule.document_type_id ||
          (dt && d.category.toLowerCase() === dt.name.toLowerCase()),
      );
      const hasVerified = matched.some((d) => isDocumentVerified(d.verification_status));
      const hasPending = matched.some((d) => d.verification_status === 'MENUNGGU');
      const hasReturned = matched.some((d) => isDocumentReturned(d.verification_status));
      return {
        rule,
        docType: dt,
        matched,
        state: hasVerified
          ? 'LENGKAP'
          : hasPending
            ? 'MENUNGGU'
            : hasReturned
              ? 'PERLU_PERBAIKAN'
              : 'BELUM_ADA',
      };
    });
  }, [selectedTxForChecklist, spjChecklists, documents, docTypeMap]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return documents.filter((d) => {
      if (filterGroup !== 'all' && (d.document_group ?? 'Dokumen Pembayaran') !== filterGroup) {
        return false;
      }
      if (filterTxId !== 'all' && d.transaction_id !== filterTxId) return false;
      if (filterStatus !== 'all' && d.verification_status !== filterStatus) return false;
      if (!q) return true;
      return (
        d.file_name.toLowerCase().includes(q) ||
        d.category.toLowerCase().includes(q) ||
        (d.verifier_note ?? '').toLowerCase().includes(q)
      );
    });
  }, [documents, filterGroup, filterTxId, filterStatus, search]);

  const paginated = useMemo(
    () => filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE),
    [filtered, page],
  );

  const openUploadModal = (presetTx?: TransactionRecord) => {
    const firstType = activeDocTypes[0];
    setReplacingDoc(null);
    setDocSubId(presetTx?.sub_activity_id ?? subActivities[0]?.id ?? '');
    setDocTxId(presetTx?.id ?? (filterTxId !== 'all' ? filterTxId : ''));
    setDocProposalId(presetTx?.proposal_id ?? '');
    setDocTypeId(firstType?.id ?? '');
    setDocCategory(firstType?.name ?? 'Kuitansi');
    setDocGroup(firstType?.document_group ?? 'Dokumen Pembayaran');
    setSelectedFile(null);
    setUploadOpen(true);
  };

  const openReplaceModal = (doc: SpjDocument) => {
    setReplacingDoc(doc);
    setDocSubId(doc.sub_activity_id);
    setDocTxId(doc.transaction_id ?? '');
    setDocProposalId(doc.proposal_id ?? '');
    setDocTypeId(doc.document_type_id ?? '');
    setDocCategory(doc.category);
    setDocGroup((doc.document_group as DocumentGroupName) || 'Dokumen Pembayaran');
    setSelectedFile(null);
    setUploadOpen(true);
  };

  const handleUploadSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    if (!selectedFile) {
      setFeedback({ type: 'error', text: 'Pilih file dokumen terlebih dahulu.' });
      return;
    }
    const errMsg = validateSpjFile(selectedFile);
    if (errMsg) {
      setFeedback({ type: 'error', text: errMsg });
      return;
    }
    if (!replacingDoc && !docSubId) {
      setFeedback({ type: 'error', text: 'Pilih Subkegiatan terkait terlebih dahulu.' });
      return;
    }

    setSubmitting(true);
    try {
      if (replacingDoc) {
        const updated = await replaceReturnedSpjDocument(profile, replacingDoc, selectedFile);
        setFeedback({
          type: 'success',
          text: `Revisi v${updated.version_number ?? 2} (${selectedFile.name}) berhasil diunggah ke bucket privat spj-documents.`,
        });
      } else {
        await uploadSpjDocument(profile, {
          file: selectedFile,
          subActivityId: docSubId,
          transactionId: docTxId || null,
          proposalId: docProposalId || null,
          documentTypeId: docTypeId || null,
          documentGroup: docGroup,
          category: docCategory,
        });
        setFeedback({
          type: 'success',
          text: `Dokumen ${selectedFile.name} berhasil diunggah ke bucket privat spj-documents.`,
        });
      }
      await onDataChanged();
      setUploadOpen(false);
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal mengunggah dokumen SPJ.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handlePreview = async (doc: SpjDocument) => {
    setFeedback(null);
    setSubmitting(true);
    try {
      const signedUrl = await createPrivateSignedUrl(doc.storage_path, 120);
      setPreviewDoc({ doc, signedUrl });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal membuat signed URL preview.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleDownloadPath = async (storagePath: string, fileName: string) => {
    setFeedback(null);
    setSubmitting(true);
    try {
      const signedUrl = await createPrivateSignedUrl(storagePath, 120);
      const link = document.createElement('a');
      link.href = signedUrl;
      link.download = fileName;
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

  const handleVerifySubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!verifyDoc) return;
    setFeedback(null);
    if (isDocumentReturned(verifyStatus) && !verifyNote.trim()) {
      setFeedback({
        type: 'error',
        text: 'Catatan perbaikan wajib diisi saat menandai dokumen tidak sesuai / perlu perbaikan.',
      });
      return;
    }

    setSubmitting(true);
    try {
      await verifySpjDocumentByBpp(profile, verifyDoc, verifyStatus, verifyNote);
      await onDataChanged();
      setVerifyDoc(null);
      setVerifyNote('');
      setFeedback({
        type: 'success',
        text: `Status dokumen ${verifyDoc.file_name} diperbarui menjadi ${verifyStatus}.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal memperbarui status verifikasi dokumen.',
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
            Dokumen SPJ (Bucket Privat spj-documents)
          </h2>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Unggah bukti PDF, Gambar (JPG/PNG/WEBP), DOCX, atau XLSX maks 10 MB per file, pantau
            riwayat revisi versi, dan lengkapi checklist SPJ per transaksi.
          </p>
        </div>

        <button
          type="button"
          onClick={() => openUploadModal()}
          disabled={subActivities.length === 0}
          className="inline-flex items-center gap-1.5 rounded-lg bg-[#0284C7] px-4 py-2.5 text-xs font-medium text-white transition-colors hover:bg-[#0369A1] disabled:opacity-50 whitespace-nowrap shrink-0"
        >
          <Upload className="h-3.5 w-3.5" />
          <span>Unggah Dokumen SPJ</span>
        </button>
      </div>

      <div className="flex items-start gap-2.5 rounded-xl border border-sky-200 dark:border-sky-500/30 bg-sky-50/70 dark:bg-sky-500/10 px-4 py-3 text-xs text-slate-800 dark:text-slate-100">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#0284C7] dark:text-sky-400" />
        <span>
          <strong>Penting:</strong> Unggah file tidak otomatis menjadikan SPJ sah atau lengkap. BPP
          tetap memeriksa keabsahan dan menetapkan status pertanggungjawaban transaksi pada menu{' '}
          <em>Verifikasi SPJ</em>.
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

      {/* Filter & Search */}
      <div className="space-y-3 rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] p-4">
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
              placeholder="Cari nama file, kategori, atau catatan..."
              className="w-64 rounded-lg border border-slate-200 dark:border-[#2B3052] bg-slate-50 dark:bg-[#171A30] py-2 pr-3 pl-9 text-xs text-slate-900 dark:text-white outline-hidden focus:border-[#0284C7] focus:bg-white"
            />
          </div>

          <select
            value={filterGroup}
            onChange={(e) => {
              setFilterGroup(e.target.value as 'all' | DocumentGroupName);
              setPage(1);
            }}
            className="rounded-lg border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] px-3 py-2 text-xs text-slate-700 dark:text-slate-200 outline-hidden"
          >
            <option value="all">Semua Kelompok Dokumen</option>
            {FALLBACK_DOC_GROUPS.map((g) => (
              <option key={g} value={g}>
                {g}
              </option>
            ))}
          </select>

          <select
            value={filterTxId}
            onChange={(e) => {
              setFilterTxId(e.target.value);
              setPage(1);
            }}
            className="max-w-xs rounded-lg border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] px-3 py-2 text-xs text-slate-700 dark:text-slate-200 outline-hidden"
          >
            <option value="all">Semua Transaksi (Lihat Checklist per Transaksi)</option>
            {transactions.map((t) => (
              <option key={t.id} value={t.id}>
                {t.tx_number} · {t.description}
              </option>
            ))}
          </select>

          <select
            value={filterStatus}
            onChange={(e) => {
              setFilterStatus(e.target.value as 'all' | DocumentVerificationStatus);
              setPage(1);
            }}
            className="rounded-lg border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] px-3 py-2 text-xs text-slate-700 dark:text-slate-200 outline-hidden"
          >
            <option value="all">Semua Status Verifikasi</option>
            <option value="MENUNGGU">MENUNGGU</option>
            <option value="LENGKAP">LENGKAP</option>
            <option value="TIDAK_SESUAI">TIDAK_SESUAI</option>
            <option value="PERLU_PERBAIKAN">PERLU_PERBAIKAN</option>
            <option value="TERVERIFIKASI">TERVERIFIKASI (Lama)</option>
            <option value="DIKEMBALIKAN">DIKEMBALIKAN (Lama)</option>
          </select>
        </div>

        {/* Checklist Dinamis saat Transaksi Dipilih */}
        {selectedTxForChecklist && (
          <div className="rounded-lg border border-slate-200 dark:border-[#2B3052] bg-slate-50 dark:bg-[#171A30] p-3.5 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-[#2B3052] pb-2">
              <div>
                <span className="font-semibold text-[#0F2544] dark:text-violet-300">
                  Checklist Kelengkapan SPJ: {selectedTxForChecklist.tx_number}
                </span>
                <span className="ml-2 text-[11px] text-slate-500 dark:text-slate-400">
                  ({selectedTxForChecklist.expense_type} · {selectedTxForChecklist.mechanism})
                </span>
              </div>
              <button
                type="button"
                onClick={() => openUploadModal(selectedTxForChecklist)}
                className="text-[11px] font-medium text-[#0284C7] dark:text-sky-400 hover:underline"
              >
                + Unggah ke Transaksi Ini
              </button>
            </div>
            {txChecklistEvaluation.length === 0 ? (
              <div className="mt-2 text-[11px] text-slate-500 dark:text-slate-400">
                Belum ada aturan checklist khusus untuk kategori {selectedTxForChecklist.expense_type}.
              </div>
            ) : (
              <div className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {txChecklistEvaluation.map(({ rule, docType, state }) => (
                  <div
                    key={rule.id}
                    className="flex items-center justify-between gap-2 rounded-md border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] px-3 py-2"
                  >
                    <div className="min-w-0">
                      <div className="font-medium text-slate-800 dark:text-slate-100 truncate">
                        {docType?.name ?? 'Dokumen'}
                      </div>
                      <div className="text-[10px] text-slate-500 dark:text-slate-400">
                        {rule.is_required ? 'Wajib' : 'Opsional'}
                      </div>
                    </div>
                    <span
                      className={`text-[11px] font-semibold shrink-0 ${
                        state === 'LENGKAP'
                          ? 'text-[#0D9488] dark:text-teal-400'
                          : state === 'PERLU_PERBAIKAN'
                            ? 'text-[#D97706] dark:text-amber-400'
                            : state === 'MENUNGGU'
                              ? 'text-[#0284C7] dark:text-sky-400'
                              : 'text-slate-400'
                      }`}
                    >
                      {state}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Tabel Dokumen */}
      <div className="overflow-hidden rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B]">
        {filtered.length === 0 ? (
          <div className="px-6 py-12 text-center text-xs text-slate-500 dark:text-slate-400">
            Belum ada dokumen SPJ sesuai filter saat ini.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 dark:border-[#2B3052] bg-slate-50 dark:bg-[#171A30] text-xs font-semibold text-slate-600 dark:text-slate-300">
                  <th className="px-6 py-3">Dokumen, Kelompok & Versi</th>
                  <th className="px-4 py-3">Subkegiatan & Referensi</th>
                  <th className="px-4 py-3">Pengunggah</th>
                  <th className="px-4 py-3">Verifikasi</th>
                  <th className="px-6 py-3 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-[#272D4F]">
                {paginated.map((doc) => {
                  const sub = subMap.get(doc.sub_activity_id);
                  const tx = doc.transaction_id ? txMap.get(doc.transaction_id) : undefined;
                  const prop = doc.proposal_id ? propMap.get(doc.proposal_id) : undefined;
                  const uploader = profileMap.get(doc.uploaded_by);
                  const canReplace =
                    isDocumentReturned(doc.verification_status) &&
                    (isBpp || doc.uploaded_by === profile.id);
                  const historyList = Array.isArray(doc.previous_versions)
                    ? doc.previous_versions
                    : [];
                  const isExpanded = expandedHistoryId === doc.id;

                  return (
                    <tr key={doc.id} className="hover:bg-slate-50/70 dark:hover:bg-[#242847]/70">
                      <td className="px-6 py-3.5 align-top">
                        <div className="flex items-start gap-2.5">
                          <FileText className="mt-0.5 h-4 w-4 shrink-0 text-[#0F2544] dark:text-violet-300" />
                          <div>
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-xs font-semibold text-slate-900 dark:text-white">
                                {doc.file_name}
                              </span>
                              <span className="font-mono text-[11px] font-semibold text-[#0284C7] dark:text-sky-400">
                                v{doc.version_number ?? 1}
                              </span>
                            </div>
                            <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                              {doc.document_group ?? 'Dokumen Pembayaran'} · {doc.category} ·{' '}
                              {formatFileSize(doc.file_size)}
                            </div>
                            {historyList.length > 0 && (
                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedHistoryId(isExpanded ? null : doc.id)
                                }
                                className="mt-1 inline-flex items-center gap-1 text-[11px] font-medium text-[#0284C7] dark:text-sky-400 hover:underline"
                              >
                                <History className="h-3 w-3" />
                                <span>Riwayat {historyList.length} versi sebelumnya</span>
                                {isExpanded ? (
                                  <ChevronUp className="h-3 w-3" />
                                ) : (
                                  <ChevronDown className="h-3 w-3" />
                                )}
                              </button>
                            )}
                            {isExpanded && historyList.length > 0 && (
                              <div className="mt-2 space-y-1 rounded-md border border-slate-200 dark:border-[#2B3052] bg-slate-50 dark:bg-[#171A30] p-2 text-[11px]">
                                {historyList.map((hv, idx) => (
                                  <div
                                    key={idx}
                                    className="flex items-center justify-between gap-2"
                                  >
                                    <span className="text-slate-700 dark:text-slate-200 truncate">
                                      v{hv.version}: {hv.file_name}
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        void handleDownloadPath(hv.storage_path, hv.file_name)
                                      }
                                      className="font-medium text-[#0284C7] dark:text-sky-400 hover:underline shrink-0"
                                    >
                                      Unduh
                                    </button>
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3.5 align-top text-xs text-slate-700 dark:text-slate-200">
                        <div>{sub ? `${sub.code} · ${sub.name}` : '-'}</div>
                        {tx && (
                          <div className="mt-0.5 font-mono text-[11px] text-slate-600 dark:text-slate-300">
                            Trx: {tx.tx_number}
                          </div>
                        )}
                        {prop && (
                          <div className="mt-0.5 font-mono text-[11px] text-[#0284C7] dark:text-sky-400">
                            Pengajuan: {prop.proposal_number}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3.5 align-top text-xs text-slate-700 dark:text-slate-200">
                        <div>{uploader ? uploader.full_name : '-'}</div>
                        <div className="mt-0.5 font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                          {formatDateTimeID(doc.created_at)}
                        </div>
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
                            disabled={submitting}
                            onClick={() => void handlePreview(doc)}
                            className="inline-flex items-center gap-1 rounded-md border border-slate-200 dark:border-[#2B3052] px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#2A2F54]"
                          >
                            <Eye className="h-3 w-3" />
                            <span>Lihat</span>
                          </button>
                          <button
                            type="button"
                            disabled={submitting}
                            onClick={() =>
                              void handleDownloadPath(doc.storage_path, doc.file_name)
                            }
                            className="inline-flex items-center gap-1 rounded-md border border-slate-200 dark:border-[#2B3052] px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#2A2F54]"
                            aria-label={`Unduh ${doc.file_name}`}
                          >
                            <Download className="h-3 w-3" />
                          </button>
                          {canReplace && (
                            <button
                              type="button"
                              onClick={() => openReplaceModal(doc)}
                              className="inline-flex items-center gap-1 rounded-md bg-[#D97706] px-2.5 py-1.5 text-xs font-medium text-white hover:bg-amber-700"
                            >
                              <RefreshCw className="h-3 w-3" />
                              <span>Revisi</span>
                            </button>
                          )}
                          {isBpp && (
                            <button
                              type="button"
                              onClick={() => {
                                setVerifyDoc(doc);
                                setVerifyStatus('LENGKAP');
                                setVerifyNote(doc.verifier_note ?? '');
                              }}
                              className="inline-flex items-center gap-1 rounded-md bg-[#0F2544] dark:bg-[#7C3AED] px-2.5 py-1.5 text-xs font-medium text-white hover:bg-[#16335B] dark:hover:bg-[#6D28D9]"
                            >
                              <ShieldCheck className="h-3 w-3" />
                              <span>Verifikasi</span>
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

      {/* MODAL UPLOAD / REVISI DOKUMEN */}
      {uploadOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-lg rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] p-6 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-[#272D4F] pb-3">
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                {replacingDoc
                  ? `Unggah Revisi v${(replacingDoc.version_number ?? 1) + 1} (${replacingDoc.category})`
                  : 'Unggah Dokumen SPJ ke Bucket Privat'}
              </h3>
              <button
                type="button"
                onClick={() => setUploadOpen(false)}
                className="rounded-md p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleUploadSubmit} className="mt-4 space-y-4">
              {!replacingDoc && (
                <>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">Subkegiatan</label>
                    <select
                      required
                      value={docSubId}
                      onChange={(e) => setDocSubId(e.target.value)}
                      className="mt-1.5 w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 text-xs text-slate-900 dark:text-white outline-hidden focus:border-[#0284C7]"
                    >
                      {subActivities.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.code} — {s.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
                        Jenis Dokumen (Master)
                      </label>
                      <select
                        value={docTypeId}
                        onChange={(e) => {
                          const id = e.target.value;
                          setDocTypeId(id);
                          const dt = docTypeMap.get(id);
                          if (dt) {
                            setDocCategory(dt.name);
                            setDocGroup(dt.document_group);
                          }
                        }}
                        className="mt-1.5 w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 text-xs text-slate-900 dark:text-white outline-hidden focus:border-[#0284C7]"
                      >
                        {activeDocTypes.length === 0 ? (
                          <option value="">Kuitansi</option>
                        ) : (
                          activeDocTypes.map((dt) => (
                            <option key={dt.id} value={dt.id}>
                              {dt.document_group} — {dt.name}
                            </option>
                          ))
                        )}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
                        Kelompok Dokumen
                      </label>
                      <select
                        value={docGroup}
                        onChange={(e) => setDocGroup(e.target.value as DocumentGroupName)}
                        className="mt-1.5 w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 text-xs text-slate-900 dark:text-white outline-hidden focus:border-[#0284C7]"
                      >
                        {FALLBACK_DOC_GROUPS.map((g) => (
                          <option key={g} value={g}>
                            {g}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
                        Transaksi Terkait (Opsional)
                      </label>
                      <select
                        value={docTxId}
                        onChange={(e) => setDocTxId(e.target.value)}
                        className="mt-1.5 w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 text-xs text-slate-900 dark:text-white outline-hidden focus:border-[#0284C7]"
                      >
                        <option value="">-- Tidak ditautkan --</option>
                        {transactions
                          .filter((t) => !docSubId || t.sub_activity_id === docSubId)
                          .map((t) => (
                            <option key={t.id} value={t.id}>
                              {t.tx_number} · {t.description}
                            </option>
                          ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
                        Pengajuan Terkait (Opsional)
                      </label>
                      <select
                        value={docProposalId}
                        onChange={(e) => setDocProposalId(e.target.value)}
                        className="mt-1.5 w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 text-xs text-slate-900 dark:text-white outline-hidden focus:border-[#0284C7]"
                      >
                        <option value="">-- Tidak ditautkan --</option>
                        {expenseProposals
                          .filter((p) => !docSubId || p.sub_activity_id === docSubId)
                          .map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.proposal_number} · {p.title}
                            </option>
                          ))}
                      </select>
                    </div>
                  </div>
                </>
              )}

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
                  Pilih File (PDF, JPG, PNG, WEBP, DOCX, XLSX · Maks 10 MB)
                </label>
                <input
                  type="file"
                  required
                  accept=".pdf,.jpg,.jpeg,.png,.webp,.docx,.xlsx"
                  onChange={(e) => setSelectedFile(e.target.files?.[0] ?? null)}
                  className="mt-1.5 block w-full rounded-lg border border-slate-200 dark:border-[#2B3052] bg-slate-50 dark:bg-[#171A30] p-2 text-xs text-slate-700 dark:text-slate-200"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setUploadOpen(false)}
                  className="rounded-lg border border-slate-200 dark:border-[#2B3052] px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#242847]"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="rounded-lg bg-[#0284C7] px-4 py-2 text-xs font-medium text-white hover:bg-[#0369A1] disabled:opacity-60"
                >
                  {submitting ? 'Mengunggah...' : 'Unggah ke spj-documents'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL PREVIEW SIGNED URL */}
      {previewDoc && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
        >
          <div className="flex h-[86vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-[#2B3052] px-6 py-3.5">
              <div className="min-w-0">
                <h3 className="font-display text-sm font-bold text-slate-900 dark:text-white truncate">
                  {previewDoc.doc.file_name}
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Signed URL Privat · Berlaku 120 detik · {previewDoc.doc.category}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    void handleDownloadPath(
                      previewDoc.doc.storage_path,
                      previewDoc.doc.file_name,
                    )
                  }
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#0284C7] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#0369A1]"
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
                    className="max-h-full max-w-full rounded-lg border border-slate-200 dark:border-[#2B3052] object-contain shadow-xs"
                  />
                </div>
              ) : (
                <div className="flex h-full flex-col items-center justify-center rounded-lg border border-dashed border-slate-300 dark:border-[#373E6B] bg-white dark:bg-[#1D213B] p-8 text-center">
                  <FileText className="h-10 w-10 text-slate-400" />
                  <p className="mt-3 text-sm font-semibold text-slate-900 dark:text-white">
                    Pratinjau dokumen DOCX/XLSX tersedia melalui unduhan Signed URL
                  </p>
                  <button
                    type="button"
                    onClick={() =>
                      void handleDownloadPath(
                        previewDoc.doc.storage_path,
                        previewDoc.doc.file_name,
                      )
                    }
                    className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-[#0284C7] px-4 py-2 text-xs font-medium text-white"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>Unduh File</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* MODAL VERIFIKASI DOKUMEN BPP */}
      {verifyDoc && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] p-6 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-[#272D4F] pb-3">
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                Verifikasi Kelengkapan Dokumen SPJ
              </h3>
              <button
                type="button"
                onClick={() => setVerifyDoc(null)}
                className="rounded-md p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleVerifySubmit} className="mt-4 space-y-4">
              <div className="rounded-lg bg-slate-50 dark:bg-[#171A30] p-3 text-xs text-slate-700 dark:text-slate-200">
                <div className="font-semibold text-slate-900 dark:text-white">{verifyDoc.file_name}</div>
                <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                  {verifyDoc.document_group ?? 'Dokumen Pembayaran'} · {verifyDoc.category} · v
                  {verifyDoc.version_number ?? 1}
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
                  Status Verifikasi BPP
                </label>
                <select
                  value={verifyStatus}
                  onChange={(e) => setVerifyStatus(e.target.value as DocumentVerificationStatus)}
                  className="mt-1.5 w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 text-xs text-slate-900 dark:text-white outline-hidden focus:border-[#0284C7]"
                >
                  <option value="LENGKAP">LENGKAP — Dokumen Sah & Sesuai</option>
                  <option value="PERLU_PERBAIKAN">
                    PERLU_PERBAIKAN — Wajib Diunggah Ulang PPTK
                  </option>
                  <option value="TIDAK_SESUAI">TIDAK_SESUAI — Dokumen Tidak Valid</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
                  Catatan Verifikator
                </label>
                <textarea
                  rows={3}
                  value={verifyNote}
                  onChange={(e) => setVerifyNote(e.target.value)}
                  placeholder="Isi catatan pemeriksaan atau alasan perbaikan..."
                  className="mt-1.5 w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 text-xs text-slate-900 dark:text-white outline-hidden focus:border-[#0284C7]"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setVerifyDoc(null)}
                  className="rounded-lg border border-slate-200 dark:border-[#2B3052] px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#242847]"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="rounded-lg bg-[#0F2544] dark:bg-[#7C3AED] px-4 py-2 text-xs font-medium text-white hover:bg-[#16335B] dark:hover:bg-[#6D28D9] disabled:opacity-60"
                >
                  {submitting ? 'Menyimpan...' : 'Simpan Verifikasi'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
