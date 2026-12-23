import { supabase } from '../lib/supabase.ts';
import type {
  ActivityItem,
  AdvanceAccountability,
  AdvanceRecord,
  AuditLog,
  BankAccount,
  BookkeepingEntry,
  BookkeepingPeriod,
  BookkeepingPostingBatch,
  BudgetAccount,
  BudgetDetail,
  BudgetRevision,
  CashAccount,
  CashExamination,
  CashTransfer,
  DocumentTypeItem,
  DpaImportBatch,
  ExpenseCategoryItem,
  ExpenseProposal,
  ExpenseProposalItem,
  ExpenseProposalLog,
  FiscalYear,
  FundReceipt,
  FundingCategory,
  FundingSource,
  PptkBudgetAllocation,
  Profile,
  ProgramItem,
  SpjChecklistItem,
  SpjDocument,
  SubActivityItem,
  TaxRateItem,
  TaxRecord,
  TransactionPayment,
  TransactionRecord,
  UserAssignment,
  UserRole,
} from '../types/smartbpp.ts';
import { fetchAuditLogs, recordAuditTrail } from './auditService.ts';
import {
  fetchAdvanceAccountabilities,
  fetchAdvanceRecords,
  fetchBankAccounts,
  fetchBookkeepingBatches,
  fetchBookkeepingEntries,
  fetchBookkeepingPeriods,
  fetchCashAccounts,
  fetchCashExaminations,
  fetchCashTransfers,
} from './bookkeepingService.ts';
import {
  fetchBudgetAccounts,
  fetchBudgetDetails,
  fetchBudgetRevisions,
  fetchPptkBudgetAllocations,
} from './budgetService.ts';
import { fetchDocuments } from './documentService.ts';
import { fetchDpaImportBatches } from './dpaImportService.ts';
import { fetchFundReceipts } from './fundReceiptService.ts';
import { fetchTransactionPayments } from './paymentService.ts';
import {
  fetchDocumentTypes,
  fetchExpenseCategories,
  fetchSpjChecklists,
  fetchTaxRates,
} from './phase4MasterService.ts';
import {
  fetchExpenseProposalItems,
  fetchExpenseProposalLogs,
  fetchExpenseProposals,
} from './proposalService.ts';
import { fetchTaxRecords, fetchTransactions } from './transactionService.ts';
import { fetchProfiles, fetchUserAssignments, updateUserByBpp } from './userService.ts';

function assertClient() {
  if (!supabase) {
    throw new Error('Koneksi Supabase belum dikonfigurasi.');
  }
  return supabase;
}

export interface Phase1Snapshot {
  fiscalYears: FiscalYear[];
  fundingSources: FundingSource[];
  programs: ProgramItem[];
  activities: ActivityItem[];
  subActivities: SubActivityItem[];
  profiles: Profile[];
  auditLogs: AuditLog[];
}

export interface WorkspaceSnapshot extends Phase1Snapshot {
  userAssignments: UserAssignment[];
  budgetAccounts: BudgetAccount[];
  budgetDetails: BudgetDetail[];
  fundReceipts: FundReceipt[];
  transactions: TransactionRecord[];
  documents: SpjDocument[];
  taxRecords: TaxRecord[];
  dpaImportBatches: DpaImportBatch[];
  budgetRevisions: BudgetRevision[];
  pptkAllocations: PptkBudgetAllocation[];
  expenseCategories: ExpenseCategoryItem[];
  taxRates: TaxRateItem[];
  documentTypes: DocumentTypeItem[];
  spjChecklists: SpjChecklistItem[];
  expenseProposals: ExpenseProposal[];
  expenseProposalItems: ExpenseProposalItem[];
  expenseProposalLogs: ExpenseProposalLog[];
  transactionPayments: TransactionPayment[];
  bankAccounts: BankAccount[];
  cashAccounts: CashAccount[];
  bookkeepingPeriods: BookkeepingPeriod[];
  cashExaminations: CashExamination[];
  cashTransfers: CashTransfer[];
  advanceRecords: AdvanceRecord[];
  advanceAccountabilities: AdvanceAccountability[];
  bookkeepingPostingBatches: BookkeepingPostingBatch[];
  bookkeepingEntries: BookkeepingEntry[];
}

export async function fetchWorkspaceSnapshot(viewer: Profile): Promise<WorkspaceSnapshot> {
  const client = assertClient();
  const isBpp = viewer.role === 'BPP';

  const [
    fyRes,
    fsRes,
    progRes,
    actRes,
    subRes,
    profiles,
    auditLogs,
    userAssignments,
    budgetAccounts,
    budgetDetails,
    fundReceipts,
    transactions,
    documents,
    taxRecords,
    dpaImportBatches,
    budgetRevisions,
    pptkAllocations,
    expenseCategories,
    taxRates,
    documentTypes,
    spjChecklists,
    expenseProposals,
    expenseProposalItems,
    expenseProposalLogs,
    transactionPayments,
    bankAccounts,
    cashAccounts,
    bookkeepingPeriods,
    cashExaminations,
    cashTransfers,
    advanceRecords,
    advanceAccountabilities,
    bookkeepingPostingBatches,
    bookkeepingEntries,
  ] = await Promise.all([
    client.from('fiscal_years').select('*').order('year', { ascending: false }),
    client.from('funding_sources').select('*').order('code', { ascending: true }),
    client.from('programs').select('*').order('code', { ascending: true }),
    client.from('activities').select('*').order('code', { ascending: true }),
    client.from('sub_activities').select('*').order('code', { ascending: true }),
    fetchProfiles(),
    fetchAuditLogs(100),
    fetchUserAssignments(),
    fetchBudgetAccounts(),
    fetchBudgetDetails(),
    isBpp ? fetchFundReceipts() : Promise.resolve([] as FundReceipt[]),
    fetchTransactions(),
    fetchDocuments(),
    fetchTaxRecords(),
    isBpp ? fetchDpaImportBatches() : Promise.resolve([] as DpaImportBatch[]),
    fetchBudgetRevisions(),
    fetchPptkBudgetAllocations(),
    fetchExpenseCategories(),
    fetchTaxRates(),
    fetchDocumentTypes(),
    fetchSpjChecklists(),
    fetchExpenseProposals(),
    fetchExpenseProposalItems(),
    fetchExpenseProposalLogs(),
    fetchTransactionPayments(),
    isBpp ? fetchBankAccounts() : Promise.resolve([] as BankAccount[]),
    isBpp ? fetchCashAccounts() : Promise.resolve([] as CashAccount[]),
    isBpp ? fetchBookkeepingPeriods() : Promise.resolve([] as BookkeepingPeriod[]),
    isBpp ? fetchCashExaminations() : Promise.resolve([] as CashExamination[]),
    isBpp ? fetchCashTransfers() : Promise.resolve([] as CashTransfer[]),
    fetchAdvanceRecords(),
    fetchAdvanceAccountabilities(),
    isBpp ? fetchBookkeepingBatches() : Promise.resolve([] as BookkeepingPostingBatch[]),
    isBpp ? fetchBookkeepingEntries() : Promise.resolve([] as BookkeepingEntry[]),
  ]);

  const firstError = fyRes.error || fsRes.error || progRes.error || actRes.error || subRes.error;
  if (firstError) {
    throw new Error(firstError.message);
  }

  return {
    fiscalYears: (fyRes.data ?? []) as FiscalYear[],
    fundingSources: (fsRes.data ?? []) as FundingSource[],
    programs: (progRes.data ?? []) as ProgramItem[],
    activities: (actRes.data ?? []) as ActivityItem[],
    subActivities: ((subRes.data ?? []) as SubActivityItem[]).map((item) => ({
      ...item,
      pagu_anggaran: Number(item.pagu_anggaran ?? 0),
    })),
    profiles,
    auditLogs,
    userAssignments,
    budgetAccounts,
    budgetDetails,
    fundReceipts,
    transactions,
    documents,
    taxRecords,
    dpaImportBatches,
    budgetRevisions,
    pptkAllocations,
    expenseCategories,
    taxRates,
    documentTypes,
    spjChecklists,
    expenseProposals,
    expenseProposalItems,
    expenseProposalLogs,
    transactionPayments,
    bankAccounts,
    cashAccounts,
    bookkeepingPeriods,
    cashExaminations,
    cashTransfers,
    advanceRecords,
    advanceAccountabilities,
    bookkeepingPostingBatches,
    bookkeepingEntries,
  };
}

export async function createFiscalYear(
  actor: Profile,
  payload: { year: number; description: string; is_active: boolean },
): Promise<FiscalYear> {
  const client = assertClient();
  const { data, error } = await client
    .from('fiscal_years')
    .insert({
      year: payload.year,
      description: payload.description.trim(),
      is_active: false,
      is_locked: false,
      created_by: actor.id,
    })
    .select('*')
    .single();

  if (error) throw new Error(error.message);
  const created = data as FiscalYear;

  if (payload.is_active) {
    const { error: actErr } = await client.rpc('activate_fiscal_year', {
      target_id: created.id,
    });
    if (actErr) throw new Error(actErr.message);
    created.is_active = true;
  }

  await recordAuditTrail({
    actor,
    module: 'Master Tahun Anggaran',
    action: 'CREATE',
    entityType: 'fiscal_years',
    entityId: created.id,
    summary: `Menambahkan Tahun Anggaran ${created.year}${payload.is_active ? ' (diaktifkan)' : ''}`,
    beforeData: null,
    afterData: {
      year: created.year,
      description: created.description,
      is_active: created.is_active,
      is_locked: created.is_locked,
    },
  });

  return created;
}

export async function activateFiscalYear(actor: Profile, fiscalYear: FiscalYear): Promise<void> {
  const client = assertClient();
  const { error } = await client.rpc('activate_fiscal_year', {
    target_id: fiscalYear.id,
  });
  if (error) throw new Error(error.message);

  await recordAuditTrail({
    actor,
    module: 'Master Tahun Anggaran',
    action: 'ACTIVATE',
    entityType: 'fiscal_years',
    entityId: fiscalYear.id,
    summary: `Mengaktifkan Tahun Anggaran ${fiscalYear.year}`,
    beforeData: { year: fiscalYear.year, is_active: fiscalYear.is_active },
    afterData: { year: fiscalYear.year, is_active: true },
  });
}

export async function toggleFiscalYearLock(actor: Profile, fiscalYear: FiscalYear): Promise<void> {
  const client = assertClient();
  const nextLocked = !fiscalYear.is_locked;
  const { error } = await client
    .from('fiscal_years')
    .update({ is_locked: nextLocked })
    .eq('id', fiscalYear.id);

  if (error) throw new Error(error.message);

  await recordAuditTrail({
    actor,
    module: 'Master Tahun Anggaran',
    action: nextLocked ? 'LOCK' : 'UNLOCK',
    entityType: 'fiscal_years',
    entityId: fiscalYear.id,
    summary: `${nextLocked ? 'Mengunci' : 'Membuka kunci'} Tahun Anggaran ${fiscalYear.year}`,
    beforeData: { is_locked: fiscalYear.is_locked },
    afterData: { is_locked: nextLocked },
  });
}

export async function createFundingSource(
  actor: Profile,
  payload: { code: string; name: string; category: FundingCategory; description: string },
): Promise<FundingSource> {
  const client = assertClient();
  const clean = {
    code: payload.code.trim().toUpperCase(),
    name: payload.name.trim(),
    category: payload.category,
    description: payload.description.trim(),
    is_active: true,
    created_by: actor.id,
  };

  const { data, error } = await client.from('funding_sources').insert(clean).select('*').single();
  if (error) throw new Error(error.message);
  const created = data as FundingSource;

  await recordAuditTrail({
    actor,
    module: 'Master Sumber Dana',
    action: 'CREATE',
    entityType: 'funding_sources',
    entityId: created.id,
    summary: `Menambahkan Sumber Dana ${created.code} — ${created.name}`,
    beforeData: null,
    afterData: { code: created.code, name: created.name, category: created.category },
  });

  return created;
}

export async function updateFundingSource(
  actor: Profile,
  id: string,
  payload: { code: string; name: string; category: FundingCategory; description: string },
  before?: FundingSource,
): Promise<void> {
  const client = assertClient();
  const nextValues = {
    code: payload.code.trim().toUpperCase(),
    name: payload.name.trim(),
    category: payload.category,
    description: payload.description.trim(),
  };

  const { error } = await client.from('funding_sources').update(nextValues).eq('id', id);
  if (error) throw new Error(error.message);

  await recordAuditTrail({
    actor,
    module: 'Master Sumber Dana',
    action: 'UPDATE',
    entityType: 'funding_sources',
    entityId: id,
    summary: `Memperbarui Sumber Dana ${nextValues.code} — ${nextValues.name}`,
    beforeData: before
      ? { code: before.code, name: before.name, category: before.category }
      : null,
    afterData: nextValues,
  });
}

export async function toggleFundingSourceActive(
  actor: Profile,
  source: FundingSource,
): Promise<void> {
  const client = assertClient();
  const nextActive = !source.is_active;
  const { error } = await client
    .from('funding_sources')
    .update({ is_active: nextActive })
    .eq('id', source.id);

  if (error) throw new Error(error.message);

  await recordAuditTrail({
    actor,
    module: 'Master Sumber Dana',
    action: nextActive ? 'ACTIVATE' : 'DEACTIVATE',
    entityType: 'funding_sources',
    entityId: source.id,
    summary: `${nextActive ? 'Mengaktifkan' : 'Menonaktifkan'} Sumber Dana ${source.code}`,
    beforeData: { is_active: source.is_active },
    afterData: { is_active: nextActive },
  });
}

export async function createProgram(
  actor: Profile,
  payload: { fiscal_year_id: string; code: string; name: string; bidang: string },
): Promise<ProgramItem> {
  const client = assertClient();
  const clean = {
    fiscal_year_id: payload.fiscal_year_id,
    code: payload.code.trim(),
    name: payload.name.trim(),
    bidang: payload.bidang.trim() || actor.bidang,
    created_by: actor.id,
  };

  const { data, error } = await client.from('programs').insert(clean).select('*').single();
  if (error) throw new Error(error.message);
  const created = data as ProgramItem;

  await recordAuditTrail({
    actor,
    module: 'Master Program',
    action: 'CREATE',
    entityType: 'programs',
    entityId: created.id,
    summary: `Menambahkan Program ${created.code} — ${created.name}`,
    beforeData: null,
    afterData: { code: created.code, name: created.name, bidang: created.bidang },
  });

  return created;
}

export async function createActivity(
  actor: Profile,
  payload: { program_id: string; code: string; name: string },
): Promise<ActivityItem> {
  const client = assertClient();
  const clean = {
    program_id: payload.program_id,
    code: payload.code.trim(),
    name: payload.name.trim(),
    created_by: actor.id,
  };

  const { data, error } = await client.from('activities').insert(clean).select('*').single();
  if (error) throw new Error(error.message);
  const created = data as ActivityItem;

  await recordAuditTrail({
    actor,
    module: 'Master Kegiatan',
    action: 'CREATE',
    entityType: 'activities',
    entityId: created.id,
    summary: `Menambahkan Kegiatan ${created.code} — ${created.name}`,
    beforeData: null,
    afterData: { code: created.code, name: created.name },
  });

  return created;
}

export async function updateActivity(
  actor: Profile,
  existing: ActivityItem,
  payload: { code: string; name: string },
): Promise<void> {
  const client = assertClient();
  const nextValues = {
    code: payload.code.trim(),
    name: payload.name.trim(),
  };
  const { error } = await client.from('activities').update(nextValues).eq('id', existing.id);
  if (error) throw new Error(error.message);

  await recordAuditTrail({
    actor,
    module: 'Master Kegiatan',
    action: 'UPDATE',
    entityType: 'activities',
    entityId: existing.id,
    summary: `Memperbarui Kegiatan ${nextValues.code} — ${nextValues.name}`,
    beforeData: { code: existing.code, name: existing.name },
    afterData: nextValues,
  });
}

export async function createSubActivity(
  actor: Profile,
  payload: {
    activity_id: string;
    funding_source_id: string;
    pptk_id: string | null;
    code: string;
    name: string;
    pagu_anggaran: number;
  },
): Promise<SubActivityItem> {
  const client = assertClient();
  const clean = {
    activity_id: payload.activity_id,
    funding_source_id: payload.funding_source_id,
    pptk_id: payload.pptk_id || null,
    code: payload.code.trim(),
    name: payload.name.trim(),
    pagu_anggaran: payload.pagu_anggaran,
    is_active: true,
    created_by: actor.id,
  };

  const { data, error } = await client.from('sub_activities').insert(clean).select('*').single();
  if (error) throw new Error(error.message);
  const created = data as SubActivityItem;

  await recordAuditTrail({
    actor,
    module: 'Master Subkegiatan',
    action: 'CREATE',
    entityType: 'sub_activities',
    entityId: created.id,
    summary: `Menambahkan Subkegiatan ${created.code} — ${created.name}`,
    beforeData: null,
    afterData: {
      code: created.code,
      name: created.name,
      pagu_anggaran: Number(created.pagu_anggaran),
      pptk_id: created.pptk_id,
    },
  });

  return {
    ...created,
    pagu_anggaran: Number(created.pagu_anggaran ?? 0),
  };
}

export async function updateSubActivity(
  actor: Profile,
  id: string,
  payload: {
    funding_source_id: string;
    pptk_id: string | null;
    code: string;
    name: string;
    pagu_anggaran: number;
    is_active: boolean;
  },
  before?: SubActivityItem,
): Promise<void> {
  const client = assertClient();
  const nextValues = {
    funding_source_id: payload.funding_source_id,
    pptk_id: payload.pptk_id || null,
    code: payload.code.trim(),
    name: payload.name.trim(),
    pagu_anggaran: payload.pagu_anggaran,
    is_active: payload.is_active,
  };

  const { error } = await client.from('sub_activities').update(nextValues).eq('id', id);
  if (error) throw new Error(error.message);

  await recordAuditTrail({
    actor,
    module: 'Master Subkegiatan',
    action: 'UPDATE',
    entityType: 'sub_activities',
    entityId: id,
    summary: `Memperbarui Subkegiatan ${nextValues.code} — ${nextValues.name}`,
    beforeData: before
      ? {
          code: before.code,
          name: before.name,
          pagu_anggaran: before.pagu_anggaran,
          pptk_id: before.pptk_id,
          is_active: before.is_active,
        }
      : null,
    afterData: nextValues,
  });
}

export async function updateUserAccessByBpp(
  actor: Profile,
  target: Profile,
  payload: { role: UserRole; bidang: string; is_active: boolean; full_name: string; nip: string },
): Promise<void> {
  await updateUserByBpp(actor, target, payload);
}
