import { supabase } from '../lib/supabase.ts';
import type {
  DocumentGroupName,
  DocumentTypeItem,
  ExpenseCategoryItem,
  PaymentMechanism,
  Profile,
  SpjChecklistItem,
  TaxDppFormula,
  TaxRateItem,
} from '../types/smartbpp.ts';
import { recordAuditTrail } from './auditService.ts';

function assertClient() {
  if (!supabase) {
    throw new Error('Koneksi Supabase belum dikonfigurasi.');
  }
  return supabase;
}

export function calculateTaxFromMasterRate(
  grossAmount: number,
  rate: TaxRateItem | null | undefined,
  manualBase?: number,
): { taxBase: number; taxRate: number; taxAmount: number } {
  if (!rate || !Number.isFinite(grossAmount) || grossAmount <= 0) {
    return { taxBase: 0, taxRate: 0, taxAmount: 0 };
  }

  let taxBase = grossAmount;
  if (rate.dpp_formula === 'DPP_PPN_11_12') {
    const preVatPrice = (grossAmount * 100) / 111;
    const isPpn12Pmk131 =
      rate.tax_type.toUpperCase().includes('PPN') && Math.abs(rate.rate_percent - 12) < 0.001;
    if (isPpn12Pmk131) {
      // PMK 131/2024: DPP Nilai Lain = 11/12 x Harga Jual sebelum PPN, tarif PPN = 12% (efektif 11%)
      taxBase = Math.round((preVatPrice * 11) / 12);
    } else {
      // Dasar pengenaan pajak dari harga jual sebelum PPN (PPN 11% / PPh 22)
      taxBase = Math.round(preVatPrice);
    }
  } else if (rate.dpp_formula === 'MANUAL' && Number.isFinite(manualBase) && (manualBase ?? 0) >= 0) {
    taxBase = Math.min(grossAmount, Number(manualBase));
  }

  const taxAmount = Math.min(grossAmount, Math.round((taxBase * rate.rate_percent) / 100));
  return {
    taxBase,
    taxRate: rate.rate_percent,
    taxAmount,
  };
}

export async function fetchExpenseCategories(): Promise<ExpenseCategoryItem[]> {
  const client = assertClient();
  const { data, error } = await client
    .from('master_expense_categories')
    .select('*')
    .order('name', { ascending: true });
  if (error) throw new Error(error.message);
  return (data ?? []) as ExpenseCategoryItem[];
}

export async function createExpenseCategory(
  actor: Profile,
  payload: { name: string; description: string },
): Promise<ExpenseCategoryItem> {
  const client = assertClient();
  const { data, error } = await client
    .from('master_expense_categories')
    .insert({
      name: payload.name.trim(),
      description: payload.description.trim(),
      is_active: true,
      created_by: actor.id,
    })
    .select('*')
    .single();
  if (error) throw new Error(error.message);
  const created = data as ExpenseCategoryItem;

  await recordAuditTrail({
    actor,
    module: 'Master Kategori Belanja',
    action: 'CREATE',
    entityType: 'master_expense_categories',
    entityId: created.id,
    summary: `Menambahkan kategori belanja ${created.name}`,
    beforeData: null,
    afterData: { name: created.name },
  });

  return created;
}

export async function fetchTaxRates(): Promise<TaxRateItem[]> {
  const client = assertClient();
  const { data, error } = await client
    .from('master_tax_rates')
    .select('*')
    .order('code', { ascending: true });
  if (error) throw new Error(error.message);
  return ((data ?? []) as TaxRateItem[]).map((item) => ({
    ...item,
    rate_percent: Number(item.rate_percent ?? 0),
  }));
}

export async function upsertTaxRate(
  actor: Profile,
  payload: {
    id?: string;
    code: string;
    name: string;
    tax_type: string;
    rate_percent: number;
    dpp_formula: TaxDppFormula;
    default_expense_category: string;
    description: string;
    is_active: boolean;
  },
): Promise<TaxRateItem> {
  const client = assertClient();
  const clean = {
    code: payload.code.trim().toUpperCase(),
    name: payload.name.trim(),
    tax_type: payload.tax_type.trim(),
    rate_percent: payload.rate_percent,
    dpp_formula: payload.dpp_formula,
    default_expense_category: payload.default_expense_category.trim(),
    description: payload.description.trim(),
    is_active: payload.is_active,
  };

  const query = payload.id
    ? client.from('master_tax_rates').update(clean).eq('id', payload.id).select('*').single()
    : client
        .from('master_tax_rates')
        .insert({ ...clean, created_by: actor.id })
        .select('*')
        .single();

  const { data, error } = await query;
  if (error) throw new Error(error.message);
  const saved = data as TaxRateItem;

  await recordAuditTrail({
    actor,
    module: 'Master Tarif Pajak',
    action: payload.id ? 'UPDATE' : 'CREATE',
    entityType: 'master_tax_rates',
    entityId: saved.id,
    summary: `${payload.id ? 'Memperbarui' : 'Menambahkan'} tarif pajak ${saved.code} (${saved.rate_percent}%)`,
    beforeData: null,
    afterData: clean,
  });

  return {
    ...saved,
    rate_percent: Number(saved.rate_percent ?? 0),
  };
}

export async function fetchDocumentTypes(): Promise<DocumentTypeItem[]> {
  const client = assertClient();
  const { data, error } = await client
    .from('master_document_types')
    .select('*')
    .order('document_group', { ascending: true })
    .order('name', { ascending: true });
  if (error) throw new Error(error.message);
  return (data ?? []) as DocumentTypeItem[];
}

export async function createDocumentType(
  actor: Profile,
  payload: {
    code: string;
    name: string;
    document_group: DocumentGroupName;
    description: string;
  },
): Promise<DocumentTypeItem> {
  const client = assertClient();
  const { data, error } = await client
    .from('master_document_types')
    .insert({
      code: payload.code.trim().toUpperCase(),
      name: payload.name.trim(),
      document_group: payload.document_group,
      description: payload.description.trim(),
      is_active: true,
      created_by: actor.id,
    })
    .select('*')
    .single();
  if (error) throw new Error(error.message);
  const created = data as DocumentTypeItem;

  await recordAuditTrail({
    actor,
    module: 'Master Jenis Dokumen',
    action: 'CREATE',
    entityType: 'master_document_types',
    entityId: created.id,
    summary: `Menambahkan jenis dokumen ${created.name} (${created.document_group})`,
    beforeData: null,
    afterData: { code: created.code, name: created.name, document_group: created.document_group },
  });

  return created;
}

export async function fetchSpjChecklists(): Promise<SpjChecklistItem[]> {
  const client = assertClient();
  const { data, error } = await client
    .from('spj_document_checklists')
    .select('*')
    .order('expense_category', { ascending: true });
  if (error) throw new Error(error.message);
  return (data ?? []) as SpjChecklistItem[];
}

export async function upsertSpjChecklistItem(
  actor: Profile,
  payload: {
    expense_category: string;
    mechanism: 'ALL' | PaymentMechanism;
    document_type_id: string;
    is_required: boolean;
    is_active: boolean;
    notes: string;
  },
): Promise<SpjChecklistItem> {
  const client = assertClient();
  const { data, error } = await client
    .from('spj_document_checklists')
    .upsert(
      {
        expense_category: payload.expense_category,
        mechanism: payload.mechanism,
        document_type_id: payload.document_type_id,
        is_required: payload.is_required,
        is_active: payload.is_active,
        notes: payload.notes.trim(),
        created_by: actor.id,
      },
      { onConflict: 'expense_category,mechanism,document_type_id' },
    )
    .select('*')
    .single();
  if (error) throw new Error(error.message);
  const saved = data as SpjChecklistItem;

  await recordAuditTrail({
    actor,
    module: 'Checklist SPJ',
    action: 'UPSERT_CHECKLIST',
    entityType: 'spj_document_checklists',
    entityId: saved.id,
    summary: `Mengatur checklist SPJ ${payload.expense_category} (${payload.mechanism})`,
    beforeData: null,
    afterData: payload,
  });

  return saved;
}

export async function deleteSpjChecklistItem(actor: Profile, item: SpjChecklistItem): Promise<void> {
  const client = assertClient();
  const { error } = await client.from('spj_document_checklists').delete().eq('id', item.id);
  if (error) throw new Error(error.message);

  await recordAuditTrail({
    actor,
    module: 'Checklist SPJ',
    action: 'DELETE_CHECKLIST',
    entityType: 'spj_document_checklists',
    entityId: item.id,
    summary: `Menghapus aturan checklist SPJ kategori ${item.expense_category}`,
    beforeData: {
      expense_category: item.expense_category,
      mechanism: item.mechanism,
      document_type_id: item.document_type_id,
    },
    afterData: null,
  });
}
