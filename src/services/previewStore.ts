import {
  simCashShift,
  simClosePeriod,
  simDepositTax,
  simGiveAdvance,
  simPostFundReceipt,
  simPostTaxCollection,
  simPostTransaction,
  simReopenPeriod,
  simReverseBatch,
  simVerifyAdvanceSettlement,
  type SimulationBookkeepingState,
} from '../lib/bookkeepingEngine.ts';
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
  CashAccount,
  CashExamination,
  CashTransfer,
  FiscalYear,
  FundReceipt,
  FundingCategory,
  FundingSource,
  Profile,
  ProgramItem,
  SpjDocument,
  SubActivityItem,
  TaxRecord,
  TransactionPayment,
  TransactionRecord,
  UserRole,
} from '../types/smartbpp.ts';
import type { Phase1Snapshot } from './masterService.ts';

function uid(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

const nowIso = () => new Date().toISOString();

const PREVIEW_BPP_ID = 'preview-bpp-001';
const PREVIEW_PPTK_ID = 'preview-pptk-001';
const PREVIEW_BPP_SDK_ID = 'preview-bpp-sdk-001';
const PREVIEW_PPTK_SDK_ID = 'preview-pptk-sdk-001';
const PREVIEW_TANTI_ID = 'preview-tanti-001';
const DEFAULT_BIDANG = 'Bidang Pelayanan Kesehatan';
const BIDANG_SDK = 'Bidang Sumber Daya Kesehatan';

const initialProfiles: Profile[] = [
  {
    id: PREVIEW_BPP_SDK_ID,
    email: 'bpp.sdk@dinkes.go.id',
    full_name: 'Efi Siti Kalfiah, SKM',
    nip: '19860331 201001 2 010',
    role: 'BPP',
    bidang: BIDANG_SDK,
    is_active: true,
    created_at: nowIso(),
    updated_at: nowIso(),
  },
  {
    id: PREVIEW_PPTK_SDK_ID,
    email: 'pptk.sdk@dinkes.go.id',
    full_name: 'Ida Rosidah, SKM, M.H.Kes',
    nip: '198508172 201001 2 008',
    role: 'PPTK',
    bidang: BIDANG_SDK,
    is_active: true,
    created_at: nowIso(),
    updated_at: nowIso(),
  },
  {
    id: PREVIEW_BPP_ID,
    email: 'bpp.yankes@dinkes.go.id',
    full_name: 'Siti Rahmawati, S.E.',
    nip: '198405122010012014',
    role: 'BPP',
    bidang: DEFAULT_BIDANG,
    is_active: true,
    created_at: nowIso(),
    updated_at: nowIso(),
  },
  {
    id: PREVIEW_PPTK_ID,
    email: 'pptk.yankes@dinkes.go.id',
    full_name: 'dr. Hendra Wijaya, M.Kes',
    nip: '198109232009031005',
    role: 'PPTK',
    bidang: DEFAULT_BIDANG,
    is_active: true,
    created_at: nowIso(),
    updated_at: nowIso(),
  },
];

const initialFiscalYears: FiscalYear[] = [
  {
    id: 'fy-2026',
    year: 2026,
    description: 'APBD Murni Dinas Kesehatan TA 2026',
    is_active: true,
    is_locked: false,
    created_by: PREVIEW_BPP_ID,
    created_at: nowIso(),
    updated_at: nowIso(),
  },
];

const initialFundingSources: FundingSource[] = [
  {
    id: 'fs-dau',
    code: 'DAU',
    name: 'Dana Alokasi Umum',
    category: 'APBD Murni',
    description: 'Pembiayaan operasional rutin bidang kesehatan',
    is_active: true,
    created_by: PREVIEW_BPP_ID,
    created_at: nowIso(),
    updated_at: nowIso(),
  },
  {
    id: 'fs-dak-nf',
    code: 'DAK-NF',
    name: 'Dana Alokasi Khusus Nonfisik (BOK)',
    category: 'Transfer Pusat',
    description: 'Bantuan Operasional Kesehatan bidang pelayanan kesehatan',
    is_active: true,
    created_by: PREVIEW_BPP_ID,
    created_at: nowIso(),
    updated_at: nowIso(),
  },
];

const initialPrograms: ProgramItem[] = [
  {
    id: 'prog-01',
    fiscal_year_id: 'fy-2026',
    code: '1.02.02',
    name: 'Program Pemenuhan Upaya Kesehatan Perorangan dan Upaya Kesehatan Masyarakat',
    bidang: DEFAULT_BIDANG,
    created_by: PREVIEW_BPP_ID,
    created_at: nowIso(),
    updated_at: nowIso(),
  },
];

const initialActivities: ActivityItem[] = [
  {
    id: 'act-01',
    program_id: 'prog-01',
    code: '1.02.02.2.02',
    name: 'Penyediaan Layanan Kesehatan untuk UKM dan UKP Rujukan Tingkat Daerah Kabupaten/Kota',
    created_by: PREVIEW_BPP_ID,
    created_at: nowIso(),
    updated_at: nowIso(),
  },
];

const initialSubActivities: SubActivityItem[] = [
  {
    id: 'sub-01',
    activity_id: 'act-01',
    funding_source_id: 'fs-dau',
    pptk_id: PREVIEW_PPTK_ID,
    code: '1.02.02.2.02.0001',
    name: 'Pengelolaan Pelayanan Kesehatan Ibu Hamil dan Neonatal',
    pagu_anggaran: 450_000_000,
    is_active: true,
    created_by: PREVIEW_BPP_ID,
    created_at: nowIso(),
    updated_at: nowIso(),
  },
  {
    id: 'sub-02',
    activity_id: 'act-01',
    funding_source_id: 'fs-dak-nf',
    pptk_id: null,
    code: '1.02.02.2.02.0004',
    name: 'Operasional Pelayanan Rujukan Kesehatan Primer',
    pagu_anggaran: 325_000_000,
    is_active: true,
    created_by: PREVIEW_BPP_ID,
    created_at: nowIso(),
    updated_at: nowIso(),
  },
];

const initialBudgetAccounts: BudgetAccount[] = [
  {
    id: 'acc-atk',
    code: '5.1.02.01.01.0024',
    name: 'Belanja Alat/Bahan untuk Kegiatan Kantor-Alat Tulis Kantor',
    expense_category: 'Belanja Barang dan Jasa',
    description: 'Belanja ATK operasional pelayanan kesehatan',
    is_active: true,
    created_by: PREVIEW_BPP_ID,
    created_at: nowIso(),
    updated_at: nowIso(),
  },
  {
    id: 'acc-mamin',
    code: '5.1.02.01.01.0052',
    name: 'Belanja Makanan dan Minuman Rapat',
    expense_category: 'Belanja Barang dan Jasa',
    description: 'Konsumsi rapat koordinasi dan bimbingan teknis',
    is_active: true,
    created_by: PREVIEW_BPP_ID,
    created_at: nowIso(),
    updated_at: nowIso(),
  },
  {
    id: 'acc-sppd',
    code: '5.1.02.04.01.0001',
    name: 'Belanja Perjalanan Dinas Biasa',
    expense_category: 'Perjalanan Dinas',
    description: 'Perjalanan dinas supervisi puskesmas & rujukan',
    is_active: true,
    created_by: PREVIEW_BPP_ID,
    created_at: nowIso(),
    updated_at: nowIso(),
  },
  {
    id: 'acc-modal',
    code: '5.2.02.06.01.0001',
    name: 'Belanja Modal Alat Kedokteran Umum',
    expense_category: 'Belanja Modal',
    description: 'Pengadaan alat medis rujukan melalui mekanisme LS',
    is_active: true,
    created_by: PREVIEW_BPP_ID,
    created_at: nowIso(),
    updated_at: nowIso(),
  },
];

const initialBudgetDetails: BudgetDetail[] = [
  {
    id: 'bd-01',
    fiscal_year_id: 'fy-2026',
    sub_activity_id: 'sub-01',
    account_id: 'acc-atk',
    funding_source_id: 'fs-dau',
    description: 'Pengadaan ATK & Bahan Pencatatan KIA',
    volume: 1,
    unit: 'Paket',
    unit_price: 50_000_000,
    total_amount: 50_000_000,
    is_active: true,
    created_by: PREVIEW_BPP_ID,
    created_at: nowIso(),
    updated_at: nowIso(),
  },
  {
    id: 'bd-02',
    fiscal_year_id: 'fy-2026',
    sub_activity_id: 'sub-01',
    account_id: 'acc-mamin',
    funding_source_id: 'fs-dau',
    description: 'Konsumsi Rapat Audit Maternal Perinatal',
    volume: 1,
    unit: 'Paket',
    unit_price: 100_000_000,
    total_amount: 100_000_000,
    is_active: true,
    created_by: PREVIEW_BPP_ID,
    created_at: nowIso(),
    updated_at: nowIso(),
  },
  {
    id: 'bd-03',
    fiscal_year_id: 'fy-2026',
    sub_activity_id: 'sub-01',
    account_id: 'acc-sppd',
    funding_source_id: 'fs-dau',
    description: 'Perjalanan Dinas Pendampingan KIA',
    volume: 1,
    unit: 'Paket',
    unit_price: 100_000_000,
    total_amount: 100_000_000,
    is_active: true,
    created_by: PREVIEW_BPP_ID,
    created_at: nowIso(),
    updated_at: nowIso(),
  },
  {
    id: 'bd-04',
    fiscal_year_id: 'fy-2026',
    sub_activity_id: 'sub-01',
    account_id: 'acc-modal',
    funding_source_id: 'fs-dau',
    description: 'Belanja Modal Alat Kesehatan KIA (LS)',
    volume: 1,
    unit: 'Paket',
    unit_price: 200_000_000,
    total_amount: 200_000_000,
    is_active: true,
    created_by: PREVIEW_BPP_ID,
    created_at: nowIso(),
    updated_at: nowIso(),
  },
];

const initialBankAccounts: BankAccount[] = [
  {
    id: 'bank-bpd-01',
    fiscal_year_id: 'fy-2026',
    funding_source_id: null,
    bidang: DEFAULT_BIDANG,
    account_code: 'BANK-BPP-01',
    bank_name: 'Bank Pembangunan Daerah (BPD)',
    account_number: '001-01-004589-2',
    account_holder: 'BPP Bidang Pelayanan Kesehatan',
    opening_balance: 0,
    is_default: true,
    is_active: true,
    notes: 'Rekening giro operasional BPP',
    created_by: PREVIEW_BPP_ID,
    created_at: nowIso(),
    updated_at: nowIso(),
  },
];

const initialCashAccounts: CashAccount[] = [
  {
    id: 'cash-bpp-01',
    fiscal_year_id: 'fy-2026',
    bidang: DEFAULT_BIDANG,
    code: 'KAS-BPP-01',
    name: 'Kas Tunai Brankas BPP Bidang Yankes',
    custodian_id: PREVIEW_BPP_ID,
    opening_balance: 0,
    is_default: true,
    is_active: true,
    notes: 'Brankas kas tunai harian BPP',
    created_by: PREVIEW_BPP_ID,
    created_at: nowIso(),
    updated_at: nowIso(),
  },
];

const initialAuditLogs: AuditLog[] = [
  {
    id: 'log-01',
    actor_id: PREVIEW_BPP_ID,
    actor_email: 'bpp.yankes@dinkes.go.id',
    actor_role: 'BPP',
    module: 'Inisialisasi',
    action: 'INIT',
    entity_type: 'fiscal_years',
    entity_id: 'fy-2026',
    summary: 'Inisialisasi sesi pratinjau Tahun Anggaran 2026 & master akun pembukuan BPP',
    created_at: nowIso(),
  },
];

interface PreviewFullState extends Phase1Snapshot {
  budgetAccounts: BudgetAccount[];
  budgetDetails: BudgetDetail[];
  fundReceipts: FundReceipt[];
  transactions: TransactionRecord[];
  transactionPayments: TransactionPayment[];
  documents: SpjDocument[];
  taxRecords: TaxRecord[];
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

// State in-memory (tanpa localStorage/IndexedDB sesuai ketentuan arsitektur)
const state: PreviewFullState = {
  fiscalYears: [...initialFiscalYears],
  fundingSources: [...initialFundingSources],
  programs: [...initialPrograms],
  activities: [...initialActivities],
  subActivities: [...initialSubActivities],
  profiles: [...initialProfiles],
  auditLogs: [...initialAuditLogs],
  budgetAccounts: [...initialBudgetAccounts],
  budgetDetails: [...initialBudgetDetails],
  fundReceipts: [],
  transactions: [],
  transactionPayments: [],
  documents: [],
  taxRecords: [],
  bankAccounts: [...initialBankAccounts],
  cashAccounts: [...initialCashAccounts],
  bookkeepingPeriods: [],
  cashExaminations: [],
  cashTransfers: [],
  advanceRecords: [],
  advanceAccountabilities: [],
  bookkeepingPostingBatches: [],
  bookkeepingEntries: [],
};

function buildSimView(): SimulationBookkeepingState {
  return {
    bankAccounts: state.bankAccounts,
    cashAccounts: state.cashAccounts,
    periods: state.bookkeepingPeriods,
    batches: state.bookkeepingPostingBatches,
    entries: state.bookkeepingEntries,
    cashTransfers: state.cashTransfers,
    advanceRecords: state.advanceRecords,
    advanceAccountabilities: state.advanceAccountabilities,
    fundReceipts: state.fundReceipts,
    transactions: state.transactions,
    transactionPayments: state.transactionPayments,
    taxRecords: state.taxRecords,
  };
}

function syncFromSimView(sim: SimulationBookkeepingState): void {
  state.bankAccounts = sim.bankAccounts;
  state.cashAccounts = sim.cashAccounts;
  state.bookkeepingPeriods = sim.periods;
  state.bookkeepingPostingBatches = sim.batches;
  state.bookkeepingEntries = sim.entries;
  state.cashTransfers = sim.cashTransfers;
  state.advanceRecords = sim.advanceRecords;
  state.advanceAccountabilities = sim.advanceAccountabilities;
  state.fundReceipts = sim.fundReceipts;
  state.transactions = sim.transactions;
  state.transactionPayments = sim.transactionPayments;
  state.taxRecords = sim.taxRecords;
}

function appendAudit(
  actor: Profile,
  action: string,
  entityType: string,
  entityId: string | null,
  summary: string,
  moduleName = 'SMART BENDA',
) {
  state.auditLogs = [
    {
      id: uid('log'),
      actor_id: actor.id,
      actor_email: actor.email,
      actor_role: actor.role,
      module: moduleName,
      action,
      entity_type: entityType,
      entity_id: entityId,
      summary,
      created_at: nowIso(),
    },
    ...state.auditLogs,
  ].slice(0, 80);
}

function assertBpp(actor: Profile) {
  if (actor.role !== 'BPP') {
    throw new Error('Akses ditolak: hanya BPP yang berwenang melakukan perubahan ini.');
  }
}

export function getPreviewProfileByRole(role: UserRole): Profile {
  const found = state.profiles.find((p) => p.role === role && p.is_active);
  return found ?? state.profiles[0];
}

export function getPreviewProfileById(id: string): Profile | null {
  return state.profiles.find((p) => p.id === id) ?? null;
}

export function getPreviewProfiles(): Profile[] {
  const localProfiles = getLocalAuthAccountsAsProfiles();
  if (localProfiles.length > 0) {
    state.profiles = localProfiles;
  }
  return [...state.profiles].sort((a, b) => {
    if (a.role !== b.role) return a.role === 'BPP' ? -1 : 1;
    return a.full_name.localeCompare(b.full_name);
  });
}

export function getPreviewSnapshot(viewer: Profile) {
  const localProfiles = getLocalAuthAccountsAsProfiles();
  if (localProfiles.length > 0) {
    state.profiles = localProfiles;
  }
  const isBpp = viewer.role === 'BPP';
  const allowedSubIds = new Set(
    state.subActivities.filter((s) => isBpp || s.pptk_id === viewer.id).map((s) => s.id),
  );

  return {
    fiscalYears: [...state.fiscalYears].sort((a, b) => b.year - a.year),
    fundingSources: [...state.fundingSources].sort((a, b) => a.code.localeCompare(b.code)),
    programs: [...state.programs].sort((a, b) => a.code.localeCompare(b.code)),
    activities: [...state.activities].sort((a, b) => a.code.localeCompare(b.code)),
    // Simulasi RLS: PPTK hanya melihat subkegiatan yang ditugaskan kepadanya
    subActivities: [...state.subActivities]
      .filter((s) => allowedSubIds.has(s.id))
      .sort((a, b) => a.code.localeCompare(b.code)),
    profiles: [...state.profiles].sort((a, b) => a.full_name.localeCompare(b.full_name)),
    auditLogs: state.auditLogs.filter((l) => isBpp || l.actor_id === viewer.id).slice(0, 50),
    budgetAccounts: [...state.budgetAccounts],
    budgetDetails: state.budgetDetails.filter((d) => isBpp || allowedSubIds.has(d.sub_activity_id)),
    fundReceipts: isBpp ? [...state.fundReceipts] : [],
    transactions: state.transactions.filter((t) => isBpp || allowedSubIds.has(t.sub_activity_id)),
    transactionPayments: isBpp ? [...state.transactionPayments] : [],
    documents: state.documents.filter((d) => isBpp || allowedSubIds.has(d.sub_activity_id)),
    taxRecords: state.taxRecords.filter((tr) => {
      if (isBpp) return true;
      const tx = state.transactions.find((t) => t.id === tr.transaction_id);
      return tx ? allowedSubIds.has(tx.sub_activity_id) : false;
    }),
    bankAccounts: isBpp ? [...state.bankAccounts] : [],
    cashAccounts: isBpp ? [...state.cashAccounts] : [],
    bookkeepingPeriods: isBpp ? [...state.bookkeepingPeriods] : [],
    cashExaminations: isBpp ? [...state.cashExaminations] : [],
    cashTransfers: isBpp ? [...state.cashTransfers] : [],
    advanceRecords: state.advanceRecords.filter((a) => isBpp || a.pptk_id === viewer.id),
    advanceAccountabilities: state.advanceAccountabilities.filter((aa) => {
      if (isBpp) return true;
      const adv = state.advanceRecords.find((a) => a.id === aa.advance_id);
      return adv?.pptk_id === viewer.id;
    }),
    bookkeepingPostingBatches: isBpp ? [...state.bookkeepingPostingBatches] : [],
    bookkeepingEntries: isBpp ? [...state.bookkeepingEntries] : [],
  };
}

export function previewSeedPhase5SampleDataset(actor: Profile): void {
  assertBpp(actor);
  if (state.fundReceipts.length > 0 || state.bookkeepingEntries.length > 0) {
    throw new Error('Data simulasi pembukuan sudah dimuat pada sesi pratinjau ini.');
  }

  const ts = nowIso();
  const frUp: FundReceipt = {
    id: 'fr-sim-up',
    fiscal_year_id: 'fy-2026',
    funding_source_id: 'fs-dau',
    mechanism: 'UP',
    receipt_date: '2026-03-02',
    sp2d_number: 'SP2D/001/UP/III/2026',
    bank_account: '001-01-004589-2',
    bank_account_id: 'bank-bpd-01',
    amount: 50_000_000,
    description: 'Pelimpahan Uang Persediaan Awal Bidang Yankes',
    status: 'TERCATAT',
    bookkeeping_status: 'BELUM_DIBUKUKAN',
    created_by: actor.id,
    created_at: ts,
    updated_at: ts,
  };
  const frTu: FundReceipt = {
    id: 'fr-sim-tu',
    fiscal_year_id: 'fy-2026',
    funding_source_id: 'fs-dak-nf',
    mechanism: 'TU',
    receipt_date: '2026-03-05',
    sp2d_number: 'SP2D/014/TU/III/2026',
    bank_account: '001-01-004589-2',
    bank_account_id: 'bank-bpd-01',
    amount: 20_000_000,
    description: 'Tambahan Uang Persediaan Kegiatan Bimbingan Teknis KIA',
    status: 'TERCATAT',
    bookkeeping_status: 'BELUM_DIBUKUKAN',
    created_by: actor.id,
    created_at: ts,
    updated_at: ts,
  };

  const txCashAtk: TransactionRecord = {
    id: 'tx-sim-cash',
    tx_number: 'TRX-2026-0301',
    fiscal_year_id: 'fy-2026',
    program_id: 'prog-01',
    activity_id: 'act-01',
    sub_activity_id: 'sub-01',
    budget_detail_id: 'bd-01',
    account_id: 'acc-atk',
    funding_source_id: 'fs-dau',
    pptk_id: PREVIEW_PPTK_ID,
    tx_date: '2026-03-06',
    expense_type: 'ATK dan Bahan Habis Pakai',
    mechanism: 'UP/GU',
    description: 'Pembelian ATK dan Formulir Kohort Ibu Hamil',
    recipient_name: 'Toko Sinar Medika ATK',
    invoice_number: 'INV-ATK-081',
    gross_amount: 3_000_000,
    tax_type: 'Bebas Pajak',
    tax_base: 3_000_000,
    tax_rate: 0,
    tax_amount: 0,
    net_amount: 3_000_000,
    payment_method: 'Kas Tunai',
    status: 'DIBAYAR',
    payment_status: 'DIBAYAR',
    spj_status: 'LENGKAP_ADMINISTRASI',
    bookkeeping_status: 'SIAP_DIBUKUKAN',
    verifier_note: 'Lengkap sesuai kuitansi dan nota toko',
    verified_by: actor.id,
    verified_at: ts,
    created_by: actor.id,
    created_at: ts,
    updated_at: ts,
  };

  const txTransferMamin: TransactionRecord = {
    id: 'tx-sim-mamin',
    tx_number: 'TRX-2026-0302',
    fiscal_year_id: 'fy-2026',
    program_id: 'prog-01',
    activity_id: 'act-01',
    sub_activity_id: 'sub-01',
    budget_detail_id: 'bd-02',
    account_id: 'acc-mamin',
    funding_source_id: 'fs-dau',
    pptk_id: PREVIEW_PPTK_ID,
    tx_date: '2026-03-09',
    expense_type: 'Makan/Minum Rapat',
    mechanism: 'UP/GU',
    description: 'Konsumsi Rapat Evaluasi Audit Maternal Perinatal',
    recipient_name: 'CV Boga Sehat Mandiri',
    invoice_number: 'INV-BSM-119',
    transfer_reference: 'TRF-BPD-260309-02',
    gross_amount: 10_000_000,
    tax_type: 'PPh 23',
    tax_base: 10_000_000,
    tax_rate: 2,
    tax_amount: 200_000,
    net_amount: 9_800_000,
    payment_method: 'Transfer Bank',
    status: 'DIBAYAR',
    payment_status: 'DIBAYAR',
    spj_status: 'LENGKAP_ADMINISTRASI',
    bookkeeping_status: 'SIAP_DIBUKUKAN',
    verifier_note: 'Kuitansi, daftar hadir, dan potongan PPh 23 tervalidasi',
    verified_by: actor.id,
    verified_at: ts,
    created_by: actor.id,
    created_at: ts,
    updated_at: ts,
  };

  const txLsModal: TransactionRecord = {
    id: 'tx-sim-ls',
    tx_number: 'TRX-2026-0303',
    fiscal_year_id: 'fy-2026',
    program_id: 'prog-01',
    activity_id: 'act-01',
    sub_activity_id: 'sub-01',
    budget_detail_id: 'bd-04',
    account_id: 'acc-modal',
    funding_source_id: 'fs-dau',
    pptk_id: PREVIEW_PPTK_ID,
    tx_date: '2026-03-14',
    expense_type: 'Jasa dan Lainnya',
    mechanism: 'LS',
    description: 'Pengadaan Alat Kesehatan Doppler Maternal (LS BUD)',
    recipient_name: 'PT Medika Nusantara Jaya',
    invoice_number: 'SP2D-LS-2026-099',
    transfer_reference: 'SP2D/LS/099/III/2026',
    gross_amount: 60_000_000,
    tax_type: 'Bebas Pajak',
    tax_base: 60_000_000,
    tax_rate: 0,
    tax_amount: 0,
    net_amount: 60_000_000,
    payment_method: 'LS BUD',
    status: 'DIBAYAR',
    payment_status: 'DIBAYAR',
    spj_status: 'LENGKAP_ADMINISTRASI',
    bookkeeping_status: 'SIAP_DIBUKUKAN',
    verifier_note: 'Dibayar langsung oleh BUD ke rekening rekanan',
    verified_by: actor.id,
    verified_at: ts,
    created_by: actor.id,
    created_at: ts,
    updated_at: ts,
  };

  const txReadyNotPosted: TransactionRecord = {
    id: 'tx-sim-pending',
    tx_number: 'TRX-2026-0304',
    fiscal_year_id: 'fy-2026',
    program_id: 'prog-01',
    activity_id: 'act-01',
    sub_activity_id: 'sub-01',
    budget_detail_id: 'bd-01',
    account_id: 'acc-atk',
    funding_source_id: 'fs-dau',
    pptk_id: PREVIEW_PPTK_ID,
    tx_date: '2026-03-18',
    expense_type: 'ATK dan Bahan Habis Pakai',
    mechanism: 'TU',
    description: 'Cetak Panduan Teknis Pelayanan ANC Terpadu (Siap Dibukukan)',
    recipient_name: 'Percetakan Grafika Medika',
    invoice_number: 'INV-GM-204',
    transfer_reference: 'TRF-BPD-260318-04',
    gross_amount: 4_500_000,
    tax_type: 'Bebas Pajak',
    tax_base: 4_500_000,
    tax_rate: 0,
    tax_amount: 0,
    net_amount: 4_500_000,
    payment_method: 'Transfer Bank',
    status: 'DIBAYAR',
    payment_status: 'DIBAYAR',
    spj_status: 'MENUNGGU_PEMERIKSAAN',
    bookkeeping_status: 'SIAP_DIBUKUKAN',
    verifier_note: 'Sudah dibayar melalui bank, siap diposting ke BKU',
    verified_by: actor.id,
    verified_at: ts,
    created_by: actor.id,
    created_at: ts,
    updated_at: ts,
  };

  state.fundReceipts = [frUp, frTu];
  state.transactions = [txCashAtk, txTransferMamin, txLsModal, txReadyNotPosted];

  const sim = buildSimView();
  simPostFundReceipt(sim, actor, frUp.id, 'bank-bpd-01');
  simPostFundReceipt(sim, actor, frTu.id, 'bank-bpd-01');
  simCashShift(sim, actor, {
    fiscalYearId: 'fy-2026',
    transferDate: '2026-03-04',
    direction: 'BANK_TO_CASH',
    bankAccountId: 'bank-bpd-01',
    cashAccountId: 'cash-bpp-01',
    fundingSourceId: 'fs-dau',
    amount: 12_000_000,
    proofNumber: 'CEK-BPD-001',
    description: 'Penarikan tunai kas operasional BPP bulan Maret',
  });
  simPostTransaction(sim, actor, txCashAtk.id, undefined, 'cash-bpp-01');
  simPostTransaction(sim, actor, txTransferMamin.id, 'bank-bpd-01');
  simPostTransaction(sim, actor, txLsModal.id);

  // Panjar contoh: diberikan 5 jt, dipertanggungjawabkan 4,2 jt (menunggu/disetujui)
  const adv = simGiveAdvance(sim, actor, {
    fiscalYearId: 'fy-2026',
    fundingSourceId: 'fs-dau',
    subActivityId: 'sub-01',
    accountId: 'acc-sppd',
    pptkId: PREVIEW_PPTK_ID,
    pptkName: 'dr. Hendra Wijaya, M.Kes',
    givenDate: '2026-03-10',
    proofNumber: 'PJR-2026-001',
    purpose: 'Panjar Perjalanan Dinas Supervisi Puskesmas Wilayah Timur',
    paymentMethod: 'Kas Tunai',
    cashAccountId: 'cash-bpp-01',
    amount: 5_000_000,
    notes: 'Harap dipertanggungjawabkan maksimal 5 hari kerja setelah kegiatan',
  });

  const acct: AdvanceAccountability = {
    id: 'adv-acct-sim-1',
    advance_id: adv.id,
    entry_kind: 'PERTANGGUNGJAWABAN',
    record_date: '2026-03-15',
    proof_number: 'SPJ-PJR-001',
    sub_activity_id: 'sub-01',
    account_id: 'acc-sppd',
    payment_method: 'Kas Tunai',
    bank_account_id: null,
    cash_account_id: 'cash-bpp-01',
    amount: 4_200_000,
    description: 'SPJ Tiket, Penginapan & Uang Harian Supervisi 3 Puskesmas',
    document_id: null,
    verification_status: 'MENUNGGU',
    verifier_note: '',
    verified_by: null,
    verified_at: null,
    bookkeeping_posted: false,
    submitted_by: PREVIEW_PPTK_ID,
    created_at: ts,
    updated_at: ts,
  };
  sim.advanceAccountabilities.push(acct);
  simVerifyAdvanceSettlement(sim, actor, acct.id, 'DISETUJUI', 'SPJ Panjar terverifikasi lengkap');

  syncFromSimView(sim);
  appendAudit(
    actor,
    'LOAD_SAMPLE_DATA',
    'bookkeeping_entries',
    null,
    'Memuat data simulasi pembukuan BPP (UP, TU, Pergeseran Uang, Belanja Tunai/Transfer, Pajak, Panjar, dan LS)',
    'Pembukuan BPP',
  );
}

// ============================================================================
// PREVIEW ACTIONS FASE 1
// ============================================================================

export function previewCreateFiscalYear(
  actor: Profile,
  payload: { year: number; description: string; is_active: boolean },
): FiscalYear {
  assertBpp(actor);
  if (state.fiscalYears.some((fy) => fy.year === payload.year)) {
    throw new Error(`Tahun Anggaran ${payload.year} sudah terdaftar.`);
  }
  const ts = nowIso();
  const created: FiscalYear = {
    id: uid('fy'),
    year: payload.year,
    description: payload.description.trim(),
    is_active: payload.is_active,
    is_locked: false,
    created_by: actor.id,
    created_at: ts,
    updated_at: ts,
  };
  if (payload.is_active) {
    state.fiscalYears = state.fiscalYears.map((fy) => ({ ...fy, is_active: false }));
  }
  state.fiscalYears = [created, ...state.fiscalYears];
  appendAudit(
    actor,
    'CREATE',
    'fiscal_years',
    created.id,
    `Menambahkan Tahun Anggaran ${created.year}${payload.is_active ? ' (diaktifkan)' : ''}`,
  );
  return created;
}

export function previewActivateFiscalYear(actor: Profile, fy: FiscalYear): void {
  assertBpp(actor);
  state.fiscalYears = state.fiscalYears.map((item) => ({
    ...item,
    is_active: item.id === fy.id,
    updated_at: item.id === fy.id ? nowIso() : item.updated_at,
  }));
  appendAudit(actor, 'ACTIVATE', 'fiscal_years', fy.id, `Mengaktifkan Tahun Anggaran ${fy.year}`);
}

export function previewToggleFiscalYearLock(actor: Profile, fy: FiscalYear): void {
  assertBpp(actor);
  const nextLocked = !fy.is_locked;
  state.fiscalYears = state.fiscalYears.map((item) =>
    item.id === fy.id ? { ...item, is_locked: nextLocked, updated_at: nowIso() } : item,
  );
  appendAudit(
    actor,
    nextLocked ? 'LOCK' : 'UNLOCK',
    'fiscal_years',
    fy.id,
    `${nextLocked ? 'Mengunci' : 'Membuka kunci'} Tahun Anggaran ${fy.year}`,
  );
}

export function previewCreateFundingSource(
  actor: Profile,
  payload: { code: string; name: string; category: FundingCategory; description: string },
): FundingSource {
  assertBpp(actor);
  const normalizedCode = payload.code.trim().toUpperCase();
  if (state.fundingSources.some((fs) => fs.code === normalizedCode)) {
    throw new Error(`Kode Sumber Dana ${normalizedCode} sudah ada.`);
  }
  const ts = nowIso();
  const created: FundingSource = {
    id: uid('fs'),
    code: normalizedCode,
    name: payload.name.trim(),
    category: payload.category,
    description: payload.description.trim(),
    is_active: true,
    created_by: actor.id,
    created_at: ts,
    updated_at: ts,
  };
  state.fundingSources = [...state.fundingSources, created];
  appendAudit(
    actor,
    'CREATE',
    'funding_sources',
    created.id,
    `Menambahkan Sumber Dana ${created.code} — ${created.name}`,
  );
  return created;
}

export function previewUpdateFundingSource(
  actor: Profile,
  id: string,
  payload: { code: string; name: string; category: FundingCategory; description: string },
): void {
  assertBpp(actor);
  const normalizedCode = payload.code.trim().toUpperCase();
  if (state.fundingSources.some((fs) => fs.code === normalizedCode && fs.id !== id)) {
    throw new Error(`Kode Sumber Dana ${normalizedCode} sudah digunakan.`);
  }
  state.fundingSources = state.fundingSources.map((fs) =>
    fs.id === id
      ? {
          ...fs,
          code: normalizedCode,
          name: payload.name.trim(),
          category: payload.category,
          description: payload.description.trim(),
          updated_at: nowIso(),
        }
      : fs,
  );
  appendAudit(
    actor,
    'UPDATE',
    'funding_sources',
    id,
    `Memperbarui Sumber Dana ${normalizedCode} — ${payload.name.trim()}`,
  );
}

export function previewToggleFundingSourceActive(actor: Profile, source: FundingSource): void {
  assertBpp(actor);
  const nextActive = !source.is_active;
  state.fundingSources = state.fundingSources.map((fs) =>
    fs.id === source.id ? { ...fs, is_active: nextActive, updated_at: nowIso() } : fs,
  );
  appendAudit(
    actor,
    nextActive ? 'ACTIVATE' : 'DEACTIVATE',
    'funding_sources',
    source.id,
    `${nextActive ? 'Mengaktifkan' : 'Menonaktifkan'} Sumber Dana ${source.code}`,
  );
}

export function previewCreateProgram(
  actor: Profile,
  payload: { fiscal_year_id: string; code: string; name: string; bidang: string },
): ProgramItem {
  assertBpp(actor);
  const code = payload.code.trim();
  if (state.programs.some((p) => p.fiscal_year_id === payload.fiscal_year_id && p.code === code)) {
    throw new Error(`Program dengan kode ${code} sudah ada pada tahun anggaran tersebut.`);
  }
  const ts = nowIso();
  const created: ProgramItem = {
    id: uid('prog'),
    fiscal_year_id: payload.fiscal_year_id,
    code,
    name: payload.name.trim(),
    bidang: payload.bidang.trim() || actor.bidang,
    created_by: actor.id,
    created_at: ts,
    updated_at: ts,
  };
  state.programs = [...state.programs, created];
  appendAudit(actor, 'CREATE', 'programs', created.id, `Menambahkan Program ${created.code} — ${created.name}`);
  return created;
}

export function previewCreateActivity(
  actor: Profile,
  payload: { program_id: string; code: string; name: string },
): ActivityItem {
  assertBpp(actor);
  const code = payload.code.trim();
  if (state.activities.some((a) => a.program_id === payload.program_id && a.code === code)) {
    throw new Error(`Kegiatan dengan kode ${code} sudah ada pada program tersebut.`);
  }
  const ts = nowIso();
  const created: ActivityItem = {
    id: uid('act'),
    program_id: payload.program_id,
    code,
    name: payload.name.trim(),
    created_by: actor.id,
    created_at: ts,
    updated_at: ts,
  };
  state.activities = [...state.activities, created];
  appendAudit(actor, 'CREATE', 'activities', created.id, `Menambahkan Kegiatan ${created.code} — ${created.name}`);
  return created;
}

export function previewCreateSubActivity(
  actor: Profile,
  payload: {
    activity_id: string;
    funding_source_id: string;
    pptk_id: string | null;
    code: string;
    name: string;
    pagu_anggaran: number;
  },
): SubActivityItem {
  assertBpp(actor);
  const code = payload.code.trim();
  if (state.subActivities.some((s) => s.activity_id === payload.activity_id && s.code === code)) {
    throw new Error(`Subkegiatan dengan kode ${code} sudah ada pada kegiatan tersebut.`);
  }
  const ts = nowIso();
  const created: SubActivityItem = {
    id: uid('sub'),
    activity_id: payload.activity_id,
    funding_source_id: payload.funding_source_id,
    pptk_id: payload.pptk_id || null,
    code,
    name: payload.name.trim(),
    pagu_anggaran: payload.pagu_anggaran,
    is_active: true,
    created_by: actor.id,
    created_at: ts,
    updated_at: ts,
  };
  state.subActivities = [...state.subActivities, created];
  appendAudit(actor, 'CREATE', 'sub_activities', created.id, `Menambahkan Subkegiatan ${created.code} — ${created.name}`);
  return created;
}

export function previewUpdateSubActivity(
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
): void {
  assertBpp(actor);
  const code = payload.code.trim();
  state.subActivities = state.subActivities.map((s) =>
    s.id === id
      ? {
          ...s,
          funding_source_id: payload.funding_source_id,
          pptk_id: payload.pptk_id || null,
          code,
          name: payload.name.trim(),
          pagu_anggaran: payload.pagu_anggaran,
          is_active: payload.is_active,
          updated_at: nowIso(),
        }
      : s,
  );
  appendAudit(actor, 'UPDATE', 'sub_activities', id, `Memperbarui Subkegiatan ${code} — ${payload.name.trim()}`);
}

export function previewCreateUserAccount(
  actor: Profile,
  payload: {
    email: string;
    password?: string;
    full_name: string;
    nip: string;
    role: UserRole;
    bidang: string;
    is_active: boolean;
  },
): Profile {
  assertBpp(actor);
  const email = payload.email.trim().toLowerCase();
  const fullName = payload.full_name.trim();
  const bidang = payload.bidang.trim();
  if (!fullName || !email || !bidang) {
    throw new Error('Nama lengkap, email login, dan bidang wajib diisi.');
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error('Format email login tidak valid.');
  }
  const cleanPassword = (payload.password ?? '').trim();
  if (cleanPassword.length < 6) {
    throw new Error('Kata sandi awal minimal 6 karakter.');
  }
  const existingAccounts = readLocalAuthAccounts();
  if (
    state.profiles.some((p) => p.email.toLowerCase() === email) ||
    existingAccounts.some((a) => a.email.toLowerCase() === email)
  ) {
    throw new Error(`Email ${email} sudah terdaftar.`);
  }
  const ts = nowIso();
  const newId = uid('preview-user');
  const created: Profile = {
    id: newId,
    email,
    full_name: fullName,
    nip: payload.nip.trim(),
    role: payload.role,
    bidang,
    is_active: payload.is_active,
    created_at: ts,
    updated_at: ts,
  };
  state.profiles = [...state.profiles, created];

  // Sinkronkan ke akun login lokal agar pengguna baru bisa langsung login dengan password
  writeLocalAuthAccounts([
    ...existingAccounts,
    {
      id: newId,
      username: email.split('@')[0] || email,
      email,
      password: cleanPassword,
      full_name: fullName,
      nip: payload.nip.trim(),
      role: payload.role,
      bidang,
      is_active: payload.is_active,
    },
  ]);

  appendAudit(
    actor,
    'CREATE_USER',
    'profiles',
    created.id,
    `Menambahkan akun login ${created.full_name} (${created.email}, ${created.role}, ${
      created.is_active ? 'Aktif' : 'Nonaktif'
    })`,
    'Manajemen Pengguna',
  );
  return created;
}

export function previewUpdateUserAccess(
  actor: Profile,
  target: Profile,
  payload: {
    email?: string;
    password?: string;
    role: UserRole;
    bidang: string;
    is_active: boolean;
    full_name: string;
    nip: string;
  },
): Profile {
  assertBpp(actor);
  const nextEmail = payload.email ? payload.email.trim().toLowerCase() : target.email;
  const nextName = payload.full_name.trim();
  const nextBidang = payload.bidang.trim();
  const nextPassword = payload.password ? payload.password.trim() : '';
  if (!nextName || !nextEmail || !nextBidang) {
    throw new Error('Nama lengkap, email login, dan bidang wajib diisi.');
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(nextEmail)) {
    throw new Error('Format email login tidak valid.');
  }
  if (nextPassword && nextPassword.length < 6) {
    throw new Error('Kata sandi baru minimal 6 karakter.');
  }
  if (
    state.profiles.some((p) => p.id !== target.id && p.email.toLowerCase() === nextEmail)
  ) {
    throw new Error(`Email ${nextEmail} sudah digunakan akun lain.`);
  }

  let updatedProfile: Profile | null = null;
  state.profiles = state.profiles.map((p) => {
    if (p.id !== target.id) return p;
    updatedProfile = {
      ...p,
      email: nextEmail,
      role: payload.role,
      bidang: nextBidang,
      is_active: payload.is_active,
      full_name: nextName,
      nip: payload.nip.trim(),
      updated_at: nowIso(),
    };
    return updatedProfile;
  });

  // Sinkronkan perubahan ke penyimpanan akun login lokal
  const accounts = readLocalAuthAccounts();
  const matchIdx = accounts.findIndex(
    (a) => a.id === target.id || a.email.toLowerCase() === target.email.toLowerCase(),
  );
  if (matchIdx >= 0) {
    const prevAcc = accounts[matchIdx];
    accounts[matchIdx] = {
      ...prevAcc,
      email: nextEmail,
      username: nextEmail.split('@')[0] || nextEmail,
      password: nextPassword || prevAcc.password,
      full_name: nextName,
      nip: payload.nip.trim(),
      role: payload.role,
      bidang: nextBidang,
      is_active: payload.is_active,
    };
    writeLocalAuthAccounts(accounts);
  } else {
    writeLocalAuthAccounts([
      ...accounts,
      {
        id: target.id,
        username: nextEmail.split('@')[0] || nextEmail,
        email: nextEmail,
        password: nextPassword || '123456',
        full_name: nextName,
        nip: payload.nip.trim(),
        role: payload.role,
        bidang: nextBidang,
        is_active: payload.is_active,
      },
    ]);
  }

  if (target.is_active && !payload.is_active) {
    state.subActivities = state.subActivities.map((s) =>
      s.pptk_id === target.id ? { ...s, pptk_id: null, updated_at: nowIso() } : s,
    );
  }

  appendAudit(
    actor,
    'UPDATE_ACCESS',
    'profiles',
    target.id,
    `Memperbarui akun ${nextEmail} (${payload.role}, ${payload.is_active ? 'Aktif' : 'Nonaktif'})`,
    'Manajemen Pengguna',
  );
  return updatedProfile ?? target;
}

export function previewDeleteUserAccount(actor: Profile, target: Profile): void {
  assertBpp(actor);
  if (actor.id === target.id) {
    throw new Error('Anda tidak dapat menghapus akun Anda sendiri yang sedang login.');
  }
  state.profiles = state.profiles.filter((p) => p.id !== target.id);
  const accounts = readLocalAuthAccounts().filter(
    (a) => a.id !== target.id && a.email.toLowerCase() !== target.email.toLowerCase(),
  );
  writeLocalAuthAccounts(accounts);
  state.subActivities = state.subActivities.map((s) =>
    s.pptk_id === target.id ? { ...s, pptk_id: null, updated_at: nowIso() } : s,
  );
  appendAudit(
    actor,
    'DELETE_USER',
    'profiles',
    target.id,
    `Menghapus akun pengguna ${target.full_name} (${target.email})`,
    'Manajemen Pengguna',
  );
}

// ============================================================================
// PREVIEW ACTIONS FASE 5 (PEMBUKUAN BPP)
// ============================================================================

export function previewCreateBankAccount(
  actor: Profile,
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
): BankAccount {
  assertBpp(actor);
  const ts = nowIso();
  if (payload.is_default) {
    state.bankAccounts = state.bankAccounts.map((b) => ({ ...b, is_default: false }));
  }
  const created: BankAccount = {
    id: uid('bank'),
    fiscal_year_id: payload.fiscal_year_id,
    funding_source_id: payload.funding_source_id,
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
    created_at: ts,
    updated_at: ts,
  };
  state.bankAccounts = [...state.bankAccounts, created];
  appendAudit(
    actor,
    'CREATE',
    'bank_accounts',
    created.id,
    `Menambahkan rekening bank ${created.bank_name} (${created.account_number})`,
    'Master Rekening Bank',
  );
  return created;
}

export function previewCreateCashAccount(
  actor: Profile,
  payload: {
    fiscal_year_id: string | null;
    code: string;
    name: string;
    opening_balance: number;
    is_default: boolean;
    notes: string;
  },
): CashAccount {
  assertBpp(actor);
  const ts = nowIso();
  if (payload.is_default) {
    state.cashAccounts = state.cashAccounts.map((c) => ({ ...c, is_default: false }));
  }
  const created: CashAccount = {
    id: uid('cash'),
    fiscal_year_id: payload.fiscal_year_id,
    bidang: actor.bidang,
    code: payload.code.trim().toUpperCase(),
    name: payload.name.trim(),
    custodian_id: actor.id,
    opening_balance: Number(payload.opening_balance || 0),
    is_default: payload.is_default,
    is_active: true,
    notes: payload.notes.trim(),
    created_by: actor.id,
    created_at: ts,
    updated_at: ts,
  };
  state.cashAccounts = [...state.cashAccounts, created];
  appendAudit(
    actor,
    'CREATE',
    'cash_accounts',
    created.id,
    `Menambahkan akun kas tunai ${created.code} — ${created.name}`,
    'Master Kas Tunai',
  );
  return created;
}

export function previewPostFundReceipt(
  actor: Profile,
  receiptId: string,
  bankAccountId?: string,
): BookkeepingPostingBatch {
  const sim = buildSimView();
  const batch = simPostFundReceipt(sim, actor, receiptId, bankAccountId);
  syncFromSimView(sim);
  appendAudit(
    actor,
    'POST_FUND_RECEIPT',
    'bookkeeping_posting_batches',
    batch.id,
    `Membukukan penerimaan SP2D (${batch.description})`,
    'Pembukuan BPP',
  );
  return batch;
}

export function previewPostTransaction(
  actor: Profile,
  txId: string,
  bankAccountId?: string,
  cashAccountId?: string,
): BookkeepingPostingBatch {
  const sim = buildSimView();
  const batch = simPostTransaction(sim, actor, txId, bankAccountId, cashAccountId);
  syncFromSimView(sim);
  appendAudit(
    actor,
    'POST_TRANSACTION',
    'bookkeeping_posting_batches',
    batch.id,
    `Membukukan transaksi belanja (${batch.description})`,
    'Pembukuan BPP',
  );
  return batch;
}

export function previewPostTuRefund(
  actor: Profile,
  paymentId: string,
  bankAccountId?: string,
): BookkeepingPostingBatch {
  assertBpp(actor);
  const pay = state.transactionPayments.find(
    (p) => p.id === paymentId && p.status === 'TERCATAT' && p.payment_type === 'PENGEMBALIAN_SISA_TU',
  );
  if (!pay) throw new Error('Dokumen pengembalian sisa TU tidak ditemukan.');
  const sim = buildSimView();
  const idem = `POST:TU_REFUND:${pay.id}`;
  if (sim.batches.some((b) => b.idempotency_key === idem && b.bookkeeping_status === 'SUDAH_DIBUKUKAN')) {
    throw new Error('Pengembalian sisa TU ini sudah dibukukan.');
  }
  const bank =
    sim.bankAccounts.find((b) => b.id === bankAccountId) ??
    sim.bankAccounts.find((b) => b.is_active && b.is_default) ??
    sim.bankAccounts[0];
  if (!bank) throw new Error('Rekening bank BPP belum tersedia.');

  const ts = nowIso();
  const batch: BookkeepingPostingBatch = {
    id: uid('bch'),
    batch_number: `BCH-RTU-${pay.payment_date.replaceAll('-', '')}`,
    fiscal_year_id: pay.fiscal_year_id,
    period_id: null,
    bidang: actor.bidang,
    source_type: 'TU_REFUND',
    source_id: pay.id,
    idempotency_key: idem,
    event_type: 'PENGEMBALIAN_SISA_TU',
    posting_date: pay.payment_date,
    description: `Pengembalian Sisa TU ${pay.payment_number}`,
    total_receipt: 0,
    total_expense: pay.net_amount,
    bookkeeping_status: 'SUDAH_DIBUKUKAN',
    reversed_batch_id: null,
    correction_reason: '',
    posted_by: actor.id,
    posted_at: ts,
    created_at: ts,
    updated_at: ts,
  };
  sim.batches.push(batch);
  const seqBku = sim.entries.filter((e) => e.book_type === 'BKU').length + 1;
  const seqBnk = sim.entries.filter((e) => e.book_type === 'BANK').length + 1;
  sim.entries.push(
    {
      id: uid('bke'),
      batch_id: batch.id,
      sequence_no: seqBku,
      entry_code: `BK-BKU-${String(seqBku).padStart(5, '0')}`,
      fiscal_year_id: pay.fiscal_year_id,
      period_id: null,
      bidang: actor.bidang,
      book_type: 'BKU',
      event_type: 'PENGEMBALIAN_SISA_TU',
      source_type: 'TU_REFUND',
      source_id: pay.id,
      source_number: pay.payment_number,
      entry_date: pay.payment_date,
      proof_number: pay.reference_number || pay.payment_number,
      description: `Setor Pengembalian Sisa TU (${pay.payment_number}) ke RKUD`,
      transaction_kind: 'Pengembalian Sisa TU',
      mechanism: 'TU',
      payment_method: pay.payment_method,
      funding_source_id: pay.funding_source_id,
      sub_activity_id: null,
      account_id: null,
      bank_account_id: bank.id,
      cash_account_id: null,
      tax_record_id: null,
      advance_id: null,
      receipt_amount: 0,
      expense_amount: pay.net_amount,
      running_balance: 0,
      is_ls_non_cash: false,
      is_cash_shift: false,
      bookkeeping_status: 'SUDAH_DIBUKUKAN',
      reversal_of_entry_id: null,
      correction_reason: '',
      posted_by: actor.id,
      posted_at: ts,
      created_at: ts,
    },
    {
      id: uid('bke'),
      batch_id: batch.id,
      sequence_no: seqBnk,
      entry_code: `BK-BNK-${String(seqBnk).padStart(5, '0')}`,
      fiscal_year_id: pay.fiscal_year_id,
      period_id: null,
      bidang: actor.bidang,
      book_type: 'BANK',
      event_type: 'PENGEMBALIAN_SISA_TU',
      source_type: 'TU_REFUND',
      source_id: pay.id,
      source_number: pay.payment_number,
      entry_date: pay.payment_date,
      proof_number: pay.reference_number || pay.payment_number,
      description: `Transfer Pengembalian Sisa TU (${pay.payment_number}) ke RKUD`,
      transaction_kind: 'Pengembalian Sisa TU',
      mechanism: 'TU',
      payment_method: pay.payment_method,
      funding_source_id: pay.funding_source_id,
      sub_activity_id: null,
      account_id: null,
      bank_account_id: bank.id,
      cash_account_id: null,
      tax_record_id: null,
      advance_id: null,
      receipt_amount: 0,
      expense_amount: pay.net_amount,
      running_balance: 0,
      is_ls_non_cash: false,
      is_cash_shift: false,
      bookkeeping_status: 'SUDAH_DIBUKUKAN',
      reversal_of_entry_id: null,
      correction_reason: '',
      posted_by: actor.id,
      posted_at: ts,
      created_at: ts,
    },
  );
  syncFromSimView(sim);
  return batch;
}

export function previewRecordCashShift(
  actor: Profile,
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
): CashTransfer {
  const sim = buildSimView();
  const transfer = simCashShift(sim, actor, params);
  syncFromSimView(sim);
  appendAudit(
    actor,
    'CASH_SHIFT',
    'cash_transfers',
    transfer.id,
    `Mencatat pergeseran uang ${transfer.transfer_number} (${params.direction})`,
    'Pembukuan BPP',
  );
  return transfer;
}

export function previewPostTaxCollection(
  actor: Profile,
  taxId: string,
): BookkeepingPostingBatch {
  const sim = buildSimView();
  const batch = simPostTaxCollection(sim, actor, taxId);
  syncFromSimView(sim);
  appendAudit(
    actor,
    'POST_TAX_COLLECTION',
    'bookkeeping_posting_batches',
    batch.id,
    `Membukukan pemungutan pajak (${batch.description})`,
    'Buku Pembantu Pajak',
  );
  return batch;
}

export function previewDepositTax(
  actor: Profile,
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
): TaxRecord {
  const sim = buildSimView();
  const updated = simDepositTax(sim, actor, params);
  syncFromSimView(sim);
  appendAudit(
    actor,
    'DEPOSIT_TAX',
    'tax_records',
    updated.id,
    `Menyetor pajak ${updated.tax_type} dengan NTPN ${updated.ntpn}`,
    'Buku Pembantu Pajak',
  );
  return updated;
}

export function previewGiveAdvance(
  actor: Profile,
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
): AdvanceRecord {
  const pptk = state.profiles.find((p) => p.id === params.pptkId);
  const sim = buildSimView();
  const adv = simGiveAdvance(sim, actor, {
    ...params,
    pptkName: pptk?.full_name ?? 'PPTK',
  });
  syncFromSimView(sim);
  appendAudit(
    actor,
    'GIVE_ADVANCE',
    'advance_records',
    adv.id,
    `Memberikan & membukukan panjar ${adv.advance_number} kepada ${pptk?.full_name ?? 'PPTK'}`,
    'Buku Pembantu Panjar',
  );
  return adv;
}

export function previewSubmitAdvanceAccountability(
  actor: Profile,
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
): AdvanceAccountability {
  const adv = state.advanceRecords.find((a) => a.id === payload.advanceId);
  if (!adv) throw new Error('Data panjar tidak ditemukan.');
  if (actor.role !== 'BPP' && adv.pptk_id !== actor.id) {
    throw new Error('Akses ditolak: PPTK hanya dapat mengajukan pertanggungjawaban panjar miliknya.');
  }
  if (actor.role !== 'BPP' && payload.entryKind !== 'PERTANGGUNGJAWABAN') {
    throw new Error('Hanya BPP yang dapat mencatat pengembalian sisa atau tambahan pembayaran.');
  }
  const ts = nowIso();
  const created: AdvanceAccountability = {
    id: uid('adv-acct'),
    advance_id: payload.advanceId,
    entry_kind: payload.entryKind,
    record_date: payload.recordDate,
    proof_number: payload.proofNumber.trim(),
    sub_activity_id: payload.subActivityId,
    account_id: payload.accountId,
    payment_method: payload.paymentMethod,
    bank_account_id: payload.bankAccountId,
    cash_account_id: payload.cashAccountId,
    amount: Number(payload.amount),
    description: payload.description.trim(),
    document_id: null,
    verification_status: 'MENUNGGU',
    verifier_note: '',
    verified_by: null,
    verified_at: null,
    bookkeeping_posted: false,
    submitted_by: actor.id,
    created_at: ts,
    updated_at: ts,
  };
  state.advanceAccountabilities = [created, ...state.advanceAccountabilities];
  appendAudit(
    actor,
    'SUBMIT_ADVANCE_ACCT',
    'advance_accountabilities',
    created.id,
    `Mengajukan ${payload.entryKind} panjar ${adv.advance_number}`,
    'Buku Pembantu Panjar',
  );
  return created;
}

export function previewVerifyAdvanceSettlement(
  actor: Profile,
  acctId: string,
  nextStatus: 'DISETUJUI' | 'DITOLAK',
  note = '',
): AdvanceAccountability {
  const sim = buildSimView();
  const updated = simVerifyAdvanceSettlement(sim, actor, acctId, nextStatus, note);
  syncFromSimView(sim);
  appendAudit(
    actor,
    `VERIFY_ADVANCE_${nextStatus}`,
    'advance_accountabilities',
    acctId,
    `${nextStatus === 'DISETUJUI' ? 'Menyetujui & membukukan' : 'Menolak'} penyelesaian panjar`,
    'Buku Pembantu Panjar',
  );
  return updated;
}

export function previewReverseBatch(
  actor: Profile,
  batchId: string,
  reason: string,
): BookkeepingPostingBatch {
  const sim = buildSimView();
  const rev = simReverseBatch(sim, actor, batchId, reason);
  syncFromSimView(sim);
  appendAudit(
    actor,
    'REVERSE_BATCH',
    'bookkeeping_posting_batches',
    batchId,
    `Koreksi pembalikan batch (${reason})`,
    'Koreksi Pembukuan',
  );
  return rev;
}

export function previewClosePeriod(
  actor: Profile,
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
): BookkeepingPeriod {
  const sim = buildSimView();
  const period = simClosePeriod(sim, actor, params);
  syncFromSimView(sim);
  appendAudit(
    actor,
    params.lockNow ? 'CLOSE_AND_LOCK_PERIOD' : 'SAVE_CLOSING_DRAFT',
    'bookkeeping_periods',
    period.id,
    `${params.lockNow ? 'Menutup & mengunci' : 'Menyimpan draft'} periode ${period.period_label}`,
    'Penutupan Buku',
  );
  return period;
}

export function previewReopenPeriod(
  actor: Profile,
  periodId: string,
  reason: string,
): BookkeepingPeriod {
  const sim = buildSimView();
  const period = simReopenPeriod(sim, actor, periodId, reason);
  syncFromSimView(sim);
  appendAudit(
    actor,
    'REOPEN_PERIOD',
    'bookkeeping_periods',
    period.id,
    `Membuka kembali periode ${period.period_label} (${reason})`,
    'Penutupan Buku',
  );
  return period;
}

export function previewSaveCashExamination(
  actor: Profile,
  payload: Omit<CashExamination, 'id' | 'bidang' | 'created_by' | 'created_at' | 'updated_at'>,
): CashExamination {
  assertBpp(actor);
  const ts = nowIso();
  const existingIdx = state.cashExaminations.findIndex(
    (ce) => ce.period_id === payload.period_id && ce.examination_date === payload.examination_date,
  );
  const item: CashExamination = {
    ...payload,
    id: existingIdx >= 0 ? state.cashExaminations[existingIdx].id : uid('bap'),
    bidang: actor.bidang,
    created_by: actor.id,
    created_at: existingIdx >= 0 ? state.cashExaminations[existingIdx].created_at : ts,
    updated_at: ts,
  };
  if (existingIdx >= 0) {
    state.cashExaminations = state.cashExaminations.map((c, idx) =>
      idx === existingIdx ? item : c,
    );
  } else {
    state.cashExaminations = [item, ...state.cashExaminations];
  }
  appendAudit(
    actor,
    'SAVE_CASH_EXAMINATION',
    'cash_examinations',
    item.id,
    `Menyimpan Berita Acara Pemeriksaan Kas ${item.document_number}`,
    'Penutupan Buku',
  );
  return item;
}

// ============================================================================
// AKUN LOGIN & PASSWORD LOKAL (SAAT MODE LOKAL / TANPA SUPABASE)
// ============================================================================

export interface LocalAuthAccount {
  id: string;
  username: string;
  email: string;
  password: string;
  full_name: string;
  nip: string;
  role: UserRole;
  bidang: string;
  is_active: boolean;
}

const LOCAL_AUTH_STORAGE_KEY = 'smart_benda_local_auth_v1';

const DEFAULT_LOCAL_AUTH_ACCOUNTS: LocalAuthAccount[] = [
  {
    id: PREVIEW_TANTI_ID,
    username: 'tanti',
    email: 'anti@dinkes.id',
    password: '123456',
    full_name: 'Tanti Oktriana',
    nip: '',
    role: 'BPP',
    bidang: BIDANG_SDK,
    is_active: true,
  },
  {
    id: PREVIEW_BPP_SDK_ID,
    username: 'bpp.sdk',
    email: 'bpp.sdk@dinkes.go.id',
    password: '123456',
    full_name: 'Efi Siti Kalfiah, SKM',
    nip: '19860331 201001 2 010',
    role: 'BPP',
    bidang: BIDANG_SDK,
    is_active: true,
  },
  {
    id: PREVIEW_PPTK_SDK_ID,
    username: 'pptk.sdk',
    email: 'pptk.sdk@dinkes.go.id',
    password: '123456',
    full_name: 'Ida Rosidah, SKM, M.H.Kes',
    nip: '198508172 201001 2 008',
    role: 'PPTK',
    bidang: BIDANG_SDK,
    is_active: true,
  },
  {
    id: PREVIEW_BPP_ID,
    username: 'bpp.yankes',
    email: 'bpp.yankes@dinkes.go.id',
    password: '123456',
    full_name: 'Siti Rahmawati, S.E.',
    nip: '198405122010012014',
    role: 'BPP',
    bidang: DEFAULT_BIDANG,
    is_active: true,
  },
  {
    id: PREVIEW_PPTK_ID,
    username: 'pptk.yankes',
    email: 'pptk.yankes@dinkes.go.id',
    password: '123456',
    full_name: 'dr. Hendra Wijaya, M.Kes',
    nip: '198109232009031005',
    role: 'PPTK',
    bidang: DEFAULT_BIDANG,
    is_active: true,
  },
];

function readLocalAuthAccounts(): LocalAuthAccount[] {
  if (typeof window === 'undefined') return DEFAULT_LOCAL_AUTH_ACCOUNTS;
  try {
    const raw = window.localStorage.getItem(LOCAL_AUTH_STORAGE_KEY);
    if (!raw) {
      window.localStorage.setItem(
        LOCAL_AUTH_STORAGE_KEY,
        JSON.stringify(DEFAULT_LOCAL_AUTH_ACCOUNTS),
      );
      return DEFAULT_LOCAL_AUTH_ACCOUNTS;
    }
    const parsed = JSON.parse(raw) as LocalAuthAccount[];
    if (!Array.isArray(parsed) || parsed.length === 0) {
      return DEFAULT_LOCAL_AUTH_ACCOUNTS;
    }
    // Pastikan akun bawaan terbaru (seperti tanti) otomatis tersedia & username sinkron
    let changed = false;
    const synced = parsed.map((a) => {
      if (a.id === PREVIEW_TANTI_ID && a.username !== 'tanti') {
        changed = true;
        return { ...a, username: 'tanti' };
      }
      return a;
    });
    const existingEmails = new Set(synced.map((a) => a.email.toLowerCase()));
    const missingDefaults = DEFAULT_LOCAL_AUTH_ACCOUNTS.filter(
      (d) => !existingEmails.has(d.email.toLowerCase()),
    );
    if (missingDefaults.length > 0 || changed) {
      const merged = [...missingDefaults, ...synced];
      window.localStorage.setItem(LOCAL_AUTH_STORAGE_KEY, JSON.stringify(merged));
      return merged;
    }
    return synced;
  } catch {
    return DEFAULT_LOCAL_AUTH_ACCOUNTS;
  }
}

function writeLocalAuthAccounts(accounts: LocalAuthAccount[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LOCAL_AUTH_STORAGE_KEY, JSON.stringify(accounts));
  } catch {
    // Abaikan error penyimpanan
  }
}

export function getLocalAuthAccounts(): LocalAuthAccount[] {
  return readLocalAuthAccounts().filter((a) => a.is_active);
}

function getLocalAuthAccountsAsProfiles(): Profile[] {
  const ts = nowIso();
  return readLocalAuthAccounts().map((a) => ({
    id: a.id,
    email: a.email,
    full_name: a.full_name,
    nip: a.nip,
    role: a.role,
    bidang: a.bidang,
    is_active: a.is_active,
    created_at: ts,
    updated_at: ts,
  }));
}

export function resolveLocalEmailByIdentifier(identifier: string): string {
  const cleanId = identifier.trim().toLowerCase();
  if (!cleanId) return '';
  const found = readLocalAuthAccounts().find(
    (a) => a.username.toLowerCase() === cleanId || a.email.toLowerCase() === cleanId,
  );
  if (found) return found.email;
  return cleanId.includes('@') ? cleanId : `${cleanId}@dinkes.id`;
}

export function authenticateLocalAccount(identifier: string, password: string): Profile {
  const cleanId = identifier.trim().toLowerCase();
  const cleanPass = password;
  const accounts = readLocalAuthAccounts();
  const found = accounts.find(
    (a) => a.username.toLowerCase() === cleanId || a.email.toLowerCase() === cleanId,
  );
  if (!found || found.password !== cleanPass) {
    throw new Error('Username atau Kata Sandi salah. Periksa kembali akun Anda.');
  }
  if (!found.is_active) {
    throw new Error('Akun ini sedang dinonaktifkan oleh BPP.');
  }

  const ts = nowIso();
  const freshProfile: Profile = {
    id: found.id,
    email: found.email,
    full_name: found.full_name,
    nip: found.nip,
    role: found.role,
    bidang: found.bidang,
    is_active: found.is_active,
    created_at: ts,
    updated_at: ts,
  };
  state.profiles = getLocalAuthAccountsAsProfiles();
  return freshProfile;
}

export function registerLocalAccount(params: {
  email: string;
  password: string;
  fullName: string;
  nip: string;
  bidang: string;
}): Profile {
  const rawInput = params.email.trim().toLowerCase();
  const cleanUsername = rawInput.includes('@') ? rawInput.split('@')[0] || rawInput : rawInput;
  const cleanEmail = rawInput.includes('@') ? rawInput : `${cleanUsername}@dinkes.id`;
  const accounts = readLocalAuthAccounts();
  if (
    accounts.some(
      (a) => a.username.toLowerCase() === cleanUsername || a.email.toLowerCase() === cleanEmail,
    )
  ) {
    throw new Error(`Username "${cleanUsername}" sudah terdaftar.`);
  }
  const username = cleanUsername;
  const newId = uid('local-user');
  const nextAccount: LocalAuthAccount = {
    id: newId,
    username,
    email: cleanEmail,
    password: params.password,
    full_name: params.fullName.trim(),
    nip: params.nip.trim(),
    role: 'PPTK',
    bidang: params.bidang.trim() || BIDANG_SDK,
    is_active: true,
  };
  writeLocalAuthAccounts([...accounts, nextAccount]);

  const ts = nowIso();
  const createdProfile: Profile = {
    id: newId,
    email: cleanEmail,
    full_name: nextAccount.full_name,
    nip: nextAccount.nip,
    role: 'PPTK',
    bidang: nextAccount.bidang,
    is_active: true,
    created_at: ts,
    updated_at: ts,
  };
  state.profiles = [...state.profiles, createdProfile];
  return createdProfile;
}
