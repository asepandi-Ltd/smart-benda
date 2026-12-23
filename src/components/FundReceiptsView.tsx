import { useMemo, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  Landmark,
  Lock,
  Plus,
  Search,
  X,
} from 'lucide-react';
import { formatDateID, formatRupiah } from '../lib/format.ts';
import { cancelFundReceipt, createFundReceipt } from '../services/fundReceiptService.ts';
import type {
  FiscalYear,
  FundReceipt,
  FundReceiptMechanism,
  FundingSource,
  Profile,
} from '../types/smartbpp.ts';
import { Pagination } from './Pagination.tsx';

interface FundReceiptsViewProps {
  profile: Profile;
  activeFiscalYear: FiscalYear | null;
  fiscalYears: FiscalYear[];
  fundingSources: FundingSource[];
  fundReceipts: FundReceipt[];
  onDataChanged: () => Promise<void>;
}

const PAGE_SIZE = 8;

export function FundReceiptsView({
  profile,
  activeFiscalYear,
  fiscalYears,
  fundingSources,
  fundReceipts,
  onDataChanged,
}: FundReceiptsViewProps) {
  const isBpp = profile.role === 'BPP';
  const [search, setSearch] = useState('');
  const [filterMech, setFilterMech] = useState<'all' | FundReceiptMechanism>('all');
  const [page, setPage] = useState(1);
  const [modalOpen, setModalOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null,
  );

  // Form Penerimaan Dana
  const [fyId, setFyId] = useState(activeFiscalYear?.id ?? fiscalYears[0]?.id ?? '');
  const [fsId, setFsId] = useState(fundingSources.find((f) => f.is_active)?.id ?? '');
  const [mechanism, setMechanism] = useState<FundReceiptMechanism>('UP');
  const [receiptDate, setReceiptDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [sp2dNumber, setSp2dNumber] = useState('');
  const [bankAccount, setBankAccount] = useState('');
  const [amount, setAmount] = useState('');
  const [description, setDescription] = useState('');

  const sourceMap = useMemo(
    () => new Map(fundingSources.map((fs) => [fs.id, fs])),
    [fundingSources],
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return fundReceipts.filter((r) => {
      if (filterMech !== 'all' && r.mechanism !== filterMech) return false;
      if (!q) return true;
      return (
        r.sp2d_number.toLowerCase().includes(q) ||
        r.description.toLowerCase().includes(q) ||
        r.bank_account.toLowerCase().includes(q)
      );
    });
  }, [fundReceipts, filterMech, search]);

  const paginated = useMemo(
    () => filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE),
    [filtered, page],
  );

  const totalActiveReceived = useMemo(
    () =>
      fundReceipts
        .filter((r) => r.status === 'TERCATAT')
        .reduce((acc, r) => acc + Number(r.amount || 0), 0),
    [fundReceipts],
  );

  if (!isBpp) {
    return (
      <div className="rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] p-8">
        <div className="flex items-start gap-3">
          <Lock className="mt-0.5 h-5 w-5 text-[#0F2544] dark:text-violet-300" />
          <div>
            <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
              Akses Terbatas — Pengelolaan Dana BPP
            </h2>
            <p className="mt-2 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
              Pencatatan pelimpahan UP/GU dan penerimaan TU dari SP2D merupakan kewenangan eksklusif{' '}
              <strong>BPP</strong> dan dibatasi oleh Row Level Security (RLS) pada tabel{' '}
              <span className="font-mono">fund_receipts</span>.
            </p>
          </div>
        </div>
      </div>
    );
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    const numAmount = Number(amount);
    const targetFy = fyId || activeFiscalYear?.id || fiscalYears[0]?.id;

    if (!targetFy || !fsId || !sp2dNumber.trim() || !receiptDate) {
      setFeedback({
        type: 'error',
        text: 'Tahun anggaran, sumber dana, tanggal penerimaan, dan nomor SP2D wajib diisi.',
      });
      return;
    }
    if (!Number.isFinite(numAmount) || numAmount <= 0) {
      setFeedback({ type: 'error', text: 'Nominal penerimaan dana harus lebih dari 0.' });
      return;
    }

    setSubmitting(true);
    try {
      await createFundReceipt(profile, {
        fiscal_year_id: targetFy,
        funding_source_id: fsId,
        mechanism,
        receipt_date: receiptDate,
        sp2d_number: sp2dNumber,
        bank_account: bankAccount,
        amount: numAmount,
        description,
      });
      await onDataChanged();
      setModalOpen(false);
      setSp2dNumber('');
      setAmount('');
      setDescription('');
      setFeedback({ type: 'success', text: `Penerimaan ${mechanism} berhasil dicatat ke Supabase.` });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal mencatat penerimaan dana.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleCancel = async (receipt: FundReceipt) => {
    setFeedback(null);
    setSubmitting(true);
    try {
      await cancelFundReceipt(profile, receipt);
      await onDataChanged();
      setFeedback({
        type: 'success',
        text: `Penerimaan SP2D ${receipt.sp2d_number} dibatalkan secara lunak.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal membatalkan penerimaan.',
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
            Pengelolaan & Penerimaan Dana BPP
          </h2>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Pelimpahan UP/GU dan penerimaan TU berdasarkan SP2D atau dokumen pencairan bank.
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            setFyId(activeFiscalYear?.id ?? fiscalYears[0]?.id ?? '');
            setFsId(fundingSources.find((f) => f.is_active)?.id ?? '');
            setModalOpen(true);
          }}
          disabled={fiscalYears.length === 0 || fundingSources.length === 0}
          className="inline-flex items-center gap-1.5 rounded-lg bg-[#0284C7] px-4 py-2.5 text-xs font-medium text-white transition-colors hover:bg-[#0369A1] disabled:opacity-50 whitespace-nowrap shrink-0"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>Catat Penerimaan Dana</span>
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

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] p-5">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>Total Dana Diterima Aktif</span>
            <Landmark className="h-4 w-4 text-[#0F2544] dark:text-violet-300" />
          </div>
          <div className="mt-2 font-mono text-2xl font-bold text-[#0F2544] dark:text-violet-300 tabular-nums">
            {formatRupiah(totalActiveReceived)}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] p-5">
          <div className="text-xs text-slate-500 dark:text-slate-400">Dokumen Penerimaan Tercatat</div>
          <div className="mt-2 font-mono text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
            {fundReceipts.filter((r) => r.status === 'TERCATAT').length}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] p-5">
          <div className="text-xs text-slate-500 dark:text-slate-400">Penerimaan Dibatalkan</div>
          <div className="mt-2 font-mono text-2xl font-bold text-slate-500 dark:text-slate-400 tabular-nums">
            {fundReceipts.filter((r) => r.status === 'BATAL').length}
          </div>
        </div>
      </div>

      {/* Filter & Pencarian */}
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
            placeholder="Cari nomor SP2D, bank, atau uraian..."
            className="w-72 rounded-lg border border-slate-200 dark:border-[#2B3052] bg-slate-50 dark:bg-[#171A30] py-2 pr-3 pl-9 text-xs text-slate-900 dark:text-white outline-hidden focus:border-[#0284C7] focus:bg-white"
          />
        </div>

        <div className="flex items-center gap-1 rounded-lg bg-slate-100 dark:bg-[#252A4B] p-1">
          {(['all', 'UP', 'GU', 'TU'] as const).map((m) => (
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
              {m === 'all' ? 'Semua' : m}
            </button>
          ))}
        </div>
      </div>

      <div className="overflow-hidden rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B]">
        {filtered.length === 0 ? (
          <div className="px-6 py-12 text-center text-xs text-slate-500 dark:text-slate-400">
            Belum ada catatan penerimaan dana.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 dark:border-[#2B3052] bg-slate-50 dark:bg-[#171A30] text-xs font-semibold text-slate-600 dark:text-slate-300">
                  <th className="px-6 py-3">Tanggal</th>
                  <th className="px-4 py-3">Mekanisme</th>
                  <th className="px-4 py-3">Nomor SP2D & Uraian</th>
                  <th className="px-4 py-3">Sumber Dana</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Nominal</th>
                  <th className="px-6 py-3 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-[#272D4F]">
                {paginated.map((r) => {
                  const fs = sourceMap.get(r.funding_source_id);
                  return (
                    <tr key={r.id} className="hover:bg-slate-50/70 dark:hover:bg-[#242847]/70">
                      <td className="px-6 py-3.5 text-xs text-slate-700 dark:text-slate-200 whitespace-nowrap">
                        {formatDateID(r.receipt_date)}
                      </td>
                      <td className="px-4 py-3.5 font-mono text-xs font-semibold text-[#0F2544] dark:text-violet-300">
                        {r.mechanism}
                      </td>
                      <td className="px-4 py-3.5">
                        <div className="font-mono text-xs font-semibold text-slate-900 dark:text-white">
                          {r.sp2d_number}
                        </div>
                        <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                          {r.bank_account ? `${r.bank_account} · ` : ''}
                          {r.description || '-'}
                        </div>
                      </td>
                      <td className="px-4 py-3.5 text-xs text-slate-700 dark:text-slate-200 whitespace-nowrap">
                        {fs ? fs.code : '-'}
                      </td>
                      <td className="px-4 py-3.5 text-xs whitespace-nowrap">
                        <span
                          className={`font-medium ${
                            r.status === 'TERCATAT' ? 'text-[#0D9488] dark:text-teal-400' : 'text-red-600 dark:text-rose-400'
                          }`}
                        >
                          {r.status}
                        </span>
                      </td>
                      <td className="px-4 py-3.5 text-right font-mono text-xs font-semibold text-slate-900 dark:text-white tabular-nums whitespace-nowrap">
                        {formatRupiah(r.amount)}
                      </td>
                      <td className="px-6 py-3.5 text-right whitespace-nowrap">
                        {r.status === 'TERCATAT' && (
                          <button
                            type="button"
                            disabled={submitting}
                            onClick={() => void handleCancel(r)}
                            className="inline-flex items-center gap-1 rounded-md border border-red-200 dark:border-rose-500/30 px-2.5 py-1.5 text-xs font-medium text-red-700 dark:text-rose-300 hover:bg-red-50 dark:hover:bg-rose-500/15"
                          >
                            <Ban className="h-3 w-3" />
                            <span>Batalkan</span>
                          </button>
                        )}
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

      {/* MODAL CATAT PENERIMAAN DANA */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-lg rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] p-6 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-[#272D4F] pb-3">
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                Catat Penerimaan Dana BPP
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded-md p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleSubmit} className="mt-4 space-y-4">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">Mekanisme</label>
                  <select
                    value={mechanism}
                    onChange={(e) => setMechanism(e.target.value as FundReceiptMechanism)}
                    className="mt-1.5 w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 text-sm text-slate-900 dark:text-white outline-hidden focus:border-[#0284C7]"
                  >
                    <option value="UP">UP — Uang Persediaan</option>
                    <option value="GU">GU — Ganti Uang</option>
                    <option value="TU">TU — Tambahan Uang</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
                    Tanggal Penerimaan
                  </label>
                  <input
                    type="date"
                    required
                    value={receiptDate}
                    onChange={(e) => setReceiptDate(e.target.value)}
                    className="mt-1.5 w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 text-sm text-slate-900 dark:text-white outline-hidden focus:border-[#0284C7]"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">Sumber Dana</label>
                  <select
                    required
                    value={fsId}
                    onChange={(e) => setFsId(e.target.value)}
                    className="mt-1.5 w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 text-sm text-slate-900 dark:text-white outline-hidden focus:border-[#0284C7]"
                  >
                    {fundingSources
                      .filter((f) => f.is_active)
                      .map((f) => (
                        <option key={f.id} value={f.id}>
                          {f.code} — {f.name}
                        </option>
                      ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">Nominal (Rp)</label>
                  <input
                    type="number"
                    min={1}
                    required
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    className="mt-1.5 w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 font-mono text-sm text-slate-900 dark:text-white tabular-nums outline-hidden focus:border-[#0284C7]"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
                  Nomor SP2D / Dokumen Pencairan
                </label>
                <input
                  type="text"
                  required
                  value={sp2dNumber}
                  onChange={(e) => setSp2dNumber(e.target.value)}
                  placeholder="Contoh: 00124/SP2D-UP/1.02.01/2026"
                  className="mt-1.5 w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 font-mono text-xs text-slate-900 dark:text-white outline-hidden focus:border-[#0284C7]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
                  Rekening Bank Penerima
                </label>
                <input
                  type="text"
                  value={bankAccount}
                  onChange={(e) => setBankAccount(e.target.value)}
                  placeholder="Contoh: Bank BPD · 001-234567-8"
                  className="mt-1.5 w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 text-sm text-slate-900 dark:text-white outline-hidden focus:border-[#0284C7]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">Keterangan</label>
                <input
                  type="text"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Uraian singkat pelimpahan dana"
                  className="mt-1.5 w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 text-sm text-slate-900 dark:text-white outline-hidden focus:border-[#0284C7]"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="rounded-lg border border-slate-200 dark:border-[#2B3052] px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#242847]"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="rounded-lg bg-[#0284C7] px-4 py-2 text-xs font-medium text-white hover:bg-[#0369A1] disabled:opacity-60"
                >
                  {submitting ? 'Menyimpan...' : 'Simpan Penerimaan'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
