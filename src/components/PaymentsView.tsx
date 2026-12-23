import { useMemo, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  Banknote,
  Building2,
  CheckCircle2,
  Info,
  Landmark,
  RotateCcw,
  Search,
  Wallet,
  X,
} from 'lucide-react';
import { formatDateID, formatRupiah } from '../lib/format.ts';
import {
  computeReceiptBalances,
  recordTransactionPaymentRpc,
  recordTuRefundRpc,
} from '../services/paymentService.ts';
import type {
  FiscalYear,
  FundReceipt,
  FundingSource,
  PaymentMethod,
  Profile,
  SubActivityItem,
  TransactionPayment,
  TransactionRecord,
} from '../types/smartbpp.ts';
import { Pagination } from './Pagination.tsx';

interface PaymentsViewProps {
  profile: Profile;
  activeFiscalYear: FiscalYear | null;
  fundingSources: FundingSource[];
  subActivities: SubActivityItem[];
  fundReceipts: FundReceipt[];
  transactions: TransactionRecord[];
  transactionPayments: TransactionPayment[];
  onDataChanged: () => Promise<void>;
}

const PAGE_SIZE = 8;

type PaymentTab = 'queue' | 'tu-monitoring' | 'history';

export function PaymentsView({
  profile,
  activeFiscalYear,
  fundingSources,
  subActivities,
  fundReceipts,
  transactions,
  transactionPayments,
  onDataChanged,
}: PaymentsViewProps) {
  const isBpp = profile.role === 'BPP';

  const [tab, setTab] = useState<PaymentTab>('queue');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);

  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null,
  );
  const [submitting, setSubmitting] = useState(false);

  // Modal Catat Pembayaran Transaksi
  const [payTarget, setPayTarget] = useState<TransactionRecord | null>(null);
  const [payDate, setPayDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [payMethod, setPayMethod] = useState<PaymentMethod>('Transfer Bank');
  const [payReceiptId, setPayReceiptId] = useState('');
  const [payRecipient, setPayRecipient] = useState('');
  const [payRecipientIdentity, setPayRecipientIdentity] = useState('');
  const [payBankTarget, setPayBankTarget] = useState('');
  const [payRefNo, setPayRefNo] = useState('');
  const [payTuPurpose, setPayTuPurpose] = useState('');
  const [payNotes, setPayNotes] = useState('');

  // Modal Pengembalian Sisa TU
  const [refundReceipt, setRefundReceipt] = useState<FundReceipt | null>(null);
  const [refundDate, setRefundDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [refundAmount, setRefundAmount] = useState('');
  const [refundRefNo, setRefundRefNo] = useState('');
  const [refundNotes, setRefundNotes] = useState('');

  const subMap = useMemo(() => new Map(subActivities.map((s) => [s.id, s])), [subActivities]);
  const fsMap = useMemo(() => new Map(fundingSources.map((f) => [f.id, f])), [fundingSources]);
  const txMap = useMemo(() => new Map(transactions.map((t) => [t.id, t])), [transactions]);
  const receiptMap = useMemo(() => new Map(fundReceipts.map((r) => [r.id, r])), [fundReceipts]);

  const receiptBalances = useMemo(
    () => computeReceiptBalances(fundReceipts, transactionPayments),
    [fundReceipts, transactionPayments],
  );

  // Ringkasan Likuiditas BPP per Mekanisme
  const summary = useMemo(() => {
    const activeReceipts = fundReceipts.filter(
      (r) =>
        r.status === 'TERCATAT' &&
        (!activeFiscalYear || r.fiscal_year_id === activeFiscalYear.id),
    );
    const activePayments = transactionPayments.filter(
      (p) =>
        p.status === 'TERCATAT' &&
        (!activeFiscalYear || p.fiscal_year_id === activeFiscalYear.id),
    );

    const upGuReceived = activeReceipts
      .filter((r) => r.mechanism === 'UP' || r.mechanism === 'GU')
      .reduce((s, r) => s + Number(r.amount || 0), 0);
    const upGuPaid = activePayments
      .filter((p) => p.mechanism === 'UP/GU')
      .reduce((s, p) => s + Number(p.gross_amount || 0), 0);

    const tuReceived = activeReceipts
      .filter((r) => r.mechanism === 'TU')
      .reduce((s, r) => s + Number(r.amount || 0), 0);
    const tuUsed = activePayments
      .filter((p) => p.mechanism === 'TU' && p.payment_type === 'PEMBAYARAN_BELANJA')
      .reduce((s, p) => s + Number(p.gross_amount || 0), 0);
    const tuRefunded = activePayments
      .filter((p) => p.mechanism === 'TU' && p.payment_type === 'PENGEMBALIAN_SISA_TU')
      .reduce((s, p) => s + Number(p.gross_amount || 0), 0);

    const lsRealized = activePayments
      .filter((p) => p.mechanism === 'LS')
      .reduce((s, p) => s + Number(p.gross_amount || 0), 0);

    return {
      upGuRemaining: Math.max(0, upGuReceived - upGuPaid),
      tuReceived,
      tuRemaining: Math.max(0, tuReceived - tuUsed - tuRefunded),
      lsRealized,
    };
  }, [fundReceipts, transactionPayments, activeFiscalYear]);

  const unpaidQueue = useMemo(() => {
    const q = search.trim().toLowerCase();
    return transactions.filter((t) => {
      if (!isBpp && t.pptk_id !== profile.id) return false;
      if (t.status === 'DIBATALKAN' || t.status === 'DRAFT' || t.status === 'DIKEMBALIKAN') {
        return false;
      }
      if ((t.payment_status ?? 'BELUM_DIBAYAR') === 'DIBAYAR') return false;
      if (!q) return true;
      return (
        t.tx_number.toLowerCase().includes(q) ||
        t.description.toLowerCase().includes(q) ||
        t.recipient_name.toLowerCase().includes(q)
      );
    });
  }, [transactions, isBpp, profile.id, search]);

  const tuSummaries = useMemo(
    () => receiptBalances.filter((rb) => rb.receipt.mechanism === 'TU'),
    [receiptBalances],
  );

  const filteredHistory = useMemo(() => {
    const q = search.trim().toLowerCase();
    return transactionPayments.filter((p) => {
      const tx = p.transaction_id ? txMap.get(p.transaction_id) : undefined;
      if (!isBpp && tx && tx.pptk_id !== profile.id) return false;
      if (!q) return true;
      return (
        p.payment_number.toLowerCase().includes(q) ||
        p.recipient_name.toLowerCase().includes(q) ||
        p.reference_number.toLowerCase().includes(q) ||
        (tx?.tx_number.toLowerCase().includes(q) ?? false)
      );
    });
  }, [transactionPayments, txMap, isBpp, profile.id, search]);

  const paginatedHistory = useMemo(
    () => filteredHistory.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE),
    [filteredHistory, page],
  );

  const matchingReceiptsForTarget = useMemo(() => {
    if (!payTarget || payTarget.mechanism === 'LS') return [];
    return receiptBalances.filter((rb) => {
      if (rb.receipt.fiscal_year_id !== payTarget.fiscal_year_id) return false;
      if (payTarget.mechanism === 'TU') return rb.receipt.mechanism === 'TU';
      return rb.receipt.mechanism === 'UP' || rb.receipt.mechanism === 'GU';
    });
  }, [payTarget, receiptBalances]);

  const openPayModal = (tx: TransactionRecord) => {
    setPayTarget(tx);
    setPayDate(new Date().toISOString().slice(0, 10));
    setPayMethod(tx.mechanism === 'LS' ? 'LS BUD' : tx.payment_method);
    const matching = receiptBalances.filter((rb) =>
      tx.mechanism === 'TU'
        ? rb.receipt.mechanism === 'TU'
        : tx.mechanism === 'UP/GU'
          ? rb.receipt.mechanism === 'UP' || rb.receipt.mechanism === 'GU'
          : false,
    );
    setPayReceiptId(matching[0]?.receipt.id ?? '');
    setPayRecipient(tx.recipient_name);
    setPayRecipientIdentity(tx.recipient_identity ?? '');
    setPayBankTarget(tx.destination_account ?? '');
    setPayRefNo(tx.transfer_reference ?? '');
    setPayTuPurpose(tx.description);
    setPayNotes('');
  };

  const handleRecordPayment = async (e: FormEvent) => {
    e.preventDefault();
    if (!payTarget) return;
    setFeedback(null);

    if (payTarget.mechanism === 'TU' && !payReceiptId) {
      setFeedback({
        type: 'error',
        text: 'Pembayaran mekanisme TU wajib memilih SP2D penerimaan dana TU yang sudah tercatat di Pengelolaan Dana.',
      });
      return;
    }

    setSubmitting(true);
    try {
      const payment = await recordTransactionPaymentRpc({
        transactionId: payTarget.id,
        fundReceiptId: payTarget.mechanism === 'LS' ? null : payReceiptId || null,
        paymentDate: payDate,
        paymentMethod: payTarget.mechanism === 'LS' ? 'LS BUD' : payMethod,
        recipientName: payRecipient,
        recipientIdentity: payRecipientIdentity,
        bankAccountTarget: payBankTarget,
        referenceNumber: payRefNo,
        tuPurpose: payTuPurpose,
        notes: payNotes,
      });
      await onDataChanged();
      setPayTarget(null);
      setFeedback({
        type: 'success',
        text: `Pembayaran ${payment.payment_number} (${payment.mechanism}) berhasil dicatat sebesar netto ${formatRupiah(payment.net_amount)}.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal mencatat pembayaran transaksi.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleRecordTuRefund = async (e: FormEvent) => {
    e.preventDefault();
    if (!refundReceipt) return;
    setFeedback(null);
    const amt = Number(refundAmount);
    if (!Number.isFinite(amt) || amt <= 0) {
      setFeedback({ type: 'error', text: 'Nominal pengembalian sisa TU harus lebih dari 0.' });
      return;
    }
    if (!refundRefNo.trim()) {
      setFeedback({ type: 'error', text: 'Nomor STS / Bukti setor pengembalian wajib diisi.' });
      return;
    }

    setSubmitting(true);
    try {
      const payment = await recordTuRefundRpc({
        fundReceiptId: refundReceipt.id,
        refundDate,
        refundAmount: amt,
        referenceNumber: refundRefNo,
        notes: refundNotes,
      });
      await onDataChanged();
      setRefundReceipt(null);
      setFeedback({
        type: 'success',
        text: `Pengembalian sisa TU ${payment.payment_number} sebesar ${formatRupiah(payment.net_amount)} berhasil dicatat.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal mencatat pengembalian sisa TU.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="border-b border-slate-200 dark:border-[#2B3052] pb-5">
        <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white">
          Pembayaran Belanja (UP/GU, TU & LS)
        </h2>
        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
          Pencatatan realisasi pembayaran berdasarkan mekanisme Permendagri 77/2020, pemantauan sisa
          TU, serta pencatatan pengembalian sisa TU ke RKUD.
        </p>
      </div>

      {/* Ringkasan Likuiditas vs LS */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>Sisa Kas/Bank UP/GU Tersedia</span>
            <Wallet className="h-4 w-4 text-[#0284C7] dark:text-sky-400" />
          </div>
          <div className="mt-2.5 font-mono text-xl font-bold text-[#0F2544] dark:text-violet-300 tabular-nums">
            {isBpp ? formatRupiah(summary.upGuRemaining) : 'Terbatas BPP'}
          </div>
          <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
            Dari SP2D UP/GU tercatat dikurangi pembayaran UP/GU
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>Sisa Dana TU Belum Terpakai</span>
            <Landmark className="h-4 w-4 text-[#0D9488] dark:text-teal-400" />
          </div>
          <div className="mt-2.5 font-mono text-xl font-bold text-[#0D9488] dark:text-teal-400 tabular-nums">
            {isBpp ? formatRupiah(summary.tuRemaining) : 'Terbatas BPP'}
          </div>
          <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
            Total diterima TU: {isBpp ? formatRupiah(summary.tuReceived) : '-'}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>Pembayaran LS (Langsung BUD)</span>
            <Building2 className="h-4 w-4 text-slate-600 dark:text-slate-300" />
          </div>
          <div className="mt-2.5 font-mono text-xl font-bold text-slate-900 dark:text-white tabular-nums">
            {formatRupiah(summary.lsRealized)}
          </div>
          <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
            Non-kas BPP · Tidak menambah/mengurangi saldo BPP
          </div>
        </div>
      </div>

      <div className="flex items-start gap-2.5 rounded-xl border border-sky-200 dark:border-sky-500/30 bg-sky-50/70 dark:bg-sky-500/10 px-4 py-3 text-xs text-slate-800 dark:text-slate-100">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#0284C7] dark:text-sky-400" />
        <span>
          <strong>Prinsip Akuntansi Daerah:</strong> Pembayaran UP/GU dan TU menggunakan dana yang
          benar-benar telah diterima BPP pada menu <em>Pengelolaan Dana</em> (bukan sekadar pengajuan).
          Pembayaran LS disalurkan langsung oleh BUD ke pihak ketiga sehingga tidak mengubah kas/bank
          BPP.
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

      {/* Tabs + Search */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] p-4">
        <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 dark:bg-[#252A4B] p-1">
          <button
            type="button"
            onClick={() => {
              setTab('queue');
              setPage(1);
            }}
            className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
              tab === 'queue'
                ? 'bg-white dark:bg-[#1D213B] text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            Antrean Siap Bayar ({unpaidQueue.length})
          </button>
          {isBpp && (
            <button
              type="button"
              onClick={() => {
                setTab('tu-monitoring');
                setPage(1);
              }}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                tab === 'tu-monitoring'
                  ? 'bg-white dark:bg-[#1D213B] text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Monitoring & Sisa TU ({tuSummaries.length})
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setTab('history');
              setPage(1);
            }}
            className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
              tab === 'history'
                ? 'bg-white dark:bg-[#1D213B] text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            Pembayaran Tercatat ({filteredHistory.length})
          </button>
        </div>

        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Cari no. transaksi, penerima, referensi..."
            className="w-64 rounded-lg border border-slate-200 dark:border-[#2B3052] bg-slate-50 dark:bg-[#171A30] py-2 pr-3 pl-9 text-xs text-slate-900 dark:text-white outline-hidden focus:border-[#0284C7] focus:bg-white"
          />
        </div>
      </div>

      {/* TAB 1: ANTREAN PEMBAYARAN */}
      {tab === 'queue' && (
        <div className="overflow-hidden rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B]">
          {unpaidQueue.length === 0 ? (
            <div className="px-6 py-12 text-center text-xs text-slate-500 dark:text-slate-400">
              Tidak ada transaksi yang menunggu pencatatan pembayaran.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-[#2B3052] bg-slate-50 dark:bg-[#171A30] text-xs font-semibold text-slate-600 dark:text-slate-300">
                    <th className="px-6 py-3">No. Transaksi</th>
                    <th className="px-4 py-3">Uraian & Subkegiatan</th>
                    <th className="px-4 py-3">Penerima</th>
                    <th className="px-4 py-3">Mekanisme</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3 text-right">Netto Dibayarkan</th>
                    <th className="px-6 py-3 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-[#272D4F]">
                  {unpaidQueue.map((t) => {
                    const sub = subMap.get(t.sub_activity_id);
                    const fs = fsMap.get(t.funding_source_id);
                    return (
                      <tr key={t.id} className="hover:bg-slate-50/70 dark:hover:bg-[#242847]/70">
                        <td className="px-6 py-3.5 align-top whitespace-nowrap">
                          <div className="font-mono text-xs font-semibold text-[#0F2544] dark:text-violet-300">
                            {t.tx_number}
                          </div>
                          <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                            {formatDateID(t.tx_date)}
                          </div>
                        </td>
                        <td className="px-4 py-3.5 align-top">
                          <div className="text-xs font-semibold text-slate-900 dark:text-white">{t.description}</div>
                          <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                            {sub ? `${sub.code} · ${sub.name}` : '-'}
                            {fs ? ` · ${fs.code}` : ''}
                          </div>
                        </td>
                        <td className="px-4 py-3.5 align-top text-xs text-slate-700 dark:text-slate-200">
                          <div>{t.recipient_name}</div>
                          {t.destination_account && (
                            <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                              {t.destination_account}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3.5 align-top font-mono text-xs font-semibold text-[#0F2544] dark:text-violet-300 whitespace-nowrap">
                          {t.mechanism}
                        </td>
                        <td className="px-4 py-3.5 align-top text-xs font-medium text-[#0284C7] dark:text-sky-400 whitespace-nowrap">
                          {t.status}
                        </td>
                        <td className="px-4 py-3.5 align-top text-right font-mono text-xs tabular-nums whitespace-nowrap">
                          <div className="font-semibold text-slate-900 dark:text-white">
                            {formatRupiah(t.net_amount)}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">
                            Bruto {formatRupiah(t.gross_amount)}
                          </div>
                        </td>
                        <td className="px-6 py-3.5 align-top text-right whitespace-nowrap">
                          {isBpp ? (
                            <button
                              type="button"
                              onClick={() => openPayModal(t)}
                              className="inline-flex items-center gap-1.5 rounded-md bg-[#0D9488] px-3 py-1.5 text-xs font-medium text-white hover:bg-teal-700"
                            >
                              <Banknote className="h-3.5 w-3.5" />
                              <span>Catat Pembayaran</span>
                            </button>
                          ) : (
                            <span className="text-[11px] text-slate-400">Menunggu BPP</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: MONITORING & PENGEMBALIAN SISA TU */}
      {tab === 'tu-monitoring' && isBpp && (
        <div className="space-y-4">
          {tuSummaries.length === 0 ? (
            <div className="rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] px-6 py-12 text-center text-xs text-slate-500 dark:text-slate-400">
              Belum ada penerimaan dana TU (SP2D TU) yang tercatat pada menu Pengelolaan Dana.
            </div>
          ) : (
            tuSummaries.map(({ receipt, usedForExpenses, refundedAmount, remainingBalance }) => {
              const fs = fsMap.get(receipt.funding_source_id);
              const linkedTx = transactions.filter(
                (t) => t.fund_receipt_id === receipt.id && t.status !== 'DIBATALKAN',
              );
              return (
                <div
                  key={receipt.id}
                  className="rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] p-5 space-y-4"
                >
                  <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 dark:border-[#272D4F] pb-4">
                    <div>
                      <div className="flex items-center gap-2 font-mono text-xs font-semibold text-[#0F2544] dark:text-violet-300">
                        <span>SP2D TU: {receipt.sp2d_number}</span>
                        <span>·</span>
                        <span>{formatDateID(receipt.receipt_date)}</span>
                        {fs && <span>· {fs.code}</span>}
                      </div>
                      <h3 className="mt-1 text-sm font-semibold text-slate-900 dark:text-white">
                        {receipt.description || 'Penerimaan Tambahan Uang Persediaan (TU)'}
                      </h3>
                    </div>

                    {remainingBalance > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setRefundReceipt(receipt);
                          setRefundDate(new Date().toISOString().slice(0, 10));
                          setRefundAmount(String(remainingBalance));
                          setRefundRefNo('');
                          setRefundNotes('');
                        }}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 dark:border-amber-500/40 bg-amber-50 dark:bg-amber-500/10 px-3 py-1.5 text-xs font-medium text-amber-900 dark:text-amber-200 hover:bg-amber-100 dark:hover:bg-amber-500/20"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        <span>Catat Pengembalian Sisa TU</span>
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
                    <div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">Dana TU Diterima</div>
                      <div className="mt-0.5 font-mono text-sm font-bold text-[#0F2544] dark:text-violet-300 tabular-nums">
                        {formatRupiah(receipt.amount)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">Terpakai Belanja TU</div>
                      <div className="mt-0.5 font-mono text-sm font-semibold text-[#0284C7] dark:text-sky-400 tabular-nums">
                        {formatRupiah(usedForExpenses)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">Dikembalikan ke RKUD</div>
                      <div className="mt-0.5 font-mono text-sm font-semibold text-slate-700 dark:text-slate-200 tabular-nums">
                        {formatRupiah(refundedAmount)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">Sisa Dana TU</div>
                      <div
                        className={`mt-0.5 font-mono text-sm font-bold tabular-nums ${
                          remainingBalance > 0 ? 'text-[#D97706] dark:text-amber-400' : 'text-[#0D9488] dark:text-teal-400'
                        }`}
                      >
                        {formatRupiah(remainingBalance)}
                      </div>
                    </div>
                  </div>

                  {linkedTx.length > 0 && (
                    <div className="rounded-lg border border-slate-100 dark:border-[#272D4F] bg-slate-50/70 dark:bg-[#171A30]/90 p-3 text-xs">
                      <div className="font-semibold text-slate-700 dark:text-slate-200">
                        Transaksi & Kelengkapan SPJ TU ({linkedTx.length})
                      </div>
                      <div className="mt-2 divide-y divide-slate-200 dark:divide-[#2B3052]">
                        {linkedTx.map((tx) => (
                          <div
                            key={tx.id}
                            className="flex flex-wrap items-center justify-between gap-2 py-1.5"
                          >
                            <div>
                              <span className="font-mono font-medium text-[#0F2544] dark:text-violet-300">
                                {tx.tx_number}
                              </span>{' '}
                              · {tx.description}
                            </div>
                            <div className="flex items-center gap-3 font-mono tabular-nums">
                              <span>{formatRupiah(tx.net_amount)}</span>
                              <span className="text-[11px] font-sans font-semibold text-slate-600 dark:text-slate-300">
                                SPJ: {tx.spj_status ?? 'BELUM_LENGKAP'}
                              </span>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}

      {/* TAB 3: RIWAYAT PEMBAYARAN TERCATAT */}
      {tab === 'history' && (
        <div className="overflow-hidden rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B]">
          {filteredHistory.length === 0 ? (
            <div className="px-6 py-12 text-center text-xs text-slate-500 dark:text-slate-400">
              Belum ada pembayaran tercatat.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-[#2B3052] bg-slate-50 dark:bg-[#171A30] text-xs font-semibold text-slate-600 dark:text-slate-300">
                    <th className="px-6 py-3">No. Pembayaran & Tgl</th>
                    <th className="px-4 py-3">Jenis & Referensi Transaksi</th>
                    <th className="px-4 py-3">Mekanisme & Metode</th>
                    <th className="px-4 py-3">Penerima & Rekening</th>
                    <th className="px-6 py-3 text-right">Bruto / Netto</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-[#272D4F]">
                  {paginatedHistory.map((p) => {
                    const tx = p.transaction_id ? txMap.get(p.transaction_id) : undefined;
                    const rec = p.fund_receipt_id ? receiptMap.get(p.fund_receipt_id) : undefined;
                    return (
                      <tr key={p.id} className="hover:bg-slate-50/70 dark:hover:bg-[#242847]/70">
                        <td className="px-6 py-3.5 align-top whitespace-nowrap">
                          <div className="font-mono text-xs font-semibold text-[#0F2544] dark:text-violet-300">
                            {p.payment_number}
                          </div>
                          <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                            {formatDateID(p.payment_date)}
                          </div>
                        </td>
                        <td className="px-4 py-3.5 align-top text-xs">
                          <div className="font-semibold text-slate-900 dark:text-white">
                            {p.payment_type === 'PENGEMBALIAN_SISA_TU'
                              ? 'Pengembalian Sisa TU ke RKUD'
                              : tx
                                ? `${tx.tx_number} · ${tx.description}`
                                : 'Pembayaran Belanja'}
                          </div>
                          {rec && (
                            <div className="mt-0.5 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                              SP2D: {rec.sp2d_number}
                            </div>
                          )}
                          {p.reference_number && (
                            <div className="mt-0.5 font-mono text-[11px] text-[#0284C7] dark:text-sky-400">
                              Bukti/Ref: {p.reference_number}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3.5 align-top text-xs whitespace-nowrap">
                          <div className="font-mono font-semibold text-[#0F2544] dark:text-violet-300">
                            {p.mechanism}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">{p.payment_method}</div>
                        </td>
                        <td className="px-4 py-3.5 align-top text-xs text-slate-700 dark:text-slate-200">
                          <div>{p.recipient_name}</div>
                          {p.bank_account_target && (
                            <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                              {p.bank_account_target}
                            </div>
                          )}
                        </td>
                        <td className="px-6 py-3.5 align-top text-right font-mono text-xs tabular-nums whitespace-nowrap">
                          <div className="font-semibold text-slate-900 dark:text-white">
                            {formatRupiah(p.net_amount)}
                          </div>
                          {p.tax_amount > 0 && (
                            <div className="text-[11px] text-slate-500 dark:text-slate-400">
                              Bruto {formatRupiah(p.gross_amount)}
                            </div>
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
            totalItems={filteredHistory.length}
            pageSize={PAGE_SIZE}
            onPageChange={setPage}
          />
        </div>
      )}

      {/* MODAL CATAT PEMBAYARAN */}
      {payTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
        >
          <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] p-6 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-[#272D4F] pb-3">
              <div>
                <div className="font-mono text-xs font-semibold text-[#0284C7] dark:text-sky-400">
                  {payTarget.tx_number} · Mekanisme {payTarget.mechanism}
                </div>
                <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                  Catat Realisasi Pembayaran
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setPayTarget(null)}
                className="rounded-md p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleRecordPayment} className="mt-4 space-y-4">
              <div className="rounded-lg border border-slate-200 dark:border-[#2B3052] bg-slate-50 dark:bg-[#171A30] p-3 text-xs">
                <div className="font-semibold text-slate-900 dark:text-white">{payTarget.description}</div>
                <div className="mt-1.5 flex items-center justify-between font-mono">
                  <span className="text-slate-600 dark:text-slate-300">Netto Dibayarkan:</span>
                  <span className="text-sm font-bold text-[#0F2544] dark:text-violet-300 tabular-nums">
                    {formatRupiah(payTarget.net_amount)}
                  </span>
                </div>
                {payTarget.mechanism === 'LS' && (
                  <div className="mt-2 rounded border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] px-2.5 py-1.5 text-[11px] text-slate-600 dark:text-slate-300">
                    Pembayaran LS disalurkan langsung oleh BUD ke pihak ketiga dan tidak mengurangi
                    saldo kas/bank BPP.
                  </div>
                )}
              </div>

              {payTarget.mechanism !== 'LS' && (
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
                    Sumber SP2D Pencairan ({payTarget.mechanism})
                    {payTarget.mechanism === 'TU' ? ' (Wajib)' : ' (Opsional)'}
                  </label>
                  <select
                    required={payTarget.mechanism === 'TU'}
                    value={payReceiptId}
                    onChange={(e) => setPayReceiptId(e.target.value)}
                    className="mt-1.5 w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 text-xs text-slate-900 dark:text-white outline-hidden focus:border-[#0284C7]"
                  >
                    {payTarget.mechanism === 'UP/GU' && (
                      <option value="">-- Gunakan Saldo Kas/Bank BPP Umum --</option>
                    )}
                    {payTarget.mechanism === 'TU' && (
                      <option value="">-- Pilih SP2D Penerimaan TU --</option>
                    )}
                    {matchingReceiptsForTarget.map((rb) => (
                      <option key={rb.receipt.id} value={rb.receipt.id}>
                        {rb.receipt.sp2d_number} ({rb.receipt.mechanism}) · Sisa{' '}
                        {formatRupiah(rb.remainingBalance)}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
                    Tanggal Pembayaran
                  </label>
                  <input
                    type="date"
                    required
                    value={payDate}
                    onChange={(e) => setPayDate(e.target.value)}
                    className="mt-1.5 w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 text-xs text-slate-900 dark:text-white outline-hidden focus:border-[#0284C7]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
                    Metode Pembayaran
                  </label>
                  <select
                    disabled={payTarget.mechanism === 'LS'}
                    value={payTarget.mechanism === 'LS' ? 'LS BUD' : payMethod}
                    onChange={(e) => setPayMethod(e.target.value as PaymentMethod)}
                    className="mt-1.5 w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 text-xs text-slate-900 dark:text-white outline-hidden disabled:bg-slate-50"
                  >
                    <option value="Transfer Bank">Transfer Bank</option>
                    <option value="Kas Tunai">Kas Tunai</option>
                    {payTarget.mechanism === 'LS' && <option value="LS BUD">LS BUD</option>}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">Nama Penerima</label>
                  <input
                    type="text"
                    required
                    value={payRecipient}
                    onChange={(e) => setPayRecipient(e.target.value)}
                    className="mt-1.5 w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 text-xs text-slate-900 dark:text-white outline-hidden focus:border-[#0284C7]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
                    Nomor Bukti / SP2D LS / Ref Transfer
                  </label>
                  <input
                    type="text"
                    value={payRefNo}
                    onChange={(e) => setPayRefNo(e.target.value)}
                    placeholder="No. resi / SP2D / kuitansi"
                    className="mt-1.5 w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 font-mono text-xs text-slate-900 dark:text-white outline-hidden focus:border-[#0284C7]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
                    NIK / NPWP Penerima
                  </label>
                  <input
                    type="text"
                    value={payRecipientIdentity}
                    onChange={(e) => setPayRecipientIdentity(e.target.value)}
                    className="mt-1.5 w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 font-mono text-xs text-slate-900 dark:text-white outline-hidden focus:border-[#0284C7]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
                    Rekening Tujuan
                  </label>
                  <input
                    type="text"
                    value={payBankTarget}
                    onChange={(e) => setPayBankTarget(e.target.value)}
                    className="mt-1.5 w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 font-mono text-xs text-slate-900 dark:text-white outline-hidden focus:border-[#0284C7]"
                  />
                </div>
              </div>

              {payTarget.mechanism === 'TU' && (
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
                    Tujuan Penggunaan TU
                  </label>
                  <input
                    type="text"
                    value={payTuPurpose}
                    onChange={(e) => setPayTuPurpose(e.target.value)}
                    className="mt-1.5 w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 text-xs text-slate-900 dark:text-white outline-hidden focus:border-[#0284C7]"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
                  Catatan Pembayaran
                </label>
                <input
                  type="text"
                  value={payNotes}
                  onChange={(e) => setPayNotes(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 text-xs text-slate-900 dark:text-white outline-hidden focus:border-[#0284C7]"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setPayTarget(null)}
                  className="rounded-lg border border-slate-200 dark:border-[#2B3052] px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#242847]"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="rounded-lg bg-[#0D9488] px-4 py-2 text-xs font-medium text-white hover:bg-teal-700 disabled:opacity-60"
                >
                  {submitting ? 'Memproses...' : 'Simpan Pembayaran'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL PENGEMBALIAN SISA TU */}
      {refundReceipt && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] p-6 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-[#272D4F] pb-3">
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                Pengembalian Sisa TU ({refundReceipt.sp2d_number})
              </h3>
              <button
                type="button"
                onClick={() => setRefundReceipt(null)}
                className="rounded-md p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleRecordTuRefund} className="mt-4 space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
                  Tanggal Setor / Pengembalian
                </label>
                <input
                  type="date"
                  required
                  value={refundDate}
                  onChange={(e) => setRefundDate(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 text-xs outline-hidden focus:border-[#0284C7]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
                  Nominal Dikembalikan (Rp)
                </label>
                <input
                  type="number"
                  min={1}
                  required
                  value={refundAmount}
                  onChange={(e) => setRefundAmount(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 font-mono text-xs tabular-nums outline-hidden focus:border-[#0284C7]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
                  Nomor STS / Bukti Setor ke RKUD
                </label>
                <input
                  type="text"
                  required
                  value={refundRefNo}
                  onChange={(e) => setRefundRefNo(e.target.value)}
                  placeholder="STS-..."
                  className="mt-1.5 w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 font-mono text-xs outline-hidden focus:border-[#0284C7]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">Catatan</label>
                <input
                  type="text"
                  value={refundNotes}
                  onChange={(e) => setRefundNotes(e.target.value)}
                  placeholder="Penyetoran sisa dana TU ke kas daerah"
                  className="mt-1.5 w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 text-xs outline-hidden focus:border-[#0284C7]"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setRefundReceipt(null)}
                  className="rounded-lg border border-slate-200 dark:border-[#2B3052] px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#242847]"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="rounded-lg bg-[#0F2544] dark:bg-[#7C3AED] px-4 py-2 text-xs font-medium text-white hover:bg-[#16335B] dark:hover:bg-[#6D28D9] disabled:opacity-60"
                >
                  {submitting ? 'Memproses...' : 'Catat Pengembalian'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
