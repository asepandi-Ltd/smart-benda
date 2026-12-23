import { supabase } from '../lib/supabase.ts';
import type {
  ExpenseProposal,
  ExpenseProposalItem,
  ExpenseProposalLog,
  ExpenseProposalStatus,
  PaymentMechanism,
  Profile,
  ProposalVerificationChecklist,
} from '../types/smartbpp.ts';
import { recordAuditTrail } from './auditService.ts';

function assertClient() {
  if (!supabase) {
    throw new Error('Koneksi Supabase belum dikonfigurasi.');
  }
  return supabase;
}

export function generateProposalNumber(mechanism: PaymentMechanism): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  const suffix = Math.random().toString(36).slice(2, 6).toUpperCase();
  const prefix = mechanism === 'LS' ? 'LS' : mechanism === 'TU' ? 'TU' : 'GU';
  return `AJU-${prefix}-${y}${m}${d}-${suffix}`;
}

export async function fetchExpenseProposals(): Promise<ExpenseProposal[]> {
  const client = assertClient();
  const { data, error } = await client
    .from('expense_proposals')
    .select('*')
    .order('proposal_date', { ascending: false })
    .order('created_at', { ascending: false });
  if (error) throw new Error(error.message);
  return ((data ?? []) as ExpenseProposal[]).map((p) => ({
    ...p,
    total_amount: Number(p.total_amount ?? 0),
  }));
}

export async function fetchExpenseProposalItems(): Promise<ExpenseProposalItem[]> {
  const client = assertClient();
  const { data, error } = await client
    .from('expense_proposal_items')
    .select('*')
    .order('line_no', { ascending: true });
  if (error) throw new Error(error.message);
  return ((data ?? []) as ExpenseProposalItem[]).map((item) => ({
    ...item,
    volume: Number(item.volume ?? 0),
    unit_price: Number(item.unit_price ?? 0),
    subtotal: Number(item.subtotal ?? 0),
  }));
}

export async function fetchExpenseProposalLogs(): Promise<ExpenseProposalLog[]> {
  const client = assertClient();
  const { data, error } = await client
    .from('expense_proposal_logs')
    .select('*')
    .order('created_at', { ascending: false });
  if (error) throw new Error(error.message);
  return (data ?? []) as ExpenseProposalLog[];
}

export interface ProposalItemDraft {
  item_name: string;
  volume: number;
  unit: string;
  unit_price: number;
  notes: string;
}

export async function createExpenseProposal(
  _actor: Profile,
  payload: {
    proposal_date: string;
    needed_date: string | null;
    fiscal_year_id: string;
    funding_source_id: string;
    program_id: string | null;
    activity_id: string | null;
    sub_activity_id: string;
    account_id: string;
    budget_detail_id: string | null;
    pptk_id: string;
    title: string;
    proposed_mechanism: PaymentMechanism;
    pptk_notes: string;
    status: 'DRAFT' | 'DIAJUKAN';
    items: ProposalItemDraft[];
  },
): Promise<ExpenseProposal> {
  const client = assertClient();
  const validItems = payload.items
    .filter((item) => item.item_name.trim() && item.volume > 0 && item.unit_price >= 0)
    .map((item) => ({
      item_name: item.item_name.trim(),
      volume: item.volume,
      unit: item.unit.trim() || 'Paket',
      unit_price: item.unit_price,
      notes: item.notes.trim(),
    }));
  if (validItems.length === 0) {
    throw new Error('Minimal satu rincian kebutuhan belanja yang valid wajib diisi.');
  }

  const totalAmount = validItems.reduce(
    (sum, item) => sum + Number(item.volume) * Number(item.unit_price),
    0,
  );
  const proposalNumber = generateProposalNumber(payload.proposed_mechanism);

  const { data, error } = await client.rpc('save_expense_proposal_atomic', {
    p_proposal_id: null,
    p_payload: {
      proposal_number: proposalNumber,
      proposal_date: payload.proposal_date,
      needed_date: payload.needed_date || null,
      fiscal_year_id: payload.fiscal_year_id,
      funding_source_id: payload.funding_source_id,
      program_id: payload.program_id || null,
      activity_id: payload.activity_id || null,
      sub_activity_id: payload.sub_activity_id,
      account_id: payload.account_id,
      budget_detail_id: payload.budget_detail_id || null,
      pptk_id: payload.pptk_id,
      title: payload.title.trim(),
      proposed_mechanism: payload.proposed_mechanism,
      pptk_notes: payload.pptk_notes.trim(),
      status: payload.status,
    },
    p_items: validItems,
  });

  if (error) throw new Error(error.message);
  const created = data as ExpenseProposal;
  return {
    ...created,
    total_amount: Number(created.total_amount ?? totalAmount),
  };
}

export async function updateExpenseProposal(
  _actor: Profile,
  existing: ExpenseProposal,
  payload: {
    proposal_date: string;
    needed_date: string | null;
    fiscal_year_id: string;
    funding_source_id: string;
    program_id: string | null;
    activity_id: string | null;
    sub_activity_id: string;
    account_id: string;
    budget_detail_id: string | null;
    title: string;
    proposed_mechanism: PaymentMechanism;
    pptk_notes: string;
    status: 'DRAFT' | 'DIAJUKAN';
    items: ProposalItemDraft[];
  },
): Promise<ExpenseProposal> {
  const client = assertClient();
  const validItems = payload.items
    .filter((item) => item.item_name.trim() && item.volume > 0 && item.unit_price >= 0)
    .map((item) => ({
      item_name: item.item_name.trim(),
      volume: item.volume,
      unit: item.unit.trim() || 'Paket',
      unit_price: item.unit_price,
      notes: item.notes.trim(),
    }));
  if (validItems.length === 0) {
    throw new Error('Minimal satu rincian kebutuhan belanja yang valid wajib diisi.');
  }

  const totalAmount = validItems.reduce(
    (sum, item) => sum + Number(item.volume) * Number(item.unit_price),
    0,
  );

  const { data, error } = await client.rpc('save_expense_proposal_atomic', {
    p_proposal_id: existing.id,
    p_payload: {
      proposal_date: payload.proposal_date,
      needed_date: payload.needed_date || null,
      fiscal_year_id: payload.fiscal_year_id,
      funding_source_id: payload.funding_source_id,
      program_id: payload.program_id || null,
      activity_id: payload.activity_id || null,
      sub_activity_id: payload.sub_activity_id,
      account_id: payload.account_id,
      budget_detail_id: payload.budget_detail_id || null,
      title: payload.title.trim(),
      proposed_mechanism: payload.proposed_mechanism,
      pptk_notes: payload.pptk_notes.trim(),
      status: payload.status,
    },
    p_items: validItems,
  });

  if (error) throw new Error(error.message);
  const updated = data as ExpenseProposal;
  return {
    ...updated,
    total_amount: Number(updated.total_amount ?? totalAmount),
  };
}

export async function cancelExpenseProposal(
  actor: Profile,
  existing: ExpenseProposal,
  reason: string,
): Promise<void> {
  const client = assertClient();
  const { error } = await client
    .from('expense_proposals')
    .update({ status: 'DIBATALKAN', verifier_note: reason.trim() })
    .eq('id', existing.id);
  if (error) throw new Error(error.message);

  await client.from('expense_proposal_logs').insert({
    proposal_id: existing.id,
    actor_id: actor.id,
    actor_name: actor.full_name,
    actor_role: actor.role,
    from_status: existing.status,
    to_status: 'DIBATALKAN',
    note: reason.trim() || 'Dibatalkan oleh pengguna berwenang',
  });

  await recordAuditTrail({
    actor,
    module: 'Pengajuan Belanja',
    action: 'CANCEL_PROPOSAL',
    entityType: 'expense_proposals',
    entityId: existing.id,
    summary: `Membatalkan pengajuan ${existing.proposal_number}`,
    beforeData: { status: existing.status },
    afterData: { status: 'DIBATALKAN', reason: reason.trim() },
  });
}

export async function verifyExpenseProposalByBpp(params: {
  proposalId: string;
  nextStatus: Extract<
    ExpenseProposalStatus,
    'DALAM_PEMERIKSAAN' | 'DIKEMBALIKAN' | 'DISETUJUI' | 'DITOLAK'
  >;
  checklist: ProposalVerificationChecklist;
  note: string;
}): Promise<ExpenseProposal> {
  const client = assertClient();
  const { data, error } = await client.rpc('verify_expense_proposal', {
    target_proposal_id: params.proposalId,
    next_status: params.nextStatus,
    checklist_json: params.checklist,
    note_text: params.note.trim(),
  });
  if (error) throw new Error(error.message);
  const updated = data as ExpenseProposal;
  return {
    ...updated,
    total_amount: Number(updated.total_amount ?? 0),
  };
}
