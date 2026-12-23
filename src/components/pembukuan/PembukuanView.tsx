import { useEffect, useMemo, useState } from 'react';
import { ShieldAlert } from 'lucide-react';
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
  FiscalYear,
  FundReceipt,
  FundingSource,
  PembukuanSubMenuId,
  Profile,
  ProgramItem,
  SubActivityItem,
  TaxRecord,
  TransactionPayment,
  TransactionRecord,
} from '../../types/smartbpp.ts';
import { BankLedgerTab } from './BankLedgerTab.tsx';
import { BkuLedgerTab } from './BkuLedgerTab.tsx';
import { CashLedgerTab } from './CashLedgerTab.tsx';
import { ClosingPeriodTab } from './ClosingPeriodTab.tsx';
import { DashboardPembukuanTab } from './DashboardPembukuanTab.tsx';
import { PanjarLedgerTab } from './PanjarLedgerTab.tsx';
import { ReconciliationTab } from './ReconciliationTab.tsx';
import { LaporanPembukuanTab, RiwayatKoreksiTab } from './ReportsAndCorrectionsTab.tsx';
import { SubRincianObjekTab } from './SubRincianObjekTab.tsx';
import { TaxLedgerTab } from './TaxLedgerTab.tsx';

export const PEMBUKUAN_SUBMENU_TABS: { id: PembukuanSubMenuId; label: string }[] = [
  { id: 'dashboard-pembukuan', label: 'Dashboard Pembukuan' },
  { id: 'bku', label: 'Buku Kas Umum' },
  { id: 'buku-bank', label: 'Buku Bank' },
  { id: 'buku-kas-tunai', label: 'Buku Kas Tunai' },
  { id: 'buku-pajak', label: 'Buku Pajak' },
  { id: 'buku-panjar', label: 'Buku Panjar' },
  { id: 'buku-sub-rincian', label: 'Buku Sub Rincian' },
  { id: 'penutupan-buku', label: 'Penutupan Buku' },
  { id: 'rekonsiliasi', label: 'Rekonsiliasi' },
  { id: 'laporan-pembukuan', label: 'Laporan Pembukuan' },
  { id: 'riwayat-koreksi', label: 'Riwayat Koreksi' },
];

interface PembukuanViewProps {
  profile: Profile;
  previewMode: boolean;
  subMenu: PembukuanSubMenuId;
  onSelectSubMenu: (subMenu: PembukuanSubMenuId) => void;
  fiscalYears: FiscalYear[];
  activeFiscalYear: FiscalYear | null;
  fundingSources: FundingSource[];
  programs: ProgramItem[];
  activities: ActivityItem[];
  subActivities: SubActivityItem[];
  budgetAccounts: BudgetAccount[];
  budgetDetails: BudgetDetail[];
  profiles: Profile[];
  bankAccounts: BankAccount[];
  cashAccounts: CashAccount[];
  bookkeepingPeriods: BookkeepingPeriod[];
  cashExaminations: CashExamination[];
  advanceRecords: AdvanceRecord[];
  advanceAccountabilities: AdvanceAccountability[];
  bookkeepingPostingBatches: BookkeepingPostingBatch[];
  bookkeepingEntries: BookkeepingEntry[];
  fundReceipts: FundReceipt[];
  transactions: TransactionRecord[];
  transactionPayments: TransactionPayment[];
  taxRecords: TaxRecord[];
  auditLogs: AuditLog[];
  onDataChanged: () => Promise<void>;
}

export function PembukuanView({
  profile,
  previewMode,
  subMenu,
  onSelectSubMenu,
  fiscalYears,
  activeFiscalYear,
  fundingSources,
  programs,
  activities,
  subActivities,
  budgetAccounts,
  budgetDetails,
  profiles,
  bankAccounts,
  cashAccounts,
  bookkeepingPeriods,
  cashExaminations,
  advanceRecords,
  advanceAccountabilities,
  bookkeepingPostingBatches,
  bookkeepingEntries,
  fundReceipts,
  transactions,
  transactionPayments,
  taxRecords,
  auditLogs,
  onDataChanged,
}: PembukuanViewProps) {
  const defaultFiscalYearId = activeFiscalYear?.id ?? fiscalYears[0]?.id ?? '';
  const [selectedFiscalYearId, setSelectedFiscalYearId] = useState<string>(defaultFiscalYearId);

  useEffect(() => {
    if (
      selectedFiscalYearId &&
      fiscalYears.some((fy) => fy.id === selectedFiscalYearId)
    ) {
      return;
    }
    setSelectedFiscalYearId(activeFiscalYear?.id ?? fiscalYears[0]?.id ?? '');
  }, [activeFiscalYear, fiscalYears, selectedFiscalYearId]);

  const effectiveFiscalYearId = useMemo(
    () => selectedFiscalYearId || activeFiscalYear?.id || fiscalYears[0]?.id || '',
    [selectedFiscalYearId, activeFiscalYear, fiscalYears],
  );

  if (profile.role !== 'BPP') {
    return (
      <div className="mx-auto max-w-2xl rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] p-8 text-center">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-lg bg-amber-50 dark:bg-amber-500/10 text-[#D97706] dark:text-amber-400">
          <ShieldAlert className="h-6 w-6" />
        </div>
        <h2 className="mt-4 font-display text-lg font-bold text-slate-900 dark:text-white">
          Akses Terbatas Bendahara Pengeluaran Pembantu (BPP)
        </h2>
        <p className="mt-2 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
          Modul Pembukuan BPP (BKU, Buku Pembantu Bank, Kas Tunai, Pajak, Panjar, Sub Rincian Objek,
          Penutupan Buku, Rekonsiliasi, dan Koreksi) hanya dapat diakses dan dikelola oleh BPP
          sesuai kewenangan Permendagri Nomor 77 Tahun 2020. Untuk pelaporan SPJ Panjar Anda, gunakan
          menu <strong>Agenda Kerja</strong>.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {subMenu !== 'dashboard-pembukuan' && fiscalYears.length > 1 && (
        <div className="flex items-center justify-end gap-2">
          <label
            htmlFor="pembukuan-fy-select"
            className="text-[11px] font-medium text-slate-500 dark:text-slate-400 whitespace-nowrap"
          >
            Tahun Anggaran
          </label>
          <select
            id="pembukuan-fy-select"
            value={effectiveFiscalYearId}
            onChange={(e) => setSelectedFiscalYearId(e.target.value)}
            className="rounded-lg border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] px-3 py-1.5 text-xs font-semibold text-slate-800 dark:text-slate-100 focus:border-[#0284C7] focus:outline-none"
          >
            {fiscalYears.map((fy) => (
              <option key={fy.id} value={fy.id}>
                TA {fy.year}
                {fy.is_active ? ' (Aktif)' : ''}
              </option>
            ))}
          </select>
        </div>
      )}

      {subMenu === 'dashboard-pembukuan' && (
        <DashboardPembukuanTab
          profile={profile}
          previewMode={previewMode}
          fiscalYears={fiscalYears}
          selectedFiscalYearId={effectiveFiscalYearId}
          onSelectFiscalYear={setSelectedFiscalYearId}
          bankAccounts={bankAccounts}
          cashAccounts={cashAccounts}
          periods={bookkeepingPeriods}
          batches={bookkeepingPostingBatches}
          entries={bookkeepingEntries}
          fundReceipts={fundReceipts}
          transactions={transactions}
          transactionPayments={transactionPayments}
          taxRecords={taxRecords}
          advanceRecords={advanceRecords}
          onDataChanged={onDataChanged}
          onNavigateSubMenu={onSelectSubMenu}
        />
      )}

      {subMenu === 'bku' && (
        <BkuLedgerTab
          profile={profile}
          fiscalYears={fiscalYears}
          selectedFiscalYearId={effectiveFiscalYearId}
          fundingSources={fundingSources}
          bankAccounts={bankAccounts}
          cashAccounts={cashAccounts}
          entries={bookkeepingEntries}
          transactions={transactions}
        />
      )}

      {subMenu === 'buku-bank' && (
        <BankLedgerTab
          profile={profile}
          previewMode={previewMode}
          fiscalYears={fiscalYears}
          selectedFiscalYearId={effectiveFiscalYearId}
          fundingSources={fundingSources}
          bankAccounts={bankAccounts}
          cashAccounts={cashAccounts}
          entries={bookkeepingEntries}
          onDataChanged={onDataChanged}
        />
      )}

      {subMenu === 'buku-kas-tunai' && (
        <CashLedgerTab
          profile={profile}
          previewMode={previewMode}
          fiscalYears={fiscalYears}
          selectedFiscalYearId={effectiveFiscalYearId}
          bankAccounts={bankAccounts}
          cashAccounts={cashAccounts}
          cashExaminations={cashExaminations}
          entries={bookkeepingEntries}
          onDataChanged={onDataChanged}
          onOpenClosingExam={() => onSelectSubMenu('penutupan-buku')}
        />
      )}

      {subMenu === 'buku-pajak' && (
        <TaxLedgerTab
          profile={profile}
          previewMode={previewMode}
          fiscalYears={fiscalYears}
          selectedFiscalYearId={effectiveFiscalYearId}
          bankAccounts={bankAccounts}
          cashAccounts={cashAccounts}
          taxRecords={taxRecords}
          transactions={transactions}
          entries={bookkeepingEntries}
          onDataChanged={onDataChanged}
        />
      )}

      {subMenu === 'buku-panjar' && (
        <PanjarLedgerTab
          profile={profile}
          previewMode={previewMode}
          fiscalYears={fiscalYears}
          selectedFiscalYearId={effectiveFiscalYearId}
          fundingSources={fundingSources}
          subActivities={subActivities}
          budgetAccounts={budgetAccounts}
          profiles={profiles}
          bankAccounts={bankAccounts}
          cashAccounts={cashAccounts}
          advanceRecords={advanceRecords}
          advanceAccountabilities={advanceAccountabilities}
          entries={bookkeepingEntries}
          onDataChanged={onDataChanged}
        />
      )}

      {subMenu === 'buku-sub-rincian' && (
        <SubRincianObjekTab
          profile={profile}
          fiscalYears={fiscalYears}
          selectedFiscalYearId={effectiveFiscalYearId}
          fundingSources={fundingSources}
          programs={programs}
          activities={activities}
          subActivities={subActivities}
          budgetAccounts={budgetAccounts}
          budgetDetails={budgetDetails}
          entries={bookkeepingEntries}
        />
      )}

      {subMenu === 'penutupan-buku' && (
        <ClosingPeriodTab
          profile={profile}
          previewMode={previewMode}
          fiscalYears={fiscalYears}
          selectedFiscalYearId={effectiveFiscalYearId}
          bankAccounts={bankAccounts}
          cashAccounts={cashAccounts}
          periods={bookkeepingPeriods}
          cashExaminations={cashExaminations}
          batches={bookkeepingPostingBatches}
          entries={bookkeepingEntries}
          fundReceipts={fundReceipts}
          transactions={transactions}
          transactionPayments={transactionPayments}
          taxRecords={taxRecords}
          advanceRecords={advanceRecords}
          advanceAccountabilities={advanceAccountabilities}
          subActivities={subActivities}
          onDataChanged={onDataChanged}
        />
      )}

      {subMenu === 'rekonsiliasi' && (
        <ReconciliationTab
          profile={profile}
          fiscalYears={fiscalYears}
          selectedFiscalYearId={effectiveFiscalYearId}
          bankAccounts={bankAccounts}
          cashAccounts={cashAccounts}
          periods={bookkeepingPeriods}
          batches={bookkeepingPostingBatches}
          entries={bookkeepingEntries}
          fundReceipts={fundReceipts}
          transactions={transactions}
          transactionPayments={transactionPayments}
          taxRecords={taxRecords}
          advanceRecords={advanceRecords}
          advanceAccountabilities={advanceAccountabilities}
          subActivities={subActivities}
        />
      )}

      {subMenu === 'laporan-pembukuan' && (
        <LaporanPembukuanTab
          profile={profile}
          fiscalYears={fiscalYears}
          selectedFiscalYearId={effectiveFiscalYearId}
          fundingSources={fundingSources}
          subActivities={subActivities}
          budgetAccounts={budgetAccounts}
          profiles={profiles}
          bankAccounts={bankAccounts}
          cashAccounts={cashAccounts}
          periods={bookkeepingPeriods}
          cashExaminations={cashExaminations}
          taxRecords={taxRecords}
          advanceRecords={advanceRecords}
          entries={bookkeepingEntries}
        />
      )}

      {subMenu === 'riwayat-koreksi' && (
        <RiwayatKoreksiTab
          profile={profile}
          previewMode={previewMode}
          selectedFiscalYearId={effectiveFiscalYearId}
          periods={bookkeepingPeriods}
          batches={bookkeepingPostingBatches}
          auditLogs={auditLogs}
          onDataChanged={onDataChanged}
        />
      )}
    </div>
  );
}
