export type UserRole = 'BPP' | 'PPTK';

export type FundingCategory = 'APBD Murni' | 'Transfer Pusat' | 'BLUD' | 'Lainnya';

export type ExpenseAccountCategory =
  | 'Belanja Pegawai'
  | 'Belanja Barang dan Jasa'
  | 'Belanja Modal'
  | 'Perjalanan Dinas'
  | 'Lainnya';

export type ExpenseType = string;

export type PaymentMechanism = 'UP/GU' | 'TU' | 'LS';
export type FundReceiptMechanism = 'UP' | 'GU' | 'TU';
export type PaymentMethod = 'Kas Tunai' | 'Transfer Bank' | 'LS BUD';

export type TransactionStatus =
  | 'DRAFT'
  | 'DIAJUKAN'
  | 'DIKEMBALIKAN'
  | 'TERVERIFIKASI'
  | 'DISETUJUI'
  | 'DIBAYAR'
  | 'DIPERTANGGUNGJAWABKAN'
  | 'DIBUKUKAN'
  | 'DIBATALKAN';

export type TransactionPaymentStatus = 'BELUM_DIBAYAR' | 'DIBAYAR' | 'BATAL';

export type TransactionSpjStatus =
  | 'BELUM_LENGKAP'
  | 'MENUNGGU_PEMERIKSAAN'
  | 'DALAM_PERBAIKAN'
  | 'LENGKAP_ADMINISTRASI'
  | 'DITUTUP';

export type DocumentCategory = string;

export type DocumentGroupName =
  | 'Dokumen Pengajuan'
  | 'Dokumen Pelaksanaan'
  | 'Dokumen Pembayaran'
  | 'Dokumen Pertanggungjawaban';

export type DocumentVerificationStatus =
  | 'MENUNGGU'
  | 'LENGKAP'
  | 'TIDAK_SESUAI'
  | 'PERLU_PERBAIKAN'
  | 'TERVERIFIKASI'
  | 'DIKEMBALIKAN';

export type TaxStatus = 'BELUM_DISETOR' | 'DISETOR';
export type TaxDppFormula = 'BRUTO' | 'DPP_PPN_11_12' | 'MANUAL';

export type AnggaranSubMenuId =
  | 'dashboard-anggaran'
  | 'import-dpa'
  | 'program-kegiatan'
  | 'subkegiatan'
  | 'rekening-belanja'
  | 'rincian-anggaran'
  | 'distribusi-pptk'
  | 'riwayat-perubahan';

export type PembukuanSubMenuId =
  | 'dashboard-pembukuan'
  | 'bku'
  | 'buku-bank'
  | 'buku-kas-tunai'
  | 'buku-pajak'
  | 'buku-panjar'
  | 'buku-sub-rincian'
  | 'penutupan-buku'
  | 'rekonsiliasi'
  | 'laporan-pembukuan'
  | 'riwayat-koreksi';

export type NavMenuId =
  | 'dashboard'
  | 'database-master'
  | 'lra'
  | 'bku'
  | 'kuitansi'
  | 'anggaran'
  | 'pengelolaan-dana'
  | 'pengajuan-belanja'
  | 'verifikasi-pengajuan'
  | 'transaksi-belanja'
  | 'pembayaran'
  | 'kegiatan-pptk'
  | 'dokumentasi-spj'
  | 'verifikasi-spj'
  | 'monitoring-transaksi'
  | 'riwayat-transaksi'
  | 'perpajakan'
  | 'pembukuan'
  | 'pertanggungjawaban'
  | 'laporan'
  | 'agenda-kerja'
  | 'pengaturan';

export interface Profile {
  id: string;
  email: string;
  full_name: string;
  nip: string;
  role: UserRole;
  bidang: string;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface UserAssignment {
  id: string;
  user_id: string;
  sub_activity_id: string;
  fiscal_year_id: string;
  notes: string;
  is_active: boolean;
  assigned_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface FiscalYear {
  id: string;
  year: number;
  description: string;
  is_active: boolean;
  is_locked: boolean;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface FundingSource {
  id: string;
  code: string;
  name: string;
  category: FundingCategory;
  description: string;
  is_active: boolean;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface ProgramItem {
  id: string;
  fiscal_year_id: string;
  code: string;
  name: string;
  bidang: string;
  created_by: string | null;
  created_at: string;
  updated_at: string;
  fiscal_year?: FiscalYear;
}

export interface ActivityItem {
  id: string;
  program_id: string;
  code: string;
  name: string;
  created_by: string | null;
  created_at: string;
  updated_at: string;
  program?: ProgramItem;
}

export interface SubActivityItem {
  id: string;
  activity_id: string;
  funding_source_id: string;
  pptk_id: string | null;
  code: string;
  name: string;
  pagu_anggaran: number;
  is_active: boolean;
  created_by: string | null;
  created_at: string;
  updated_at: string;
  activity?: ActivityItem;
  funding_source?: FundingSource;
  pptk?: Profile | null;
}

export interface BudgetAccount {
  id: string;
  code: string;
  name: string;
  expense_category: ExpenseAccountCategory;
  description: string;
  is_active: boolean;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface BudgetDetail {
  id: string;
  fiscal_year_id: string;
  sub_activity_id: string;
  account_id: string;
  funding_source_id: string;
  description: string;
  volume: number;
  unit: string;
  unit_price: number;
  total_amount: number;
  is_active: boolean;
  revision_version?: number;
  last_batch_id?: string | null;
  dedup_key?: string;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export type DpaImportMode = 'INSERT_ONLY' | 'REVISION_UPSERT';
export type DpaImportBatchStatus = 'STAGING' | 'DISETUJUI' | 'DITOLAK' | 'SEBAGIAN_GAGAL';
export type DpaRowValidationStatus = 'VALID' | 'DUPLIKAT' | 'ERROR';

export type DpaMappingField =
  | 'fiscalYear'
  | 'fundingSourceCode'
  | 'fundingSourceName'
  | 'programCode'
  | 'programName'
  | 'activityCode'
  | 'activityName'
  | 'subActivityCode'
  | 'subActivityName'
  | 'accountCode'
  | 'accountName'
  | 'itemDescription'
  | 'volume'
  | 'unit'
  | 'unitPrice'
  | 'paguAmount';

export type DpaColumnMapping = Record<DpaMappingField, string>;

export interface DpaImportBatch {
  id: string;
  fiscal_year_id: string;
  file_name: string;
  file_size: number;
  sheet_name: string;
  uploaded_by: string;
  uploaded_by_name: string;
  uploaded_at: string;
  total_rows: number;
  valid_rows: number;
  invalid_rows: number;
  duplicate_rows: number;
  total_pagu: number;
  import_mode: DpaImportMode;
  status: DpaImportBatchStatus;
  error_notes: string;
  column_mapping: Partial<DpaColumnMapping>;
  approved_by: string | null;
  approved_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface DpaImportRow {
  id: string;
  batch_id: string;
  row_number: number;
  fiscal_year_value: number | null;
  funding_source_code: string;
  funding_source_name: string;
  program_code: string;
  program_name: string;
  activity_code: string;
  activity_name: string;
  sub_activity_code: string;
  sub_activity_name: string;
  account_code: string;
  account_name: string;
  item_description: string;
  volume: number;
  unit: string;
  unit_price: number;
  pagu_amount: number;
  dedup_key: string;
  validation_status: DpaRowValidationStatus;
  validation_errors: string[];
  raw_data: Record<string, unknown>;
  applied_detail_id: string | null;
  created_at: string;
}

export type BudgetRevisionType =
  | 'IMPORT_AWAL'
  | 'PERGESERAN_PAGU'
  | 'PENAMBAHAN'
  | 'PERUBAHAN_DPA'
  | 'KOREKSI_MANUAL';

export interface BudgetRevision {
  id: string;
  fiscal_year_id: string;
  batch_id: string | null;
  budget_detail_id: string | null;
  sub_activity_id: string | null;
  account_id: string | null;
  funding_source_id: string | null;
  revision_number: number;
  change_type: BudgetRevisionType;
  previous_pagu: number;
  new_pagu: number;
  delta_pagu: number;
  reason: string;
  before_snapshot: Record<string, unknown> | null;
  after_snapshot: Record<string, unknown> | null;
  changed_by: string | null;
  changed_by_name: string;
  created_at: string;
}

export interface PptkBudgetAllocation {
  id: string;
  fiscal_year_id: string;
  sub_activity_id: string;
  pptk_id: string;
  allocated_amount: number;
  notes: string;
  is_active: boolean;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface FundReceipt {
  id: string;
  fiscal_year_id: string;
  funding_source_id: string;
  mechanism: FundReceiptMechanism;
  receipt_date: string;
  sp2d_number: string;
  bank_account: string;
  bank_account_id?: string | null;
  amount: number;
  description: string;
  status: 'TERCATAT' | 'BATAL';
  bookkeeping_status?: BookkeepingStatus;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface TransactionRecord {
  id: string;
  tx_number: string;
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
  net_amount: number;
  payment_method: PaymentMethod;
  status: TransactionStatus;
  payment_status?: TransactionPaymentStatus;
  paid_at?: string | null;
  paid_by?: string | null;
  fund_receipt_id?: string | null;
  spj_status?: TransactionSpjStatus;
  spj_verified_by?: string | null;
  spj_verified_at?: string | null;
  spj_note?: string;
  notes?: string;
  is_locked_for_bookkeeping?: boolean;
  bookkeeping_status?: BookkeepingStatus;
  bookkeeping_posted_at?: string | null;
  bookkeeping_posted_by?: string | null;
  verifier_note: string;
  verified_by: string | null;
  verified_at: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface DocumentVersionEntry {
  version: number;
  file_name: string;
  storage_path: string;
  uploaded_at: string;
  note?: string;
}

export interface SpjDocument {
  id: string;
  transaction_id: string | null;
  proposal_id?: string | null;
  advance_id?: string | null;
  sub_activity_id: string;
  uploaded_by: string;
  document_type_id?: string | null;
  document_group?: string;
  category: DocumentCategory;
  file_name: string;
  storage_path: string;
  mime_type: string;
  file_size: number;
  version_number?: number;
  previous_versions?: DocumentVersionEntry[];
  verification_status: DocumentVerificationStatus;
  verifier_note: string;
  verified_by: string | null;
  verified_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface TaxRecord {
  id: string;
  transaction_id: string;
  fiscal_year_id?: string | null;
  tax_rate_id?: string | null;
  tax_type: string;
  tax_base: number;
  tax_rate: number;
  tax_amount: number;
  withholding_number: string;
  billing_code?: string;
  collected_at: string | null;
  due_date?: string | null;
  deposited_at: string | null;
  ntpn: string;
  deposit_method?: 'Transfer Bank' | 'Kas Tunai' | string;
  bank_account_id?: string | null;
  cash_account_id?: string | null;
  deposit_document_id?: string | null;
  collection_bookkeeping_status?: BookkeepingStatus;
  deposit_bookkeeping_status?: BookkeepingStatus;
  notes?: string;
  deposited_by?: string | null;
  status: TaxStatus;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface ExpenseCategoryItem {
  id: string;
  name: string;
  description: string;
  is_active: boolean;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface TaxRateItem {
  id: string;
  code: string;
  name: string;
  tax_type: string;
  rate_percent: number;
  dpp_formula: TaxDppFormula;
  default_expense_category: string;
  description: string;
  is_active: boolean;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface DocumentTypeItem {
  id: string;
  code: string;
  name: string;
  document_group: DocumentGroupName;
  description: string;
  is_active: boolean;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface SpjChecklistItem {
  id: string;
  expense_category: string;
  mechanism: 'ALL' | PaymentMechanism;
  document_type_id: string;
  is_required: boolean;
  is_active: boolean;
  notes: string;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export type ExpenseProposalStatus =
  | 'DRAFT'
  | 'DIAJUKAN'
  | 'DALAM_PEMERIKSAAN'
  | 'DIKEMBALIKAN'
  | 'DISETUJUI'
  | 'DITOLAK'
  | 'DIBATALKAN';

export interface ProposalVerificationChecklist {
  dpa_match: boolean;
  account_match: boolean;
  budget_available: boolean;
  funding_source_match: boolean;
  mechanism_match: boolean;
  documents_complete: boolean;
  value_reasonable: boolean;
}

export interface ExpenseProposal {
  id: string;
  proposal_number: string;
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
  total_amount: number;
  status: ExpenseProposalStatus;
  verification_checklist: ProposalVerificationChecklist;
  verifier_note: string;
  verified_by: string | null;
  verified_at: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface ExpenseProposalItem {
  id: string;
  proposal_id: string;
  line_no: number;
  item_name: string;
  volume: number;
  unit: string;
  unit_price: number;
  subtotal: number;
  notes: string;
  created_at: string;
  updated_at: string;
}

export interface ExpenseProposalLog {
  id: string;
  proposal_id: string;
  actor_id: string | null;
  actor_name: string;
  actor_role: string;
  from_status: string;
  to_status: string;
  checklist_snapshot: ProposalVerificationChecklist | null;
  note: string;
  created_at: string;
}

export interface TransactionPayment {
  id: string;
  payment_number: string;
  transaction_id: string | null;
  fund_receipt_id: string | null;
  fiscal_year_id: string;
  funding_source_id: string;
  mechanism: PaymentMechanism;
  payment_type: 'PEMBAYARAN_BELANJA' | 'PENGEMBALIAN_SISA_TU';
  payment_date: string;
  payment_method: PaymentMethod;
  recipient_name: string;
  recipient_identity: string;
  bank_account_target: string;
  reference_number: string;
  gross_amount: number;
  tax_amount: number;
  net_amount: number;
  tu_purpose: string;
  notes: string;
  status: 'TERCATAT' | 'BATAL';
  paid_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface AuditLog {
  id: string;
  actor_id: string | null;
  actor_email: string;
  actor_role: string;
  module?: string;
  action: string;
  entity_type: string;
  entity_id: string | null;
  summary: string;
  before_data?: Record<string, unknown> | null;
  after_data?: Record<string, unknown> | null;
  created_at: string;
}

// ============================================================================
// FASE 5: PEMBUKUAN BPP (PERMENDAGRI 77/2020)
// ============================================================================

export type BookkeepingStatus =
  | 'BELUM_DIBUKUKAN'
  | 'SIAP_DIBUKUKAN'
  | 'SUDAH_DIBUKUKAN'
  | 'DIKOREKSI'
  | 'DIBATALKAN';

export type BookType =
  | 'BKU'
  | 'BANK'
  | 'KAS_TUNAI'
  | 'PAJAK'
  | 'PANJAR'
  | 'SUB_RINCIAN_OBJEK';

export type BookkeepingPeriodStatus =
  | 'TERBUKA'
  | 'DRAFT_PENUTUPAN'
  | 'DITUTUP'
  | 'DIBUKA_KEMBALI';

export type AdvanceStatus =
  | 'BELUM_DIPERTANGGUNGJAWABKAN'
  | 'DALAM_PROSES'
  | 'SEBAGIAN_DIPERTANGGUNGJAWABKAN'
  | 'SUDAH_DIPERTANGGUNGJAWABKAN'
  | 'ADA_SISA_DIKEMBALIKAN'
  | 'BATAL';

export interface BankAccount {
  id: string;
  fiscal_year_id: string | null;
  funding_source_id: string | null;
  bidang: string;
  account_code: string;
  bank_name: string;
  account_number: string;
  account_holder: string;
  opening_balance: number;
  is_default: boolean;
  is_active: boolean;
  notes: string;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface CashAccount {
  id: string;
  fiscal_year_id: string | null;
  bidang: string;
  code: string;
  name: string;
  custodian_id: string | null;
  opening_balance: number;
  is_default: boolean;
  is_active: boolean;
  notes: string;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface BookkeepingPeriod {
  id: string;
  fiscal_year_id: string;
  bidang: string;
  period_year: number;
  period_month: number;
  period_code: string;
  period_label: string;
  opening_bku_balance: number;
  opening_bank_balance: number;
  opening_cash_balance: number;
  opening_tax_balance: number;
  opening_advance_balance: number;
  total_receipts: number;
  total_expenses: number;
  closing_bku_balance: number;
  closing_bank_balance: number;
  closing_cash_balance: number;
  closing_tax_balance: number;
  closing_advance_balance: number;
  bank_statement_balance: number;
  physical_cash_count: number;
  reconciliation_notes: string;
  discrepancy_notes: string;
  status: BookkeepingPeriodStatus;
  closed_by: string | null;
  closed_at: string | null;
  reopened_by: string | null;
  reopened_at: string | null;
  reopen_reason: string;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface CashExamination {
  id: string;
  period_id: string;
  fiscal_year_id: string;
  bidang: string;
  examination_date: string;
  document_number: string;
  system_cash_balance: number;
  physical_cash_total: number;
  system_bank_balance: number;
  bank_statement_balance: number;
  cash_difference: number;
  bank_difference: number;
  denomination_breakdown: Record<string, number>;
  discrepancy_explanation: string;
  bpp_name: string;
  bpp_nip: string;
  supervisor_name: string;
  supervisor_nip: string;
  notes: string;
  status: 'DRAFT' | 'FINAL';
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface CashTransfer {
  id: string;
  transfer_number: string;
  fiscal_year_id: string;
  bidang: string;
  transfer_date: string;
  direction: 'BANK_TO_CASH' | 'CASH_TO_BANK';
  bank_account_id: string;
  cash_account_id: string;
  funding_source_id: string | null;
  amount: number;
  proof_number: string;
  description: string;
  status: 'TERCATAT' | 'BATAL';
  bookkeeping_status: BookkeepingStatus;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface AdvanceRecord {
  id: string;
  advance_number: string;
  fiscal_year_id: string;
  funding_source_id: string;
  sub_activity_id: string;
  account_id: string | null;
  pptk_id: string;
  bidang: string;
  given_date: string;
  proof_number: string;
  purpose: string;
  payment_method: 'Kas Tunai' | 'Transfer Bank';
  bank_account_id: string | null;
  cash_account_id: string | null;
  fund_receipt_id: string | null;
  given_amount: number;
  accounted_amount: number;
  returned_amount: number;
  topup_amount: number;
  status: AdvanceStatus;
  bookkeeping_status: BookkeepingStatus;
  notes: string;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface AdvanceAccountability {
  id: string;
  advance_id: string;
  entry_kind: 'PERTANGGUNGJAWABAN' | 'PENGEMBALIAN_SISA' | 'TAMBAHAN_PEMBAYARAN';
  record_date: string;
  proof_number: string;
  sub_activity_id: string;
  account_id: string | null;
  payment_method: 'Kas Tunai' | 'Transfer Bank' | null;
  bank_account_id: string | null;
  cash_account_id: string | null;
  amount: number;
  description: string;
  document_id: string | null;
  verification_status: 'MENUNGGU' | 'DISETUJUI' | 'DITOLAK';
  verifier_note: string;
  verified_by: string | null;
  verified_at: string | null;
  bookkeeping_posted: boolean;
  submitted_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface BookkeepingPostingBatch {
  id: string;
  batch_number: string;
  fiscal_year_id: string;
  period_id: string | null;
  bidang: string;
  source_type:
    | 'FUND_RECEIPT'
    | 'TRANSACTION'
    | 'TU_REFUND'
    | 'CASH_SHIFT'
    | 'TAX_COLLECTION'
    | 'TAX_DEPOSIT'
    | 'ADVANCE_GIVEN'
    | 'ADVANCE_ACCOUNTABILITY'
    | 'ADVANCE_REFUND'
    | 'ADVANCE_TOPUP'
    | 'CORRECTION_REVERSAL';
  source_id: string | null;
  idempotency_key: string;
  event_type: string;
  posting_date: string;
  description: string;
  total_receipt: number;
  total_expense: number;
  bookkeeping_status: 'SUDAH_DIBUKUKAN' | 'DIKOREKSI' | 'DIBATALKAN';
  reversed_batch_id: string | null;
  correction_reason: string;
  posted_by: string | null;
  posted_at: string;
  created_at: string;
  updated_at: string;
}

export interface BookkeepingEntry {
  id: string;
  batch_id: string;
  sequence_no: number;
  entry_code: string;
  fiscal_year_id: string;
  period_id: string | null;
  bidang: string;
  book_type: BookType;
  event_type: string;
  source_type: string;
  source_id: string | null;
  source_number: string;
  entry_date: string;
  proof_number: string;
  description: string;
  transaction_kind: string;
  mechanism: 'UP' | 'GU' | 'UP/GU' | 'TU' | 'LS' | 'NON_MEKANISME';
  payment_method: string;
  funding_source_id: string | null;
  sub_activity_id: string | null;
  account_id: string | null;
  bank_account_id: string | null;
  cash_account_id: string | null;
  tax_record_id: string | null;
  advance_id: string | null;
  receipt_amount: number;
  expense_amount: number;
  running_balance: number;
  is_ls_non_cash: boolean;
  is_cash_shift: boolean;
  bookkeeping_status: 'SUDAH_DIBUKUKAN' | 'DIKOREKSI' | 'DIBATALKAN';
  reversal_of_entry_id: string | null;
  correction_reason: string;
  posted_by: string | null;
  posted_at: string;
  created_at: string;
}
