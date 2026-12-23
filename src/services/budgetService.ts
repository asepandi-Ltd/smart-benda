import { supabase } from '../lib/supabase.ts';
import type {
  BudgetAccount,
  BudgetDetail,
  BudgetRevision,
  BudgetRevisionType,
  ExpenseAccountCategory,
  PptkBudgetAllocation,
  Profile,
} from '../types/smartbpp.ts';
import { recordAuditTrail } from './auditService.ts';

function assertClient() {
  if (!supabase) {
    throw new Error('Koneksi Supabase belum dikonfigurasi.');
  }
  return supabase;
}

export async function fetchBudgetAccounts(): Promise<BudgetAccount[]> {
  const client = assertClient();
  const { data, error } = await client
    .from('budget_accounts')
    .select('*')
    .order('code', { ascending: true });
  if (error) throw new Error(error.message);
  return (data ?? []) as BudgetAccount[];
}

export async function createBudgetAccount(
  actor: Profile,
  payload: {
    code: string;
    name: string;
    expense_category: ExpenseAccountCategory;
    description: string;
  },
): Promise<BudgetAccount> {
  const client = assertClient();
  const cleanPayload = {
    code: payload.code.trim(),
    name: payload.name.trim(),
    expense_category: payload.expense_category,
    description: payload.description.trim(),
    is_active: true,
    created_by: actor.id,
  };

  const { data, error } = await client
    .from('budget_accounts')
    .insert(cleanPayload)
    .select('*')
    .single();
  if (error) throw new Error(error.message);
  const created = data as BudgetAccount;

  await recordAuditTrail({
    actor,
    module: 'Master Rekening Belanja',
    action: 'CREATE',
    entityType: 'budget_accounts',
    entityId: created.id,
    summary: `Menambahkan Rekening Belanja ${created.code} — ${created.name}`,
    beforeData: null,
    afterData: {
      code: created.code,
      name: created.name,
      expense_category: created.expense_category,
    },
  });

  return created;
}

export async function updateBudgetAccount(
  actor: Profile,
  existing: BudgetAccount,
  payload: {
    code: string;
    name: string;
    expense_category: ExpenseAccountCategory;
    description: string;
    is_active: boolean;
  },
): Promise<BudgetAccount> {
  const client = assertClient();
  const nextValues = {
    code: payload.code.trim(),
    name: payload.name.trim(),
    expense_category: payload.expense_category,
    description: payload.description.trim(),
    is_active: payload.is_active,
  };

  const { data, error } = await client
    .from('budget_accounts')
    .update(nextValues)
    .eq('id', existing.id)
    .select('*')
    .single();
  if (error) throw new Error(error.message);
  const updated = data as BudgetAccount;

  await recordAuditTrail({
    actor,
    module: 'Master Rekening Belanja',
    action: 'UPDATE',
    entityType: 'budget_accounts',
    entityId: existing.id,
    summary: `Memperbarui Rekening Belanja ${updated.code} — ${updated.name}`,
    beforeData: {
      code: existing.code,
      name: existing.name,
      expense_category: existing.expense_category,
      is_active: existing.is_active,
    },
    afterData: nextValues,
  });

  return updated;
}

export async function fetchBudgetDetails(): Promise<BudgetDetail[]> {
  const client = assertClient();
  const { data, error } = await client
    .from('budget_details')
    .select('*')
    .order('created_at', { ascending: false });
  if (error) throw new Error(error.message);
  return ((data ?? []) as BudgetDetail[]).map((d) => ({
    ...d,
    volume: Number(d.volume ?? 0),
    unit_price: Number(d.unit_price ?? 0),
    total_amount: Number(d.total_amount ?? 0),
    revision_version: Number(d.revision_version ?? 1),
  }));
}

async function syncSubActivityPaguFromDetails(subActivityId: string): Promise<void> {
  const client = assertClient();
  const { data, error } = await client
    .from('budget_details')
    .select('total_amount')
    .eq('sub_activity_id', subActivityId)
    .eq('is_active', true);

  if (error) throw new Error(error.message);
  const sumPagu = (data ?? []).reduce((sum, row) => sum + Number(row.total_amount ?? 0), 0);

  const { error: upErr } = await client
    .from('sub_activities')
    .update({ pagu_anggaran: sumPagu })
    .eq('id', subActivityId);
  if (upErr) throw new Error(upErr.message);
}

export async function createBudgetDetail(
  actor: Profile,
  payload: {
    fiscal_year_id: string;
    sub_activity_id: string;
    account_id: string;
    funding_source_id: string;
    description: string;
    volume: number;
    unit: string;
    unit_price: number;
  },
): Promise<BudgetDetail> {
  const client = assertClient();
  const clean = {
    fiscal_year_id: payload.fiscal_year_id,
    sub_activity_id: payload.sub_activity_id,
    account_id: payload.account_id,
    funding_source_id: payload.funding_source_id,
    description: payload.description.trim(),
    volume: payload.volume,
    unit: payload.unit.trim() || 'Paket',
    unit_price: payload.unit_price,
    is_active: true,
    revision_version: 1,
    created_by: actor.id,
  };

  const { data, error } = await client
    .from('budget_details')
    .insert(clean)
    .select('*')
    .single();
  if (error) throw new Error(error.message);
  const created = data as BudgetDetail;

  const { error: revInsertErr } = await client.from('budget_revisions').insert({
    fiscal_year_id: created.fiscal_year_id,
    budget_detail_id: created.id,
    sub_activity_id: created.sub_activity_id,
    account_id: created.account_id,
    funding_source_id: created.funding_source_id,
    revision_number: 1,
    change_type: 'PENAMBAHAN',
    previous_pagu: 0,
    new_pagu: Number(created.total_amount ?? 0),
    reason: `Penambahan rincian anggaran manual: ${created.description}`,
    before_snapshot: null,
    after_snapshot: {
      description: created.description,
      volume: Number(created.volume),
      unit: created.unit,
      unit_price: Number(created.unit_price),
      total_amount: Number(created.total_amount),
    },
    changed_by: actor.id,
    changed_by_name: actor.full_name || actor.email,
  });
  if (revInsertErr) throw new Error(revInsertErr.message);

  await syncSubActivityPaguFromDetails(created.sub_activity_id);

  await recordAuditTrail({
    actor,
    module: 'Rincian Anggaran',
    action: 'CREATE',
    entityType: 'budget_details',
    entityId: created.id,
    summary: `Menambahkan rincian anggaran: ${created.description}`,
    beforeData: null,
    afterData: {
      description: created.description,
      volume: Number(created.volume),
      unit: created.unit,
      unit_price: Number(created.unit_price),
      total_amount: Number(created.total_amount),
    },
  });

  return {
    ...created,
    volume: Number(created.volume ?? 0),
    unit_price: Number(created.unit_price ?? 0),
    total_amount: Number(created.total_amount ?? 0),
    revision_version: Number(created.revision_version ?? 1),
  };
}

const ACTIVE_FLOOR_TX_STATUSES = [
  'DIAJUKAN',
  'TERVERIFIKASI',
  'DISETUJUI',
  'DIBAYAR',
  'DIPERTANGGUNGJAWABKAN',
  'DIBUKUKAN',
] as const;

export async function updateBudgetDetailWithRevision(
  actor: Profile,
  existing: BudgetDetail,
  payload: {
    description: string;
    volume: number;
    unit: string;
    unit_price: number;
    is_active: boolean;
    change_type: BudgetRevisionType;
    reason: string;
  },
): Promise<BudgetDetail> {
  const client = assertClient();
  const prevTotal = existing.is_active ? Number(existing.total_amount ?? 0) : 0;
  const candidateTotal = payload.is_active ? Number(payload.volume) * Number(payload.unit_price) : 0;

  if (candidateTotal < prevTotal) {
    const [{ data: activeTxs, error: txErr }, { data: otherDetails, error: detErr }, { data: activeAllocs, error: allocErr }] =
      await Promise.all([
        client
          .from('transactions')
          .select('budget_detail_id, gross_amount')
          .eq('sub_activity_id', existing.sub_activity_id)
          .eq('fiscal_year_id', existing.fiscal_year_id)
          .in('status', [...ACTIVE_FLOOR_TX_STATUSES]),
        client
          .from('budget_details')
          .select('total_amount')
          .eq('sub_activity_id', existing.sub_activity_id)
          .eq('is_active', true)
          .neq('id', existing.id),
        client
          .from('pptk_budget_allocations')
          .select('allocated_amount')
          .eq('sub_activity_id', existing.sub_activity_id)
          .eq('fiscal_year_id', existing.fiscal_year_id)
          .eq('is_active', true),
      ]);

    if (txErr) throw new Error(txErr.message);
    if (detErr) throw new Error(detErr.message);
    if (allocErr) throw new Error(allocErr.message);

    const linkedTxTotal = (activeTxs ?? [])
      .filter((t) => t.budget_detail_id === existing.id)
      .reduce((sum, t) => sum + Number(t.gross_amount ?? 0), 0);
    if (candidateTotal < linkedTxTotal) {
      throw new Error(
        `Revisi pagu rincian (${candidateTotal.toLocaleString('id-ID')}) tidak boleh di bawah komitmen/realisasi transaksi terkait langsung (${linkedTxTotal.toLocaleString('id-ID')}).`,
      );
    }

    const otherActivePagu = (otherDetails ?? []).reduce(
      (sum, row) => sum + Number(row.total_amount ?? 0),
      0,
    );
    const projectedSubPagu = otherActivePagu + candidateTotal;

    const subTxTotal = (activeTxs ?? []).reduce(
      (sum, t) => sum + Number(t.gross_amount ?? 0),
      0,
    );
    if (projectedSubPagu < subTxTotal) {
      throw new Error(
        `Revisi pagu subkegiatan (${projectedSubPagu.toLocaleString('id-ID')}) tidak boleh di bawah total komitmen/realisasi aktif (${subTxTotal.toLocaleString('id-ID')}).`,
      );
    }

    const subAllocTotal = (activeAllocs ?? []).reduce(
      (sum, a) => sum + Number(a.allocated_amount ?? 0),
      0,
    );
    if (projectedSubPagu < subAllocTotal) {
      throw new Error(
        `Revisi pagu subkegiatan (${projectedSubPagu.toLocaleString('id-ID')}) tidak boleh di bawah total alokasi internal PPTK aktif (${subAllocTotal.toLocaleString('id-ID')}).`,
      );
    }
  }

  const nextVersion = Number(existing.revision_version ?? 1) + 1;
  const nextValues = {
    description: payload.description.trim(),
    volume: payload.volume,
    unit: payload.unit.trim() || 'Paket',
    unit_price: payload.unit_price,
    is_active: payload.is_active,
    revision_version: nextVersion,
  };

  const { data, error } = await client
    .from('budget_details')
    .update(nextValues)
    .eq('id', existing.id)
    .select('*')
    .single();
  if (error) throw new Error(error.message);
  const updated = data as BudgetDetail;

  const newTotal = payload.is_active ? Number(updated.total_amount ?? 0) : 0;

  const { error: revErr } = await client.from('budget_revisions').insert({
    fiscal_year_id: existing.fiscal_year_id,
    budget_detail_id: existing.id,
    sub_activity_id: existing.sub_activity_id,
    account_id: existing.account_id,
    funding_source_id: existing.funding_source_id,
    revision_number: nextVersion,
    change_type: payload.change_type,
    previous_pagu: prevTotal,
    new_pagu: newTotal,
    reason: payload.reason.trim() || 'Revisi rincian anggaran',
    before_snapshot: {
      description: existing.description,
      volume: existing.volume,
      unit: existing.unit,
      unit_price: existing.unit_price,
      total_amount: existing.total_amount,
      is_active: existing.is_active,
      revision_version: existing.revision_version ?? 1,
    },
    after_snapshot: {
      description: updated.description,
      volume: Number(updated.volume),
      unit: updated.unit,
      unit_price: Number(updated.unit_price),
      total_amount: Number(updated.total_amount),
      is_active: updated.is_active,
      revision_version: nextVersion,
    },
    changed_by: actor.id,
    changed_by_name: actor.full_name || actor.email,
  });
  if (revErr) throw new Error(revErr.message);

  await syncSubActivityPaguFromDetails(existing.sub_activity_id);

  await recordAuditTrail({
    actor,
    module: 'Riwayat Perubahan Anggaran',
    action: 'REVISE_BUDGET_DETAIL',
    entityType: 'budget_details',
    entityId: existing.id,
    summary: `Revisi v${nextVersion} rincian "${updated.description}" (${prevTotal} -> ${newTotal})`,
    beforeData: {
      volume: existing.volume,
      unit_price: existing.unit_price,
      total_amount: prevTotal,
    },
    afterData: {
      volume: Number(updated.volume),
      unit_price: Number(updated.unit_price),
      total_amount: newTotal,
      reason: payload.reason.trim(),
    },
  });

  return {
    ...updated,
    volume: Number(updated.volume ?? 0),
    unit_price: Number(updated.unit_price ?? 0),
    total_amount: Number(updated.total_amount ?? 0),
    revision_version: Number(updated.revision_version ?? nextVersion),
  };
}

export async function fetchBudgetRevisions(): Promise<BudgetRevision[]> {
  const client = assertClient();
  const { data, error } = await client
    .from('budget_revisions')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(200);
  if (error) throw new Error(error.message);
  return ((data ?? []) as BudgetRevision[]).map((r) => ({
    ...r,
    revision_number: Number(r.revision_number ?? 1),
    previous_pagu: Number(r.previous_pagu ?? 0),
    new_pagu: Number(r.new_pagu ?? 0),
    delta_pagu: Number(r.delta_pagu ?? 0),
  }));
}

export async function fetchPptkBudgetAllocations(): Promise<PptkBudgetAllocation[]> {
  const client = assertClient();
  const { data, error } = await client
    .from('pptk_budget_allocations')
    .select('*')
    .order('created_at', { ascending: false });
  if (error) throw new Error(error.message);
  return ((data ?? []) as PptkBudgetAllocation[]).map((a) => ({
    ...a,
    allocated_amount: Number(a.allocated_amount ?? 0),
  }));
}

export async function upsertPptkBudgetAllocation(
  actor: Profile,
  payload: {
    fiscal_year_id: string;
    sub_activity_id: string;
    pptk_id: string;
    allocated_amount: number;
    notes: string;
    is_active: boolean;
  },
): Promise<PptkBudgetAllocation> {
  const client = assertClient();
  const { data, error } = await client
    .from('pptk_budget_allocations')
    .upsert(
      {
        fiscal_year_id: payload.fiscal_year_id,
        sub_activity_id: payload.sub_activity_id,
        pptk_id: payload.pptk_id,
        allocated_amount: payload.allocated_amount,
        notes: payload.notes.trim(),
        is_active: payload.is_active,
        created_by: actor.id,
      },
      { onConflict: 'sub_activity_id,pptk_id' },
    )
    .select('*')
    .single();
  if (error) throw new Error(error.message);
  const saved = data as PptkBudgetAllocation;

  await recordAuditTrail({
    actor,
    module: 'Distribusi Anggaran PPTK',
    action: 'UPSERT_ALLOCATION',
    entityType: 'pptk_budget_allocations',
    entityId: saved.id,
    summary: `Mengatur alokasi internal PPTK sebesar ${payload.allocated_amount}`,
    beforeData: null,
    afterData: {
      sub_activity_id: saved.sub_activity_id,
      pptk_id: saved.pptk_id,
      allocated_amount: Number(saved.allocated_amount),
      is_active: saved.is_active,
    },
  });

  return {
    ...saved,
    allocated_amount: Number(saved.allocated_amount ?? 0),
  };
}

export async function deletePptkBudgetAllocation(
  actor: Profile,
  allocation: PptkBudgetAllocation,
): Promise<void> {
  const client = assertClient();
  const { error } = await client
    .from('pptk_budget_allocations')
    .delete()
    .eq('id', allocation.id);
  if (error) throw new Error(error.message);

  await recordAuditTrail({
    actor,
    module: 'Distribusi Anggaran PPTK',
    action: 'DELETE_ALLOCATION',
    entityType: 'pptk_budget_allocations',
    entityId: allocation.id,
    summary: `Menghapus alokasi internal PPTK (${allocation.allocated_amount})`,
    beforeData: {
      sub_activity_id: allocation.sub_activity_id,
      pptk_id: allocation.pptk_id,
      allocated_amount: allocation.allocated_amount,
    },
    afterData: null,
  });
}
