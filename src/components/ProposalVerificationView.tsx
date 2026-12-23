import { useMemo, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardCheck,
  Download,
  Eye,
  FileText,
  Info,
  Search,
  ShieldAlert,
  X,
} from 'lucide-react';
import { computeTransactionBudgetReference } from '../lib/budgetCalculations.ts';
import { formatDateID, formatDateTimeID, formatRupiah } from '../lib/format.ts';
import { createPrivateSignedUrl } from '../services/documentService.ts';
import { verifyExpenseProposalByBpp } from '../services/proposalService.ts';
import type {
  BudgetAccount,
  BudgetDetail,
  ExpenseProposal,
  ExpenseProposalItem,
  ExpenseProposalLog,
  ExpenseProposalStatus,
  FundingSource,
  Profile,
  ProposalVerificationChecklist,
  SpjDocument,
  SubActivityItem,
  TransactionRecord,
} from '../types/smartbpp.ts';
import { Pagination } from './Pagination.tsx';

interface ProposalVerificationViewProps {
  profile: Profile;
  fundingSources: FundingSource[];
  subActivities: SubActivityItem[];
  budgetAccounts: BudgetAccount[];
  budgetDetails: BudgetDetail[];
  profiles: Profile[];
  proposals: ExpenseProposal[];
  proposalItems: ExpenseProposalItem[];
  proposalLogs: ExpenseProposalLog[];
  transactions: TransactionRecord[];
  documents: SpjDocument[];
  onDataChanged: () => Promise<void>;
}

const PAGE_SIZE = 8;

const CHECKLIST_ITEMS: { key: keyof ProposalVerificationChecklist; label: string }[] = [
  { key: 'dpa_match', label: 'Kesesuaian kegiatan / subkegiatan dengan dokumen DPA' },
  { key: 'account_match', label: 'Kesesuaian kode rekening belanja terhadap jenis kebutuhan' },
  { key: 'budget_available', label: 'Ketersediaan sisa pagu anggaran pada DPA' },
  { key: 'funding_source_match', label: 'Kesesuaian sumber dana APBD / transfer yang berlaku' },
  { key: 'mechanism_match', label: 'Kesesuaian mekanisme pembayaran (UP/GU, TU, atau LS)' },
  { key: 'documents_complete', label: 'Kelengkapan dokumen pendukung pengajuan dari PPTK' },
  { key: 'value_reasonable', label: 'Kewajaran rincian volume, satuan, dan harga perkiraan' },
];

const DEFAULT_CHECKLIST: ProposalVerificationChecklist = {
  dpa_match: false,
  account_match: false,
  budget_available: false,
  funding_source_match: false,
  mechanism_match: false,
  documents_complete: false,
  value_reasonable: false,
};

function computeAgeDays(isoDate: string): number {
  const start = new Date(isoDate);
  if (Number.isNaN(start.getTime())) return 0;
  const now = new Date();
  const diffMs = now.getTime() - start.getTime();
  return Math.max(0, Math.floor(diffMs / (1000 * 60 * 60 * 24)));
}

export function ProposalVerificationView({
  profile,
  fundingSources,
  subActivities,
  budgetAccounts,
  budgetDetails,
  profiles,
  proposals,
  proposalItems,
  proposalLogs,
  transactions,
  documents,
  onDataChanged,
}: ProposalVerificationViewProps) {
  const isBpp = profile.role === 'BPP';

  const [search, setSearch] = useState('');
  const [filterStatus, setFilterStatus] = useState<'all' | ExpenseProposalStatus>('DIAJUKAN');
  const [page, setPage] = useState(1);

  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null,
  );
  const [submitting, setSubmitting] = useState(false);

  const [target, setTarget] = useState<ExpenseProposal | null>(null);
  const [checklist, setChecklist] = useState<ProposalVerificationChecklist>(DEFAULT_CHECKLIST);
  const [decision, setDecision] = useState<
    'DALAM_PEMERIKSAAN' | 'DISETUJUI' | 'DIKEMBALIKAN' | 'DITOLAK'
  >('DISETUJUI');
  const [note, setNote] = useState('');
  const [previewDoc, setPreviewDoc] = useState<{ doc: SpjDocument; signedUrl: string } | null>(
    null,
  );

  const subMap = useMemo(() => new Map(subActivities.map((s) => [s.id, s])), [subActivities]);
  const accMap = useMemo(() => new Map(budgetAccounts.map((a) => [a.id, a])), [budgetAccounts]);
  const fsMap = useMemo(() => new Map(fundingSources.map((f) => [f.id, f])), [fundingSources]);
  const profileMap = useMemo(() => new Map(profiles.map((p) => [p.id, p])), [profiles]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return proposals.filter((p) => {
      if (p.status === 'DRAFT') return false;
      if (filterStatus !== 'all' && p.status !== filterStatus) return false;
      if (!q) return true;
      const pptk = profileMap.get(p.pptk_id);
      const sub = subMap.get(p.sub_activity_id);
      return (
        p.proposal_number.toLowerCase().includes(q) ||
        p.title.toLowerCase().includes(q) ||
        (pptk?.full_name.toLowerCase().includes(q) ?? false) ||
        (sub?.name.toLowerCase().includes(q) ?? false)
      );
    });
  }, [proposals, filterStatus, search, profileMap, subMap]);

  const paginated = useMemo(
    () => filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE),
    [filtered, page],
  );

  const targetBudgetRef = useMemo(() => {
    if (!target) return null;
    return computeTransactionBudgetReference({
      fiscalYearId: target.fiscal_year_id,
      fundingSourceId: target.funding_source_id,
      subActivity: subMap.get(target.sub_activity_id),
      accountId: target.account_id,
      budgetDetails,
      transactions,
      proposals,
      excludeProposalId: target.id,
    });
  }, [target, subMap, budgetDetails, transactions, proposals]);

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
              Modul Verifikasi Pengajuan Belanja hanya dapat dijalankan oleh akun dengan peran BPP.
              Anda dapat memantau status persetujuan pengajuan Anda melalui menu Pengajuan Belanja.
            </p>
          </div>
        </div>
      </div>
    );
  }

  const openVerificationModal = (prop: ExpenseProposal) => {
    setTarget(prop);
    setChecklist({
      ...DEFAULT_CHECKLIST,
      ...(prop.verification_checklist || {}),
    });
    setDecision(
      prop.status === 'DIAJUKAN' || prop.status === 'DALAM_PEMERIKSAAN'
        ? 'DISETUJUI'
        : prop.status === 'DIKEMBALIKAN'
          ? 'DALAM_PEMERIKSAAN'
          : 'DISETUJUI',
    );
    setNote(prop.verifier_note ?? '');
  };

  const handleSubmitVerification = async (e: FormEvent) => {
    e.preventDefault();
    if (!target) return;
    setFeedback(null);

    if ((decision === 'DIKEMBALIKAN' || decision === 'DITOLAK') && !note.trim()) {
      setFeedback({
        type: 'error',
        text: 'Catatan pemeriksaan wajib diisi saat mengembalikan atau menolak pengajuan.',
      });
      return;
    }

    if (decision === 'DISETUJUI') {
      const allChecked = CHECKLIST_ITEMS.every((item) => checklist[item.key]);
      if (!allChecked) {
        setFeedback({
          type: 'error',
          text: 'Pastikan seluruh 7 poin checklist pemeriksaan BPP telah dicentang sebelum menyetujui pengajuan.',
        });
        return;
      }
    }

    setSubmitting(true);
    try {
      await verifyExpenseProposalByBpp({
        proposalId: target.id,
        nextStatus: decision,
        checklist,
        note,
      });
      await onDataChanged();
      setFeedback({
        type: 'success',
        text: `Pengajuan ${target.proposal_number} berhasil diperbarui ke status ${decision}.`,
      });
      setTarget(null);
      setNote('');
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal memproses verifikasi pengajuan.',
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
        text: err instanceof Error ? err.message : 'Gagal membuka pratinjau dokumen.',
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
      <div className="border-b border-slate-200 dark:border-[#2B3052] pb-5">
        <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white">
          Verifikasi Pengajuan Belanja PPTK
        </h2>
        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
          Periksa kesesuaian DPA, rekening belanja, ketersediaan pagu, sumber dana, mekanisme,
          dokumen pendukung, dan kewajaran rincian sebelum persetujuan administrasi.
        </p>
      </div>

      <div className="flex items-start gap-2.5 rounded-xl border border-sky-200 dark:border-sky-500/30 bg-sky-50/70 dark:bg-sky-500/10 px-4 py-3 text-xs text-slate-800 dark:text-slate-100">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#0284C7] dark:text-sky-400" />
        <span>
          <strong>Ketentuan Administrasi:</strong> Persetujuan pengajuan oleh BPP merupakan kontrol
          administrasi internal sebelum realisasi transaksi dan pembayaran, bukan pengganti dokumen
          DPA/APBD yang sah.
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
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] p-4">
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Cari nomor pengajuan, PPTK, atau subkegiatan..."
            className="w-72 rounded-lg border border-slate-200 dark:border-[#2B3052] bg-slate-50 dark:bg-[#171A30] py-2 pr-3 pl-9 text-xs text-slate-900 dark:text-white outline-hidden focus:border-[#0284C7] focus:bg-white"
          />
        </div>

        <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 dark:bg-[#252A4B] p-1">
          {(
            [
              { id: 'DIAJUKAN', label: 'Diajukan' },
              { id: 'DALAM_PEMERIKSAAN', label: 'Diperiksa' },
              { id: 'DIKEMBALIKAN', label: 'Dikembalikan' },
              { id: 'DISETUJUI', label: 'Disetujui' },
              { id: 'DITOLAK', label: 'Ditolak' },
              { id: 'all', label: 'Semua' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setFilterStatus(tab.id);
                setPage(1);
              }}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                filterStatus === tab.id
                  ? 'bg-white dark:bg-[#1D213B] text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Tabel */}
      <div className="overflow-hidden rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B]">
        {filtered.length === 0 ? (
          <div className="px-6 py-12 text-center text-xs text-slate-500 dark:text-slate-400">
            Tidak ada pengajuan belanja dengan filter status ini.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 dark:border-[#2B3052] bg-slate-50 dark:bg-[#171A30] text-xs font-semibold text-slate-600 dark:text-slate-300">
                  <th className="px-6 py-3">No. Pengajuan & Tgl</th>
                  <th className="px-4 py-3">PPTK</th>
                  <th className="px-4 py-3">Subkegiatan & Rekening</th>
                  <th className="px-4 py-3">Sumber Dana</th>
                  <th className="px-4 py-3 text-right">Nilai Total</th>
                  <th className="px-4 py-3 text-right">Umur</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-6 py-3 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-[#272D4F]">
                {paginated.map((prop) => {
                  const sub = subMap.get(prop.sub_activity_id);
                  const acc = accMap.get(prop.account_id);
                  const fs = fsMap.get(prop.funding_source_id);
                  const pptk = profileMap.get(prop.pptk_id);
                  const ageDays = computeAgeDays(prop.proposal_date);

                  return (
                    <tr key={prop.id} className="hover:bg-slate-50/70 dark:hover:bg-[#242847]/70">
                      <td className="px-6 py-3.5 align-top whitespace-nowrap">
                        <div className="font-mono text-xs font-semibold text-[#0F2544] dark:text-violet-300">
                          {prop.proposal_number}
                        </div>
                        <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                          {formatDateID(prop.proposal_date)} · {prop.proposed_mechanism}
                        </div>
                      </td>
                      <td className="px-4 py-3.5 align-top text-xs text-slate-700 dark:text-slate-200 whitespace-nowrap">
                        {pptk?.full_name ?? '-'}
                      </td>
                      <td className="px-4 py-3.5 align-top">
                        <div className="text-xs font-semibold text-slate-900 dark:text-white">{prop.title}</div>
                        <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                          {sub ? `${sub.code} · ${sub.name}` : '-'}
                        </div>
                        <div className="mt-0.5 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                          {acc ? `${acc.code} · ${acc.name}` : '-'}
                        </div>
                      </td>
                      <td className="px-4 py-3.5 align-top text-xs text-slate-700 dark:text-slate-200 whitespace-nowrap">
                        {fs ? fs.code : '-'}
                      </td>
                      <td className="px-4 py-3.5 align-top text-right font-mono text-xs font-semibold text-slate-900 dark:text-white tabular-nums whitespace-nowrap">
                        {formatRupiah(prop.total_amount)}
                      </td>
                      <td className="px-4 py-3.5 align-top text-right font-mono text-xs tabular-nums whitespace-nowrap">
                        <span
                          className={
                            ageDays > 7 &&
                            (prop.status === 'DIAJUKAN' || prop.status === 'DALAM_PEMERIKSAAN')
                              ? 'font-semibold text-[#D97706] dark:text-amber-400'
                              : 'text-slate-600 dark:text-slate-300'
                          }
                        >
                          {ageDays} hari
                        </span>
                      </td>
                      <td className="px-4 py-3.5 align-top text-xs whitespace-nowrap">
                        <span
                          className={`font-semibold ${
                            prop.status === 'DISETUJUI'
                              ? 'text-[#0D9488] dark:text-teal-400'
                              : prop.status === 'DIKEMBALIKAN'
                                ? 'text-[#D97706] dark:text-amber-400'
                                : prop.status === 'DITOLAK' || prop.status === 'DIBATALKAN'
                                  ? 'text-red-600 dark:text-rose-400'
                                  : 'text-[#0284C7] dark:text-sky-400'
                          }`}
                        >
                          {prop.status}
                        </span>
                      </td>
                      <td className="px-6 py-3.5 align-top text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => openVerificationModal(prop)}
                          className="inline-flex items-center gap-1.5 rounded-md bg-[#0F2544] dark:bg-[#7C3AED] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#16335B] dark:hover:bg-[#6D28D9]"
                        >
                          <ClipboardCheck className="h-3.5 w-3.5" />
                          <span>Periksa</span>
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
          totalItems={filtered.length}
          pageSize={PAGE_SIZE}
          onPageChange={setPage}
        />
      </div>

      {/* MODAL VERIFIKASI PENGAJUAN BPP */}
      {target && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
        >
          <div className="max-h-[92vh] w-full max-w-4xl overflow-y-auto rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] p-6 shadow-xl space-y-5">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-[#272D4F] pb-3">
              <div>
                <div className="font-mono text-xs font-semibold text-[#0284C7] dark:text-sky-400">
                  {target.proposal_number} · Mekanisme {target.proposed_mechanism}
                </div>
                <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">{target.title}</h3>
              </div>
              <button
                type="button"
                onClick={() => setTarget(null)}
                className="rounded-md p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Posisi Pagu Anggaran */}
            {targetBudgetRef && (
              <div className="grid grid-cols-2 gap-3 rounded-lg border border-slate-200 dark:border-[#2B3052] bg-slate-50 dark:bg-[#171A30] p-3.5 text-xs sm:grid-cols-4">
                <div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">Pagu Referensi DPA</div>
                  <div className="mt-0.5 font-mono font-bold text-[#0F2544] dark:text-violet-300 tabular-nums">
                    {formatRupiah(targetBudgetRef.effectivePagu)}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">Realisasi Sebelumnya</div>
                  <div className="mt-0.5 font-mono font-semibold text-slate-800 dark:text-slate-100 tabular-nums">
                    {formatRupiah(
                      targetBudgetRef.hasDetailLineMatch
                        ? targetBudgetRef.realizedAccountTotal
                        : targetBudgetRef.realizedSubTotal,
                    )}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">Sisa Anggaran Tersedia</div>
                  <div className="mt-0.5 font-mono font-bold text-[#0D9488] dark:text-teal-400 tabular-nums">
                    {formatRupiah(targetBudgetRef.effectiveRemainingPagu)}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">Nilai Pengajuan Ini</div>
                  <div className="mt-0.5 font-mono font-bold text-slate-900 dark:text-white tabular-nums">
                    {formatRupiah(target.total_amount)}
                  </div>
                </div>
              </div>
            )}

            {/* Rincian Kebutuhan Belanja */}
            <div>
              <h4 className="text-xs font-semibold text-slate-800 dark:text-slate-100">Rincian Kebutuhan Belanja</h4>
              <div className="mt-2 overflow-x-auto rounded-lg border border-slate-200 dark:border-[#2B3052]">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-[#2B3052] bg-slate-50 dark:bg-[#171A30] text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                      <th className="px-3 py-2">No</th>
                      <th className="px-3 py-2">Uraian Item</th>
                      <th className="px-3 py-2 text-right">Volume</th>
                      <th className="px-3 py-2 text-right">Harga Satuan</th>
                      <th className="px-3 py-2 text-right">Subtotal</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-[#272D4F]">
                    {proposalItems
                      .filter((i) => i.proposal_id === target.id)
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
            <div>
              <h4 className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                Dokumen Pendukung Terunggah ({documents.filter((d) => d.proposal_id === target.id).length})
              </h4>
              <div className="mt-2 divide-y divide-slate-100 dark:divide-[#272D4F] rounded-lg border border-slate-200 dark:border-[#2B3052]">
                {documents.filter((d) => d.proposal_id === target.id).length === 0 ? (
                  <div className="px-4 py-3 text-xs text-slate-500 dark:text-slate-400">
                    Belum ada dokumen pendukung yang diunggah PPTK pada pengajuan ini.
                  </div>
                ) : (
                  documents
                    .filter((d) => d.proposal_id === target.id)
                    .map((doc) => (
                      <div
                        key={doc.id}
                        className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs"
                      >
                        <div className="flex items-center gap-2">
                          <FileText className="h-4 w-4 text-[#0F2544] dark:text-violet-300" />
                          <span>
                            <strong>{doc.file_name}</strong> · {doc.category}
                          </span>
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
                    ))
                )}
              </div>
            </div>

            {/* Form Checklist & Keputusan BPP */}
            <form onSubmit={handleSubmitVerification} className="space-y-4 border-t border-slate-200 dark:border-[#2B3052] pt-4">
              <div>
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-semibold text-[#0F2544] dark:text-violet-300">
                    Checklist Pemeriksaan Administrasi BPP (7 Poin)
                  </h4>
                  <button
                    type="button"
                    onClick={() =>
                      setChecklist({
                        dpa_match: true,
                        account_match: true,
                        budget_available: true,
                        funding_source_match: true,
                        mechanism_match: true,
                        documents_complete: true,
                        value_reasonable: true,
                      })
                    }
                    className="text-[11px] font-medium text-[#0284C7] dark:text-sky-400 hover:underline"
                  >
                    Centang Semua
                  </button>
                </div>
                <div className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {CHECKLIST_ITEMS.map((item) => (
                    <label
                      key={item.key}
                      className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 text-xs hover:bg-slate-50 dark:hover:bg-[#242847]"
                    >
                      <input
                        type="checkbox"
                        checked={Boolean(checklist[item.key])}
                        onChange={(e) =>
                          setChecklist((prev) => ({ ...prev, [item.key]: e.target.checked }))
                        }
                        className="mt-0.5 h-3.5 w-3.5 rounded border-slate-300 dark:border-[#373E6B] text-[#0284C7] dark:text-sky-400"
                      />
                      <span className="text-slate-700 dark:text-slate-200">{item.label}</span>
                    </label>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
                    Keputusan Verifikasi BPP
                  </label>
                  <select
                    value={decision}
                    onChange={(e) =>
                      setDecision(
                        e.target.value as
                          | 'DALAM_PEMERIKSAAN'
                          | 'DISETUJUI'
                          | 'DIKEMBALIKAN'
                          | 'DITOLAK',
                      )
                    }
                    className="mt-1.5 w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 text-xs text-slate-900 dark:text-white outline-hidden focus:border-[#0284C7]"
                  >
                    <option value="DALAM_PEMERIKSAAN">
                      DALAM_PEMERIKSAAN — Tandai Sedang Diperiksa
                    </option>
                    <option value="DISETUJUI">
                      DISETUJUI — Lolos Administrasi & Siap Ditransaksikan
                    </option>
                    <option value="DIKEMBALIKAN">
                      DIKEMBALIKAN — Wajib Diperbaiki PPTK
                    </option>
                    <option value="DITOLAK">DITOLAK — Tidak Memenuhi Ketentuan</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
                    Catatan Pemeriksaan {(decision === 'DIKEMBALIKAN' || decision === 'DITOLAK') && '(Wajib)'}
                  </label>
                  <textarea
                    rows={2}
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder="Isi catatan verifikasi atau alasan pengembalian/penolakan..."
                    className="mt-1.5 w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 text-xs text-slate-900 dark:text-white outline-hidden focus:border-[#0284C7]"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setTarget(null)}
                  className="rounded-lg border border-slate-200 dark:border-[#2B3052] px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#242847]"
                >
                  Tutup
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="rounded-lg bg-[#0F2544] dark:bg-[#7C3AED] px-4 py-2 text-xs font-medium text-white hover:bg-[#16335B] dark:hover:bg-[#6D28D9] disabled:opacity-60"
                >
                  {submitting ? 'Memproses...' : 'Simpan Keputusan Verifikasi'}
                </button>
              </div>
            </form>

            {/* Log Pemeriksaan Immutable */}
            {proposalLogs.filter((l) => l.proposal_id === target.id).length > 0 && (
              <div className="border-t border-slate-100 dark:border-[#272D4F] pt-4">
                <h4 className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                  Jejak Pemeriksaan Pengajuan
                </h4>
                <div className="mt-2 divide-y divide-slate-100 dark:divide-[#272D4F] rounded-lg border border-slate-200 dark:border-[#2B3052]">
                  {proposalLogs
                    .filter((l) => l.proposal_id === target.id)
                    .map((log) => (
                      <div key={log.id} className="px-3 py-2 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-medium text-slate-800 dark:text-slate-100">
                            {log.actor_name} ({log.actor_role}) · {log.from_status || '-'} →{' '}
                            {log.to_status}
                          </span>
                          <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                            {formatDateTimeID(log.created_at)}
                          </span>
                        </div>
                        {log.note && <div className="mt-0.5 text-slate-600 dark:text-slate-300">{log.note}</div>}
                      </div>
                    ))}
                </div>
              </div>
            )}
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
                    Gunakan tombol Unduh untuk membuka file DOCX/XLSX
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
