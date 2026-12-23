import { supabase } from '../lib/supabase.ts';
import type { FundReceipt, FundReceiptMechanism, Profile } from '../types/smartbpp.ts';
import { recordAuditTrail } from './auditService.ts';

function assertClient() {
  if (!supabase) {
    throw new Error('Koneksi Supabase belum dikonfigurasi.');
  }
  return supabase;
}

export async function fetchFundReceipts(): Promise<FundReceipt[]> {
  const client = assertClient();
  const { data, error } = await client
    .from('fund_receipts')
    .select('*')
    .order('receipt_date', { ascending: false });

  if (error) throw new Error(error.message);
  return ((data ?? []) as FundReceipt[]).map((r) => ({
    ...r,
    amount: Number(r.amount ?? 0),
  }));
}

export async function createFundReceipt(
  actor: Profile,
  payload: {
    fiscal_year_id: string;
    funding_source_id: string;
    mechanism: FundReceiptMechanism;
    receipt_date: string;
    sp2d_number: string;
    bank_account: string;
    amount: number;
    description: string;
  },
): Promise<FundReceipt> {
  const client = assertClient();
  const clean = {
    fiscal_year_id: payload.fiscal_year_id,
    funding_source_id: payload.funding_source_id,
    mechanism: payload.mechanism,
    receipt_date: payload.receipt_date,
    sp2d_number: payload.sp2d_number.trim(),
    bank_account: payload.bank_account.trim(),
    amount: payload.amount,
    description: payload.description.trim(),
    status: 'TERCATAT',
    created_by: actor.id,
  };

  const { data, error } = await client
    .from('fund_receipts')
    .insert(clean)
    .select('*')
    .single();
  if (error) throw new Error(error.message);
  const created = data as FundReceipt;

  await recordAuditTrail({
    actor,
    module: 'Penerimaan Dana',
    action: 'CREATE',
    entityType: 'fund_receipts',
    entityId: created.id,
    summary: `Mencatat penerimaan ${created.mechanism} SP2D ${created.sp2d_number}`,
    beforeData: null,
    afterData: {
      mechanism: created.mechanism,
      sp2d_number: created.sp2d_number,
      amount: Number(created.amount),
      receipt_date: created.receipt_date,
    },
  });

  return {
    ...created,
    amount: Number(created.amount ?? 0),
  };
}

export async function cancelFundReceipt(actor: Profile, receipt: FundReceipt): Promise<void> {
  if (receipt.bookkeeping_status === 'SUDAH_DIBUKUKAN') {
    throw new Error(
      `Penerimaan SP2D ${receipt.sp2d_number} sudah dibukukan. Lakukan koreksi/pembalikan jurnal terlebih dahulu sebelum membatalkan.`,
    );
  }
  const client = assertClient();

  const { data: activePayments, error: payCheckErr } = await client
    .from('transaction_payments')
    .select('id')
    .eq('fund_receipt_id', receipt.id)
    .eq('status', 'TERCATAT')
    .limit(1);

  if (payCheckErr) throw new Error(payCheckErr.message);
  if (activePayments && activePayments.length > 0) {
    throw new Error(
      `Penerimaan SP2D ${receipt.sp2d_number} sudah digunakan pada pembayaran transaksi aktif dan tidak dapat dibatalkan.`,
    );
  }

  const { error } = await client
    .from('fund_receipts')
    .update({ status: 'BATAL' })
    .eq('id', receipt.id);

  if (error) throw new Error(error.message);

  await recordAuditTrail({
    actor,
    module: 'Penerimaan Dana',
    action: 'SOFT_CANCEL',
    entityType: 'fund_receipts',
    entityId: receipt.id,
    summary: `Membatalkan penerimaan SP2D ${receipt.sp2d_number}`,
    beforeData: { status: receipt.status, amount: receipt.amount },
    afterData: { status: 'BATAL', amount: receipt.amount },
  });
}
