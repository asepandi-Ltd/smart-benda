import { supabase } from '../lib/supabase.ts';
import type {
  ExpenseType,
  PaymentMechanism,
  PaymentMethod,
  Profile,
  TaxRecord,
  TransactionRecord,
  TransactionStatus,
} from '../types/smartbpp.ts';
import { recordAuditTrail } from './auditService.ts';

function assertClient() {
  if (!supabase) {
    throw new Error('Koneksi Supabase belum dikonfigurasi.');
  }
  return supabase;
}

function generateTxNumber(mechanism: PaymentMechanism): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  const suffix = Math.random().toString(36).slice(2, 6).toUpperCase();
  const prefix = mechanism === 'LS' ? 'LS' : mechanism === 'TU' ? 'TU' : 'GU';
  return `TRX-${prefix}-${y}${m}${d}-${suffix}`;
}

export async function fetchTransactions(): Promise<TransactionRecord[]> {
  const client = assertClient();
  const { data, error } = await client
    .from('transactions')
    .select('*')
    .order('tx_date', { ascending: false })
    .order('created_at', { ascending: false });

  if (error) throw new Error(error.message);
  return ((data ?? []) as TransactionRecord[]).map((t) => ({
    ...t,
    gross_amount: Number(t.gross_amount ?? 0),
    tax_base: Number(t.tax_base ?? 0),
    tax_rate: Number(t.tax_rate ?? 0),
    tax_amount: Number(t.tax_amount ?? 0),
    net_amount: Number(t.net_amount ?? 0),
  }));
}

export async function fetchTaxRecords(): Promise<TaxRecord[]> {
  const client = assertClient();
  const { data, error } = await client
    .from('tax_records')
    .select('*')
    .order('created_at', { ascending: false });

  if (error) throw new Error(error.message);
  return ((data ?? []) as TaxRecord[]).map((r) => ({
    ...r,
    tax_base: Number(r.tax_base ?? 0),
    tax_rate: Number(r.tax_rate ?? 0),
    tax_amount: Number(r.tax_amount ?? 0),
  }));
}

export async function createTransaction(
  actor: Profile,
  payload: {
    proposal_id?: string | null;
    fiscal_year_id: string;
    program_id?: string | null;
    activity_id?: string | null;
    sub_activity_id: string;
    budget_detail_id: string | null;
    account_id: string;
    funding_source_id: string;
    pptk_id: string;
    tx_date: string;
    expense_type: ExpenseType;
    mechanism: PaymentMechanism;
    description: string;
    recipient_name: string;
    recipient_identity?: string;
    vendor_name?: string;
    invoice_number?: string;
    transfer_reference?: string;
    destination_account?: string;
    gross_amount: number;
    tax_type?: string;
    tax_base?: number;
    tax_rate?: number;
    tax_amount: number;
    payment_method: PaymentMethod;
    notes?: string;
    status?: TransactionStatus;
  },
): Promise<TransactionRecord> {
  const client = assertClient();
  const txNumber = generateTxNumber(payload.mechanism);
  const initialStatus: TransactionStatus = payload.status ?? 'DIAJUKAN';

  const insertPayload = {
    tx_number: txNumber,
    proposal_id: payload.proposal_id || null,
    fiscal_year_id: payload.fiscal_year_id,
    program_id: payload.program_id || null,
    activity_id: payload.activity_id || null,
    sub_activity_id: payload.sub_activity_id,
    budget_detail_id: payload.budget_detail_id || null,
    account_id: payload.account_id,
    funding_source_id: payload.funding_source_id,
    pptk_id: payload.pptk_id,
    tx_date: payload.tx_date,
    expense_type: payload.expense_type,
    mechanism: payload.mechanism,
    description: payload.description.trim(),
    recipient_name: payload.recipient_name.trim(),
    recipient_identity: (payload.recipient_identity ?? '').trim(),
    vendor_name: (payload.vendor_name ?? '').trim(),
    invoice_number: (payload.invoice_number ?? '').trim(),
    transfer_reference: (payload.transfer_reference ?? '').trim(),
    destination_account: (payload.destination_account ?? '').trim(),
    gross_amount: payload.gross_amount,
    tax_type: (payload.tax_type ?? '').trim(),
    tax_base: payload.tax_base ?? 0,
    tax_rate: payload.tax_rate ?? 0,
    tax_amount: payload.tax_amount,
    payment_method: payload.mechanism === 'LS' ? 'LS BUD' : payload.payment_method,
    notes: (payload.notes ?? '').trim(),
    status: initialStatus,
    payment_status: 'BELUM_DIBAYAR',
    spj_status: 'BELUM_LENGKAP',
    created_by: actor.id,
  };

  const { data, error } = await client
    .from('transactions')
    .insert(insertPayload)
    .select('*')
    .single();
  if (error) throw new Error(error.message);
  const created = data as TransactionRecord;

  await recordAuditTrail({
    actor,
    module: 'Transaksi Belanja',
    action: 'CREATE_TRANSACTION',
    entityType: 'transactions',
    entityId: created.id,
    summary: `Membuat transaksi ${created.tx_number} (${created.mechanism}) sebesar ${created.gross_amount}`,
    beforeData: null,
    afterData: {
      tx_number: created.tx_number,
      proposal_id: created.proposal_id,
      mechanism: created.mechanism,
      gross_amount: Number(created.gross_amount),
      tax_type: created.tax_type,
      tax_amount: Number(created.tax_amount),
      status: created.status,
    },
  });

  return {
    ...created,
    gross_amount: Number(created.gross_amount ?? 0),
    tax_base: Number(created.tax_base ?? 0),
    tax_rate: Number(created.tax_rate ?? 0),
    tax_amount: Number(created.tax_amount ?? 0),
    net_amount: Number(created.net_amount ?? 0),
  };
}

export async function updateTransactionContent(
  actor: Profile,
  existing: TransactionRecord,
  payload: {
    fiscal_year_id?: string;
    program_id?: string | null;
    activity_id?: string | null;
    sub_activity_id?: string;
    budget_detail_id?: string | null;
    account_id?: string;
    funding_source_id?: string;
    tx_date: string;
    expense_type: ExpenseType;
    mechanism: PaymentMechanism;
    description: string;
    recipient_name: string;
    recipient_identity?: string;
    vendor_name?: string;
    invoice_number?: string;
    transfer_reference?: string;
    destination_account?: string;
    gross_amount: number;
    tax_type?: string;
    tax_base?: number;
    tax_rate?: number;
    tax_amount: number;
    payment_method: PaymentMethod;
    notes?: string;
    status: 'DRAFT' | 'DIAJUKAN';
  },
): Promise<TransactionRecord> {
  const client = assertClient();
  const nextValues = {
    fiscal_year_id: payload.fiscal_year_id ?? existing.fiscal_year_id,
    program_id: payload.program_id === undefined ? existing.program_id : payload.program_id,
    activity_id: payload.activity_id === undefined ? existing.activity_id : payload.activity_id,
    sub_activity_id: payload.sub_activity_id ?? existing.sub_activity_id,
    budget_detail_id:
      payload.budget_detail_id === undefined ? existing.budget_detail_id : payload.budget_detail_id,
    account_id: payload.account_id ?? existing.account_id,
    funding_source_id: payload.funding_source_id ?? existing.funding_source_id,
    tx_date: payload.tx_date,
    expense_type: payload.expense_type,
    mechanism: payload.mechanism,
    description: payload.description.trim(),
    recipient_name: payload.recipient_name.trim(),
    recipient_identity: (payload.recipient_identity ?? existing.recipient_identity ?? '').trim(),
    vendor_name: (payload.vendor_name ?? existing.vendor_name ?? '').trim(),
    invoice_number: (payload.invoice_number ?? existing.invoice_number ?? '').trim(),
    transfer_reference: (payload.transfer_reference ?? existing.transfer_reference ?? '').trim(),
    destination_account: (payload.destination_account ?? existing.destination_account ?? '').trim(),
    gross_amount: payload.gross_amount,
    tax_type: (payload.tax_type ?? existing.tax_type ?? '').trim(),
    tax_base: payload.tax_base ?? existing.tax_base ?? 0,
    tax_rate: payload.tax_rate ?? existing.tax_rate ?? 0,
    tax_amount: payload.tax_amount,
    payment_method: payload.mechanism === 'LS' ? 'LS BUD' : payload.payment_method,
    notes: (payload.notes ?? existing.notes ?? '').trim(),
    status: payload.status,
  };

  const { data, error } = await client
    .from('transactions')
    .update(nextValues)
    .eq('id', existing.id)
    .select('*')
    .single();
  if (error) throw new Error(error.message);
  const updated = data as TransactionRecord;

  await recordAuditTrail({
    actor,
    module: 'Transaksi Belanja',
    action: 'UPDATE_TRANSACTION',
    entityType: 'transactions',
    entityId: existing.id,
    summary: `Memperbarui transaksi ${existing.tx_number}`,
    beforeData: {
      description: existing.description,
      gross_amount: existing.gross_amount,
      tax_amount: existing.tax_amount,
      status: existing.status,
    },
    afterData: nextValues,
  });

  return {
    ...updated,
    gross_amount: Number(updated.gross_amount ?? 0),
    tax_base: Number(updated.tax_base ?? 0),
    tax_rate: Number(updated.tax_rate ?? 0),
    tax_amount: Number(updated.tax_amount ?? 0),
    net_amount: Number(updated.net_amount ?? 0),
  };
}

export async function updateTransactionStatusByBpp(
  actor: Profile,
  existing: TransactionRecord,
  nextStatus: TransactionStatus,
  verifierNote = '',
): Promise<TransactionRecord> {
  const client = assertClient();
  const nextValues = {
    status: nextStatus,
    verifier_note: verifierNote.trim(),
    verified_by: actor.id,
    verified_at: new Date().toISOString(),
  };

  const { data, error } = await client
    .from('transactions')
    .update(nextValues)
    .eq('id', existing.id)
    .select('*')
    .single();
  if (error) throw new Error(error.message);
  const updated = data as TransactionRecord;

  await recordAuditTrail({
    actor,
    module: 'Transaksi Belanja',
    action: `STATUS_${nextStatus}`,
    entityType: 'transactions',
    entityId: existing.id,
    summary: `Mengubah status transaksi ${existing.tx_number} dari ${existing.status} menjadi ${nextStatus}`,
    beforeData: { status: existing.status, verifier_note: existing.verifier_note },
    afterData: { status: nextStatus, verifier_note: verifierNote.trim() },
  });

  return {
    ...updated,
    gross_amount: Number(updated.gross_amount ?? 0),
    tax_amount: Number(updated.tax_amount ?? 0),
    net_amount: Number(updated.net_amount ?? 0),
  };
}
