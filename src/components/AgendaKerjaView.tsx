import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  CalendarClock,
  CheckCircle2,
  ClipboardCheck,
  FileCheck2,
  Lock,
  Receipt,
  Wallet,
  X,
} from 'lucide-react';
import { computeAdvanceRemaining, formatPeriodLabel } from '../lib/bookkeepingEngine.ts';
import { formatDateID, formatRupiah } from '../lib/format.ts';
import { submitAdvanceAccountability } from '../services/bookkeepingService.ts';
import type {
  AdvanceAccountability,
  AdvanceRecord,
  BankAccount,
  BookkeepingPeriod,
  BookkeepingPostingBatch,
  BudgetAccount,
  CashAccount,
  FiscalYear,
  FundReceipt,
  NavMenuId,
  PembukuanSubMenuId,
  Profile,
  SubActivityItem,
  TaxRecord,
  TransactionRecord,
} from '../types/smartbpp.ts';

interface AgendaKerjaViewProps {
  profile: Profile;
  previewMode: boolean;
  activeFiscalYear: FiscalYear | null;
  subActivities: SubActivityItem[];
  budgetAccounts: BudgetAccount[];
  bankAccounts: BankAccount[];
  cashAccounts: CashAccount[];
  fundReceipts: FundReceipt[];
  transactions: TransactionRecord[];
  taxRecords: TaxRecord[];
  advanceRecords: AdvanceRecord[];
  advanceAccountabilities: AdvanceAccountability[];
  bookkeepingPeriods: BookkeepingPeriod[];
  bookkeepingPostingBatches: BookkeepingPostingBatch[];
  onDataChanged: () => Promise<void>;
  onNavigate: (menu: NavMenuId, pembukuanSub?: PembukuanSubMenuId) => void;
}

export function AgendaKerjaView({
  profile,
  previewMode,
  activeFiscalYear,
  subActivities,
  budgetAccounts,
  bankAccounts,
  cashAccounts,
  fundReceipts,
  transactions,
  taxRecords,
  advanceRecords,
  advanceAccountabilities,
  bookkeepingPeriods,
  bookkeepingPostingBatches,
  onDataChanged,
  onNavigate,
}: AgendaKerjaViewProps) {
  const isBpp = profile.role === 'BPP';
  const [settleTarget, setSettleTarget] = useState<AdvanceRecord | null>(null);
  const [entryKind, setEntryKind] = useState<'PERTANGGUNGJAWABAN' | 'PENGEMBALIAN_SISA'>(
    'PERTANGGUNGJAWABAN',
  );
  const [recordDate, setRecordDate] = useState(new Date().toISOString().slice(0, 10));
  const [proofNumber, setProofNumber] = useState('');
  const [accountId, setAccountId] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<'Kas Tunai' | 'Transfer Bank'>('Kas Tunai');
  const [amount, setAmount] = useState(0);
  const [description, setDescription] = useState('');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const subMap = useMemo(() => new Map(subActivities.map((s) => [s.id, s])), [subActivities]);

  const agenda = useMemo(() => {
    const fyId = activeFiscalYear?.id;
    const today = new Date();
    const todayStr = today.toISOString().slice(0, 10);

    const unpostedReceipts = fundReceipts.filter(
      (r) =>
        (!fyId || r.fiscal_year_id === fyId) &&
        r.status === 'TERCATAT' &&
        !bookkeepingPostingBatches.some(
          (b) => b.source_type === 'FUND_RECEIPT' && b.source_id === r.id && b.bookkeeping_status === 'SUDAH_DIBUKUKAN',
        ),
    );

    const unpostedPaidTransactions = transactions.filter(
      (t) =>
        (!fyId || t.fiscal_year_id === fyId) &&
        (t.status === 'DIBAYAR' || t.status === 'DIPERTANGGUNGJAWABKAN') &&
        !bookkeepingPostingBatches.some(
          (b) => b.source_type === 'TRANSACTION' && b.source_id === t.id && b.bookkeeping_status === 'SUDAH_DIBUKUKAN',
        ),
    );

    const unremittedTaxes = taxRecords.filter(
      (tr) => (!fyId || tr.fiscal_year_id === fyId) && tr.status === 'BELUM_DISETOR',
    );

    const overdueOrUrgentTaxes = unremittedTaxes.filter((tr) => {
      if (!tr.due_date) return false;
      const due = new Date(tr.due_date);
      const diffDays = (due.getTime() - today.getTime()) / (1000 * 60 * 60 * 24);
      return diffDays <= 7;
    });

    const incompleteSpjTx = transactions.filter(
      (t) =>
        (!fyId || t.fiscal_year_id === fyId) &&
        t.status !== 'DIBATALKAN' &&
        t.status !== 'DRAFT' &&
        t.spj_status !== 'LENGKAP_ADMINISTRASI' &&
        t.spj_status !== 'DITUTUP' &&
        (isBpp || t.pptk_id === profile.id),
    );

    const openAdvances = advanceRecords.filter((adv) => {
      if (fyId && adv.fiscal_year_id !== fyId) return false;
      if (!isBpp && adv.pptk_id !== profile.id) return false;
      return computeAdvanceRemaining(adv) > 0 && adv.status !== 'BATAL';
    });

    const pendingAdvanceReviews = advanceAccountabilities.filter(
      (a) => a.verification_status === 'MENUNGGU',
    );

    const currentYear = activeFiscalYear?.year ?? today.getFullYear();
    const currentMonth = today.getMonth() + 1;
    const currentPeriod = bookkeepingPeriods.find(
      (p) =>
        (!fyId || p.fiscal_year_id === fyId) &&
        p.period_year === currentYear &&
        p.period_month === currentMonth,
    );

    return {
      todayStr,
      currentYear,
      currentMonth,
      currentPeriod,
      unpostedReceipts,
      unpostedPaidTransactions,
      unremittedTaxes,
      overdueOrUrgentTaxes,
      incompleteSpjTx,
      openAdvances,
      pendingAdvanceReviews,
    };
  }, [
    activeFiscalYear,
    fundReceipts,
    bookkeepingPostingBatches,
    transactions,
    taxRecords,
    advanceRecords,
    advanceAccountabilities,
    bookkeepingPeriods,
    isBpp,
    profile.id,
  ]);

  const handleSubmitAdvanceSettlement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settleTarget) return;
    setBusy(true);
    setFeedback(null);
    try {
      await submitAdvanceAccountability(profile, previewMode, {
        advanceId: settleTarget.id,
        entryKind,
        recordDate,
        proofNumber: proofNumber.trim() || `SPJ-PJR-${Date.now().toString().slice(-5)}`,
        subActivityId: settleTarget.sub_activity_id,
        accountId: accountId || settleTarget.account_id || null,
        paymentMethod: entryKind === 'PENGEMBALIAN_SISA' ? paymentMethod : null,
        bankAccountId:
          entryKind === 'PENGEMBALIAN_SISA' && paymentMethod === 'Transfer Bank'
            ? bankAccounts[0]?.id ?? null
            : null,
        cashAccountId:
          entryKind === 'PENGEMBALIAN_SISA' && paymentMethod === 'Kas Tunai'
            ? cashAccounts[0]?.id ?? null
            : null,
        amount,
        description:
          description.trim() ||
          (entryKind === 'PERTANGGUNGJAWABAN'
            ? `SPJ Panjar ${settleTarget.advance_number}`
            : `Pengembalian Sisa Panjar ${settleTarget.advance_number}`),
      });
      await onDataChanged();
      setSettleTarget(null);
      setProofNumber('');
      setAmount(0);
      setDescription('');
      setFeedback({
        type: 'ok',
        text: 'Usulan pertanggungjawaban/pengembalian panjar berhasil dikirim ke BPP untuk verifikasi & pembukuan.',
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal mengirim usulan SPJ panjar.',
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-3 rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] px-6 py-5 sm:flex-row sm:items-center">
        <div>
          <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white">
            Agenda Kerja & Pengingat Kepatuhan Keuangan
          </h2>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Pemantauan tenggat penyetoran pajak, antrean posting pembukuan, kelengkapan SPJ, dan
            penyelesaian panjar kerja
            {activeFiscalYear ? ` · TA ${activeFiscalYear.year}` : ''}
          </p>
        </div>
        <div className="flex items-center gap-2 text-xs font-medium text-slate-600 dark:text-slate-300">
          <CalendarClock className="h-4 w-4 text-[#0284C7] dark:text-sky-400" />
          <span>Periode Berjalan: {formatPeriodLabel(agenda.currentYear, agenda.currentMonth)}</span>
        </div>
      </div>

      {feedback && (
        <div
          className={`flex items-start gap-2.5 rounded-xl border px-4 py-3 text-xs ${
            feedback.type === 'ok'
              ? 'border-teal-200 dark:border-teal-500/30 bg-teal-50 dark:bg-teal-500/10 text-teal-900 dark:text-teal-200'
              : 'border-red-200 dark:border-rose-500/30 bg-red-50 dark:bg-rose-500/10 text-red-900 dark:text-rose-200'
          }`}
        >
          {feedback.type === 'ok' ? (
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#0D9488] dark:text-teal-400" />
          ) : (
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-600 dark:text-rose-400" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* Ringkasan Kepatuhan Cepat */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {isBpp && (
          <div className="rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] p-5">
            <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
              <span>Antrean Posting Pembukuan</span>
              <ClipboardCheck className="h-4 w-4 text-[#0284C7] dark:text-sky-400" />
            </div>
            <div className="mt-2.5 font-mono text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
              {agenda.unpostedReceipts.length + agenda.unpostedPaidTransactions.length}
            </div>
            <div className="mt-2 flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
              <span>
                {agenda.unpostedReceipts.length} SP2D · {agenda.unpostedPaidTransactions.length} Belanja
              </span>
              <button
                type="button"
                onClick={() => onNavigate('pembukuan', 'dashboard-pembukuan')}
                className="font-semibold text-[#0284C7] dark:text-sky-400 hover:underline"
              >
                Buka Antrean
              </button>
            </div>
          </div>
        )}

        <div className="rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>Pajak Menunggu Penyetoran</span>
            <Receipt className="h-4 w-4 text-[#D97706] dark:text-amber-400" />
          </div>
          <div className="mt-2.5 font-mono text-2xl font-bold text-[#D97706] dark:text-amber-400 tabular-nums">
            {agenda.unremittedTaxes.length}
          </div>
          <div className="mt-2 flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
            <span>{agenda.overdueOrUrgentTaxes.length} mendekati/lewat batas</span>
            {isBpp && (
              <button
                type="button"
                onClick={() => onNavigate('pembukuan', 'buku-pajak')}
                className="font-semibold text-[#0284C7] dark:text-sky-400 hover:underline"
              >
                Setor NTPN
              </button>
            )}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>SPJ Belum Lengkap</span>
            <FileCheck2 className="h-4 w-4 text-[#0F2544] dark:text-violet-300" />
          </div>
          <div className="mt-2.5 font-mono text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
            {agenda.incompleteSpjTx.length}
          </div>
          <div className="mt-2 flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
            <span>Menunggu unggah/verifikasi</span>
            <button
              type="button"
              onClick={() => onNavigate(isBpp ? 'verifikasi-spj' : 'dokumentasi-spj')}
              className="font-semibold text-[#0284C7] dark:text-sky-400 hover:underline"
            >
              Lihat SPJ
            </button>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>Panjar Belum Lunas</span>
            <Wallet className="h-4 w-4 text-[#0D9488] dark:text-teal-400" />
          </div>
          <div className="mt-2.5 font-mono text-2xl font-bold text-[#0D9488] dark:text-teal-400 tabular-nums">
            {agenda.openAdvances.length}
          </div>
          <div className="mt-2 flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
            <span>
              {isBpp ? `${agenda.pendingAdvanceReviews.length} usulan SPJ menunggu` : 'Tanggung jawab Anda'}
            </span>
            {isBpp && (
              <button
                type="button"
                onClick={() => onNavigate('pembukuan', 'buku-panjar')}
                className="font-semibold text-[#0284C7] dark:text-sky-400 hover:underline"
              >
                Buku Panjar
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Status Penutupan Buku Bulanan (Khusus BPP) */}
      {isBpp && (
        <section className="flex flex-col justify-between gap-4 rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] p-6 sm:flex-row sm:items-center">
          <div className="flex items-start gap-3">
            <Lock className="mt-0.5 h-5 w-5 shrink-0 text-[#0F2544] dark:text-violet-300" />
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                Penutupan Buku Bulanan · {formatPeriodLabel(agenda.currentYear, agenda.currentMonth)}
              </h3>
              <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
                Status periode:{' '}
                <span className="font-semibold text-slate-900 dark:text-white">
                  {agenda.currentPeriod?.status ?? 'TERBUKA (Belum Disusun)'}
                </span>
                . Lakukan pemeriksaan fisik kas (BAP Kas) dan rekonsiliasi buku sebelum mengunci
                periode di akhir bulan.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('pembukuan', 'penutupan-buku')}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F2544] dark:bg-[#7C3AED] px-4 py-2 text-xs font-medium text-white hover:bg-[#16335B] dark:hover:bg-[#6D28D9] shrink-0"
          >
            <span>Buka Penutupan Buku</span>
            <ArrowUpRight className="h-3.5 w-3.5" />
          </button>
        </section>
      )}

      {/* Daftar Panjar Terbuka & Aksi Pelaporan SPJ Panjar */}
      <section className="overflow-hidden rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B]">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-[#2B3052] px-6 py-4">
          <div>
            <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
              {isBpp ? 'Pantauan Panjar Kerja Aktif' : 'Panjar Kerja & Pertanggungjawaban Anda'}
            </h3>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              {isBpp
                ? 'Daftar panjar yang masih memiliki sisa pertanggungjawaban atau pengembalian'
                : 'Ajukan pertanggungjawaban belanja atau pengembalian sisa panjar kepada BPP'}
            </p>
          </div>
          {isBpp && (
            <button
              type="button"
              onClick={() => onNavigate('pembukuan', 'buku-panjar')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#242847]"
            >
              <span>Kelola di Buku Panjar</span>
              <ArrowUpRight className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-[#2B3052] bg-slate-50 dark:bg-[#171A30] font-semibold text-slate-700 dark:text-slate-200">
                <th className="px-4 py-3">No. Panjar</th>
                <th className="px-4 py-3">Tanggal</th>
                <th className="px-4 py-3">Subkegiatan</th>
                <th className="px-4 py-3">Tujuan</th>
                <th className="px-4 py-3 text-right">Diberikan</th>
                <th className="px-4 py-3 text-right">Sisa Belum SPJ</th>
                <th className="px-4 py-3 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-[#272D4F]">
              {agenda.openAdvances.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-6 py-8 text-center text-slate-500 dark:text-slate-400">
                    Tidak ada panjar aktif yang memiliki sisa pertanggungjawaban.
                  </td>
                </tr>
              ) : (
                agenda.openAdvances.map((adv) => {
                  const sub = subMap.get(adv.sub_activity_id);
                  const rem = computeAdvanceRemaining(adv);
                  return (
                    <tr key={adv.id} className="hover:bg-slate-50/70 dark:hover:bg-[#242847]/70">
                      <td className="px-4 py-3 font-mono font-semibold text-[#0F2544] dark:text-violet-300 whitespace-nowrap">
                        {adv.advance_number}
                      </td>
                      <td className="px-4 py-3 font-mono text-slate-600 dark:text-slate-300 whitespace-nowrap">
                        {formatDateID(adv.given_date)}
                      </td>
                      <td className="px-4 py-3 text-slate-700 dark:text-slate-200">
                        {sub ? `${sub.code} · ${sub.name}` : '-'}
                      </td>
                      <td className="px-4 py-3 text-slate-700 dark:text-slate-200">{adv.purpose}</td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums">
                        {formatRupiah(adv.given_amount)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono font-bold text-[#D97706] dark:text-amber-400 tabular-nums">
                        {formatRupiah(rem)}
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => {
                            setSettleTarget(adv);
                            setEntryKind('PERTANGGUNGJAWABAN');
                            setAccountId(adv.account_id ?? budgetAccounts[0]?.id ?? '');
                            setAmount(rem);
                            setDescription('');
                          }}
                          className="rounded-lg bg-[#0284C7] px-3 py-1.5 text-[11px] font-medium text-white hover:bg-[#0369A1]"
                        >
                          Lapor SPJ / Sisa
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Daftar Kewajiban Pajak & SPJ yang Perlu Ditindaklanjuti */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <section className="overflow-hidden rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B]">
          <div className="border-b border-slate-200 dark:border-[#2B3052] px-6 py-4">
            <h3 className="font-display text-sm font-bold text-slate-900 dark:text-white">
              Pajak Belum Disetor ({agenda.unremittedTaxes.length})
            </h3>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Pantau batas waktu penyetoran agar tidak terkena sanksi administrasi
            </p>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-[#272D4F]">
            {agenda.unremittedTaxes.length === 0 ? (
              <div className="px-6 py-8 text-center text-xs text-slate-500 dark:text-slate-400">
                Seluruh pajak tercatat sudah memiliki NTPN penyetoran.
              </div>
            ) : (
              agenda.unremittedTaxes.slice(0, 6).map((tr) => (
                <div key={tr.id} className="flex items-center justify-between gap-3 px-6 py-3 text-xs">
                  <div className="min-w-0">
                    <div className="font-semibold text-slate-900 dark:text-white">
                      {tr.tax_type} · {tr.withholding_number || 'Tanpa No. Bukti'}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      Jatuh tempo: {tr.due_date ? formatDateID(tr.due_date) : 'Belum ditetapkan'}
                    </div>
                  </div>
                  <div className="font-mono font-bold text-[#D97706] dark:text-amber-400 tabular-nums shrink-0">
                    {formatRupiah(tr.tax_amount)}
                  </div>
                </div>
              ))
            )}
          </div>
        </section>

        <section className="overflow-hidden rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B]">
          <div className="border-b border-slate-200 dark:border-[#2B3052] px-6 py-4">
            <h3 className="font-display text-sm font-bold text-slate-900 dark:text-white">
              Transaksi dengan SPJ Belum Lengkap ({agenda.incompleteSpjTx.length})
            </h3>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Dokumen pertanggungjawaban perlu dilengkapi dan diverifikasi BPP
            </p>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-[#272D4F]">
            {agenda.incompleteSpjTx.length === 0 ? (
              <div className="px-6 py-8 text-center text-xs text-slate-500 dark:text-slate-400">
                Seluruh transaksi aktif sudah memiliki kelengkapan SPJ.
              </div>
            ) : (
              agenda.incompleteSpjTx.slice(0, 6).map((tx) => (
                <div key={tx.id} className="flex items-center justify-between gap-3 px-6 py-3 text-xs">
                  <div className="min-w-0">
                    <div className="font-mono font-semibold text-[#0F2544] dark:text-violet-300 truncate">
                      {tx.tx_number} · <span className="font-sans text-slate-800 dark:text-slate-100">{tx.description}</span>
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      Status SPJ: {tx.spj_status ?? 'BELUM_LENGKAP'} · Mekanisme {tx.mechanism}
                    </div>
                  </div>
                  <div className="font-mono font-semibold text-slate-800 dark:text-slate-100 tabular-nums shrink-0">
                    {formatRupiah(tx.gross_amount)}
                  </div>
                </div>
              ))
            )}
          </div>
        </section>
      </div>

      {/* Modal Pelaporan SPJ / Pengembalian Sisa Panjar */}
      {settleTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <div className="w-full max-w-lg rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] p-6">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-[#272D4F] pb-3">
              <div>
                <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                  Pelaporan Pertanggungjawaban / Sisa Panjar
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {settleTarget.advance_number} · Sisa {formatRupiah(computeAdvanceRemaining(settleTarget))}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSettleTarget(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-[#2A2F54]"
                aria-label="Tutup modal"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSubmitAdvanceSettlement} className="mt-4 space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block font-semibold text-slate-700 dark:text-slate-200">Jenis Laporan</label>
                  <select
                    value={entryKind}
                    onChange={(e) =>
                      setEntryKind(
                        e.target.value as 'PERTANGGUNGJAWABAN' | 'PENGEMBALIAN_SISA',
                      )
                    }
                    className="w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2"
                  >
                    <option value="PERTANGGUNGJAWABAN">SPJ Belanja Panjar</option>
                    <option value="PENGEMBALIAN_SISA">Pengembalian Sisa Panjar</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-slate-700 dark:text-slate-200">Tanggal</label>
                  <input
                    type="date"
                    required
                    value={recordDate}
                    onChange={(e) => setRecordDate(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block font-semibold text-slate-700 dark:text-slate-200">Nomor Bukti</label>
                  <input
                    type="text"
                    required
                    value={proofNumber}
                    onChange={(e) => setProofNumber(e.target.value)}
                    placeholder="Kuitansi / Bukti Setor"
                    className="w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-slate-700 dark:text-slate-200">Nominal (Rp)</label>
                  <input
                    type="number"
                    min={1}
                    required
                    value={amount || ''}
                    onChange={(e) => setAmount(Number(e.target.value))}
                    className="w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 font-mono"
                  />
                </div>
              </div>

              {entryKind === 'PERTANGGUNGJAWABAN' ? (
                <div>
                  <label className="mb-1 block font-semibold text-slate-700 dark:text-slate-200">
                    Rekening Belanja (Sub Rincian Objek)
                  </label>
                  <select
                    value={accountId}
                    onChange={(e) => setAccountId(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2"
                  >
                    <option value="">-- Pilih Rekening Belanja --</option>
                    {budgetAccounts.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.code} · {a.name}
                      </option>
                    ))}
                  </select>
                </div>
              ) : (
                <div>
                  <label className="mb-1 block font-semibold text-slate-700 dark:text-slate-200">
                    Dikembalikan Ke
                  </label>
                  <select
                    value={paymentMethod}
                    onChange={(e) =>
                      setPaymentMethod(e.target.value as 'Kas Tunai' | 'Transfer Bank')
                    }
                    className="w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2"
                  >
                    <option value="Kas Tunai">Kas Tunai BPP</option>
                    <option value="Transfer Bank">Transfer ke Rekening Bank BPP</option>
                  </select>
                </div>
              )}

              <div>
                <label className="mb-1 block font-semibold text-slate-700 dark:text-slate-200">Uraian</label>
                <input
                  type="text"
                  required
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Rincian penggunaan dana atau keterangan pengembalian sisa"
                  className="w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setSettleTarget(null)}
                  className="rounded-lg border border-slate-200 dark:border-[#2B3052] px-4 py-2 font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#242847]"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="rounded-lg bg-[#0F2544] dark:bg-[#7C3AED] px-4 py-2 font-medium text-white hover:bg-[#16335B] dark:hover:bg-[#6D28D9] disabled:opacity-60"
                >
                  {busy ? 'Mengirim...' : 'Kirim ke BPP'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
