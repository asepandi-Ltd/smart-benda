import { supabase } from '../lib/supabase.ts';
import type { FundReceipt, PaymentMethod, TransactionPayment } from '../types/smartbpp.ts';

function assertClient() {
  if (!supabase) {
    throw new Error('Koneksi Supabase belum dikonfigurasi.');
  }
  return supabase;
}

export async function fetchTransactionPayments(): Promise<TransactionPayment[]> {
  const client = assertClient();
  const { data, error } = await client
    .from('transaction_payments')
    .select('*')
    .order('payment_date', { ascending: false })
    .order('created_at', { ascending: false });
  if (error) throw new Error(error.message);
  return ((data ?? []) as TransactionPayment[]).map((p) => ({
    ...p,
    gross_amount: Number(p.gross_amount ?? 0),
    tax_amount: Number(p.tax_amount ?? 0),
    net_amount: Number(p.net_amount ?? 0),
  }));
}

export async function recordTransactionPaymentRpc(params: {
  transactionId: string;
  fundReceiptId: string | null;
  paymentDate: string;
  paymentMethod: PaymentMethod;
  recipientName: string;
  recipientIdentity: string;
  bankAccountTarget: string;
  referenceNumber: string;
  tuPurpose: string;
  notes: string;
}): Promise<TransactionPayment> {
  const client = assertClient();
  const { data, error } = await client.rpc('record_transaction_payment', {
    target_tx_id: params.transactionId,
    target_fund_receipt_id: params.fundReceiptId || null,
    pay_date: params.paymentDate,
    pay_method: params.paymentMethod,
    recipient: params.recipientName.trim(),
    recipient_id_text: params.recipientIdentity.trim(),
    bank_target: params.bankAccountTarget.trim(),
    ref_no: params.referenceNumber.trim(),
    tu_purpose_text: params.tuPurpose.trim(),
    note_text: params.notes.trim(),
  });
  if (error) throw new Error(error.message);
  const payment = data as TransactionPayment;
  return {
    ...payment,
    gross_amount: Number(payment.gross_amount ?? 0),
    tax_amount: Number(payment.tax_amount ?? 0),
    net_amount: Number(payment.net_amount ?? 0),
  };
}

export async function recordTuRefundRpc(params: {
  fundReceiptId: string;
  refundDate: string;
  refundAmount: number;
  referenceNumber: string;
  notes: string;
}): Promise<TransactionPayment> {
  const client = assertClient();
  const { data, error } = await client.rpc('record_tu_refund', {
    target_fund_receipt_id: params.fundReceiptId,
    refund_date: params.refundDate,
    refund_amount: params.refundAmount,
    ref_no: params.referenceNumber.trim(),
    note_text: params.notes.trim(),
  });
  if (error) throw new Error(error.message);
  const payment = data as TransactionPayment;
  return {
    ...payment,
    gross_amount: Number(payment.gross_amount ?? 0),
    tax_amount: Number(payment.tax_amount ?? 0),
    net_amount: Number(payment.net_amount ?? 0),
  };
}

export interface FundReceiptBalanceSummary {
  receipt: FundReceipt;
  usedForExpenses: number;
  refundedAmount: number;
  remainingBalance: number;
}

export function computeReceiptBalances(
  receipts: FundReceipt[],
  payments: TransactionPayment[],
): FundReceiptBalanceSummary[] {
  return receipts
    .filter((r) => r.status === 'TERCATAT')
    .map((receipt) => {
      const linked = payments.filter(
        (p) => p.fund_receipt_id === receipt.id && p.status === 'TERCATAT',
      );
      const usedForExpenses = linked
        .filter((p) => p.payment_type === 'PEMBAYARAN_BELANJA')
        .reduce((sum, p) => sum + Number(p.gross_amount || 0), 0);
      const refundedAmount = linked
        .filter((p) => p.payment_type === 'PENGEMBALIAN_SISA_TU')
        .reduce((sum, p) => sum + Number(p.gross_amount || 0), 0);
      return {
        receipt,
        usedForExpenses,
        refundedAmount,
        remainingBalance: Math.max(0, Number(receipt.amount) - usedForExpenses - refundedAmount),
      };
    });
}
