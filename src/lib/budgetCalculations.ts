import type {
  BudgetDetail,
  DocumentVerificationStatus,
  ExpenseProposal,
  SubActivityItem,
  TransactionRecord,
  TransactionStatus,
} from '../types/smartbpp.ts';

/**
 * Kebijakan Akuntansi Realisasi Anggaran SMART BENDA (Permendagri 77/2020):
 * - DRAFT: Rencana transaksi belum diajukan -> tidak masuk realisasi, tidak mengunci pagu.
 * - DIAJUKAN, TERVERIFIKASI, DISETUJUI: Komitmen berjalan (belum dibayar) -> tidak masuk realisasi kas / SRO.
 * - DIKEMBALIKAN: Dikembalikan ke PPTK untuk perbaikan -> tidak masuk realisasi definitif.
 * - DIBAYAR, DIPERTANGGUNGJAWABKAN, DIBUKUKAN: Realisasi kas definitif (selaras Buku Pembantu SRO Fase 5).
 * - DIBATALKAN: Pembatalan lunak -> 0 dampak ke realisasi.
 * Setiap transaksi hanya dihitung satu kali sesuai status terkininya.
 */
export const REALIZED_TRANSACTION_STATUSES = new Set<TransactionStatus>([
  'DIBAYAR',
  'DIPERTANGGUNGJAWABKAN',
  'DIBUKUKAN',
]);

export const IN_PROCESS_TRANSACTION_STATUSES = new Set<TransactionStatus>([
  'DIAJUKAN',
  'TERVERIFIKASI',
  'DISETUJUI',
]);

export const APPROVED_UNPAID_STATUSES = new Set<TransactionStatus>(['DISETUJUI']);

export function isRealizedTransaction(status: TransactionStatus): boolean {
  return REALIZED_TRANSACTION_STATUSES.has(status);
}

export function isInProcessTransaction(status: TransactionStatus): boolean {
  return IN_PROCESS_TRANSACTION_STATUSES.has(status);
}

export function isApprovedUnpaidTransaction(status: TransactionStatus): boolean {
  return APPROVED_UNPAID_STATUSES.has(status);
}

export function isDocumentVerified(status: DocumentVerificationStatus): boolean {
  return status === 'LENGKAP' || status === 'TERVERIFIKASI';
}

export function isDocumentReturned(status: DocumentVerificationStatus): boolean {
  return status === 'PERLU_PERBAIKAN' || status === 'DIKEMBALIKAN' || status === 'TIDAK_SESUAI';
}

export interface BudgetReferenceSummary {
  subActivityPagu: number;
  detailAccountPagu: number;
  effectivePagu: number;
  hasDetailLineMatch: boolean;
  realizedSubTotal: number;
  realizedAccountTotal: number;
  inProcessSubTotal: number;
  inProcessAccountTotal: number;
  pendingProposalTotal: number;
  draftTotal: number;
  remainingSubPagu: number;
  remainingAccountPagu: number;
  effectiveRemainingPagu: number;
}

export function computeSubActivityOfficialPagu(
  sub: SubActivityItem,
  budgetDetails: BudgetDetail[],
): number {
  const activeDetailsSum = budgetDetails
    .filter((d) => d.sub_activity_id === sub.id && d.is_active)
    .reduce((sum, d) => sum + Number(d.total_amount || 0), 0);

  if (activeDetailsSum > 0 && Number(sub.pagu_anggaran || 0) === 0) {
    return activeDetailsSum;
  }
  return Number(sub.pagu_anggaran || 0);
}

export function computeTransactionBudgetReference(params: {
  fiscalYearId: string;
  fundingSourceId: string;
  subActivity: SubActivityItem | undefined;
  accountId: string;
  budgetDetails: BudgetDetail[];
  transactions: TransactionRecord[];
  proposals?: ExpenseProposal[];
  excludeTransactionId?: string | null;
  excludeProposalId?: string | null;
}): BudgetReferenceSummary {
  const {
    fiscalYearId,
    fundingSourceId,
    subActivity,
    accountId,
    budgetDetails,
    transactions,
    proposals = [],
    excludeTransactionId,
    excludeProposalId,
  } = params;

  if (!subActivity) {
    return {
      subActivityPagu: 0,
      detailAccountPagu: 0,
      effectivePagu: 0,
      hasDetailLineMatch: false,
      realizedSubTotal: 0,
      realizedAccountTotal: 0,
      inProcessSubTotal: 0,
      inProcessAccountTotal: 0,
      pendingProposalTotal: 0,
      draftTotal: 0,
      remainingSubPagu: 0,
      remainingAccountPagu: 0,
      effectiveRemainingPagu: 0,
    };
  }

  const subActivityPagu = computeSubActivityOfficialPagu(subActivity, budgetDetails);

  const matchingDetails = budgetDetails.filter(
    (d) =>
      d.is_active &&
      d.sub_activity_id === subActivity.id &&
      (!fiscalYearId || d.fiscal_year_id === fiscalYearId) &&
      (!fundingSourceId || d.funding_source_id === fundingSourceId) &&
      (!accountId || d.account_id === accountId),
  );

  const hasDetailLineMatch = Boolean(accountId) && matchingDetails.length > 0;
  const detailAccountPagu = matchingDetails.reduce(
    (sum, d) => sum + Number(d.total_amount || 0),
    0,
  );

  const subTransactions = transactions.filter(
    (t) =>
      t.id !== excludeTransactionId &&
      t.sub_activity_id === subActivity.id &&
      (!fiscalYearId || t.fiscal_year_id === fiscalYearId) &&
      (!fundingSourceId || t.funding_source_id === fundingSourceId),
  );

  const convertedProposalIds = new Set(
    transactions
      .filter((t) => t.proposal_id && t.status !== 'DIBATALKAN')
      .map((t) => t.proposal_id as string),
  );

  let realizedSubTotal = 0;
  let realizedAccountTotal = 0;
  let inProcessSubTotal = 0;
  let inProcessAccountTotal = 0;
  let draftTotal = 0;

  for (const tx of subTransactions) {
    const amount = Number(tx.gross_amount || 0);
    const sameAccount = Boolean(accountId) && tx.account_id === accountId;

    if (tx.status === 'DRAFT') {
      if (!accountId || sameAccount) draftTotal += amount;
      continue;
    }

    if (isRealizedTransaction(tx.status)) {
      realizedSubTotal += amount;
      if (sameAccount) realizedAccountTotal += amount;
    } else if (isInProcessTransaction(tx.status)) {
      inProcessSubTotal += amount;
      if (sameAccount) inProcessAccountTotal += amount;
    }
  }

  // Hitung pengajuan berjalan (DIAJUKAN / DALAM_PEMERIKSAAN / DISETUJUI yang belum menjadi transaksi)
  let pendingProposalTotal = 0;
  for (const prop of proposals) {
    if (prop.id === excludeProposalId) continue;
    if (prop.sub_activity_id !== subActivity.id) continue;
    if (fiscalYearId && prop.fiscal_year_id !== fiscalYearId) continue;
    if (fundingSourceId && prop.funding_source_id !== fundingSourceId) continue;
    if (hasDetailLineMatch && accountId && prop.account_id !== accountId) continue;
    if (convertedProposalIds.has(prop.id)) continue;
    if (
      prop.status === 'DIAJUKAN' ||
      prop.status === 'DALAM_PEMERIKSAAN' ||
      prop.status === 'DISETUJUI'
    ) {
      pendingProposalTotal += Number(prop.total_amount || 0);
    }
  }

  const remainingSubPagu = subActivityPagu - realizedSubTotal;
  const remainingAccountPagu = hasDetailLineMatch
    ? detailAccountPagu - realizedAccountTotal
    : remainingSubPagu;

  const effectivePagu = hasDetailLineMatch ? detailAccountPagu : subActivityPagu;
  const effectiveRemainingPagu = hasDetailLineMatch ? remainingAccountPagu : remainingSubPagu;

  return {
    subActivityPagu,
    detailAccountPagu,
    effectivePagu,
    hasDetailLineMatch,
    realizedSubTotal,
    realizedAccountTotal,
    inProcessSubTotal,
    inProcessAccountTotal,
    pendingProposalTotal,
    draftTotal,
    remainingSubPagu,
    remainingAccountPagu,
    effectiveRemainingPagu,
  };
}
