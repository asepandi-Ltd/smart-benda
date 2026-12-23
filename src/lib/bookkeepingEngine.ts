import type {
  AdvanceAccountability,
  AdvanceRecord,
  BankAccount,
  BookType,
  BookkeepingEntry,
  BookkeepingPeriod,
  BookkeepingPostingBatch,
  CashAccount,
  CashTransfer,
  FundReceipt,
  Profile,
  SubActivityItem,
  TaxRecord,
  TransactionPayment,
  TransactionRecord,
} from '../types/smartbpp.ts';

export const INDONESIAN_MONTHS = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
];

export function formatPeriodLabel(year: number, month: number): string {
  const name = INDONESIAN_MONTHS[month - 1] ?? `Bulan ${month}`;
  return `${name} ${year}`;
}

export function formatPeriodCode(year: number, month: number): string {
  return `${year}-${String(month).padStart(2, '0')}`;
}

export function getMonthDateBounds(year: number, month: number): { startDate: string; endDate: string } {
  const mm = String(month).padStart(2, '0');
  const lastDay = new Date(year, month, 0).getDate();
  return {
    startDate: `${year}-${mm}-01`,
    endDate: `${year}-${mm}-${String(lastDay).padStart(2, '0')}`,
  };
}

export function sortEntriesChronologically(entries: BookkeepingEntry[]): BookkeepingEntry[] {
  return [...entries].sort((a, b) => {
    const byDate = a.entry_date.localeCompare(b.entry_date);
    if (byDate !== 0) return byDate;
    if (a.sequence_no !== b.sequence_no) return a.sequence_no - b.sequence_no;
    return a.created_at.localeCompare(b.created_at);
  });
}

export interface ComputedLedgerRow {
  entry: BookkeepingEntry;
  runningBalance: number;
}

export interface LedgerComputationResult {
  openingBalance: number;
  rows: ComputedLedgerRow[];
  totalReceipt: number;
  totalExpense: number;
  closingBalance: number;
}

/**
 * Menghitung saldo awal periode, mutasi berjalan kronologis, total penerimaan/pengeluaran, dan saldo akhir
 * secara konsisten tanpa mengubah baris transaksi pembukuan yang sudah tersimpan saat filter diubah.
 */
export function computeLedgerWithFilters(params: {
  allEntries: BookkeepingEntry[];
  bookType: BookType;
  fiscalYearId?: string;
  month?: number | 'all';
  year?: number;
  dateFrom?: string;
  dateTo?: string;
  fundingSourceId?: string;
  txKind?: string;
  bankAccountId?: string;
  cashAccountId?: string;
  subActivityId?: string;
  accountId?: string;
  search?: string;
  accountOpeningBalance?: number;
}): LedgerComputationResult {
  const {
    allEntries,
    bookType,
    fiscalYearId,
    month = 'all',
    year,
    dateFrom = '',
    dateTo = '',
    fundingSourceId = 'all',
    txKind = 'all',
    bankAccountId = 'all',
    cashAccountId = 'all',
    subActivityId = 'all',
    accountId = 'all',
    search = '',
    accountOpeningBalance = 0,
  } = params;

  const baseEntries = sortEntriesChronologically(
    allEntries.filter((e) => {
      if (e.book_type !== bookType) return false;
      if (fiscalYearId && fiscalYearId !== 'all' && e.fiscal_year_id !== fiscalYearId) return false;
      if (bankAccountId !== 'all' && e.bank_account_id !== bankAccountId) return false;
      if (cashAccountId !== 'all' && e.cash_account_id !== cashAccountId) return false;
      return true;
    }),
  );

  let effectiveStartDate = dateFrom;
  let effectiveEndDate = dateTo;
  if (month !== 'all' && year) {
    const bounds = getMonthDateBounds(year, month);
    if (!effectiveStartDate || bounds.startDate > effectiveStartDate) {
      effectiveStartDate = bounds.startDate;
    }
    if (!effectiveEndDate || bounds.endDate < effectiveEndDate) {
      effectiveEndDate = bounds.endDate;
    }
  }

  let running = Number(accountOpeningBalance || 0);
  let openingBalance = running;
  let openingCaptured = !effectiveStartDate;

  const rows: ComputedLedgerRow[] = [];
  let totalReceipt = 0;
  let totalExpense = 0;
  const q = search.trim().toLowerCase();

  for (const entry of baseEntries) {
    if (effectiveStartDate && entry.entry_date < effectiveStartDate) {
      running = applyEntryDelta(bookType, running, entry);
      openingBalance = running;
      continue;
    }

    if (!openingCaptured) {
      openingBalance = running;
      openingCaptured = true;
    }

    if (effectiveEndDate && entry.entry_date > effectiveEndDate) {
      continue;
    }

    running = applyEntryDelta(bookType, running, entry);

    if (fundingSourceId !== 'all' && entry.funding_source_id !== fundingSourceId) continue;
    if (txKind !== 'all' && entry.event_type !== txKind && entry.transaction_kind !== txKind) {
      continue;
    }
    if (subActivityId !== 'all' && entry.sub_activity_id !== subActivityId) continue;
    if (accountId !== 'all' && entry.account_id !== accountId) continue;
    if (q) {
      const hay =
        `${entry.entry_code} ${entry.source_number} ${entry.proof_number} ${entry.description} ${entry.transaction_kind}`.toLowerCase();
      if (!hay.includes(q)) continue;
    }

    totalReceipt += Number(entry.receipt_amount || 0);
    totalExpense += Number(entry.expense_amount || 0);
    rows.push({ entry, runningBalance: running });
  }

  const closingBalance =
    rows.length > 0 ? rows[rows.length - 1].runningBalance : openingBalance;

  return {
    openingBalance,
    rows,
    totalReceipt,
    totalExpense,
    closingBalance,
  };
}

function applyEntryDelta(bookType: BookType, current: number, entry: BookkeepingEntry): number {
  const rec = Number(entry.receipt_amount || 0);
  const exp = Number(entry.expense_amount || 0);
  if (bookType === 'PANJAR' || bookType === 'SUB_RINCIAN_OBJEK') {
    return current + exp - rec;
  }
  return current + rec - exp;
}

export interface BookkeepingBalancesSummary {
  bkuBalance: number;
  bankBalance: number;
  cashBalance: number;
  taxBalance: number;
  advanceBalance: number;
  totalSroUpGuTu: number;
  totalSroLs: number;
  totalSroRealization: number;
  lsNonCashTurnover: number;
}

export function computeBookkeepingBalances(params: {
  entries: BookkeepingEntry[];
  bankAccounts: BankAccount[];
  cashAccounts: CashAccount[];
  fiscalYearId?: string;
  upToDate?: string;
}): BookkeepingBalancesSummary {
  const { entries, bankAccounts, cashAccounts, fiscalYearId, upToDate } = params;

  const bankOpening = bankAccounts
    .filter(
      (b) =>
        b.is_active &&
        (!fiscalYearId || fiscalYearId === 'all' || !b.fiscal_year_id || b.fiscal_year_id === fiscalYearId),
    )
    .reduce((s, b) => s + Number(b.opening_balance || 0), 0);

  const cashOpening = cashAccounts
    .filter(
      (c) =>
        c.is_active &&
        (!fiscalYearId || fiscalYearId === 'all' || !c.fiscal_year_id || c.fiscal_year_id === fiscalYearId),
    )
    .reduce((s, c) => s + Number(c.opening_balance || 0), 0);

  let bkuBalance = bankOpening + cashOpening;
  let bankBalance = bankOpening;
  let cashBalance = cashOpening;
  let taxBalance = 0;
  let advanceBalance = 0;
  let totalSroUpGuTu = 0;
  let totalSroLs = 0;
  let lsNonCashTurnover = 0;

  for (const e of entries) {
    if (fiscalYearId && fiscalYearId !== 'all' && e.fiscal_year_id !== fiscalYearId) continue;
    if (upToDate && e.entry_date > upToDate) continue;

    const rec = Number(e.receipt_amount || 0);
    const exp = Number(e.expense_amount || 0);

    switch (e.book_type) {
      case 'BKU':
        bkuBalance += rec - exp;
        if (e.is_ls_non_cash && exp > 0) {
          lsNonCashTurnover += exp;
        }
        break;
      case 'BANK':
        bankBalance += rec - exp;
        break;
      case 'KAS_TUNAI':
        cashBalance += rec - exp;
        break;
      case 'PAJAK':
        taxBalance += rec - exp;
        break;
      case 'PANJAR':
        advanceBalance += exp - rec;
        break;
      case 'SUB_RINCIAN_OBJEK':
        if (e.mechanism === 'LS' || e.is_ls_non_cash) {
          totalSroLs += exp - rec;
        } else {
          totalSroUpGuTu += exp - rec;
        }
        break;
    }
  }

  return {
    bkuBalance,
    bankBalance,
    cashBalance,
    taxBalance,
    advanceBalance,
    totalSroUpGuTu,
    totalSroLs,
    totalSroRealization: totalSroUpGuTu + totalSroLs,
    lsNonCashTurnover,
  };
}

export interface MonthlyClosingDiagnostics {
  unpostedReceipts: FundReceipt[];
  unpostedPaidTransactions: TransactionRecord[];
  unpostedTuRefunds: TransactionPayment[];
  unpostedTaxes: TaxRecord[];
  unverifiedAdvances: AdvanceAccountability[];
  incompleteSpjTransactions: TransactionRecord[];
  missingProofTransactions: TransactionRecord[];
  potentialDuplicateIds: string[];
  bkuVsActualCashGap: number;
  subActivityChecks: {
    subActivity: SubActivityItem;
    pagu: number;
    realizedSro: number;
    remaining: number;
  }[];
}

export function computeClosingDiagnostics(params: {
  fiscalYearId: string;
  year: number;
  month: number;
  fundReceipts: FundReceipt[];
  transactions: TransactionRecord[];
  transactionPayments: TransactionPayment[];
  taxRecords: TaxRecord[];
  advanceAccountabilities: AdvanceAccountability[];
  batches: BookkeepingPostingBatch[];
  entries: BookkeepingEntry[];
  subActivities: SubActivityItem[];
  bankAccounts: BankAccount[];
  cashAccounts: CashAccount[];
}): MonthlyClosingDiagnostics {
  const {
    fiscalYearId,
    year,
    month,
    fundReceipts,
    transactions,
    transactionPayments,
    taxRecords,
    advanceAccountabilities,
    batches,
    entries,
    subActivities,
    bankAccounts,
    cashAccounts,
  } = params;

  const { endDate } = getMonthDateBounds(year, month);

  const postedReceiptIds = new Set(
    batches
      .filter((b) => b.source_type === 'FUND_RECEIPT' && b.bookkeeping_status === 'SUDAH_DIBUKUKAN')
      .map((b) => b.source_id)
      .filter(Boolean) as string[],
  );

  const postedTxIds = new Set(
    batches
      .filter((b) => b.source_type === 'TRANSACTION' && b.bookkeeping_status === 'SUDAH_DIBUKUKAN')
      .map((b) => b.source_id)
      .filter(Boolean) as string[],
  );

  const postedTuRefundIds = new Set(
    batches
      .filter((b) => b.source_type === 'TU_REFUND' && b.bookkeeping_status === 'SUDAH_DIBUKUKAN')
      .map((b) => b.source_id)
      .filter(Boolean) as string[],
  );

  const unpostedReceipts = fundReceipts.filter(
    (r) =>
      r.fiscal_year_id === fiscalYearId &&
      r.status === 'TERCATAT' &&
      r.receipt_date <= endDate &&
      !postedReceiptIds.has(r.id) &&
      r.bookkeeping_status !== 'SUDAH_DIBUKUKAN',
  );

  const unpostedPaidTransactions = transactions.filter(
    (t) =>
      t.fiscal_year_id === fiscalYearId &&
      t.status !== 'DIBATALKAN' &&
      t.payment_status === 'DIBAYAR' &&
      t.tx_date <= endDate &&
      !postedTxIds.has(t.id) &&
      t.bookkeeping_status !== 'SUDAH_DIBUKUKAN',
  );

  const unpostedTuRefunds = transactionPayments.filter(
    (p) =>
      p.fiscal_year_id === fiscalYearId &&
      p.status === 'TERCATAT' &&
      p.payment_type === 'PENGEMBALIAN_SISA_TU' &&
      p.payment_date <= endDate &&
      !postedTuRefundIds.has(p.id),
  );

  const unpostedTaxes = taxRecords.filter(
    (tr) =>
      (!tr.fiscal_year_id || tr.fiscal_year_id === fiscalYearId) &&
      tr.tax_amount > 0 &&
      (tr.collection_bookkeeping_status !== 'SUDAH_DIBUKUKAN' ||
        (tr.status === 'DISETOR' && tr.deposit_bookkeeping_status !== 'SUDAH_DIBUKUKAN')),
  );

  const unverifiedAdvances = advanceAccountabilities.filter(
    (aa) => aa.record_date <= endDate && aa.verification_status === 'MENUNGGU',
  );

  const incompleteSpjTransactions = transactions.filter(
    (t) =>
      t.fiscal_year_id === fiscalYearId &&
      t.status !== 'DIBATALKAN' &&
      t.payment_status === 'DIBAYAR' &&
      t.tx_date <= endDate &&
      t.spj_status !== 'LENGKAP_ADMINISTRASI' &&
      t.spj_status !== 'DITUTUP',
  );

  const missingProofTransactions = transactions.filter(
    (t) =>
      t.fiscal_year_id === fiscalYearId &&
      t.status !== 'DIBATALKAN' &&
      t.payment_status === 'DIBAYAR' &&
      t.tx_date <= endDate &&
      !t.invoice_number?.trim() &&
      !t.transfer_reference?.trim(),
  );

  // Deteksi potensi pembukuan ganda (lebih dari 1 batch aktif pada source_type + source_id yang sama)
  const batchCounts = new Map<string, number>();
  for (const b of batches) {
    if (b.bookkeeping_status !== 'SUDAH_DIBUKUKAN' || !b.source_id) continue;
    const key = `${b.source_type}:${b.source_id}`;
    batchCounts.set(key, (batchCounts.get(key) ?? 0) + 1);
  }
  const potentialDuplicateIds = Array.from(batchCounts.entries())
    .filter(([, count]) => count > 1)
    .map(([k]) => k);

  const balances = computeBookkeepingBalances({
    entries,
    bankAccounts,
    cashAccounts,
    fiscalYearId,
    upToDate: endDate,
  });

  // Dalam pembukuan BPP yang tertib, Saldo BKU = Saldo Bank + Saldo Kas Tunai
  const bkuVsActualCashGap = balances.bkuBalance - (balances.bankBalance + balances.cashBalance);

  const sroBySub = new Map<string, number>();
  for (const e of entries) {
    if (
      e.fiscal_year_id === fiscalYearId &&
      e.book_type === 'SUB_RINCIAN_OBJEK' &&
      e.entry_date <= endDate &&
      e.sub_activity_id
    ) {
      sroBySub.set(
        e.sub_activity_id,
        (sroBySub.get(e.sub_activity_id) ?? 0) +
          Number(e.expense_amount || 0) -
          Number(e.receipt_amount || 0),
      );
    }
  }

  const subActivityChecks = subActivities
    .filter((s) => s.is_active)
    .map((subActivity) => {
      const pagu = Number(subActivity.pagu_anggaran || 0);
      const realizedSro = sroBySub.get(subActivity.id) ?? 0;
      return {
        subActivity,
        pagu,
        realizedSro,
        remaining: pagu - realizedSro,
      };
    });

  return {
    unpostedReceipts,
    unpostedPaidTransactions,
    unpostedTuRefunds,
    unpostedTaxes,
    unverifiedAdvances,
    incompleteSpjTransactions,
    missingProofTransactions,
    potentialDuplicateIds,
    bkuVsActualCashGap,
    subActivityChecks,
  };
}

export function isPeriodLockedForDate(
  periods: BookkeepingPeriod[],
  fiscalYearId: string,
  dateStr: string,
): BookkeepingPeriod | null {
  if (!dateStr) return null;
  const parts = dateStr.split('-');
  if (parts.length < 2) return null;
  const year = Number(parts[0]);
  const month = Number(parts[1]);
  const found = periods.find(
    (p) =>
      p.fiscal_year_id === fiscalYearId &&
      p.period_year === year &&
      p.period_month === month &&
      p.status === 'DITUTUP',
  );
  return found ?? null;
}

export function computeAdvanceRemaining(adv: AdvanceRecord): number {
  return (
    Number(adv.given_amount || 0) +
    Number(adv.topup_amount || 0) -
    Number(adv.accounted_amount || 0) -
    Number(adv.returned_amount || 0)
  );
}

// ============================================================================
// IN-MEMORY BOOKKEEPING SIMULATION & PREVIEW ENGINE (MIRROR 1:1 DARI SQL RPC)
// ============================================================================

export interface SimulationBookkeepingState {
  bankAccounts: BankAccount[];
  cashAccounts: CashAccount[];
  periods: BookkeepingPeriod[];
  batches: BookkeepingPostingBatch[];
  entries: BookkeepingEntry[];
  cashTransfers: CashTransfer[];
  advanceRecords: AdvanceRecord[];
  advanceAccountabilities: AdvanceAccountability[];
  fundReceipts: FundReceipt[];
  transactions: TransactionRecord[];
  transactionPayments: TransactionPayment[];
  taxRecords: TaxRecord[];
}

function makeId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function nowIso(): string {
  return new Date().toISOString();
}

export function ensureOpenPeriodInState(
  state: SimulationBookkeepingState,
  fiscalYearId: string,
  dateStr: string,
  actor: Profile,
): BookkeepingPeriod {
  const [yStr, mStr] = dateStr.split('-');
  const year = Number(yStr);
  const month = Number(mStr);

  let period = state.periods.find(
    (p) => p.fiscal_year_id === fiscalYearId && p.period_year === year && p.period_month === month,
  );

  if (!period) {
    const ts = nowIso();
    period = {
      id: makeId('prd'),
      fiscal_year_id: fiscalYearId,
      bidang: actor.bidang,
      period_year: year,
      period_month: month,
      period_code: formatPeriodCode(year, month),
      period_label: formatPeriodLabel(year, month),
      opening_bku_balance: 0,
      opening_bank_balance: 0,
      opening_cash_balance: 0,
      opening_tax_balance: 0,
      opening_advance_balance: 0,
      total_receipts: 0,
      total_expenses: 0,
      closing_bku_balance: 0,
      closing_bank_balance: 0,
      closing_cash_balance: 0,
      closing_tax_balance: 0,
      closing_advance_balance: 0,
      bank_statement_balance: 0,
      physical_cash_count: 0,
      reconciliation_notes: '',
      discrepancy_notes: '',
      status: 'TERBUKA',
      closed_by: null,
      closed_at: null,
      reopened_by: null,
      reopened_at: null,
      reopen_reason: '',
      created_by: actor.id,
      created_at: ts,
      updated_at: ts,
    };
    state.periods.push(period);
  }

  if (period.status === 'DITUTUP') {
    throw new Error(
      `Periode pembukuan ${period.period_label} sudah ditutup dan dikunci. Tidak dapat memposting atau mengoreksi pembukuan pada periode ini.`,
    );
  }

  return period;
}

export function recomputeStateRunningBalances(
  state: SimulationBookkeepingState,
  fiscalYearId: string,
  bookType: BookType,
): void {
  const scoped = sortEntriesChronologically(
    state.entries.filter((e) => e.fiscal_year_id === fiscalYearId && e.book_type === bookType),
  );
  const byId = new Map<string, number>();

  if (bookType === 'BANK' || bookType === 'KAS_TUNAI' || bookType === 'SUB_RINCIAN_OBJEK') {
    const runningByPartition = new Map<string, number>();

    const getPartitionKey = (e: BookkeepingEntry): string => {
      if (bookType === 'BANK') return e.bank_account_id ?? '__NONE__';
      if (bookType === 'KAS_TUNAI') return e.cash_account_id ?? '__NONE__';
      return e.account_id ?? '__NONE__';
    };

    const getPartitionOpening = (partitionKey: string): number => {
      if (bookType === 'BANK') {
        const acc = state.bankAccounts.find((b) => b.id === partitionKey);
        return acc ? Number(acc.opening_balance || 0) : 0;
      }
      if (bookType === 'KAS_TUNAI') {
        const acc = state.cashAccounts.find((c) => c.id === partitionKey);
        return acc ? Number(acc.opening_balance || 0) : 0;
      }
      return 0;
    };

    for (const e of scoped) {
      const key = getPartitionKey(e);
      const prev = runningByPartition.has(key)
        ? runningByPartition.get(key)!
        : getPartitionOpening(key);
      const next = applyEntryDelta(bookType, prev, e);
      runningByPartition.set(key, next);
      byId.set(e.id, next);
    }
  } else {
    let opening = 0;
    if (bookType === 'BKU') {
      opening =
        state.bankAccounts
          .filter((b) => b.is_active && (!b.fiscal_year_id || b.fiscal_year_id === fiscalYearId))
          .reduce((s, b) => s + Number(b.opening_balance || 0), 0) +
        state.cashAccounts
          .filter((c) => c.is_active && (!c.fiscal_year_id || c.fiscal_year_id === fiscalYearId))
          .reduce((s, c) => s + Number(c.opening_balance || 0), 0);
    }

    let running = opening;
    for (const e of scoped) {
      running = applyEntryDelta(bookType, running, e);
      byId.set(e.id, running);
    }
  }

  state.entries = state.entries.map((e) =>
    byId.has(e.id) ? { ...e, running_balance: byId.get(e.id)! } : e,
  );
}

function getAccountBalanceInState(
  state: SimulationBookkeepingState,
  fiscalYearId: string,
  kind: 'BANK' | 'KAS_TUNAI',
  accountId: string,
): number {
  const opening =
    kind === 'BANK'
      ? Number(state.bankAccounts.find((b) => b.id === accountId)?.opening_balance || 0)
      : Number(state.cashAccounts.find((c) => c.id === accountId)?.opening_balance || 0);
  const delta = state.entries
    .filter(
      (e) =>
        e.fiscal_year_id === fiscalYearId &&
        e.book_type === kind &&
        (kind === 'BANK' ? e.bank_account_id === accountId : e.cash_account_id === accountId),
    )
    .reduce((s, e) => s + Number(e.receipt_amount || 0) - Number(e.expense_amount || 0), 0);
  return opening + delta;
}

function appendEntry(
  state: SimulationBookkeepingState,
  actor: Profile,
  row: Omit<
    BookkeepingEntry,
    'id' | 'sequence_no' | 'entry_code' | 'running_balance' | 'bookkeeping_status' | 'posted_by' | 'posted_at' | 'created_at'
  >,
): BookkeepingEntry {
  const existingSeqs = state.entries
    .filter((e) => e.fiscal_year_id === row.fiscal_year_id && e.book_type === row.book_type)
    .map((e) => e.sequence_no);
  const seq = (existingSeqs.length ? Math.max(...existingSeqs) : 0) + 1;
  const prefixMap: Record<BookType, string> = {
    BKU: 'BKU',
    BANK: 'BNK',
    KAS_TUNAI: 'KAS',
    PAJAK: 'PJK',
    PANJAR: 'PJR',
    SUB_RINCIAN_OBJEK: 'SRO',
  };
  const ym = row.entry_date.slice(0, 7).replace('-', '');
  const code = `BK-${prefixMap[row.book_type]}-${ym}-${String(seq).padStart(5, '0')}`;
  const ts = nowIso();

  const created: BookkeepingEntry = {
    ...row,
    id: makeId('bke'),
    sequence_no: seq,
    entry_code: code,
    running_balance: 0,
    bookkeeping_status: 'SUDAH_DIBUKUKAN',
    posted_by: actor.id,
    posted_at: ts,
    created_at: ts,
  };
  state.entries.push(created);
  recomputeStateRunningBalances(state, row.fiscal_year_id, row.book_type);
  return state.entries.find((e) => e.id === created.id)!;
}

export function simPostFundReceipt(
  state: SimulationBookkeepingState,
  actor: Profile,
  receiptId: string,
  bankAccountId?: string,
): BookkeepingPostingBatch {
  if (actor.role !== 'BPP') {
    throw new Error('Akses ditolak: hanya BPP yang berwenang melakukan pembukuan.');
  }
  const receipt = state.fundReceipts.find((r) => r.id === receiptId && r.status === 'TERCATAT');
  if (!receipt) throw new Error('Dokumen penerimaan dana SP2D tidak ditemukan.');

  const idem = `POST:FUND_RECEIPT:${receipt.id}`;
  if (
    state.batches.some(
      (b) => b.idempotency_key === idem && b.bookkeeping_status === 'SUDAH_DIBUKUKAN',
    )
  ) {
    throw new Error(
      `Penerimaan SP2D ${receipt.sp2d_number} sudah pernah dibukukan (pencegahan pembukuan ganda).`,
    );
  }

  const bank =
    state.bankAccounts.find((b) => b.id === (bankAccountId || receipt.bank_account_id)) ??
    state.bankAccounts.find((b) => b.is_active && b.is_default) ??
    state.bankAccounts.find((b) => b.is_active);
  if (!bank) throw new Error('Master rekening bank BPP belum tersedia.');

  const period = ensureOpenPeriodInState(state, receipt.fiscal_year_id, receipt.receipt_date, actor);
  const ts = nowIso();
  const batch: BookkeepingPostingBatch = {
    id: makeId('bch'),
    batch_number: `BCH-SP2D-${receipt.receipt_date.replaceAll('-', '')}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
    fiscal_year_id: receipt.fiscal_year_id,
    period_id: period.id,
    bidang: actor.bidang,
    source_type: 'FUND_RECEIPT',
    source_id: receipt.id,
    idempotency_key: idem,
    event_type: 'PENERIMAAN_SP2D',
    posting_date: receipt.receipt_date,
    description: `Penerimaan ${receipt.mechanism} SP2D ${receipt.sp2d_number} — ${receipt.description}`,
    total_receipt: receipt.amount,
    total_expense: 0,
    bookkeeping_status: 'SUDAH_DIBUKUKAN',
    reversed_batch_id: null,
    correction_reason: '',
    posted_by: actor.id,
    posted_at: ts,
    created_at: ts,
    updated_at: ts,
  };
  state.batches.push(batch);

  const common = {
    batch_id: batch.id,
    fiscal_year_id: receipt.fiscal_year_id,
    period_id: period.id,
    bidang: actor.bidang,
    event_type: 'PENERIMAAN_SP2D',
    source_type: 'FUND_RECEIPT',
    source_id: receipt.id,
    source_number: receipt.sp2d_number,
    entry_date: receipt.receipt_date,
    proof_number: receipt.sp2d_number,
    transaction_kind: `Penerimaan SP2D ${receipt.mechanism}`,
    mechanism: receipt.mechanism,
    payment_method: 'Transfer Bank',
    funding_source_id: receipt.funding_source_id,
    sub_activity_id: null,
    account_id: null,
    bank_account_id: bank.id,
    cash_account_id: null,
    tax_record_id: null,
    advance_id: null,
    is_ls_non_cash: false,
    is_cash_shift: false,
    reversal_of_entry_id: null,
    correction_reason: '',
  };

  appendEntry(state, actor, {
    ...common,
    book_type: 'BKU',
    description: `Penerimaan Dana ${receipt.mechanism} SP2D ${receipt.sp2d_number} (${receipt.description})`,
    receipt_amount: receipt.amount,
    expense_amount: 0,
  });

  appendEntry(state, actor, {
    ...common,
    book_type: 'BANK',
    description: `Penerimaan SP2D ${receipt.mechanism} ${receipt.sp2d_number} ke Rekening ${bank.bank_name}`,
    receipt_amount: receipt.amount,
    expense_amount: 0,
  });

  receipt.bookkeeping_status = 'SUDAH_DIBUKUKAN';
  receipt.bank_account_id = bank.id;
  return batch;
}

export function simPostTransaction(
  state: SimulationBookkeepingState,
  actor: Profile,
  txId: string,
  bankAccountId?: string,
  cashAccountId?: string,
): BookkeepingPostingBatch {
  if (actor.role !== 'BPP') {
    throw new Error('Akses ditolak: hanya BPP yang berwenang melakukan pembukuan.');
  }
  const tx = state.transactions.find((t) => t.id === txId);
  if (!tx) throw new Error('Transaksi tidak ditemukan.');
  if (tx.status === 'DIBATALKAN') {
    throw new Error('Transaksi yang dibatalkan tidak dapat dibukukan.');
  }
  if ((tx.payment_status ?? 'BELUM_DIBAYAR') !== 'DIBAYAR') {
    throw new Error(
      `Transaksi ${tx.tx_number} belum dibayar. Hanya transaksi yang sudah dibayar yang dapat dibukukan.`,
    );
  }

  const idem = `POST:TRANSACTION:${tx.id}`;
  if (
    state.batches.some(
      (b) => b.idempotency_key === idem && b.bookkeeping_status === 'SUDAH_DIBUKUKAN',
    )
  ) {
    throw new Error(
      `Transaksi ${tx.tx_number} sudah dibukukan sebelumnya (pencegahan pembukuan ganda).`,
    );
  }

  const payment = state.transactionPayments.find(
    (p) =>
      p.transaction_id === tx.id &&
      p.status === 'TERCATAT' &&
      p.payment_type === 'PEMBAYARAN_BELANJA',
  );
  const postDate = payment?.payment_date ?? tx.tx_date;
  const proof =
    payment?.reference_number ||
    tx.transfer_reference ||
    tx.invoice_number ||
    payment?.payment_number ||
    tx.tx_number;

  const period = ensureOpenPeriodInState(state, tx.fiscal_year_id, postDate, actor);
  const ts = nowIso();

  if (tx.mechanism === 'LS') {
    const batch: BookkeepingPostingBatch = {
      id: makeId('bch'),
      batch_number: `BCH-LS-${postDate.replaceAll('-', '')}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
      fiscal_year_id: tx.fiscal_year_id,
      period_id: period.id,
      bidang: actor.bidang,
      source_type: 'TRANSACTION',
      source_id: tx.id,
      idempotency_key: idem,
      event_type: 'BELANJA_LS',
      posting_date: postDate,
      description: `[LS - Non Kas BPP] ${tx.tx_number} — ${tx.description}`,
      total_receipt: tx.gross_amount,
      total_expense: tx.gross_amount,
      bookkeeping_status: 'SUDAH_DIBUKUKAN',
      reversed_batch_id: null,
      correction_reason: '',
      posted_by: actor.id,
      posted_at: ts,
      created_at: ts,
      updated_at: ts,
    };
    state.batches.push(batch);

    const common = {
      batch_id: batch.id,
      fiscal_year_id: tx.fiscal_year_id,
      period_id: period.id,
      bidang: actor.bidang,
      source_type: 'TRANSACTION',
      source_id: tx.id,
      source_number: tx.tx_number,
      entry_date: postDate,
      proof_number: proof,
      mechanism: 'LS' as const,
      payment_method: 'LS BUD',
      funding_source_id: tx.funding_source_id,
      sub_activity_id: tx.sub_activity_id,
      account_id: tx.account_id,
      bank_account_id: null,
      cash_account_id: null,
      tax_record_id: null,
      advance_id: null,
      is_ls_non_cash: true,
      is_cash_shift: false,
      reversal_of_entry_id: null,
      correction_reason: '',
    };

    appendEntry(state, actor, {
      ...common,
      book_type: 'BKU',
      event_type: 'BELANJA_LS_PENERIMAAN',
      description: `[LS - Non Kas BPP] Penerimaan SP2D LS BUD (${tx.description})`,
      transaction_kind: 'Penerimaan LS BUD',
      receipt_amount: tx.gross_amount,
      expense_amount: 0,
    });

    appendEntry(state, actor, {
      ...common,
      book_type: 'BKU',
      event_type: 'BELANJA_LS_PENGELUARAN',
      description: `[LS - Non Kas BPP] Pembayaran Langsung Pihak Ketiga: ${tx.recipient_name} (${tx.description})`,
      transaction_kind: 'Belanja LS',
      receipt_amount: 0,
      expense_amount: tx.gross_amount,
    });

    appendEntry(state, actor, {
      ...common,
      book_type: 'SUB_RINCIAN_OBJEK',
      event_type: 'BELANJA_LS_PENGELUARAN',
      description: `${tx.tx_number} — ${tx.description} (${tx.recipient_name})`,
      transaction_kind: 'Realisasi Belanja LS',
      receipt_amount: 0,
      expense_amount: tx.gross_amount,
    });

    tx.status = 'DIBUKUKAN';
    tx.bookkeeping_status = 'SUDAH_DIBUKUKAN';
    tx.is_locked_for_bookkeeping = true;
    return batch;
  }

  // UP/GU atau TU
  const isCash = tx.payment_method === 'Kas Tunai';
  const bank = !isCash
    ? state.bankAccounts.find((b) => b.id === bankAccountId) ??
      state.bankAccounts.find((b) => b.is_active && b.is_default) ??
      state.bankAccounts.find((b) => b.is_active)
    : undefined;
  const cash = isCash
    ? state.cashAccounts.find((c) => c.id === cashAccountId) ??
      state.cashAccounts.find((c) => c.is_active && c.is_default) ??
      state.cashAccounts.find((c) => c.is_active)
    : undefined;

  if (!isCash && !bank) throw new Error('Master rekening Bank BPP belum tersedia.');
  if (isCash && !cash) throw new Error('Master akun Kas Tunai BPP belum tersedia.');

  const balances = computeBookkeepingBalances({
    entries: state.entries,
    bankAccounts: state.bankAccounts,
    cashAccounts: state.cashAccounts,
    fiscalYearId: tx.fiscal_year_id,
  });

  if (isCash && balances.cashBalance < tx.net_amount) {
    throw new Error(
      `Saldo Buku Pembantu Kas Tunai (${balances.cashBalance}) tidak mencukupi untuk pengeluaran netto ${tx.net_amount}.`,
    );
  }
  if (!isCash && balances.bankBalance < tx.net_amount) {
    throw new Error(
      `Saldo Buku Pembantu Bank (${balances.bankBalance}) tidak mencukupi untuk pengeluaran netto ${tx.net_amount}.`,
    );
  }

  const batch: BookkeepingPostingBatch = {
    id: makeId('bch'),
    batch_number: `BCH-TRX-${postDate.replaceAll('-', '')}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
    fiscal_year_id: tx.fiscal_year_id,
    period_id: period.id,
    bidang: actor.bidang,
    source_type: 'TRANSACTION',
    source_id: tx.id,
    idempotency_key: idem,
    event_type: 'BELANJA_UP_GU_TU',
    posting_date: postDate,
    description: `Belanja ${tx.mechanism} (${tx.tx_number}) — ${tx.description}`,
    total_receipt: tx.tax_amount,
    total_expense: tx.gross_amount,
    bookkeeping_status: 'SUDAH_DIBUKUKAN',
    reversed_batch_id: null,
    correction_reason: '',
    posted_by: actor.id,
    posted_at: ts,
    created_at: ts,
    updated_at: ts,
  };
  state.batches.push(batch);

  const common = {
    batch_id: batch.id,
    fiscal_year_id: tx.fiscal_year_id,
    period_id: period.id,
    bidang: actor.bidang,
    event_type: 'BELANJA_UP_GU_TU',
    source_type: 'TRANSACTION',
    source_id: tx.id,
    source_number: tx.tx_number,
    entry_date: postDate,
    proof_number: proof,
    mechanism: tx.mechanism,
    payment_method: tx.payment_method,
    funding_source_id: tx.funding_source_id,
    sub_activity_id: tx.sub_activity_id,
    account_id: tx.account_id,
    bank_account_id: bank?.id ?? null,
    cash_account_id: cash?.id ?? null,
    tax_record_id: null,
    advance_id: null,
    is_ls_non_cash: false,
    is_cash_shift: false,
    reversal_of_entry_id: null,
    correction_reason: '',
  };

  // BKU pengeluaran (bruto)
  appendEntry(state, actor, {
    ...common,
    book_type: 'BKU',
    description: `Belanja ${tx.mechanism} ${tx.expense_type} — ${tx.description} (${tx.recipient_name})`,
    transaction_kind: `Belanja ${tx.mechanism}`,
    receipt_amount: 0,
    expense_amount: tx.gross_amount,
  });

  // Bank / Kas Tunai pengeluaran (netto)
  appendEntry(state, actor, {
    ...common,
    book_type: isCash ? 'KAS_TUNAI' : 'BANK',
    description: `Pembayaran ${tx.payment_method} ${tx.tx_number} kepada ${tx.recipient_name}`,
    transaction_kind: 'Pembayaran Belanja',
    receipt_amount: 0,
    expense_amount: tx.net_amount,
  });

  // Sub Rincian Objek Belanja (bruto)
  appendEntry(state, actor, {
    ...common,
    book_type: 'SUB_RINCIAN_OBJEK',
    description: `${tx.tx_number} — ${tx.description} (${tx.recipient_name})`,
    transaction_kind: `Realisasi Belanja ${tx.mechanism}`,
    receipt_amount: 0,
    expense_amount: tx.gross_amount,
  });

  // Pemungutan pajak otomatis jika tax_amount > 0
  if (tx.tax_amount > 0) {
    let taxRec = state.taxRecords.find((tr) => tr.transaction_id === tx.id);
    if (!taxRec) {
      taxRec = {
        id: makeId('tax'),
        transaction_id: tx.id,
        fiscal_year_id: tx.fiscal_year_id,
        tax_type: tx.tax_type || 'Pajak Belanja',
        tax_base: tx.tax_base || tx.gross_amount,
        tax_rate: tx.tax_rate || 0,
        tax_amount: tx.tax_amount,
        withholding_number: `BPP-${tx.tx_number}`,
        collected_at: postDate,
        deposited_at: null,
        ntpn: '',
        status: 'BELUM_DISETOR',
        collection_bookkeeping_status: 'SUDAH_DIBUKUKAN',
        deposit_bookkeeping_status: 'BELUM_DIBUKUKAN',
        created_by: actor.id,
        created_at: ts,
        updated_at: ts,
      };
      state.taxRecords.push(taxRec);
    } else {
      taxRec.collection_bookkeeping_status = 'SUDAH_DIBUKUKAN';
      taxRec.collected_at = taxRec.collected_at ?? postDate;
    }

    appendEntry(state, actor, {
      ...common,
      book_type: 'BKU',
      event_type: 'PEMUNGUTAN_PAJAK',
      source_type: 'TAX_COLLECTION',
      source_id: taxRec.id,
      proof_number: taxRec.withholding_number || proof,
      description: `Pungut/Potong ${taxRec.tax_type} atas ${tx.tx_number}`,
      transaction_kind: 'Pemungutan Pajak',
      tax_record_id: taxRec.id,
      receipt_amount: tx.tax_amount,
      expense_amount: 0,
    });

    appendEntry(state, actor, {
      ...common,
      book_type: 'PAJAK',
      event_type: 'PEMUNGUTAN_PAJAK',
      source_type: 'TAX_COLLECTION',
      source_id: taxRec.id,
      proof_number: taxRec.withholding_number || proof,
      description: `Pemungutan/Pemotongan ${taxRec.tax_type} — ${tx.description}`,
      transaction_kind: 'Pemungutan Pajak',
      tax_record_id: taxRec.id,
      receipt_amount: tx.tax_amount,
      expense_amount: 0,
    });
  }

  tx.status = 'DIBUKUKAN';
  tx.bookkeeping_status = 'SUDAH_DIBUKUKAN';
  tx.is_locked_for_bookkeeping = true;
  return batch;
}

export function simCashShift(
  state: SimulationBookkeepingState,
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
  if (actor.role !== 'BPP') {
    throw new Error('Akses ditolak: hanya BPP yang berwenang mencatat pergeseran uang.');
  }
  if (params.amount <= 0) throw new Error('Nominal pergeseran uang harus lebih dari 0.');
  const period = ensureOpenPeriodInState(state, params.fiscalYearId, params.transferDate, actor);

  const balances = computeBookkeepingBalances({
    entries: state.entries,
    bankAccounts: state.bankAccounts,
    cashAccounts: state.cashAccounts,
    fiscalYearId: params.fiscalYearId,
  });

  if (params.direction === 'BANK_TO_CASH' && balances.bankBalance < params.amount) {
    throw new Error('Saldo Bank tidak mencukupi untuk penarikan tunai ke Kas Tunai.');
  }
  if (params.direction === 'CASH_TO_BANK' && balances.cashBalance < params.amount) {
    throw new Error('Saldo Kas Tunai tidak mencukupi untuk penyetoran ke Bank.');
  }

  const ts = nowIso();
  const transferNo = `PGS-${params.transferDate.replaceAll('-', '')}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
  const transfer: CashTransfer = {
    id: makeId('pgs'),
    transfer_number: transferNo,
    fiscal_year_id: params.fiscalYearId,
    bidang: actor.bidang,
    transfer_date: params.transferDate,
    direction: params.direction,
    bank_account_id: params.bankAccountId,
    cash_account_id: params.cashAccountId,
    funding_source_id: params.fundingSourceId ?? null,
    amount: params.amount,
    proof_number: params.proofNumber || transferNo,
    description: params.description,
    status: 'TERCATAT',
    bookkeeping_status: 'SUDAH_DIBUKUKAN',
    created_by: actor.id,
    created_at: ts,
    updated_at: ts,
  };
  state.cashTransfers.push(transfer);

  const eventType =
    params.direction === 'BANK_TO_CASH' ? 'PERGESERAN_BANK_KE_KAS' : 'PERGESERAN_KAS_KE_BANK';

  const batch: BookkeepingPostingBatch = {
    id: makeId('bch'),
    batch_number: `BCH-PGS-${params.transferDate.replaceAll('-', '')}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
    fiscal_year_id: params.fiscalYearId,
    period_id: period.id,
    bidang: actor.bidang,
    source_type: 'CASH_SHIFT',
    source_id: transfer.id,
    idempotency_key: `POST:CASH_SHIFT:${transfer.id}`,
    event_type: eventType,
    posting_date: params.transferDate,
    description: params.description,
    total_receipt: params.amount,
    total_expense: params.amount,
    bookkeeping_status: 'SUDAH_DIBUKUKAN',
    reversed_batch_id: null,
    correction_reason: '',
    posted_by: actor.id,
    posted_at: ts,
    created_at: ts,
    updated_at: ts,
  };
  state.batches.push(batch);

  const base = {
    batch_id: batch.id,
    fiscal_year_id: params.fiscalYearId,
    period_id: period.id,
    bidang: actor.bidang,
    event_type: eventType,
    source_type: 'CASH_SHIFT',
    source_id: transfer.id,
    source_number: transferNo,
    entry_date: params.transferDate,
    proof_number: transfer.proof_number,
    mechanism: 'NON_MEKANISME' as const,
    funding_source_id: params.fundingSourceId ?? null,
    sub_activity_id: null,
    account_id: null,
    bank_account_id: params.bankAccountId,
    cash_account_id: params.cashAccountId,
    tax_record_id: null,
    advance_id: null,
    is_ls_non_cash: false,
    is_cash_shift: true,
    reversal_of_entry_id: null,
    correction_reason: '',
  };

  appendEntry(state, actor, {
    ...base,
    book_type: 'BKU',
    description: `[Pergeseran Uang] ${params.description} (Sisi Keluar)`,
    transaction_kind: 'Pergeseran Uang (Keluar)',
    payment_method: params.direction === 'BANK_TO_CASH' ? 'Transfer Bank' : 'Kas Tunai',
    receipt_amount: 0,
    expense_amount: params.amount,
  });

  appendEntry(state, actor, {
    ...base,
    book_type: 'BKU',
    description: `[Pergeseran Uang] ${params.description} (Sisi Masuk)`,
    transaction_kind: 'Pergeseran Uang (Masuk)',
    payment_method: params.direction === 'BANK_TO_CASH' ? 'Kas Tunai' : 'Transfer Bank',
    receipt_amount: params.amount,
    expense_amount: 0,
  });

  if (params.direction === 'BANK_TO_CASH') {
    appendEntry(state, actor, {
      ...base,
      book_type: 'BANK',
      description: `Penarikan Tunai ke Kas Tunai BPP — ${params.description}`,
      transaction_kind: 'Pergeseran ke Kas Tunai',
      payment_method: 'Transfer Bank',
      receipt_amount: 0,
      expense_amount: params.amount,
    });
    appendEntry(state, actor, {
      ...base,
      book_type: 'KAS_TUNAI',
      description: `Penerimaan Uang Tunai dari Bank — ${params.description}`,
      transaction_kind: 'Penerimaan dari Bank',
      payment_method: 'Kas Tunai',
      receipt_amount: params.amount,
      expense_amount: 0,
    });
  } else {
    appendEntry(state, actor, {
      ...base,
      book_type: 'KAS_TUNAI',
      description: `Setoran Kas Tunai ke Rekening Bank — ${params.description}`,
      transaction_kind: 'Setor ke Bank',
      payment_method: 'Kas Tunai',
      receipt_amount: 0,
      expense_amount: params.amount,
    });
    appendEntry(state, actor, {
      ...base,
      book_type: 'BANK',
      description: `Penerimaan Setoran dari Kas Tunai — ${params.description}`,
      transaction_kind: 'Terima dari Kas Tunai',
      payment_method: 'Transfer Bank',
      receipt_amount: params.amount,
      expense_amount: 0,
    });
  }

  return transfer;
}

export function simPostTaxCollection(
  state: SimulationBookkeepingState,
  actor: Profile,
  taxId: string,
): BookkeepingPostingBatch {
  if (actor.role !== 'BPP') {
    throw new Error('Akses ditolak: hanya BPP yang berwenang membukukan pajak.');
  }
  const tax = state.taxRecords.find((t) => t.id === taxId);
  if (!tax) throw new Error('Data pajak tidak ditemukan.');

  const idem = `POST:TAX_COLLECTION:${tax.id}`;
  if (
    state.batches.some(
      (b) => b.idempotency_key === idem && b.bookkeeping_status === 'SUDAH_DIBUKUKAN',
    )
  ) {
    throw new Error('Pemungutan pajak ini sudah dibukukan sebelumnya.');
  }

  const tx = state.transactions.find((t) => t.id === tax.transaction_id);
  if (!tx) throw new Error('Transaksi sumber pajak tidak ditemukan.');

  const collectDate = tax.collected_at || tx.tx_date;
  const period = ensureOpenPeriodInState(state, tx.fiscal_year_id, collectDate, actor);
  const ts = nowIso();
  const batch: BookkeepingPostingBatch = {
    id: makeId('bch'),
    batch_number: `BCH-PGT-${collectDate.replaceAll('-', '')}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
    fiscal_year_id: tx.fiscal_year_id,
    period_id: period.id,
    bidang: actor.bidang,
    source_type: 'TAX_COLLECTION',
    source_id: tax.id,
    idempotency_key: idem,
    event_type: 'PEMUNGUTAN_PAJAK',
    posting_date: collectDate,
    description: `Pemungutan ${tax.tax_type} atas ${tx.tx_number}`,
    total_receipt: tax.tax_amount,
    total_expense: 0,
    bookkeeping_status: 'SUDAH_DIBUKUKAN',
    reversed_batch_id: null,
    correction_reason: '',
    posted_by: actor.id,
    posted_at: ts,
    created_at: ts,
    updated_at: ts,
  };
  state.batches.push(batch);

  const common = {
    batch_id: batch.id,
    fiscal_year_id: tx.fiscal_year_id,
    period_id: period.id,
    bidang: actor.bidang,
    event_type: 'PEMUNGUTAN_PAJAK',
    source_type: 'TAX_COLLECTION',
    source_id: tax.id,
    source_number: tx.tx_number,
    entry_date: collectDate,
    proof_number: tax.withholding_number || tx.tx_number,
    transaction_kind: 'Pemungutan Pajak',
    mechanism: tx.mechanism,
    payment_method: tx.payment_method,
    funding_source_id: tx.funding_source_id,
    sub_activity_id: tx.sub_activity_id,
    account_id: tx.account_id,
    bank_account_id: null,
    cash_account_id: null,
    tax_record_id: tax.id,
    advance_id: null,
    is_ls_non_cash: false,
    is_cash_shift: false,
    reversal_of_entry_id: null,
    correction_reason: '',
  };

  appendEntry(state, actor, {
    ...common,
    book_type: 'BKU',
    description: `Pungut/Potong ${tax.tax_type} (${tx.description})`,
    receipt_amount: tax.tax_amount,
    expense_amount: 0,
  });

  appendEntry(state, actor, {
    ...common,
    book_type: 'PAJAK',
    description: `Pemungutan ${tax.tax_type} (${tx.description})`,
    receipt_amount: tax.tax_amount,
    expense_amount: 0,
  });

  tax.collection_bookkeeping_status = 'SUDAH_DIBUKUKAN';
  return batch;
}

export function simDepositTax(
  state: SimulationBookkeepingState,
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
  if (actor.role !== 'BPP') {
    throw new Error('Akses ditolak: hanya BPP yang berwenang mencatat penyetoran pajak.');
  }
  if (!params.ntpn.trim()) throw new Error('Nomor NTPN wajib diisi.');

  const tax = state.taxRecords.find((t) => t.id === params.taxId);
  if (!tax) throw new Error('Data pajak tidak ditemukan.');

  const tx = state.transactions.find((t) => t.id === tax.transaction_id);
  if (!tx) throw new Error('Transaksi sumber pajak tidak ditemukan.');

  if (tx.mechanism === 'LS') {
    throw new Error(
      `Pajak transaksi LS (${tx.tx_number}) dipotong dan disetor langsung oleh BUD, tidak dapat dibukukan sebagai pengeluaran kas/bank BPP.`,
    );
  }

  const idem = `POST:TAX_DEPOSIT:${tax.id}`;
  if (
    state.batches.some(
      (b) => b.idempotency_key === idem && b.bookkeeping_status === 'SUDAH_DIBUKUKAN',
    )
  ) {
    throw new Error('Penyetoran pajak ini sudah dibukukan sebelumnya.');
  }

  const method = params.depositMethod ?? 'Transfer Bank';
  const bank =
    method === 'Transfer Bank'
      ? state.bankAccounts.find((b) => b.id === params.bankAccountId) ??
        state.bankAccounts.find((b) => b.is_active && b.is_default) ??
        state.bankAccounts.find((b) => b.is_active)
      : undefined;
  const cash =
    method === 'Kas Tunai'
      ? state.cashAccounts.find((c) => c.id === params.cashAccountId) ??
        state.cashAccounts.find((c) => c.is_active && c.is_default) ??
        state.cashAccounts.find((c) => c.is_active)
      : undefined;

  if (method === 'Kas Tunai') {
    if (!cash) {
      throw new Error('Akun Kas Tunai aktif belum tersedia.');
    }
    const bal = getAccountBalanceInState(state, tx.fiscal_year_id, 'KAS_TUNAI', cash.id);
    if (bal < tax.tax_amount) {
      throw new Error(
        `Saldo Kas Tunai (${bal}) tidak mencukupi untuk menyetor pajak ${tax.tax_type} (${tax.tax_amount}).`,
      );
    }
  } else {
    if (!bank) {
      throw new Error('Rekening Bank aktif belum tersedia.');
    }
    const bal = getAccountBalanceInState(state, tx.fiscal_year_id, 'BANK', bank.id);
    if (bal < tax.tax_amount) {
      throw new Error(
        `Saldo Rekening Bank (${bal}) tidak mencukupi untuk menyetor pajak ${tax.tax_type} (${tax.tax_amount}).`,
      );
    }
  }

  if (tax.collection_bookkeeping_status !== 'SUDAH_DIBUKUKAN') {
    const rawCollectDate = tax.collected_at || tx.tx_date;
    const effectiveCollectDate =
      rawCollectDate < params.depositedAt ? rawCollectDate : params.depositedAt;
    const prevCollectedAt = tax.collected_at;
    tax.collected_at = effectiveCollectDate;
    try {
      simPostTaxCollection(state, actor, tax.id);
    } finally {
      tax.collected_at = prevCollectedAt;
    }
  }

  const period = ensureOpenPeriodInState(state, tx.fiscal_year_id, params.depositedAt, actor);
  const ts = nowIso();
  const batch: BookkeepingPostingBatch = {
    id: makeId('bch'),
    batch_number: `BCH-STR-${params.depositedAt.replaceAll('-', '')}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
    fiscal_year_id: tx.fiscal_year_id,
    period_id: period.id,
    bidang: actor.bidang,
    source_type: 'TAX_DEPOSIT',
    source_id: tax.id,
    idempotency_key: idem,
    event_type: 'PENYETORAN_PAJAK',
    posting_date: params.depositedAt,
    description: `Setor ${tax.tax_type} NTPN ${params.ntpn.trim()} (${tx.tx_number})`,
    total_receipt: 0,
    total_expense: tax.tax_amount,
    bookkeeping_status: 'SUDAH_DIBUKUKAN',
    reversed_batch_id: null,
    correction_reason: '',
    posted_by: actor.id,
    posted_at: ts,
    created_at: ts,
    updated_at: ts,
  };
  state.batches.push(batch);

  const common = {
    batch_id: batch.id,
    fiscal_year_id: tx.fiscal_year_id,
    period_id: period.id,
    bidang: actor.bidang,
    event_type: 'PENYETORAN_PAJAK',
    source_type: 'TAX_DEPOSIT',
    source_id: tax.id,
    source_number: tx.tx_number,
    entry_date: params.depositedAt,
    proof_number: params.ntpn.trim(),
    transaction_kind: 'Penyetoran Pajak',
    mechanism: tx.mechanism,
    payment_method: method,
    funding_source_id: tx.funding_source_id,
    sub_activity_id: tx.sub_activity_id,
    account_id: tx.account_id,
    bank_account_id: bank?.id ?? null,
    cash_account_id: cash?.id ?? null,
    tax_record_id: tax.id,
    advance_id: null,
    is_ls_non_cash: false,
    is_cash_shift: false,
    reversal_of_entry_id: null,
    correction_reason: '',
  };

  appendEntry(state, actor, {
    ...common,
    book_type: 'BKU',
    description: `Penyetoran ${tax.tax_type} (NTPN: ${params.ntpn.trim()}) atas ${tx.tx_number}`,
    receipt_amount: 0,
    expense_amount: tax.tax_amount,
  });

  appendEntry(state, actor, {
    ...common,
    book_type: 'PAJAK',
    description: `Setor ke Kas Negara ${tax.tax_type} (NTPN: ${params.ntpn.trim()})`,
    receipt_amount: 0,
    expense_amount: tax.tax_amount,
  });

  appendEntry(state, actor, {
    ...common,
    book_type: method === 'Kas Tunai' ? 'KAS_TUNAI' : 'BANK',
    description: `Pembayaran Setoran Pajak ${tax.tax_type} (NTPN: ${params.ntpn.trim()})`,
    receipt_amount: 0,
    expense_amount: tax.tax_amount,
  });

  tax.status = 'DISETOR';
  tax.deposited_at = params.depositedAt;
  tax.ntpn = params.ntpn.trim();
  tax.billing_code = params.billingCode ?? tax.billing_code ?? '';
  tax.deposit_method = method;
  tax.bank_account_id = bank?.id ?? null;
  tax.cash_account_id = cash?.id ?? null;
  tax.deposit_bookkeeping_status = 'SUDAH_DIBUKUKAN';
  tax.notes = params.notes ?? tax.notes ?? '';
  tax.deposited_by = actor.id;
  return tax;
}

export function simGiveAdvance(
  state: SimulationBookkeepingState,
  actor: Profile,
  params: {
    fiscalYearId: string;
    fundingSourceId: string;
    subActivityId: string;
    accountId: string | null;
    pptkId: string;
    pptkName: string;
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
  if (actor.role !== 'BPP') {
    throw new Error('Akses ditolak: hanya BPP yang berwenang memberikan dan membukukan panjar.');
  }
  if (params.amount <= 0) throw new Error('Nominal panjar harus lebih dari 0.');
  const period = ensureOpenPeriodInState(state, params.fiscalYearId, params.givenDate, actor);

  const isCash = params.paymentMethod === 'Kas Tunai';
  const bank = !isCash
    ? state.bankAccounts.find((b) => b.id === params.bankAccountId) ??
      state.bankAccounts.find((b) => b.is_active && b.is_default)
    : undefined;
  const cash = isCash
    ? state.cashAccounts.find((c) => c.id === params.cashAccountId) ??
      state.cashAccounts.find((c) => c.is_active && c.is_default)
    : undefined;

  const balances = computeBookkeepingBalances({
    entries: state.entries,
    bankAccounts: state.bankAccounts,
    cashAccounts: state.cashAccounts,
    fiscalYearId: params.fiscalYearId,
  });

  if (isCash && balances.cashBalance < params.amount) {
    throw new Error('Saldo Kas Tunai tidak mencukupi untuk pemberian panjar.');
  }
  if (!isCash && balances.bankBalance < params.amount) {
    throw new Error('Saldo Rekening Bank tidak mencukupi untuk pemberian panjar.');
  }

  const ts = nowIso();
  const advNo = `PJR-${params.givenDate.replaceAll('-', '')}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
  const adv: AdvanceRecord = {
    id: makeId('adv'),
    advance_number: advNo,
    fiscal_year_id: params.fiscalYearId,
    funding_source_id: params.fundingSourceId,
    sub_activity_id: params.subActivityId,
    account_id: params.accountId,
    pptk_id: params.pptkId,
    bidang: actor.bidang,
    given_date: params.givenDate,
    proof_number: params.proofNumber || advNo,
    purpose: params.purpose,
    payment_method: params.paymentMethod,
    bank_account_id: bank?.id ?? null,
    cash_account_id: cash?.id ?? null,
    fund_receipt_id: null,
    given_amount: params.amount,
    accounted_amount: 0,
    returned_amount: 0,
    topup_amount: 0,
    status: 'BELUM_DIPERTANGGUNGJAWABKAN',
    bookkeeping_status: 'SUDAH_DIBUKUKAN',
    notes: params.notes ?? '',
    created_by: actor.id,
    created_at: ts,
    updated_at: ts,
  };
  state.advanceRecords.push(adv);

  const batch: BookkeepingPostingBatch = {
    id: makeId('bch'),
    batch_number: `BCH-PJR-${params.givenDate.replaceAll('-', '')}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
    fiscal_year_id: params.fiscalYearId,
    period_id: period.id,
    bidang: actor.bidang,
    source_type: 'ADVANCE_GIVEN',
    source_id: adv.id,
    idempotency_key: `POST:ADVANCE_GIVEN:${adv.id}`,
    event_type: 'PEMBERIAN_PANJAR',
    posting_date: params.givenDate,
    description: `Pemberian Panjar ${advNo} kepada ${params.pptkName} — ${params.purpose}`,
    total_receipt: 0,
    total_expense: params.amount,
    bookkeeping_status: 'SUDAH_DIBUKUKAN',
    reversed_batch_id: null,
    correction_reason: '',
    posted_by: actor.id,
    posted_at: ts,
    created_at: ts,
    updated_at: ts,
  };
  state.batches.push(batch);

  const common = {
    batch_id: batch.id,
    fiscal_year_id: params.fiscalYearId,
    period_id: period.id,
    bidang: actor.bidang,
    event_type: 'PEMBERIAN_PANJAR',
    source_type: 'ADVANCE_GIVEN',
    source_id: adv.id,
    source_number: advNo,
    entry_date: params.givenDate,
    proof_number: adv.proof_number,
    transaction_kind: 'Pemberian Panjar',
    mechanism: 'UP/GU' as const,
    payment_method: params.paymentMethod,
    funding_source_id: params.fundingSourceId,
    sub_activity_id: params.subActivityId,
    account_id: params.accountId,
    bank_account_id: bank?.id ?? null,
    cash_account_id: cash?.id ?? null,
    tax_record_id: null,
    advance_id: adv.id,
    is_ls_non_cash: false,
    is_cash_shift: false,
    reversal_of_entry_id: null,
    correction_reason: '',
  };

  appendEntry(state, actor, {
    ...common,
    book_type: 'BKU',
    description: `Pemberian Panjar ${advNo} kepada ${params.pptkName} (${params.purpose})`,
    receipt_amount: 0,
    expense_amount: params.amount,
  });

  appendEntry(state, actor, {
    ...common,
    book_type: isCash ? 'KAS_TUNAI' : 'BANK',
    description: `Pencairan Panjar ${advNo} ke ${params.pptkName}`,
    receipt_amount: 0,
    expense_amount: params.amount,
  });

  appendEntry(state, actor, {
    ...common,
    book_type: 'PANJAR',
    description: `Panjar Kerja ${params.pptkName} — ${params.purpose}`,
    receipt_amount: 0,
    expense_amount: params.amount,
  });

  return adv;
}

export function simVerifyAdvanceSettlement(
  state: SimulationBookkeepingState,
  actor: Profile,
  acctId: string,
  nextStatus: 'DISETUJUI' | 'DITOLAK',
  note = '',
): AdvanceAccountability {
  if (actor.role !== 'BPP') {
    throw new Error('Akses ditolak: hanya BPP yang berwenang memverifikasi dan membukukan panjar.');
  }
  const acct = state.advanceAccountabilities.find((a) => a.id === acctId);
  if (!acct) throw new Error('Data penyelesaian panjar tidak ditemukan.');
  if (acct.bookkeeping_posted) throw new Error('Penyelesaian panjar ini sudah dibukukan.');

  const adv = state.advanceRecords.find((a) => a.id === acct.advance_id);
  if (!adv) throw new Error('Header panjar tidak ditemukan.');

  if (nextStatus === 'DITOLAK') {
    acct.verification_status = 'DITOLAK';
    acct.verifier_note = note;
    acct.verified_by = actor.id;
    acct.verified_at = nowIso();
    return acct;
  }

  if (acct.entry_kind === 'PERTANGGUNGJAWABAN' || acct.entry_kind === 'PENGEMBALIAN_SISA') {
    const openBal = computeAdvanceRemaining(adv);
    if (acct.amount > openBal) {
      throw new Error(
        `Nominal ${acct.entry_kind} (${acct.amount}) melebihi sisa panjar berjalan (${openBal}).`,
      );
    }
  }

  const method = acct.payment_method ?? adv.payment_method;
  const bankId =
    method === 'Transfer Bank'
      ? acct.bank_account_id ?? adv.bank_account_id ?? state.bankAccounts[0]?.id ?? null
      : null;
  const cashId =
    method === 'Kas Tunai'
      ? acct.cash_account_id ?? adv.cash_account_id ?? state.cashAccounts[0]?.id ?? null
      : null;

  if (acct.entry_kind === 'TAMBAHAN_PEMBAYARAN') {
    if (method === 'Kas Tunai') {
      if (!cashId) {
        throw new Error('Akun Kas Tunai aktif belum tersedia.');
      }
      const bal = getAccountBalanceInState(state, adv.fiscal_year_id, 'KAS_TUNAI', cashId);
      if (bal < acct.amount) {
        throw new Error(
          `Saldo Kas Tunai (${bal}) tidak mencukupi untuk tambahan pembayaran panjar (${acct.amount}).`,
        );
      }
    } else {
      if (!bankId) {
        throw new Error('Rekening Bank aktif belum tersedia.');
      }
      const bal = getAccountBalanceInState(state, adv.fiscal_year_id, 'BANK', bankId);
      if (bal < acct.amount) {
        throw new Error(
          `Saldo Rekening Bank (${bal}) tidak mencukupi untuk tambahan pembayaran panjar (${acct.amount}).`,
        );
      }
    }
  }

  const period = ensureOpenPeriodInState(state, adv.fiscal_year_id, acct.record_date, actor);
  const ts = nowIso();

  const batch: BookkeepingPostingBatch = {
    id: makeId('bch'),
    batch_number: `BCH-PJS-${acct.record_date.replaceAll('-', '')}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
    fiscal_year_id: adv.fiscal_year_id,
    period_id: period.id,
    bidang: actor.bidang,
    source_type:
      acct.entry_kind === 'PERTANGGUNGJAWABAN'
        ? 'ADVANCE_ACCOUNTABILITY'
        : acct.entry_kind === 'PENGEMBALIAN_SISA'
          ? 'ADVANCE_REFUND'
          : 'ADVANCE_TOPUP',
    source_id: acct.id,
    idempotency_key: `POST:ADV_ACCT:${acct.id}`,
    event_type: acct.entry_kind,
    posting_date: acct.record_date,
    description: `${acct.entry_kind} Panjar ${adv.advance_number} — ${acct.description}`,
    total_receipt: acct.entry_kind === 'PENGEMBALIAN_SISA' ? acct.amount : 0,
    total_expense: acct.entry_kind !== 'PENGEMBALIAN_SISA' ? acct.amount : 0,
    bookkeeping_status: 'SUDAH_DIBUKUKAN',
    reversed_batch_id: null,
    correction_reason: '',
    posted_by: actor.id,
    posted_at: ts,
    created_at: ts,
    updated_at: ts,
  };
  state.batches.push(batch);

  const common = {
    batch_id: batch.id,
    fiscal_year_id: adv.fiscal_year_id,
    period_id: period.id,
    bidang: actor.bidang,
    source_id: acct.id,
    source_number: adv.advance_number,
    entry_date: acct.record_date,
    proof_number: acct.proof_number || adv.proof_number,
    mechanism: 'UP/GU' as const,
    payment_method: method,
    funding_source_id: adv.funding_source_id,
    sub_activity_id: acct.sub_activity_id,
    account_id: acct.account_id ?? adv.account_id,
    bank_account_id: bankId,
    cash_account_id: cashId,
    tax_record_id: null,
    advance_id: adv.id,
    is_ls_non_cash: false,
    is_cash_shift: false,
    reversal_of_entry_id: null,
    correction_reason: '',
  };

  if (acct.entry_kind === 'PERTANGGUNGJAWABAN') {
    appendEntry(state, actor, {
      ...common,
      book_type: 'PANJAR',
      event_type: 'PERTANGGUNGJAWABAN_PANJAR',
      source_type: 'ADVANCE_ACCOUNTABILITY',
      description: `Pertanggungjawaban Panjar ${adv.advance_number} — ${acct.description}`,
      transaction_kind: 'Pertanggungjawaban Panjar',
      receipt_amount: acct.amount,
      expense_amount: 0,
    });
    appendEntry(state, actor, {
      ...common,
      book_type: 'SUB_RINCIAN_OBJEK',
      event_type: 'PERTANGGUNGJAWABAN_PANJAR',
      source_type: 'ADVANCE_ACCOUNTABILITY',
      description: `SPJ Panjar ${adv.advance_number} — ${acct.description}`,
      transaction_kind: 'Belanja Pertanggungjawaban Panjar',
      receipt_amount: 0,
      expense_amount: acct.amount,
    });
  } else if (acct.entry_kind === 'PENGEMBALIAN_SISA') {
    appendEntry(state, actor, {
      ...common,
      book_type: 'BKU',
      event_type: 'PENGEMBALIAN_PANJAR',
      source_type: 'ADVANCE_REFUND',
      description: `Pengembalian Sisa Panjar ${adv.advance_number} — ${acct.description}`,
      transaction_kind: 'Pengembalian Sisa Panjar',
      receipt_amount: acct.amount,
      expense_amount: 0,
    });
    appendEntry(state, actor, {
      ...common,
      book_type: method === 'Kas Tunai' ? 'KAS_TUNAI' : 'BANK',
      event_type: 'PENGEMBALIAN_PANJAR',
      source_type: 'ADVANCE_REFUND',
      description: `Setoran Pengembalian Sisa Panjar ${adv.advance_number}`,
      transaction_kind: 'Pengembalian Sisa Panjar',
      receipt_amount: acct.amount,
      expense_amount: 0,
    });
    appendEntry(state, actor, {
      ...common,
      book_type: 'PANJAR',
      event_type: 'PENGEMBALIAN_PANJAR',
      source_type: 'ADVANCE_REFUND',
      description: `Pengembalian Kelebihan Panjar ${adv.advance_number}`,
      transaction_kind: 'Pengembalian Sisa Panjar',
      receipt_amount: acct.amount,
      expense_amount: 0,
    });
  } else {
    appendEntry(state, actor, {
      ...common,
      book_type: 'BKU',
      event_type: 'TAMBAHAN_PANJAR',
      source_type: 'ADVANCE_TOPUP',
      description: `Pembayaran Kekurangan Panjar ${adv.advance_number} — ${acct.description}`,
      transaction_kind: 'Tambahan Pembayaran Panjar',
      receipt_amount: 0,
      expense_amount: acct.amount,
    });
    appendEntry(state, actor, {
      ...common,
      book_type: method === 'Kas Tunai' ? 'KAS_TUNAI' : 'BANK',
      event_type: 'TAMBAHAN_PANJAR',
      source_type: 'ADVANCE_TOPUP',
      description: `Bayar Tambahan Kekurangan Panjar ${adv.advance_number}`,
      transaction_kind: 'Tambahan Pembayaran Panjar',
      receipt_amount: 0,
      expense_amount: acct.amount,
    });
    appendEntry(state, actor, {
      ...common,
      book_type: 'PANJAR',
      event_type: 'TAMBAHAN_PANJAR',
      source_type: 'ADVANCE_TOPUP',
      description: `Tambahan Pembayaran Panjar ${adv.advance_number}`,
      transaction_kind: 'Tambahan Pembayaran Panjar',
      receipt_amount: 0,
      expense_amount: acct.amount,
    });
  }

  acct.verification_status = 'DISETUJUI';
  acct.verifier_note = note;
  acct.verified_by = actor.id;
  acct.verified_at = ts;
  acct.bookkeeping_posted = true;

  if (acct.entry_kind === 'PERTANGGUNGJAWABAN') adv.accounted_amount += acct.amount;
  if (acct.entry_kind === 'PENGEMBALIAN_SISA') adv.returned_amount += acct.amount;
  if (acct.entry_kind === 'TAMBAHAN_PEMBAYARAN') adv.topup_amount += acct.amount;

  const rem = computeAdvanceRemaining(adv);
  adv.status =
    rem <= 0
      ? 'SUDAH_DIPERTANGGUNGJAWABKAN'
      : adv.accounted_amount > 0
        ? 'ADA_SISA_DIKEMBALIKAN'
        : 'SEBAGIAN_DIPERTANGGUNGJAWABKAN';

  return acct;
}

export function simReverseBatch(
  state: SimulationBookkeepingState,
  actor: Profile,
  batchId: string,
  reason: string,
): BookkeepingPostingBatch {
  if (actor.role !== 'BPP') {
    throw new Error('Akses ditolak: hanya BPP yang berwenang mengoreksi pembukuan.');
  }
  if (reason.trim().length < 5) {
    throw new Error('Alasan koreksi wajib diisi minimal 5 karakter.');
  }
  const orig = state.batches.find((b) => b.id === batchId);
  if (!orig) throw new Error('Batch pembukuan sumber tidak ditemukan.');
  if (orig.bookkeeping_status !== 'SUDAH_DIBUKUKAN') {
    throw new Error(`Batch ${orig.batch_number} sudah dikoreksi sebelumnya.`);
  }

  // Pastikan periode asal belum ditutup dan periode tanggal pembalikan (hari ini) juga terbuka
  ensureOpenPeriodInState(state, orig.fiscal_year_id, orig.posting_date, actor);
  const ts = nowIso();
  const today = ts.slice(0, 10);
  const period = ensureOpenPeriodInState(state, orig.fiscal_year_id, today, actor);
  const revBatch: BookkeepingPostingBatch = {
    id: makeId('bch'),
    batch_number: `REV-${today.replaceAll('-', '')}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
    fiscal_year_id: orig.fiscal_year_id,
    period_id: period.id,
    bidang: orig.bidang,
    source_type: 'CORRECTION_REVERSAL',
    source_id: orig.id,
    idempotency_key: `REV:${orig.id}`,
    event_type: 'KOREKSI_PEMBALIKAN',
    posting_date: today,
    description: `[Koreksi Pembalikan ${orig.batch_number}] ${reason.trim()}`,
    total_receipt: orig.total_expense,
    total_expense: orig.total_receipt,
    bookkeeping_status: 'SUDAH_DIBUKUKAN',
    reversed_batch_id: orig.id,
    correction_reason: reason.trim(),
    posted_by: actor.id,
    posted_at: ts,
    created_at: ts,
    updated_at: ts,
  };
  state.batches.push(revBatch);

  const origEntries = state.entries.filter((e) => e.batch_id === orig.id);
  for (const e of origEntries) {
    appendEntry(state, actor, {
      batch_id: revBatch.id,
      fiscal_year_id: e.fiscal_year_id,
      period_id: period.id,
      bidang: orig.bidang,
      book_type: e.book_type,
      event_type: 'KOREKSI_PEMBALIKAN',
      source_type: 'CORRECTION_REVERSAL',
      source_id: e.source_id,
      source_number: e.source_number,
      entry_date: today,
      proof_number: e.proof_number,
      description: `[Pembalikan ${e.entry_code}] ${e.description} — Alasan: ${reason.trim()}`,
      transaction_kind: 'Koreksi Pembalikan',
      mechanism: e.mechanism,
      payment_method: e.payment_method,
      funding_source_id: e.funding_source_id,
      sub_activity_id: e.sub_activity_id,
      account_id: e.account_id,
      bank_account_id: e.bank_account_id,
      cash_account_id: e.cash_account_id,
      tax_record_id: e.tax_record_id,
      advance_id: e.advance_id,
      receipt_amount: e.expense_amount,
      expense_amount: e.receipt_amount,
      is_ls_non_cash: e.is_ls_non_cash,
      is_cash_shift: e.is_cash_shift,
      reversal_of_entry_id: e.id,
      correction_reason: reason.trim(),
    });
    e.bookkeeping_status = 'DIKOREKSI';
    e.correction_reason = reason.trim();
  }

  orig.bookkeeping_status = 'DIKOREKSI';
  orig.correction_reason = reason.trim();

  if (orig.source_type === 'TRANSACTION' && orig.source_id) {
    const tx = state.transactions.find((t) => t.id === orig.source_id);
    if (tx) {
      tx.bookkeeping_status = 'DIKOREKSI';
      tx.is_locked_for_bookkeeping = false;
    }
  } else if (orig.source_type === 'FUND_RECEIPT' && orig.source_id) {
    const fr = state.fundReceipts.find((r) => r.id === orig.source_id);
    if (fr) {
      fr.bookkeeping_status = 'DIKOREKSI';
    }
  } else if (orig.source_type === 'CASH_SHIFT' && orig.source_id) {
    const ct = state.cashTransfers.find((c) => c.id === orig.source_id);
    if (ct) {
      ct.bookkeeping_status = 'DIKOREKSI';
    }
  } else if (orig.source_type === 'TAX_COLLECTION' && orig.source_id) {
    const tax = state.taxRecords.find((t) => t.id === orig.source_id);
    if (tax) {
      tax.collection_bookkeeping_status = 'DIKOREKSI';
    }
  } else if (orig.source_type === 'TAX_DEPOSIT' && orig.source_id) {
    const tax = state.taxRecords.find((t) => t.id === orig.source_id);
    if (tax) {
      tax.deposit_bookkeeping_status = 'DIKOREKSI';
      tax.status = 'BELUM_DISETOR';
    }
  } else if (orig.source_type === 'ADVANCE_GIVEN' && orig.source_id) {
    const adv = state.advanceRecords.find((a) => a.id === orig.source_id);
    if (adv) {
      adv.bookkeeping_status = 'DIKOREKSI';
    }
  } else if (
    (orig.source_type === 'ADVANCE_ACCOUNTABILITY' ||
      orig.source_type === 'ADVANCE_REFUND' ||
      orig.source_type === 'ADVANCE_TOPUP') &&
    orig.source_id
  ) {
    const acct = state.advanceAccountabilities.find((a) => a.id === orig.source_id);
    if (acct) {
      acct.bookkeeping_posted = false;
      acct.verification_status = 'MENUNGGU';
      const adv = state.advanceRecords.find((a) => a.id === acct.advance_id);
      if (adv) {
        if (acct.entry_kind === 'PERTANGGUNGJAWABAN') {
          adv.accounted_amount = Math.max(0, adv.accounted_amount - acct.amount);
        } else if (acct.entry_kind === 'PENGEMBALIAN_SISA') {
          adv.returned_amount = Math.max(0, adv.returned_amount - acct.amount);
        } else if (acct.entry_kind === 'TAMBAHAN_PEMBAYARAN') {
          adv.topup_amount = Math.max(0, adv.topup_amount - acct.amount);
        }
        const rem = computeAdvanceRemaining(adv);
        if (adv.accounted_amount === 0 && adv.returned_amount === 0) {
          adv.status = 'BELUM_DIPERTANGGUNGJAWABKAN';
        } else if (rem <= 0) {
          adv.status = 'SUDAH_DIPERTANGGUNGJAWABKAN';
        } else if (adv.accounted_amount > 0) {
          adv.status = 'ADA_SISA_DIKEMBALIKAN';
        } else {
          adv.status = 'SEBAGIAN_DIPERTANGGUNGJAWABKAN';
        }
      }
    }
  }

  return revBatch;
}

export function simClosePeriod(
  state: SimulationBookkeepingState,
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
  if (actor.role !== 'BPP') {
    throw new Error('Akses ditolak: hanya BPP yang berwenang menutup buku bulanan.');
  }
  const { startDate, endDate } = getMonthDateBounds(params.year, params.month);
  const period = ensureOpenPeriodInState(state, params.fiscalYearId, startDate, actor);

  const openBal = computeBookkeepingBalances({
    entries: state.entries,
    bankAccounts: state.bankAccounts,
    cashAccounts: state.cashAccounts,
    fiscalYearId: params.fiscalYearId,
    upToDate: prevDay(startDate),
  });

  const endBal = computeBookkeepingBalances({
    entries: state.entries,
    bankAccounts: state.bankAccounts,
    cashAccounts: state.cashAccounts,
    fiscalYearId: params.fiscalYearId,
    upToDate: endDate,
  });

  const monthBku = state.entries.filter(
    (e) =>
      e.fiscal_year_id === params.fiscalYearId &&
      e.book_type === 'BKU' &&
      e.entry_date >= startDate &&
      e.entry_date <= endDate,
  );

  period.opening_bku_balance = openBal.bkuBalance;
  period.opening_bank_balance = openBal.bankBalance;
  period.opening_cash_balance = openBal.cashBalance;
  period.opening_tax_balance = openBal.taxBalance;
  period.opening_advance_balance = openBal.advanceBalance;
  period.total_receipts = monthBku.reduce((s, e) => s + e.receipt_amount, 0);
  period.total_expenses = monthBku.reduce((s, e) => s + e.expense_amount, 0);
  period.closing_bku_balance = endBal.bkuBalance;
  period.closing_bank_balance = endBal.bankBalance;
  period.closing_cash_balance = endBal.cashBalance;
  period.closing_tax_balance = endBal.taxBalance;
  period.closing_advance_balance = endBal.advanceBalance;
  period.bank_statement_balance = params.bankStatementBalance;
  period.physical_cash_count = params.physicalCashCount;
  period.reconciliation_notes = params.reconciliationNotes;
  period.discrepancy_notes = params.discrepancyNotes;
  period.status = params.lockNow ? 'DITUTUP' : 'DRAFT_PENUTUPAN';
  if (params.lockNow) {
    period.closed_by = actor.id;
    period.closed_at = nowIso();
  }
  return period;
}

export function simReopenPeriod(
  state: SimulationBookkeepingState,
  actor: Profile,
  periodId: string,
  reason: string,
): BookkeepingPeriod {
  if (actor.role !== 'BPP') {
    throw new Error('Akses ditolak: hanya BPP yang berwenang membuka kembali periode terkunci.');
  }
  if (reason.trim().length < 8) {
    throw new Error('Alasan pembukaan kembali periode wajib diisi minimal 8 karakter.');
  }
  const period = state.periods.find((p) => p.id === periodId);
  if (!period) throw new Error('Periode pembukuan tidak ditemukan.');
  period.status = 'DIBUKA_KEMBALI';
  period.reopened_by = actor.id;
  period.reopened_at = nowIso();
  period.reopen_reason = reason.trim();
  return period;
}

function prevDay(isoDate: string): string {
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}
