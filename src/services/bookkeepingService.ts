import { supabase } from '../lib/supabase.ts';
import type {
  AdvanceAccountability,
  AdvanceRecord,
  BankAccount,
  BookkeepingEntry,
  BookkeepingPeriod,
  BookkeepingPostingBatch,
  CashAccount,
  CashExamination,
  CashTransfer,
  Profile,
  TaxRecord,
} from '../types/smartbpp.ts';
import { recordAuditTrail } from './auditService.ts';
import {
  previewClosePeriod,
  previewCreateBankAccount,
  previewCreateCashAccount,
  previewDepositTax,
  previewGiveAdvance,
  previewPostFundReceipt,
  previewPostTaxCollection,
  previewPostTransaction,
  previewPostTuRefund,
  previewRecordCashShift,
  previewReopenPeriod,
  previewReverseBatch,
  previewSaveCashExamination,
  previewSubmitAdvanceAccountability,
  previewVerifyAdvanceSettlement,
} from './previewStore.ts';

function assertClient() {
  if (!supabase) {
    throw new Error('Koneksi Supabase belum dikonfigurasi.');
  }
  return supabase;
}

// ============================================================================
// FETCHERS SUPABASE FASE 5
// ============================================================================

export async function fetchBankAccounts(): Promise<BankAccount[]> {
  const client = assertClient();
  const { data, error } = await client
    .from('bank_accounts')
    .select('*')
    .order('is_default', { ascending: false })
    .order('account_code', { ascending: true });
  if (error) throw new Error(error.message);
  return ((data ?? []) as BankAccount[]).map((b) => ({
    ...b,
    opening_balance: Number(b.opening_balance ?? 0),
  }));
}

export async function fetchCashAccounts(): Promise<CashAccount[]> {
  const client = assertClient();
  const { data, error } = await client
    .from('cash_accounts')
    .select('*')
    .order('is_default', { ascending: false })
    .order('code', { ascending: true });
  if (error) throw new Error(error.message);
  return ((data ?? []) as CashAccount[]).map((c) => ({
    ...c,
    opening_balance: Number(c.opening_balance ?? 0),
  }));
}

export async function fetchBookkeepingPeriods(): Promise<BookkeepingPeriod[]> {
  const client = assertClient();
  const { data, error } = await client
    .from('bookkeeping_periods')
    .select('*')
    .order('period_year', { ascending: false })
    .order('period_month', { ascending: false });
  if (error) throw new Error(error.message);
  return ((data ?? []) as BookkeepingPeriod[]).map((p) => ({
    ...p,
    opening_bku_balance: Number(p.opening_bku_balance ?? 0),
    opening_bank_balance: Number(p.opening_bank_balance ?? 0),
    opening_cash_balance: Number(p.opening_cash_balance ?? 0),
    opening_tax_balance: Number(p.opening_tax_balance ?? 0),
    opening_advance_balance: Number(p.opening_advance_balance ?? 0),
    total_receipts: Number(p.total_receipts ?? 0),
    total_expenses: Number(p.total_expenses ?? 0),
    closing_bku_balance: Number(p.closing_bku_balance ?? 0),
    closing_bank_balance: Number(p.closing_bank_balance ?? 0),
    closing_cash_balance: Number(p.closing_cash_balance ?? 0),
    closing_tax_balance: Number(p.closing_tax_balance ?? 0),
    closing_advance_balance: Number(p.closing_advance_balance ?? 0),
    bank_statement_balance: Number(p.bank_statement_balance ?? 0),
    physical_cash_count: Number(p.physical_cash_count ?? 0),
  }));
}

export async function fetchCashExaminations(): Promise<CashExamination[]> {
  const client = assertClient();
  const { data, error } = await client
    .from('cash_examinations')
    .select('*')
    .order('examination_date', { ascending: false });
  if (error) throw new Error(error.message);
  return ((data ?? []) as CashExamination[]).map((c) => ({
    ...c,
    system_cash_balance: Number(c.system_cash_balance ?? 0),
    physical_cash_total: Number(c.physical_cash_total ?? 0),
    system_bank_balance: Number(c.system_bank_balance ?? 0),
    bank_statement_balance: Number(c.bank_statement_balance ?? 0),
    cash_difference: Number(c.cash_difference ?? 0),
    bank_difference: Number(c.bank_difference ?? 0),
  }));
}

export async function fetchCashTransfers(): Promise<CashTransfer[]> {
  const client = assertClient();
  const { data, error } = await client
    .from('cash_transfers')
    .select('*')
    .order('transfer_date', { ascending: false })
    .order('created_at', { ascending: false });
  if (error) throw new Error(error.message);
  return ((data ?? []) as CashTransfer[]).map((c) => ({
    ...c,
    amount: Number(c.amount ?? 0),
  }));
}

export async function fetchAdvanceRecords(): Promise<AdvanceRecord[]> {
  const client = assertClient();
  const { data, error } = await client
    .from('advance_records')
    .select('*')
    .order('given_date', { ascending: false })
    .order('created_at', { ascending: false });
  if (error) throw new Error(error.message);
  return ((data ?? []) as AdvanceRecord[]).map((a) => ({
    ...a,
    given_amount: Number(a.given_amount ?? 0),
    accounted_amount: Number(a.accounted_amount ?? 0),
    returned_amount: Number(a.returned_amount ?? 0),
    topup_amount: Number(a.topup_amount ?? 0),
  }));
}

export async function fetchAdvanceAccountabilities(): Promise<AdvanceAccountability[]> {
  const client = assertClient();
  const { data, error } = await client
    .from('advance_accountabilities')
    .select('*')
    .order('record_date', { ascending: false })
    .order('created_at', { ascending: false });
  if (error) throw new Error(error.message);
  return ((data ?? []) as AdvanceAccountability[]).map((a) => ({
    ...a,
    amount: Number(a.amount ?? 0),
  }));
}

export async function fetchBookkeepingBatches(): Promise<BookkeepingPostingBatch[]> {
  const client = assertClient();
  const { data, error } = await client
    .from('bookkeeping_posting_batches')
    .select('*')
    .order('posting_date', { ascending: false })
    .order('created_at', { ascending: false });
  if (error) throw new Error(error.message);
  return ((data ?? []) as BookkeepingPostingBatch[]).map((b) => ({
    ...b,
    total_receipt: Number(b.total_receipt ?? 0),
    total_expense: Number(b.total_expense ?? 0),
  }));
}

export async function fetchBookkeepingEntries(): Promise<BookkeepingEntry[]> {
  const client = assertClient();
  const { data, error } = await client
    .from('bookkeeping_entries')
    .select('*')
    .order('entry_date', { ascending: true })
    .order('sequence_no', { ascending: true });
  if (error) throw new Error(error.message);
  return ((data ?? []) as BookkeepingEntry[]).map((e) => ({
    ...e,
    receipt_amount: Number(e.receipt_amount ?? 0),
    expense_amount: Number(e.expense_amount ?? 0),
    running_balance: Number(e.running_balance ?? 0),
  }));
}

export interface BookkeepingEntriesPageResult {
  items: BookkeepingEntry[];
  total_count: number;
  total_receipt: number;
  total_expense: number;
  limit: number;
  offset: number;
}

export async function fetchBookkeepingEntriesPage(params: {
  fiscalYearId: string;
  bookType: BookkeepingEntry['book_type'];
  dateFrom?: string;
  dateTo?: string;
  fundingSourceId?: string;
  subActivityId?: string;
  accountId?: string;
  bankAccountId?: string;
  cashAccountId?: string;
  search?: string;
  limit?: number;
  offset?: number;
}): Promise<BookkeepingEntriesPageResult> {
  const client = assertClient();
  const { data, error } = await client.rpc('get_bookkeeping_entries_page', {
    p_fiscal_year_id: params.fiscalYearId,
    p_book_type: params.bookType,
    p_date_from: params.dateFrom || null,
    p_date_to: params.dateTo || null,
    p_funding_source_id:
      params.fundingSourceId && params.fundingSourceId !== 'all' ? params.fundingSourceId : null,
    p_sub_activity_id:
      params.subActivityId && params.subActivityId !== 'all' ? params.subActivityId : null,
    p_account_id: params.accountId && params.accountId !== 'all' ? params.accountId : null,
    p_bank_account_id:
      params.bankAccountId && params.bankAccountId !== 'all' ? params.bankAccountId : null,
    p_cash_account_id:
      params.cashAccountId && params.cashAccountId !== 'all' ? params.cashAccountId : null,
    p_search: params.search ?? '',
    p_limit: params.limit ?? 50,
    p_offset: params.offset ?? 0,
  });
  if (error) throw new Error(error.message);
  const res = (data ?? {}) as Partial<BookkeepingEntriesPageResult>;
  return {
    items: (res.items ?? []).map((e) => ({
      ...e,
      receipt_amount: Number(e.receipt_amount ?? 0),
      expense_amount: Number(e.expense_amount ?? 0),
      running_balance: Number(e.running_balance ?? 0),
    })),
    total_count: Number(res.total_count ?? 0),
    total_receipt: Number(res.total_receipt ?? 0),
    total_expense: Number(res.total_expense ?? 0),
    limit: Number(res.limit ?? 50),
    offset: Number(res.offset ?? 0),
  };
}

export interface WorkspaceSummaryCounts {
  total_pagu: number;
  realisasi_up_gu: number;
  realisasi_tu: number;
  realisasi_ls: number;
  total_funds_received: number;
  unremitted_tax_non_ls: number;
  open_advance_balance: number;
  pending_spj_docs: number;
  tx_count: number;
  entry_count: number;
}

export async function fetchWorkspaceSummaryCounts(
  fiscalYearId: string,
  fundingSourceId?: string,
): Promise<WorkspaceSummaryCounts> {
  const client = assertClient();
  const { data, error } = await client.rpc('get_workspace_summary_counts', {
    p_fiscal_year_id: fiscalYearId,
    p_funding_source_id: fundingSourceId && fundingSourceId !== 'all' ? fundingSourceId : null,
  });
  if (error) throw new Error(error.message);
  const row = (data ?? {}) as Partial<WorkspaceSummaryCounts>;
  return {
    total_pagu: Number(row.total_pagu ?? 0),
    realisasi_up_gu: Number(row.realisasi_up_gu ?? 0),
    realisasi_tu: Number(row.realisasi_tu ?? 0),
    realisasi_ls: Number(row.realisasi_ls ?? 0),
    total_funds_received: Number(row.total_funds_received ?? 0),
    unremitted_tax_non_ls: Number(row.unremitted_tax_non_ls ?? 0),
    open_advance_balance: Number(row.open_advance_balance ?? 0),
    pending_spj_docs: Number(row.pending_spj_docs ?? 0),
    tx_count: Number(row.tx_count ?? 0),
    entry_count: Number(row.entry_count ?? 0),
  };
}

// ============================================================================
// MUTATIONS & RPC WRAPPERS (DUAL MODE: SUPABASE RPC / PREVIEW)
// ============================================================================

export async function createBankAccount(
  actor: Profile,
  previewMode: boolean,
  payload: {
    fiscal_year_id: string | null;
    funding_source_id: string | null;
    account_code: string;
    bank_name: string;
    account_number: string;
    account_holder: string;
    opening_balance: number;
    is_default: boolean;
    notes: string;
  },
): Promise<BankAccount> {
  if (previewMode) {
    return previewCreateBankAccount(actor, payload);
  }
  const client = assertClient();
  if (payload.is_default) {
    await client
      .from('bank_accounts')
      .update({ is_default: false })
      .eq('bidang', actor.bidang);
  }
  const { data, error } = await client
    .from('bank_accounts')
    .insert({
      fiscal_year_id: payload.fiscal_year_id || null,
      funding_source_id: payload.funding_source_id || null,
      bidang: actor.bidang,
      account_code: payload.account_code.trim().toUpperCase(),
      bank_name: payload.bank_name.trim(),
      account_number: payload.account_number.trim(),
      account_holder: payload.account_holder.trim(),
      opening_balance: Number(payload.opening_balance || 0),
      is_default: payload.is_default,
      is_active: true,
      notes: payload.notes.trim(),
      created_by: actor.id,
    })
    .select('*')
    .single();
  if (error) throw new Error(error.message);
  const created = data as BankAccount;
  await recordAuditTrail({
    actor,
    module: 'Master Rekening Bank',
    action: 'CREATE',
    entityType: 'bank_accounts',
    entityId: created.id,
    summary: `Menambahkan rekening bank ${created.bank_name} (${created.account_number})`,
    beforeData: null,
    afterData: { account_code: created.account_code, account_number: created.account_number },
  });
  return { ...created, opening_balance: Number(created.opening_balance ?? 0) };
}

export async function createCashAccount(
  actor: Profile,
  previewMode: boolean,
  payload: {
    fiscal_year_id: string | null;
    code: string;
    name: string;
    opening_balance: number;
    is_default: boolean;
    notes: string;
  },
): Promise<CashAccount> {
  if (previewMode) {
    return previewCreateCashAccount(actor, payload);
  }
  const client = assertClient();
  if (payload.is_default) {
    await client
      .from('cash_accounts')
      .update({ is_default: false })
      .eq('bidang', actor.bidang);
  }
  const { data, error } = await client
    .from('cash_accounts')
    .insert({
      fiscal_year_id: payload.fiscal_year_id || null,
      bidang: actor.bidang,
      code: payload.code.trim().toUpperCase(),
      name: payload.name.trim(),
      custodian_id: actor.id,
      opening_balance: Number(payload.opening_balance || 0),
      is_default: payload.is_default,
      is_active: true,
      notes: payload.notes.trim(),
      created_by: actor.id,
    })
    .select('*')
    .single();
  if (error) throw new Error(error.message);
  const created = data as CashAccount;
  await recordAuditTrail({
    actor,
    module: 'Master Kas Tunai',
    action: 'CREATE',
    entityType: 'cash_accounts',
    entityId: created.id,
    summary: `Menambahkan akun kas tunai ${created.code} — ${created.name}`,
    beforeData: null,
    afterData: { code: created.code, name: created.name },
  });
  return { ...created, opening_balance: Number(created.opening_balance ?? 0) };
}

export async function postFundReceiptToBookkeeping(
  actor: Profile,
  previewMode: boolean,
  receiptId: string,
  bankAccountId?: string,
): Promise<BookkeepingPostingBatch> {
  if (previewMode) {
    return previewPostFundReceipt(actor, receiptId, bankAccountId);
  }
  const client = assertClient();
  const { data, error } = await client.rpc('post_fund_receipt_to_bookkeeping', {
    target_receipt_id: receiptId,
    target_bank_account_id: bankAccountId || null,
  });
  if (error) throw new Error(error.message);
  return data as BookkeepingPostingBatch;
}

export async function postTransactionToBookkeeping(
  actor: Profile,
  previewMode: boolean,
  txId: string,
  bankAccountId?: string,
  cashAccountId?: string,
): Promise<BookkeepingPostingBatch> {
  if (previewMode) {
    return previewPostTransaction(actor, txId, bankAccountId, cashAccountId);
  }
  const client = assertClient();
  const { data, error } = await client.rpc('post_transaction_to_bookkeeping', {
    target_tx_id: txId,
    target_bank_account_id: bankAccountId || null,
    target_cash_account_id: cashAccountId || null,
  });
  if (error) throw new Error(error.message);
  return data as BookkeepingPostingBatch;
}

export async function postTuRefundToBookkeeping(
  actor: Profile,
  previewMode: boolean,
  paymentId: string,
  bankAccountId?: string,
): Promise<BookkeepingPostingBatch> {
  if (previewMode) {
    return previewPostTuRefund(actor, paymentId, bankAccountId);
  }
  const client = assertClient();
  const { data, error } = await client.rpc('post_tu_refund_to_bookkeeping', {
    target_payment_id: paymentId,
    target_bank_account_id: bankAccountId || null,
  });
  if (error) throw new Error(error.message);
  return data as BookkeepingPostingBatch;
}

export async function recordAndPostCashShift(
  actor: Profile,
  previewMode: boolean,
  params: {
    fiscalYearId: string;
    transferDate: string;
    direction: 'BANK_TO_CASH' | 'CASH_TO_BANK';
    bankAccountId: string;
    cashAccountId: string;
    fundingSourceId?: string | null;
    amount: number;
    proofNumber: string;
    description: string;
  },
): Promise<CashTransfer> {
  if (previewMode) {
    return previewRecordCashShift(actor, params);
  }
  const client = assertClient();
  const { data, error } = await client.rpc('record_and_post_cash_shift', {
    p_fiscal_year_id: params.fiscalYearId,
    p_transfer_date: params.transferDate,
    p_direction: params.direction,
    p_bank_account_id: params.bankAccountId,
    p_cash_account_id: params.cashAccountId,
    p_funding_source_id: params.fundingSourceId || null,
    p_amount: params.amount,
    p_proof_number: params.proofNumber.trim(),
    p_description: params.description.trim(),
  });
  if (error) throw new Error(error.message);
  return data as CashTransfer;
}

export async function postTaxCollectionToBookkeeping(
  actor: Profile,
  previewMode: boolean,
  taxId: string,
): Promise<BookkeepingPostingBatch> {
  if (previewMode) {
    return previewPostTaxCollection(actor, taxId);
  }
  const client = assertClient();
  const { data, error } = await client.rpc('post_tax_collection_to_bookkeeping', {
    target_tax_id: taxId,
  });
  if (error) throw new Error(error.message);
  return data as BookkeepingPostingBatch;
}

export async function recordAndPostTaxDeposit(
  actor: Profile,
  previewMode: boolean,
  params: {
    taxId: string;
    depositedAt: string;
    ntpn: string;
    billingCode?: string;
    depositMethod?: 'Transfer Bank' | 'Kas Tunai';
    bankAccountId?: string;
    cashAccountId?: string;
    notes?: string;
  },
): Promise<TaxRecord> {
  if (previewMode) {
    return previewDepositTax(actor, params);
  }
  const client = assertClient();
  const { data, error } = await client.rpc('record_and_post_tax_deposit', {
    target_tax_id: params.taxId,
    p_deposited_at: params.depositedAt,
    p_ntpn: params.ntpn.trim(),
    p_billing_code: (params.billingCode ?? '').trim(),
    p_deposit_method: params.depositMethod ?? 'Transfer Bank',
    p_bank_account_id: params.bankAccountId || null,
    p_cash_account_id: params.cashAccountId || null,
    p_notes: (params.notes ?? '').trim(),
  });
  if (error) throw new Error(error.message);
  return data as TaxRecord;
}

export async function giveAndPostAdvance(
  actor: Profile,
  previewMode: boolean,
  params: {
    fiscalYearId: string;
    fundingSourceId: string;
    subActivityId: string;
    accountId: string | null;
    pptkId: string;
    givenDate: string;
    proofNumber: string;
    purpose: string;
    paymentMethod: 'Kas Tunai' | 'Transfer Bank';
    bankAccountId?: string | null;
    cashAccountId?: string | null;
    amount: number;
    notes?: string;
  },
): Promise<AdvanceRecord> {
  if (previewMode) {
    return previewGiveAdvance(actor, params);
  }
  const client = assertClient();
  const { data, error } = await client.rpc('give_and_post_advance', {
    p_fiscal_year_id: params.fiscalYearId,
    p_funding_source_id: params.fundingSourceId,
    p_sub_activity_id: params.subActivityId,
    p_account_id: params.accountId || null,
    p_pptk_id: params.pptkId,
    p_given_date: params.givenDate,
    p_proof_number: params.proofNumber.trim(),
    p_purpose: params.purpose.trim(),
    p_payment_method: params.paymentMethod,
    p_bank_account_id: params.bankAccountId || null,
    p_cash_account_id: params.cashAccountId || null,
    p_amount: params.amount,
    p_notes: (params.notes ?? '').trim(),
  });
  if (error) throw new Error(error.message);
  return data as AdvanceRecord;
}

export async function submitAdvanceAccountability(
  actor: Profile,
  previewMode: boolean,
  payload: {
    advanceId: string;
    entryKind: 'PERTANGGUNGJAWABAN' | 'PENGEMBALIAN_SISA' | 'TAMBAHAN_PEMBAYARAN';
    recordDate: string;
    proofNumber: string;
    subActivityId: string;
    accountId: string | null;
    paymentMethod: 'Kas Tunai' | 'Transfer Bank' | null;
    bankAccountId: string | null;
    cashAccountId: string | null;
    amount: number;
    description: string;
  },
): Promise<AdvanceAccountability> {
  if (previewMode) {
    return previewSubmitAdvanceAccountability(actor, payload);
  }
  const client = assertClient();
  const { data, error } = await client
    .from('advance_accountabilities')
    .insert({
      advance_id: payload.advanceId,
      entry_kind: payload.entryKind,
      record_date: payload.recordDate,
      proof_number: payload.proofNumber.trim(),
      sub_activity_id: payload.subActivityId,
      account_id: payload.accountId || null,
      payment_method: payload.paymentMethod,
      bank_account_id: payload.bankAccountId || null,
      cash_account_id: payload.cashAccountId || null,
      amount: Number(payload.amount),
      description: payload.description.trim(),
      verification_status: 'MENUNGGU',
      submitted_by: actor.id,
    })
    .select('*')
    .single();
  if (error) throw new Error(error.message);
  return data as AdvanceAccountability;
}

export async function verifyAndPostAdvanceSettlement(
  actor: Profile,
  previewMode: boolean,
  acctId: string,
  nextStatus: 'DISETUJUI' | 'DITOLAK',
  note = '',
): Promise<AdvanceAccountability> {
  if (previewMode) {
    return previewVerifyAdvanceSettlement(actor, acctId, nextStatus, note);
  }
  const client = assertClient();
  const { data, error } = await client.rpc('verify_and_post_advance_settlement', {
    target_acct_id: acctId,
    next_verification_status: nextStatus,
    note_text: note.trim(),
  });
  if (error) throw new Error(error.message);
  return data as AdvanceAccountability;
}

export async function reverseBookkeepingBatch(
  actor: Profile,
  previewMode: boolean,
  batchId: string,
  reason: string,
): Promise<BookkeepingPostingBatch> {
  if (previewMode) {
    return previewReverseBatch(actor, batchId, reason);
  }
  const client = assertClient();
  const { data, error } = await client.rpc('reverse_bookkeeping_batch', {
    target_batch_id: batchId,
    reason_text: reason.trim(),
  });
  if (error) throw new Error(error.message);
  return data as BookkeepingPostingBatch;
}

export async function closeBookkeepingPeriod(
  actor: Profile,
  previewMode: boolean,
  params: {
    fiscalYearId: string;
    year: number;
    month: number;
    bankStatementBalance: number;
    physicalCashCount: number;
    reconciliationNotes: string;
    discrepancyNotes: string;
    lockNow: boolean;
  },
): Promise<BookkeepingPeriod> {
  if (previewMode) {
    return previewClosePeriod(actor, params);
  }
  const client = assertClient();
  const { data, error } = await client.rpc('close_bookkeeping_period', {
    target_fy_id: params.fiscalYearId,
    p_year: params.year,
    p_month: params.month,
    p_bank_statement_balance: params.bankStatementBalance,
    p_physical_cash_count: params.physicalCashCount,
    p_reconciliation_notes: params.reconciliationNotes.trim(),
    p_discrepancy_notes: params.discrepancyNotes.trim(),
    p_lock_now: params.lockNow,
  });
  if (error) throw new Error(error.message);
  return data as BookkeepingPeriod;
}

export async function reopenBookkeepingPeriod(
  actor: Profile,
  previewMode: boolean,
  periodId: string,
  reason: string,
): Promise<BookkeepingPeriod> {
  if (previewMode) {
    return previewReopenPeriod(actor, periodId, reason);
  }
  const client = assertClient();
  const { data, error } = await client.rpc('reopen_bookkeeping_period', {
    target_period_id: periodId,
    reason_text: reason.trim(),
  });
  if (error) throw new Error(error.message);
  return data as BookkeepingPeriod;
}

export async function saveCashExamination(
  actor: Profile,
  previewMode: boolean,
  payload: Omit<CashExamination, 'id' | 'bidang' | 'created_by' | 'created_at' | 'updated_at'>,
): Promise<CashExamination> {
  if (previewMode) {
    return previewSaveCashExamination(actor, payload);
  }
  const client = assertClient();
  const { data, error } = await client
    .from('cash_examinations')
    .insert({
      ...payload,
      bidang: actor.bidang,
      created_by: actor.id,
    })
    .select('*')
    .single();
  if (error) throw new Error(error.message);
  const created = data as CashExamination;
  await recordAuditTrail({
    actor,
    module: 'Penutupan Buku',
    action: 'SAVE_CASH_EXAMINATION',
    entityType: 'cash_examinations',
    entityId: created.id,
    summary: `Menyimpan Berita Acara Pemeriksaan Kas ${created.document_number}`,
    beforeData: null,
    afterData: {
      document_number: created.document_number,
      physical_cash_total: created.physical_cash_total,
      cash_difference: created.cash_difference,
    },
  });
  return created;
}
